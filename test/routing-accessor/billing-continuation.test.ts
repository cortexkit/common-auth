import { afterEach, expect, mock, test } from 'bun:test'
import {
  askRouting,
  askRoutingUntilCapacity,
  canContinueBilling,
  reportRouting,
} from '../../src/routing-accessor/index.js'

const symbol = Symbol.for('cortexkit.routing')
const original = Object.getOwnPropertyDescriptor(globalThis, symbol)

function install(value: unknown): void {
  Object.defineProperty(globalThis, symbol, { configurable: true, value })
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, symbol)
  if (original) Object.defineProperty(globalThis, symbol, original)
})

const a = { accountId: 'a', credentialId: 'key-a' }
const b = { accountId: 'b', credentialId: 'key-b' }
const c = { accountId: 'c', credentialId: 'key-c' }
const ask = {
  sessionId: 'session',
  provider: 'openrouter',
  modelId: 'example',
  step: 'main',
  refusals: true,
  candidates: [a],
  requestId: 'request-a',
} as const
const proof = {
  ...a,
  limitWindow: 'billing_exhausted',
  admissionId: 'original',
  attemptId: 'bill-a',
  status: 402,
  providerCode: 'openrouter_credits',
  startedAtMs: 1_798_000_000_000,
  observedAtMs: 1_798_000_000_041,
  uncharged: true,
  beforeOutput: true,
} as const
const continuation = {
  ...ask,
  mode: 'continue',
  requestId: 'request-b',
  after: 'request-a',
  exhausted: proof,
  candidates: [b],
} as const
const firstChoice = {
  account_id: 'a',
  credential_id: 'key-a',
  admission_id: 'original',
  account_continue_billing: true,
}
const continuedChoice = {
  ...firstChoice,
  account_id: 'b',
  credential_id: 'key-b',
  continued_from: 'original',
  provider: 'openrouter',
  modelId: 'example',
}
const firstQuestion = {
  provider: 'openrouter',
  modelId: 'example',
  request_id: 'request-a',
  step: 'main',
  refusals: true,
  candidates: {
    view_digest:
      'd978d447c478ded0efea0b5234ec10c04b6fa0d6721743f709f220e3c0860db9',
    accounts: [{ account_id: 'a', credential_id: 'key-a' }],
  },
}
const continueQuestion = {
  provider: 'openrouter',
  modelId: 'example',
  mode: 'continue',
  request_id: 'request-b',
  after: 'request-a',
  exhausted: {
    limit_window: 'billing_exhausted',
    admission_id: 'original',
    attempt_id: 'bill-a',
    account: 'a',
    credential_id: 'key-a',
    status: 402,
    provider_code: 'openrouter_credits',
    started_at_ms: 1_798_000_000_000,
    observed_at_ms: 1_798_000_000_041,
    uncharged: true,
    before_output: true,
  },
  step: 'main',
  refusals: true,
  account_continue_billing: true,
  candidates: {
    view_digest:
      '332250dec7207dc835b9f0f026a2e207e9b5fb79526d07451a6b2fa6790ad5cd',
    accounts: [{ account_id: 'b', credential_id: 'key-b' }],
  },
}

function capture(answers: unknown[]) {
  const accountFor = mock(async (_question: unknown, _options: unknown) =>
    answers.shift(),
  )
  install(() => ({ accountFor, account_continue_billing: true }))
  return accountFor
}

test('opts in on the first question and sends a billing proof on continuation', async () => {
  const accountFor = capture([firstChoice, continuedChoice])
  expect(canContinueBilling(ask.sessionId)).toBe(true)
  const first = await askRouting({ ...ask, continueBilling: true })
  expect(first).toEqual({
    candidate: a,
    admissionId: 'original',
    continueBilling: true,
  })
  const signal = new AbortController().signal
  expect(
    await askRouting({ ...continuation, deadlineMs: 600, signal }),
  ).toEqual({
    candidate: b,
    admissionId: 'original',
    requestId: 'request-b',
    continueBilling: true,
  })

  expect(accountFor.mock.calls).toStrictEqual([
    [
      { ...firstQuestion, account_continue_billing: true },
      { deadlineMs: 1500 },
    ],
    [continueQuestion, { deadlineMs: 600, signal }],
  ])
})

