import {
  clearEvidenceTime,
  type ExpiredLatestEvidence,
  observedBaseRevision,
  type StoredClearTombstone,
  type StoredLimitsNamespace,
  type StoredTimedMarkEntry,
} from './evidence-state.js'
import type { AuthorizeCredentialEpoch, IdentityBinding } from './identity.js'
import { validateIdentityFence } from './identity.js'
import type { LimitMarkCause, MergeLaw } from './marker.js'
import type { AccessOrder, TimedMarkEntry } from './merge-laws.js'
import {
  latestEvidenceWinner,
  mergeAccessState,
  mergeTimedMarkEntries,
} from './merge-laws.js'
import { sameAccount } from './request-history.js'
import type { Scope } from './scope.js'
import type { AccountKey } from './signal.js'

export const LIMITS_HISTORY_BOUND = 1024
// Expired winner history keeps one entry per timed-mark key above the watermark.

export interface MarkTarget {
  readonly scope: Scope
  readonly window: string
}

export interface TimedMarkKey extends MarkTarget {
  readonly account: AccountKey
}

export interface NamespaceMark {
  readonly key: TimedMarkKey
  readonly mergeLaw: MergeLaw
  readonly entries: readonly TimedMarkEntry[]
}

export interface ClearTombstone {
  readonly key: TimedMarkKey
  readonly revision: number
  /** Omitted by legacy writers and all-cause clears; only stored enum values belong here. */
  readonly cause?: LimitMarkCause
}

function storedCause(
  cause: LimitMarkCause | undefined,
): LimitMarkCause | undefined {
  return cause === 'rate-limit' || cause === 'payment-balance'
    ? cause
    : undefined
}

/** An absent cause is the conservative all-cause fence used by older writers. */
export function tombstoneCoversCause(
  clear: ClearTombstone,
  cause: LimitMarkCause | undefined,
): boolean {
  return storedCause(clear.cause) === undefined || clear.cause === cause
}

export interface CommittedOperation {
  readonly producerId: string
  readonly operationId: string
  readonly revision: number
}

export interface NamespaceAccess<T = unknown> extends AccessOrder {
  readonly account: AccountKey
  readonly state: T
}

/** JSON-compatible state; adapters own generation creation, locking and persistence. */
export interface LimitsNamespace<T = unknown> {
  readonly schemaVersion: 1
  readonly namespace: string
  readonly generation: string
  readonly revision: number
  readonly lowWatermark: number
  readonly marks: readonly NamespaceMark[]
  readonly tombstones: readonly ClearTombstone[]
  readonly operationIds: readonly CommittedOperation[]
  readonly access: readonly NamespaceAccess<T>[]
}

interface CommandBase {
  readonly producerId: string
  readonly operationId: string
  readonly binding: IdentityBinding
  readonly baseRevision: number
}

export type LimitsCommand<T = unknown> = CommandBase &
  (
    | ({
        readonly type: 'mark'
        readonly until: number
        readonly evidenceAt: number
        readonly mergeLaw: MergeLaw
        readonly cause?: LimitMarkCause
      } & MarkTarget)
    | {
        readonly type: 'clear'
        readonly keys: readonly MarkTarget[]
        /** Absent for explicit user clears; automatic clears carry their evidence time. */
        readonly evidenceAt?: number
        /** A successful probe clears only this cause, but fences absent/expired keys too. */
        readonly cause?: LimitMarkCause
      }
    | {
        readonly type: 'access'
        readonly state: T
        readonly eligibilityStateUpdatedAt: number
      }
  )

export interface LimitsMergeContext {
  readonly now: number
  /** Current identity bindings, loaded under the same lock as this merge. */
  readonly bindings: readonly IdentityBinding[]
  readonly authorizeEpoch: AuthorizeCredentialEpoch
}

export type LimitsRejection =
  | 'below-watermark'
  | 'future-revision'
  | 'wrong-namespace'
  | 'unknown-account'
  | 'identity-replaced'
  | 'credential-epoch'
  | 'cleared'
  | 'newer-evidence'
  | 'merge-law-conflict'

export interface LimitsCommandOutcome {
  readonly producerId: string
  readonly operationId: string
  readonly status: 'committed' | 'duplicate' | 'rejected'
  readonly revision?: number
  readonly reason?: LimitsRejection
}

