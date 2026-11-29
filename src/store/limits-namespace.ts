import { writeJsonAtomicTracked } from '../fs/atomic-write.js'
import { invalidateSettingsReads } from '../fs/settings-read-cache.js'
import { assertLimitsWriteAllowed, runInsideHook } from './hooks.js'
import { notReadyError, readPool, runOperation } from './mutate.js'
import type { StoreRuntime } from './runtime.js'
import type { PoolRow } from './schema.js'

/** Row IDs, credential epochs and identities only; mutators never receive credentials. */
export type PoolLimitsRow = Pick<PoolRow, 'id' | 'credentialEpoch' | 'identity'>

export type PoolLimitsMutator = (
  envelope: unknown,
  rows: readonly PoolLimitsRow[],
) => unknown | Promise<unknown>

/** Publication bookkeeping runs under the same locks as the namespace merge. */
export interface PoolLimitsWriteOptions {
  readonly beforePublish?: () => void
  /** Runs once publication happened, even if a later step fails. Must not throw. */
  readonly onPublished?: () => void
}

/** A namespace merge and its check of current row bindings share one locked config snapshot. */
export async function updatePoolLimitsNamespace(
  rt: StoreRuntime,
  mutator: PoolLimitsMutator,
  options: PoolLimitsWriteOptions = {},
): Promise<void> {
  assertLimitsWriteAllowed()
  const { ctx } = rt
  await runOperation(
    ctx,
    'updateLimitsNamespace',
    undefined,
    undefined,
    async (locks, progress) => {
      for (const spec of ctx.storeLocks) await locks.acquire(spec)
      const result = await readPool(ctx)
      if (result.status !== 'ready')
        throw notReadyError(result, 'updateLimitsNamespace', undefined)
      const rows = result.rows.map(({ id, credentialEpoch, identity }) => ({
        id,
        credentialEpoch,
        identity,
      }))
      const envelope = await runInsideHook('updateLimitsNamespace', () =>
        mutator(structuredClone(result.config.commonAuthLimits), rows),
      )
      const config = { ...result.config, commonAuthLimits: envelope }
      const info = {
        operation: 'updateLimitsNamespace' as const,
        rowId: undefined,
      }
      try {
        await writeJsonAtomicTracked(
          ctx.configPath,
          config,
          {
            beforeRename: async () => {
              await ctx.onStep?.('before-config-write', info)
              await locks.assertAll()
              options.beforePublish?.()
            },
          },
          invalidateSettingsReads,
        )
      } catch (error) {
        if (
          error &&
          typeof error === 'object' &&
          'published' in error &&
          error.published === true
        )
          options.onPublished?.()
        throw error
      }
      progress.writes++
      options.onPublished?.()
      await ctx.onStep?.('after-config-write', info)
    },
  )
}
