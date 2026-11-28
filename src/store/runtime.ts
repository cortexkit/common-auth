import type { Attribution } from './attribution.js'
import { type PoolOperation, PoolOperationError } from './errors.js'
import {
  notReadyError,
  type ReadResult,
  readPool,
  type StoreContext,
} from './mutate.js'
import type { PoolLockOptions, PoolLockSpec } from './refresh-lock.js'
import { assertNotReserved } from './reserved.js'
import {
  CREDENTIAL_STAMP_KEY,
  entryIn,
  isRecord,
  type PoolRow,
  rowLockKey,
} from './schema.js'

/** Where a pull was fired from; `load` deduplicates by row and credential epoch. */
export type PullReason = 'load' | 'add' | 'replace' | 'admission'

/** What every operation module shares. */
export interface StoreRuntime {
  ctx: StoreContext
  providerLock: PoolLockSpec
  rowLockOptions: Partial<PoolLockOptions>
  firePull(id: string, reason: Exclude<PullReason, 'load'>): void
  publishQuota?: (
    id: string,
    attribution: Attribution,
    observation: unknown,
  ) => Promise<void>
}

/**
 * The row lock's (name, path): keyed by the row's recorded wire identity when
 * known, else its local id, beside the state file. The key is prefixed and
 * URL-encoded so it can never name a store lock or leave the directory.
 */
export function rowLockSpec(
  rt: StoreRuntime,
  row: Pick<PoolRow, 'id' | 'identity'>,
): PoolLockSpec {
  return {
    ...rt.rowLockOptions,
    name: `row-${encodeURIComponent(rowLockKey(row))}`,
    path: rt.ctx.statePath,
  }
}

/** An unlocked read that must find a ready pool holding the row. */
export async function readRow(
  rt: StoreRuntime,
  operation: PoolOperation,
  id: string,
): Promise<{ result: Extract<ReadResult, { status: 'ready' }>; row: PoolRow }> {
  const result = await readPool(rt.ctx)
  if (result.status !== 'ready') throw notReadyError(result, operation, id)
  const row = result.rows.find((candidate) => candidate.id === id)
  const entry = entryIn(result.config, id)
  const accounts = result.state.accounts
  const account =
    isRecord(accounts) && Object.hasOwn(accounts, id) ? accounts[id] : undefined
  const stamp = isRecord(account) ? account[CREDENTIAL_STAMP_KEY] : undefined
  if (
    row &&
    !['enable', 'disable'].includes(operation) &&
    entry &&
    Object.hasOwn(entry, 'staged')
  )
    assertNotReserved(operation, id, entry.staged)
  if (!row && isRecord(stamp) && Object.hasOwn(stamp, 'staged'))
    assertNotReserved(operation, id, stamp.staged)
  if (!row) throw unknownRow(operation, id)
  return { result, row }
}

export function unknownRow(
  operation: PoolOperation,
  id: string,
): PoolOperationError {
  return new PoolOperationError({
    operation,
    rowId: id,
    phase: operation === 'pull' ? 'pull' : 'before-first-write',
    retryable: false,
    kind: 'unknown-row',
    message: `no row ${id} in the pool`,
  })
}

/**
 * Refuses a row the store was told to distrust: opened with
 * `requireCredentialStamps`, a row whose credential stamp is not bound loads
 * `unbound` (see `PoolRow.unbound`). Called on every locked read of the row
 * an operation acts on, before it calls a provider or writes, so a credential
 * another writer swapped in while the operation waited is refused too.
 */
export function requireBound(operation: PoolOperation, row: PoolRow): void {
  if (row.unbound)
    throw refusal(
      operation,
      row.id,
      'unbound-credential',
      `row ${row.id}'s credential is not the one this store stamped for it (stamp ${row.stamp}); replace it with fresh material`,
    )
}

export function refusal(
  operation: PoolOperation,
  id: string,
  kind: PoolOperationError['kind'],
  message: string,
  retryable = false,
): PoolOperationError {
  return new PoolOperationError({
    operation,
    rowId: id,
    phase: operation === 'pull' ? 'pull' : 'before-first-write',
    retryable,
    kind,
    message,
  })
}

/** A menu must be able to target even a broken row, without requiring a bound credential. */
export function assertCredentialGeneration(
  operation: PoolOperation,
  id: string,
  row: PoolRow | undefined,
  expected: number | null | undefined,
): void {
  if (
    expected !== undefined &&
    (!row || (row.credentialEpoch ?? null) !== expected)
  )
    throw refusal(
      operation,
      id,
      'attribution',
      `row ${id} no longer matches the expected credential generation`,
    )
}
