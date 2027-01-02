import { describe, expect, mock, test } from 'bun:test'
import type { SessionRetryDecision } from '@opencode/plugin/promise/session'
import {
  type ChooseAccountInput,
  installOpenCode2Auth,
  type OpenCode2AuthEvents,
  type SameAccountRetryInput,
  type SameAccountRetryResult,
} from '../../src/opencode2/index.js'
import { fakeAdapter, fakeHost, scopeFor, sse } from './fake-host.js'

// One session sends requests of several kinds side by side. A compaction runs
// under the main request's agent and usually its model; a title has its own
// agent and a small model. Adapter calls wait on gates the tests control.

type Kind = ReturnType<typeof scopeFor>['kind']

const sessionID = scopeFor().sessionID
const hostDecision = { retry: true, delay: 37 } satisfies SessionRetryDecision
const reroute = { retry: true, delay: 0 } satisfies SessionRetryDecision

const scope = (kind: Kind) =>
  kind === 'title'
    ? {
        ...scopeFor(kind),
        agent: 'title',
        model: { ...scopeFor().model, id: 'mock-small' },
      }
    : scopeFor(kind)

/** Holds a caller at `wait` until the test calls `resume`. */
function gate() {
  const entered = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  return {
    entered: entered.promise,
    resume: released.resolve,
    wait: () => {
      entered.resolve()
      return released.promise
    },
  }
}

/** Fails, rather than hanging, when all other work is done and `work` still waits. */
async function goesOn<T>(work: Promise<T>): Promise<T> {
  const waiting = Symbol('waiting')
  const idle = (async () => {
    for (let turn = 0; turn < 20; turn += 1)
      await new Promise<void>((resolve) => setImmediate(resolve))
    return waiting
  })()
  const first = await Promise.race([work, idle])
  if (first === waiting)
    throw new Error('still waiting behind another kind of request')
  return first as T
}

async function setup() {
  const host = fakeHost()
  const { adapter, plan } = fakeAdapter()
  /** What each kind's retry-phase choice waits for. */
  const choosing = new Map<Kind, ReturnType<typeof gate>>()
  /** Kinds that recover on their own account, and what that waits for. */
  const recovering = new Map<Kind, ReturnType<typeof gate>>()
  const chooseAccount = mock(async (input: ChooseAccountInput) => {
    if (input.phase === 'retry') await choosing.get(input.kind)?.wait()
    return adapter.chooseAccount(input)
  })
  const retrySameAccount = mock(
    async (
      input: SameAccountRetryInput,
    ): Promise<SameAccountRetryResult | undefined> => {
      const recovery = recovering.get(input.kind)
      await recovery?.wait()
      return recovery && { accountId: input.accountId }
    },
  )
  const dropChoice = mock(
    async (_input: ChooseAccountInput & { accountId: string }) => {},
  )
  const dropSameAccountRetry = mock(
    async (_input: SameAccountRetryInput & SameAccountRetryResult) => {},
  )
  const auth = await installOpenCode2Auth(host.ctx, {
    ...adapter,
    chooseAccount,
    retrySameAccount,
    dropChoice,
    dropSameAccountRetry,
  })
  const retries: OpenCode2AuthEvents<unknown>['retry'][] = []
  auth.on('retry', (event) => {
    retries.push(event)
  })
  const send = async (kind: Kind) => {
    const model = await host.fire('model.request', {
      ...scope(kind),
      headers: {},
    })
    const { request } = await host.fire('http.request', {
      ...scope(kind),
      request: new Request('https://provider.invalid/response', {
        headers: model.headers,
      }),
    })
    return { request, account: request.headers.get('x-account') }
  }
  const respond = async (kind: Kind, request: Request, status: number) => {
    const { response } = await host.fire('http.response', {
      ...scope(kind),
      request,
      response: new Response(status === 200 ? sse([{ type: 'delta' }]) : null, {
        status,
      }),
    })
    await response.text()
  }
  const retry = (kind: Kind, status = 429) => {
    const { kind: _notInTheRetryHook, ...failed } = scope(kind)
    return host.fire('retry', {
      ...failed,
      attempt: 1,
      decision: hostDecision as SessionRetryDecision,
      error: {
        type: status === 429 ? 'provider.rate-limit' : 'provider.unknown',
        message: 'refused',
        status,
      },
    })
  }
  const fail = async (kind: Kind, status = 429) =>
    respond(kind, (await send(kind)).request, status)
  const choices = (phase: ChooseAccountInput['phase'], kind: Kind) =>
    chooseAccount.mock.calls.filter(
      ([input]) => input.phase === phase && input.kind === kind,
    ).length
  return {
    host,
    auth,
    plan,
    choosing,
    recovering,
    chooseAccount,
    dropChoice,
    dropSameAccountRetry,
    retries,
    send,
    respond,
    fail,
    retry,
    choices,
    async [Symbol.asyncDispose]() {
      await auth.dispose()
    },
  }
}

