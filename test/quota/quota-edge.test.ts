import { describe, expect, test } from 'bun:test'
import {
  budgetExhaustedResetAt,
  futureResetAt,
  projectQuota,
  quotaWindowParts,
} from '../../src/quota/index.js'
import { quotaMap, reading, spentBudget } from './helpers.js'

describe('quota edge cases', () => {
  test('projects remaining budget percent from used percent alone', () => {
    const projected = projectQuota({
      limits: [],
      budget: {
        kind: 'reading',
        checkedAt: 1000,
        reached: false,
        usedPercent: 60,
      },
    })

    expect(projected.budget?.remainingPercent).toBe(40)
  })

  test('does not treat a past zone-less reset as future', () => {
    const resetsAt = '2026-11-29T10:00:00'
    const now = Date.parse('2026-11-29T11:00:00Z')
    const projected = projectQuota(quotaMap([], spentBudget(resetsAt)))
    const windowReset = futureResetAt(
      {
        kind: 'reading',
        scope: 'all',
        label: 'primary',
        checkedAt: now,
        resetsAt,
      },
      now,
    )

    expect([budgetExhaustedResetAt(projected, now), windowReset]).toEqual([
      undefined,
      undefined,
    ])
  })

  test('formats a zone-less reset as UTC', () => {
    const now = Date.parse('2026-11-29T11:00:00Z')
    const projected = projectQuota(
      quotaMap([
        reading('primary', 50, {
          windowMinutes: 300,
          resetsAt: '2026-11-29T12:00:00',
        }),
      ]),
    )

    expect(quotaWindowParts(projected, { now }).windows[0]).toMatchObject({
      resetIn: '1h',
      resetSinceReading: false,
    })
  })
})
