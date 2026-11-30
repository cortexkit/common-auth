import { beforeEach, expect, spyOn } from 'bun:test'
import * as fs from 'node:fs/promises'
import { join } from 'node:path'
import {
  LockContentionError,
  LockOwnershipError,
  lockPathFor,
  WRITER_LOCK_CONSTANTS,
  withLock,
} from '../../src/fs/index.js'
import {
  acquireRefreshFileLock,
  acquireRefreshFileLockWithClock,
  isLostMarkerRaceError,
} from '../../src/fs/refresh-file-lock.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import { makeTempDir } from '../fixtures/scratch.js'

const hooks = lifetimeHooks()
const { afterEach, test } = hooks

let dir: string
let target: string
const name = 'preferences'
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
beforeEach(async () => {
  dir = await makeTempDir()
  target = join(dir, 'state.json')
})
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true })
})

test('lock paths and frozen writer constants preserve writer defaults', () => {
  expect(lockPathFor(target, name)).toBe(`${target}.preferences.lock`)
  expect(WRITER_LOCK_CONSTANTS).toEqual({
    sidebar: {
      name: 'sidebar-write',
      ttlMs: 10000,
      timeoutMs: 15000,
      renew: true,
    },
    preferences: { name, ttlMs: 10000, timeoutMs: 2000, renew: true },
  })
  expect(Object.isFrozen(WRITER_LOCK_CONSTANTS)).toBe(true)
  expect(Object.isFrozen(WRITER_LOCK_CONSTANTS.sidebar)).toBe(true)
  expect(Object.isFrozen(WRITER_LOCK_CONSTANTS.preferences)).toBe(true)
})

test('withLock forwards awaited lock steps and renewal timer observations', async () => {
  const steps: string[] = []
  const timers: string[] = []
  await withLock(
    target,
    {
      name,
      ttlMs: 10_000,
      timeoutMs: 100,
      renew: true,
      onStep: async (step) => {
        steps.push(step)
      },
      onRenewalTimer: (event) => {
        timers.push(event)
      },
    },
    async (lock) => {
      expect(timers).toEqual(['scheduled'])
      await lock.assertOwned()
    },
  )
  expect(steps).toContain('release-owner-confirmed')
  expect(timers).toEqual(['scheduled', 'cancelled'])
})

test('withLock renews a 500 ms lease before a second callback can enter', async () => {
  const epoch = Date.UTC(2026, 0, 1)
  const origin = performance.now()
  const clock = spyOn(Date, 'now').mockImplementation(
    () => epoch + Math.floor(performance.now() - origin),
  )
  const options = { name, ttlMs: 500, timeoutMs: 2000, renew: true }
  const order: string[] = []
  const entered = Promise.withResolvers<void>()
  try {
    const first = withLock(target, options, async () => {
      entered.resolve()
      await sleep(900)
      order.push('first ended')
    })
    const second = async () => {
      await Promise.race([entered.promise, first])
      await sleep(600)
      await withLock(target, options, async () => {
        order.push('second started')
      })
    }
    const results = await Promise.allSettled([first, second()])
    for (const result of results) {
      if (result.status === 'rejected') throw result.reason
    }
    expect(order).toEqual(['first ended', 'second started'])
  } finally {
    clock.mockRestore()
  }
})

test('the fs subpath exports the try-once lock: a held lock returns null until released', async () => {
  const publicApi = await import('../../src/fs/index.js')
  const first = await publicApi.acquireRefreshFileLock({
    name,
    ttlMs: 10000,
    path: target,
  })
  expect(first).not.toBeNull()
  expect(
    await publicApi.acquireRefreshFileLock({
      name,
      ttlMs: 10000,
      path: target,
    }),
  ).toBeNull()
  await first?.release()
  const again = await publicApi.acquireRefreshFileLock({
    name,
    ttlMs: 10000,
    path: target,
  })
  expect(again).not.toBeNull()
  await again?.release()
  expect(publicApi.isLostMarkerRaceError({ code: 'EINVAL' })).toBe(true)
})

test.skipIf(process.platform !== 'win32')(
  'the fs subpath classifies a sharing violation on the lock owner file as a changing record',
  async () => {
    const publicApi = await import('../../src/fs/index.js')
    const record = lockPathFor(target, name)
    const owner = new publicApi.PrivateFileError(
      join(record, 'owner.json'),
      'read',
      { reason: 'io-error', win32Code: 32 },
    )
    expect(publicApi.isChangingLockRecord(owner, target, name)).toBe(true)
    expect(publicApi.isChangingLockRecordAtPath(owner, record)).toBe(true)
    const elsewhere = new publicApi.PrivateFileError(target, 'read', {
      reason: 'io-error',
      win32Code: 32,
    })
    expect(publicApi.isChangingLockRecord(elsewhere, target, name)).toBe(false)
  },
)