export interface LimitsMergeResult<T = unknown> {
  readonly snapshot: LimitsNamespace<T>
  readonly outcomes: readonly LimitsCommandOutcome[]
}

export function createLimitsNamespace<T = unknown>(
  namespace: string,
  generation: string,
): LimitsNamespace<T> {
  return {
    schemaVersion: 1,
    namespace,
    generation,
    revision: 0,
    lowWatermark: 0,
    marks: [],
    tombstones: [],
    operationIds: [],
    access: [],
  }
}

function accountId(account: AccountKey): string {
  return JSON.stringify([
    account.namespace,
    account.accountId,
    account.incarnation,
  ])
}

export function timedMarkKeyId(key: TimedMarkKey): string {
  const scope = key.scope
  return JSON.stringify([
    accountId(key.account),
    scope.kind,
    scope.kind === 'model'
      ? scope.model
      : scope.kind === 'family'
        ? scope.family
        : null,
    key.window,
  ])
}

function operationId(op: CommittedOperation | CommandBase): string {
  return JSON.stringify([op.producerId, op.operationId])
}

function clearFencesEntry(
  clear: ClearTombstone,
  entry: StoredTimedMarkEntry,
): boolean {
  return (
    observedBaseRevision(entry) < clear.revision &&
    tombstoneCoversCause(clear, entry.cause) &&
    !(entry.evidenceAt > clearEvidenceTime(clear))
  )
}

export function clearDominates(a: ClearTombstone, b: ClearTombstone): boolean {
  return (
    a.revision >= b.revision &&
    tombstoneCoversCause(a, b.cause) &&
    clearEvidenceTime(a) >= clearEvidenceTime(b)
  )
}

function undominatedClears(clears: ClearTombstone[]): ClearTombstone[] {
  if (clears.length < 2) return clears
  // A later fence may cover newer revisions but older evidence. Scan newest
  // revision first, keeping both unless one covers everything the other does.
  clears.sort(
    (a, b) =>
      b.revision - a.revision ||
      Number(a.cause !== undefined) - Number(b.cause !== undefined) ||
      (clearEvidenceTime(a) > clearEvidenceTime(b)
        ? -1
        : Number(clearEvidenceTime(a) < clearEvidenceTime(b))),
  )
  const evidence = new Map<LimitMarkCause | undefined, number>()
  return clears.filter((clear) => {
    const time = clearEvidenceTime(clear)
    if (
      time <=
      Math.max(
        evidence.get(undefined) ?? -Infinity,
        evidence.get(clear.cause) ?? -Infinity,
      )
    ) {
      return false
    }
    evidence.set(clear.cause, time)
    return true
  })
}

function normalizeStoredBase(
  entry: StoredTimedMarkEntry,
  fences: readonly ClearTombstone[],
): StoredTimedMarkEntry {
  const baseRevision = fences.reduce(
    (base, clear) =>
      tombstoneCoversCause(clear, entry.cause)
        ? Math.max(base, clear.revision)
        : base,
    entry.baseRevision,
  )
  // Older readers prune by stored base alone. Raise it only for an entry
  // whose evidence really is newer than the clear; keep the observed base so
  // a restored fence can still be checked against the original observation.
  return baseRevision === entry.baseRevision
    ? entry
    : {
        ...entry,
        baseRevision,
        observedBaseRevision: observedBaseRevision(entry),
      }
}

