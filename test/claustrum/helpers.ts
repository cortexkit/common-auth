import { readFileSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ClaustrumClient,
  type ScopedInventoryRow,
} from '@cortexkit/claustrum-client'
import type { ClaustrumFamily } from '../../src/claustrum/index.ts'
import { makeTempDir } from '../fixtures/scratch.ts'

export const family: ClaustrumFamily = {
  refreshAdapter: 'test-provider',
  category: 'test-native',
}

export interface LogRecord {
  level: 'info' | 'warn' | 'debug'
  message: string
  data?: unknown
}

export function captureLogger() {
  const records: LogRecord[] = []
  return {
    records,
    logger: {
      info: (message: string, data?: unknown) =>
        records.push({ level: 'info', message, data }),
      warn: (message: string, data?: unknown) =>
        records.push({ level: 'warn', message, data }),
      debug: (message: string, data?: unknown) =>
        records.push({ level: 'debug', message, data }),
    },
  }
}

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((next, fail) => {
    resolve = next
    reject = fail
  })
  return { promise, resolve, reject }
}

// `authMethod` is a plain string so tests can send methods that newer vaults
// serve but the oldest supported client (the floor check) does not type.
export function inventoryRow(
  overrides: Partial<Omit<ScopedInventoryRow, 'authMethod'>> & {
    authMethod?: string
  } = {},
): ScopedInventoryRow {
  return {
    id: 'oauth:test:work',
    accountId: 'account-1',
    categories: [family.category],
    credentialType: 'oauth',
    refreshAdapter: family.refreshAdapter,
    serves: ['test-vendor'],
    providerIds: [],
    operations: ['read'],
    state: 'active',
    recordVersion: 1,
    createdAtMs: null,
    ...overrides,
  } as ScopedInventoryRow
}

/**
 * Real vault list shapes, with the client's defaults for optional wire fields.
 * API-key id prefixes use `apikey`, not the internal serving type `api_key`.
 */
// What claustrum-client 0.27 decodes when the vault sends no charge basis.
// Spread, not written inline, so the same fixtures also typecheck against the
// oldest supported client, whose row type has no such members.
export const chargeBasisUnknown = {
  chargeBasis: 'unknown',
  chargeBasisSource: 'unknown',
} as const

export function realApiKeyRow(
  overrides: Partial<ScopedInventoryRow> = {},
): ScopedInventoryRow {
  return {
    id: 'apikey:cerebras',
    categories: ['llm-provider'],
    credentialType: 'apikey',
    providerIds: ['cerebras'],
    authMethod: 'apikey',
    state: 'active',
    recordVersion: 1,
    operations: ['read'],
    serves: [],
    createdAtMs: null,
    ...chargeBasisUnknown,
    ...overrides,
  }
}

export function realOAuthRow(
  overrides: Partial<ScopedInventoryRow> = {},
): ScopedInventoryRow {
  return {
    id: 'oauth:meta',
    categories: ['llm-provider'],
    credentialType: 'oauth',
    providerIds: ['meta'],
    authMethod: 'oauth',
    refreshAdapter: 'meta',
    state: 'active',
    recordVersion: 1,
    operations: ['read'],
    serves: [],
    createdAtMs: null,
    ...chargeBasisUnknown,
    ...overrides,
  }
}

const dirs: string[] = []

/** A fresh directory removed by `cleanupDirs` after each test. */
export async function tempDir(prefix = 'claustrum-'): Promise<string> {
  const dir = await makeTempDir(prefix)
  dirs.push(dir)
  return dir
}

export async function cleanupDirs(): Promise<void> {
  await Promise.all(
    dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  )
}

export async function writeToken(
  dir: string,
  token = '01'.repeat(32),
  name = 'token.json',
): Promise<string> {
  const path = join(dir, name)
  await writeFile(path, JSON.stringify({ token, token_generation: 1 }), {
    mode: 0o600,
  })
  return path
}

/**
 * The grant fields claustrum-client 0.10.0 added to `listScoped`'s reply, as
 * they are when the vault is too old to send them (unknown). Spread into a
 * fake reply so it type-checks against both 0.10.0 and 0.6.2, the oldest
 * client the peer dependency accepts, where the fields do not exist.
 */
export const unknownGrants = {
  grants: undefined,
  grantTuples: undefined,
} as const

/** Version of the installed package, found from its resolved entry point. */
export const claustrumClientVersion = await (async () => {
  let directory = dirname(
    fileURLToPath(import.meta.resolve('@cortexkit/claustrum-client')),
  )
  for (;;) {
    const manifest = await readFile(join(directory, 'package.json'), 'utf8')
      .then((text) => JSON.parse(text) as { name?: string; version?: string })
      .catch(() => undefined)
    if (manifest?.name === '@cortexkit/claustrum-client')
      return manifest.version ?? ''
    const parent = dirname(directory)
    if (parent === directory)
      throw new Error('cannot find the claustrum-client package manifest')
    directory = parent
  }
})()

