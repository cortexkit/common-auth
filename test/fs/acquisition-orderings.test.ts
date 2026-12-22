import { beforeEach, describe, expect, spyOn } from 'bun:test'
import * as fs from 'node:fs/promises'
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import {
  acquireRefreshFileLockWithClock as acquireRefreshFileLock,
  setEvictionMarkerTestHooksForTest,
} from '../../src/fs/refresh-file-lock.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import { observed } from '../fixtures/observed.js'
import { makeTempDir } from '../fixtures/scratch.js'

const hooks = lifetimeHooks()
const { it, afterEach } = hooks
let dir: string
beforeEach(async () => {
  dir = await makeTempDir('acquisition-orderings-')
})
afterEach(async () => {
  setEvictionMarkerTestHooksForTest()
  await rm(dir, { recursive: true, force: true })
})
type Step = Parameters<
  NonNullable<Parameters<typeof acquireRefreshFileLock>[0]['onStep']>
>[0]

function barrier() {
  let enter!: () => void
  let resume!: () => void
  const entered = new Promise<void>((resolve) => {
    enter = resolve
  })
  const resumed = new Promise<void>((resolve) => {
    resume = resolve
  })
  hooks.lifetime.unpark(() => resume())
  return {
    entered,
    resume,
    park: async () => {
      enter()
      await resumed
    },
  }
}

async function scenario() {
  const path = join(dir, 'tokens.json')
  const name = 'refresh'
  const lockPath = `${path}.${name}.lock`
  const marker = `${lockPath}.evicting`
  let now = Date.now()
  await writeFile(
    lockPath,
    JSON.stringify({ ownerId: 'original-stale', expiresAt: now - 1 }),
  )
  const expireMarker = async () => {
    await utimes(marker, new Date(now - 10_000), new Date(now - 10_000))
  }
  const staleMarker = async () => {
    await mkdir(marker)
    await expireMarker()
  }
  // The displaced-marker orders need a contender that acts after its recovery
  // turn has run out, as after a suspension.
  const expireTurn = async () => {
    await utimes(`${lockPath}.recovering`, new Date(0), new Date(0))
  }
  const owner = async () =>
    JSON.parse(await readFile(lockPath, 'utf8')) as {
      ownerId: string
      expiresAt: number
    }
  const start = (
    steps: string[],
    pause?:
      | { step: Step; gate: ReturnType<typeof barrier> }
      | { step: Step; gate: ReturnType<typeof barrier> }[],
    onStep?: (step: Step) => Promise<void>,
    renew = false,
  ) => {
    const operation = acquireRefreshFileLock({
      path,
      name,
      ttlMs: 60_000,
      renew,
      now: () => now,
      onRenewalTimer: (event) => {
        steps.push(`renewal-${event}`)
      },
      onContended: () => {
        steps.push('live-owner-refused')
      },
      onStep: async (step) => {
        if (step !== 'lock-read-ready' && step !== 'lock-missing')
          steps.push(step)
        await onStep?.(step)
        for (const point of pause
          ? Array.isArray(pause)
            ? pause
            : [pause]
          : []) {
          if (step === point.step) await point.gate.park()
        }
      },
    })
    return hooks.lifetime.operation(
      operation.then((lock) => {
        if (lock) hooks.lifetime.finish(() => lock.release())
        return lock
      }),
    )
  }
  return {
    start,
    staleMarker,
    expireTurn,
    owner,
    lockPath,
    marker,
    advance: () => {
      now += 60_001
    },
  }
}
const stolen = [
  'stale-lock-observed',
  'eviction-marker-acquired',
  'stale-lock-confirmed',
  'stale-lock-removed',
  'stale-lock-recreated',
]