/** Apply tombstones before compacting them; the watermark then fences delayed commands. */
export function pruneLimitsNamespace<T>(
  snapshot: LimitsNamespace<T>,
  now: number,
): LimitsNamespace<T> {
  const { expiredLatestEvidence, ...base }: StoredLimitsNamespace<T> = snapshot
  const clears = new Map<string, ClearTombstone[]>()
  for (const clear of snapshot.tombstones) {
    const id = timedMarkKeyId(clear.key)
    const list = clears.get(id)
    if (list) list.push(clear)
    else clears.set(id, [clear])
  }
  for (const [id, fences] of clears) clears.set(id, undominatedClears(fences))
  const expired = new Map<string, ExpiredLatestEvidence>()
  for (const record of expiredLatestEvidence ?? []) {
    const id = timedMarkKeyId(record.key)
    if (
      clears.get(id)?.some((clear) => clearFencesEntry(clear, record.entry))
    ) {
      continue
    }
    if (
      latestEvidenceWinner(expired.get(id)?.entry, record.entry) ===
      record.entry
    ) {
      expired.set(id, record)
    }
  }
  const marks = snapshot.marks.flatMap((mark) => {
    const id = timedMarkKeyId(mark.key)
    const fences = clears.get(id)
    const candidates = fences
      ? mark.entries.filter(
          (entry) => !fences.some((clear) => clearFencesEntry(clear, entry)),
        )
      : mark.entries
    let entries: readonly TimedMarkEntry[]
    if (mark.mergeLaw === 'latest-evidence') {
      const previous = expired.get(id)?.entry
      const winner = candidates.reduce<TimedMarkEntry | undefined>(
        latestEvidenceWinner,
        previous,
      )
      if (!winner || winner === previous) return []
      if (!(now < winner.until)) {
        // Expiry ends the hold, not the evidence order. A delayed loser must
        // not create a hold just because the winner no longer has one.
        if (
          now >= winner.until &&
          Number.isFinite(winner.until) &&
          Number.isFinite(winner.evidenceAt)
        ) {
          expired.set(id, { key: mark.key, entry: winner })
        }
        return []
      }
      expired.delete(id)
      entries = [winner]
    } else {
      entries = mergeTimedMarkEntries(mark.mergeLaw, candidates, now)
    }
    if (fences?.length)
      entries = entries.map((entry) => normalizeStoredBase(entry, fences))
    return entries.length ? [{ ...mark, entries }] : []
  })
  let lowWatermark = snapshot.lowWatermark
  const compact = <E extends { readonly revision: number }>(
    entries: readonly E[],
  ): readonly E[] => {
    const ordered = [...entries].sort((a, b) => a.revision - b.revision)
    const count = Math.max(0, ordered.length - LIMITS_HISTORY_BOUND)
    for (const entry of ordered.slice(0, count)) {
      lowWatermark = Math.max(lowWatermark, entry.revision + 1)
    }
    return ordered.slice(count)
  }
  const tombstones = compact([...clears.values()].flat())
  const operationIds = compact(snapshot.operationIds)
  // A delayed older mark took its base before its own evidence, so its base
  // predates the winner's commit. Once the watermark reaches that commit, the
  // older mark is rejected as below-watermark without the winner's evidence.
  const retainedExpired = [...expired.values()].filter(
    ({ entry }) => entry.committedRevision > lowWatermark,
  )
  const pruned: StoredLimitsNamespace<T> = {
    ...base,
    revision: Math.max(snapshot.revision, lowWatermark),
    marks,
    tombstones,
    operationIds,
    lowWatermark,
    ...(retainedExpired.length
      ? { expiredLatestEvidence: retainedExpired }
      : {}),
  }
  return pruned
}