describe('request kinds of one session', () => {
  test('a released choice carries the id of the call that made it', async () => {
    await using t = await setup()
    for (const kind of ['primary', 'title'] as const) {
      await t.fail(kind)
      expect((await t.retry(kind)).decision).toEqual(reroute)
    }
    const inputs = t.chooseAccount.mock.calls.map(([input]) => input)
    expect(new Set(inputs.map(({ choiceId }) => choiceId)).size).toBe(4)
    // The main task now asks with another model, so its kept choice goes back.
    await t.host.fire('model.request', {
      ...scope('primary'),
      model: { ...scope('primary').model, id: 'mock-other' },
      headers: {},
    })
    const made = inputs.find(
      ({ kind, phase }) => kind === 'primary' && phase === 'retry',
    )
    expect(made?.choiceId).toBeString()
    expect(t.dropChoice.mock.calls.map(([input]) => input.choiceId)).toEqual([
      made?.choiceId,
    ])
  })

  for (const [waiting, other] of [
    ['primary', 'title'],
    ['compaction', 'primary'],
  ] as const) {
    for (const wait of ['choosing', 'recovering'] as const) {
      test(`a ${other} request goes out and is answered while the ${waiting} retry waits (${wait})`, async () => {
        await using t = await setup()
        await t.fail(waiting)
        const held = gate()
        t[wait].set(waiting, held)
        const retrying = t.retry(waiting)
        await held.entered

        const next = await goesOn(t.send(other))
        expect(next.account).toBe('A')
        await goesOn(t.respond(other, next.request, 200))

        // The wait keeps its result: nothing chooses again for this kind.
        held.resume()
        expect((await retrying).decision).toEqual(reroute)
        const before = t.choices('request', waiting)
        expect((await t.send(waiting)).account).toBe(
          wait === 'choosing' ? 'B' : 'A',
        )
        expect(t.choices('request', waiting)).toBe(before)
        expect(t.dropChoice).not.toHaveBeenCalled()
        expect(t.dropSameAccountRetry).not.toHaveBeenCalled()
        expect(t.retries.map(({ kind, reason }) => [kind, reason])).toEqual([
          [waiting, wait === 'choosing' ? 'reroute' : 'same-account'],
        ])
      })
    }
  }

  // The compaction shares the main request's agent and model and leaves no
  // refusal behind, so only the main attempt's running hook call sets it apart.
  for (const [other, status, reason] of [
    ['title', 429, 'reroute'],
    ['compaction', 500, 'host-decides'],
  ] as const) {
    test(`a ${other} that fails while the main retry waits gets its own decision`, async () => {
      await using t = await setup()
      await t.fail('primary')
      const held = gate()
      t.choosing.set('primary', held)
      const retrying = t.retry('primary')
      await held.entered

      await goesOn(t.fail(other, status))
      const { decision } = await goesOn(t.retry(other, status))
      expect(decision).toEqual(reason === 'reroute' ? reroute : hostDecision)
      expect(t.retries.map((event) => [event.kind, event.reason])).toEqual([
        [other, reason],
      ])

      held.resume()
      expect((await retrying).decision).toEqual(reroute)
      expect(t.choices('retry', 'primary')).toBe(1)
      expect(t.dropChoice).not.toHaveBeenCalled()
      expect((await t.send('primary')).account).toBe('B')
      expect(t.choices('request', 'primary')).toBe(1)
    })
  }

  test('a refusal of generated text is not judged as the main request’s', async () => {
    await using t = await setup()
    await t.fail('primary', 500)
    await t.fail('generate')

    expect((await t.retry('primary', 500)).decision).toEqual(hostDecision)
    expect(t.retries.map((event) => [event.kind, event.reason])).toEqual([
      ['primary', 'host-decides'],
    ])
  })

  test('a compaction that fails beside an open main request is judged itself', async () => {
    await using t = await setup()
    await t.send('primary')
    await t.fail('compaction', 500)
    await t.retry('compaction', 500)
    expect(t.retries.map(({ kind }) => kind)).toEqual(['compaction'])
  })

  test('a cancelled compaction is not taken for the failed main request', async () => {
    await using t = await setup()
    const { request } = await t.send('compaction')
    const { response } = await t.host.fire('http.response', {
      ...scope('compaction'),
      request,
      response: new Response(sse([{ type: 'delta' }])),
    })
    await response.body?.cancel()
    await t.send('primary')
    await t.retry('primary', 500)
    expect(t.retries.map(({ kind }) => kind)).toEqual(['primary'])
  })

  test('generated text is judged when nothing else of its agent and model is held', async () => {
    await using t = await setup()
    await t.fail('generate')

    expect((await t.retry('generate')).decision).toEqual(reroute)
    expect(t.retries.map((event) => event.kind)).toEqual(['generate'])
  })

  test('a retry that fits no attempt changes nothing', async () => {
    await using t = await setup()
    await t.fail('primary')
    expect((await t.retry('primary')).decision).toEqual(reroute)

    expect((await t.retry('title')).decision).toBe(hostDecision)
    expect(t.retries).toHaveLength(1)
    expect(t.choices('retry', 'primary')).toBe(1)
    expect(t.dropChoice).not.toHaveBeenCalled()
    expect((await t.send('primary')).account).toBe('B')
    expect(t.choices('request', 'primary')).toBe(1)
  })

  for (const ending of ['a user stop', 'a deleted session'] as const) {
    const end = (host: ReturnType<typeof fakeHost>) =>
      ending === 'a user stop'
        ? host.publish('session.execution.interrupted', {
            sessionID,
            reason: 'user',
          })
        : host.publish('session.deleted', { sessionID })

    test(`${ending} during two waits ends both and releases each result once`, async () => {
      await using t = await setup()
      await t.fail('primary')
      const choice = gate()
      t.choosing.set('primary', choice)
      const main = t.retry('primary')
      await choice.entered
      await goesOn(t.fail('compaction'))
      const recovery = gate()
      t.recovering.set('compaction', recovery)
      const compaction = t.retry('compaction')
      await goesOn(recovery.entered)

      await end(t.host)
      choice.resume()
      recovery.resume()

      for (const result of await Promise.allSettled([main, compaction])) {
        if (ending === 'a user stop')
          expect(result).toMatchObject({
            value: { decision: { retry: false } },
          })
        else expect(result.status).toBe('rejected')
      }
      const released = (calls: [{ kind: Kind; accountId: string }][]) =>
        calls.map(([{ kind, accountId }]) => [kind, accountId])
      expect(released(t.dropChoice.mock.calls)).toEqual([['primary', 'B']])
      expect(released(t.dropSameAccountRetry.mock.calls)).toEqual([
        ['compaction', 'A'],
      ])
      expect(t.retries).toEqual([])

      // Nothing is left for the next prompt to inherit or release again.
      t.choosing.clear()
      await t.send('primary')
      await t.send('compaction')
      expect(t.dropChoice).toHaveBeenCalledTimes(1)
      expect(t.dropSameAccountRetry).toHaveBeenCalledTimes(1)
    })

    test(`${ending} releases a kept choice while another kind still waits`, async () => {
      await using t = await setup()
      await t.fail('primary')
      expect((await t.retry('primary')).decision).toEqual(reroute)
      await t.fail('compaction')
      const held = gate()
      t.choosing.set('compaction', held)
      const waiting = t.retry('compaction')
      await held.entered

      await end(t.host)
      expect(t.dropChoice.mock.calls.map(([input]) => input.kind)).toEqual([
        'primary',
      ])

      held.resume()
      await Promise.allSettled([waiting])
      expect(t.dropChoice.mock.calls.map(([input]) => input.kind)).toEqual([
        'primary',
        'compaction',
      ])
    })
  }
})
