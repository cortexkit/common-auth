// Projection of a keyed quota map onto one request scope.
//
// The selection primitives carried from openai-auth judge an account by a
// short list of windows; the keyed map can hold many (scope, label) keys. The
// projection resolves exactly one entry per window label for the request's
// scope, orders the result the way the primitives expect, and carries each
// entry's (scope, label) so a decision names the limit it judged rather than
// the position it occupied.

import {
  ALL_SCOPE,
  type CreditBudgetReading,
  isQuotaCredits,
  type QuotaCounter,
  type QuotaCredits,
  type QuotaEntry,
  type QuotaMap,
  readQuotaCounters,
} from './map.js'

export interface ProjectedLimit {
  scope: string
  label: string
  kind: 'reading' | 'retired' | 'absent'
  /** The reading, retirement or absence time. */
  checkedAt: number
  /** The stored window length; undefined when the provider reported none. */
  windowMinutes?: number
  /** Present on readings only. */
  usedPercent?: number
  /** Present on readings only: `100 - usedPercent`. */
  remainingPercent?: number
  resetsAt?: string
  /** Explicit provider verdict. A usage percentage does not set it. */
  reached?: boolean
}

export interface ProjectedBudget {
  checkedAt: number
  reached: boolean
  remainingPercent?: number
  resetsAt?: string
}

/**
 * A named group of windows, such as antigravity-auth's `Gemini` and
 * `Other models`: every window stored under `scope` belongs to it, and
 * `label` is the group's display name.
 */
export interface QuotaGroup {
  scope: string
  label: string
}

export interface ProjectedQuota {
  scope: string
  /** One entry per label: longest known window first, unknown lengths last. */
  limits: readonly ProjectedLimit[]
  /**
   * The oldest reading time among the limits (or, with no reading, the oldest
   * evidence time), so a projection is only as fresh as its stalest limit.
   */
  checkedAt?: number
  /** Present only when the stored budget is a reading, not cleared. */
  budget?: ProjectedBudget
  counters?: Record<string, QuotaCounter>
  /** The stored prepaid credits, unchanged in every scope. */
  credits?: QuotaCredits
  /**
   * The named groups the windows belong to, in the order the plugin lists
   * them. Set only by a plugin whose windows all belong to such groups; the
   * narrow form then shows one item per group (see `formatQuota`).
   * `projectQuota` never sets it.
   */
  groups?: readonly QuotaGroup[]
}

function project(entry: QuotaEntry): ProjectedLimit {
  if (entry.kind === 'retired') {
    return {
      scope: entry.scope,
      label: entry.label,
      kind: 'retired',
      checkedAt: entry.retiredAt,
    }
  }
  if (entry.kind === 'absent') {
    return {
      scope: entry.scope,
      label: entry.label,
      kind: 'absent',
      checkedAt: entry.checkedAt,
    }
  }
  return {
    scope: entry.scope,
    label: entry.label,
    kind: 'reading',
    checkedAt: entry.checkedAt,
    usedPercent: entry.usedPercent,
    remainingPercent: 100 - entry.usedPercent,
    ...(entry.windowMinutes === undefined
      ? {}
      : { windowMinutes: entry.windowMinutes }),
    ...(entry.resetsAt === undefined ? {} : { resetsAt: entry.resetsAt }),
  }
}

function compareLimits(left: ProjectedLimit, right: ProjectedLimit): number {
  const leftKnown = left.windowMinutes !== undefined
  const rightKnown = right.windowMinutes !== undefined
  if (leftKnown !== rightKnown) return leftKnown ? -1 : 1
  if (leftKnown && rightKnown && left.windowMinutes !== right.windowMinutes) {
    return (right.windowMinutes ?? 0) - (left.windowMinutes ?? 0)
  }
  if (left.label !== right.label) return left.label < right.label ? -1 : 1
  return 0
}

function projectBudget(budget: CreditBudgetReading): ProjectedBudget {
  // Some providers give only the spent percentage. Use its complement for
  // display, just as for a window, without changing the provider's verdict.
  const remainingPercent =
    budget.remainingPercent ??
    (budget.usedPercent === undefined ? undefined : 100 - budget.usedPercent)
  return {
    checkedAt: budget.checkedAt,
    reached: budget.reached,
    ...(remainingPercent === undefined ? {} : { remainingPercent }),
    ...(budget.resetsAt === undefined ? {} : { resetsAt: budget.resetsAt }),
  }
}

