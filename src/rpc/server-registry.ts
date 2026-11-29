import type { RpcServerHandle } from './rpc-server.js'

interface Registry {
  servers: Map<string, RpcServerHandle>
  pending: Map<string, Promise<void>>
}
export interface RpcServerAdoption {
  server: RpcServerHandle
  release: () => Promise<void>
}

export interface RpcServerAdoptionOptions {
  shouldAdopt?: (
    atEnqueue: RpcServerHandle | undefined,
    atExecution: RpcServerHandle | undefined,
  ) => boolean
}

/**
 * Serializes same-directory replacement. Release checks the adopted server
 * identity so an older holder cannot stop or remove its successor.
 * Distinct project directories remain independent.
 *
 * `shouldAdopt` runs synchronously at the start of this call's queue turn,
 * before stopping the current server. It receives the handles at enqueue
 * time and at execution time (either may be undefined). Returning false
 * resolves the call to undefined without touching the current server or
 * its port file and without calling `create`. Plugins retrying an earlier
 * adoption can compare the handles by identity to avoid stopping a successor
 * that was published while the retry waited. Without a guard, replacement
 * always proceeds.
 */
export function adoptRpcServer(
  registryKey: string,
  rpcDir: string,
  create: () => Promise<RpcServerHandle>,
  options: RpcServerAdoptionOptions | undefined,
): Promise<RpcServerAdoption | undefined>
export function adoptRpcServer(
  registryKey: string,
  rpcDir: string,
  create: () => Promise<RpcServerHandle>,
): Promise<RpcServerAdoption>
export async function adoptRpcServer(
  registryKey: string,
  rpcDir: string,
  create: () => Promise<RpcServerHandle>,
  options?: RpcServerAdoptionOptions,
): Promise<RpcServerAdoption | undefined> {
  const globals = globalThis as unknown as Record<symbol, Registry | undefined>
  const key = Symbol.for(registryKey)
  const registry = globals[key] ?? { servers: new Map(), pending: new Map() }
  globals[key] = registry
  const { servers, pending } = registry

  const shouldAdopt = options?.shouldAdopt
  const atEnqueue = servers.get(rpcDir)
  const predecessor = pending.get(rpcDir) ?? Promise.resolve()
  let skipped = false
  let server: RpcServerHandle | undefined
  const start = predecessor
    .catch(() => {})
    .then(async () => {
      const previous = servers.get(rpcDir)
      if (shouldAdopt?.(atEnqueue, previous) === false) {
        skipped = true
        return
      }
      if (previous) {
        await previous.stop()
        if (servers.get(rpcDir) === previous) servers.delete(rpcDir)
      }
      server = await create()
      servers.set(rpcDir, server)
    })
  pending.set(rpcDir, start)

  try {
    await start
  } finally {
    if (pending.get(rpcDir) === start) pending.delete(rpcDir)
  }
  if (skipped) return undefined
  const adoptedServer = server
  if (!adoptedServer) throw new Error('RPC server failed to start')

  return {
    server: adoptedServer,
    release: async () => {
      if (servers.get(rpcDir) !== adoptedServer) return
      await adoptedServer.stop()
      if (servers.get(rpcDir) === adoptedServer) servers.delete(rpcDir)
    },
  }
}