test('omitting the ordinary opt-in leaves the wire and selection unchanged', async () => {
  const accountFor = capture([firstChoice, firstChoice])
  expect(await askRouting(ask)).toStrictEqual({
    candidate: a,
    admissionId: 'original',
  })
  expect(await askRouting({ ...ask, continueBilling: false })).toStrictEqual({
    candidate: a,
    admissionId: 'original',
  })
  const expected = JSON.stringify(firstQuestion)
  expect(
    accountFor.mock.calls.map(([question]) => JSON.stringify(question)),
  ).toEqual([expected, expected])
})

test.each([undefined, null, false, 1, 'true', () => true])(
  'an unsupported handle (%p) sees only the unchanged ordinary question',
  async (capability) => {
    const accountFor = mock(async (_question: unknown) => firstChoice)
    install(() => ({ accountFor, account_continue_billing: capability }))
    expect(canContinueBilling(ask.sessionId)).toBe(false)
    expect(await askRouting({ ...ask, continueBilling: true })).toStrictEqual({
      candidate: a,
      admissionId: 'original',
    })
    expect(await askRouting(continuation)).toBeUndefined()
    expect(await askRoutingUntilCapacity(continuation, {})).toBeUndefined()
    expect(
      accountFor.mock.calls.map(([question]) => JSON.stringify(question)),
    ).toEqual([JSON.stringify(firstQuestion)])
  },
)

test('a throwing capability getter does not break an ordinary ask or allow continuation', async () => {
  const accountFor = mock(
    async (_question: unknown, _options: unknown) => firstChoice,
  )
  install(() => ({
    accountFor,
    get account_continue_billing() {
      throw new Error('unreadable capability')
    },
  }))
  expect(canContinueBilling(ask.sessionId)).toBe(false)
  expect(await askRouting({ ...ask, continueBilling: true })).toEqual({
    candidate: a,
    admissionId: 'original',
  })
  expect(await askRouting(continuation)).toBeUndefined()
  expect(accountFor.mock.calls).toStrictEqual([
    [firstQuestion, { deadlineMs: 1500 }],
  ])
})

test('a missing or throwing routing accessor has no capability', () => {
  install(undefined)
  expect(canContinueBilling(ask.sessionId)).toBe(false)
  install(() => {
    throw new Error('unavailable bridge')
  })
  expect(canContinueBilling(ask.sessionId)).toBe(false)
})

test.each([
  ['missing admission', { admission_id: undefined }],
  ['invalid admission', { admission_id: 'x'.repeat(129) }],
  ['missing mark', { account_continue_billing: undefined }],
  ['non-boolean mark', { account_continue_billing: 'true' }],
])(
  'an ordinary selection with %s does not promise continuation',
  async (_label, patch) => {
    capture([{ ...firstChoice, ...patch }])
    const answer = await askRouting({ ...ask, continueBilling: true })
    expect(answer).toMatchObject({ candidate: a })
    expect(answer).not.toHaveProperty('continueBilling')
  },
)

test.each([
  ['missing admission', { admissionId: undefined }],
  ['invalid admission', { admissionId: 'x'.repeat(129) }],
  ['missing bill', { attemptId: undefined }],
  ['invalid bill', { attemptId: 'bill\na' }],
  ['missing status', { status: undefined }],
  ['success status', { status: 200 }],
  ['server fault', { status: 503 }],
  ['fractional status', { status: 402.5 }],
  ['invalid provider code', { providerCode: 'not a code' }],
  ['missing start time', { startedAtMs: undefined }],
  ['start after observation', { startedAtMs: proof.observedAtMs + 1 }],
  ['invalid observation time', { observedAtMs: NaN }],
  ['invalid account', { accountId: '' }],
  ['invalid credential', { credentialId: 'key\na' }],
  ['charged attempt', { uncharged: false }],
  ['attempt with output', { beforeOutput: false }],
  ['quota pool', { pool: 'scoped' }],
  ['quota reset', { resetsAtMs: proof.observedAtMs }],
  ['quota retry time', { retryAfterS: 1 }],
])('a proof with %s sends no question', async (_label, patch) => {
  const accountFor = capture([continuedChoice])
  expect(
    await askRouting({
      ...continuation,
      exhausted: { ...proof, ...patch },
    } as typeof continuation),
  ).toBeUndefined()
  expect(accountFor).not.toHaveBeenCalled()
})