/**
 * Resolves `map` for a request in `scope` (`all` or a model family). A family
 * request sees only its own family's keys and the `all` keys.
 *
 * The label decides how a family limit relates to a general one. Under the
 * same label, the family reading replaces the `all` reading: use this only
 * when the provider's family figure is a more specific view of the same cap.
 * Under different labels both limits are projected and every consumer judges
 * both, so a family cap that applies on top of a general cap must be stored
 * under its own label; otherwise the general cap is hidden from a family
 * request. A family tombstone or absence record says only that no
 * family-specific limit exists, so it does not hide an `all` entry for the
 * same label and is used only when there is none.
 */
export function projectQuota(
  map: QuotaMap | undefined,
  scope: string = ALL_SCOPE,
): ProjectedQuota {
  const byLabel = new Map<string, QuotaEntry>()
  for (const entry of map?.limits ?? []) {
    if (entry.scope !== scope && entry.scope !== ALL_SCOPE) continue
    const current = byLabel.get(entry.label)
    if (current === undefined) {
      byLabel.set(entry.label, entry)
      continue
    }
    const family = entry.scope === ALL_SCOPE ? current : entry
    const general = entry.scope === ALL_SCOPE ? entry : current
    byLabel.set(entry.label, family.kind === 'reading' ? family : general)
  }
  const limits = [...byLabel.values()].map(project).sort(compareLimits)
  const readings = limits.filter((limit) => limit.kind === 'reading')
  const stamped = readings.length > 0 ? readings : limits
  const checkedAt =
    stamped.length > 0
      ? Math.min(...stamped.map((limit) => limit.checkedAt))
      : undefined
  const budget =
    map?.budget?.kind === 'reading' ? projectBudget(map.budget) : undefined
  const counters = readQuotaCounters(map?.counters)
  const credits = isQuotaCredits(map?.credits) ? map.credits : undefined
  return {
    scope,
    limits,
    ...(checkedAt === undefined ? {} : { checkedAt }),
    ...(budget === undefined ? {} : { budget }),
    ...(counters === undefined ? {} : { counters }),
    ...(credits === undefined ? {} : { credits }),
  }
}

export interface ExhaustionReset {
  resetsAt: string
  resetAtMs: number
}

const zoneLessReset =
  /^(?:\d{4}|[+-]\d{6})-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/i

export function parseResetAt(value: string): number {
  // Provider reset times without an offset are UTC, like zone-less
  // Retry-After dates. The machine's time zone must not affect exhaustion.
  const text = value.trim()
  return Date.parse(zoneLessReset.test(text) ? `${text}Z` : text)
}

/**
 * The credit budget's own exhaustion signal. Admission and the sticky
 * routing decision to move a session off its pinned row both use it, so the
 * two agree on what "spent" means. `reached` is the provider's
 * verdict (the percentage is only a display value), and the check fails open
 * on a missing, unparsable or already-passed reset.
 */
export function budgetExhaustedResetAt(
  quota: Pick<ProjectedQuota, 'budget'> | null | undefined,
  now: number,
): ExhaustionReset | undefined {
  const budget = quota?.budget
  if (budget?.reached !== true || typeof budget.resetsAt !== 'string') {
    return undefined
  }
  const resetAtMs = parseResetAt(budget.resetsAt)
  if (!Number.isFinite(resetAtMs) || resetAtMs <= now) return undefined
  return { resetsAt: budget.resetsAt, resetAtMs }
}

/** True for a reading at or beyond its whole window. */
export function readsExhausted(limit: ProjectedLimit): boolean {
  return (
    limit.kind === 'reading' &&
    typeof limit.usedPercent === 'number' &&
    Number.isFinite(limit.usedPercent) &&
    limit.usedPercent >= 100
  )
}

export function providerExhausted(limit: ProjectedLimit): boolean {
  return limit.kind === 'reading' && limit.reached === true
}

export function routingExhausted(
  quota: ProjectedQuota,
  limit: ProjectedLimit,
): boolean {
  // A paid account can use credits after its subscription window reaches 100%.
  const canChargeCredits =
    quota.budget !== undefined ||
    quota.credits === undefined ||
    quota.credits.hasCredits === true ||
    quota.credits.unlimited === true
  return providerExhausted(limit) || (canChargeCredits && readsExhausted(limit))
}

/** The reset time of a limit when it parses and lies after `now`. */
export function futureResetAt(
  limit: ProjectedLimit,
  now: number,
): number | undefined {
  if (typeof limit.resetsAt !== 'string') return undefined
  const resetAtMs = parseResetAt(limit.resetsAt)
  return Number.isFinite(resetAtMs) && resetAtMs > now ? resetAtMs : undefined
}
