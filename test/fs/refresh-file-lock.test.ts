import { beforeEach, describe, expect } from 'bun:test'
import { existsSync, rmSync } from 'node:fs'
import {
  mkdir,
  readFile,
  rename,
  rm,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import { LockOwnershipError } from '../../src/fs/index.js'
import {
  acquireRefreshFileLockWithClock as acquireRawRefreshFileLock,
  setEvictionMarkerTestHooksForTest,
} from '../../src/fs/refresh-file-lock.js'
import {
  createCaptureSink,
  initLogger,
  resetLoggerForTest,
} from '../../src/logger/index.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import { observed } from '../fixtures/observed.js'
import { phaseClock } from '../fixtures/phase-clock.js'
import { makeTempDir } from '../fixtures/scratch.js'
import { TestLifetime } from '../fixtures/test-lifetime.js'

const hooks = lifetimeHooks()
const { afterEach, it } = hooks
const acquireRefreshFileLock: typeof acquireRawRefreshFileLock = async (
  ...args
) => {
  const lifetime = hooks.lifetime
  const lock = await lifetime.operation(acquireRawRefreshFileLock(...args))
  if (lock) return trackLockRelease(lifetime, lock)
  return lock
}

function trackLockRelease<T extends { release: () => Promise<void> }>(
  lifetime: TestLifetime,
  lock: T,
): T {
  let completed = false
  const release = lock.release.bind(lock)
  lock.release = () =>
    lifetime.operation(
      release().then(() => {
        completed = true
      }),
    )
  // Explicit calls still reach the real release, including tests of repeated
  // release. Only automatic cleanup skips a release that completed successfully.
  lifetime.finish(async () => {
    if (!completed) await lock.release()
  })
  return lock
}

let dir: string

beforeEach(async () => {
  dir = await makeTempDir('refresh-file-lock-')
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((next) => {
    resolve = next
  })
  return { promise, resolve }
}

async function resolvesWithin(promise: Promise<void>, ms: number) {
  return await Promise.race([
    promise.then(() => true),
    new Promise<false>((resolve) => setTimeout(() => resolve(false), ms)),
  ])
}

async function readLockOwner(lockPath: string) {
  return JSON.parse(await readFile(lockPath, 'utf8')) as {
    ownerId: string
    expiresAt: number
  }
}

async function createEvictionMarker(markerPath: string) {
  await mkdir(markerPath)
  await writeFile(
    join(markerPath, 'owner.json'),
    `${JSON.stringify({ ownerId: 'contender', createdAt: Date.now() })}\n`,
    { encoding: 'utf8', mode: 0o600 },
  )
}

describe('acquireRefreshFileLock', () => {
  it('lifetime cleanup skips completed releases but preserves explicit repeated release', async () => {
    const lifetime = new TestLifetime()
    let releases = 0
    const lock = trackLockRelease(lifetime, {
      release: async () => {
        releases++
      },
    })
    await lock.release()
    await lock.release()
    await lifetime.drain(() => {})
    expect(releases).toBe(2)
  })

  it('lifetime cleanup joins in-flight releases and cleans unreleased locks after failure', async () => {
    const lifetime = new TestLifetime()
    const pending = deferred()
    let releases = 0
    let cleaned = false
    const lock = trackLockRelease(lifetime, {
      release: async () => {
        releases++
        await pending.promise
      },
    })
    trackLockRelease(lifetime, {
      release: async () => {
        cleaned = true
      },
    })
    const releasing = lock.release()
    let drained = false
    const draining = lifetime.drain(() => {
      drained = true
    })
    await Promise.resolve()
    expect(drained).toBe(false)
    pending.resolve()
    await releasing
    await draining
    expect(releases).toBe(1)
    expect(cleaned).toBe(true)
    expect(drained).toBe(true)
  })
  it('observes takeover on the next renewal and stops renewing', async () => {
    const path = join(dir, 'observed.json')
    const lockPath = `${path}.observed.lock`
    const tick = deferred()
    let ticks = 0
    const lock = (await acquireRefreshFileLock({
      path,
      name: 'observed',
      ttlMs: 10_000,
      renew: true,
      renewIntervalMs: 20,
      onStep: (step) => {
        if (step === 'renewal-finished') {
          ticks++
          tick.resolve()
        }
      },
    }))!
    try {
      expect(lock.ownerId).toBe((await readLockOwner(lockPath)).ownerId)
      await observed(hooks.lifetime, tick.promise)
      expect(lock.hasLost()).toBe(false)
      const successor = { ownerId: 'successor', expiresAt: Date.now() + 10_000 }
      await writeFile(lockPath, JSON.stringify(successor))
      const loss = await observed(hooks.lifetime, lock.whenLost())
      expect(loss).toMatchObject({
        reason: 'taken-over',
        expectedOwnerId: lock.ownerId,
        observedOwnerId: 'successor',
        observedExpiresAt: successor.expiresAt,
      })
      expect(lock.hasLost()).toBe(true)
      await new Promise((resolve) => setTimeout(resolve, 50))
      const stoppedTicks = ticks
      await new Promise((resolve) => setTimeout(resolve, 60))
      expect(ticks).toBe(stoppedTicks)
      await writeFile(
        lockPath,
        JSON.stringify({
          ownerId: lock.ownerId,
          expiresAt: Date.now() + 10_000,
        }),
      )
      await expect(lock.assertOwned()).rejects.toBeInstanceOf(
        LockOwnershipError,
      )
      expect(await lock.whenLost()).toBe(loss)
      await writeFile(lockPath, JSON.stringify(successor))
      await lock.release()
      await lock.release()
      expect(await readLockOwner(lockPath)).toEqual(successor)
    } finally {
      await lock.release()
    }
  })

  it('assertOwned observes takeover with ownership details without renewal', async () => {
    const path = join(dir, 'assert-observed.json')
    const lock = (await acquireRefreshFileLock({
      path,
      name: 'assert',
      ttlMs: 10_000,
    }))!
    const successor = {
      ownerId: 'assert-successor',
      expiresAt: Date.now() + 10_000,
    }
    await writeFile(`${path}.assert.lock`, JSON.stringify(successor))
    try {
      await lock.assertOwned()
      throw new Error('assertOwned accepted takeover')
    } catch (error) {
      expect(error).toBeInstanceOf(LockOwnershipError)
      expect((error as LockOwnershipError).message).toBe(
        `Lost assert lock for ${path}`,
      )
      expect((error as LockOwnershipError).details).toMatchObject({
        expectedOwnerId: lock.ownerId,
        observedOwnerId: successor.ownerId,
        observedExpiresAt: successor.expiresAt,
      })
    }
    expect((await observed(hooks.lifetime, lock.whenLost())).reason).toBe(
      'taken-over',
    )
    expect(lock.hasLost()).toBe(true)
    await lock.release()
    await lock.release()
    expect(await readLockOwner(`${path}.assert.lock`)).toEqual(successor)
  })

  it('assertion loss cancels a pending renewal timer', async () => {
    for (const mode of ['normal', 'throw', 'reject', 'pending']) {
      const path = join(dir, `cancel-timer-${mode}.json`)
      const child = Bun.spawn(
        [
          process.execPath,
          new URL('../fixtures/renewal-timers.ts', import.meta.url).pathname,
          path,
          mode,
        ],
        { stdout: 'pipe', stderr: 'pipe' },
      )
      hooks.lifetime.unpark(() => {
        if (child.exitCode === null) child.kill()
      })
      const [code, stdout, stderr] = await observed(
        hooks.lifetime,
        hooks.lifetime.operation(
          Promise.all([
            child.exited,
            new Response(child.stdout).text(),
            new Response(child.stderr).text(),
          ]),
        ),
      )
      expect(code, stderr).toBe(0)
      expect(stderr).toBe('')
      const result = JSON.parse(stdout)
      expect(result).toMatchObject({
        afterSchedule: { pending: 1, cleared: 0, ticks: 0 },
        beforeLoss: { pending: 1, cleared: 0, ticks: 0 },
        afterCancel: { pending: 0, cleared: 1, ticks: 0 },
        ownershipError: 'LockOwnershipError',
        loss: { reason: 'taken-over', observedOwnerId: 'successor' },
      })
      expect(
        result.onStepValues.filter((step: string) =>
          [
            'scheduled',
            'cancelled',
            'renewal-scheduled',
            'renewal-cancelled',
          ].includes(step),
        ),
      ).toEqual([])
    }
  })

  it('assertion loss fences an already in-flight renewal', async () => {
    for (const seam of [
      'renewal-owner-confirmed',
      'renewal-write-fenced',
      'renewal-write-ready',
    ] as const) {
      const path = join(dir, `inflight-loss-${seam}.json`)
      const paused = deferred()
      const resume = deferred()
      const finished = deferred()
      const lock = (await acquireRefreshFileLock({
        path,
        name: 'inflight',
        ttlMs: 10_000,
        renew: true,
        renewIntervalMs: 10,
        onStep: async (step) => {
          if (step === seam) {
            paused.resolve()
            await resume.promise
          }
          if (step === 'renewal-finished') finished.resolve()
        },
      }))!
      try {
        await observed(hooks.lifetime, paused.promise)
        const successor = {
          ownerId: 'successor',
          expiresAt: Date.now() + 10_000,
        }
        await writeFile(`${path}.inflight.lock`, JSON.stringify(successor))
        await expect(lock.assertOwned()).rejects.toBeInstanceOf(
          LockOwnershipError,
        )
        resume.resolve()
        await observed(hooks.lifetime, finished.promise)
        expect(await readLockOwner(`${path}.inflight.lock`)).toEqual(successor)
      } finally {
        resume.resolve()
        await lock.release()
      }
    }
  })

  it('assertOwned observes unreadable ownership', async () => {
    const path = join(dir, 'unreadable.json')
    const lock = (await acquireRefreshFileLock({
      path,
      name: 'unreadable',
      ttlMs: 10_000,
    }))!
    await writeFile(`${path}.unreadable.lock`, 'invalid json')
    await expect(lock.assertOwned()).rejects.toBeInstanceOf(LockOwnershipError)
    expect((await observed(hooks.lifetime, lock.whenLost())).reason).toBe(
      'unreadable',
    )
    expect(lock.hasLost()).toBe(true)
    await lock.release()
  })

  it('owner release is idempotent and leaves the loss promise pending', async () => {
    const path = join(dir, 'released.json')
    const lock = (await acquireRefreshFileLock({
      path,
      name: 'released',
      ttlMs: 10_000,
    }))!
    let lost = false
    void lock.whenLost().then(() => {
      lost = true
    })
    await lock.release()
    await lock.release()
    await expect(lock.assertOwned()).rejects.toBeInstanceOf(LockOwnershipError)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(lock.hasLost()).toBe(false)
    expect(lost).toBe(false)
    expect(existsSync(`${path}.released.lock`)).toBe(false)
  })

  it('observes terminal renewal failure when the owner file becomes unreadable', async () => {
    const path = join(dir, 'failed.json')
    const lockPath = `${path}.failed.lock`
    const lock = (await acquireRefreshFileLock({
      path,
      name: 'failed',
      ttlMs: 10_000,
      renew: true,
      renewIntervalMs: 20,
    }))!
    try {
      await writeFile(lockPath, 'invalid json')
      expect((await observed(hooks.lifetime, lock.whenLost())).reason).toBe(
        'renewal-failed',
      )
      expect(lock.hasLost()).toBe(true)
      await expect(lock.assertOwned()).rejects.toBeInstanceOf(
        LockOwnershipError,
      )
    } finally {
      await lock.release()
    }
  })

  it('renewal errors stop immediately when ownership cannot remain live', async () => {
    for (const reason of ['taken-over', 'expired'] as const) {
      const path = join(dir, `error-${reason}.json`)
      const finished = deferred()
      const lock = (await acquireRefreshFileLock({
        path,
        name: 'error',
        ttlMs: 10_000,
        renew: true,
        renewIntervalMs: 50,
        onStep: async (step) => {
          if (step === 'renewal-owner-confirmed') {
            const owner = await readLockOwner(`${path}.error.lock`)
            await writeFile(
              `${path}.error.lock`,
              JSON.stringify(
                reason === 'taken-over'
                  ? { ...owner, ownerId: 'successor' }
                  : { ...owner, expiresAt: 0 },
              ),
            )
            throw new Error('renewal failed after ownership changed')
          }
          if (step === 'renewal-finished') finished.resolve()
        },
      }))!
      try {
        await observed(hooks.lifetime, finished.promise)
        expect(lock.hasLost()).toBe(true)
        expect((await observed(hooks.lifetime, lock.whenLost())).reason).toBe(
          reason,
        )
      } finally {
        await lock.release()
      }
    }
  })

  it('observes expiry when renewal cannot extend an expired lease', async () => {
    const path = join(dir, 'expired.json')
    let now = 100
    const lock = (await acquireRefreshFileLock({
      path,
      name: 'expired',
      ttlMs: 10,
      now: () => now,
      renew: true,
      renewIntervalMs: 20,
    }))!
    try {
      now = 111
      expect((await observed(hooks.lifetime, lock.whenLost())).reason).toBe(
        'expired',
      )
      expect(lock.hasLost()).toBe(true)
    } finally {
      await lock.release()
    }
  })
  it('creates a missing parent directory before acquiring the lock', async () => {
    const path = join(dir, 'missing-sub', 'state.json')
    const lockPath = `${path}.missing-parent.lock`

    const lock = await acquireRefreshFileLock({
      name: 'missing-parent',
      path,
      ttlMs: 5_000,
    })

    expect(lock).not.toBeNull()
    expect(existsSync(lockPath)).toBe(true)

    await lock?.release()
    expect(existsSync(lockPath)).toBe(false)
  })

  it('allows only one contender when the parent directory is missing', async () => {
    const path = join(dir, 'missing-race', 'state.json')
    const options = {
      name: 'missing-parent-contention',
      path,
      ttlMs: 5_000,
    }

    const contenders = await Promise.all([
      acquireRefreshFileLock(options),
      acquireRefreshFileLock(options),
    ])
    const winners = contenders.filter((lock) => lock !== null)

    expect(winners).toHaveLength(1)

    await winners[0]?.release()
    const retry = await acquireRefreshFileLock(options)
    expect(retry).not.toBeNull()
    await retry?.release()
  })

  it('does not let a stalled renewal overwrite a successor that stole its marker', async () => {
    const path = join(dir, 'renewal-race.json')
    const name = 'renewal-race'
    const lockPath = `${path}.${name}.lock`
    const renewalConfirmed = deferred()
    const releaseRenewal = deferred()
    hooks.lifetime.unpark(() => releaseRenewal.resolve())
    const renewalFinished = deferred()
    const start = Date.now()
    let currentNow = start

    const first = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 100,
      now: () => currentNow,
      renew: true,
      renewIntervalMs: 1,
      onStep: async (step) => {
        if (step === 'renewal-owner-confirmed') {
          renewalConfirmed.resolve()
          await releaseRenewal.promise
        }
        if (step === 'renewal-finished') renewalFinished.resolve()
      },
    })
    expect(first).not.toBeNull()

    await observed(hooks.lifetime, renewalConfirmed.promise)
    currentNow = start + 10_000
    const successor = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 100,
      now: () => currentNow,
    })
    expect(successor).not.toBeNull()
    const successorOwner = await readLockOwner(lockPath)

    releaseRenewal.resolve()
    await observed(hooks.lifetime, renewalFinished.promise)

    expect(await readLockOwner(lockPath)).toEqual(successorOwner)
    await first?.release()
    await successor?.release()
  })

  it('retries release when its eviction marker is stolen before lease removal', async () => {
    const path = join(dir, 'release-stolen-marker.json')
    const name = 'release-stolen-marker'
    const lockPath = `${path}.${name}.lock`
    const markerPath = `${lockPath}.evicting`
    let ownerConfirmations = 0
    const lock = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 30_000,
      onStep: async (step) => {
        if (step !== 'release-owner-confirmed') return
        ownerConfirmations += 1
        if (ownerConfirmations !== 1) return
        // Stale-marker recovery can rename a live holder's marker after its
        // lease owner check, even though the lease itself still belongs to it.
        await rename(markerPath, `${markerPath}.displaced`)
      },
    })
    expect(lock).not.toBeNull()

    await lock!.release()

    expect(existsSync(lockPath)).toBe(false)
    expect(ownerConfirmations).toBe(2)
    const successor = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 30_000,
    })
    expect(successor).not.toBeNull()
    await successor!.release()
  })

  it('does not let a stalled release remove a successor that stole its marker', async () => {
    const path = join(dir, 'release-race.json')
    const name = 'release-race'
    const lockPath = `${path}.${name}.lock`
    const releaseConfirmed = deferred()
    const releaseRemoval = deferred()
    hooks.lifetime.unpark(() => releaseRemoval.resolve())
    const start = Date.now()
    let currentNow = start

    const first = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 100,
      now: () => currentNow,
      onStep: async (step) => {
        if (step === 'release-owner-confirmed') {
          releaseConfirmed.resolve()
          await releaseRemoval.promise
        }
      },
    })
    expect(first).not.toBeNull()

    const firstRelease = first!.release()
    await observed(hooks.lifetime, releaseConfirmed.promise)
    currentNow = start + 10_000
    const successor = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 100,
      now: () => currentNow,
    })
    expect(successor).not.toBeNull()
    const successorOwner = await readLockOwner(lockPath)

    releaseRemoval.resolve()
    await firstRelease

    expect(existsSync(lockPath)).toBe(true)
    expect(await readLockOwner(lockPath)).toEqual(successorOwner)
    await successor?.release()
  })

  it('waits for an in-flight renewal before release can remove the lock', async () => {
    const path = join(dir, 'release-renewal-race.json')
    const name = 'release-renewal-race'
    const lockPath = `${path}.${name}.lock`
    const renewalWriteFenced = deferred()
    const releaseRenewal = deferred()
    hooks.lifetime.unpark(() => releaseRenewal.resolve())
    const renewalFinished = deferred()
    const currentNow = Date.now()

    const first = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 100,
      now: () => currentNow,
      renew: true,
      renewIntervalMs: 1,
      onStep: async (step) => {
        if (step === 'renewal-write-fenced') {
          renewalWriteFenced.resolve()
          await releaseRenewal.promise
        }
        if (step === 'renewal-finished') renewalFinished.resolve()
      },
    })
    expect(first).not.toBeNull()

    await observed(hooks.lifetime, renewalWriteFenced.promise)
    const release = first!.release()
    expect(await resolvesWithin(release, 50)).toBe(false)
    releaseRenewal.resolve()
    await observed(hooks.lifetime, renewalFinished.promise)
    await release

    expect(existsSync(lockPath)).toBe(false)
  })

  it('re-checks ownership after the renewal write seam before writing', async () => {
    const path = join(dir, 'renewal-write-seam-race.json')
    const name = 'renewal-write-seam-race'
    const lockPath = `${path}.${name}.lock`
    const renewalWriteFenced = deferred()
    const releaseRenewal = deferred()
    hooks.lifetime.unpark(() => releaseRenewal.resolve())
    const renewalFinished = deferred()
    const start = Date.now()
    let currentNow = start

    const first = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 100,
      now: () => currentNow,
      renew: true,
      renewIntervalMs: 1,
      onStep: async (step) => {
        if (step === 'renewal-write-fenced') {
          renewalWriteFenced.resolve()
          await releaseRenewal.promise
        }
        if (step === 'renewal-finished') renewalFinished.resolve()
      },
    })
    expect(first).not.toBeNull()

    await observed(hooks.lifetime, renewalWriteFenced.promise)
    currentNow = start + 10_000
    const successor = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 100,
      now: () => currentNow,
    })
    expect(successor).not.toBeNull()
    const successorOwner = await readLockOwner(lockPath)

    releaseRenewal.resolve()
    await observed(hooks.lifetime, renewalFinished.promise)

    expect(await readLockOwner(lockPath)).toEqual(successorOwner)
    await first?.release()
    await successor?.release()
  })

  it('relinquishes the lock when its marker is stolen after the final renewal check', async () => {
    const path = join(dir, 'renewal-post-write-race.json')
    const name = 'renewal-post-write-race'
    const lockPath = `${path}.${name}.lock`
    const renewalWriteReady = deferred()
    const releaseRenewal = deferred()
    hooks.lifetime.unpark(() => releaseRenewal.resolve())
    const renewalFinished = deferred()
    const start = Date.now()
    let currentNow = start

    const first = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 100,
      now: () => currentNow,
      renew: true,
      renewIntervalMs: 1,
      onStep: async (step) => {
        if (step === 'renewal-write-finished') {
          renewalWriteReady.resolve()
          await releaseRenewal.promise
        }
        if (step === 'renewal-finished') renewalFinished.resolve()
      },
    })
    expect(first).not.toBeNull()

    await observed(hooks.lifetime, renewalWriteReady.promise)
    currentNow = start + 10_000
    await rm(`${lockPath}.evicting`, { recursive: true, force: true })

    releaseRenewal.resolve()
    await observed(hooks.lifetime, renewalFinished.promise)

    expect(existsSync(lockPath)).toBe(false)
    expect((await observed(hooks.lifetime, first!.whenLost())).reason).toBe(
      'marker-lost',
    )
    expect(first!.hasLost()).toBe(true)
    await first?.release()
  })

  it('preserves a successor record during post-write relinquish', async () => {
    const path = join(dir, 'renewal-relinquish-successor.json')
    const name = 'renewal-relinquish-successor'
    const lockPath = `${path}.${name}.lock`
    const renewalWriteReady = deferred()
    const relinquishRead = deferred()
    const allowRelinquishRead = deferred()
    hooks.lifetime.unpark(() => allowRelinquishRead.resolve())
    const releaseRenewal = deferred()
    hooks.lifetime.unpark(() => releaseRenewal.resolve())
    const renewalFinished = deferred()
    const start = Date.now()
    let currentNow = start

    const first = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 100,
      now: () => currentNow,
      renew: true,
      renewIntervalMs: 1,
      onStep: async (step) => {
        if (step === 'renewal-write-finished') {
          renewalWriteReady.resolve()
          await releaseRenewal.promise
        }
        if (step === 'relinquish-read') {
          relinquishRead.resolve()
          await allowRelinquishRead.promise
        }
        if (step === 'renewal-finished') renewalFinished.resolve()
      },
    })
    expect(first).not.toBeNull()

    await observed(hooks.lifetime, renewalWriteReady.promise)
    currentNow = start + 10_000
    const successor = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 100,
      now: () => currentNow,
    })
    expect(successor).not.toBeNull()
    const successorOwner = await readLockOwner(lockPath)

    releaseRenewal.resolve()
    await observed(hooks.lifetime, relinquishRead.promise)
    await writeFile(lockPath, `${JSON.stringify(successorOwner)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    })
    allowRelinquishRead.resolve()
    await observed(hooks.lifetime, renewalFinished.promise)

    expect(existsSync(lockPath)).toBe(true)
    expect(await readLockOwner(lockPath)).toEqual(successorOwner)
    await first?.release()
    await successor?.release()
  })

  it('reschedules after marker contention and advances the lease', async () => {
    const path = join(dir, 'renewal-contention.json')
    const name = 'renewal-contention'
    const lockPath = `${path}.${name}.lock`
    const markerPath = `${lockPath}.evicting`
    const markerUnavailable = deferred()
    const renewed = deferred()
    const start = Date.now()
    let currentNow = start
    let sawRenewalWrite = false
    let planted = false
    let before: Awaited<ReturnType<typeof readLockOwner>>
    const lock = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 10_000,
      now: () => currentNow,
      renew: true,
      renewIntervalMs: 10,
      onStep: async (step) => {
        if (step === 'renewal-marker-unavailable') {
          markerUnavailable.resolve()
          currentNow = start + 100
          await rm(markerPath, { recursive: true, force: true })
        }
        if (step === 'renewal-write-fenced') sawRenewalWrite = true
        if (step !== 'renewal-finished') return
        if (!planted) {
          // Renewal has released its marker and cannot schedule its next
          // attempt until this observer returns. Plant contention in that gap.
          before = await readLockOwner(lockPath)
          await mkdir(markerPath)
          planted = true
          sawRenewalWrite = false
        } else if (sawRenewalWrite) renewed.resolve()
      },
    })
    expect(lock).not.toBeNull()
    let lossObserved = false
    void lock!.whenLost().then(() => {
      lossObserved = true
    })
    try {
      await markerUnavailable.promise
      await renewed.promise
      const after = await readLockOwner(lockPath)
      expect(after.ownerId).toBe(before!.ownerId)
      expect(after.expiresAt).toBeGreaterThan(before!.expiresAt)
      expect(lock!.hasLost()).toBe(false)
    } finally {
      await lock?.release()
    }
    expect(lossObserved).toBe(false)
  })

  it('reschedules after a renewal marker failure throws', async () => {
    const path = join(dir, 'renewal-throw.json')
    const name = 'renewal-throw'
    const lockPath = `${path}.${name}.lock`
    const injectedFailure = deferred()
    const renewed = deferred()
    const start = Date.now()
    let currentNow = start
    let injected = false
    let sawRenewalWrite = false

    const lock = await acquireRefreshFileLock({
      name,
      path,
      ttlMs: 10_000,
      now: () => currentNow,
      renew: true,
      renewIntervalMs: 10,
      onStep: (step) => {
        if (step === 'renewal-owner-confirmed' && !injected) {
          injected = true
          injectedFailure.resolve()
          throw new Error('injected renewal marker failure')
        }
        if (step === 'renewal-write-fenced') sawRenewalWrite = true
        if (step === 'renewal-finished' && sawRenewalWrite) renewed.resolve()
      },
    })
    expect(lock).not.toBeNull()
    const before = await readLockOwner(lockPath)

    await observed(hooks.lifetime, injectedFailure.promise)
    currentNow = start + 100
    await observed(hooks.lifetime, renewed.promise)

    const after = await readLockOwner(lockPath)
    expect(after.ownerId).toBe(before.ownerId)
    expect(after.expiresAt).toBeGreaterThan(before.expiresAt)
    expect(lock!.hasLost()).toBe(false)
    let lossObserved = false
    void lock!.whenLost().then(() => {
      lossObserved = true
    })
    await lock?.release()
    expect(lossObserved).toBe(false)
  })

  it('waits for a fresh eviction marker before releasing', async () => {
    const path = join(dir, 'release-fresh-marker.json')
    const name = 'release-fresh-marker'
    const lockPath = `${path}.${name}.lock`
    const markerPath = `${lockPath}.evicting`
    const lock = await acquireRefreshFileLock({ name, path, ttlMs: 30_000 })
    expect(lock).not.toBeNull()
    await createEvictionMarker(markerPath)

    const markerReleased = (async () => {
      await new Promise((resolve) => setTimeout(resolve, 300))
      await rm(markerPath, { recursive: true, force: true })
    })()
    try {
      await lock!.release()
      expect(existsSync(lockPath)).toBe(false)
    } finally {
      await markerReleased
    }
  })

  it('waits until a fresh abandoned marker becomes stale and recovers it', async () => {
    const path = join(dir, 'release-abandoned-marker.json')
    const name = 'release-abandoned-marker'
    const lockPath = `${path}.${name}.lock`
    const markerPath = `${lockPath}.evicting`
    const lock = await acquireRefreshFileLock({ name, path, ttlMs: 30_000 })
    expect(lock).not.toBeNull()
    await createEvictionMarker(markerPath)

    const started = performance.now()
    await lock!.release()
    expect(performance.now() - started).toBeGreaterThanOrEqual(4_900)
    expect(existsSync(lockPath)).toBe(false)
    expect(existsSync(markerPath)).toBe(false)
  }, 15_000)

  it('bounds release when an eviction marker stays fresh past the deadline', async () => {
    const path = join(dir, 'release-busy-marker.json')
    const name = 'release-busy-marker'
    const lockPath = `${path}.${name}.lock`
    const markerPath = `${lockPath}.evicting`
    const lock = await acquireRefreshFileLock({ name, path, ttlMs: 30_000 })
    expect(lock).not.toBeNull()
    await createEvictionMarker(markerPath)
    // Keep the marker fresh beyond release's deadline without a refresh timer
    // whose scheduling could accidentally allow stale-marker recovery.
    const future = new Date(Date.now() + 60_000)
    await utimes(markerPath, future, future)

    try {
      resetLoggerForTest()
      const capture = createCaptureSink()
      initLogger({ captureSink: capture.sink })
      const started = performance.now()
      await lock!.release()
      const elapsed = performance.now() - started
      expect(elapsed).toBeGreaterThanOrEqual(6_000)
      expect((await readLockOwner(lockPath)).ownerId).toBe(lock!.ownerId)
      expect(existsSync(markerPath)).toBe(true)
      expect(
        capture.records.filter((record) => record.channel === 'fs'),
      ).toEqual([
        {
          channel: 'fs',
          level: 'warn',
          message: 'File lock release deadline expired',
          data: { lockPath },
        },
      ])
    } finally {
      resetLoggerForTest()
      await rm(markerPath, { recursive: true, force: true })
      await lock!.release()
    }
  }, 15_000)

  it('retries release after recovering a stale marker', async () => {
    const path = join(dir, 'release-stale-marker.json')
    const name = 'release-stale-marker'
    const lockPath = `${path}.${name}.lock`
    const markerPath = `${lockPath}.evicting`
    const lock = await acquireRefreshFileLock({ name, path, ttlMs: 10_000 })
    expect(lock).not.toBeNull()

    await mkdir(markerPath)
    await writeFile(
      join(markerPath, 'owner.json'),
      `${JSON.stringify({ ownerId: 'stale-marker', createdAt: 0 })}\n`,
      { encoding: 'utf8', mode: 0o600 },
    )
    const staleAt = new Date(Date.now() - 10_000)
    await utimes(markerPath, staleAt, staleAt)

    await lock?.release()

    expect(existsSync(lockPath)).toBe(false)
  })

  it('removes its own eviction marker when the owner write fails', async () => {
    const path = join(dir, 'orphan-cleanup.json')
    const name = 'orphan-cleanup'
    const lockPath = `${path}.${name}.lock`
    const markerPath = `${lockPath}.evicting`
    await writeFile(
      lockPath,
      `${JSON.stringify({ ownerId: 'stale', expiresAt: Date.now() - 1_000 })}\n`,
      { encoding: 'utf8', mode: 0o600 },
    )
    const failure = Object.assign(new Error('injected owner write failure'), {
      code: 'EACCES',
    })
    setEvictionMarkerTestHooksForTest({
      failOwnerWrite: () => {
        throw failure
      },
    })
    let caught: unknown
    try {
      await acquireRefreshFileLock({ name, path, ttlMs: 10_000 })
    } catch (error) {
      caught = error
    } finally {
      setEvictionMarkerTestHooksForTest(undefined)
    }
    expect(caught).toBe(failure)
    // The directory this process created must not stay behind as a fresh
    // ownerless marker that blocks the next contender for the full TTL.
    expect(existsSync(markerPath)).toBe(false)
    const started = performance.now()
    const lock = await acquireRefreshFileLock({ name, path, ttlMs: 10_000 })
    expect(performance.now() - started).toBeLessThan(1_000)
    expect(lock).not.toBeNull()
    await lock?.release()
    expect(existsSync(markerPath)).toBe(false)
    expect(existsSync(lockPath)).toBe(false)
  })

  it('backs off when an owner write finds no directory, and leaves a marker that looks like its own', async () => {
    const path = join(dir, 'owner-enoent.json')
    const name = 'owner-enoent'
    const lockPath = `${path}.${name}.lock`
    const markerPath = `${lockPath}.evicting`
    await writeFile(
      lockPath,
      `${JSON.stringify({ ownerId: 'stale', expiresAt: Date.now() - 1_000 })}\n`,
      { encoding: 'utf8', mode: 0o600 },
    )
    // On POSIX the write can only fail this way when our directory was gone.
    // The directory still there stands for a contender's new marker that got
    // the same inode number, which Linux does and a test can't force.
    // Windows can also refuse a write inside our own directory with ENOENT.
    // Retrying that would only end in a timeout that hides the cause.
    const failure = Object.assign(new Error('injected owner write failure'), {
      code: 'ENOENT',
    })
    setEvictionMarkerTestHooksForTest({
      failOwnerWrite: () => {
        throw failure
      },
    })
    let caught: unknown
    let lock: unknown
    try {
      lock = await acquireRefreshFileLock({ name, path, ttlMs: 10_000 })
    } catch (error) {
      caught = error
    } finally {
      setEvictionMarkerTestHooksForTest(undefined)
    }
    if (process.platform === 'win32') {
      expect(caught).toBe(failure)
      expect(existsSync(markerPath)).toBe(false)
    } else {
      expect(caught).toBeUndefined()
      expect(lock).toBeNull()
      expect(existsSync(markerPath)).toBe(true)
    }
  })

  it('leaves a replaced eviction marker alone when cleaning up after a failed owner write', async () => {
    const path = join(dir, 'orphan-fence.json')
    const name = 'orphan-fence'
    const lockPath = `${path}.${name}.lock`
    const markerPath = `${lockPath}.evicting`
    await writeFile(
      lockPath,
      `${JSON.stringify({ ownerId: 'stale', expiresAt: Date.now() - 1_000 })}\n`,
      { encoding: 'utf8', mode: 0o600 },
    )
    const failure = Object.assign(new Error('injected owner write failure'), {
      code: 'EACCES',
    })
    setEvictionMarkerTestHooksForTest({
      beforeOwnerWrite: async (evictPath) => {
        // A contender steals our directory and publishes its own marker
        // before our owner write fails.
        await rm(evictPath, { recursive: true, force: true })
        await mkdir(evictPath)
        await writeFile(
          join(evictPath, 'owner.json'),
          `${JSON.stringify({ ownerId: 'contender', createdAt: Date.now() })}\n`,
          { encoding: 'utf8', mode: 0o600 },
        )
      },
      failOwnerWrite: () => {
        throw failure
      },
    })
    let caught: unknown
    try {
      await acquireRefreshFileLock({ name, path, ttlMs: 10_000 })
    } catch (error) {
      caught = error
    } finally {
      setEvictionMarkerTestHooksForTest(undefined)
    }
    expect(caught).toBe(failure)
    // Our cleanup must not delete the contender's replacement.
    expect(existsSync(markerPath)).toBe(true)
    expect(
      JSON.parse(await readFile(join(markerPath, 'owner.json'), 'utf8'))
        .ownerId,
    ).toBe('contender')
    await rm(markerPath, { recursive: true, force: true })
  })

  it('recovers an ownerless eviction marker past the grace without waiting for the TTL', async () => {
    const path = join(dir, 'ownerless-grace.json')
    const name = 'ownerless-grace'
    const lockPath = `${path}.${name}.lock`
    const markerPath = `${lockPath}.evicting`
    await writeFile(
      lockPath,
      `${JSON.stringify({ ownerId: 'stale', expiresAt: Date.now() - 1_000 })}\n`,
      { encoding: 'utf8', mode: 0o600 },
    )
    // Ownerless but older than the 1 s grace, still well within the 5 s TTL.
    await mkdir(markerPath)
    const old = new Date(Date.now() - 2_000)
    await utimes(markerPath, old, old)
    const started = performance.now()
    const lock = await acquireRefreshFileLock({ name, path, ttlMs: 10_000 })
    expect(performance.now() - started).toBeLessThan(4_000)
    expect(lock).not.toBeNull()
    await lock?.release()
    expect(existsSync(lockPath)).toBe(false)
  })

  it('keeps a young ownerless eviction marker fresh', async () => {
    const path = join(dir, 'ownerless-young.json')
    const name = 'ownerless-young'
    const lockPath = `${path}.${name}.lock`
    const markerPath = `${lockPath}.evicting`
    await writeFile(
      lockPath,
      `${JSON.stringify({ ownerId: 'stale', expiresAt: Date.now() - 1_000 })}\n`,
      { encoding: 'utf8', mode: 0o600 },
    )
    // A live holder can be between mkdir and its owner write for tens of
    // milliseconds on slow filesystems; a brand-new ownerless marker must
    // still count as fresh so the holder can finish its write.
    await mkdir(markerPath)
    const lock = await acquireRefreshFileLock({ name, path, ttlMs: 10_000 })
    expect(lock).toBeNull()
    expect(existsSync(markerPath)).toBe(true)
    await rm(markerPath, { recursive: true, force: true })
  })

  it('elects one owner across 512 plain stale-lock contentions', async () => {
    // The callback tests above pause specific renewal and release races;
    // this test checks that simultaneous stale-lock attempts elect one owner.
    const path = join(dir, 'plain-contention.json')
    const name = 'plain-contention'
    const lockPath = `${path}.${name}.lock`

    const clock = phaseClock('Stale elections failure phases', 30_000)
    try {
      for (let round = 0; round < 512; round++) {
        clock.mark('round-start', { round })
        await clock.span('stale-write', { round }, () =>
          writeFile(
            lockPath,
            `${JSON.stringify({ ownerId: 'stale-owner', expiresAt: 0 })}\n`,
            { encoding: 'utf8', mode: 0o600 },
          ),
        )
        const contenders = await Promise.all([
          clock.span('acquire-A', { round }, () =>
            acquireRefreshFileLock({ name, path, ttlMs: 1_000 }),
          ),
          clock.span('acquire-B', { round }, () =>
            acquireRefreshFileLock({ name, path, ttlMs: 1_000 }),
          ),
        ])
        const winners = contenders.filter((lock) => lock !== null)

        expect(winners).toHaveLength(1)
        await clock.span('release', { round }, async () => {
          await winners[0]?.release()
        })
        clock.mark('round-end', { round })
      }
      clock.succeeded()
    } finally {
      clock.finish()
    }
  }, 30_000)
})