test('classifies ENOENT EINVAL and ENOTDIR as lost marker races', () => {
  for (const code of ['ENOENT', 'EINVAL', 'ENOTDIR'])
    expect(isLostMarkerRaceError({ code })).toBe(true)
  expect(isLostMarkerRaceError({ code: 'EPERM' })).toBe(false)
})

test('acquisition writes private newline-terminated owner bytes', async () => {
  const lock = await acquireRefreshFileLockWithClock({
    path: target,
    name,
    ttlMs: 10000,
    now: () => 100,
  })
  try {
    const bytes = await fs.readFile(lockPathFor(target, name), 'utf8')
    const owner = JSON.parse(bytes)
    expect(Object.keys(owner)).toEqual(['ownerId', 'expiresAt'])
    expect(typeof owner.ownerId).toBe('string')
    expect(owner.expiresAt).toBe(10100)
    expect(bytes).toBe(`${JSON.stringify(owner)}\n`)
    expect((await fs.stat(lockPathFor(target, name))).mode & 0o777).toBe(0o600)
  } finally {
    await lock?.release()
  }
})

test('eviction marker has a private distinct evicter identity', async () => {
  const path = lockPathFor(target, name)
  const ownerId = 'expired-holder'
  await fs.writeFile(path, JSON.stringify({ ownerId, expiresAt: 0 }))
  let observed = false
  const lock = await acquireRefreshFileLock({
    path: target,
    name,
    ttlMs: 10000,
    onStep: async (step) => {
      if (step !== 'eviction-marker-acquired') return
      observed = true
      expect((await fs.stat(`${path}.evicting`)).isDirectory()).toBe(true)
      const markerPath = join(`${path}.evicting`, 'owner.json')
      const bytes = await fs.readFile(markerPath, 'utf8')
      const marker = JSON.parse(bytes)
      expect(Object.keys(marker)).toEqual(['ownerId', 'createdAt'])
      expect(typeof marker.ownerId).toBe('string')
      expect(marker.ownerId).not.toBe(ownerId)
      expect(Number.isFinite(marker.createdAt)).toBe(true)
      expect(bytes).toBe(`${JSON.stringify(marker)}\n`)
      expect((await fs.stat(markerPath)).mode & 0o777).toBe(0o600)
    },
  })
  try {
    expect(observed).toBe(true)
    expect(lock).not.toBeNull()
  } finally {
    await lock?.release()
  }
})

test('reads expired legacy owner.json despite a fresh directory mtime', async () => {
  const path = lockPathFor(target, name)
  await fs.mkdir(path)
  await fs.writeFile(
    join(path, 'owner.json'),
    JSON.stringify({ ownerId: 'legacy', expiresAt: 0 }),
  )
  let ran = false
  await withLock(target, { name, ttlMs: 10000, timeoutMs: 50 }, async () => {
    ran = true
  })
  expect(ran).toBe(true)
})

for (const newline of [true, false]) {
  test(
    newline
      ? 'contention waits and reports lock identity'
      : 'newline-free live payload beats backdated mtime',
    async () => {
      const timeoutMs = 50
      const path = lockPathFor(target, name)
      await fs.writeFile(
        path,
        JSON.stringify({
          ownerId: 'live',
          expiresAt: Date.now() + timeoutMs + 6000,
        }) + (newline ? '\n' : ''),
      )
      if (!newline) await fs.utimes(path, new Date(0), new Date(0))
      let ran = false
      const start = performance.now()
      let caught: unknown
      try {
        await withLock(target, { name, ttlMs: 3000, timeoutMs }, async () => {
          ran = true
        })
      } catch (error) {
        caught = error
      }
      expect(caught).toBeInstanceOf(LockContentionError)
      expect((caught as LockContentionError).name).toBe('LockContentionError')
      expect((caught as LockContentionError).details).toEqual({
        target,
        name,
        timeoutMs,
      })
      expect(performance.now() - start).toBeGreaterThanOrEqual(timeoutMs)
      expect(performance.now() - start).toBeLessThan(timeoutMs + 5000)
      expect(ran).toBe(false)
    },
  )
}