test.each([undefined, '', 'request\na', 'request-b'])(
  'a billing continuation with invalid after %p sends no question',
  async (after) => {
    const accountFor = capture([continuedChoice])
    expect(await askRouting({ ...continuation, after })).toBeUndefined()
    expect(accountFor).not.toHaveBeenCalled()
  },
)

test.each([
  ['missing admission', { admission_id: undefined }],
  ['different admission', { admission_id: 'stale' }],
  ['missing confirmation', { continued_from: undefined }],
  ['different confirmation', { continued_from: 'stale' }],
  ['outside the candidate view', { account_id: 'c', credential_id: 'key-c' }],
  ['refused account', { account_id: 'a' }],
  ['refused credential', { credential_id: 'key-a' }],
  [
    'credential filtered from the view',
    { account_id: 'd', credential_id: 'key\nd' },
  ],
  ['missing credential', { credential_id: undefined }],
  ['different provider', { provider: 'openai' }],
  ['different model ID', { modelId: 'other' }],
  ['different model', { model: 'other' }],
])(
  'a continuation answer with %s cannot select a key',
  async (_label, patch) => {
    capture([{ ...continuedChoice, ...patch }])
    const candidates = [
      b,
      { ...b, accountId: a.accountId },
      { ...b, credentialId: a.credentialId },
      { accountId: 'd', credentialId: 'key\nd' },
    ]
    expect(await askRouting({ ...continuation, candidates })).toBeUndefined()
  },
)

test('a missing answer on the first continue ask stops without waiting', async () => {
  const accountFor = capture([null])
  const sleep = mock(async () => {})
  expect(await askRoutingUntilCapacity(continuation, { sleep })).toBeUndefined()
  expect(sleep).not.toHaveBeenCalled()
  expect(accountFor).toHaveBeenCalledTimes(1)
})

const capacityRefusal = {
  refused: {
    code: 'concurrency_full',
    resets_at_ms: 2_000,
    reason: 'saved_reset',
  },
}

test('the next empty key uses the actual selecting question and the original admission', async () => {
  const accountFor = capture([
    capacityRefusal,
    continuedChoice,
    {
      ...continuedChoice,
      account_id: 'c',
      credential_id: 'key-c',
      account_continue_billing: false,
    },
  ])
  const first = await askRoutingUntilCapacity(continuation, {
    sleep: async () => {},
  })
  if (!first || 'refused' in first)
    throw new Error('expected a continued selection')
  expect(first).toEqual({
    candidate: b,
    admissionId: 'original',
    requestId: expect.any(String),
    continueBilling: true,
  })
  expect(first.requestId).not.toBe(continuation.requestId)

  expect(
    await askRouting({
      ...continuation,
      requestId: 'request-c',
      after: first.requestId,
      candidates: [c],
      exhausted: {
        ...proof,
        ...first.candidate,
        admissionId: first.admissionId ?? '',
        status: 429,
      },
    }),
  ).toEqual({ candidate: c, admissionId: 'original', requestId: 'request-c' })

  const [initial, recheck, next] = accountFor.mock.calls.map(
    ([question]) => question,
  )
  expect(initial).toStrictEqual({
    ...continueQuestion,
    waits_for_capacity: true,
  })
  expect(recheck).toStrictEqual({
    ...continueQuestion,
    request_id: first.requestId,
    waits_for_capacity: true,
  })
  expect(next).toMatchObject({
    request_id: 'request-c',
    after: first.requestId,
    exhausted: {
      ...continueQuestion.exhausted,
      account: 'b',
      credential_id: 'key-b',
      status: 429,
    },
    candidates: { accounts: [{ account_id: 'c', credential_id: 'key-c' }] },
  })
})

