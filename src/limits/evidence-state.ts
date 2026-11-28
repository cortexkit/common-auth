import type { TimedMarkEntry } from './merge-laws.js'
import type {
  ClearTombstone,
  LimitsNamespace,
  TimedMarkKey,
} from './namespace.js'

// Optional schema-1 storage metadata, not part of the exported snapshot types.
export interface StoredTimedMarkEntry extends TimedMarkEntry {
  readonly observedBaseRevision?: number
}

export interface StoredClearTombstone extends ClearTombstone {
  readonly evidenceAt?: number
}

export interface ExpiredLatestEvidence {
  readonly key: TimedMarkKey
  readonly entry: StoredTimedMarkEntry
}

export interface StoredLimitsNamespace<T = unknown> extends LimitsNamespace<T> {
  readonly expiredLatestEvidence?: readonly ExpiredLatestEvidence[]
}

export function observedBaseRevision(entry: StoredTimedMarkEntry): number {
  const base = entry.observedBaseRevision
  return base !== undefined &&
    Number.isSafeInteger(base) &&
    base >= 0 &&
    base <= entry.baseRevision
    ? base
    : entry.baseRevision
}

export function clearEvidenceTime(clear: StoredClearTombstone): number {
  const time = clear.evidenceAt
  // Without dated evidence the legacy fence is revision-only.
  return time !== undefined && Number.isFinite(time) ? time : Infinity
}