for (const rejects of [false, true]) {
  test(
    rejects
      ? 'withLock releases and stops renewal after rejection'
      : 'withLock releases and stops renewal after fulfilment',
    async () => {
      const options = { name, ttlMs: 3000, timeoutMs: 50, renew: true }
      const ordinary = new Error('ordinary')
      try {
        await withLock(target, options, async () => {
          if (rejects) throw ordinary
        })
      } catch (error) {
        expect(error).toBe(ordinary)
      }
      let ran = false
      await withLock(target, options, async () => {
        ran = true
      })
      expect(ran).toBe(true)
      await sleep(1100)
      expect(
        await fs.access(lockPathFor(target, name)).then(
          () => true,
          () => false,
        ),
      ).toBe(false)
    },
  )
}

test('withLock defaults to no renewal', async () => {
  await withLock(target, { name, ttlMs: 3000, timeoutMs: 50 }, async () => {
    const before = await fs.readFile(lockPathFor(target, name), 'utf8')
    await sleep(1500)
    expect(await fs.readFile(lockPathFor(target, name), 'utf8')).toBe(before)
  })
})

for (const invalidation of ['foreign', 'expired', 'unreadable']) {
  test(`assertOwned rejects ${invalidation} ownership`, async () => {
    const lock = await acquireRefreshFileLock({
      path: target,
      name,
      ttlMs: 10000,
    })
    expect(lock).not.toBeNull()
    const path = lockPathFor(target, name)
    const owner = JSON.parse(await fs.readFile(path, 'utf8'))
    if (invalidation === 'unreadable') await fs.rm(path)
    else
      await fs.writeFile(
        path,
        JSON.stringify({
          ownerId: invalidation === 'foreign' ? 'foreign' : owner.ownerId,
          expiresAt: invalidation === 'expired' ? 0 : Date.now() + 10000,
        }),
      )
    try {
      let caught: unknown
      try {
        await lock!.assertOwned()
      } catch (error) {
        caught = error
      }
      expect(caught).toBeInstanceOf(LockOwnershipError)
      expect((caught as LockOwnershipError).details).toMatchObject({
        target,
        name,
      })
    } finally {
      await lock?.release()
    }
  })
}

test('renewal stages private owner bytes and atomically renames while assertOwned remains valid', async () => {
  const path = lockPathFor(target, name)
  const lifetime = hooks.lifetime
  const lock = await lifetime.operation(
    acquireRefreshFileLock({
      path: target,
      name,
      ttlMs: 10000,
      renew: true,
      renewIntervalMs: 100,
    }),
  )
  // Acquisition can succeed before a setup read fails, outside the body's finally.
  // Releasing the handle also stops and joins its renewal timer.
  if (lock) lifetime.finish(() => lock.release())
  const before = JSON.parse(await fs.readFile(path, 'utf8'))
  const originalOpen = fs.open
  const originalRename = fs.rename
  let writes = 0
  let renames = 0
  let observedError: unknown
  let finish!: () => void
  const observed = new Promise<void>((resolve) => {
    finish = resolve
  })
  const writeSpy = spyOn(fs, 'open').mockImplementation(
    async (...args: Parameters<typeof fs.open>) => {
      if (
        String(args[0]).startsWith(`${path}.`) &&
        String(args[0]).endsWith('.tmp')
      ) {
        writes++
        try {
          await lock!.assertOwned()
        } catch (error) {
          observedError = error
        }
        expect(args[1]).toBe('wx')
        expect(args[2]).toBe(0o600)
      }
      return originalOpen(...args)
    },
  )
  const renameSpy = spyOn(fs, 'rename').mockImplementation(
    async (...args: Parameters<typeof fs.rename>) => {
      if (String(args[1]) === path) {
        renames++
        expect(String(args[0])).not.toBe(path)
        expect((await fs.stat(args[0])).mode & 0o777).toBe(0o600)
        await originalRename(...args)
        finish()
        return
      }
      return originalRename(...args)
    },
  )
  try {
    // Wait for the renewal itself, not a fixed window: on a loaded host the
    // first 100 ms renewal can take longer than any chosen window. If renewal
    // never runs, the runner's own test timeout fails this test by name, and
    // teardown's cancellation releases this wait so the body can finish and
    // cleanup is not held until the hook times out.
    await Promise.race([observed, lifetime.untilCancelled()])
    expect(writes).toBeGreaterThan(0)
    expect(renames).toBeGreaterThan(0)
    expect(observedError).toBeUndefined()
    const bytes = await fs.readFile(path, 'utf8')
    const after = JSON.parse(bytes)
    expect(after.ownerId).toBe(before.ownerId)
    expect(after.expiresAt).toBeGreaterThan(before.expiresAt)
    expect(bytes).toBe(`${JSON.stringify(after)}\n`)
    expect((await fs.stat(path)).mode & 0o777).toBe(0o600)
    await lock!.assertOwned()
  } finally {
    writeSpy.mockRestore()
    renameSpy.mockRestore()
    await lock?.release()
  }
})
