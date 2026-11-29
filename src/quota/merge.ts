// Merging one observation into a stored quota map.
//
// One freshness rule applies everywhere: an observation applies to a key when
// it is not older than what the key holds, so an equal time applies and the
// observation applied last wins, as openai-auth's `freshestWindow` does.
//
// An observation carries readings plus a coverage list: the (scope, label)
// pairs it speaks for with authority. Every reading is implicitly covered. A
// covered pair the observation carries no reading for is reported as having
// no limit: an existing reading becomes a retirement tombstone, and a key with
// no entry gets an absence record. A pair outside the coverage is never
// touched, so a header-shaped partial observation (which covers only what it
// carries) cannot erase a family limit or the budget.

import {
  ALL_SCOPE,
  type CreditBudgetEntry,
  decodeQuotaMap,
  entryTime,
  isQuotaCounters,
  isQuotaCredits,
  limitKey,
  type QuotaCounter,
  type QuotaCredits,
  type QuotaEntry,
  type QuotaMap,
} from './map.js'

/** Clock-skew allowance shared by Insula reads and stored quota merges. */
export const MAX_QUOTA_FUTURE_MS = 30_000

export interface ObservedReading {
  /** Defaults to `all`. */
  scope?: string
  label: string
  usedPercent: number
  resetsAt?: string
  windowMinutes?: number
}

export interface ObservedPair {
  /** Defaults to `all`. */
  scope?: string
  label: string
}

export type ObservedBudget =
  | {
      kind: 'reading'
      reached: boolean
      remainingPercent?: number
      usedPercent?: number
      resetsAt?: string
      limit?: number
      used?: number
      remaining?: number
      unit?: string
    }
  | { kind: 'cleared' }

export interface QuotaObservation {
  checkedAt: number
  readings?: ObservedReading[]
  /** Pairs reported on with authority besides the ones carrying a reading. */
  coverage?: ObservedPair[]
  /** Absent means the observation says nothing about the budget. */
  budget?: ObservedBudget
  /** Each named count uses its own time, independently of limits and budget. */
  counters?: Record<string, QuotaCounter>
  /**
   * Prepaid credits, judged by their own time independently of limits, budget
   * and counters. Absent means the observation says nothing about credits.
   */
  credits?: QuotaCredits
}

