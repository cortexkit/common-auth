import type { Scope } from './scope.js'
import type { AccountKey, LimitKind, LimitSignal } from './signal.js'

export type MergeLaw = 'latest-evidence' | 'max-until' | 'overwrite'

export type LimitMarkCause = 'rate-limit' | 'payment-balance'

export interface LimitMark {
  readonly scope: Scope
  readonly until: number
  readonly mergeLaw: MergeLaw
  readonly cause?: LimitMarkCause
}

export interface FailureLadderAxes {
  readonly kind: 'failure-ladder'
  readonly mergeLaw: MergeLaw
  readonly hintFloorMs: number
  readonly quotaSteps: readonly number[]
  readonly byKind: Readonly<Partial<Record<LimitKind, number>>>
  readonly byReason: Readonly<Record<string, number>>
  readonly capacity: {
    readonly baseMs: number
    /** Maximum displacement on either side of baseMs. */
    readonly spreadMs: number
  }
  readonly defaultMs: number
}

export const ANTIGRAVITY_FAILURE_LADDER: FailureLadderAxes = Object.freeze({
  kind: 'failure-ladder',
  mergeLaw: 'max-until',
  hintFloorMs: 2000,
  quotaSteps: Object.freeze([60000, 300000, 1800000, 7200000]),
  byKind: Object.freeze({ 'rate-limit': 30000 }),
  byReason: Object.freeze({ 'server-error': 20000, unknown: 60000 }),
  capacity: Object.freeze({ baseMs: 45000, spreadMs: 15000 }),
  defaultMs: 60000,
})

export type MarkerAxes =
  | { readonly kind: 'off' }
  | {
      readonly kind: 'hint'
      readonly mergeLaw: MergeLaw
      readonly defaultMs: number
      readonly defaultMsByKind?: Readonly<
        Partial<Record<LimitSignal['kind'], number>>
      >
      readonly causes?: readonly LimitMarkCause[]
      readonly ignoredKinds?: readonly LimitSignal['kind'][]
      readonly minimumMs: number
      readonly zero: 'accept' | 'skip'
      /** Core absolute dates and host event-relative hints use different samples. */
      readonly hintClock: 'signal' | 'marker'
    }
  | {
      readonly kind: 'reset'
      readonly mergeLaw: MergeLaw
      readonly defaultMs: number
    }
  | FailureLadderAxes

export interface FailureStreak {
  readonly count: number
  readonly lastFailureAt: number
}

/** Owned by the process, not a persisted registry snapshot. */
export type FailureHistory = ReadonlyMap<string, FailureStreak>

const FAILURE_TTL_MS = 3_600_000

export type FailureEvent =
  | {
      readonly type: 'failure'
      readonly account: AccountKey
      readonly at: number
    }
  | {
      readonly type: 'success'
      readonly account: AccountKey
      /** Supply the event time to expire other accounts; without it only this account is reset. */
      readonly at?: number
    }

function accountKey(account: AccountKey): string {
  return JSON.stringify([
    account.namespace,
    account.accountId,
    account.incarnation,
  ])
}

function currentFailures(
  history: FailureHistory,
  now: number | undefined,
  ttlMs: number,
): Map<string, FailureStreak> {
  const current = new Map<string, FailureStreak>()
  // Inactive accounts may never have another event of their own to expire them.
  for (const [key, streak] of history) {
    if (now === undefined || !(now - streak.lastFailureAt > ttlMs))
      current.set(key, streak)
  }
  return current
}

/** Feed committed marker events, not repeated reducer evaluations, into history. */
export function reduceFailureHistory(
  history: FailureHistory,
  event: FailureEvent,
  ttlMs = FAILURE_TTL_MS,
): FailureHistory {
  const next = currentFailures(history, event.at, ttlMs)
  const key = accountKey(event.account)
  if (event.type === 'success') {
    next.delete(key)
  } else {
    const count = (next.get(key)?.count ?? 0) + 1
    next.set(key, { count, lastFailureAt: event.at })
  }
  return next
}

export interface MarkerHistory {
  readonly now: number
  /** Includes the current failure event; success removes only that account's streak. */
  readonly failures?: FailureHistory
  /** Match a custom TTL passed to reduceFailureHistory; the default is one hour. */
  readonly failureTtlMs?: number
  /** Uniform sample in [0, 1] for the capacity fallback duration; omitted means midpoint. */
  readonly random?: number
}

function ladderMs(
  signal: LimitSignal,
  axes: FailureLadderAxes,
  history: MarkerHistory,
): number {
  const hint = signal.retryAfterMs
  if (hint !== undefined && Number.isFinite(hint) && hint > 0) {
    return Math.max(axes.hintFloorMs, hint)
  }
  const reasonDuration = Object.hasOwn(axes.byReason, signal.reason)
    ? axes.byReason[signal.reason]
    : undefined
  if (reasonDuration !== undefined) return reasonDuration
  if (signal.kind === 'quota-exhausted') {
    const failures =
      history.failures &&
      currentFailures(
        history.failures,
        history.now,
        history.failureTtlMs ?? FAILURE_TTL_MS,
      )
    const count = failures?.get(accountKey(signal.account))?.count ?? 1
    const index = Math.min(axes.quotaSteps.length - 1, Math.max(0, count - 1))
    const step = axes.quotaSteps[index]
    if (step !== undefined) return step
  }
  const duration = axes.byKind[signal.kind]
  if (duration !== undefined) return duration
  if (signal.kind === 'capacity') {
    return (
      axes.capacity.baseMs +
      (2 * (history.random ?? 0.5) - 1) * axes.capacity.spreadMs
    )
  }
  return axes.defaultMs
}

/** No clocks, random draws, state updates or I/O occur while producing a mark. */
export function markFromSignal(
  signal: LimitSignal | undefined,
  axes: MarkerAxes,
  history: MarkerHistory,
): LimitMark | undefined {
  if (!signal || axes.kind === 'off') return undefined
  if (axes.kind === 'hint' && axes.ignoredKinds?.includes(signal.kind))
    return undefined
  let until: number
  switch (axes.kind) {
    case 'failure-ladder':
      until = history.now + ladderMs(signal, axes, history)
      break
    case 'hint': {
      const hint = signal.retryAfterMs
      const clock =
        axes.hintClock === 'signal' ? signal.observedAt : history.now
      const usable =
        hint !== undefined &&
        Number.isFinite(hint) &&
        (hint > 0 || (hint === 0 && axes.zero === 'accept')) &&
        Number.isFinite(clock + Math.max(axes.minimumMs, hint))
      until = usable
        ? clock + Math.max(axes.minimumMs, hint)
        : history.now + (axes.defaultMsByKind?.[signal.kind] ?? axes.defaultMs)
      break
    }
    case 'reset': {
      const resets = signal.windows
        .map((window) => window.resetAt)
        .filter(
          (reset): reset is number =>
            reset !== undefined &&
            Number.isFinite(reset) &&
            reset > history.now,
        )
      until = resets.length ? Math.max(...resets) : history.now + axes.defaultMs
      break
    }
  }
  return Number.isFinite(until)
    ? {
        scope: signal.scope,
        until,
        mergeLaw: axes.mergeLaw,
        ...(axes.kind === 'hint' &&
        axes.causes?.some((cause) => cause === signal.kind)
          ? { cause: signal.kind as LimitMarkCause }
          : {}),
      }
    : undefined
}

export function markIsActive(mark: LimitMark, now: number): boolean {
  return now < mark.until
}
