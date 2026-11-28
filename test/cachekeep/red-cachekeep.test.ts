import { expect } from 'bun:test'
import type { CacheKeepTrackResult } from '../../src/cachekeep/index.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import { body, DUE_MS, makeTimedManager, sessions, TTL_MS } from './helpers.js'

const hooks = lifetimeHooks()
const { test } = hooks
const managers = new Set<ReturnType<typeof makeTimedManager>['mgr']>()
hooks.afterEach(() => {
  for (const manager of managers) manager.stop()
  managers.clear()
})

function harness(...args: Parameters<typeof makeTimedManager>) {
  const result = makeTimedManager(...args)
  managers.add(result.mgr)
  return result
}

test('an oversized newer capture retires the old replay body', async () => {
  const { mgr, send, clock } = harness({ maxBytes: 1024 })
  const oldBody = body('a'.repeat(800 - body('').length))
  const newBody = body('b'.repeat(1500 - body('').length))
  expect(mgr.track({ sessionKey: 'session', bodyText: oldBody })).toEqual({
    tracked: true,
  })
  clock.advance(1_000)
  expect(mgr.track({ sessionKey: 'session', bodyText: newBody })).toEqual({
    tracked: false,
    reason: 'body-exceeds-max-bytes',
  })

  const trackedAfterReject = sessions(mgr)
  clock.advance(DUE_MS - 1_000)
  await mgr.tick()
  const replayedCaptureBytes = send.mock.calls.map(([input]) =>
    Buffer.byteLength(input.target.bodyText),
  )
  expect({ trackedAfterReject, replayedCaptureBytes }).toEqual({
    trackedAfterReject: [],
    replayedCaptureBytes: [],
  })
})

test('a rate-limited warm honors Retry-After and does not retry an expired cache', async () => {
  async function attempts(leadMs: number, observeMs: number) {
    const sentAt: number[] = []
    const { mgr, clock, send, advance } = harness(
      { leadMs },
      {
        profile: () => ({ maxWarms: 1 }),
        send: async () => {
          sentAt.push(clock.now())
          return sentAt.length === 1
            ? new Response('{}', {
                status: 429,
                headers: { 'Retry-After': '120' },
              })
            : new Response('{}')
        },
      },
    )
    mgr.track({ sessionKey: 'session', bodyText: body('request') })
    await advance(TTL_MS - leadMs)
    expect(send).toHaveBeenCalledTimes(1)
    const firstSentAt = clock.now()
    await advance(observeMs)
    return sentAt.map((at) => at - firstSentAt)
  }

  const beforeRetryAfter = await attempts(180_000, 119_999)
  const retryAfterPastExpiry = await attempts(60_000, 180_000)
  expect({ beforeRetryAfter, retryAfterPastExpiry }).toEqual({
    beforeRetryAfter: [0],
    retryAfterPastExpiry: [0],
  })
})

test('a slow planned warm does not make another session miss expiry', async () => {
  const aResponse = Promise.withResolvers<Response>()
  const sent: { sessionKey: string; at: number }[] = []
  const { mgr, clock } = harness(
    { planLeadMs: 30_000 },
    {
      plan: () => ({ mode: 'always' }),
      send: async ({ target: { sessionKey } }) => {
        sent.push({ sessionKey, at: clock.now() })
        if (sessionKey === 'a') return aResponse.promise
        clock.advance(1_000)
        return new Response('{}')
      },
    },
  )
  for (const sessionKey of ['a', 'b']) {
    expect(mgr.track({ sessionKey, bodyText: body(sessionKey) })).toEqual({
      tracked: true,
    })
  }
  const expiresAt = clock.now() + TTL_MS
  clock.advance(TTL_MS - 30_000)
  const tick = mgr.tick()
  for (let turn = 0; turn < 20 && sent.length < 2; turn++) {
    await Promise.resolve()
  }
  clock.advance(expiresAt - 4_000 - clock.now())
  aResponse.resolve(new Response('{}'))
  await tick

  const sentBeforeExpiry = sent
    .filter(({ at }) => at < expiresAt)
    .map(({ sessionKey }) => sessionKey)
  expect(sentBeforeExpiry).toContain('a')
  expect(sentBeforeExpiry).toContain('b')
})

