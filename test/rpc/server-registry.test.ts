import { describe, expect, mock } from 'bun:test'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { discoverPortFile } from '../../src/rpc/port-file.js'
import {
  type RpcServerHandle,
  startRpcServer,
} from '../../src/rpc/rpc-server.js'
import {
  adoptRpcServer,
  type RpcServerAdoption,
  type RpcServerAdoptionOptions,
} from '../../src/rpc/server-registry.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import { makeTempDir } from '../fixtures/scratch.js'

const hooks = lifetimeHooks()
const { test, afterEach } = hooks
afterEach(() => {})
const trackedAdoptRpcServer = (...args: Parameters<typeof adoptRpcServer>) =>
  hooks.lifetime.operation(adoptRpcServer(...args))

const registryKey = 'fixture-rpc-registry'
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function handle(port: number) {
  return {
    port,
    token: `token-${port}`,
    stop: mock(async () => {}),
  } satisfies RpcServerHandle
}

const testKeys = new Set<string>()

function testKey(label: string): string {
  const key = `rpc-server-registry-test-${label}-${crypto.randomUUID()}`
  testKeys.add(key)
  return key
}

async function queueStaleRetry(
  shouldAdopt?: RpcServerAdoptionOptions['shouldAdopt'],
) {
  const dir = await makeTempDir('fixture-rpc-adoption-')
  let successor: RpcServerAdoption | undefined
  hooks.lifetime.finish(async () => {
    try {
      await successor?.release()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  const stopEntered = deferred()
  const allowStop = deferred()
  hooks.lifetime.unpark(allowStop.resolve)
  const seeded = handle(1)
  seeded.stop.mockImplementation(async () => {
    stopEntered.resolve()
    await allowStop.promise
  })
  seeded.stop.mockRejectedValueOnce(new Error('seeded server stop failed'))
  await trackedAdoptRpcServer(registryKey, dir, async () => seeded)

  const createRetry = mock(async () => {
    throw new Error('retry no longer owns the command')
  })
  await expect(
    trackedAdoptRpcServer(registryKey, dir, createRetry),
  ).rejects.toThrow('seeded server stop failed')
  expect(createRetry).not.toHaveBeenCalled()

  const replacing = trackedAdoptRpcServer(registryKey, dir, async () => {
    const server = await startRpcServer({
      dir,
      isManagedDir: () => false,
      drain: () => [],
      apply: async () => ({ text: '', knobs: {} }),
    })
    return { ...server, stop: mock(server.stop) }
  })
  await stopEntered.promise
  // Queue the retry while the seeded handle is still current.
  const retry = shouldAdopt
    ? hooks.lifetime.operation(
        adoptRpcServer(registryKey, dir, createRetry, { shouldAdopt }),
      )
    : trackedAdoptRpcServer(registryKey, dir, createRetry)
  allowStop.resolve()

  successor = await replacing
  return { dir, seeded, successor, retry, createRetry }
}

describe('RPC server registry', () => {
  test('serializes same-directory replacement and fences predecessor release', async () => {
    const key = testKey('same-directory')
    const firstEntered = deferred()
    const allowFirst = deferred()
    hooks.lifetime.unpark(() => allowFirst.resolve())
    const first = handle(1)
    const second = handle(2)
    let secondCreateCalls = 0

    const firstPromise = trackedAdoptRpcServer(registryKey, key, async () => {
      firstEntered.resolve()
      await allowFirst.promise
      return first
    })
    await firstEntered.promise
    const secondPromise = trackedAdoptRpcServer(registryKey, key, async () => {
      secondCreateCalls += 1
      return second
    })

    await Promise.resolve()
    expect(secondCreateCalls).toBe(0)
    allowFirst.resolve()
    const [firstAdoption, secondAdoption] = await Promise.all([
      firstPromise,
      secondPromise,
    ])

    expect(secondCreateCalls).toBe(1)
    expect(first.stop).toHaveBeenCalledTimes(1)
    expect(
      (
        globalThis as unknown as Record<
          symbol,
          { servers: Map<string, RpcServerHandle> }
        >
      )[Symbol.for(registryKey)]?.servers.get(key),
    ).toBe(second)

    await firstAdoption.release()
    expect(first.stop).toHaveBeenCalledTimes(1)
    expect(second.stop).not.toHaveBeenCalled()
    await secondAdoption.release()
    expect(second.stop).toHaveBeenCalledTimes(1)
  })

  test('does not serialize different project directories', async () => {
    const firstKey = testKey('project-a')
    const secondKey = testKey('project-b')
    const firstEntered = deferred()
    const allowFirst = deferred()
    hooks.lifetime.unpark(() => allowFirst.resolve())
    const first = handle(1)
    const second = handle(2)

    const firstPromise = trackedAdoptRpcServer(
      registryKey,
      firstKey,
      async () => {
        firstEntered.resolve()
        await allowFirst.promise
        return first
      },
    )
    await firstEntered.promise

    const secondAdoption = await trackedAdoptRpcServer(
      registryKey,
      secondKey,
      async () => second,
    )
    expect(secondAdoption.server).toBe(second)

    allowFirst.resolve()
    const firstAdoption = await firstPromise
    await firstAdoption.release()
    await secondAdoption.release()
  })

  test('a guarded stale retry leaves the successor and its port file in place', async () => {
    const shouldAdopt = mock(
      (q: RpcServerHandle | undefined, c: RpcServerHandle | undefined) =>
        q === c,
    )
    const { dir, seeded, successor, retry, createRetry } =
      await queueStaleRetry(shouldAdopt)

    await expect(retry).resolves.toBeUndefined()
    expect(shouldAdopt).toHaveBeenCalledTimes(1)
    const [atEnqueue, atExecution] = shouldAdopt.mock.calls[0] ?? []
    expect(atEnqueue).toBe(seeded)
    expect(atExecution).toBe(successor.server)
    expect(createRetry).not.toHaveBeenCalled()
    expect(successor.server.stop).not.toHaveBeenCalled()
    expect(await discoverPortFile(dir)).toMatchObject({
      port: successor.server.port,
      token: successor.server.token,
    })

    const next = handle(3)
    const adoption = await hooks.lifetime.operation(
      adoptRpcServer(registryKey, dir, async () => next, { shouldAdopt }),
    )
    expect(adoption?.server).toBe(next)
    expect(successor.server.stop).toHaveBeenCalledTimes(1)
    await adoption?.release()
  })

  test('an unguarded stale retry stops the successor before create rejects', async () => {
    const { dir, successor, retry, createRetry } = await queueStaleRetry()

    await expect(retry).rejects.toThrow('retry no longer owns the command')
    expect(createRetry).toHaveBeenCalledTimes(1)
    expect(successor.server.stop).toHaveBeenCalledTimes(1)
    await expect(
      readFile(join(dir, `port-${process.pid}.json`)),
    ).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
