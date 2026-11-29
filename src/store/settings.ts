import { isDeepStrictEqual } from 'node:util'
import { writeJsonAtomicTracked } from '../fs/atomic-write.js'
import { windowsPrivateFiles } from '../fs/private-files.js'
import {
  createSettingsReadCache,
  invalidateSettingsReads,
} from '../fs/settings-read-cache.js'
import { PoolOperationError } from './errors.js'
import { assertNotInsideHook, runInsideHook } from './hooks.js'
import {
  notReadyError,
  readPool,
  readPoolConfig,
  runOperation,
} from './mutate.js'
import type { PoolLockSpec } from './refresh-lock.js'
import { assertCredentialGeneration, type StoreRuntime } from './runtime.js'
import { isRecord, POOL_KEY } from './schema.js'

/**
 * Top-level config keys the pool owns: the legacy `version`, the legacy
 * roster (`accounts`) and the pool's own key. A settings write never reads
 * them into the settings it hands out and refuses a result that sets them,
 * so the roster and the per-row entries change only through row operations.
 */
export const POOL_OWNED_KEYS: readonly string[] = Object.freeze([
  'version',
  'accounts',
  POOL_KEY,
])

/** The plugin's settings: every top-level config key except the pool-owned ones. */
export type PoolSettings = Record<string, unknown>

export type SettingsRead =
  | { status: 'ready'; settings: PoolSettings }
  /**
   * The config still holds a legacy roster with no pool key. Its settings
   * read the same way; `updateSettings` refuses until the pool is initialized.
   */
  | { status: 'pending-migration'; settings: PoolSettings }
  | { status: 'error'; file: 'config' | 'state'; reason: string }

/**
 * Receives a private copy of the current settings and either edits it in
 * place (returning nothing) or returns the complete next settings object.
 * It runs under the store locks, so it must not call back into the store:
 * a store operation called from inside it is refused (`PoolReentryError`).
 */
export type SettingsMutator = (
  settings: PoolSettings,
) => PoolSettings | undefined | Promise<PoolSettings | undefined>

/**
 * Options of `updateSettings`. It names no row, so its failure hook is
 * handed only the failure; like `reorder` it takes the extra locks, then the
 * store locks, and no row or provider-wide lock.
 */
export interface UpdateSettingsOptions {
  /** Called once, awaited, on every non-success path, before the extra locks release. */
  onFailure?: (error: PoolOperationError) => void | Promise<void>
  /** Locks taken, in this order, before the store locks. */
  extraLocks?: readonly PoolLockSpec[]
  /** A per-account edit can require that the account still has the shown generation. */
  expectedRow?: { id: string; credentialEpoch: number | null }
}

export type UpdateSettingsResult = {
  /** The settings now on disk. */
  settings: PoolSettings
  /** `unchanged` when the mutator left the settings as they were; nothing was written. */
  outcome: 'updated' | 'unchanged'
}

function settingsOf(config: Record<string, unknown>): PoolSettings {
  const settings: PoolSettings = {}
  for (const [key, value] of Object.entries(config))
    if (!POOL_OWNED_KEYS.includes(key)) defineKey(settings, key, value)
  return settings
}

/** Sets a key as an own data property, so a `__proto__` key stays a plain key. */
function defineKey(
  target: Record<string, unknown>,
  key: string,
  value: unknown,
): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  })
}

/**
 * The next config: the pool-owned keys exactly as read, every settings key
 * from `next` in its existing position, settings keys `next` dropped left
 * out, and new settings keys appended. The limits envelope is always carried
 * through from disk; ordinary settings mutators do not own that namespace.
 */
function composeConfig(
  config: Record<string, unknown>,
  next: PoolSettings,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(config)) {
    if (POOL_OWNED_KEYS.includes(key) || key === 'commonAuthLimits')
      defineKey(out, key, value)
    else if (Object.hasOwn(next, key)) defineKey(out, key, next[key])
  }
  for (const [key, value] of Object.entries(next))
    if (!Object.hasOwn(config, key)) defineKey(out, key, value)
  return out
}

function settingsRefusal(message: string): PoolOperationError {
  return new PoolOperationError({
    operation: 'updateSettings',
    phase: 'before-first-write',
    retryable: false,
    kind: 'invalid-input',
    message,
  })
}

const settingsCache = createSettingsReadCache<SettingsRead>({
  shouldCache: (result) => result.status !== 'error',
})