/** Pure transaction body; load namespace state and identity bindings under one lock. */
export function applyLimitsCommands<T>(
  initial: LimitsNamespace<T>,
  commands: readonly LimitsCommand<T>[],
  context: LimitsMergeContext,
): LimitsMergeResult<T> {
  let snapshot = pruneLimitsNamespace(initial, context.now)
  const outcomes: LimitsCommandOutcome[] = []
  for (const command of commands) {
    const reject = (reason: LimitsRejection) => {
      outcomes.push({
        producerId: command.producerId,
        operationId: command.operationId,
        status: 'rejected',
        reason,
      })
    }
    if (command.binding.account.namespace !== snapshot.namespace) {
      reject('wrong-namespace')
      continue
    }
    if (command.baseRevision < snapshot.lowWatermark) {
      reject('below-watermark')
      continue
    }
    if (command.baseRevision > snapshot.revision) {
      reject('future-revision')
      continue
    }
    const authoritative = context.bindings.find((b) =>
      sameAccount(b.account, command.binding.account),
    )
    if (!authoritative) {
      reject('unknown-account')
      continue
    }
    const fence = validateIdentityFence(
      command.binding,
      authoritative,
      context.authorizeEpoch,
    )
    if (fence) {
      reject(fence)
      continue
    }
    const duplicate = snapshot.operationIds.find(
      (op) => operationId(op) === operationId(command),
    )
    if (duplicate) {
      outcomes.push({ ...duplicate, status: 'duplicate' })
      continue
    }
    const account = authoritative.account
    const revision = snapshot.revision + 1
    const stored: StoredLimitsNamespace<T> = snapshot
    let marks = [...snapshot.marks]
    const tombstones = [...snapshot.tombstones]
    let access = [...snapshot.access]
    if (command.type === 'mark') {
      const key = { account, scope: command.scope, window: command.window }
      const id = timedMarkKeyId(key)
      const previous = marks.find((m) => timedMarkKeyId(m.key) === id)
      const entry: TimedMarkEntry = {
        until: command.until,
        evidenceAt: command.evidenceAt,
        baseRevision: command.baseRevision,
        committedRevision: revision,
        ...(storedCause(command.cause) === undefined
          ? {}
          : { cause: command.cause }),
      }
      if (
        tombstones.some(
          (clear) =>
            timedMarkKeyId(clear.key) === id && clearFencesEntry(clear, entry),
        )
      ) {
        reject('cleared')
        continue
      }
      if (previous && previous.mergeLaw !== command.mergeLaw) {
        reject('merge-law-conflict')
        continue
      }
      marks = marks.filter((m) => timedMarkKeyId(m.key) !== id)
      marks.push({
        key,
        mergeLaw: command.mergeLaw,
        entries: [...(previous?.entries ?? []), entry],
      })
    } else if (command.type === 'clear') {
      const cause = storedCause(command.cause)
      const evidenceAt = command.evidenceAt
      const marksById = new Map(
        marks.map((mark) => [timedMarkKeyId(mark.key), mark]),
      )
      const expiredById = new Map(
        stored.expiredLatestEvidence?.map((record) => [
          timedMarkKeyId(record.key),
          record.entry,
        ]),
      )
      let skippedNewerEvidence = false
      const keys = command.keys
        .map((key) => ({ ...key, account }))
        .filter((key) => {
          const id = timedMarkKeyId(key)
          const entries = marksById.get(id)?.entries ?? []
          if (
            command.cause !== undefined &&
            entries.some((entry) => entry.cause !== command.cause)
          )
            return false
          const expired = expiredById.get(id)
          // The same observation can be stale for one window and fresh for
          // another. Only remove marks and publish fences for the fresh keys.
          if (
            evidenceAt !== undefined &&
            (entries.some((entry) => entry.evidenceAt > evidenceAt) ||
              (expired &&
                (command.cause === undefined ||
                  expired.cause === command.cause) &&
                expired.evidenceAt > evidenceAt))
          ) {
            skippedNewerEvidence = true
            return false
          }
          return true
        })
      const ids = new Set(keys.map(timedMarkKeyId))
      if (ids.size === 0 && skippedNewerEvidence) {
        reject('newer-evidence')
        continue
      }
      marks = marks.filter((m) => !ids.has(timedMarkKeyId(m.key)))
      // A clear enumerates covered keys, not all scopes on the account.
      for (const key of new Map(
        keys.map((k) => [timedMarkKeyId(k), k]),
      ).values()) {
        const fence: StoredClearTombstone = {
          key,
          revision,
          ...(cause === undefined ? {} : { cause }),
          ...(evidenceAt !== undefined && Number.isFinite(evidenceAt)
            ? { evidenceAt }
            : {}),
        }
        tombstones.push(fence)
      }
    } else {
      const incoming: NamespaceAccess<T> = {
        account,
        state: command.state,
        eligibilityStateUpdatedAt: command.eligibilityStateUpdatedAt,
        committedRevision: revision,
      }
      const previous = access.find((a) => sameAccount(a.account, account))
      access = access.filter((a) => !sameAccount(a.account, account))
      access.push(previous ? mergeAccessState(previous, incoming) : incoming)
    }
    const op = {
      producerId: command.producerId,
      operationId: command.operationId,
      revision,
    }
    const pending: StoredLimitsNamespace<T> = {
      ...stored,
      revision,
      marks,
      tombstones,
      access,
      operationIds: [...snapshot.operationIds, op],
    }
    snapshot = pruneLimitsNamespace(pending, context.now)
    outcomes.push({ ...op, status: 'committed' })
  }
  return { snapshot, outcomes }
}
