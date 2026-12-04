import { setTimeout as delay } from 'node:timers/promises'
import {
  AtomicSyncError,
  syncJsonFile,
  writeJsonAtomicTracked,
} from '../fs/atomic-write.js'
import {
  isWindowsSharingViolation,
  readPrivateText,
  windowsPrivateFiles,
} from '../fs/private-files.js'
import { invalidateSettingsReads } from '../fs/settings-read-cache.js'
import { LockContentionError, LockOwnershipError } from '../fs/with-lock.js'
import type { SameAccount } from '../util/account-identity.js'
import {
  type PoolFailurePhase,
  type PoolOperation,
  PoolOperationError,
} from './errors.js'
import { callFailureHook, type PoolLogger } from './hooks.js'
import {
  type LockEnvironment,
  LockStack,
  type PoolLockOptions,
  type PoolLockSpec,
} from './refresh-lock.js'
import { assertNotReserved } from './reserved.js'
import {
  CREDENTIAL_STAMP_KEY,
  classifyConfig,
  classifyState,
  ensureEntries,
  entryIn,
  type FileRead,
  isRecord,
  LEGACY_STORE_VERSION,
  POOL_KEY,
  POOL_ROWS_KEY,
  POOL_SCHEMA_VERSION,
  type PoolRow,
  type ProviderStateCodec,
  type QuotaCodec,
  retireEpochsIn,
  rosterOf,
  rosterRowIn,
  type StoredCredential,
  setEntryIn,
} from './schema.js'
import { completeTornRows, loadRows } from './torn.js'

/** Named points on the write path, for crash and ownership injection. */
export type WriteStep =
  | 'before-config-write'
  | 'after-config-write'
  | 'before-state-write'
  | 'after-state-write'

/** Awaitable pause points on the pull and refresh paths. */
export type HoldPoint = 'refresh-before-provider' | 'pull-before-request'

export interface StoreContext {
  provider: string
  configPath: string
  statePath: string
  codec: QuotaCodec
  /** The provider-state codec; without one no row shows a provider state. */
  providerState?: ProviderStateCodec
  sameAccount?: SameAccount
  now: () => number
  storeLocks: readonly PoolLockSpec[]
  lockDefaults: PoolLockOptions
  lockEnv: LockEnvironment
  logger?: PoolLogger
  onStep?: (
    step: WriteStep,
    info: { operation: PoolOperation; rowId: string | undefined },
  ) => void | Promise<void>
  hold?: (point: HoldPoint, rowId: string) => void | Promise<void>
  /** Ids whose per-row entry a library write dropped in this process. */
  removedIds: Set<string>
  /**
   * When true, rows whose credential stamp is not bound load `unbound` and
   * the operations that use a credential refuse them (see
   * `OpenPoolStoreOptions.requireCredentialStamps`).
   */
  requireCredentialStamps?: boolean
  requireRemovedFingerprint?: boolean
}

export interface Snapshot {
  configExists: boolean
  stateExists: boolean
  config: Record<string, unknown>
  state: Record<string, unknown>
  rows: PoolRow[]
}

export type ReadResult =
  | ({ status: 'ready' } & Snapshot)
  | { status: 'pending-migration'; config: Record<string, unknown> }
  | {
      status: 'error'
      file: 'config' | 'state'
      reason: string
      kind?: 'snapshot-contended'
      retryable?: true
    }

// About 1 s in total. A replace usually clears in milliseconds, but an
// OpenCode 2 turn ends if the first pool read of a request fails, and a
// scanner opening the new file can hold it longer.
const sharingRetryDelays = [5, 10, 20, 40, 80, 160, 320, 400]

async function readText(path: string): Promise<string | undefined> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await readPrivateText(path, windowsPrivateFiles)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      const wait = sharingRetryDelays[attempt]
      // An atomic replace can briefly block a Windows read. Permission
      // refusals are not evidence of a replace and must still surface at once.
      if (wait === undefined || !isWindowsSharingViolation(error)) throw error
      await delay(wait)
    }
  }
}

function parseFile(text: string | undefined): FileRead {
  if (text === undefined) return { exists: false }
  try {
    return { exists: true, value: JSON.parse(text) }
  } catch (parseError) {
    return { exists: true, parseError }
  }
}

/** Settings need only the config classification, not a joined roster snapshot. */
export async function readPoolConfig(path: string) {
  return classifyConfig(parseFile(await readText(path)))
}

/**
 * Validate config/state/config bytes without locks. Roster replacement writes
 * config before deleting old state credentials. Re-read a changed config so an
 * old roster cannot be paired with state from which its accounts were removed.
 */