test('capacity rechecks use new ids but a lost answer repeats the identical question', async () => {
  const finalRefusal = {
    refused: {
      code: 'account_selection_refused',
      routing_code: 'account_selection_unavailable',
      retry_after_secs: 5,
    },
  }
  const accountFor = capture([
    capacityRefusal,
    null,
    capacityRefusal,
    finalRefusal,
  ])
  const sleep = mock(
    async (_ms: number, _signal: unknown, _details: unknown) => {},
  )
  const views = [[b, c], [c]]
  const currentCandidates = mock(() => views.shift() ?? [])
  expect(
    await askRoutingUntilCapacity(continuation, {
      now: () => 1_500,
      sleep,
      currentCandidates,
    }),
  ).toStrictEqual({
    refused: {
      code: 'account_selection_refused',
      routingCode: 'account_selection_unavailable',
      retryAfterSecs: 5,
    },
  })
  const questions = accountFor.mock.calls.map(
    ([question]) => question as { request_id: string },
  )
  const [initial, recheck, lost, last] = questions
  expect(questions).toHaveLength(4)
  expect(
    new Set([initial?.request_id, recheck?.request_id, last?.request_id]).size,
  ).toBe(3)
  expect(recheck).toMatchObject({
    after: 'request-a',
    exhausted: continueQuestion.exhausted,
    candidates: {
      accounts: [
        { account_id: 'b', credential_id: 'key-b' },
        { account_id: 'c', credential_id: 'key-c' },
      ],
    },
  })
  expect(JSON.stringify(lost)).toBe(JSON.stringify(recheck))
  expect(last).toMatchObject({
    after: 'request-a',
    exhausted: continueQuestion.exhausted,
    candidates: { accounts: [{ account_id: 'c', credential_id: 'key-c' }] },
  })
  expect(currentCandidates).toHaveBeenCalledTimes(2)
  expect(sleep.mock.calls).toStrictEqual([
    [500, undefined, { reason: 'capacity', cause: 'saved_reset' }],
    [1_000, undefined, { reason: 'no_answer' }],
    [500, undefined, { reason: 'capacity', cause: 'saved_reset' }],
  ])
})

test('a handle that loses the capability during a wait is not called again', async () => {
  const accountFor = capture([capacityRefusal])
  expect(
    await askRoutingUntilCapacity(continuation, {
      sleep: async () => install(() => ({ accountFor })),
    }),
  ).toBeUndefined()
  expect(accountFor).toHaveBeenCalledTimes(1)
})

test('abort during a capacity wait ends the continuation without rechecking', async () => {
  const accountFor = capture([capacityRefusal])
  const controller = new AbortController()
  const reason = new Error('cancelled')
  const currentCandidates = mock(() => [b])
  const sleep = mock(async () => controller.abort(reason))
  await expect(
    askRoutingUntilCapacity(continuation, {
      signal: controller.signal,
      sleep,
      currentCandidates,
    }),
  ).rejects.toBe(reason)
  expect(sleep).toHaveBeenCalledTimes(1)
  expect(currentCandidates).not.toHaveBeenCalled()
  expect(accountFor).toHaveBeenCalledTimes(1)
})

test('only a capable runner sees that a billed attempt met an empty balance', () => {
  const bill = {
    sessionId: ask.sessionId,
    kind: 'billing',
    attemptId: 'bill-a',
    requestKind: 'primary',
    credentialId: a.credentialId,
    provider: ask.provider,
    model: ask.modelId,
    outcome: 'failed',
    status: 402,
  } as const
  const reported = (handle: object) => {
    const report = mock((_payload: unknown) => {})
    install(() => ({ ...handle, report }))
    reportRouting({ ...bill, billingExhausted: true })
    reportRouting(bill)
    return report.mock.calls.map(([payload]) => payload)
  }
  const [marked, plain] = reported({ account_continue_billing: true })
  expect(marked).toEqual({ ...(plain as object), billing_exhausted: true })
  expect(reported({})).toEqual([plain, plain])
})
