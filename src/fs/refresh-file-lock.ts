import { randomUUID } from 'node:crypto'
import type { BigIntStats, Stats } from 'node:fs'
import {
  link,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  unlink,
} from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { createLogger } from '../logger/index.js'
import {
  DisappearedLockRecordError,
  isWindowsAccessDeniedCreate,
  isWindowsAccessDeniedEvictionDirectory,
  isWindowsAccessDeniedRead,
  readLockRecord,
} from './lock-record.js'
import {
  createPrivateBytes,
  createPrivateDirectoryExclusive,
  ensurePrivateDirectory,
  isWindowsSharingViolation,
  PrivateFileError,
  privateOperation,
  readPrivateText,
  verifyPrivate,
  windowsPrivateFiles,
  writePrivateAtomic,
} from './private-files.js'
import { LockOwnershipError, lockPathFor } from './with-lock.js'

type LeaseCreationTestHooks = {
  beforeWrite?: (path: string) => void | Promise<void>
  beforeLink?: (tempPath: string, lockPath: string) => void | Promise<void>
}
let leaseCreationTestHooks: LeaseCreationTestHooks | undefined
/** Test-only creation faults; not re-exported from the public fs entry point. */
export function setLeaseCreationTestHooksForTest(
  hooks?: LeaseCreationTestHooks,
): void {
  leaseCreationTestHooks = hooks
}

async function createExclusiveText(path: string, text: string): Promise<void> {
  // Publish only a complete owner record. A crash before link leaves at most
  // an orphaned staging file, never an ownerless lease at the lock path.
  const tempPath = `${path}.${randomUUID()}.tmp`
  let handle: Awaited<ReturnType<typeof open>> | undefined
  try {
    handle = await open(tempPath, 'wx', 0o600)
    try {
      if (leaseCreationTestHooks?.beforeWrite)
        await leaseCreationTestHooks.beforeWrite(tempPath)
      await handle.writeFile(text, 'utf8')
    } finally {
      await handle.close()
    }
    try {
      if (leaseCreationTestHooks?.beforeLink)
        await leaseCreationTestHooks.beforeLink(tempPath, path)
      await link(tempPath, path)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (
        code !== 'EPERM' &&
        code !== 'ENOTSUP' &&
        code !== 'EOPNOTSUPP' &&
        code !== 'EXDEV'
      )
        throw error
      // Filesystems without hard links still use exclusive create then write.
      // A crash can leave an incomplete lease there, but locking stays available.
      await writeExclusiveText(path, text)
    }
  } finally {
    if (handle) await rm(tempPath, { force: true }).catch(() => {})
  }
}

/**
 * Create a new owner-only file and write `text` into it, failing with EEXIST if
 * the file already exists. Writing through the handle rather than path-based
 * `writeFile(path, …, { flag: 'wx' })` matters: Bun's path form also truncates
 * the file it has just created, and on some Linux filesystems (XFS under load)
 * that redundant ftruncate stalls for hundreds of milliseconds, inside every
 * lock acquisition.
 */
async function writeExclusiveText(path: string, text: string): Promise<void> {
  const handle = await open(path, 'wx', 0o600)
  let createdStat: Awaited<ReturnType<typeof handle.stat>> | undefined
  try {
    createdStat = await handle.stat()
  } catch {
    createdStat = undefined
  }
  try {
    if (leaseCreationTestHooks?.beforeWrite)
      await leaseCreationTestHooks.beforeWrite(path)
    await handle.writeFile(text, 'utf8')
  } catch (error) {
    // A failed write after an exclusive create leaves a partial file behind.
    // Remove only the file just created: when a contender has meanwhile
    // replaced the path, the identities differ and the successor is left
    // alone. Removal failures must never mask the original write error.
    try {
      const current = await lstat(path).catch(() => undefined)
      if (
        createdStat &&
        current &&
        current.dev === createdStat.dev &&
        current.ino === createdStat.ino
      ) {
        await rm(path, { force: true }).catch(() => {})
      }
    } catch {
      // Best effort only; the original error below explains the failure.
    }
    throw error
  } finally {
    await handle.close()
  }
}

// Lease owner records are staged in sibling files named
// `<lock file name>.<random UUID>.tmp` before they are linked or renamed into
// place: by createExclusiveText and by renewal, whose Windows branch uses
// writePrivateAtomic's default staging name of the same shape. Each writer
// removes its staging file when it finishes, but a process killed between
// creating the file and that cleanup leaves it behind for good, since nothing
// else ever reads that name. The sweep below removes only such leftovers.
const STAGING_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
// A staging file records the expiry of the lease it was about to publish,
// which is always in the future while its writer is alive. Requiring the
// expiry to be at least a lease TTL in the past, and never less than this
// floor, keeps a live writer's file safe even if wall clocks disagree.
const STAGING_SWEEP_MIN_AGE_MS = 10 * 60_000
// Bounds the work one sweep does; any remainder is left for a later process.
const STAGING_SWEEP_MAX_CANDIDATES = 256
// A complete owner record is under 100 bytes; anything far larger is not one.
const STAGING_SWEEP_MAX_BYTES = 4_096

// Lock paths already swept by this process. Sweeping once per process keeps
// the directory listing off the hot path of every later acquisition.
const sweptLockPaths = new Set<string>()
const pendingStagingSweeps = new Set<Promise<void>>()

type StagingSweepTestHooks = {
  readdir?: (directory: string) => Promise<string[]>
  beforeUnlink?: (path: string) => void | Promise<void>
  unlink?: (path: string) => Promise<void>
}
let stagingSweepTestHooks: StagingSweepTestHooks | undefined
/** Test-only sweep faults; not re-exported from the public fs entry point. */
export function setStagingSweepTestHooksForTest(
  hooks?: StagingSweepTestHooks,
): void {
  stagingSweepTestHooks = hooks
}
/** Tests only: wait for every staging sweep started so far to finish. */
export async function settleStagingSweepsForTest(): Promise<void> {
  while (pendingStagingSweeps.size > 0)
    await Promise.all([...pendingStagingSweeps])
}
/** Tests only: let the next acquisition of every lock path sweep again. */
export function forgetStagingSweepsForTest(): void {
  sweptLockPaths.clear()
}

function isStagingName(name: string, lockName: string): boolean {
  const prefix = `${lockName}.`
  const suffix = '.tmp'
  if (!name.startsWith(prefix) || !name.endsWith(suffix)) return false
  return STAGING_UUID.test(name.slice(prefix.length, -suffix.length))
}

function sameStagingFile(a: Stats, b: Stats): boolean {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.birthtimeMs === b.birthtimeMs
  )
}

/**
 * Read the owner record a staging file holds, or undefined when the path is
 * not a plain file holding exactly a complete `{ownerId, expiresAt}` record.
 * Returns the lstat identity the record was read from, for the unlink fence.
 */