test('legacy hours and subagent idle bounds still apply after body preparation', async () => {
  const localClose = new Date(2026, 0, 15, 18).getTime()
  async function sendsCrossingBound(
    options: Parameters<typeof makeTimedManager>[0],
    isSubagent: boolean,
    start?: number,
  ) {
    const { mgr, send, clock } = harness(
      options,
      {
        buildBody: async ({ bodyText }) => {
          clock.advance(2_000)
          return bodyText
        },
      },
      start,
    )
    expect(
      mgr.track({
        sessionKey: 'session',
        bodyText: body('request'),
        isSubagent,
      }),
    ).toEqual({ tracked: true })
    clock.advance(DUE_MS)
    await mgr.tick()
    return send.mock.calls.length
  }

  const afterHours = await sendsCrossingBound(
    { getWindow: () => ({ startHour: 9, endHour: 18 }) },
    false,
    localClose - DUE_MS - 1_000,
  )
  const afterSubagentIdleCap = await sendsCrossingBound(
    { maxSubagentIdleMs: DUE_MS + 1_000 },
    true,
  )
  expect({ afterHours, afterSubagentIdleCap }).toEqual({
    afterHours: 0,
    afterSubagentIdleCap: 0,
  })
})

test('onWarmed can replace a target that reached its one-warm cap', async () => {
  const recaptures: CacheKeepTrackResult[] = []
  const { mgr, send, clock } = harness(
    {},
    { profile: () => ({ maxWarms: 1 }), onWarmed: recapture },
  )
  mgr.track({ sessionKey: 'session', bodyText: body('old') })
  clock.advance(DUE_MS)
  await mgr.tick()

  expect(send).toHaveBeenCalledTimes(1)
  expect(recaptures).toEqual([{ tracked: true }])
  expect(sessions(mgr)).toEqual(['session'])
  clock.advance(DUE_MS)
  await mgr.tick()
  expect(send.mock.calls[1]?.[0].target.bodyText).toBe(body('new'))

  function recapture(sessionKey: string): void {
    if (!recaptures.length) {
      recaptures.push(mgr.track({ sessionKey, bodyText: body('new') }))
    }
  }
})

test('a retry timer at the last-start deadline is not wasted when it fires 1 ms late', async () => {
  const tickIntervalMs = 60_000
  const warmTimeoutMs = 30_000
  const { mgr, send, clock, timers } = harness(
    { leadMs: 90_000, tickIntervalMs, warmTimeoutMs },
    { send: async () => new Response('{}', { status: 503 }) },
  )
  const lastRetryStart = clock.now() + TTL_MS - warmTimeoutMs - 5_000
  mgr.track({ sessionKey: 'session', bodyText: body('request') })
  clock.advance(lastRetryStart - clock.now() - 3_000)
  await mgr.tick()
  expect(send).toHaveBeenCalledTimes(1)

  const retry = [...timers.values()].find(
    ({ interval }) => interval !== tickIntervalMs,
  )
  if (retry) {
    clock.advance(retry.due - clock.now() + 1)
    await retry.callback()
  }
  const armedButSkipped = retry !== undefined && send.mock.calls.length === 1
  expect(armedButSkipped).toBe(false)
})

test('six due targets share four send slots in insertion order without missing expiry', async () => {
  const pending = new Map(
    ['a', 'b', 'c', 'd', 'e', 'f'].map((key) => [
      key,
      Promise.withResolvers<Response>(),
    ]),
  )
  const sent: string[] = []
  const { mgr, clock } = harness(
    { planLeadMs: 30_000 },
    {
      plan: () => ({ mode: 'always' }),
      send: async ({ target: { sessionKey } }) => {
        if (clock.now() < expiry) sent.push(sessionKey)
        active++
        peak = Math.max(active, peak)
        try {
          return await pending.get(sessionKey)!.promise
        } finally {
          active--
        }
      },
    },
  )
  let active = 0
  let peak = 0
  const expiry = clock.now() + TTL_MS
  for (const sessionKey of pending.keys()) {
    mgr.track({ sessionKey, bodyText: body(sessionKey) })
  }
  clock.advance(TTL_MS - 30_000)
  const tick = mgr.tick()
  await waitForSends(4)
  const firstWave = [...sent]
  const overlappingTick = mgr.tick()
  clock.advance(10_000)
  pending.get('a')!.resolve(new Response('{}'))
  await waitForSends(5)
  const afterOneSlotFrees = [...sent]
  clock.advance(10_000)
  for (const { resolve } of pending.values()) resolve(new Response('{}'))
  await tick

  expect(overlappingTick).toBe(tick)
  expect(firstWave).toEqual(['a', 'b', 'c', 'd'])
  expect(afterOneSlotFrees).toEqual(['a', 'b', 'c', 'd', 'e'])
  expect(peak).toBe(4)
  expect(sent).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])

  async function waitForSends(count: number): Promise<void> {
    for (let turn = 0; turn < 20 && sent.length < count; turn++) {
      await Promise.resolve()
    }
  }
})