export async function readPool(ctx: StoreContext): Promise<ReadResult> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let configText: string | undefined
    let stateText: string | undefined
    let checkedConfigText: string | undefined
    try {
      configText = await readText(ctx.configPath)
      stateText = await readText(ctx.statePath)
      checkedConfigText = await readText(ctx.configPath)
    } catch (error) {
      if (isWindowsSharingViolation(error)) break
      throw error
    }
    if (configText !== checkedConfigText) {
      if (attempt < 2) await delay(2 + Math.floor(Math.random() * 4))
      continue
    }
    const config = classifyConfig(parseFile(configText))
    if (config.status === 'error')
      return { status: 'error', file: 'config', reason: config.reason }
    const state = classifyState(parseFile(stateText))
    if (state.status === 'error')
      return { status: 'error', file: 'state', reason: state.reason }
    if (config.status === 'pending-migration')
      return { status: 'pending-migration', config: config.config }
    return {
      status: 'ready',
      configExists: config.exists,
      stateExists: state.exists,
      config: config.config,
      state: state.state,
      rows: loadRows(config.config, state.state, ctx.codec, {
        requireCredentialStamps: ctx.requireCredentialStamps === true,
        ...(ctx.providerState ? { providerState: ctx.providerState } : {}),
      }),
    }
  }
  return {
    status: 'error',
    file: 'config',
    kind: 'snapshot-contended',
    retryable: true,
    reason: 'The store was changing; retry the operation once writes settle.',
  }
}

/** The refusal for a pool that is not ready, as a failure value. */
export function notReadyError(
  result: Exclude<ReadResult, { status: 'ready' }>,
  operation: PoolOperation,
  rowId: string | undefined,
  phase: PoolFailurePhase = 'before-first-write',
): PoolOperationError {
  if (result.status === 'error' && result.kind === 'snapshot-contended')
    return new PoolOperationError({
      operation,
      ...(rowId !== undefined ? { rowId } : {}),
      phase,
      kind: 'snapshot-contended',
      retryable: true,
      message: result.reason,
    })
  return new PoolOperationError({
    operation,
    ...(rowId !== undefined ? { rowId } : {}),
    phase,
    retryable: false,
    kind:
      result.status === 'pending-migration'
        ? 'pending-migration'
        : 'load-error',
    message:
      result.status === 'pending-migration'
        ? 'the config holds a legacy roster that has not been migrated into the pool'
        : `${result.file} file cannot be loaded: ${result.reason}`,
  })
}

/** What an operation has written so far; decides the failure phase. */
export interface Progress {
  writes: number
  /** The roster config was renamed into place, or its committed receipt was found. */
  publicationDecided?: true
  /** The credential the operation's state write put on disk, once it has. */
  committed?: StoredCredential
}

/**
 * One locked read-modify-write. The store locks are pushed onto the caller's
 * lock stack, so the ownership assertion before each write covers the outer
 * row, provider-wide and extra locks as well; they are released when the
 * transaction ends, whatever happens.
 */
export class Transaction {
  config: Record<string, unknown>
  state: Record<string, unknown>

  constructor(
    private readonly ctx: StoreContext,
    readonly snapshot: Snapshot,
    private readonly locks: LockStack,
    private readonly progress: Progress,
    readonly info: {
      operation: PoolOperation
      rowId: string | undefined
    },
  ) {
    this.config = structuredClone(snapshot.config)
    this.state = structuredClone(snapshot.state)
  }

  /**
   * The rows as every reader loads them: a row torn between the writes of a
   * replace is shown as that replace leaves it once completed (see
   * `PoolRow.torn`).
   */
  rows(): PoolRow[] {
    return loadRows(this.config, this.state, this.ctx.codec, {
      requireCredentialStamps: this.ctx.requireCredentialStamps === true,
      ...(this.ctx.providerState
        ? { providerState: this.ctx.providerState }
        : {}),
    })
  }

  row(id: string): PoolRow | undefined {
    return this.rows().find((row) => row.id === id)
  }

  /** Read the config marker, or an orphan's stamp; never use a caller's reservation. */
  reservation(id: string): unknown {
    if (this.rosterRow(id)) {
      const entry = this.entry(id)
      return entry && Object.hasOwn(entry, 'staged') ? entry.staged : undefined
    }
    const stamp = this.stateAccount(id)?.[CREDENTIAL_STAMP_KEY]
    return isRecord(stamp) && Object.hasOwn(stamp, 'staged')
      ? stamp.staged
      : undefined
  }

  assertNotStaged(id: string): void {
    assertNotReserved(this.info.operation, id, this.reservation(id))
  }

