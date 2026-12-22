import { afterEach, expect, mock, test } from 'bun:test'
import {
  type AskRoutingInput,
  askRouting,
  type ReportRoutingInput,
  reportRouting,
} from '../../src/routing-accessor/index.js'
import questionSample from '../fixtures/account-report-times-v1.1/1-question.json'
import servedSample from '../fixtures/account-report-times-v1.1/2-report-served.json'
import exhaustedSample from '../fixtures/account-report-times-v1.1/3-report-exhausted.json'
import continueSample from '../fixtures/account-report-times-v1.1/4-question-continue.json'
import lateServedSample from '../fixtures/account-report-times-v1.1/5-report-served-late.json'
import signedOutSample from '../fixtures/account-report-times-v1.1/6-question-continue-signed-out.json'

const symbol = Symbol.for('cortexkit.routing')
const original = Object.getOwnPropertyDescriptor(globalThis, symbol)
const account = { accountId: 'acct-example-a', credentialId: 'oauth:example-a' }
const question = {
  sessionId: 'session',
  provider: 'openai',
  modelId: 'gpt-example',
  candidates: [
    account,
    { accountId: 'acct-example-b', credentialId: 'oauth:example-b' },
  ],
}
const served = {
  ...account,
  sessionId: 'session',
  outcome: 'served',
  headers: {},
} as const
const exhausted = {
  ...account,
  sessionId: 'session',
  outcome: 'exhausted',
  window: '5h',
  resetsAt: 1_797_910_000_000,
} as const
const continuation = {
  ...question,
  mode: 'continue',
  requestId: 'req-2',
  exhausted: {
    ...account,
    limitWindow: 'five_hour',
    resetsAtMs: 1_797_910_000_000,
    observedAtMs: 1_797_900_061_000,
  },
} as const

function captureRouting() {
  const accountFor = mock((_question: unknown) => Promise.resolve(null))
  const report = mock((_report: unknown) => {})
  Object.defineProperty(globalThis, symbol, {
    configurable: true,
    value: () => ({ accountFor, report }),
  })
  return { accountFor, report }
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, symbol)
  if (original) Object.defineProperty(globalThis, symbol, original)
})

test('matches the Thalamus account report time samples', async () => {
  const { accountFor, report } = captureRouting()
  await askRouting({ ...question, requestId: 'req-1' })
  reportRouting({
    ...served,
    requestId: 'req-1',
    startedAtMs: 1_797_900_000_000,
  })
  reportRouting({
    ...exhausted,
    requestId: 'req-1',
    startedAtMs: 1_797_900_060_000,
    observedAtMs: 1_797_900_061_000,
  })
  await askRouting({
    ...continuation,
    after: 'req-1',
    exhausted: { ...continuation.exhausted, startedAtMs: 1_797_900_060_000 },
  })
  reportRouting({
    ...served,
    requestId: 'req-1',
    startedAtMs: 1_797_900_055_000,
  })

  await askRouting({
    ...continuation,
    requestId: 'req-3',
    after: 'req-2',
    exhausted: {
      accountId: 'acct-example-b',
      credentialId: 'oauth:example-b',
      limitWindow: 'signed_out',
      observedAtMs: 1_797_900_070_000,
    },
  })

  expect(accountFor.mock.calls.map(([payload]) => payload)).toMatchObject([
    questionSample,
    continueSample,
    signedOutSample,
  ])
  expect(report.mock.calls.map(([payload]) => payload)).toMatchObject([
    servedSample,
    exhaustedSample,
    lateServedSample,
  ])
})

test('preserves the existing payloads when the new fields are absent', async () => {
  const { accountFor, report } = captureRouting()
  reportRouting(exhausted)
  expect(JSON.stringify(report.mock.calls[0]?.[0])).toBe(
    '{"account_id":"acct-example-a","credential_id":"oauth:example-a","outcome":"exhausted","window":"5h","resets_at":1797910000000}',
  )
  await askRouting(continuation)
  expect(accountFor.mock.calls[0]?.[0]).toStrictEqual({
    provider: 'openai',
    modelId: 'gpt-example',
    mode: 'continue',
    request_id: 'req-2',
    exhausted: {
      account: 'acct-example-a',
      credential_id: 'oauth:example-a',
      limit_window: 'five_hour',
      observed_at_ms: 1_797_900_061_000,
      resets_at_ms: 1_797_910_000_000,
    },
    candidates: {
      view_digest: expect.any(String),
      accounts: questionSample.candidates.accounts,
    },
  })
})

