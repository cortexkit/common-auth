import { afterEach, expect, mock, spyOn, test } from 'bun:test'
import {
  askRouting,
  askRoutingUntilCapacity,
  type ReportRoutingInput,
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
  provider: 'antigravity',
  modelId: 'model-a',
  candidates: [candidate],
}
const choice = {
  account_id: candidate.accountId,
  credential_id: candidate.credentialId,
}
const retired = {
  kind: 'model_retired',
  sessionId: ask.sessionId,
  ...candidate,
  admissionId: 'Admission:Attempt-A',
  provider: ask.provider,
  model: ask.modelId,
  status: 410,
  providerCode: 'ModelDeprecated',
} as const satisfies ReportRoutingInput

test('preserves the exact admission id alongside a hold', async () => {
  const admissionId = ` ${'A'.repeat(126)} `
  const hold = { retry_after_ms: 100 }
  install(() => ({
    accountFor: async () => ({ ...choice, hold, admission_id: admissionId }),
  }))

  expect(await askRouting(ask)).toEqual({ candidate, hold, admissionId })
})

test.each(['', 'a'.repeat(129), 42, null])(
  'omits invalid admission id %p without refusing the selection',
  async (id) => {
    install(() => ({
      accountFor: async () => ({ ...choice, admission_id: id }),
    }))

    expect(await askRouting(ask)).toEqual({ candidate })
  },
)

test('omits an unreadable admission id without refusing the selection', async () => {
  install(() => ({
    accountFor: async () => ({
      ...choice,
      get admission_id() {
        throw new Error('admission id unavailable')
      },
    }),
  }))

  expect(await askRouting(ask)).toEqual({ candidate })
})

test('preserves the admission id returned after a selection wait', async () => {
  const accountFor = mock(
    async (): Promise<unknown> => ({
      ...choice,
      admission_id: retired.admissionId,
    }),
  ).mockImplementationOnce(async () => ({
    refused: {
      code: 'account_selection_refused',
      routing_code: 'account_selection_unavailable',
    },
  }))
  install(() => ({ accountFor }))
  const sleep = mock(async () => {})

  expect(
    await askRoutingUntilCapacity(
      { ...ask, waitsForSelection: true },
      { sleep },
    ),
  ).toEqual({ candidate, admissionId: retired.admissionId })
  expect(sleep).toHaveBeenCalledTimes(1)
})

test('preserves the admission id returned by a continue ask', async () => {
  install(() => ({
    accountFor: async () => ({ ...choice, admission_id: retired.admissionId }),
  }))

  expect(
    await askRouting({
      ...ask,
      mode: 'continue',
      requestId: 'continue-a',
      exhausted: { ...candidate, limitWindow: 'five_hour', observedAtMs: 1 },
    }),
  ).toEqual({ candidate, admissionId: retired.admissionId })
})

test('serialises exactly the model retirement report fields', () => {
  const report = mock((_payload: unknown) => {})
  const handle = { report }
  const routing = mock((_sessionId: string) => handle)
  install(routing)

  const input = { ...retired, message: 'provider error text' }
  expect(reportRouting(input)).toBeUndefined()

  expect(routing.mock.calls).toEqual([[ask.sessionId]])
  expect(report.mock.contexts).toEqual([handle])
  expect(report.mock.calls).toEqual([
    [
      {
        kind: 'model_retired',
        admission_id: 'Admission:Attempt-A',
        provider: 'antigravity',
        model: 'model-a',
        account_id: 'account-a',
        credential_id: 'credential-a',
        status: 410,
        provider_code: 'ModelDeprecated',
      },
    ],
  ])
})

test('drops invalid model retirement reports and warns only once', () => {
  const report = mock((_payload: unknown) => {})
  const routing = mock(() => ({ report }))
  install(routing)
  const warning = spyOn(console, 'warn').mockImplementation(() => {
    throw new Error('warning sink failed')
  })

  const invalidFields = [
    { sessionId: '' },
    { accountId: '' },
    { credentialId: '' },
    { admissionId: undefined },
    { admissionId: '' },
    { admissionId: 'a'.repeat(129) },
    { admissionId: 1 },
    { provider: '' },
    { model: 42 },
    { status: 404 },
    { status: '410' },
    { providerCode: '' },
    { providerCode: 'a'.repeat(65) },
    { providerCode: 'provider error text' },
    { providerCode: 'ModelDeprecated\n' },
    { accountId: '', providerCode: 'error text' },
  ]
  try {
    for (const fields of invalidFields) {
      const input = { ...retired, ...fields } as ReportRoutingInput
      expect(reportRouting(input)).toBeUndefined()
    }
    expect(warning.mock.calls).toEqual([
      ['[common-auth] Ignoring invalid model_retired routing report'],
    ])
    expect(routing).not.toHaveBeenCalled()
    expect(report).not.toHaveBeenCalled()
  } finally {
    warning.mockRestore()
  }
})

test('an older host without an admission id receives no retirement report', async () => {
  const report = mock((_payload: unknown) => {})
  install(() => ({ accountFor: async () => choice, report }))

  const selection = await askRouting(ask)
  expect(selection).toEqual({ candidate })
  const input = {
    ...retired,
    admissionId: selection?.admissionId,
  } as ReportRoutingInput
  reportRouting(input)

  expect(report).not.toHaveBeenCalled()
})

test('model retirement reporting ignores a bridge failure', async () => {
  const report = mock(() => Promise.reject(new Error('report failed')))
  install(() => ({ report }))

  expect(reportRouting(retired)).toBeUndefined()
  expect(report).toHaveBeenCalledTimes(1)
  await Bun.sleep(0)
})
