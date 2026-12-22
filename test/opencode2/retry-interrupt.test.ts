import { expect, mock, test } from 'bun:test'
import type { SessionRetryDecision } from '@opencode/plugin/promise/session'
import {
  type ChooseAccountInput,
  type ChooseAccountResult,
  type HostError,
  installOpenCode2Auth,
  type LimitSignal,
  type OpenCode2AuthAdapter,
  type OpenCode2AuthEvents,
  type SameAccountRetryInput,
  type SameAccountRetryResult,
} from '../../src/opencode2/index.js'
import {
  fakeAdapter,
  fakeHost,
  scopeFor,
  sse,
  type TestQuota,
} from './fake-host.js'

// Each test stops the run while the retry hook waits on a promise the test
// controls, so the interrupt always lands at the await the test names.

const sessionID = scopeFor().sessionID
const hostDecision = { retry: true, delay: 37 } satisfies SessionRetryDecision
const cutRead = {
  type: 'provider.transport',
  message: 'Connection lost',
} satisfies HostError
const rateLimit = {
  type: 'provider.rate-limit',
  message: 'Too many requests',
  status: 429,
} satisfies HostError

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

async function setup() {
  const host = fakeHost()
  const { adapter: base, plan } = fakeAdapter()
  const recover = mock(
    async (
      input: SameAccountRetryInput,
    ): Promise<SameAccountRetryResult | undefined> => ({
      accountId: input.accountId,
    }),
  )
  const chooseAccount = mock(
    async (input: ChooseAccountInput): Promise<ChooseAccountResult> =>
      base.chooseAccount(input),
  )
  const limitFromError = mock((): LimitSignal | undefined => undefined)
  const dropRecovery = mock(
    async (_input: SameAccountRetryInput & SameAccountRetryResult) => {},
  )
  const dropChoice = mock(
    async (_input: ChooseAccountInput & { accountId: string }) => {},
  )
  const adapter: OpenCode2AuthAdapter<TestQuota, unknown, ChooseAccountResult> =
    {
      ...base,
      chooseAccount,
      limitFromError,
      retrySameAccount: recover,
      dropSameAccountRetry: dropRecovery,
      dropChoice,
    }
  const info = mock((_message: string, _data?: unknown) => {})
  const auth = await installOpenCode2Auth(host.ctx, adapter, {
    hostRetryLimit: 4,
    logger: { warn() {}, info },
  })
  const retries: OpenCode2AuthEvents<unknown>['retry'][] = []
  auth.on('retry', (event) => {
    retries.push(event)
  })
  const send = async () => {
    const model = await host.fire('model.request', {
      ...scopeFor(),
      headers: {},
    })
    const { request } = await host.fire('http.request', {
      ...scopeFor(),
      request: new Request('https://provider.invalid/response', {
        headers: model.headers,
      }),
    })
    return { request, account: request.headers.get('x-account') }
  }
  const refuse = (request: Request) =>
    host.fire('http.response', {
      ...scopeFor(),
      request,
      response: new Response(null, { status: 429 }),
    })
  const cutAfterOutput = async (request: Request) => {
    let fail!: () => void
    const { response } = await host.fire('http.response', {
      ...scopeFor(),
      request,
      response: new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(sse([{ type: 'delta' }])),
            )
            fail = () => controller.error(new Error('ECONNRESET'))
          },
        }),
      ),
    })
    const reader = response.body!.getReader()
    expect((await reader.read()).done).toBe(false)
    fail()
    await expect(reader.read()).rejects.toThrow('ECONNRESET')
  }
  const retry = (error: HostError, attempt = 1) =>
    host.fire('retry', {
      ...scopeFor(),
      attempt,
      decision: hostDecision as SessionRetryDecision,
      error,
    })
  const interrupt = (session = sessionID) =>
    host.publish('session.execution.interrupted', {
      sessionID: session,
      reason: 'user',
    })
  const retryChoices = () =>
    chooseAccount.mock.calls.filter(([input]) => input.phase === 'retry')
  /** A is at its limit: only a fresh choice reaches B, and it knows of no retry. */
  const expectFreshPrompt = async () => {
    plan.limited.add('A')
    plan.next = 'B'
    const before = chooseAccount.mock.calls.length
    expect((await send()).account).toBe('B')
    expect(chooseAccount).toHaveBeenCalledTimes(before + 1)
    const input = chooseAccount.mock.calls.at(-1)?.[0]
    expect(input?.phase).toBe('request')
    expect(input?.rerouteFrom).toBeUndefined()
    expect(input?.excluded).toBeUndefined()
    expect(input?.wake).toBeUndefined()
  }
  const expectNoRetryDecided = () => {
    expect(retries).toEqual([])
    expect(
      info.mock.calls.filter(([message]) => message.includes('retry decision')),
    ).toEqual([])
  }
  return {
    host,
    auth,
    plan,
    recover,
    chooseAccount,
    limitFromError,
    dropRecovery,
    dropChoice,
    retries,
    send,
    refuse,
    cutAfterOutput,
    retry,
    interrupt,
    retryChoices,
    expectFreshPrompt,
    expectNoRetryDecided,
    async [Symbol.asyncDispose]() {
      await auth.dispose()
    },
  }
}