test('forwards rounded request times for credential refusal, backoff and signed-out proof', async () => {
  const { accountFor, report } = captureRouting()
  const request = {
    ...account,
    sessionId: 'session',
    requestId: 'req-1',
    startedAtMs: 1_000.75,
  }
  reportRouting({
    ...request,
    outcome: 'credential_refused',
    providerCode: 'prepaid_balance_exhausted',
  })
  reportRouting({ ...request, kind: 'transient_backoff', retryAtMs: 10_000 })
  await askRouting({
    ...continuation,
    after: request.requestId,
    exhausted: {
      ...account,
      limitWindow: 'signed_out',
      startedAtMs: request.startedAtMs,
      observedAtMs: 2_000,
    },
  })
  const correlation = { request_id: 'req-1', started_at_ms: 1_001 }
  expect(report.mock.calls.map(([payload]) => payload)).toMatchObject([
    { outcome: 'credential_refused', ...correlation },
    { kind: 'transient_backoff', ...correlation },
  ])
  expect(accountFor.mock.calls[0]?.[0]).toMatchObject({
    after: 'req-1',
    exhausted: {
      limit_window: 'signed_out',
      started_at_ms: 1_001,
      observed_at_ms: 2_000,
    },
  })
})

test.each(['', 42, 'a'.repeat(129), 'req\n1'])(
  'drops only an invalid optional id: %p',
  async (id) => {
    const { accountFor, report } = captureRouting()
    reportRouting({
      ...exhausted,
      requestId: id,
      startedAtMs: 1_000,
      observedAtMs: 2_000.75,
    } as ReportRoutingInput)
    await askRouting({
      ...continuation,
      after: id,
      exhausted: { ...continuation.exhausted, startedAtMs: 1_000 },
    } as AskRoutingInput)

    expect(report.mock.calls[0]?.[0]).toMatchObject({
      outcome: 'exhausted',
      started_at_ms: 1_000,
      observed_at_ms: 2_001,
    })
    expect(report.mock.calls[0]?.[0]).not.toHaveProperty('request_id')
    expect(accountFor.mock.calls[0]?.[0]).toMatchObject({
      request_id: 'req-2',
      exhausted: { started_at_ms: 1_000 },
    })
    expect(accountFor.mock.calls[0]?.[0]).not.toHaveProperty('after')
  },
)

test.each([0, -1, NaN, Infinity, '1000', null])(
  'drops only an invalid optional time: %p',
  async (time) => {
    const { accountFor, report } = captureRouting()
    reportRouting({
      ...exhausted,
      requestId: 'req-1',
      startedAtMs: time,
      observedAtMs: 2_000,
    } as ReportRoutingInput)
    reportRouting({
      ...exhausted,
      requestId: 'req-1',
      startedAtMs: 1_000,
      observedAtMs: time,
    } as ReportRoutingInput)
    await askRouting({
      ...continuation,
      after: 'req-1',
      exhausted: { ...continuation.exhausted, startedAtMs: time },
    } as AskRoutingInput)

    expect(report.mock.calls.map(([payload]) => payload)).toMatchObject([
      { outcome: 'exhausted', request_id: 'req-1', observed_at_ms: 2_000 },
      { outcome: 'exhausted', request_id: 'req-1', started_at_ms: 1_000 },
    ])
    expect(report.mock.calls[0]?.[0]).not.toHaveProperty('started_at_ms')
    expect(report.mock.calls[1]?.[0]).not.toHaveProperty('observed_at_ms')
    expect(accountFor.mock.calls[0]?.[0]).toMatchObject({
      request_id: 'req-2',
      after: 'req-1',
      exhausted: { observed_at_ms: continuation.exhausted.observedAtMs },
    })
    expect(accountFor.mock.calls[0]?.[0]).not.toHaveProperty(
      'exhausted.started_at_ms',
    )
  },
)
