import { afterEach, expect, mock, test } from 'bun:test'
import {
  askRouting,
  askRoutingUntilCapacity,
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

const candidate = { accountId: 'account-a', credentialId: 'credential-a' }
const ask = {
  sessionId: 'session-a',
  provider: 'openai',
  modelId: 'model-a',
  candidates: [candidate],
}
const choice = { account_id: 'account-a', credential_id: 'credential-a' }

test('asks for the paid mark only when the plugin repeats it', async () => {
  const accountFor = mock(async (_question: unknown) => choice)
  install(() => ({ accountFor }))

  await askRouting(ask)
  await askRouting({ ...ask, paidCredits: false })
  await askRouting({ ...ask, paidCredits: true })
  await askRouting({
    ...ask,
    paidCredits: true,
    mode: 'continue',
    requestId: 'question-b',
    exhausted: {
      ...candidate,
      limitWindow: 'five_hour',
      observedAtMs: 1_000,
    },
  })

  const sent = accountFor.mock.calls.map(([question]) => question)
  expect(sent[0]).not.toHaveProperty('paid_credits')
  expect(sent[1]).not.toHaveProperty('paid_credits')
  expect(sent[2]).toMatchObject({ paid_credits: true })
  expect(sent[3]).toMatchObject({ mode: 'continue', paid_credits: true })
})

test('keeps asking for the paid mark while it waits', async () => {
  const answers: unknown[] = [
    { refused: { code: 'concurrency_full', resets_at_ms: 1 } },
    { ...choice, paid_credits: true },
  ]
  const accountFor = mock(async (_question: unknown) => answers.shift())
  install(() => ({ accountFor }))

  expect(
    await askRoutingUntilCapacity(
      { ...ask, paidCredits: true },
      { sleep: async () => {} },
    ),
  ).toEqual({ candidate, paidCredits: true })
  expect(accountFor.mock.calls.map(([question]) => question)).toEqual([
    expect.objectContaining({ paid_credits: true }),
    expect.objectContaining({ paid_credits: true }),
  ])
})

test.each([undefined, false, 'true', 1, null])(
  'a selection marked %p is not paid',
  async (paid_credits) => {
    install(() => ({ accountFor: async () => ({ ...choice, paid_credits }) }))

    expect(await askRouting({ ...ask, paidCredits: true })).toEqual({
      candidate,
    })
  },
)

test('an unreadable paid mark keeps the selected account', async () => {
  install(() => ({
    accountFor: async () => ({
      ...choice,
      get paid_credits() {
        throw new Error('mark unavailable')
      },
    }),
  }))

  expect(await askRouting({ ...ask, paidCredits: true })).toEqual({ candidate })
})

test('the billing report repeats a paid selection and omits any other', () => {
  const report = mock((_payload: unknown) => {})
  install(() => ({ report }))
  const billing = {
    sessionId: ask.sessionId,
    kind: 'billing',
    attemptId: 'attempt-a',
    requestKind: 'primary',
    credentialId: candidate.credentialId,
    provider: ask.provider,
    model: ask.modelId,
    outcome: 'completed',
  } as const

  reportRouting({ ...billing, paidCredits: true })
  reportRouting({ ...billing, paidCredits: false })
  reportRouting(billing)

  const [paid, notPaid, unmarked] = report.mock.calls.map(([event]) => event)
  expect(paid).toMatchObject({ kind: 'billing', paid_credits: true })
  expect(notPaid).not.toHaveProperty('paid_credits')
  expect(unmarked).toEqual(notPaid)
})
