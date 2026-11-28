import { observedBaseRevision } from './evidence-state.js'
import type { MergeLaw } from './marker.js'

export interface TimedMarkEntry {
  readonly cause?: import('./marker.js').LimitMarkCause
  readonly until: number
  readonly evidenceAt: number
  readonly baseRevision: number
  readonly committedRevision: number
}

/** Apply supersession before expiry, so a short or zero overwrite removes a long mark. */
export function mergeTimedMarkEntries(
  law: MergeLaw,
  entries: readonly TimedMarkEntry[],
  now: number,
  clearRevision = 0,
): readonly TimedMarkEntry[] {
  const candidates = entries.filter(
    (e) => observedBaseRevision(e) >= clearRevision,
  )
  if (law !== 'max-until') {
    const winner =
      law === 'latest-evidence'
        ? candidates.reduce<TimedMarkEntry | undefined>(
            latestEvidenceWinner,
            undefined,
          )
        : candidates.reduce<TimedMarkEntry | undefined>(
            (best, entry) =>
              !best || entry.committedRevision > best.committedRevision
                ? entry
                : best,
            undefined,
          )
    return winner && now < winner.until ? [winner] : []
  }

  // A dated fence can reject an older contribution while allowing a newer
  // one, so a longer deadline alone cannot make the newer evidence redundant.
  return candidates
    .filter(
      (e, i) =>
        now < e.until &&
        !candidates.some(
          (other, j) =>
            j !== i &&
            other.until >= e.until &&
            other.evidenceAt >= e.evidenceAt &&
            observedBaseRevision(other) >= observedBaseRevision(e) &&
            (other.until > e.until ||
              other.evidenceAt > e.evidenceAt ||
              observedBaseRevision(other) > observedBaseRevision(e) ||
              other.committedRevision > e.committedRevision ||
              (other.committedRevision === e.committedRevision && j < i)),
        ),
    )
    .sort((a, b) => a.committedRevision - b.committedRevision)
}

export function latestEvidenceWinner<T extends TimedMarkEntry>(
  best: T | undefined,
  entry: T,
): T {
  if (!best) return entry
  if (entry.evidenceAt !== best.evidenceAt) {
    return entry.evidenceAt > best.evidenceAt ? entry : best
  }
  return entry.committedRevision > best.committedRevision ? entry : best
}

export interface AccessOrder {
  readonly eligibilityStateUpdatedAt: number
  readonly committedRevision: number
}

export function mergeAccessState<T extends AccessOrder>(a: T, b: T): T {
  if (a.eligibilityStateUpdatedAt !== b.eligibilityStateUpdatedAt) {
    return a.eligibilityStateUpdatedAt > b.eligibilityStateUpdatedAt ? a : b
  }
  return a.committedRevision > b.committedRevision ? a : b
}