/** Thrown by `mergeQuotaObservation` when either argument is malformed. */
export class QuotaCodecError extends TypeError {
  constructor(message: string) {
    super(message)
    this.name = 'QuotaCodecError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isScope(value: unknown): boolean {
  return value === undefined || (typeof value === 'string' && value !== '')
}

function isLabel(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

function optionalFinite(record: Record<string, unknown>, key: string): boolean {
  return record[key] === undefined || isFiniteNumber(record[key])
}

function optionalString(record: Record<string, unknown>, key: string): boolean {
  return record[key] === undefined || typeof record[key] === 'string'
}

function isObservedReading(value: unknown): value is ObservedReading {
  return (
    isRecord(value) &&
    isScope(value.scope) &&
    isLabel(value.label) &&
    isFiniteNumber(value.usedPercent) &&
    optionalString(value, 'resetsAt') &&
    (value.windowMinutes === undefined ||
      (isFiniteNumber(value.windowMinutes) && value.windowMinutes > 0))
  )
}

function isObservedPair(value: unknown): value is ObservedPair {
  return isRecord(value) && isScope(value.scope) && isLabel(value.label)
}

function isObservedBudget(value: unknown): value is ObservedBudget {
  if (!isRecord(value)) return false
  if (value.kind === 'cleared') return true
  return (
    value.kind === 'reading' &&
    typeof value.reached === 'boolean' &&
    optionalFinite(value, 'remainingPercent') &&
    optionalFinite(value, 'usedPercent') &&
    optionalString(value, 'resetsAt') &&
    optionalFinite(value, 'limit') &&
    optionalFinite(value, 'used') &&
    optionalFinite(value, 'remaining') &&
    optionalString(value, 'unit')
  )
}

/** True when `value` is a well-formed observation; a pair read twice is not. */
export function isQuotaObservation(value: unknown): value is QuotaObservation {
  if (!isRecord(value) || !isFiniteNumber(value.checkedAt)) return false
  const readings = value.readings ?? []
  const coverage = value.coverage ?? []
  if (!Array.isArray(readings) || !Array.isArray(coverage)) return false
  const read = new Set<string>()
  for (const reading of readings) {
    if (!isObservedReading(reading)) return false
    const key = limitKey(reading.scope ?? ALL_SCOPE, reading.label)
    if (read.has(key)) return false
    read.add(key)
  }
  if (!coverage.every(isObservedPair)) return false
  return (
    (value.budget === undefined || isObservedBudget(value.budget)) &&
    (value.counters === undefined || isQuotaCounters(value.counters)) &&
    (value.credits === undefined || isQuotaCredits(value.credits))
  )
}

function compareEntries(left: QuotaEntry, right: QuotaEntry): number {
  if (left.scope !== right.scope) return left.scope < right.scope ? -1 : 1
  if (left.label !== right.label) return left.label < right.label ? -1 : 1
  return 0
}

function mergeBudget(
  stored: CreditBudgetEntry | undefined,
  observed: ObservedBudget | undefined,
  checkedAt: number,
): CreditBudgetEntry | undefined {
  if (observed === undefined) return stored
  if (stored !== undefined && checkedAt < stored.checkedAt) return stored
  return { ...observed, checkedAt }
}

function mergeCounters(
  stored: Record<string, QuotaCounter> | undefined,
  observed: Record<string, QuotaCounter> | undefined,
): Record<string, QuotaCounter> | undefined {
  const counters = new Map(Object.entries(stored ?? {}))
  for (const [name, counter] of Object.entries(observed ?? {})) {
    const existing = counters.get(name)
    if (existing === undefined || counter.checkedAt >= existing.checkedAt) {
      counters.set(name, counter)
    }
  }
  return counters.size === 0 ? undefined : Object.fromEntries(counters)
}

// Credits merge like a single counter: the newer record wins, an equal time
// applies (the observation applied last wins), and an observation without
// credits leaves the stored record alone.
function mergeCredits(
  stored: QuotaCredits | undefined,
  observed: QuotaCredits | undefined,
): QuotaCredits | undefined {
  if (observed === undefined) return stored
  if (stored !== undefined && observed.checkedAt < stored.checkedAt) {
    return stored
  }
  return { ...observed }
}

/**
 * Applies `observation` to `stored` (undefined for a row with no map yet) and
 * returns the new map without modifying either argument. Pass the writer's
 * current time in milliseconds as `now` to recover from future-dated readings.
 * With no `now`, only the newer-or-equal rule applies. Throws
 * `QuotaCodecError` when either argument is malformed, so a store refuses the
 * write rather than persisting a map it could not read back.
 */
export function mergeQuotaObservation(
  stored: unknown,
  observation: unknown,
  now?: number,
): QuotaMap {
  // Decode the stored map the way reads do, so a malformed counter that reads
  // already hide is dropped here too instead of refusing every later write.
  const decoded = stored === undefined ? undefined : decodeQuotaMap(stored)
  if (stored !== undefined && decoded === undefined) {
    throw new QuotaCodecError('stored quota map is malformed')
  }
  if (!isQuotaObservation(observation)) {
    throw new QuotaCodecError('quota observation is malformed')
  }
  const base: QuotaMap = decoded ?? { limits: [] }
  const at = observation.checkedAt
  const entries = new Map<string, QuotaEntry>()
  for (const entry of base.limits) {
    entries.set(limitKey(entry.scope, entry.label), entry)
  }
  const applies = (key: string): boolean => {
    const existing = entries.get(key)
    if (existing === undefined) return true
    const storedAt = entryTime(existing)
    // A stored reading beyond the allowance ahead of the writer's clock is
    // bad clock data, not a fresher reading. The observation may itself be
    // cached, so its timestamp is only used for the newer-or-equal rule.
    return (
      (now !== undefined &&
        existing.kind === 'reading' &&
        storedAt > now + MAX_QUOTA_FUTURE_MS) ||
      at >= storedAt
    )
  }

  const carried = new Set<string>()
  for (const reading of observation.readings ?? []) {
    const scope = reading.scope ?? ALL_SCOPE
    const key = limitKey(scope, reading.label)
    carried.add(key)
    if (!applies(key)) continue
    entries.set(key, {
      scope,
      label: reading.label,
      kind: 'reading',
      checkedAt: at,
      usedPercent: reading.usedPercent,
      ...(reading.resetsAt === undefined ? {} : { resetsAt: reading.resetsAt }),
      ...(reading.windowMinutes === undefined
        ? {}
        : { windowMinutes: reading.windowMinutes }),
    })
  }

  for (const pair of observation.coverage ?? []) {
    const scope = pair.scope ?? ALL_SCOPE
    const key = limitKey(scope, pair.label)
    if (carried.has(key) || !applies(key)) continue
    const existing = entries.get(key)
    entries.set(
      key,
      existing === undefined || existing.kind === 'absent'
        ? { scope, label: pair.label, kind: 'absent', checkedAt: at }
        : { scope, label: pair.label, kind: 'retired', retiredAt: at },
    )
  }

  // Keys this module does not recognise are carried over untouched.
  const {
    limits: _limits,
    budget: _budget,
    counters: _counters,
    credits: _credits,
    ...unknownKeys
  } = base
  const budget = mergeBudget(base.budget, observation.budget, at)
  const counters = mergeCounters(base.counters, observation.counters)
  const credits = mergeCredits(base.credits, observation.credits)
  return {
    ...unknownKeys,
    limits: [...entries.values()].sort(compareEntries),
    ...(budget === undefined ? {} : { budget }),
    ...(counters === undefined ? {} : { counters }),
    ...(credits === undefined ? {} : { credits }),
  }
}