describe('deterministic stale acquisition orderings', () => {
  it('stale lock recreation hook rejection propagates and leaves one unrenewed lease until takeover', async () => {
    const s = await scenario()
    const a: string[] = [],
      beforeExpiry: string[] = [],
      afterExpiry: string[] = []
    const failure = new Error('recreation control failed')
    let createdOwner: string | undefined
    const first = s.start(
      a,
      undefined,
      async (step) => {
        if (step !== 'stale-lock-recreated') return
        createdOwner = (await s.owner()).ownerId
        throw failure
      },
      true,
    )
    expect(
      await first.then(
        () => undefined,
        (error: unknown) => error,
      ),
    ).toBe(failure)
    expect(a).toEqual(stolen)
    expect(createdOwner).toBeString()
    expect(createdOwner).not.toBe('original-stale')
    const abandoned = await s.owner()
    expect(abandoned.ownerId).toBe(createdOwner!)
    expect(await stat(s.marker).catch((error) => error.code)).toBe('ENOENT')
    expect(await s.start(beforeExpiry)).toBeNull()
    expect(beforeExpiry).toEqual(['live-owner-refused'])
    expect(await s.owner()).toEqual(abandoned)
    s.advance()
    const successor = await s.start(afterExpiry)
    expect(successor).not.toBeNull()
    expect(afterExpiry).toEqual(stolen)
    expect(successor!.ownerId).not.toBe(createdOwner!)
    expect((await s.owner()).ownerId).toBe(successor!.ownerId)
    await successor!.assertOwned()
    expect(a).toEqual(stolen)
  })

  it('post-fence marker loss preserves the successor after stale lock recreation', async () => {
    const s = await scenario()
    const a: string[] = [],
      b: string[] = []
    const gate = barrier()
    const first = s.start(a, { step: 'stale-lock-recreated', gate })
    await observed(hooks.lifetime, gate.entered)
    const displaced = await s.owner()
    expect(a).toEqual(stolen)
    s.advance()
    const winner = await s.start(b)
    expect(winner).not.toBeNull()
    const successor = await s.owner()
    expect(successor.ownerId).toBe(winner!.ownerId)
    expect(successor.ownerId).not.toBe(displaced.ownerId)
    expect(b).toEqual([
      'stale-lock-observed',
      'stale-marker-stat',
      'stale-marker-claimed',
      ...stolen,
    ])
    await winner!.assertOwned()
    gate.resume()
    expect(await first).toBeNull()
    expect(await s.owner()).toEqual(successor)
    await winner!.assertOwned()
    expect(a).toEqual([...stolen, 'relinquish-read'])
  })

  it('post-fence marker loss removes its own recreated record without an orphan', async () => {
    const s = await scenario()
    const a: string[] = []
    const gate = barrier()
    const first = s.start(a, { step: 'stale-lock-recreated', gate })
    await observed(hooks.lifetime, gate.entered)
    expect((await s.owner()).ownerId).not.toBe('original-stale')
    expect(a).toEqual(stolen)
    await rm(s.marker, { recursive: true, force: true })
    gate.resume()
    expect(await first).toBeNull()
    expect(
      await readFile(s.lockPath, 'utf8').catch((error) => error.code),
    ).toBe('ENOENT')
    expect(a).toEqual([...stolen, 'relinquish-read'])
  })

  it('ordering 1 refuses a fresh occupied eviction marker after observing the original stale lock', async () => {
    const s = await scenario()
    const a: string[] = [],
      b: string[] = []
    const gate = barrier(),
      firstObserved = barrier(),
      secondObserved = barrier()
    const first = s.start(a, [
      { step: 'stale-lock-observed', gate: firstObserved },
      { step: 'stale-lock-confirmed', gate },
    ])
    await observed(hooks.lifetime, firstObserved.entered)
    const challenger = s.start(b, {
      step: 'stale-lock-observed',
      gate: secondObserved,
    })
    await observed(hooks.lifetime, secondObserved.entered)
    firstObserved.resume()
    await observed(hooks.lifetime, gate.entered)
    expect((await s.owner()).ownerId).toBe('original-stale')
    secondObserved.resume()
    const second = await challenger
    expect(second).toBeNull()
    expect(b).toEqual(['stale-lock-observed'])
    expect((await s.owner()).ownerId).toBe('original-stale')
    gate.resume()
    const winner = await first
    expect(winner).not.toBeNull()
    expect(a).toEqual(stolen)
    expect((await s.owner()).ownerId).toBe(winner!.ownerId)
    await winner!.assertOwned()
  })

  it('ordering 2 rechecks liveness under the marker and preserves the replacement owner', async () => {
    const s = await scenario()
    const a: string[] = [],
      b: string[] = []
    const gate = barrier()
    const first = s.start(a, { step: 'stale-lock-observed', gate })
    await observed(hooks.lifetime, gate.entered)
    expect((await s.owner()).ownerId).toBe('original-stale')
    const winner = await s.start(b)
    expect(winner).not.toBeNull()
    const successor = await s.owner()
    gate.resume()
    expect(await first).toBeNull()
    expect(a).toEqual([
      'stale-lock-observed',
      'eviction-marker-acquired',
      'live-owner-refused',
    ])
    expect(b).toEqual(stolen)
    expect(await s.owner()).toEqual(successor)
    await winner!.assertOwned()
  })

  it('ordering 3 gives the top-of-loop exclusive create the deletion gap and refuses the holder recreate', async () => {
    const s = await scenario()
    await s.staleMarker()
    const a: string[] = [],
      b: string[] = []
    const retry = barrier(),
      gap = barrier()
    // The old marker was renamed away from the active pathname. Resuming its
    // removal lets the acquisition loop retry an exclusive lock-file create.
    const challenger = s.start(b, { step: 'stale-marker-claimed', gate: retry })
    await observed(hooks.lifetime, retry.entered)
    const holder = s.start(a, { step: 'stale-lock-removed', gate: gap })
    await observed(hooks.lifetime, gap.entered)
    retry.resume()
    const winner = await challenger
    expect(winner).not.toBeNull()
    const successor = await s.owner()
    gap.resume()
    expect(await holder).toBeNull()
    expect(a).toEqual(stolen.slice(0, -1))
    expect(b).toEqual([
      'stale-lock-observed',
      'stale-marker-stat',
      'stale-marker-claimed',
    ])
    expect(await s.owner()).toEqual(successor)
    await winner!.assertOwned()
  })

  it('ordering 4 refuses the newly live lock on retry after its earlier stale observation', async () => {
    const s = await scenario()
    await s.staleMarker()
    const a: string[] = [],
      b: string[] = []
    const gate = barrier()
    const delayed = s.start(a, { step: 'stale-marker-stat', gate })
    await observed(hooks.lifetime, gate.entered)
    expect((await s.owner()).ownerId).toBe('original-stale')
    const winner = await s.start(b)
    expect(winner).not.toBeNull()
    const successor = await s.owner()
    gate.resume()
    expect(await delayed).toBeNull()
    expect(a).toEqual([
      'stale-lock-observed',
      'stale-marker-stat',
      'live-owner-refused',
    ])
    expect(b).toEqual([
      'stale-lock-observed',
      'stale-marker-stat',
      'stale-marker-claimed',
      ...stolen,
    ])
    expect(await s.owner()).toEqual(successor)
    await winner!.assertOwned()
  })

  const markerOwner = async (marker: string) =>
    JSON.parse(await readFile(join(marker, 'owner.json'), 'utf8'))
      .ownerId as string
  const displacedCopies = async () =>
    (await readdir(dir)).filter((name) => name.includes('.evicting.'))
  /** A hook that parks its first caller and lets every later one through. */
  const parkFirst = (gate: ReturnType<typeof barrier>) => {
    let parked = false
    return async () => {
      if (parked) return
      parked = true
      await gate.park()
    }
  }

  it('only one contender at a time takes a stale marker away', async () => {
    const s = await scenario()
    await s.staleMarker()
    const taking = barrier()
    setEvictionMarkerTestHooksForTest({ beforeStaleRename: parkFirst(taking) })
    const first = s.start([])
    await observed(hooks.lifetime, taking.entered)
    const steps: string[] = []
    const second = await s.start(steps)
    expect(second).toBeNull()
    expect(steps).toContain('stale-marker-stat')
    expect(steps).not.toContain('stale-marker-claimed')
    taking.resume()
    const winner = await first
    expect(winner).not.toBeNull()
    await winner!.assertOwned()
    expect(
      (await readdir(dir)).filter((n) => /evicting|recovering/.test(n)),
    ).toEqual([])
  })

  it('contenders never share a recovery turn that a crash left behind', async () => {
    const s = await scenario()
    await s.staleMarker()
    await mkdir(`${s.lockPath}.recovering`)
    await s.expireTurn()
    const taking = barrier()
    setEvictionMarkerTestHooksForTest({ beforeStaleRename: parkFirst(taking) })
    const first = s.start([])
    await observed(hooks.lifetime, taking.entered)
    const steps: string[] = []
    // The old turn must not let a second contender in beside the first.
    expect(await s.start(steps)).toBeNull()
    expect(steps).not.toContain('stale-marker-claimed')
    taking.resume()
    const winner = await first
    expect(winner).not.toBeNull()
    await winner!.assertOwned()
    expect(
      (await readdir(dir)).filter((n) => /evicting|recovering/.test(n)),
    ).toEqual([])
  })

  it('leaves alone a live marker that replaced the stale one it measured', async () => {
    const s = await scenario()
    await s.staleMarker()
    const a: string[] = [],
      b: string[] = []
    const measured = barrier(),
      removing = barrier()
    const delayed = s.start(b, { step: 'stale-marker-stat', gate: measured })
    await observed(hooks.lifetime, measured.entered)
    // The first evictor recovers the old marker, creates its own, and stops
    // after its last ownership check, just before it deletes the stale lock.
    setEvictionMarkerTestHooksForTest({
      beforeStaleLockRemove: parkFirst(removing),
    })
    const first = s.start(a)
    await observed(hooks.lifetime, removing.entered)
    const live = await markerOwner(s.marker)
    measured.resume()
    const second = await delayed
    const afterSecond = await markerOwner(s.marker).catch(() => undefined)
    removing.resume()
    const winner = await first
    const newcomer = await s.start([])
    // No lease has expired, so every lock returned here is a valid holder.
    expect(
      [second, winner, newcomer].filter((lock) => lock !== null),
    ).toHaveLength(1)
    expect(winner).not.toBeNull()
    await winner!.assertOwned()
    expect(afterSecond).toBe(live)
    expect(b).toEqual(['stale-lock-observed', 'stale-marker-stat'])
  })

  it('puts back a live marker displaced after the last identity check', async () => {
    const s = await scenario()
    await s.staleMarker()
    const b: string[] = []
    const checked = barrier(),
      removing = barrier()
    setEvictionMarkerTestHooksForTest({
      beforeStaleRename: parkFirst(checked),
      beforeStaleLockRemove: parkFirst(removing),
    })
    const delayed = s.start(b)
    await observed(hooks.lifetime, checked.entered)
    await s.expireTurn()
    const first = s.start([])
    await observed(hooks.lifetime, removing.entered)
    const live = await markerOwner(s.marker)
    const before = await stat(s.marker)
    checked.resume()
    const second = await delayed
    const restored = await markerOwner(s.marker).catch(() => undefined)
    const after = await stat(s.marker).catch(() => undefined)
    removing.resume()
    const winner = await first
    const newcomer = await s.start([])
    expect(
      [second, winner, newcomer].filter((lock) => lock !== null),
    ).toHaveLength(1)
    expect(winner).not.toBeNull()
    await winner!.assertOwned()
    expect(restored).toBe(live)
    expect(after?.ino).toBe(before.ino)
    expect(b).toEqual(['stale-lock-observed', 'stale-marker-stat'])
    expect(await displacedCopies()).toEqual([])
  })

  it('drops a displaced marker whose owner was not written yet', async () => {
    const s = await scenario()
    await s.staleMarker()
    const checked = barrier(),
      writing = barrier()
    setEvictionMarkerTestHooksForTest({
      beforeStaleRename: parkFirst(checked),
      beforeOwnerWrite: parkFirst(writing),
    })
    const delayed = s.start([])
    await observed(hooks.lifetime, checked.entered)
    await s.expireTurn()
    const first = s.start([])
    await observed(hooks.lifetime, writing.entered)
    checked.resume()
    // Put back, the marker would block this contender and give it no lock.
    const second = await delayed
    expect(second).not.toBeNull()
    writing.resume()
    expect(await first).toBeNull()
    await second!.assertOwned()
    expect(await stat(s.marker).catch((error) => error.code)).toBe('ENOENT')
    expect(await displacedCopies()).toEqual([])
  })

  it('an evictor that gave up while its marker was displaced still removes it', async () => {
    const s = await scenario()
    await s.staleMarker()
    const checked = barrier(),
      confirmed = barrier(),
      displaced = barrier()
    let renames = 0
    let looked = false
    setEvictionMarkerTestHooksForTest({
      beforeStaleRename: parkFirst(checked),
      // The second rename is the one that displaces the first evictor.
      afterStaleRename: async () => {
        if (++renames === 2) await displaced.park()
      },
      beforeMarkerReturnCheck: async () => {
        if (looked) return
        looked = true
        displaced.resume()
        expect(await delayed).toBeNull()
        expect(await stat(s.marker)).toBeDefined()
      },
    })
    const delayed = s.start([])
    await observed(hooks.lifetime, checked.entered)
    await s.expireTurn()
    const first = s.start([], {
      step: 'stale-lock-confirmed',
      gate: confirmed,
    })
    await observed(hooks.lifetime, confirmed.entered)
    checked.resume()
    await observed(hooks.lifetime, displaced.entered)
    confirmed.resume()
    expect(await first).toBeNull()
    expect(looked).toBe(true)
    // Nothing is left behind that would block the next contender.
    expect(await stat(s.marker).catch((error) => error.code)).toBe('ENOENT')
    const next = await s.start([])
    expect(next).not.toBeNull()
    await next!.assertOwned()
  })

  for (const written of [true, false]) {
    it(`drops a displaced marker when ${written ? 'an owned' : 'a still ownerless'} marker took its place`, async () => {
      const s = await scenario()
      await s.staleMarker()
      const b: string[] = []
      const checked = barrier(),
        removing = barrier()
      let taken: number | undefined
      let renames = 0
      setEvictionMarkerTestHooksForTest({
        beforeStaleRename: parkFirst(checked),
        beforeStaleLockRemove: parkFirst(removing),
        afterStaleRename: async (evictPath) => {
          // The first evictor's own recovery comes first; the second rename
          // is the one that displaces its live marker.
          if (++renames !== 2) return
          await mkdir(evictPath)
          if (written)
            await writeFile(
              join(evictPath, 'owner.json'),
              JSON.stringify({ ownerId: 'third', createdAt: Date.now() }),
            )
          taken = (await stat(evictPath)).ino
        },
      })
      const delayed = s.start(b)
      await observed(hooks.lifetime, checked.entered)
      await s.expireTurn()
      const first = s.start([])
      await observed(hooks.lifetime, removing.entered)
      checked.resume()
      const second = await delayed
      const current = await stat(s.marker)
      const owner = await markerOwner(s.marker).catch((error) => error.code)
      removing.resume()
      expect(second).toBeNull()
      // Its marker is gone, so the displaced evictor must not take the lock.
      expect(await first).toBeNull()
      expect(renames).toBe(2)
      expect(taken).toBeNumber()
      expect(current.ino).toBe(taken!)
      expect(owner).toBe(written ? 'third' : 'ENOENT')
      expect(b).toEqual(['stale-lock-observed', 'stale-marker-stat'])
      expect(await displacedCopies()).toEqual([])
    })
  }

  it('release waits for a live marker it displaced and put back', async () => {
    const s = await scenario()
    await rm(s.lockPath)
    const steps: string[] = []
    const lock = await s.start(steps)
    expect(lock).not.toBeNull()
    await s.staleMarker()
    let restored: string | undefined
    let replaced = false
    setEvictionMarkerTestHooksForTest({
      beforeStaleRename: async (evictPath) => {
        if (replaced) return
        replaced = true
        await rm(evictPath, { recursive: true })
        await mkdir(evictPath)
        await writeFile(
          join(evictPath, 'owner.json'),
          JSON.stringify({ ownerId: 'live', createdAt: Date.now() }),
        )
      },
    })
    const released = lock!.release()
    for (let wait = 0; wait < 200 && !restored; wait++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      if (replaced && (await displacedCopies()).length === 0)
        restored = await markerOwner(s.marker).catch(() => undefined)
    }
    // The live holder still works under its marker, so the lock must stay.
    expect(restored).toBe('live')
    expect((await s.owner()).ownerId).toBe(lock!.ownerId)
    await rm(s.marker, { recursive: true })
    const started = performance.now()
    await released
    expect(performance.now() - started).toBeLessThan(6_000)
    expect(steps).not.toContain('stale-marker-claimed')
    expect(await stat(s.lockPath).catch((error) => error.code)).toBe('ENOENT')
    expect(await stat(s.marker).catch((error) => error.code)).toBe('ENOENT')
  })

  it('recovers a stale marker that the rename gave another inode number', async () => {
    const s = await scenario()
    await mkdir(s.marker)
    const record = JSON.stringify({ ownerId: 'crashed', createdAt: 0 })
    await writeFile(join(s.marker, 'owner.json'), record)
    await utimes(s.marker, new Date(0), new Date(0))
    setEvictionMarkerTestHooksForTest({
      afterStaleRename: async (_marker, claimed) => {
        // Kept until its replacement exists, so that the number isn't reused.
        await rename(claimed, `${claimed}.old`)
        await mkdir(claimed)
        await writeFile(join(claimed, 'owner.json'), record)
        await rm(`${claimed}.old`, { recursive: true })
      },
    })
    const winner = await s.start([])
    expect(winner).not.toBeNull()
    await winner!.assertOwned()
    expect(await displacedCopies()).toEqual([])
  })

  it('removes the recovery turns that crashes left behind, the highest first', async () => {
    const s = await scenario()
    await s.staleMarker()
    const turn = `${s.lockPath}.recovering`
    for (const path of [turn, `${turn}.1`]) {
      await mkdir(path)
      await utimes(path, new Date(0), new Date(0))
    }
    // Contenders count turns from 0, so a crash in between must leave the
    // lowest ones for the next recovery to find.
    const removed: string[] = []
    const remove = fs.rm
    const spy = spyOn(fs, 'rm').mockImplementation(async (path, options) => {
      if (String(path).startsWith(turn)) removed.push(String(path))
      return remove(path, options)
    })
    try {
      const winner = await s.start([])
      expect(winner).not.toBeNull()
    } finally {
      spy.mockRestore()
    }
    expect(removed).toEqual([`${turn}.2`, `${turn}.1`, turn])
  })

  it('recovers a stale marker that still names its crashed owner', async () => {
    const s = await scenario()
    await mkdir(s.marker)
    await writeFile(
      join(s.marker, 'owner.json'),
      JSON.stringify({ ownerId: 'crashed', createdAt: 0 }),
    )
    await utimes(s.marker, new Date(0), new Date(0))
    const steps: string[] = []
    const winner = await s.start(steps)
    expect(winner).not.toBeNull()
    await winner!.assertOwned()
    expect(steps).toEqual([
      'stale-lock-observed',
      'stale-marker-stat',
      'stale-marker-claimed',
      ...stolen,
    ])
    expect(await displacedCopies()).toEqual([])
  })
})