  roster(): unknown[] {
    if (!Array.isArray(this.config.accounts)) this.config.accounts = []
    return this.config.accounts as unknown[]
  }

  /** The first roster row with this id (the one the pool loads). */
  rosterRow(id: string): Record<string, unknown> | undefined {
    this.roster()
    return rosterRowIn(this.config, id)
  }

  /**
   * Drops every roster row carrying this id. The row's per-row entry goes with
   * it on the next `commitConfig`, which drops entries for ids no longer in
   * the roster. Returns how many roster rows were dropped.
   */
  dropRosterRows(id: string): number {
    const roster = this.roster()
    const kept = roster.filter((raw) => !(isRecord(raw) && raw.id === id))
    this.config.accounts = kept
    return roster.length - kept.length
  }

  entries(): Record<string, unknown> {
    return ensureEntries(this.config)
  }

  entry(id: string): Record<string, unknown> | undefined {
    this.entries()
    return entryIn(this.config, id)
  }

  setEntry(id: string, entry: Record<string, unknown>): void {
    setEntryIn(this.config, id, entry)
  }

  /**
   * Writes the config of every row torn between the writes of a replace, or
   * of a write recording or restamping its identity, as that write would have left it
   * (see `completeTornRows`), in one config
   * write ahead of the operation's own. The write is counted apart from the
   * operation's: it is setup, like a pull giving a row its entry, so a later
   * refusal still reports `before-first-write`.
   */
  async completeTorn(): Promise<void> {
    const { config, torn } = completeTornRows(
      this.config,
      this.state,
      this.ctx.codec,
      { requireCredentialStamps: this.ctx.requireCredentialStamps === true },
    )
    if (torn.length === 0) return
    this.config = config
    await this.commitConfig({ counted: false })
  }

  stateAccount(id: string): Record<string, unknown> | undefined {
    const accounts = isRecord(this.state.accounts) ? this.state.accounts : {}
    const entry = Object.hasOwn(accounts, id) ? accounts[id] : undefined
    return isRecord(entry) ? entry : undefined
  }

  /** Drops the row's credential and runtime fields from the state file's accounts. */
  dropStateAccount(id: string): void {
    if (isRecord(this.state.accounts) && Object.hasOwn(this.state.accounts, id))
      delete this.state.accounts[id]
  }

