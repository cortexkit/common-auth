import { expect } from 'bun:test'
import { ClaustrumCredentialError } from '@cortexkit/claustrum-client'
import {
  type ClaustrumScopedClient,
  ClaustrumScopedCustody,
  ClaustrumUnreachableError,
  type ScopedWatchEnd,
  VAULT_RECEIPT_WAIT_MS,
  VAULT_YOUNG_OUTAGE_MS,
} from '../../src/claustrum/index.ts'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import { captureLogger, family, unknownGrants } from './helpers.ts'

const { test, lifetime } = lifetimeHooks()
const identity = {
  credentialId: 'oauth:test:work',
  credentialType: 'oauth' as const,
  accountIdentity: 'work',
}
const other = {
  credentialId: 'oauth:test:home',
  credentialType: 'oauth' as const,
  accountIdentity: 'home',
}
const REST_MS = 30_000
const flush = async () => {
  for (let turn = 0; turn < 40; turn++) await Promise.resolve()
}

function scenario(
  options: Pick<
    ConstructorParameters<typeof ClaustrumScopedCustody>[0],
    'onTransportLost' | 'onReachable'
  > &
    Partial<
      Pick<ClaustrumScopedClient, 'watchScoped' | 'reportAuthFailureScoped'>
    > = {},
) {
  const {
    watchScoped,
    reportAuthFailureScoped = async () => {},
    ...callbacks
  } = options
  let now = 0
  const timers = new Set<{
    at: number
    run: () => void
    unref: () => void
    unreferenced: boolean
  }>()
  const setTimeoutImpl = ((run: () => void, delay: number) => {
    const timer = {
      at: now + delay,
      run,
      unreferenced: false,
      unref() {
        this.unreferenced = true
      },
    }
    timers.add(timer)
    return timer
  }) as unknown as typeof setTimeout
  const clearTimeoutImpl = ((timer: never) => {
    timers.delete(timer)
  }) as typeof clearTimeout
  const unavailable = new ClaustrumCredentialError(
    'unavailable',
    'transient',
    'retry',
  )
  const calls: number[] = []
  let get: ClaustrumScopedClient['getScoped'] = async () => {
    throw unavailable
  }
  let list: ClaustrumScopedClient['listScoped'] = async () => {
    throw unavailable
  }
  const answer = () => ({
    credentialId: identity.credentialId,
    accountId: identity.accountIdentity,
    material: 'recovered-token',
    recordVersion: 1,
    expiresAtMs: now + 3_600_000,
  })
  const logs = captureLogger()
  const custody = lifetime.manage(
    new ClaustrumScopedCustody({
      client: {
        getScoped: (input) => {
          calls.push(now)
          return get(input)
        },
        listScoped: (token) => list(token),
        ...(watchScoped && { watchScoped }),
        reportAuthFailureScoped,
        close() {},
      },
      family,
      readToken: async () => ({ token: 'ab'.repeat(32), token_generation: 1 }),
      logger: logs.logger,
      now: () => now,
      setTimeoutImpl,
      clearTimeoutImpl,
      ...callbacks,
    }),
  )
  return {
    custody,
    calls,
    logs,
    unavailable,
    answer,
    now: () => now,
    setGet: (next: typeof get) => {
      get = next
    },
    setList: (next: typeof list) => {
      list = next
    },
    pending: () => [...timers].map((timer) => timer.at - now),
    async advance(ms: number) {
      await flush()
      const target = now + ms
      for (;;) {
        const next = [...timers].sort((a, b) => a.at - b.at)[0]
        if (!next || next.at > target) break
        expect(next.unreferenced).toBe(true)
        now = next.at
        timers.delete(next)
        next.run()
        await flush()
      }
      now = target
      await flush()
    },
  }
}

function observed<T>(pending: Promise<T>) {
  let result: { value?: T; error?: unknown } | undefined
  void pending.then(
    (value) => {
      result = { value }
    },
    (error: unknown) => {
      result = { error }
    },
  )
  return () => result
}