async function readStagedOwner(path: string) {
  const before = await lstat(path)
  if (!before.isFile() || before.isSymbolicLink()) return undefined
  if (before.size > STAGING_SWEEP_MAX_BYTES) return undefined
  const handle = await open(path, 'r')
  let text: string
  try {
    // The path could be swapped between the lstat and the open; read only
    // when the opened file is the one the lstat described.
    if (!sameStagingFile(before, await handle.stat())) return undefined
    text = await handle.readFile('utf8')
  } finally {
    await handle.close()
  }
  let record: unknown
  try {
    record = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!record || typeof record !== 'object' || Array.isArray(record))
    return undefined
  const keys = Object.keys(record).sort()
  if (keys.length !== 2 || keys[0] !== 'expiresAt' || keys[1] !== 'ownerId')
    return undefined
  const { ownerId, expiresAt } = record as {
    ownerId: unknown
    expiresAt: unknown
  }
  if (typeof ownerId !== 'string' || !STAGING_UUID.test(ownerId))
    return undefined
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt))
    return undefined
  return { identity: before, expiresAt }
}

async function sweepAbandonedStaging(
  lockPath: string,
  ttlMs: number,
  now: () => number,
): Promise<void> {
  const directory = dirname(lockPath)
  const lockName = basename(lockPath)
  const hooks = stagingSweepTestHooks
  const names = await (hooks?.readdir ?? readdir)(directory)
  const candidates = names
    .filter((name) => isStagingName(name, lockName))
    .slice(0, STAGING_SWEEP_MAX_CANDIDATES)
  const marginMs = Math.max(
    Number.isFinite(ttlMs) ? ttlMs : 0,
    STAGING_SWEEP_MIN_AGE_MS,
  )
  for (const name of candidates) {
    const path = join(directory, name)
    try {
      // A file written within the margin belongs to a writer that may be
      // alive, so don't even open it; the record's expiry still decides.
      if (now() - (await lstat(path)).mtimeMs < marginMs) continue
      const staged = await readStagedOwner(path)
      if (!staged || !(staged.expiresAt < now() - marginMs)) continue
      if (hooks?.beforeUnlink) await hooks.beforeUnlink(path)
      // Remove only the file that was read: a name reused since then keeps
      // its new contents. Inode numbers can be reused at once after an
      // unlink, so the record is read again as well as the identity compared.
      const current = await readStagedOwner(path)
      if (
        !current ||
        !sameStagingFile(staged.identity, current.identity) ||
        !(current.expiresAt < now() - marginMs)
      )
        continue
      await (hooks?.unlink ?? unlink)(path)
    } catch {
      // Each leftover is independent; a vanished or unreadable one is skipped.
    }
  }
}

/**
 * Start a background sweep of abandoned staging files beside `lockPath`, at
 * most once per process per lock path. Called after this process acquires the
 * lock, so no other cooperating process sweeps the same name at that moment.
 * The sweep never delays or fails the acquisition: every error is ignored.
 */
function startStagingSweep(
  lockPath: string,
  ttlMs: number,
  now: () => number,
): void {
  if (sweptLockPaths.has(lockPath)) return
  sweptLockPaths.add(lockPath)
  const sweep = Promise.resolve()
    .then(() => sweepAbandonedStaging(lockPath, ttlMs, now))
    .catch(() => {})
  pendingStagingSweeps.add(sweep)
  void sweep.finally(() => pendingStagingSweeps.delete(sweep))
}

const setRefreshLockRenewalTimeout = globalThis.setTimeout.bind(globalThis)
const clearRefreshLockRenewalTimeout = globalThis.clearTimeout.bind(globalThis)

// A concurrent contender renaming the freshly-created eviction-marker directory
// away surfaces the vanished parent differently per platform: ENOENT on Linux,
// EINVAL or ENOTDIR on macOS/APFS. All three mean the marker is no longer ours
// to hold — a lost race the caller should retry, not a fatal lock error.
export function isLostMarkerRaceError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code
  return (
    code === 'ENOENT' ||
    (!windowsPrivateFiles && (code === 'EINVAL' || code === 'ENOTDIR'))
  )
}

/** Test-only fault injection between marker mkdir and owner.json write. */
export interface EvictionMarkerTestHooks {
  /** Runs after the exclusive mkdir (and identity capture) before owner write. */
  beforeOwnerWrite?: (
    evictPath: string,
    ownerPath: string,
  ) => Promise<void> | void
  /** Throw to fail the owner write; return an error to throw it. */
  failOwnerWrite?: (
    evictPath: string,
    ownerPath: string,
  ) => Promise<unknown> | unknown
  /** Runs after stale recovery's last identity check, before its rename. */
  beforeStaleRename?: (evictPath: string) => Promise<void> | void
  /** Runs after stale recovery's rename, before the claim is checked. */
  afterStaleRename?: (
    evictPath: string,
    claimedPath: string,
  ) => Promise<void> | void
  /** Runs before a holder looks again for a marker it missed at release. */
  beforeMarkerReturnCheck?: (evictPath: string) => Promise<void> | void
  /** Runs after an evictor's last ownership check, before it deletes the lock. */
  beforeStaleLockRemove?: (lockPath: string) => Promise<void> | void
}
let evictionMarkerTestHooks: EvictionMarkerTestHooks | undefined
/**
 * Tests only: inject failures, pauses or directory replacements between the
 * filesystem steps of eviction and stale-marker recovery. Production never
 * sets this.
 * Not exported from the fs entry point, so it is not part of the public API.
 */
export function setEvictionMarkerTestHooksForTest(
  hooks?: EvictionMarkerTestHooks,
): void {
  evictionMarkerTestHooks = hooks
}

type MarkerDirectoryIdentity = {
  dev: number
  ino: number
  birthtimeMs: number
}

function sameMarkerDirectory(
  created: MarkerDirectoryIdentity,
  current: MarkerDirectoryIdentity,
): boolean {
  if (created.dev !== current.dev || created.ino !== current.ino) return false
  // Windows reports the directory identity as a file id that can be 0; fall
  // back to creation time so a reused id does not look like the same directory.
  if (created.ino === 0 && created.birthtimeMs !== current.birthtimeMs)
    return false
  return true
}

/** Starts `MarkerSnapshot.owner` when owner.json could be read. */
const OWNER_RECORD = 'record:'

/** One observation of a marker directory: which directory it is, and whose. */
type MarkerSnapshot = {
  // Nanosecond and 64-bit values: rounded ones could make two markers equal.
  stats: Pick<
    BigIntStats,
    'dev' | 'ino' | 'birthtimeNs' | 'mtimeNs' | 'ctimeNs'
  >
  /** The text of owner.json, or why there is none. */
  owner: string
}

/**
 * Whether nothing replaced or changed the marker between two observations.
 * `renamed` says that this process renamed it in between.
 */
function sameMarkerSnapshot(
  measured: MarkerSnapshot,
  current: MarkerSnapshot,
  renamed = false,
): boolean {
  const before = measured.stats
  const after = current.stats
  // Some filesystems give a renamed directory a new inode number. An owner
  // record holds its marker's random id, so the same record is enough there.
  // An empty one can belong to any marker whose owner is just being written.
  if (
    renamed &&
    measured.owner.startsWith(OWNER_RECORD) &&
    measured.owner !== OWNER_RECORD
  )
    return measured.owner === current.owner
  // An inode number can be reused at once for a replacement, and a holder
  // that was slow to write owner.json changes a directory it never replaced.
  // The times and the owner record cover both.
  return (
    before.dev === after.dev &&
    before.ino === after.ino &&
    before.mtimeNs === after.mtimeNs &&
    // Where the filesystem or runtime records no creation time, the change
    // time can be reported in its place, and a rename updates that one. After
    // a rename such a value says nothing about the directory.
    (before.birthtimeNs === after.birthtimeNs ||
      (renamed && after.birthtimeNs === after.ctimeNs)) &&
    measured.owner === current.owner
  )
}

