import { spyOn } from 'bun:test'
import type { QuotaCredits, QuotaMap } from '../../src/quota/index.js'
import * as projection from '../../src/quota/projection.js'
import type { RoutingRow } from '../../src/routing/index.js'

export function oauth(id: string, quota?: QuotaMap): RoutingRow {
  return { id, kind: 'oauth', ...(quota === undefined ? {} : { quota }) }
}

export function apiKey(id: string): RoutingRow {
  return { id, kind: 'api-key' }
}

const reachedByMap = new WeakMap<QuotaMap, readonly string[]>()

export function noCredits(checkedAt: number): QuotaCredits {
  return { hasCredits: false, unlimited: false, checkedAt }
}

export function reachedWindows(map: QuotaMap, ...labels: string[]): QuotaMap {
  reachedByMap.set(map, labels)
  return map
}

export function withProviderVerdicts<T>(run: () => T): T {
  // Real quota files do not carry a window verdict.
  const projectQuota = projection.projectQuota
  const spy = spyOn(projection, 'projectQuota').mockImplementation(
    (map, scope) => {
      const quota = projectQuota(map, scope)
      const reached = map && reachedByMap.get(map)
      if (!reached) return quota
      return {
        ...quota,
        credits: quota.credits ?? noCredits(quota.checkedAt ?? 0),
        limits: quota.limits.map((limit) =>
          reached.includes(limit.label) ? { ...limit, reached: true } : limit,
        ),
      }
    },
  )
  try {
    return run()
  } finally {
    spy.mockRestore()
  }
}