test('an interrupt during a same-account recovery releases it and frees the next prompt', async () => {
  await using t = await setup()
  const first = await t.send()
  expect(first.account).toBe('A')
  await t.cutAfterOutput(first.request)
  const recovery = gate()
  t.recover.mockImplementationOnce(async (input) => {
    await recovery.wait()
    return { accountId: input.accountId }
  })

  const retrying = t.retry(cutRead)
  await recovery.entered
  await t.interrupt()
  recovery.resume()

  const { decision } = await retrying
  await t.expectFreshPrompt()
  expect(decision).toEqual({ retry: false })
  expect(t.dropRecovery.mock.calls).toEqual([
    [{ ...t.recover.mock.calls[0]![0], accountId: 'A' }],
  ])
  expect(t.retryChoices()).toEqual([])
  expect(t.dropChoice).not.toHaveBeenCalled()
  t.expectNoRetryDecided()
})

for (const result of ['declined', 'recovered'] as const) {
  test(`an interrupt during a pre-output recovery (${result}) records the limit but chooses no other account`, async () => {
    await using t = await setup()
    const limits: LimitSignal[] = []
    t.auth.on('limit', (event) => {
      limits.push(event.limit)
    })
    t.limitFromError.mockReturnValue({ reason: 'usage' })
    await t.send()
    const recovery = gate()
    t.recover.mockImplementationOnce(async (input) => {
      await recovery.wait()
      return result === 'recovered' ? { accountId: input.accountId } : undefined
    })

    const retrying = t.retry(rateLimit)
    await recovery.entered
    await t.interrupt()
    recovery.resume()

    expect((await retrying).decision).toEqual({ retry: false })
    expect(limits).toEqual([{ reason: 'usage' }])
    expect(t.retryChoices()).toEqual([])
    expect(t.dropRecovery).toHaveBeenCalledTimes(result === 'recovered' ? 1 : 0)
    t.expectNoRetryDecided()
    await t.expectFreshPrompt()
  })
}

for (const [name, choice, released] of [
  ['another account', 'B', ['B']],
  ['a hold', { hold: { delayMs: 25 } }, ['A']],
  ['a targeted hold', { hold: { delayMs: 25, target: 1 } }, ['A']],
  ['a wait', { waitThenReselect: { delayMs: 25 } }, []],
] as const) {
  test(`an interrupt while the retry chooses ${name} releases the choice`, async () => {
    await using t = await setup()
    t.recover.mockResolvedValue(undefined)
    await t.refuse((await t.send()).request)
    const choosing = gate()
    t.chooseAccount.mockImplementationOnce(async () => {
      await choosing.wait()
      return choice
    })

    const retrying = t.retry(rateLimit)
    await choosing.entered
    await t.interrupt()
    choosing.resume()

    expect((await retrying).decision).toEqual({ retry: false })
    const [input] = t.retryChoices()[0]!
    const expected = released.map((accountId) => [{ ...input, accountId }])
    expect(t.dropChoice.mock.calls).toEqual(expected as never)
    t.expectNoRetryDecided()
    await t.expectFreshPrompt()
    expect(t.dropChoice).toHaveBeenCalledTimes(released.length)
  })
}

test('an interrupt while an unused choice is released leaves no retry behind', async () => {
  await using t = await setup()
  t.recover.mockResolvedValue(undefined)
  await t.refuse((await t.send()).request)
  const dropping = gate()
  t.dropChoice.mockImplementationOnce(dropping.wait)

  // Past the host's retry limit, the hook gives its choice of B back.
  const retrying = t.retry(rateLimit, 6)
  await dropping.entered
  await t.interrupt()
  dropping.resume()

  expect((await retrying).decision).toEqual({ retry: false })
  t.expectNoRetryDecided()
  await t.expectFreshPrompt()
  expect(t.dropChoice).toHaveBeenCalledTimes(1)
})

/**
 * Leaves the first of two concurrent requests with a queued retry on B. The
 * second request's retry then has to release it before queueing its own.
 */