  setStateAccount(id: string, fields: Record<string, unknown>): void {
    if (!isRecord(this.state.accounts)) this.state.accounts = {}
    Object.defineProperty(this.state.accounts, id, {
      value: fields,
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }

  /**
   * Writes the config: legacy `version: 1` and the legacy roster beside
   * `commonAuthPool`, every other top-level key and every unrecognised pool
   * key untouched. Entries for ids no longer in the roster are dropped here,
   * and remembered so the id is not reused in this process. Every id the
   * write drops (a roster row the files held when the transaction read them,
   * or an entry left without one) has its epoch recorded in the config (see
   * `retireEpochsIn`), which is what keeps a later `add` of the id, from any
   * process, past every epoch an attribution could name.
   */
  async commitConfig(
    options: {
      counted?: boolean
      durable?: boolean
      publicationDecision?: boolean
      /** Runs synchronously at the rename, before any post-write hook. */
      onCommitted?: () => void
    } = {},
  ): Promise<void> {
    const roster = this.roster()
    const rosterIds = new Set<string>()
    for (const raw of roster)
      if (isRecord(raw) && typeof raw.id === 'string') rosterIds.add(raw.id)
    const dropped = new Set<string>()
    for (const raw of rosterOf(this.snapshot.config))
      if (isRecord(raw) && typeof raw.id === 'string' && !rosterIds.has(raw.id))
        dropped.add(raw.id)
    for (const id of Object.keys(this.entries()))
      if (!rosterIds.has(id)) dropped.add(id)
    retireEpochsIn(this.config, dropped)
    const entries = this.entries()
    const kept: Record<string, unknown> = {}
    for (const [id, entry] of Object.entries(entries)) {
      if (rosterIds.has(id)) {
        Object.defineProperty(kept, id, {
          value: entry,
          enumerable: true,
          writable: true,
          configurable: true,
        })
      }
    }
    const pool = this.config[POOL_KEY] as Record<string, unknown>
    const next: Record<string, unknown> = {
      ...this.config,
      version: LEGACY_STORE_VERSION,
      accounts: roster,
      [POOL_KEY]: {
        ...pool,
        schemaVersion: POOL_SCHEMA_VERSION,
        [POOL_ROWS_KEY]: kept,
      },
    }
    await this.write(
      this.ctx.configPath,
      next,
      'config',
      options.counted ?? true,
      options.durable ?? false,
      () => {
        if (options.publicationDecision) this.markPublicationDecision()
        for (const id of dropped) this.ctx.removedIds.add(id)
        this.config = next
        options.onCommitted?.()
      },
    )
    this.config = next
  }

  /** Writes the state: every unrecognised top-level and per-row key kept. */
  async commitState(
    committed?: StoredCredential,
    options: { durable?: boolean } = {},
  ): Promise<void> {
    const next: Record<string, unknown> = {
      ...this.state,
      version: LEGACY_STORE_VERSION,
      accounts: isRecord(this.state.accounts) ? this.state.accounts : {},
    }
    await this.write(
      this.ctx.statePath,
      next,
      'state',
      true,
      options.durable ?? false,
    )
    this.state = next
    if (committed) this.progress.committed = committed
  }

  async assertAll(): Promise<void> {
    await this.locks.assertAll()
  }

  async syncState(): Promise<void> {
    await this.assertAll()
    try {
      if (this.snapshot.stateExists) await syncJsonFile(this.ctx.statePath)
    } catch (cause) {
      throw new PoolOperationError({
        operation: this.info.operation,
        rowId: this.info.rowId,
        phase: 'before-first-write',
        kind: 'publication-sync',
        retryable: true,
        message:
          'Publication sync failed before the decision; nothing was written. Retry the same plan.',
        cause,
      })
    }
  }

  markPublicationDecision(): void {
    this.progress.publicationDecided = true
  }

  async syncConfig(): Promise<void> {
    await this.assertAll()
    await syncJsonFile(this.ctx.configPath)
  }

  private async write(
    path: string,
    value: unknown,
    file: 'config' | 'state',
    counted = true,
    durable = false,
    onRenamed?: () => void,
  ): Promise<void> {
    await writeJsonAtomicTracked(
      path,
      value,
      {
        durable,
        beforeRename: async () => {
          await this.ctx.onStep?.(`before-${file}-write`, this.info)
          // Ownership is proved immediately before the rename, on every lease.
          await this.locks.assertAll()
        },
      },
      () => {
        if (file === 'config') invalidateSettingsReads()
        if (counted) this.progress.writes++
        onRenamed?.()
      },
    )
    await this.ctx.onStep?.(`after-${file}-write`, this.info)
  }
}

/** What `initializePool` did. */
export type InitializeOutcome = 'initialized' | 'already-ready'

/**
 * Adds the pool key to a config that holds a legacy roster without one, under
 * the store-lock list, in one config write: `commonAuthPool` with the schema
 * version and no row entries, the legacy roster and every other top-level key
 * kept, except the keys named in `dropKeys`. The state file is not touched.
 * This is the only write the store makes to a pending-migration config; it is
 * where a plugin's migration starts, and every later row goes through the
 * ordinary operations. A config that is already a pool is left alone; a load
 * error refuses.
 */
export async function initializePool(
  ctx: StoreContext,
  dropKeys: readonly string[],
): Promise<InitializeOutcome> {
  const locks = new LockStack(ctx.lockDefaults, ctx.lockEnv)
  const progress: Progress = { writes: 0 }
  try {
    for (const spec of ctx.storeLocks) await locks.acquire(spec)
    const result = await readPool(ctx)
    if (result.status === 'error')
      throw notReadyError(result, 'initialize', undefined)
    if (result.status === 'ready') return 'already-ready'
    // Copy unknown members as data: assigning __proto__ on a plain object
    // would change its prototype instead of preserving the member.
    const next: Record<string, unknown> = Object.create(null)
    for (const [key, value] of Object.entries(result.config))
      if (!dropKeys.includes(key)) next[key] = value
    next.version = LEGACY_STORE_VERSION
    next[POOL_KEY] = { schemaVersion: POOL_SCHEMA_VERSION, [POOL_ROWS_KEY]: {} }
    const info = { operation: 'initialize' as const, rowId: undefined }
    await writeJsonAtomicTracked(
      ctx.configPath,
      next,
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
    return 'initialized'
  } catch (error) {
    throw toFailure(error, 'initialize', undefined, progress)
  } finally {
    await locks.releaseAll()
  }
}

/**
 * Runs `fn` under the store-lock list. The pool must be ready: a pending
 * migration or a load error refuses before anything is written. Unless
 * `completeTorn` is false, rows torn between the writes of a replace are
 * completed first, so `fn` never sees one; the writes that only record
 * readings or reorder the roster opt out and leave such rows as they are.
 */
export async function withTransaction<T>(
  ctx: StoreContext,
  locks: LockStack,
  progress: Progress,
  info: { operation: PoolOperation; rowId: string | undefined },
  fn: (tx: Transaction) => Promise<T>,
  options: { completeTorn?: boolean } = {},
): Promise<T> {
  const mark = locks.held.length
  try {
    for (const spec of ctx.storeLocks) await locks.acquire(spec)
    const result = await readPool(ctx)
    if (result.status !== 'ready')
      throw notReadyError(
        result,
        info.operation,
        info.rowId,
        progress.writes > 0 ? 'after-first-write' : 'before-first-write',
      )
    const tx = new Transaction(ctx, result, locks, progress, info)
    if (
      info.rowId !== undefined &&
      !['add', 'remove', 'pull', 'publishRoster', 'enable', 'disable'].includes(
        info.operation,
      )
    )
      tx.assertNotStaged(info.rowId)
    if (options.completeTorn ?? true) await tx.completeTorn()
    return await fn(tx)
  } finally {
    await locks.releaseTo(mark)
  }
}

/** Maps anything thrown inside an operation onto the one failure value. */
export function toFailure(
  error: unknown,
  operation: PoolOperation,
  rowId: string | undefined,
  progress: Progress,
): PoolOperationError {
  const phase: PoolFailurePhase =
    operation === 'pull'
      ? 'pull'
      : progress.writes > 0
        ? 'after-first-write'
        : 'before-first-write'
  const committed =
    phase === 'after-first-write' ? progress.committed : undefined
  if (operation === 'publishRoster' && progress.publicationDecided)
    return new PoolOperationError({
      operation,
      ...(rowId !== undefined ? { rowId } : {}),
      phase,
      kind: 'publication-incomplete',
      retryable: true,
      message:
        'The publication may already be decided. Replay the same plan or check publication(operationId).',
      cause: error,
    })
  if (operation === 'publishRoster' && error instanceof AtomicSyncError)
    return new PoolOperationError({
      operation,
      ...(rowId !== undefined ? { rowId } : {}),
      phase,
      kind: 'publication-sync',
      retryable: true,
      message:
        'Publication sync failed before the decision; nothing was written. Retry the same plan.',
      cause: error,
    })
  if (error instanceof PoolOperationError) {
    if (
      error.phase === phase &&
      error.rowId === rowId &&
      error.operation === operation &&
      error.committed === committed
    )
      return error
    return new PoolOperationError({
      operation,
      ...(rowId !== undefined ? { rowId } : {}),
      phase: error.kind === 'after-persist-hook' ? error.phase : phase,
      retryable: error.retryable,
      kind: error.kind,
      ...((error.committed ?? committed)
        ? { committed: error.committed ?? committed }
        : {}),
      message: error.message,
      ...(error.cause !== undefined ? { cause: error.cause } : {}),
    })
  }
  const base = {
    operation,
    ...(rowId !== undefined ? { rowId } : {}),
    phase,
    ...(committed ? { committed } : {}),
    cause: error,
  }
  if (error instanceof LockOwnershipError)
    return new PoolOperationError({
      ...base,
      retryable: true,
      kind: 'lock-ownership',
      message:
        phase === 'after-first-write'
          ? `${operation} lost a lease after its first write; the intermediate stays on disk`
          : `${operation} lost a lease before writing; nothing was written`,
    })
  if (error instanceof LockContentionError)
    return new PoolOperationError({
      ...base,
      retryable: true,
      kind: 'lock-contention',
      message: error.message,
    })
  return new PoolOperationError({
    ...base,
    retryable: false,
    kind: 'unexpected',
    message: error instanceof Error ? error.message : String(error),
  })
}

/**
 * The frame every lock-holding operation runs in: failures are mapped onto
 * the failure value, handed to the failure hook while the outer locks are
 * still held (the store locks are already released), and rethrown; every
 * lock is released afterwards. `rowId` is undefined for an operation that
 * names no row (`reorder`).
 */
export async function runOperation<T, R extends string | undefined = string>(
  ctx: StoreContext,
  operation: PoolOperation,
  rowId: R,
  onFailure:
    | ((rowId: R, error: PoolOperationError) => void | Promise<void>)
    | undefined,
  body: (locks: LockStack, progress: Progress) => Promise<T>,
): Promise<T> {
  const locks = new LockStack(ctx.lockDefaults, ctx.lockEnv)
  const progress: Progress = { writes: 0 }
  try {
    return await body(locks, progress)
  } catch (error) {
    const failure = toFailure(error, operation, rowId, progress)
    if (failure.kind !== 'after-persist-hook')
      await callFailureHook(operation, onFailure, rowId, failure, ctx.logger)
    throw failure
  } finally {
    await locks.releaseAll()
  }
}