test('custody emits one transition callback per outage and probe recovery', async () => {
  const events: unknown[] = []
  const s = scenario({
    onTransportLost: (info) => events.push(['lost', info]),
    onReachable: () => events.push(['reachable']),
  })
  const cold = observed(s.custody.authorize(identity))
  await s.advance(0)
  expect(cold()).toBeUndefined()
  expect(s.custody.keptReceiptState().active).toBe(false)
  expect(events).toEqual([['lost', {}]])
  await s.advance(750)
  expect(s.calls).toEqual([0, 250, 750])
  expect(events).toEqual([['lost', {}]])
  s.setList(async () => ({ view: 'reachable', rows: [], ...unknownGrants }))
  await s.advance(1_250)
  expect(events).toEqual([['lost', {}], ['reachable']])
  s.custody.reachable()
  expect(events).toEqual([['lost', {}], ['reachable']])

  s.custody.transportLost(new ClaustrumUnreachableError('host-accessor-failed'))
  s.custody.transportLost()
  s.custody.reachable()
  expect(events).toEqual([
    ['lost', {}],
    ['reachable'],
    ['lost', { reason: 'host-accessor-failed' }],
    ['reachable'],
  ])
})

test('a vault answer prevents a pending young-outage retry deadline from reopening the outage', async () => {
  const events: string[] = []
  const s = scenario({
    onTransportLost: () => events.push('lost'),
    onReachable: () => events.push('reachable'),
  })
  const result = observed(s.custody.authorize(identity))
  await s.advance(0)
  expect(events).toEqual(['lost'])
  s.setGet(() => new Promise(() => {}))
  s.setList(async () => ({ view: 'reachable', rows: [], ...unknownGrants }))
  await s.advance(250)
  expect(s.calls).toEqual([0, 250])
  await s.advance(1_750)
  expect(events).toEqual(['lost', 'reachable'])
  expect(result()).toBeUndefined()

  await s.advance(8_000)
  expect(result()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  expect(events).toEqual(['lost', 'reachable'])
  expect(s.pending()).toEqual([])
  expect(s.logs.records.filter((record) => record.level === 'warn')).toEqual([
    {
      level: 'warn',
      message: 'serving kept vault receipt',
      data: { reason: 'unreachable' },
    },
  ])
  s.setGet(async () => s.answer())
  const fresh = observed(s.custody.authorize(identity))
  await s.advance(0)
  expect(fresh()?.value?.fromKeptReceipt).toBeUndefined()
  expect(fresh()?.value?.accessToken).toBe('recovered-token')
})

test('a vault answer prevents an older fresh read deadline from starting an outage', async () => {
  const events: string[] = []
  const s = scenario({ onTransportLost: () => events.push('lost') })
  s.setGet(() => new Promise(() => {}))
  s.setList(async () => ({ view: 'reachable', rows: [], ...unknownGrants }))
  const result = observed(s.custody.authorize(identity))
  await s.advance(0)
  expect(s.calls).toEqual([0])
  expect((await s.custody.discover()).view).toBe('reachable')

  await s.advance(10_000)
  expect(result()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  expect(events).toEqual([])
  expect(s.pending()).toEqual([])
})

for (const read of ['authorization', 'discovery'] as const) {
  test(`a vault answer prevents an older ${read} failure from starting an outage`, async () => {
    const events: string[] = []
    const s = scenario({ onTransportLost: () => events.push('lost') })
    const stalled = Promise.withResolvers<never>()
    let started = false
    const stall = () => {
      started = true
      return stalled.promise
    }
    let pending: Promise<unknown>
    if (read === 'authorization') {
      s.setGet(stall)
      pending = s.custody.authorize(identity)
    } else {
      s.setList(stall)
      pending = s.custody.discover()
    }
    const failure = observed(pending)
    await s.advance(0)
    expect(started).toBe(true)

    s.setList(async () => ({ view: 'reachable', rows: [], ...unknownGrants }))
    expect((await s.custody.discover()).view).toBe('reachable')
    stalled.reject(s.unavailable)
    await s.advance(0)

    expect(events).toEqual([])
    expect(failure()?.error).toBeInstanceOf(ClaustrumUnreachableError)
    expect(s.pending()).toEqual([])
  })
}

test('a vault answer prevents an older 401 report failure from starting an outage', async () => {
  const stalled = Promise.withResolvers<never>()
  const events: string[] = []
  let started = false
  const s = scenario({
    onTransportLost: () => events.push('lost'),
    reportAuthFailureScoped: () => {
      started = true
      return stalled.promise
    },
  })
  s.setGet(async () => s.answer())
  const receipt = await s.custody.authorize(identity)
  const report = observed(s.custody.reportFailure(receipt, 401, 'direct'))
  expect(started).toBe(true)
  s.setList(async () => ({ view: 'reachable', rows: [], ...unknownGrants }))
  expect((await s.custody.discover()).view).toBe('reachable')

  stalled.reject(s.unavailable)
  await s.advance(0)
  expect(report()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  expect(events).toEqual([])
  expect(s.pending()).toEqual([])
})

for (const { kind, title } of [
  {
    kind: 'refused',
    title:
      'a vault answer prevents an older watch confirmation failure from starting an outage',
  },
  {
    kind: 'transport_lost',
    title:
      'a watch transport loss starts an outage even after a newer vault answer',
  },
] as const) {
  test(title, async () => {
    const ended = Promise.withResolvers<ScopedWatchEnd>()
    const events: string[] = []
    const refusals: unknown[] = []
    let opened = false
    const s = scenario({
      onTransportLost: () => events.push('lost'),
      watchScoped: () => {
        opened = true
        return { stop() {}, closed: ended.promise }
      },
    })
    const watch = s.custody.watchRoster({
      onView: () => {},
      onRefused: (error) => refusals.push(error),
    })
    await s.advance(0)
    expect(opened).toBe(true)
    s.setList(async () => ({ view: 'reachable', rows: [], ...unknownGrants }))
    expect((await s.custody.discover()).view).toBe('reachable')

    ended.resolve({ kind, error: s.unavailable })
    await s.advance(0)
    expect(watch.mode).toBe('fallback')
    expect(refusals).toEqual(kind === 'refused' ? [s.unavailable] : [])
    expect(events).toEqual(kind === 'refused' ? [] : ['lost'])
  })
}

test('throwing and rejecting transport callbacks do not affect authorize', async () => {
  const s = scenario({
    onTransportLost: () => {
      throw new Error('plugin error with private detail')
    },
    onReachable: async () => {
      throw new Error('plugin error with private detail')
    },
  })
  const result = observed(s.custody.authorize(identity))
  await s.advance(0)
  s.setGet(async () => s.answer())
  await s.advance(250)
  expect(result()?.value?.accessToken).toBe('recovered-token')
  expect(
    s.logs.records
      .filter((record) => record.level === 'warn')
      .map((record) => record.message),
  ).toEqual([
    'serving kept vault receipt',
    'vault transport callback failed',
    'vault transport callback failed',
  ])
  expect(
    s.logs.records
      .filter((record) => record.level === 'info')
      .map((record) => record.message),
  ).toEqual(['vault receipt serving resumed'])
  expect(JSON.stringify(s.logs.records)).not.toContain('private detail')
})

test('the first silent fresh authorize records an outage at ten seconds', async () => {
  const events: unknown[] = []
  const s = scenario({ onTransportLost: (info) => events.push(info) })
  s.setGet(() => new Promise(() => {}))
  const result = observed(s.custody.authorize(identity))
  await s.advance(9_999)
  expect(result()).toBeUndefined()
  expect(events).toEqual([])
  await s.advance(1)
  expect(result()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  expect(s.calls).toEqual([0])
  expect(events).toEqual([{}])
  expect(s.pending()).toEqual([2_000]) // The outage scheduled an idle probe.
})

test('concurrent cold authorizes during an outage admit only one foreground attempt', async () => {
  const s = scenario()
  s.custody.transportLost()
  s.setGet(() => new Promise(() => {}))
  const first = observed(s.custody.authorize(identity))
  const blocked = Array.from({ length: 5 }, (_, index) =>
    observed(s.custody.authorize(index % 2 === 0 ? identity : other)),
  )
  await s.advance(250)
  expect(first()).toBeUndefined()
  expect(s.calls).toEqual([250])
  for (const result of blocked)
    expect(result()?.error).toBeInstanceOf(ClaustrumUnreachableError)
})

test('a failed outage attempt rests thirty seconds before the next attempt', async () => {
  const s = scenario()
  s.custody.transportLost()
  const first = observed(s.custody.authorize(identity))
  await s.advance(10_000)
  expect(first()).toBeDefined()
  const calls = [...s.calls]
  await s.advance(REST_MS - 1)
  const resting = observed(s.custody.authorize(other))
  await s.advance(0)
  expect(s.calls).toEqual(calls)
  expect(resting()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  await s.advance(1)
  const next = observed(s.custody.authorize(identity))
  s.setGet(async () => s.answer())
  await s.advance(250)
  expect(s.calls.length).toBeGreaterThan(calls.length)
  expect(next()?.value?.accessToken).toBe('recovered-token')
})

test('an outage attempt recovers for the next cold authorize without backoff', async () => {
  const s = scenario()
  s.custody.transportLost()
  s.setGet(async () => s.answer())
  const attempt = observed(s.custody.authorize(identity))
  await s.advance(249)
  expect(s.calls).toEqual([])
  await s.advance(1)
  expect(attempt()?.value?.accessToken).toBe('recovered-token')
  s.setGet(async () => ({
    ...s.answer(),
    credentialId: other.credentialId,
    accountId: other.accountIdentity,
  }))
  const next = observed(s.custody.authorize(other))
  await s.advance(0)
  expect(next()?.value?.expectedAccountIdentity).toBe(other.accountIdentity)
  expect(s.calls).toEqual([250, 250])
})

test('a background probe answer ends an active outage rest', async () => {
  const s = scenario()
  s.custody.transportLost()
  const attempt = observed(s.custody.authorize(identity))
  await s.advance(10_000)
  expect(attempt()).toBeDefined()
  const calls = [...s.calls]
  const beforeProbe = observed(s.custody.authorize(identity))
  await s.advance(0)
  expect(s.calls).toEqual(calls)
  expect(beforeProbe()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  s.setList(async () => ({ view: 'reachable', rows: [], ...unknownGrants }))
  await s.advance(4_000) // The probe after 2 s and 6 s is scheduled at 14 s.
  s.setGet(async () => s.answer())
  const afterProbe = observed(s.custody.authorize(identity))
  await s.advance(0)
  expect(afterProbe()?.value?.accessToken).toBe('recovered-token')
  expect(s.calls).toEqual([...calls, 14_000])
})

test('a late fresh answer clears the outage without keeping or serving its receipt', async () => {
  const s = scenario()
  const late =
    Promise.withResolvers<
      Awaited<ReturnType<ClaustrumScopedClient['getScoped']>>
    >()
  s.setGet(() => late.promise)
  const result = observed(s.custody.authorize(identity))
  await s.advance(10_000)
  expect(result()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  late.resolve(s.answer())
  await flush()
  expect(result()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  expect(s.pending()).toEqual([])
  s.setGet(async () => {
    throw s.unavailable
  })
  const next = observed(s.custody.authorize(identity))
  await s.advance(0)
  expect(s.calls).toEqual([0, 10_000]) // A reachable vault gets an immediate fresh read.
  expect(next()).toBeUndefined() // A discarded late receipt cannot serve this send.
})

test('a kept receipt still serves during a failed cold attempt and its rest', async () => {
  const s = scenario()
  s.setGet(async () => s.answer())
  await s.custody.authorize(identity)
  s.custody.transportLost()
  s.setGet(async () => {
    throw s.unavailable
  })
  const cold = observed(s.custody.authorize(other))
  await s.advance(250)
  const duringAttempt = await s.custody.authorize(identity)
  expect(duringAttempt.fromKeptReceipt).toBe(true)
  await s.advance(9_750)
  expect(cold()).toBeDefined()
  const calls = [...s.calls]
  const duringRest = await s.custody.authorize(identity)
  expect(duringRest.fromKeptReceipt).toBe(true)
  expect(duringRest.accessToken).toBe('recovered-token')
  const blocked = observed(s.custody.authorize(other))
  await s.advance(0)
  expect(s.calls).toEqual(calls)
  expect(blocked()?.error).toBeInstanceOf(ClaustrumUnreachableError)
})

test('an older timed-out authorize keeps a newer kept receipt for the same account', async () => {
  const s = scenario()
  let stallFirst = true
  s.setGet(() => {
    if (stallFirst) {
      stallFirst = false
      return new Promise(() => {})
    }
    return Promise.resolve(s.answer())
  })
  const older = observed(s.custody.authorize(identity))
  await s.advance(1_000)
  const newer = await s.custody.authorize(identity)
  expect(newer.accessToken).toBe('recovered-token')
  expect(newer.fromKeptReceipt).not.toBe(true)
  await s.advance(9_000)
  expect(older()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  s.custody.transportLost()
  s.setGet(async () => {
    throw s.unavailable
  })
  const later = observed(s.custody.authorize(identity))
  await s.advance(0)
  // The newer receipt is still usable, so the outage serves it at once.
  expect(later()?.value?.fromKeptReceipt).toBe(true)
})

test('a late fresh read does not replace a newer kept record version', async () => {
  const s = scenario()
  const olderAnswer = {
    ...s.answer(),
    material: 'older-token',
    recordVersion: 1,
  }
  const stalled = Promise.withResolvers<typeof olderAnswer>()
  s.setGet(() => stalled.promise)
  const older = s.custody.authorize(identity)
  await s.advance(0)
  expect(s.calls).toEqual([0])

  s.setGet(async () => ({
    ...s.answer(),
    material: 'newer-token',
    recordVersion: 2,
  }))
  const newer = await s.custody.authorize(identity)
  expect(newer.accessToken).toBe('newer-token')
  expect(newer.recordVersion).toBe(2)

  stalled.resolve(olderAnswer)
  const late = await older
  expect(late.accessToken).toBe('older-token')
  expect(late.recordVersion).toBe(1)

  s.custody.transportLost()
  s.setGet(async () => {
    throw s.unavailable
  })
  const kept = await s.custody.authorize(identity)
  expect(kept.fromKeptReceipt).toBe(true)
  expect(kept.accessToken).toBe('newer-token')
  expect(kept.recordVersion).toBe(2)
})

test('a fresh read at the same record version replaces the kept receipt', async () => {
  const s = scenario()
  s.setGet(async () => s.answer())
  const initial = await s.custody.authorize(identity)
  expect(initial.expiresAtMs).toBe(3_600_000)

  await s.advance(1_000)
  const refreshed = await s.custody.authorize(identity)
  expect(refreshed.recordVersion).toBe(initial.recordVersion)
  expect(refreshed.expiresAtMs).toBe(3_601_000)

  s.custody.transportLost()
  s.setGet(async () => {
    throw s.unavailable
  })
  const kept = await s.custody.authorize(identity)
  expect(kept.fromKeptReceipt).toBe(true)
  expect(kept.recordVersion).toBe(initial.recordVersion)
  expect(kept.expiresAtMs).toBe(3_601_000)
})

test('a pending attempt from an ended outage does not block the next outage attempt', async () => {
  let reachable = 0
  const s = scenario({ onReachable: () => reachable++ })
  s.custody.transportLost()
  s.setGet(() => new Promise(() => {}))
  const stale = observed(s.custody.authorize(identity))
  await s.advance(250)
  expect(s.calls).toEqual([250])
  s.setList(async () => ({ view: 'reachable', rows: [], ...unknownGrants }))
  await s.advance(1_750) // The idle probe answers and ends the first outage.
  expect(reachable).toBe(1)
  expect(stale()).toBeUndefined()
  s.custody.transportLost()
  s.setGet(async () => ({
    ...s.answer(),
    credentialId: other.credentialId,
    accountId: other.accountIdentity,
  }))
  const next = observed(s.custody.authorize(other))
  await s.advance(250)
  expect(stale()).toBeUndefined()
  // The stale attempt belongs to the ended outage; the new outage gets its own try.
  expect(next()?.error).toBeUndefined()
  expect(next()?.value?.expectedAccountIdentity).toBe(other.accountIdentity)
})

test('a late kept-receipt 401 does not discard a newer record version', async () => {
  let reports = 0
  const s = scenario({
    reportAuthFailureScoped: async () => {
      reports++
    },
  })
  s.setGet(async () => s.answer())
  await s.custody.authorize(identity)
  s.custody.transportLost()
  const sent = await s.custody.authorize(identity)
  expect(sent.fromKeptReceipt).toBe(true)
  expect(sent.recordVersion).toBe(1)

  s.custody.reachable()
  s.setGet(async () => ({
    ...s.answer(),
    material: 'newer-token',
    recordVersion: 2,
  }))
  const fresh = await s.custody.authorize(identity)
  expect(fresh.recordVersion).toBe(2)
  expect(fresh.fromKeptReceipt).toBeUndefined()
  await s.custody.reportFailure(sent, 401, 'direct')
  expect(reports).toBe(0)
  expect(s.logs.records).toContainEqual({
    level: 'debug',
    message: 'scoped 401 not reported',
    data: { routeId: 'vault', reason: 'kept-receipt' },
  })

  s.custody.transportLost()
  s.setGet(async () => {
    throw s.unavailable
  })
  const later = observed(s.custody.authorize(identity))
  await s.advance(0)
  expect(later()?.value?.fromKeptReceipt).toBe(true)
  expect(later()?.value?.recordVersion).toBe(2)
  expect(later()?.value?.accessToken).toBe('newer-token')
})

test('an answered refusal from an outage attempt keeps its original error and ends the outage', async () => {
  const s = scenario()
  const refusal = new ClaustrumCredentialError(
    'grant_denied',
    'permanent',
    'gone',
  )
  s.custody.transportLost()
  s.setGet(async () => {
    throw refusal
  })
  const attempt = observed(s.custody.authorize(identity))
  await s.advance(249)
  expect(attempt()).toBeUndefined()
  await s.advance(1)
  expect(attempt()?.error).toBe(refusal)
  expect(s.pending()).toEqual([])
  s.setGet(async () => s.answer())
  const fresh = observed(s.custody.authorize(identity))
  await s.advance(0)
  expect(fresh()?.value?.accessToken).toBe('recovered-token')
  expect(s.calls).toEqual([250, 250])
})

test('cold receipt wait succeeds when the vault returns after two seconds', async () => {
  const s = scenario()
  s.setGet(async () => {
    if (s.now() < 2_000) throw s.unavailable
    return s.answer()
  })
  const result = observed(s.custody.authorize(identity))
  await s.advance(1_999)
  expect(result()).toBeUndefined()
  await s.advance(751)
  expect(result()?.value?.accessToken).toBe('recovered-token')
  expect(result()?.value?.fromKeptReceipt).toBeUndefined()
  expect(s.calls).toEqual([0, 250, 750, 1_750, 2_750])
  expect(s.pending()).toEqual([])
  s.custody.transportLost()
  expect((await s.custody.authorize(identity)).fromKeptReceipt).toBe(true)
  expect(s.calls).toHaveLength(5)
})

test('cold receipt wait returns a typed unreachable error at the ten second bound', async () => {
  expect(VAULT_RECEIPT_WAIT_MS).toBe(10_000)
  const s = scenario()
  const result = observed(s.custody.authorize(identity))
  await s.advance(9_999)
  expect(result()).toBeUndefined()
  await s.advance(1)
  expect(result()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  const calls = s.calls.length
  await s.advance(2_000)
  expect(s.calls).toHaveLength(calls)
})

test('cold receipt wait stops immediately on a vault refusal', async () => {
  const s = scenario()
  const refusal = new ClaustrumCredentialError(
    'grant_denied',
    'permanent',
    'gone',
  )
  const result = observed(s.custody.authorize(identity))
  await s.advance(250)
  s.setGet(async () => {
    throw refusal
  })
  await s.advance(500)
  expect(result()?.error).toBe(refusal)
  expect(s.calls).toEqual([0, 250, 750])
  expect(s.pending()).toEqual([])
})

test('cold receipt wait retains the sanitized transport error class and code', async () => {
  const s = scenario()
  s.setGet(async () => {
    throw Object.assign(new Error('private transport detail'), {
      code: 'ECONNREFUSED',
    })
  })
  const result = observed(s.custody.authorize(identity))
  await s.advance(10_000)
  expect(result()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  expect(result()?.error).toMatchObject({ kind: 'unavailable' })
  expect(String(result()?.error)).not.toContain('private transport detail')
})

test('usable kept receipt serves immediately without a request wait', async () => {
  const s = scenario()
  s.setGet(async () => s.answer())
  await s.custody.authorize(identity)
  s.setGet(async () => {
    throw s.unavailable
  })
  const kept = await s.custody.authorize(identity)
  expect(kept.fromKeptReceipt).toBe(true)
  expect(s.now()).toBe(0)
  expect(s.calls).toEqual([0, 0])
  expect(s.pending()).toEqual([2_000])
})

test('expired kept receipt receives the same bounded wait as a cold account', async () => {
  const s = scenario()
  s.setGet(async () => s.answer())
  await s.custody.authorize(identity)
  await s.advance(3_540_000)
  s.setGet(async () => {
    throw s.unavailable
  })
  const result = observed(s.custody.authorize(identity))
  await s.advance(250)
  expect(result()).toBeUndefined()
  s.setGet(async () => s.answer())
  await s.advance(500)
  expect(result()?.value?.fromKeptReceipt).toBeUndefined()
  expect(result()?.value?.accessToken).toBe('recovered-token')
})

test('an old outage uses one bounded read rather than a backoff loop', async () => {
  expect(VAULT_YOUNG_OUTAGE_MS).toBe(60_000)
  const s = scenario()
  s.custody.transportLost()
  await s.advance(60_000)
  s.setGet(() => new Promise(() => {}))
  const result = observed(s.custody.authorize(identity))
  await s.advance(9_999)
  expect(result()).toBeUndefined()
  await s.advance(1)
  expect(result()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  expect(s.calls).toEqual([60_000])
})

test('abort during receipt backoff clears request timers promptly', async () => {
  const s = scenario()
  const abort = new AbortController()
  const result = observed(s.custody.authorize(identity, abort.signal))
  await s.advance(100)
  const reason = new Error('caller cancelled')
  abort.abort(reason)
  await flush()
  expect(result()?.error).toBe(reason)
  expect(s.pending()).toEqual([1_900]) // Only the existing idle discovery probe remains.
  await s.advance(1_000)
  expect(s.calls).toEqual([0])
  s.custody.close()
  expect(s.pending()).toEqual([])
})

test('an aborted outage attempt releases its slot without starting a rest', async () => {
  const s = scenario()
  const abort = new AbortController()
  const first = observed(s.custody.authorize(identity, abort.signal))
  await s.advance(100)
  const second = observed(s.custody.authorize(identity))
  await flush()
  expect(second()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  abort.abort('cancel first')
  await flush()
  expect(first()?.error).toBe('cancel first')
  s.setGet(async () => s.answer())
  const third = observed(s.custody.authorize(identity))
  await s.advance(250)
  expect(third()?.value?.accessToken).toBe('recovered-token')
  expect(s.calls).toEqual([0, 350])
})

test('later authorizes neither join a recovery wait nor read into its rest', async () => {
  const s = scenario()
  const first = observed(s.custody.authorize(identity))
  await s.advance(100)
  const second = observed(s.custody.authorize(identity))
  await flush()
  expect(s.calls).toEqual([0])
  expect(second()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  expect(first()).toBeUndefined()
  await s.advance(9_900)
  expect(first()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  const calls = [...s.calls]
  const third = observed(s.custody.authorize(other))
  await s.advance(0)
  expect(third()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  expect(s.calls).toEqual(calls)
})

test('abort during a stalled recovery read releases the single flight', async () => {
  const s = scenario()
  const abort = new AbortController()
  const result = observed(s.custody.authorize(identity, abort.signal))
  await s.advance(100)
  s.setGet(() => new Promise(() => {}))
  await s.advance(150)
  abort.abort('cancel stalled probe')
  await flush()
  expect(result()?.error).toBe('cancel stalled probe')
  expect(s.pending()).toEqual([1_750])
  s.setGet(async () => s.answer())
  const restarted = observed(s.custody.authorize(identity))
  await s.advance(250)
  expect(restarted()?.value?.accessToken).toBe('recovered-token')
  expect(s.pending()).toEqual([])
})

for (const stop of ['close', 'dispose'] as const) {
  test(`${stop} ends a receipt wait and clears every timer`, async () => {
    const s = scenario()
    const result = observed(s.custody.authorize(identity))
    await s.advance(100)
    await s.custody[stop]()
    await flush()
    expect(result()?.error).toMatchObject({ kind: 'closed' })
    expect(s.pending()).toEqual([])
    await s.advance(20_000)
    expect(s.calls).toEqual([0])
  })
}

test('receipt wait deadline also bounds a stalled recovery read', async () => {
  const s = scenario()
  const result = observed(s.custody.authorize(identity))
  await s.advance(100)
  s.setGet(() => new Promise(() => {}))
  await s.advance(9_899)
  expect(result()).toBeUndefined()
  await s.advance(1)
  expect(result()?.error).toBeInstanceOf(ClaustrumUnreachableError)
  expect(s.calls).toEqual([0, 250])
  s.custody.close()
  expect(s.pending()).toEqual([])
})