/** Reads only the config's settings, without taking a lock or writing anything. */
export function readPoolSettings(rt: StoreRuntime): Promise<SettingsRead> {
  return readPoolSettingsAt(rt.ctx.configPath)
}

/**
 * Reads the settings of the pool config at `configPath`, exactly as a store's
 * `readSettings()` does, without opening a store. It reads only that file: no
 * state file, lock, write or migration. A plugin that has already resolved
 * which config file to trust (for example, after a location check) reads it
 * here rather than opening a second store on it. The file's identity is
 * checked on every call before reusing parsed settings.
 */
export async function readPoolSettingsAt(
  configPath: string,
): Promise<SettingsRead> {
  const read = async ([
    path = configPath,
  ]: string[] = []): Promise<SettingsRead> => {
    const result = await readPoolConfig(path)
    if (result.status === 'error')
      return { status: 'error', file: 'config', reason: result.reason }
    return { status: result.status, settings: settingsOf(result.config) }
  }
  // Native Windows security checks cannot be replaced by a stat fingerprint.
  const result = windowsPrivateFiles
    ? await read()
    : await settingsCache.read([configPath], read)
  return structuredClone(result)
}

/**
 * One locked read-modify-write of the plugin's settings in the config file
 * the pool lives in. The pool must be ready (a pending migration or a load
 * error refuses before the mutator runs). A mutator result that sets a
 * pool-owned key refuses (`invalid-input`) with nothing written; a result
 * equal to the current settings writes nothing. The state file is never
 * touched, and the pool-owned keys are written back exactly as read.
 * commonAuthLimits is also carried through unchanged, even when omitted by
 * the mutator; an explicit change to it refuses before writing anything.
 */
export async function updatePoolSettings(
  rt: StoreRuntime,
  mutator: SettingsMutator,
  options: UpdateSettingsOptions = {},
): Promise<UpdateSettingsResult> {
  assertNotInsideHook('updateSettings')
  const { ctx } = rt
  const onFailure = options.onFailure
  return runOperation(
    ctx,
    'updateSettings',
    undefined,
    onFailure && ((_rowId, error) => onFailure(error)),
    async (locks, progress) => {
      for (const extra of options.extraLocks ?? []) await locks.acquire(extra)
      // `mark` is where the store locks start on the lock stack. They are
      // released at the end of this block, so `onFailure` runs holding only
      // the caller's extra locks, as it does for every other store operation.
      const mark = locks.held.length
      try {
        for (const spec of ctx.storeLocks) await locks.acquire(spec)
        const result = await readPool(ctx)
        if (result.status !== 'ready')
          throw notReadyError(result, 'updateSettings', undefined)
        if (options.expectedRow) {
          const { id, credentialEpoch } = options.expectedRow
          assertCredentialGeneration(
            'updateSettings',
            id,
            result.rows.find((row) => row.id === id),
            credentialEpoch,
          )
        }
        const current = settingsOf(result.config)
        const draft = structuredClone(current)
        const returned = await runInsideHook('updateSettings', () =>
          mutator(draft),
        )
        const next = returned === undefined ? draft : returned
        if (!isRecord(next))
          throw settingsRefusal('the settings mutator must produce an object')
        const owned = POOL_OWNED_KEYS.filter((key) => Object.hasOwn(next, key))
        if (owned.length > 0)
          throw settingsRefusal(
            `settings cannot set the pool-owned key(s) ${owned.join(', ')}`,
          )
        if (
          Object.hasOwn(next, 'commonAuthLimits') &&
          (!Object.hasOwn(current, 'commonAuthLimits') ||
            !isDeepStrictEqual(next.commonAuthLimits, current.commonAuthLimits))
        )
          throw settingsRefusal(
            'settings cannot alter commonAuthLimits; use updateLimitsNamespace',
          )
        const config = composeConfig(result.config, next)
        if (isDeepStrictEqual(settingsOf(config), current))
          return { settings: current, outcome: 'unchanged' }
        const info = { operation: 'updateSettings' as const, rowId: undefined }
        await writeJsonAtomicTracked(
          ctx.configPath,
          config,
          {
            beforeRename: async () => {
              await ctx.onStep?.('before-config-write', info)
              await locks.assertAll()
            },
          },
          invalidateSettingsReads,
        )
        progress.writes++
        await ctx.onStep?.('after-config-write', info)
        return { settings: settingsOf(config), outcome: 'updated' }
      } finally {
        await locks.releaseTo(mark)
      }
    },
  )
}