async function withQueuedRetry(t: Awaited<ReturnType<typeof setup>>) {
  const first = await t.send()
  const second = await t.send()
  await t.refuse(first.request)
  t.recover.mockResolvedValueOnce(undefined)
  expect((await t.retry(rateLimit)).decision).toEqual({ retry: true, delay: 0 })
  expect(t.retries.splice(0).map((event) => event.reason)).toEqual(['reroute'])
  return second.request
}

test('an interrupt between a finished recovery and its queue insertion releases both retries once', async () => {
  await using t = await setup()
  await t.cutAfterOutput(await withQueuedRetry(t))
  const dropping = gate()
  t.dropChoice.mockImplementationOnce(dropping.wait)

  const retrying = t.retry(cutRead)
  await dropping.entered
  expect(t.recover).toHaveBeenCalledTimes(2)
  await t.interrupt()
  dropping.resume()

  expect((await retrying).decision).toEqual({ retry: false })
  expect(t.retries).toEqual([])
  expect(t.dropRecovery).toHaveBeenCalledTimes(1)
  await t.expectFreshPrompt()
  expect(t.dropRecovery).toHaveBeenCalledTimes(1)
  expect(t.dropChoice).toHaveBeenCalledTimes(1)
})

test('an interrupt while an older retry is released asks for no other account', async () => {
  await using t = await setup()
  await t.refuse(await withQueuedRetry(t))
  t.recover.mockResolvedValueOnce(undefined)
  const dropping = gate()
  t.dropChoice.mockImplementationOnce(dropping.wait)

  const retrying = t.retry(rateLimit)
  await dropping.entered
  await t.interrupt()
  dropping.resume()

  expect((await retrying).decision).toEqual({ retry: false })
  expect(t.retries).toEqual([])
  expect(t.retryChoices()).toHaveLength(1)
  await t.expectFreshPrompt()
  expect(t.dropChoice).toHaveBeenCalledTimes(1)
})

test('an interrupted retry that resumes late leaves the next run’s own retry alone', async () => {
  await using t = await setup()
  const delivery = gate()
  t.auth.on('limit', delivery.wait)
  await t.refuse((await t.send()).request)

  // The first run is stopped while its hook still waits for limit listeners.
  const stopped = t.retry(rateLimit)
  await delivery.entered
  await t.interrupt()

  t.plan.next = 'B'
  const next = await t.send()
  expect(next.account).toBe('B')
  await t.cutAfterOutput(next.request)
  expect((await t.retry(cutRead)).decision).toEqual(hostDecision)
  expect(t.retries.map((event) => event.reason)).toEqual([
    'continue-same-account',
  ])

  delivery.resume()
  expect((await stopped).decision).toEqual({ retry: false })
  expect(t.recover).toHaveBeenCalledTimes(1)
  expect(t.retryChoices()).toEqual([])
  expect(t.dropRecovery).not.toHaveBeenCalled()

  t.plan.next = 'A'
  expect((await t.send()).account).toBe('B')
})

test('an interrupt before the hook starts does not cancel the new run’s retry', async () => {
  await using t = await setup()
  await t.send()
  await t.interrupt()
  const next = await t.send()
  await t.cutAfterOutput(next.request)
  expect((await t.retry(cutRead)).decision).toEqual(hostDecision)
  expect(t.retries.at(-1)?.reason).toBe('continue-same-account')
  t.plan.next = 'B'
  expect((await t.send()).account).toBe('A')
  expect(t.dropRecovery).not.toHaveBeenCalled()
})

for (const [name, type, data] of [
  [
    'another session’s interrupt',
    'session.execution.interrupted',
    { sessionID: 'ses_other', reason: 'user' },
  ],
  [
    'a shutdown',
    'session.execution.interrupted',
    { sessionID, reason: 'shutdown' },
  ],
  ['a success', 'session.execution.succeeded', { sessionID }],
  ['a failure', 'session.execution.failed', { sessionID }],
] as const) {
  test(`${name} during a recovery changes nothing`, async () => {
    await using t = await setup()
    await t.cutAfterOutput((await t.send()).request)
    const recovery = gate()
    t.recover.mockImplementationOnce(async (input) => {
      await recovery.wait()
      return { accountId: input.accountId }
    })
    const retrying = t.retry(cutRead)
    await recovery.entered
    await t.host.publish(type, data)
    recovery.resume()

    expect((await retrying).decision).toEqual(hostDecision)
    expect(t.retries.at(-1)?.reason).toBe('continue-same-account')
    t.plan.next = 'B'
    expect((await t.send()).account).toBe('A')
    expect(t.dropRecovery).not.toHaveBeenCalled()
  })
}