const [clientMajor = 0, clientMinor = 0, clientPatch = 0] =
  claustrumClientVersion.split('.').map(Number)

/**
 * Whether the installed client decodes `listScoped`'s grant fields, added in
 * 0.10.0. The floor client ignores them and therefore reads them as unknown.
 */
export const clientDecodesGrants = clientMajor > 0 || clientMinor >= 10

/** Whether the installed client treats protocol failures as definitive (0.13+). */
export const clientKeepsDefinitiveErrors = clientMajor > 0 || clientMinor >= 13

/**
 * Whether the installed client decodes the vault's `person_id` on inventory
 * rows and served replies (0.27.2+). Older clients drop it, so every sign-in
 * reads as having no known person.
 */
export const clientDecodesPersonId =
  clientMajor > 0 ||
  clientMinor > 27 ||
  (clientMinor === 27 && clientPatch >= 2)

/**
 * Timers the consumer arms are recorded and fired by the test, so polling
 * pace is asserted from the delays armed rather than from waiting.
 */
export function fakeTimers() {
  interface Timer {
    delay: number
    run: () => void
    done: boolean
    unref(): void
  }
  const armed: Timer[] = []
  return {
    setTimeoutImpl: ((run: () => void, delay: number) => {
      const timer: Timer = { delay, run, done: false, unref() {} }
      armed.push(timer)
      return timer
    }) as unknown as typeof setTimeout,
    clearTimeoutImpl: ((timer: Timer | undefined) => {
      if (timer) timer.done = true
    }) as unknown as typeof clearTimeout,
    /** Delays of the timers armed and not yet fired or cleared. */
    pending: () =>
      armed.filter((timer) => !timer.done).map((timer) => timer.delay),
    fire(delay: number) {
      const timer = armed.find((each) => !each.done && each.delay === delay)
      if (!timer) throw new Error(`no timer armed for ${delay} ms`)
      timer.done = true
      timer.run()
    },
  }
}

/** Finish a no-receipt rejection without paying the request wait in real time. */
export async function exhaustReceiptWait<T>(
  pending: Promise<T>,
  timers: Pick<ReturnType<typeof fakeTimers>, 'pending' | 'fire'>,
  advance?: (ms: number) => void,
): Promise<T> {
  let settled = false
  void pending.then(
    () => {
      settled = true
    },
    () => {
      settled = true
    },
  )
  await until(
    () => settled || timers.pending().includes(10_000),
    'cold receipt wait',
  )
  if (!settled) {
    advance?.(10_000)
    timers.fire(10_000)
  }
  return pending
}

/**
 * Waits for real socket traffic with the mock daemon to land. Some waits also
 * cover a roster commit, which writes owner-only files. On GitHub's Windows
 * runners one of those native creates measured up to about 1 s cold, and three
 * members committing together up to about 4 s, while every lock was taken on
 * the first try (.cortexkit/internal-docs/investigations/windows-roster-commit/).
 * So Windows waits 10 s; if a wait needs more, investigate before raising it.
 */
export async function until(
  predicate: () => boolean,
  what = 'condition',
): Promise<void> {
  const deadline = Date.now() + (process.platform === 'win32' ? 10_000 : 2_000)
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await Bun.sleep(2)
  }
}

/**
 * Whether the installed claustrum-client can watch (0.12.0 and later).
 * `check:claustrum-floor` also runs these tests against 0.6.2, which cannot, so
 * the tests that need a real watching client are skipped there and the
 * fallback tests run instead.
 */
export const clientWatches = 'watchScoped' in ClaustrumClient.prototype

function installedClientVersion(): string | undefined {
  let directory = dirname(
    fileURLToPath(import.meta.resolve('@cortexkit/claustrum-client')),
  )
  while (dirname(directory) !== directory) {
    try {
      const manifest = JSON.parse(
        readFileSync(join(directory, 'package.json'), 'utf8'),
      )
      if (manifest.name === '@cortexkit/claustrum-client')
        return manifest.version
    } catch {}
    directory = dirname(directory)
  }
  return undefined
}

/**
 * Whether the installed claustrum-client puts `requested_grants` on the
 * enrollment wire (0.18.0 and later). The floor job's 0.6.2 drops the field
 * without an error, so the real-wire grant test only runs on 0.18.0 or newer.
 */
export const clientSendsRequestedGrants = (() => {
  const [major = 0, minor = 0] = (installedClientVersion() ?? '0.0.0')
    .split('.')
    .map(Number)
  return major > 0 || minor >= 18
})()
