import { afterEach, expect, mock, spyOn, test } from 'bun:test'
import { accountChoice } from '../../src/routing-accessor/index.js'

const symbol = Symbol.for('cortexkit.routing')
const original = Object.getOwnPropertyDescriptor(globalThis, symbol)

function install(value: unknown): void {
  Object.defineProperty(globalThis, symbol, { configurable: true, value })
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, symbol)
  if (original) Object.defineProperty(globalThis, symbol, original)
})

test('reads the value from the session handle afresh on every call', () => {
  let answer = 'choice-1'
  const handle = {
    account_choice: mock(function (this: unknown) {
      expect(this).toBe(handle)
      return answer
    }),
  }
  const routing = mock((_sessionId: string) => handle)
  install(routing)
  expect(accountChoice('a')).toBe('choice-1')
  answer = 'choice-2'
  expect(accountChoice('b')).toBe('choice-2')
  expect(handle.account_choice.mock.calls).toEqual([[], []])
  expect(routing.mock.calls).toEqual([['a'], ['b']])
})

test('accepts 256 characters', () => {
  const answer = 'x'.repeat(256)
  install(() => ({ account_choice: () => answer }))
  expect(accountChoice('session')).toBe(answer)
})

test.each([
  [undefined],
  [null],
  [''],
  ['x'.repeat(257)],
  ['line\nbreak'],
  ['delete\u007f'],
  ['next\u0085line'],
  [0],
  [1],
  [true],
  [{}],
  [['choice']],
  [new String('choice')],
  [() => 'choice'],
])('ignores the answer %p', (answer) => {
  install(() => ({ account_choice: () => answer }))
  expect(accountChoice('session')).toBeUndefined()
})

test('ignores a promise and absorbs its rejection', async () => {
  const unhandled = mock((_reason: unknown) => {})
  process.on('unhandledRejection', unhandled)
  try {
    install(() => ({ account_choice: async () => 'choice' }))
    expect(accountChoice('session')).toBeUndefined()
    install(() => ({
      account_choice: () => Promise.reject(new Error('offline')),
    }))
    expect(accountChoice('session')).toBeUndefined()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(unhandled).not.toHaveBeenCalled()
  } finally {
    process.off('unhandledRejection', unhandled)
  }
})

test('is undefined without a usable bridge, handle or function', () => {
  expect(accountChoice('session')).toBeUndefined()
  for (const routing of [
    undefined,
    {},
    () => null,
    () => 'handle',
    () => ({}),
    () => ({ account_choice: 'choice' }),
    () => ({ account_choice: null }),
  ]) {
    install(routing)
    expect(accountChoice('session')).toBeUndefined()
  }
})

test('never throws or logs the value', () => {
  const sinks = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
    (level) => spyOn(console, level).mockImplementation(() => {}),
  )
  const fail = () => {
    throw new Error('broken bridge')
  }
  try {
    for (const routing of [
      fail,
      () => ({ account_choice: fail }),
      () => Object.defineProperty({}, 'account_choice', { get: fail }),
      () => ({
        account_choice: () => Object.defineProperty({}, 'then', { get: fail }),
      }),
      () => ({ account_choice: () => 'bad\u0000choice' }),
    ]) {
      install(routing)
      expect(accountChoice('session')).toBeUndefined()
    }
    for (const sink of sinks) expect(sink).not.toHaveBeenCalled()
  } finally {
    for (const sink of sinks) sink.mockRestore()
  }
})
