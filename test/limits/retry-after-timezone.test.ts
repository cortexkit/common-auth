import { expect, test } from 'bun:test'
import { resolveRetryAfter } from '../../src/limits/header-classifier.js'

test('all three Retry-After date forms denote UTC outside the UTC zone', () => {
  const now = Date.UTC(2026, 0, 1, 0, 0, 0)
  const previous = process.env.TZ
  process.env.TZ = 'Etc/GMT+8'
  try {
    expect(new Date(now).getTimezoneOffset()).toBe(480)
    const delay = (date: string) => {
      const reset = resolveRetryAfter(new Headers({ 'Retry-After': date }), now)
      return reset === undefined ? undefined : reset.resetAt - now
    }
    expect(delay('Thu, 01 Jan 2026 00:00:10 GMT')).toBe(10_000)
    expect(delay('Thursday, 01-Jan-26 00:00:10 GMT')).toBe(10_000)
    expect(delay('Thu Jan  1 00:00:10 2026')).toBe(10_000)
  } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
})