/**
 * How long stale recovery repeats a rename that Windows refuses. Windows can
 * refuse to rename a directory while another process has a file in it open, and
 * every contender briefly opens owner.json to read who holds the marker.
 */
const WINDOWS_CLAIM_RETRY_MS = 250

/** Pauses before each further look for a marker that is missing at release. */
const MARKER_RETURN_CHECKS_MS = [5, 25] as const

/**
 * An ownerless marker older than this is recoverable without waiting for the
 * full eviction TTL. Honest holders write owner.json within tens of
 * milliseconds of the mkdir, so one second leaves wide margin for slow Windows
 * filesystems while still bounding the stall from a crashed holder.
 */
const OWNERLESS_MARKER_GRACE_MS = 1_000

export interface LockLoss {
  readonly reason:
    | 'taken-over'
    | 'expired'
    | 'unreadable'
    | 'renewal-failed'
    | 'marker-lost'
  readonly expectedOwnerId: string
  readonly observedOwnerId?: string
  readonly observedExpiresAt?: number
}

export interface RefreshFileLock {
  readonly ownerId: string
  assertOwned(): Promise<void>
  /** Abort stops release retries; the unrenewed lease is left to expire by TTL. */
  release(signal?: AbortSignal): Promise<void>
  /** Resolves once on detected loss; remains pending after an owner's release. */
  whenLost(): Promise<LockLoss>
  hasLost(): boolean
}

type RefreshFileLockOptions = {
  name: string
  ttlMs: number
  /**
   * File the lock is named after. Required: the lock and the write it guards
   * must target the same file, and a default resolved in here could only ever
   * be one host's path.
   */
  path: string
  renew?: boolean
  renewIntervalMs?: number
  /** Notifies a live-owner refusal without awaiting; observer failures are ignored. */
  onContended?: () => void
  /** Synchronous, never awaited; throws and returned promise/thenable rejections are isolated. */
  onRenewalTimer?: (event: 'scheduled' | 'cancelled') => void
  onStep?: (
    step:
      | 'stale-marker-stat'
      | 'stale-marker-claimed'
      | 'stale-lock-observed'
      | 'lease-contention-read-ready'
      | 'lock-read-ready'
      | 'lock-missing'
      | 'stale-lock-confirmed'
      | 'stale-lock-removed'
      | 'stale-lock-recreated'
      | 'eviction-marker-acquired'
      | 'renewal-owner-confirmed'
      | 'renewal-marker-unavailable'
      | 'renewal-write-fenced'
      | 'renewal-write-ready'
      | 'renewal-write-finished'
      | 'relinquish-read'
      | 'renewal-finished'
      | 'release-owner-confirmed',
  ) => void | Promise<void>
}

/** Filesystem leases share wall time across all callers and processes. */
export function acquireRefreshFileLock(
  options: RefreshFileLockOptions,
): Promise<RefreshFileLock | null> {
  return acquireRefreshFileLockWithClock({ ...options, now: Date.now })
}

/** Acquire a lease whose storage path is separate from the target it guards. */
export function acquireRefreshFileLockAtPath(
  lockPath: string,
  options: RefreshFileLockOptions,
): Promise<RefreshFileLock | null> {
  return acquireLease(lockPath, options, Date.now)
}

/** @internal Clock seam for lease tests; not exported by the package's fs entry point. */
export function acquireRefreshFileLockWithClock(
  options: RefreshFileLockOptions & { now?: () => number },
): Promise<RefreshFileLock | null> {
  return acquireLease(
    lockPathFor(options.path, options.name),
    options,
    options.now ?? Date.now,
  )
}

