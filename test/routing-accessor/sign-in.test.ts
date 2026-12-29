import { afterEach, expect, mock, test } from 'bun:test'
import {
  billingSignIn,
  type ReportRoutingInput,
  reportRouting,
} from '../../src/routing-accessor/index.js'

const symbol = Symbol.for('cortexkit.routing')
const original = Object.getOwnPropertyDescriptor(globalThis, symbol)

afterEach(() => {
  Reflect.deleteProperty(globalThis, symbol)
  if (original) Object.defineProperty(globalThis, symbol, original)
})

const billing = {
  sessionId: 'session',
  kind: 'billing',
  attemptId: 'attempt',
  requestKind: 'primary',
  credentialId: 'credential',
  provider: 'openai',
  model: 'model',
  outcome: 'completed',
} as const satisfies ReportRoutingInput

// The exact bytes of a billing report from before `signIn` existed.
const plain =
  '{"kind":"billing","attempt_id":"attempt","request_kind":"primary",' +
  '"credential_id":"credential","provider":"openai","model":"model",' +
  '"outcome":"completed"}'

function sent(signIn?: unknown): string {
  const report = mock((_payload: unknown) => {})
  Object.defineProperty(globalThis, symbol, {
    configurable: true,
    value: () => ({ report }),
  })
  reportRouting(
    (signIn === undefined
      ? billing
      : { ...billing, signIn }) as ReportRoutingInput,
  )
  expect(report).toHaveBeenCalledTimes(1)
  return JSON.stringify(report.mock.calls[0]?.[0])
}

const withSignIn = (signIn: object) =>
  `${plain.slice(0, -1)},"sign_in":${JSON.stringify(signIn)}}`

test('a billing report without signIn keeps its exact bytes', () => {
  expect(sent()).toBe(plain)
})

test('sends only the known sign-in members', () => {
  expect(sent({ provider: 'openai', authMethod: 'chatgpt' })).toBe(
    withSignIn({ provider: 'openai', auth_method: 'chatgpt' }),
  )
  expect(sent({ provider: 'openai' })).toBe(withSignIn({ provider: 'openai' }))
  expect(sent({ authMethod: 'chatgpt', extra: 'ignored' })).toBe(
    withSignIn({ auth_method: 'chatgpt' }),
  )
  expect(sent({ provider: 'x'.repeat(64) })).toBe(
    withSignIn({ provider: 'x'.repeat(64) }),
  )
})

test.each([
  [''],
  ['x'.repeat(65)],
  ['line\nbreak'],
  ['next\u0085line'],
  [null],
  [1],
  [['openai']],
])('drops only the bad member %p', (bad) => {
  expect(sent({ provider: bad, authMethod: 'chatgpt' })).toBe(
    withSignIn({ auth_method: 'chatgpt' }),
  )
  expect(sent({ provider: 'openai', authMethod: bad })).toBe(
    withSignIn({ provider: 'openai' }),
  )
  expect(sent({ provider: bad, authMethod: bad })).toBe(plain)
})

test('an unusable or unreadable signIn never drops the report', () => {
  for (const signIn of [null, {}, [], 'openai', 1]) {
    expect(sent(signIn)).toBe(plain)
  }
  expect(
    sent({
      get provider() {
        throw new Error('unreadable')
      },
      authMethod: 'chatgpt',
    }),
  ).toBe(withSignIn({ auth_method: 'chatgpt' }))
  const report = mock((_payload: unknown) => {})
  Object.defineProperty(globalThis, symbol, {
    configurable: true,
    value: () => ({ report }),
  })
  reportRouting({
    ...billing,
    get signIn() {
      throw new Error('unreadable')
    },
  } as ReportRoutingInput)
  expect(JSON.stringify(report.mock.calls)).toBe(`[[${plain}]]`)
})

test('billingSignIn names a provider only when the row lists exactly that id', () => {
  const facts = { providerIds: ['openai', 'codex'], authMethod: 'chatgpt' }
  expect(billingSignIn(facts, 'codex')).toEqual({
    provider: 'codex',
    authMethod: 'chatgpt',
  })
  for (const other of ['OpenAI', 'open', 'openai ', '']) {
    expect(billingSignIn(facts, other)).toEqual({ authMethod: 'chatgpt' })
  }
  expect(billingSignIn({ providerIds: ['openai'] }, 'openai')).toEqual({
    provider: 'openai',
  })
})

test('billingSignIn is undefined when nothing is known', () => {
  expect(billingSignIn(undefined, 'openai')).toBeUndefined()
  expect(billingSignIn({}, 'openai')).toBeUndefined()
  expect(billingSignIn({ providerIds: ['other'] }, 'openai')).toBeUndefined()
})