async function acquireLease(
  lockPath: string,
  options: RefreshFileLockOptions,
  now: () => number,
): Promise<RefreshFileLock | null> {
  const legacyOwnerPath = join(lockPath, 'owner.json')
  const ownerId = randomUUID()
  let renewTimer: ReturnType<typeof setTimeout> | null = null
  let released = false
  let releaseConfirmed = false
  let loss: LockLoss | undefined
  let resolveLoss!: (loss: LockLoss) => void
  const lostPromise = new Promise<LockLoss>((resolve) => {
    resolveLoss = resolve
  })

  function notifyTimerStep(event: 'scheduled' | 'cancelled') {
    try {
      const result: unknown = options.onRenewalTimer?.(event)
      if (
        result &&
        (typeof result === 'object' || typeof result === 'function') &&
        'then' in result &&
        typeof result.then === 'function'
      ) {
        void Promise.resolve(result).catch(() => {})
      }
    } catch {
      // Timer observer failures must not replace the lock operation result.
    }
  }

  function cancelRenewalTimer() {
    if (!renewTimer) return
    clearRefreshLockRenewalTimeout(renewTimer)
    renewTimer = null
    notifyTimerStep('cancelled')
  }

  function recordLoss(
    reason: LockLoss['reason'],
    owner?: { ownerId?: unknown; expiresAt?: unknown },
  ) {
    if (loss || released) return
    loss = Object.freeze({
      reason,
      expectedOwnerId: ownerId,
      ...(typeof owner?.ownerId === 'string'
        ? { observedOwnerId: owner.ownerId }
        : {}),
      ...(typeof owner?.expiresAt === 'number'
        ? { observedExpiresAt: owner.expiresAt }
        : {}),
    })
    cancelRenewalTimer()
    resolveLoss(loss)
  }
  let terminalIOError: unknown
  let renewalInFlight: Promise<void> | null = null
  // Only the owner of this exclusively-created marker may remove or renew a
  // lock. A contender recovering a stale marker can, in a very small window,
  // rename a newer marker instead. Checking its owner file before each mutation
  // stops a displaced owner at its next check, but not one already past it.
  const evictPath = `${lockPath}.evicting`
  const evictOwnerPath = join(evictPath, 'owner.json')
  const evictOwnerId = randomUUID()
  // Whether this process has published itself as the owner of a marker that it
  // hasn't released yet.
  let markerHeld = false
  const EVICT_TTL = 5_000
  const MAX_STEAL_ATTEMPTS = 8

  function isChangingLockCreate(error: unknown): error is PrivateFileError {
    return (
      windowsPrivateFiles &&
      (isWindowsAccessDeniedCreate(error, [lockPath], 'create') ||
        isWindowsAccessDeniedEvictionDirectory(error, lockPath))
    )
  }

  async function readOwner() {
    if (windowsPrivateFiles) {
      try {
        return JSON.parse(
          await readLockRecord(lockPath, () => readPrivateText(lockPath, true)),
        )
      } catch (error) {
        if (
          (error as NodeJS.ErrnoException).code !== 'EISDIR' &&
          (error as PrivateFileError).reason !== 'wrong-kind'
        )
          throw error
        await readLockRecord(lockPath, () =>
          verifyPrivate(lockPath, 'directory', true),
        )
        return JSON.parse(
          await readLockRecord(legacyOwnerPath, () =>
            readPrivateText(legacyOwnerPath, true),
          ),
        )
      }
    }
    try {
      return JSON.parse(await readFile(lockPath, 'utf8'))
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EISDIR') throw error
      return JSON.parse(await readFile(legacyOwnerPath, 'utf8'))
    }
  }

  async function writeOwner() {
    if (windowsPrivateFiles) {
      const owner = await readOwner()
      const remaining = Number(owner?.expiresAt) - now()
      await writePrivateAtomic(
        lockPath,
        `${JSON.stringify({ ownerId, expiresAt: now() + options.ttlMs })}\n`,
        {
          deadline: performance.now() + Math.max(0, remaining),
          beforeRename: async () => {
            const current = await readOwner()
            if (
              current?.ownerId !== ownerId ||
              !(Number(current?.expiresAt) > now()) ||
              !(await ownsEvictionMarker())
            ) {
              throw new LockOwnershipError({
                target: options.path,
                name: options.name,
              })
            }
          },
        },
      )
      return
    }
    // Readers must see a complete lease, even while renewal is writing.
    const tempPath = `${lockPath}.${randomUUID()}.tmp`
    let handle: Awaited<ReturnType<typeof open>> | undefined
    let created = false
    try {
      handle = await open(tempPath, 'wx', 0o600)
      created = true
      await handle.writeFile(
        `${JSON.stringify({ ownerId, expiresAt: now() + options.ttlMs })}\n`,
        'utf8',
      )
      await handle.chmod(0o600)
      await handle.close()
      handle = undefined
      const current = await readOwner()
      if (
        current?.ownerId !== ownerId ||
        !(Number(current?.expiresAt) > now()) ||
        !(await ownsEvictionMarker())
      ) {
        throw new LockOwnershipError({
          target: options.path,
          name: options.name,
        })
      }
      await rename(tempPath, lockPath)
      created = false
    } finally {
      await handle?.close().catch(() => {})
      if (created) await rm(tempPath, { force: true }).catch(() => {})
    }
  }

  async function createLease() {
    const bytes = `${JSON.stringify({ ownerId, expiresAt: now() + options.ttlMs })}\n`
    if (windowsPrivateFiles) await createPrivateBytes(lockPath, bytes)
    else await createExclusiveText(lockPath, bytes)
  }
  async function leaseContention(error: unknown): Promise<boolean> {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'EEXIST' && code !== 'EISDIR') return false
    if (windowsPrivateFiles) {
      if (options.onStep) await options.onStep('lease-contention-read-ready')
      try {
        if (code === 'EISDIR') {
          await readLockRecord(lockPath, () =>
            verifyPrivate(lockPath, 'directory', true),
          )
          await readLockRecord(legacyOwnerPath, () =>
            readPrivateText(legacyOwnerPath, true),
          )
        } else await readOwner()
      } catch (readError) {
        // The holder can release after exclusive creation reports a collision.
        // Only absence permits acquisition to continue here. Sharing failures
        // escape to withLock's deadline-bounded retry, never to stale eviction.
        if ((readError as NodeJS.ErrnoException).code !== 'ENOENT')
          throw readError
      }
    }
    return true
  }
  async function tryAcquire() {
    if (windowsPrivateFiles) await ensurePrivateDirectory(dirname(lockPath))
    try {
      await createLease()
      return true
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (await leaseContention(error)) return false
      if (code === 'ENOENT') {
        // Reboots can clear runtime temp directories before the next lock acquisition.
        if (windowsPrivateFiles) await ensurePrivateDirectory(dirname(lockPath))
        else await mkdir(dirname(lockPath), { recursive: true })
        try {
          await createLease()
          return true
        } catch (retryError) {
          if (await leaseContention(retryError)) return false
          throw retryError
        }
      }
      throw error
    }
  }

  async function backoff() {
    await new Promise((resolve) =>
      setTimeout(resolve, Math.floor(Math.random() * 4)),
    )
  }

  type StaleIdentity =
    | { kind: 'owner'; ownerId: string; expiresAt: number }
    | {
        kind: 'stat'
        dev: number
        ino: number
        mtimeMs: number
        expiresAt: number
      }
  type LockState =
    | { status: 'missing' }
    | { status: 'live' }
    | { status: 'stale'; identity: StaleIdentity }

  async function readLockState(notifyReady = true): Promise<LockState> {
    if (notifyReady && options.onStep) await options.onStep('lock-read-ready')
    let owner: { ownerId?: unknown; expiresAt?: unknown } | undefined
    try {
      owner = await readOwner()
    } catch (error) {
      // A delete-pending owner that disappeared is a create opportunity,
      // never an ownerless legacy directory eligible for stale eviction.
      if (error instanceof DisappearedLockRecordError)
        return { status: 'missing' }
      if (
        windowsPrivateFiles &&
        (error as NodeJS.ErrnoException).code !== 'ENOENT'
      )
        throw error
    }
    const expiresAt = Number(owner?.expiresAt)
    if (Number.isFinite(expiresAt) && expiresAt > now())
      return { status: 'live' }
    if (typeof owner?.ownerId === 'string' && Number.isFinite(expiresAt)) {
      return {
        status: 'stale',
        identity: { kind: 'owner', ownerId: owner.ownerId, expiresAt },
      }
    }
    try {
      const current = await stat(lockPath)
      const legacyExpiry = Number.isFinite(expiresAt)
        ? expiresAt
        : current.mtimeMs + options.ttlMs
      if (legacyExpiry > now()) return { status: 'live' }
      return {
        status: 'stale',
        identity: {
          kind: 'stat',
          dev: current.dev,
          ino: current.ino,
          mtimeMs: current.mtimeMs,
          expiresAt: legacyExpiry,
        },
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        if (options.onStep) await options.onStep('lock-missing')
        return { status: 'missing' }
      }
      throw error
    }
  }

  function sameStaleLock(observed: StaleIdentity, current: LockState) {
    if (current.status !== 'stale') return false
    const identity = current.identity
    if (observed.kind === 'owner' && identity.kind === 'owner') {
      return (
        observed.ownerId === identity.ownerId &&
        observed.expiresAt === identity.expiresAt
      )
    }
    return (
      observed.kind === 'stat' &&
      identity.kind === 'stat' &&
      observed.dev === identity.dev &&
      observed.ino === identity.ino &&
      observed.mtimeMs === identity.mtimeMs &&
      observed.expiresAt === identity.expiresAt
    )
  }

  // Fail-closed: any read error means we do NOT own the marker.
  async function ownsEvictionMarker() {
    try {
      const owner = JSON.parse(
        await readLockRecord(evictOwnerPath, () =>
          readPrivateText(evictOwnerPath, windowsPrivateFiles),
        ),
      )
      return owner?.ownerId === evictOwnerId
    } catch (error) {
      if (
        windowsPrivateFiles &&
        (error as NodeJS.ErrnoException).code !== 'ENOENT'
      )
        throw error
      return false
    }
  }

  async function removeLeaseObject(path: string) {
    if (windowsPrivateFiles)
      await privateOperation(path, 'remove', () =>
        rm(path, { recursive: true, force: true }),
      )
    else await rm(path, { recursive: true, force: true }).catch(() => {})
  }

  function isRetryableRemoval(
    error: unknown,
    path: string,
  ): error is PrivateFileError {
    if (
      !windowsPrivateFiles ||
      !(error instanceof PrivateFileError) ||
      error.stage !== 'remove' ||
      error.path !== path
    )
      return false
    // Native sharing/delete-pending errors use isWindowsSharingViolation.
    // node:fs rm supplies only errno: EBUSY/EPERM can also mean a sharing refusal.
    return (
      isWindowsSharingViolation(error) ||
      (error.win32Code === undefined &&
        error.reason === undefined &&
        (error.code === 'EBUSY' || error.code === 'EPERM'))
    )
  }

  async function removeOwnedLeaseObject(
    path: string,
    stillOwned: () => Promise<boolean>,
    deadline = performance.now() + EVICT_TTL + 1_000,
  ) {
    let original: PrivateFileError | undefined
    let delayMs = 5
    while (await stillOwned()) {
      try {
        await removeLeaseObject(path)
        return
      } catch (error) {
        if (!isRetryableRemoval(error, path)) throw error
        original ??= error
      }
      const remainingMs = deadline - performance.now()
      if (remainingMs <= 0) throw original
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(delayMs, remainingMs)),
      )
      if (performance.now() >= deadline) throw original
      delayMs = Math.min(delayMs * 2, 50)
    }
  }

  async function releaseEvictionMarker(deadline?: number) {
    const held = markerHeld
    markerHeld = false
    if ((await removeOwnEvictionMarker(deadline)) || !held) return
    // The marker isn't at its path. A contender that displaced it by mistake
    // puts it back within milliseconds, but then nobody would remove it and it
    // would block everyone until it is stale. So look again before leaving.
    for (const delayMs of MARKER_RETURN_CHECKS_MS) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
      if (evictionMarkerTestHooks?.beforeMarkerReturnCheck)
        await evictionMarkerTestHooks.beforeMarkerReturnCheck(evictPath)
      if (await removeOwnEvictionMarker(deadline)) return
    }
  }

  /** Returns whether this process's marker was at the path. */
  async function removeOwnEvictionMarker(deadline?: number): Promise<boolean> {
    let found = false
    let ownedDirectory: MarkerDirectoryIdentity | undefined
    await removeOwnedLeaseObject(
      evictPath,
      async () => {
        if (!windowsPrivateFiles) {
          const owned = await ownsEvictionMarker()
          found ||= owned
          return owned
        }
        const current = await lstat(evictPath).catch((error) => {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
          return undefined
        })
        if (
          !current ||
          (ownedDirectory && !sameMarkerDirectory(ownedDirectory, current))
        )
          return false
        if (await ownsEvictionMarker()) {
          ownedDirectory = current
          found = true
          return true
        }
        if (!ownedDirectory) return false
        // Recursive rm can delete owner.json before the directory delete fails.
        // Only that same, now-ownerless directory is still ours to clean up.
        try {
          await stat(evictOwnerPath)
          return false
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
          return true
        }
      },
      deadline,
    )
    return found
  }

  // Returns whether the directory at the marker path was still the one this
  // process created when its owner write failed. Only then is the failure ours
  // to report: a gone or replaced directory is a lost race.
  async function removeOwnMarkerAfterFailedOwnerWrite(
    created: MarkerDirectoryIdentity | undefined,
    deadline?: number,
  ): Promise<boolean> {
    // Best effort only: never throws, so the original owner-write error below
    // keeps explaining the failure. Removes the directory this process just
    // created when its owner write failed, and leaves a contender's
    // replacement alone when the identities differ.
    if (!created) return false
    let stillOurs = false
    try {
      await removeOwnedLeaseObject(
        evictPath,
        async () => {
          stillOurs = false
          const st = await lstat(evictPath).catch(() => undefined)
          if (!st || !sameMarkerDirectory(created, st)) return false
          stillOurs = true
          // Recheck both identity and absence of an owner before every attempt;
          // a contender's replacement or newly published owner must stay.
          try {
            await stat(evictOwnerPath)
            return false
          } catch (error) {
            return (error as NodeJS.ErrnoException).code === 'ENOENT'
          }
        },
        deadline,
      )
    } catch {
      // A removal failure keeps the stale marker recoverable later; it must
      // never mask the original owner-write error.
    }
    return stillOurs
  }

  async function tryAcquireEvictionMarker(deadline?: number) {
    if (windowsPrivateFiles) await createPrivateDirectoryExclusive(evictPath)
    else await mkdir(evictPath)
    let created: MarkerDirectoryIdentity | undefined
    try {
      const st = await lstat(evictPath)
      created = { dev: st.dev, ino: st.ino, birthtimeMs: st.birthtimeMs }
    } catch {
      created = undefined
    }
    try {
      await evictionMarkerTestHooks?.beforeOwnerWrite?.(
        evictPath,
        evictOwnerPath,
      )
      const injected = await evictionMarkerTestHooks?.failOwnerWrite?.(
        evictPath,
        evictOwnerPath,
      )
      if (injected !== undefined) throw injected
      const bytes = `${JSON.stringify({ ownerId: evictOwnerId, createdAt: now() })}\n`
      if (windowsPrivateFiles) await createPrivateBytes(evictOwnerPath, bytes)
      else await writeExclusiveText(evictOwnerPath, bytes)
    } catch (error) {
      // A competing contender can rename our just-created marker directory
      // away between the mkdir above and this write (the stale-marker steal
      // path below does exactly that). That is a lost race, not a failure, so
      // report it as such and let the caller back off and retry rather than
      // failing the whole lock acquisition.
      //
      // The race codes alone cannot prove the directory is gone: the same
      // codes can surface while our directory is still in place (for example
      // a permission failure while writing the owner file, which used to
      // leave an ownerless marker behind). The identity fence
      // above removes only the directory this process created, and is a no-op
      // when the contender renamed it away or replaced it, so run it on both
      // branches before deciding between a retry and a failure.
      // A race code while our own directory is still in place is not a lost
      // race but a write that fails here every time: report it, rather than
      // retrying the same failure until a deadline hides the cause.
      //
      // Except for ENOENT on POSIX, which an exclusive create in an existing
      // directory never returns: ours was gone at the write. A directory at the
      // path now can be a contender's new marker and still look like ours,
      // because Linux can give it the inode number that ours freed. Leave it
      // alone. If it is ours after all, put back by a contender that had
      // renamed it, it is recovered as an ownerless marker after its grace.
      if (
        !windowsPrivateFiles &&
        (error as NodeJS.ErrnoException).code === 'ENOENT'
      )
        return false
      const stillOurs = await removeOwnMarkerAfterFailedOwnerWrite(
        created,
        deadline,
      )
      if (isLostMarkerRaceError(error) && !stillOurs) return false
      try {
        await releaseEvictionMarker(deadline)
      } catch {
        // Removal must never mask the original owner-write error.
      }
      throw error
    }
    markerHeld = true
    if (options.onStep) await options.onStep('eviction-marker-acquired')
    return true
  }

  async function readMarkerOwner(markerPath: string): Promise<string> {
    const ownerPath = join(markerPath, 'owner.json')
    try {
      const text = await readLockRecord(ownerPath, () =>
        readPrivateText(ownerPath, windowsPrivateFiles),
      )
      return `${OWNER_RECORD}${text}`
    } catch (error) {
      // An owner that can't be read doesn't block recovery of a stale marker,
      // but it only matches a marker whose owner can't be read either.
      return (error as NodeJS.ErrnoException).code === 'ENOENT'
        ? 'absent'
        : 'unreadable'
    }
  }

  async function snapshotMarker(markerPath: string): Promise<MarkerSnapshot> {
    // The stat comes last, so a replacement during the owner read shows in it.
    const owner = await readMarkerOwner(markerPath)
    return { owner, stats: await stat(markerPath, { bigint: true }) }
  }

  /**
   * Move a marker taken by mistake back to the marker path, if that is free.
   * Returns false when it could not be put back; never replaces a marker.
   */
  async function restoreDisplacedMarker(claimedPath: string): Promise<boolean> {
    try {
      if (windowsPrivateFiles) {
        // Windows does not rename a directory over one that has contents. Under
        // a runtime that replaces an empty one, a marker created since this
        // check loses its directory before its owner is written: that write
        // then finds the restored owner.json and its creator backs off.
        const free = await lstat(evictPath).then(
          () => false,
          (error) => (error as NodeJS.ErrnoException).code === 'ENOENT',
        )
        if (!free) return false
      } else {
        // POSIX rename silently replaces an empty directory, which is what a
        // marker is until its owner is written. Creating the path exclusively
        // proves it is free, and the rename then replaces only this directory
        // or fails. One left by a failed rename has no owner, so any contender
        // can recover it after the short grace.
        await mkdir(evictPath)
      }
      await rename(claimedPath, evictPath)
      return true
    } catch {
      return false
    }
  }

  /**
   * 'fresh' means the marker belongs, or may belong, to a live holder and the
   * caller must back off. It includes a marker replaced after it was measured.
   */
  async function recoverStaleEvictionMarker(
    deadline?: number,
  ): Promise<'fresh' | 'missing' | 'recovered'> {
    let evictStat: BigIntStats
    try {
      evictStat = await stat(evictPath, { bigint: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing'
      throw error
    }
    if (windowsPrivateFiles) {
      try {
        await readLockRecord(evictPath, () =>
          verifyPrivate(evictPath, 'directory', true),
        )
      } catch (error) {
        // The marker's holder can remove it between the stat above and this
        // check. Absence means the marker is free, as when the stat finds
        // nothing; every other refusal still escapes.
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing'
        throw error
      }
    }
    const markerMtimeMs = Number(evictStat.mtimeNs) / 1e6
    if (markerMtimeMs + EVICT_TTL > now()) {
      // A fresh marker with no owner is either this process's orphan (its
      // owner write just failed) or a holder that crashed between mkdir and
      // owner write. Honest holders publish owner.json within tens of
      // milliseconds, so recover ownerless markers after a short grace instead
      // of stalling for the full TTL. Stealing one is safe: a live holder
      // stalled past the grace sees its pending owner write fail with ENOENT
      // (a lost race) and retries, rather than acting on a stolen marker.
      let hasOwner = true
      try {
        await stat(evictOwnerPath)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') hasOwner = false
        else return 'fresh'
      }
      if (hasOwner) return 'fresh'
      if (markerMtimeMs + OWNERLESS_MARKER_GRACE_MS > now()) return 'fresh'
    }

    const measured: MarkerSnapshot = {
      stats: evictStat,
      owner: await readMarkerOwner(evictPath),
    }

    if (options.onStep) await options.onStep('stale-marker-stat')
    const turn = await takeRecoveryTurn()
    if (turn === undefined) return 'missing'
    let outcome: 'fresh' | 'missing' | 'recovered' | undefined
    try {
      outcome = await takeStaleMarker(measured, deadline)
      return outcome
    } finally {
      // Turns that a crash left behind stay until the marker they were for is
      // gone. Removing one earlier would let a second contender take it.
      // The highest goes first: after a crash in between, the next recovery
      // still finds the rest, counted from 0, and removes them.
      const lowest = outcome === 'recovered' ? 0 : turn
      for (let number = turn; number >= lowest; number--)
        await rm(recoveryTurnPath(number), {
          recursive: true,
          force: true,
        }).catch(() => {})
    }
  }

  function recoveryTurnPath(number: number): string {
    return `${lockPath}.recovering${number === 0 ? '' : `.${number}`}`
  }

  /**
   * Only one contender at a time may take a stale marker away. Several measure
   * the same one, and the first to take it makes room for a live evictor's new
   * marker at the same path. Without turns, a second contender could take that
   * one right after its own last check. During a turn the measured marker can't
   * be replaced: only its own long overdue holder could still remove it.
   *
   * A turn older than the marker's lifetime was left behind by a crash. It isn't
   * removed, because two contenders could then remove and retake it in turn;
   * the next number is taken instead, which only one of them can create.
   *
   * Versions of this library without turns can still take a marker at any time,
   * so a taken marker is checked and put back if it is another one.
   *
   * Returns the number of the turn, or undefined while another one is taken.
   */
  async function takeRecoveryTurn(): Promise<number | undefined> {
    for (let number = 0; ; number++) {
      const path = recoveryTurnPath(number)
      try {
        if (windowsPrivateFiles) await createPrivateDirectoryExclusive(path)
        else await mkdir(path)
        return number
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
      const turn = await stat(path).catch(() => undefined)
      if (!turn || turn.mtimeMs + EVICT_TTL > now()) return undefined
    }
  }

  async function takeStaleMarker(
    measured: MarkerSnapshot,
    deadline?: number,
  ): Promise<'fresh' | 'missing' | 'recovered'> {
    const claimedPath = `${evictPath}.${randomUUID()}`
    const retryUntil = Math.min(
      deadline ?? Number.POSITIVE_INFINITY,
      performance.now() + WINDOWS_CLAIM_RETRY_MS,
    )
    for (;;) {
      // Another contender can have recovered this marker since it was measured,
      // and a live evictor can have created a new one at the same path. Taking
      // that one would let two processes act on the lock at once.
      //
      // The check and the rename are not atomic. A marker replaced between them,
      // which the turn rules out except as described there, is displaced: the
      // check of the claim below detects and undoes that. Its owner is without
      // a marker meanwhile, and if it is already past its last ownership check
      // it can delete a lock that a contender acquires in that time.
      let current: MarkerSnapshot
      try {
        current = await snapshotMarker(evictPath)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing'
        throw error
      }
      if (!sameMarkerSnapshot(measured, current)) return 'fresh'
      if (evictionMarkerTestHooks?.beforeStaleRename)
        await evictionMarkerTestHooks.beforeStaleRename(evictPath)
      try {
        await rename(evictPath, claimedPath)
        break
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'ENOENT') return 'missing'
        if (
          !windowsPrivateFiles ||
          (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') ||
          performance.now() >= retryUntil
        )
          throw error
      }
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    if (evictionMarkerTestHooks?.afterStaleRename)
      await evictionMarkerTestHooks.afterStaleRename(evictPath, claimedPath)
    // Checked before anything else, so that a displaced marker is back in
    // place as soon as possible. A claim that can't be inspected may belong to
    // a live holder, so it counts as displaced too.
    const claimed = await snapshotMarker(claimedPath).catch(() => undefined)
    if (!claimed || !sameMarkerSnapshot(measured, claimed, true)) {
      // A marker without an owner record is not held yet, and its creator can no
      // longer write one: the marker path is gone. It backs off and tries
      // again. Put back, the marker would belong to nobody and block everyone
      // until its grace is over, so drop it and leave the path free.
      const abandoned = claimed?.owner === 'absent'
      const restored = !abandoned && (await restoreDisplacedMarker(claimedPath))
      if (!restored) {
        // Best effort: a copy left behind blocks nobody, and its removal
        // failing must not turn this back-off into an error.
        await removeClaimedMarker(claimedPath, deadline).catch(() => {})
      }
      return abandoned ? 'missing' : 'fresh'
    }
    if (options.onStep) await options.onStep('stale-marker-claimed')
    await removeClaimedMarker(claimedPath, deadline)
    return 'recovered'
  }

  async function removeClaimedMarker(claimedPath: string, deadline?: number) {
    const claimedIdentity = windowsPrivateFiles
      ? await lstat(claimedPath)
      : undefined
    // The unique renamed claim is ours, not the current marker path where a
    // successor may already be working.
    await removeOwnedLeaseObject(
      claimedPath,
      async () => {
        if (!claimedIdentity) return true
        const current = await lstat(claimedPath).catch((error) => {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
          return undefined
        })
        return !!current && sameMarkerDirectory(claimedIdentity, current)
      },
      deadline,
    )
  }

  async function withEvictionMarker(
    action: () => Promise<void>,
    deadline?: number,
  ) {
    try {
      if (!(await tryAcquireEvictionMarker(deadline))) return false
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        if (windowsPrivateFiles) {
          try {
            await readLockRecord(evictPath, () =>
              verifyPrivate(evictPath, 'directory', true),
            )
            await readLockRecord(evictOwnerPath, () =>
              readPrivateText(evictOwnerPath, true),
            )
          } catch (ownerError) {
            // A marker removed by its holder after the failed create is free:
            // report it as unavailable for now so the caller retries.
            if ((ownerError as NodeJS.ErrnoException).code !== 'ENOENT')
              throw ownerError
          }
        }
        return false
      }
      throw error
    }

    let actionFailed = false
    let actionError: unknown
    try {
      await action()
    } catch (error) {
      actionFailed = true
      actionError = error
    }
    try {
      await releaseEvictionMarker(deadline)
    } catch (error) {
      // Cleanup IO failures must not replace the original lock refusal when
      // both operations use the same deadline.
      if (
        (isRetryableRemoval(actionError, lockPath) ||
          isWindowsAccessDeniedRead(actionError, [
            lockPath,
            legacyOwnerPath,
            evictOwnerPath,
          ])) &&
        (isRetryableRemoval(error, evictPath) ||
          isWindowsAccessDeniedRead(error, [evictOwnerPath]))
      )
        throw actionError
      throw error
    }
    if (actionFailed) throw actionError
    return true
  }

  // Marker loss after a write may mean another contender has taken over.
  // Delete only a record still owned by us, so an already-installed
  // successor is preserved. The owner read and the removal are not atomic:
  // a successor record written between them can still be deleted.
  async function relinquishLockAfterMarkerLoss() {
    for (let attempt = 0; attempt < MAX_STEAL_ATTEMPTS; attempt++) {
      if (options.onStep) await options.onStep('relinquish-read')
      let owner: { ownerId?: string } | undefined
      try {
        owner = await readOwner()
      } catch (error) {
        if (
          windowsPrivateFiles &&
          !(error instanceof DisappearedLockRecordError)
        )
          throw error
        return
      }
      if (owner?.ownerId !== ownerId) return
      try {
        await rm(lockPath, { recursive: true, force: true })
        return
      } catch (error) {
        if (windowsPrivateFiles) throw error
        await backoff()
      }
    }
  }

  function scheduleRenewal() {
    if (!options.renew || released || loss) return
    const intervalMs =
      // Renew before a short lease expires, with a 1 ms floor for the timer.
      options.renewIntervalMs ?? Math.max(1, Math.floor(options.ttlMs / 3))
    renewTimer = setRefreshLockRenewalTimeout(() => {
      renewTimer = null
      const renewal = (async () => {
        let shouldReschedule = !released
        try {
          const markerAcquired = await withEvictionMarker(async () => {
            const owner = await readOwner()
            const currentNow = now()
            if (released || loss) {
              shouldReschedule = false
              return
            }
            if (owner?.ownerId !== ownerId) {
              recordLoss('taken-over', owner)
              shouldReschedule = false
              return
            }
            // An expired lease is no longer ours to extend; a contender may
            // already be eligible to acquire it.
            if (!(Number(owner?.expiresAt) > currentNow)) {
              recordLoss('expired', owner)
              shouldReschedule = false
              return
            }
            if (options.onStep) await options.onStep('renewal-owner-confirmed')
            if (released || loss) {
              shouldReschedule = false
              return
            }
            if (!(await ownsEvictionMarker())) return
            if (options.onStep) await options.onStep('renewal-write-fenced')
            if (released || loss) {
              shouldReschedule = false
              return
            }
            if (!(await ownsEvictionMarker())) return
            if (options.onStep) await options.onStep('renewal-write-ready')
            if (released || loss) {
              shouldReschedule = false
              return
            }
            await writeOwner()
            if (options.onStep) await options.onStep('renewal-write-finished')
            if (!(await ownsEvictionMarker())) {
              // If marker ownership cannot be read, stop claiming the lease
              // and remove only a record that still carries our owner id.
              recordLoss('marker-lost')
              shouldReschedule = false
              await relinquishLockAfterMarkerLoss()
              return
            }
          })
          if (!markerAcquired && options.onStep) {
            await options.onStep('renewal-marker-unavailable')
          }
        } catch (error) {
          if (
            windowsPrivateFiles &&
            error instanceof PrivateFileError &&
            !isChangingLockCreate(error)
          ) {
            terminalIOError = error
            recordLoss('renewal-failed')
            shouldReschedule = false
          }
          // Retry transient failures only while the lease can still be verified.
          try {
            const owner = await readOwner()
            if (owner?.ownerId !== ownerId) recordLoss('taken-over', owner)
            else if (!(Number(owner?.expiresAt) > now()))
              recordLoss('expired', owner)
          } catch {
            recordLoss('renewal-failed')
          }
        } finally {
          if (options.onStep) {
            try {
              await options.onStep('renewal-finished')
            } catch {
              // Errors from the onStep observer must not reject the renewal.
            }
          }
          if (shouldReschedule && !released && !loss) scheduleRenewal()
        }
      })()
      renewalInFlight = renewal
      void renewal.finally(() => {
        if (renewalInFlight === renewal) renewalInFlight = null
      })
    }, intervalMs)
    if ('unref' in renewTimer) renewTimer.unref()
    notifyTimerStep('scheduled')
  }

  function contended(): null {
    try {
      const result: unknown = options.onContended?.()
      if (
        result &&
        (typeof result === 'object' || typeof result === 'function') &&
        'then' in result &&
        typeof result.then === 'function'
      ) {
        void Promise.resolve(result).catch(() => {})
      }
    } catch {
      // Observers cannot change whether the lock is acquired.
    }
    return null
  }

  let acquired = false
  let changingCreateError: PrivateFileError | undefined
  try {
    acquired = await tryAcquire()
  } catch (error) {
    if (!isChangingLockCreate(error)) throw error
    changingCreateError = error
  }
  if (!acquired) {
    for (let attempt = 0; attempt < MAX_STEAL_ATTEMPTS; attempt++) {
      try {
        acquired = await tryAcquire()
        if (acquired) break
        const observed = await readLockState()
        if (observed.status === 'live') return contended()
        // Absence is a create opportunity, never evidence of an expired lease.
        if (observed.status === 'missing') continue
        if (options.onStep) await options.onStep('stale-lock-observed')

        try {
          if (!(await tryAcquireEvictionMarker())) {
            await backoff()
            continue
          }
        } catch (evictError) {
          const code = (evictError as NodeJS.ErrnoException).code
          if (code !== 'EEXIST') throw evictError

          const recovered = await recoverStaleEvictionMarker()
          if (recovered === 'fresh') return null
          await backoff()
          continue
        }

        try {
          const confirmed = await readLockState()
          if (confirmed.status === 'live') return contended()
          if (!sameStaleLock(observed.identity, confirmed)) continue
          // Verify marker ownership before removing a lock found not live.
          if (!(await ownsEvictionMarker())) return null
          if (options.onStep) await options.onStep('stale-lock-confirmed')
          // The onStep callback can pause while another contender renames
          // our marker, so verify ownership again after the callback.
          if (!(await ownsEvictionMarker())) return null
          // Do not await a callback between this ownership check and the lock read.
          const current = await readLockState(false)
          if (!sameStaleLock(observed.identity, current)) continue
          // The final read and removal are not atomic. While this stale file
          // exists, exclusive creation cannot publish a successor; the marker
          // excludes other evictors and release/renewal. An expired holder cannot
          // renew: renewal rechecks expiry and marker ownership before publishing.
          // With the marker still owned, cooperating users cannot replace the
          // lock in this window. The marker itself can be lost here in two ways:
          // this process is suspended past the marker's expiry, or a contender
          // that measured an earlier stale marker takes this one by mistake (see
          // takeRecoveryTurn for when that is still possible). In both cases
          // this can delete a successor's lock; only a kernel lock gives an
          // atomic guarantee.
          if (evictionMarkerTestHooks?.beforeStaleLockRemove)
            await evictionMarkerTestHooks.beforeStaleLockRemove(lockPath)
          await removeLeaseObject(lockPath)
          // Fence check 3: re-verify ownership after removing the stale lock.
          if (!(await ownsEvictionMarker())) return null
          if (options.onStep) await options.onStep('stale-lock-removed')
          acquired = await tryAcquire()
          if (!acquired) return null
          if (options.onStep) await options.onStep('stale-lock-recreated')
          // Fence check 4: re-verify ownership after acquiring the lock. If the
          // marker was stolen between tryAcquire and this check, release the
          // just-acquired lock and return null (fail-closed).
          if (!(await ownsEvictionMarker())) {
            await relinquishLockAfterMarkerLoss()
            acquired = false
            return null
          }
          break
        } finally {
          await releaseEvictionMarker()
        }
      } catch (error) {
        if (!isChangingLockCreate(error)) throw error
        // A refused create is busy, not stale. Retry exclusive creation before
        // any owner read or eviction, retaining the first persistent refusal.
        changingCreateError ??= error
        await backoff()
      }
    }
  }

  if (!acquired) {
    if (changingCreateError) throw changingCreateError
    return null
  }

  scheduleRenewal()
  startStagingSweep(lockPath, options.ttlMs, now)

  return {
    ownerId,
    whenLost: () => lostPromise,
    hasLost: () => loss !== undefined,
    assertOwned: async () => {
      if (terminalIOError) throw terminalIOError
      let observed: { ownerId?: unknown; expiresAt?: unknown } | undefined
      try {
        const owner = await readOwner()
        observed = owner
        if (
          !released &&
          !loss &&
          owner?.ownerId === ownerId &&
          Number(owner?.expiresAt) > now()
        )
          return
        recordLoss(owner?.ownerId !== ownerId ? 'taken-over' : 'expired', owner)
      } catch (error) {
        // Unreadable ownership is not evidence of a valid lease.
        recordLoss('unreadable')
        if (windowsPrivateFiles && error instanceof PrivateFileError)
          throw error
      }
      throw new LockOwnershipError({
        target: options.path,
        name: options.name,
        expectedOwnerId: ownerId,
        ...(typeof observed?.ownerId === 'string'
          ? { observedOwnerId: observed.ownerId }
          : {}),
        ...(typeof observed?.expiresAt === 'number'
          ? { observedExpiresAt: observed.expiresAt }
          : {}),
      })
    },
    release: async (signal) => {
      if (windowsPrivateFiles && releaseConfirmed) return
      released = true
      cancelRenewalTimer()
      await renewalInFlight
      // A fresh marker may outlive a few quick retries, especially on Windows.
      // Allow its full TTL plus recovery time, using a monotonic deadline so
      // wall-clock adjustments cannot extend the retry deadline.
      const deadline = performance.now() + EVICT_TTL + 1_000
      let delayMs = 5
      let removalError: PrivateFileError | undefined
      let changingRecordError: PrivateFileError | undefined
      for (;;) {
        try {
          let removalConfirmed = false
          const markerAcquired = await withEvictionMarker(async () => {
            let owner: { ownerId?: string }
            try {
              owner = await readOwner()
            } catch (error) {
              if (
                windowsPrivateFiles &&
                (error as NodeJS.ErrnoException).code === 'ENOENT'
              ) {
                removalConfirmed = true
                return
              }
              throw error
            }
            if (owner?.ownerId !== ownerId) {
              removalConfirmed = true
              return
            }
            if (options.onStep) await options.onStep('release-owner-confirmed')
            if (!(await ownsEvictionMarker())) return
            await removeLeaseObject(lockPath)
            removalConfirmed = true
          }, deadline)
          changingRecordError = undefined
          // Acquiring the marker does not confirm removal: stale-marker
          // recovery can take it away after the lease owner was checked.
          if (markerAcquired && removalConfirmed) {
            releaseConfirmed = true
            return
          }
          if (!markerAcquired) {
            if (signal?.aborted) return
            await recoverStaleEvictionMarker(deadline)
          }
        } catch (error) {
          const changingRecord =
            windowsPrivateFiles &&
            (isChangingLockCreate(error) ||
              isWindowsAccessDeniedRead(error, [
                lockPath,
                legacyOwnerPath,
                evictPath,
                evictOwnerPath,
              ]))
          if (!isRetryableRemoval(error, lockPath) && !changingRecord) {
            if (windowsPrivateFiles) throw error
            return
          }
          // Neither a refused delete nor an ambiguous record read or create
          // establishes loss or expiry. Back off under the release deadline and
          // re-confirm ownership before any removal; keep the original error
          // if the refusal persists.
          if (changingRecord) changingRecordError ??= error as PrivateFileError
          else removalError ??= error as PrivateFileError
        }
        const remainingMs = deadline - performance.now()
        if (remainingMs <= 0) break
        await new Promise((resolve) =>
          setTimeout(resolve, Math.min(delayMs, remainingMs)),
        )
        if (windowsPrivateFiles && performance.now() >= deadline) break
        delayMs = Math.min(delayMs * 2, 50)
      }
      // Do not delete by pathname without the marker: bounded retries leave the
      // lease to expire rather than risking removal of a successor's lock.
      if (windowsPrivateFiles)
        throw (
          changingRecordError ??
          removalError ??
          new PrivateFileError(lockPath, 'release-not-confirmed', {
            code: 'ETIMEDOUT',
          })
        )
      createLogger('fs').warn('File lock release deadline expired', {
        lockPath,
      })
    },
  }
}
