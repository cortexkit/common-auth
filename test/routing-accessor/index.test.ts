import {
  afterEach,
  describe,
  expect,
  expectTypeOf,
  mock,
  spyOn,
  test,
} from 'bun:test'
import {
  type AskRoutingInput,
  askRouting,
  askRoutingUntilCapacity,
  type ReportRoutingInput,
  type RoutingRefusal,
  type RoutingSelection,
  reportRouting,
} from '../../src/routing-accessor/index.js'

test('routing accessor imports only bridge modules and the Node crypto builtin', async () => {
  const build = await Bun.build({
    entrypoints: [
      new URL('../../src/routing-accessor/index.ts', import.meta.url).pathname,
    ],
    target: 'node',
    plugins: [
      {
        name: 'bridge-closure',
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, (args) => {
            if (!args.importer) return
            // Bun injects its own Node target runtime, outside the source graph.
            if (args.importer === 'runtime' && args.path === 'node:module')
              return
            if (
              args.path === './handle.js' ||
              args.path === './cache-policy.js' ||
              args.path === 'node:crypto'
            )
              return
            throw new Error(
              `routing-accessor must stay dependency-free: ${args.path} from ${args.importer}`,
            )
          })
        },
      },
    ],
  })
  expect(build.success).toBe(true)
  expect(build.logs).toEqual([])
})

test('routing handle itself has no dependencies', async () => {
  const build = await Bun.build({
    entrypoints: [
      new URL('../../src/routing-accessor/handle.ts', import.meta.url).pathname,
    ],
    target: 'node',
    plugins: [
      {
        name: 'handle-closure',
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, (args) => {
            if (args.importer === 'runtime' && args.path === 'node:module')
              return
            if (args.importer)
              throw new Error(
                `routing handle must not import dependencies: ${args.path} from ${args.importer}`,
              )
          })
        },
      },
    ],
  })
  expect(build.success).toBe(true)
  expect(build.logs).toEqual([])
})

const symbol = Symbol.for('cortexkit.routing')
const original = Object.getOwnPropertyDescriptor(globalThis, symbol)
const candidate = {
  accountId: 'vault-account',
  credentialId: 'vault-credential',
  route: { kind: 'oauth' },
}
const candidateView = {
  view_digest:
    '25478d57c66c318bc8ed460d02c02530eecc284dc35d8afaa6da0d73a119b6d3',
  accounts: [
    { account_id: 'vault-account', credential_id: 'vault-credential' },
  ],
}
const input = {
  sessionId: 'session',
  provider: 'anthropic',
  modelId: 'claude-sonnet',
  candidates: [candidate],
}
const continueAsk = {
  ...input,
  mode: 'continue',
  requestId: 'continue-1',
  exhausted: {
    accountId: 'previous-account',
    credentialId: 'previous-credential',
    limitWindow: 'five_hour',
    observedAtMs: 1_750_000_000_000,
  },
} as const

function install(value: unknown): void {
  Object.defineProperty(globalThis, symbol, {
    configurable: true,
    value,
  })
}

function answerWith(answer: unknown): void {
  install(() => ({ accountFor: () => Promise.resolve(answer) }))
}

function controlAskTimers() {
  const unref = mock(() => {})
  const timers: { fire: () => void; ms: number; unref: typeof unref }[] = []
  spyOn(globalThis, 'setTimeout').mockImplementation(((
    fire: () => void,
    ms: number,
  ) => {
    const timer = { fire, ms, unref }
    timers.push(timer)
    return timer
  }) as unknown as typeof setTimeout)
  const clearTimer = spyOn(globalThis, 'clearTimeout').mockImplementation(
    () => {},
  )
  return { timers, clearTimer, unref }
}

function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

afterEach(() => {
  mock.restore()
  Reflect.deleteProperty(globalThis, symbol)
  if (original) Object.defineProperty(globalThis, symbol, original)
})

describe('askRouting', () => {
  test('sends candidates in input order with a digest of the sorted account lines', async () => {
    const accounts = [
      { accountId: 'b', credentialId: 'c2', label: 'not sent' },
      { accountId: 'a', credentialId: 'c1', label: 'not sent' },
    ]
    const accountFor = mock((_request: unknown) =>
      Promise.resolve({ account_id: 'a', credential_id: 'c1' }),
    )
    install(() => ({ accountFor }))
    const selected = await askRouting({ ...input, candidates: accounts })
    expect(selected?.candidate).toBe(accounts[1])
    expect(accountFor.mock.calls[0]?.[0]).toEqual({
      provider: 'anthropic',
      modelId: 'claude-sonnet',
      candidates: {
        view_digest:
          '10059db6eaf3fe5e8d2ccc17a5059ef02deca3ca6c1df44d17ff2ac5f3f7ea37',
        accounts: [
          { account_id: 'b', credential_id: 'c2' },
          { account_id: 'a', credential_id: 'c1' },
        ],
      },
    })
  })

  test('sorts digest lines by UTF-8 bytes instead of JavaScript string order', async () => {
    const accountFor = mock((_request: unknown) => Promise.resolve(null))
    install(() => ({ accountFor }))
    await askRouting({
      ...input,
      candidates: [
        { accountId: '\u{10000}', credentialId: 'c2' },
        { accountId: '\uE000', credentialId: 'c1' },
      ],
    })
    expect(accountFor.mock.calls[0]?.[0]).toHaveProperty(
      'candidates.view_digest',
      '2ca028d04c79fd58a037c31f5b8cbbb19cb3b32f7020f3c0d64232a34cbee0e9',
    )
  })

  test('omits invalid candidates and leaves out the view when none are valid', async () => {
    const invalid = [
      { ...candidate, credentialId: '' },
      { ...candidate, credentialId: 'x'.repeat(257) },
      { ...candidate, credentialId: 'bad\u0080credential' },
      { ...candidate, credentialId: 1 as unknown as string },
      { ...candidate, accountId: '' },
      { ...candidate, accountId: null as unknown as string },
    ]
    const accountFor = mock((_request: unknown) => Promise.resolve(null))
    install(() => ({ accountFor }))
    await askRouting({ ...input, candidates: [candidate, ...invalid] })
    expect(accountFor.mock.calls[0]?.[0]).toHaveProperty(
      'candidates',
      candidateView,
    )
    await askRouting({ ...input, candidates: invalid })
    expect(accountFor.mock.calls[1]?.[0]).toStrictEqual({
      provider: 'anthropic',
      modelId: 'claude-sonnet',
    })
  })

  test('a continue ask with no usable candidates sends an explicit empty view', async () => {
    const accountFor = mock((_request: unknown) => Promise.resolve(null))
    install(() => ({ accountFor }))
    await askRouting({ ...continueAsk, candidates: [] })
    await askRouting({
      ...continueAsk,
      candidates: [{ ...candidate, credentialId: '' }],
    })
    const empty = {
      view_digest:
        'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      accounts: [],
    }
    expect(accountFor.mock.calls[0]?.[0]).toHaveProperty('candidates', empty)
    expect(accountFor.mock.calls[1]?.[0]).toHaveProperty('candidates', empty)
  })

  test('sends the exact five_hour continue request', async () => {
    const accountFor = mock((_request: unknown, _options: unknown) =>
      Promise.resolve(null),
    )
    install(() => ({ accountFor }))
    await askRouting({
      ...continueAsk,
      step: 'main',
      exhausted: {
        ...continueAsk.exhausted,
        pool: 'model-pool.1',
        resetsAtMs: 1_750_000_060_000,
        retryAfterS: 59.75,
      },
    })
    expect(accountFor.mock.calls).toStrictEqual([
      [
        {
          provider: 'anthropic',
          modelId: 'claude-sonnet',
          mode: 'continue',
          request_id: 'continue-1',
          exhausted: {
            account: 'previous-account',
            credential_id: 'previous-credential',
            limit_window: 'five_hour',
            observed_at_ms: 1_750_000_000_000,
            pool: 'model-pool.1',
            resets_at_ms: 1_750_000_060_000,
            retry_after_s: 59,
          },
          step: 'main',
          candidates: candidateView,
        },
        { deadlineMs: 1500 },
      ],
    ])
  })

  test('sends the exact signed_out continue request', async () => {
    const accountFor = mock((_request: unknown, _options: unknown) =>
      Promise.resolve(null),
    )
    install(() => ({ accountFor }))
    await askRouting({
      ...continueAsk,
      requestId: 'continue-2',
      exhausted: {
        ...continueAsk.exhausted,
        limitWindow: 'signed_out' as const,
      },
    })
    expect(accountFor.mock.calls).toStrictEqual([
      [
        {
          provider: 'anthropic',
          modelId: 'claude-sonnet',
          mode: 'continue',
          request_id: 'continue-2',
          exhausted: {
            account: 'previous-account',
            credential_id: 'previous-credential',
            limit_window: 'signed_out',
            observed_at_ms: 1_750_000_000_000,
          },
          candidates: candidateView,
        },
        { deadlineMs: 1500 },
      ],
    ])
  })

  test('omits continue fields for an unsupported mode', async () => {
    const accountFor = mock((_request: unknown) => Promise.resolve(null))
    install(() => ({ accountFor }))
    await askRouting({
      ...continueAsk,
      mode: 'Continue',
    } as unknown as AskRoutingInput)
    expect(accountFor.mock.calls[0]?.[0]).toStrictEqual({
      provider: 'anthropic',
      modelId: 'claude-sonnet',
      candidates: candidateView,
    })
  })

  test('sends a first-ask request id without continue fields', async () => {
    const requestId = 'a'.repeat(128)
    const accountFor = mock((_request: unknown) => Promise.resolve(null))
    install(() => ({ accountFor }))
    await askRouting({ ...input, requestId })
    const request = accountFor.mock.calls[0]?.[0]
    const expected = {
      provider: 'anthropic',
      modelId: 'claude-sonnet',
      request_id: requestId,
      candidates: candidateView,
    }
    expect(request).toStrictEqual(expected)
    expect(JSON.stringify(request)).toBe(JSON.stringify(expected))
  })

  test('sends step main on a plain ask', async () => {
    const accountFor = mock((_request: unknown) => Promise.resolve(null))
    install(() => ({ accountFor }))
    await askRouting({ ...input, step: 'main' })
    expect(accountFor.mock.calls[0]?.[0]).toHaveProperty('step', 'main')
  })

  test('omits an invalid step', async () => {
    const accountFor = mock((_request: unknown) => Promise.resolve(null))
    install(() => ({ accountFor }))
    await askRouting({ ...input, step: 'side' } as unknown as AskRoutingInput)
    expect(accountFor.mock.calls[0]?.[0]).not.toHaveProperty('step')
  })

  test.each(['', 'a'.repeat(129), 'bad\nrequest', 'bad\u0080request'])(
    'omits an invalid first-ask request id: %p',
    async (requestId) => {
      const accountFor = mock((_request: unknown) =>
        Promise.resolve({ account_id: candidate.accountId }),
      )
      install(() => ({ accountFor }))
      expect(await askRouting({ ...input, requestId })).toEqual({ candidate })
      expect(accountFor.mock.calls[0]?.[0]).not.toHaveProperty('request_id')
    },
  )

  test.each([
    ['no exhausted reason', { exhausted: undefined }],
    [
      'a bad window',
      { exhausted: { ...continueAsk.exhausted, limitWindow: 'hourly' } },
    ],
    [
      'a bad pool',
      { exhausted: { ...continueAsk.exhausted, pool: 'Uppercase' } },
    ],
    [
      'no observation time',
      { exhausted: { ...continueAsk.exhausted, observedAtMs: undefined } },
    ],
    [
      'a reset time on signed_out',
      {
        exhausted: {
          ...continueAsk.exhausted,
          limitWindow: 'signed_out',
          resetsAtMs: 1,
        },
      },
    ],
    ['no request id', { requestId: undefined }],
    ['a request id with a control character', { requestId: 'bad\nrequest' }],
  ] as const)(
    'rejects a continue with %s before calling routing',
    async (_, invalid) => {
      const accessor = mock(() => ({ accountFor: () => Promise.resolve(null) }))
      install(accessor)
      const request = {
        ...continueAsk,
        ...invalid,
      } as unknown as AskRoutingInput
      expect(await askRouting(request)).toBeUndefined()
      expect(accessor).not.toHaveBeenCalled()
    },
  )

  test('requires continue fields only for continue asks in the input type', () => {
    expectTypeOf<typeof continueAsk>().toExtend<AskRoutingInput>()
    expectTypeOf<
      Omit<typeof continueAsk, 'exhausted'>
    >().not.toExtend<AskRoutingInput>()
    expectTypeOf<
      Omit<typeof continueAsk, 'requestId'>
    >().not.toExtend<AskRoutingInput>()
    expectTypeOf<
      Omit<typeof continueAsk, 'mode' | 'requestId'>
    >().not.toExtend<AskRoutingInput>()
    expectTypeOf<
      Omit<typeof continueAsk, 'exhausted'> & {
        exhausted: Omit<typeof continueAsk.exhausted, 'limitWindow'> & {
          limitWindow: 'signed_out'
          pool: string
          resetsAtMs: number
          retryAfterS: number
        }
      }
    >().not.toExtend<AskRoutingInput>()
  })

  test('keeps existing caller types narrow and infers opted-in refusal types', async () => {
    answerWith({ account_id: candidate.accountId })
    const existingInput: AskRoutingInput<typeof candidate> = input
    const existing = await askRouting(existingInput)
    expectTypeOf(existing).toEqualTypeOf<
      RoutingSelection<typeof candidate> | undefined
    >()
    const explicitFalse = await askRouting({ ...input, refusals: false })
    expectTypeOf(explicitFalse).toEqualTypeOf<
      RoutingSelection<typeof candidate> | undefined
    >()
    const optedIn = await askRouting({ ...input, refusals: true })
    expectTypeOf(optedIn).toEqualTypeOf<
      RoutingSelection<typeof candidate> | RoutingRefusal | undefined
    >()
    const booleanInput: AskRoutingInput<typeof candidate, boolean> = {
      ...input,
      refusals: true,
    }
    const dynamic = await askRouting(booleanInput)
    expectTypeOf(dynamic).toEqualTypeOf<
      RoutingSelection<typeof candidate> | RoutingRefusal | undefined
    >()
    const optedInInput: AskRoutingInput<typeof candidate, true> = {
      ...input,
      refusals: true,
    }
    const typedOptedIn = await askRouting(optedInInput)
    expectTypeOf(typedOptedIn).toEqualTypeOf<
      RoutingSelection<typeof candidate> | RoutingRefusal | undefined
    >()
    expect(existing).toEqual({ candidate })
  })

  test.each([undefined, false, true])(
    'sends refusals only for an explicit true flag: %p',
    async (refusals) => {
      const accountFor = mock(() => Promise.resolve(null))
      install(() => ({ accountFor }))
      await askRouting({ ...input, refusals, holdWaitMaxS: 12.9 })
      expect(accountFor).toHaveBeenCalledWith(
        {
          provider: 'anthropic',
          modelId: 'claude-sonnet',
          hold_wait_max_s: 12,
          ...(refusals === true ? { refusals: true } : {}),
          candidates: candidateView,
        },
        { deadlineMs: 1500 },
      )
    },
  )

  test.each([
    'account_limit_exhausted',
    'account_selection_refused',
    'account_selection_final',
  ])('returns an opted-in routing refusal: %s', async (code) => {
    answerWith({ refused: { code } })
    expect(await askRouting({ ...input, refusals: true })).toEqual({
      refused: { code },
    })
  })

  test('returns an opted-in concurrency_full refusal with its reset', async () => {
    answerWith({
      refused: {
        code: 'concurrency_full',
        routing_code: 'no_route',
        resets_at_ms: 1_750_000_060_000,
      },
    })
    expect(await askRouting({ ...input, refusals: true })).toEqual({
      refused: {
        code: 'concurrency_full',
        routingCode: 'no_route',
        resetsAtMs: 1_750_000_060_000,
      },
    })
    expect(await askRouting(input)).toBeUndefined()
  })

  test.each([undefined, '1', 0, -1, 1.5, Infinity, 2 ** 53])(
    'drops a concurrency_full refusal without a valid reset: %p',
    async (reset) => {
      answerWith({
        refused: {
          code: 'concurrency_full',
          routing_code: 'no_route',
          ...(reset === undefined ? {} : { resets_at_ms: reset }),
        },
      })
      expect(await askRouting({ ...input, refusals: true })).toBeUndefined()
    },
  )

  test('passes through the reason for a terminal account-selection refusal', async () => {
    answerWith({
      refused: {
        code: 'account_selection_final',
        routing_code: 'account_unservable',
        reason: 'candidates_disjoint',
      },
    })
    expect(await askRouting({ ...input, refusals: true })).toEqual({
      refused: {
        code: 'account_selection_final',
        routingCode: 'account_unservable',
        reason: 'candidates_disjoint',
      },
    })
    expect(await askRouting(input)).toBeUndefined()
  })

  test('preserves the spending-limit routing code in a final refusal', async () => {
    answerWith({
      refused: {
        code: 'account_selection_final',
        routing_code: 'spend_limit',
      },
    })
    expect(
      await askRouting({ ...input, step: 'main', refusals: true }),
    ).toStrictEqual({
      refused: {
        code: 'account_selection_final',
        routingCode: 'spend_limit',
      },
    })
  })

  test.each([
    undefined,
    null,
    false,
    42,
    'account_limit_exhausted',
    [],
    {},
    { code: null },
    { code: 1 },
    { code: 'unknown_refusal' },
  ])('ignores an unreadable refusal: %p', async (refused) => {
    answerWith({ refused })
    expect(await askRouting({ ...input, refusals: true })).toBeUndefined()
  })

  test.each([
    ['routing_code', 'routingCode', 'quota.daily-1_exhausted'],
    ['routing_code', 'routingCode', 'a'.repeat(64)],
    ['limit_window', 'limitWindow', 'credit'],
    ['limit_window', 'limitWindow', 'a_newer.name'],
    ['retry_after_secs', 'retryAfterSecs', 0],
    ['retry_after_secs', 'retryAfterSecs', 1.5],
    ['resets_at_ms', 'resetsAtMs', 1],
    ['resets_at_ms', 'resetsAtMs', Number.MAX_SAFE_INTEGER],
  ] as const)(
    'copies a valid refusal member %s to %s: %p',
    async (wire, local, value) => {
      answerWith({
        refused: {
          code: 'account_limit_exhausted',
          [wire]: value,
          ignored: 'not copied',
        },
      })
      expect(await askRouting({ ...input, refusals: true })).toEqual({
        refused: { code: 'account_limit_exhausted', [local]: value },
      })
    },
  )

  test('names a limit only for a refusal that is about one', async () => {
    answerWith({
      refused: { code: 'account_selection_final', limit_window: 'credit' },
    })
    expect(await askRouting({ ...input, refusals: true })).toStrictEqual({
      refused: { code: 'account_selection_final' },
    })
  })

  const invalidOptionalMembers = [
    ...[
      undefined,
      null,
      1,
      '',
      'UPPER',
      'with space',
      'slash/code',
      'trailing\n',
      'a'.repeat(65),
    ].flatMap((value) =>
      (['routing_code', 'limit_window', 'reason'] as const).map((wire) => ({
        wire,
        value,
      })),
    ),
    ...[undefined, null, '1', -1, NaN, Infinity, -Infinity].map((value) => ({
      wire: 'retry_after_secs' as const,
      value,
    })),
    ...[
      undefined,
      null,
      '1',
      0,
      -1,
      1.5,
      NaN,
      Infinity,
      -Infinity,
      Number.MAX_SAFE_INTEGER + 1,
    ].map((value) => ({ wire: 'resets_at_ms' as const, value })),
  ]
  test.each(invalidOptionalMembers)(
    'drops an invalid optional refusal member without losing the refusal: %p',
    async ({ wire, value }) => {
      answerWith({
        refused: {
          code: 'account_limit_exhausted',
          routing_code: 'quota.daily',
          limit_window: 'five_hour',
          reason: 'quota_exhausted',
          retry_after_secs: 2.5,
          resets_at_ms: 1234,
          [wire]: value,
        },
      })
      const validMembers: Record<string, unknown> = {
        routingCode: 'quota.daily',
        limitWindow: 'five_hour',
        reason: 'quota_exhausted',
        retryAfterSecs: 2.5,
        resetsAtMs: 1234,
      }
      const localName = {
        routing_code: 'routingCode',
        limit_window: 'limitWindow',
        reason: 'reason',
        retry_after_secs: 'retryAfterSecs',
        resets_at_ms: 'resetsAtMs',
      }
      delete validMembers[localName[wire]]
      expect(await askRouting({ ...input, refusals: true })).toEqual({
        refused: { code: 'account_limit_exhausted', ...validMembers },
      })
    },
  )

  test.each([undefined, false])(
    'ignores a refusal without opting in: %p',
    async (refusals) => {
      answerWith({ refused: { code: 'account_selection_final' } })
      expect(await askRouting({ ...input, refusals })).toBeUndefined()
    },
  )

  test('preserves candidate selection, metadata, holds and eligibility with refusals enabled', async () => {
    answerWith({ account_id: candidate.accountId })
    const selected = await askRouting({ ...input, refusals: true })
    expect(selected).toEqual({ candidate })
    if (!selected || !('candidate' in selected)) {
      throw new Error('expected a candidate selection')
    }
    expect(selected.candidate).toBe(candidate)
    expectTypeOf(selected.candidate).toEqualTypeOf<typeof candidate>()
    expect(selected.candidate.route.kind).toBe('oauth')
    answerWith({
      account_id: candidate.accountId,
      credential_id: candidate.credentialId,
      hold: { retry_after_ms: 2000 },
    })
    expect(await askRouting({ ...input, refusals: true })).toEqual({
      candidate,
      hold: { retry_after_ms: 2000 },
    })
    expect(
      await askRouting({ ...input, candidates: [], refusals: true }),
    ).toBeUndefined()
    answerWith({
      account_id: candidate.accountId,
      credential_id: 'wrong-credential',
    })
    expect(await askRouting({ ...input, refusals: true })).toBeUndefined()
  })

  test('falls back when the accessor is absent, not a function, or has no handle', async () => {
    Reflect.deleteProperty(globalThis, symbol)
    expect(await askRouting(input)).toBeUndefined()
    install({
      accountFor: () => Promise.resolve({ account_id: 'vault-account' }),
    })
    expect(await askRouting(input)).toBeUndefined()
    install(() => null)
    expect(await askRouting(input)).toBeUndefined()
  })

  test('ignores a throwing global getter, accessor, and accountFor', async () => {
    Object.defineProperty(globalThis, symbol, {
      configurable: true,
      get() {
        throw new Error('getter failed')
      },
    })
    expect(await askRouting(input)).toBeUndefined()
    install(() => {
      throw new Error('accessor failed')
    })
    expect(await askRouting(input)).toBeUndefined()
    install(() => ({
      accountFor() {
        throw new Error('accountFor failed')
      },
    }))
    expect(await askRouting(input)).toBeUndefined()
  })

  test.each([undefined, false, 1, 'handle', () => {}])(
    'ignores a non-object handle: %p',
    async (handle) => {
      install(() => handle)
      expect(await askRouting(input)).toBeUndefined()
    },
  )

  test('ignores missing methods, method getters, rejected promises and non-promises', async () => {
    install(() => ({}))
    expect(await askRouting(input)).toBeUndefined()
    install(() => ({
      get accountFor() {
        throw new Error('method getter failed')
      },
    }))
    expect(await askRouting(input)).toBeUndefined()
    install(() => ({ accountFor: () => Promise.reject(new Error('rejected')) }))
    expect(await askRouting(input)).toBeUndefined()
    install(() => ({ accountFor: () => ({ account_id: 'vault-account' }) }))
    expect(await askRouting(input)).toBeUndefined()
    install(() => ({
      accountFor: () => ({
        // biome-ignore lint/suspicious/noThenProperty: Exercise a malformed promise returned by the optional bridge.
        get then() {
          throw new Error('then getter failed')
        },
      }),
    }))
    expect(await askRouting(input)).toBeUndefined()
  })

  test.each([null, undefined, 42, 'account', {}, { account_id: 1 }])(
    'ignores a malformed answer: %p',
    async (answer) => {
      answerWith(answer)
      expect(await askRouting(input)).toBeUndefined()
    },
  )

  test('ignores an answer with throwing properties', async () => {
    answerWith({
      get account_id() {
        throw new Error('answer getter failed')
      },
    })
    expect(await askRouting(input)).toBeUndefined()
  })

  test('rejects accounts outside the eligible set and mismatched credentials', async () => {
    answerWith({ account_id: 'blocked-account' })
    expect(await askRouting(input)).toBeUndefined()
    answerWith({
      account_id: candidate.accountId,
      credential_id: 'other-credential',
    })
    expect(await askRouting(input)).toBeUndefined()
    answerWith({ account_id: candidate.accountId, credential_id: null })
    expect(await askRouting(input)).toBeUndefined()
    answerWith({ account_id: candidate.accountId })
    expect(await askRouting({ ...input, candidates: [] })).toBeUndefined()
  })

  test('returns the original candidate with or without a credential in the answer', async () => {
    answerWith({ account_id: candidate.accountId })
    const selected = await askRouting(input)
    expect(selected).toEqual({ candidate })
    expect(selected?.candidate).toBe(candidate)
    expect(selected?.candidate.route.kind).toBe('oauth')
    answerWith({
      account_id: candidate.accountId,
      credential_id: candidate.credentialId,
    })
    expect(await askRouting(input)).toEqual({ candidate })
  })

  test('matches the credential when multiple routes share an account', async () => {
    const other = { ...candidate, credentialId: 'other-credential' }
    answerWith({
      account_id: candidate.accountId,
      credential_id: other.credentialId,
    })
    expect(
      await askRouting({ ...input, candidates: [candidate, other] }),
    ).toEqual({
      candidate: other,
    })
  })

  test.each([0, 50, 2_000_000])(
    'passes through a valid uncapped hold: %p',
    async (retryAfterMs) => {
      answerWith({
        account_id: candidate.accountId,
        hold: { retry_after_ms: retryAfterMs, ignored: true },
      })
      expect(await askRouting(input)).toEqual({
        candidate,
        hold: { retry_after_ms: retryAfterMs },
      })
    },
  )

  test.each([
    null,
    {},
    { retry_after_ms: -1 },
    { retry_after_ms: NaN },
    { retry_after_ms: Infinity },
    { retry_after_ms: '10' },
  ])('drops an invalid hold without losing the candidate: %p', async (hold) => {
    answerWith({ account_id: candidate.accountId, hold })
    expect(await askRouting(input)).toEqual({ candidate })
  })

  test.each([
    [undefined, 1500],
    [25, 25],
    [0, 1],
    [-10, 1],
    [4000, 2000],
    [NaN, 1500],
    [Infinity, 2000],
    [-Infinity, 1],
  ])('passes the bounded deadline %p as %p', async (deadlineMs, expected) => {
    const accountFor = mock(() =>
      Promise.resolve({ account_id: candidate.accountId }),
    )
    const handle = { accountFor }
    const routing = mock(() => handle)
    install(routing)
    expect(await askRouting({ ...input, deadlineMs })).toEqual({ candidate })
    expect(routing).toHaveBeenCalledWith('session')
    expect(accountFor).toHaveBeenCalledWith(
      {
        provider: 'anthropic',
        modelId: 'claude-sonnet',
        candidates: candidateView,
      },
      { deadlineMs: expected },
    )
    expect(accountFor.mock.contexts[0]).toBe(handle)
  })

  test.each([
    [600, 600],
    [12.9, 12],
    [0, 0],
    [-5, 0],
  ])('sends the hold cap %p as hold_wait_max_s %p', async (cap, expected) => {
    const accountFor = mock(() =>
      Promise.resolve({ account_id: candidate.accountId }),
    )
    install(() => ({ accountFor }))
    await askRouting({ ...input, holdWaitMaxS: cap })
    expect(accountFor).toHaveBeenCalledWith(
      {
        provider: 'anthropic',
        modelId: 'claude-sonnet',
        hold_wait_max_s: expected,
        candidates: candidateView,
      },
      { deadlineMs: 1500 },
    )
  })

  test.each([undefined, NaN, Infinity])(
    'omits hold_wait_max_s for cap %p',
    async (cap) => {
      const accountFor = mock(() =>
        Promise.resolve({ account_id: candidate.accountId }),
      )
      install(() => ({ accountFor }))
      await askRouting({ ...input, holdWaitMaxS: cap })
      expect(accountFor).toHaveBeenCalledWith(
        {
          provider: 'anthropic',
          modelId: 'claude-sonnet',
          candidates: candidateView,
        },
        { deadlineMs: 1500 },
      )
    },
  )

  test('forwards the signal only when supplied and cleans up after the answer', async () => {
    const { signal } = new AbortController()
    const add = spyOn(signal, 'addEventListener')
    const remove = spyOn(signal, 'removeEventListener')
    const { timers, clearTimer } = controlAskTimers()
    const accountFor = mock(
      (
        _request: unknown,
        _options: { deadlineMs: number; signal?: AbortSignal },
      ) => Promise.resolve({ account_id: candidate.accountId }),
    )
    install(() => ({ accountFor }))

    const request = { ...input, deadlineMs: 7, signal }
    expect(await askRouting(request)).toEqual({ candidate })
    expect(await askRouting(input)).toEqual({ candidate })
    expect(accountFor.mock.calls.map(([, options]) => options)).toStrictEqual([
      { deadlineMs: 7, signal },
      { deadlineMs: 1500 },
    ])
    expect(accountFor.mock.calls[0]?.[1].signal).toBe(signal)
    expect(add).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledWith('abort', add.mock.calls[0]?.[1])
    expect(clearTimer).toHaveBeenCalledWith(timers[0])
    expect(clearTimer).toHaveBeenCalledWith(timers[1])
  })

  test('rejects a pre-aborted ask without calling routing', async () => {
    const reason = new Error('request cancelled')
    const request = { ...input, signal: AbortSignal.abort(reason) }
    const routing = mock(() => ({ accountFor: () => Promise.resolve(null) }))
    install(routing)

    expect(await askRouting(request).catch((error: unknown) => error)).toBe(
      reason,
    )
    expect(routing).not.toHaveBeenCalled()
  })

  test('joins the bridge on abort and discards its answer', async () => {
    const controller = new AbortController()
    const reason = new Error('request cancelled')
    const add = spyOn(controller.signal, 'addEventListener')
    const remove = spyOn(controller.signal, 'removeEventListener')
    const { timers, clearTimer } = controlAskTimers()
    const bridge = Promise.withResolvers<unknown>()
    install(() => ({ accountFor: () => bridge.promise }))
    const request = { ...input, deadlineMs: 7, signal: controller.signal }
    const settled = mock((_result: unknown) => {})
    const result = askRouting(request).catch((error: unknown) => error)
    void result.then(settled)

    controller.abort(reason)
    await nextTurn()
    expect(settled).not.toHaveBeenCalled()
    expect(clearTimer).toHaveBeenCalledWith(timers[0])
    expect(timers.map(({ ms }) => ms)).toEqual([7, 500])

    bridge.resolve({ account_id: candidate.accountId })
    expect(await result).toBe(reason)
    expect(clearTimer).toHaveBeenCalledWith(timers[1])
    expect(remove).toHaveBeenCalledWith('abort', add.mock.calls[0]?.[1])
  })

  test('joins the bridge on local expiry and discards its answer', async () => {
    const { timers, clearTimer } = controlAskTimers()
    const bridge = Promise.withResolvers<unknown>()
    install(() => ({ accountFor: () => bridge.promise }))
    const settled = mock((_result: unknown) => {})
    const result = askRouting({ ...input, deadlineMs: 7 })
    void result.then(settled)

    timers[0]?.fire()
    await nextTurn()
    expect(settled).not.toHaveBeenCalled()
    expect(timers.map(({ ms }) => ms)).toEqual([7, 500])

    bridge.resolve({ account_id: candidate.accountId })
    expect(await result).toBeUndefined()
    expect(clearTimer).toHaveBeenCalledWith(timers[0])
    expect(clearTimer).toHaveBeenCalledWith(timers[1])
  })

  test.each([false, true])(
    'times out a never-settling accountFor at deadline plus grace with refusals = %p',
    async (refusals) => {
      const { timers, clearTimer, unref } = controlAskTimers()
      install(() => ({ accountFor: () => new Promise(() => {}) }))
      const pending = askRouting({ ...input, deadlineMs: 7, refusals })
      const settled = mock((_result: unknown) => {})
      void pending.then(settled)
      expect(timers.map(({ ms }) => ms)).toEqual([7])
      expect(unref).toHaveBeenCalledTimes(1)

      timers[0]?.fire()
      await nextTurn()
      expect(settled).not.toHaveBeenCalled()
      expect(timers.map(({ ms }) => ms)).toEqual([7, 500])
      expect(unref).toHaveBeenCalledTimes(2)
      timers[1]?.fire()

      expect(await pending).toBeUndefined()
      expect(clearTimer).toHaveBeenCalledWith(timers[0])
      expect(clearTimer).toHaveBeenCalledWith(timers[1])
    },
  )

  test('finds an accessor registered after module load and observes replacements', async () => {
    Reflect.deleteProperty(globalThis, symbol)
    expect(await askRouting(input)).toBeUndefined()
    answerWith({ account_id: candidate.accountId })
    expect(await askRouting(input)).toEqual({ candidate })
    install(() => null)
    expect(await askRouting(input)).toBeUndefined()
  })
})

describe('askRoutingUntilCapacity', () => {
  type CapacitySleep = NonNullable<
    Parameters<typeof askRoutingUntilCapacity>[1]['sleep']
  >
  const reset = 1_750_000_060_000
  const capacityRefusal = (resetsAtMs: number) => ({
    refused: {
      code: 'concurrency_full',
      routing_code: 'no_route',
      resets_at_ms: resetsAtMs,
    },
  })
  const selection = { account_id: candidate.accountId }

  test('advertises capacity waits only from the helper and reuses its generated id', async () => {
    let now = reset - 2000
    let capacityAsks = 0
    const { signal } = new AbortController()
    const accountFor = mock(
      async (request: Record<string, unknown>, _options: unknown) => {
        if (request.waits_for_capacity !== true) {
          return { refused: { code: 'account_selection_final' } }
        }
        capacityAsks++
        if (capacityAsks === 1) return capacityRefusal(reset)
        if (capacityAsks === 2) return capacityRefusal(reset + 3000)
        expect(now).toBe(reset + 3000)
        return selection
      },
    )
    install(() => ({ accountFor }))

    expect(await askRouting({ ...input, refusals: true })).toEqual({
      refused: { code: 'account_selection_final' },
    })
    expect(accountFor.mock.calls[0]?.[0]).not.toHaveProperty(
      'waits_for_capacity',
    )

    const sleep = mock<CapacitySleep>(async (ms) => {
      now += ms
    })
    const result = await askRoutingUntilCapacity(input, {
      now: () => now,
      signal,
      sleep,
    })
    expect(result).toEqual({ candidate })
    expect(sleep.mock.calls).toEqual([
      [2000, signal, { reason: 'capacity' }],
      [3000, signal, { reason: 'capacity' }],
    ])
    for (const [, options] of accountFor.mock.calls.slice(1)) {
      expect(options).toStrictEqual({ deadlineMs: 1500, signal })
    }
    const asks = accountFor.mock.calls.slice(1).map(([request]) => request)
    const requestId = asks[0]?.request_id
    expect(requestId).toMatch(
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
    )
    expect(asks).toEqual(
      Array(3).fill({
        provider: input.provider,
        modelId: input.modelId,
        request_id: requestId,
        refusals: true,
        waits_for_capacity: true,
        candidates: candidateView,
      }),
    )
  })

  test.each([
    ['in the past', reset + 1, 1000],
    ['due now', reset, 0],
  ] as const)(
    'retries a reset %s with the caller id',
    async (_, now, waitMs) => {
      const accountFor = mock(
        (_request: unknown): Promise<unknown> => Promise.resolve(selection),
      )
      accountFor.mockImplementationOnce(() =>
        Promise.resolve(capacityRefusal(reset)),
      )
      install(() => ({ accountFor }))
      const sleep = mock<CapacitySleep>(async () => {})
      const after = 'previous-question'
      expect(
        await askRoutingUntilCapacity(
          { ...continueAsk, after },
          { now: () => now, sleep },
        ),
      ).toEqual({ candidate })
      expect(sleep.mock.calls).toEqual([
        [waitMs, undefined, { reason: 'capacity' }],
      ])
      expect(accountFor.mock.calls).toHaveLength(2)
      for (const [request] of accountFor.mock.calls) {
        expect(request).toMatchObject({
          mode: 'continue',
          request_id: continueAsk.requestId,
          after,
          refusals: true,
          waits_for_capacity: true,
        })
      }
    },
  )

  test('retries a missing answer after a capacity refusal and returns the selection', async () => {
    let now = reset - 2000
    const { signal } = new AbortController()
    const requestId = 'capacity-wait'
    const accountFor = mock(
      async (_request: Record<string, unknown>): Promise<unknown> => selection,
    )
    accountFor.mockImplementationOnce(async () => capacityRefusal(reset))
    accountFor.mockImplementationOnce(async () => undefined)
    install(() => ({ accountFor }))
    const sleep = mock<CapacitySleep>(async (ms) => {
      now += ms
    })

    expect(
      await askRoutingUntilCapacity(
        { ...input, requestId, step: 'main' },
        { now: () => now, signal, sleep },
      ),
    ).toEqual({ candidate })
    expect(sleep.mock.calls).toEqual([
      [2000, signal, { reason: 'capacity' }],
      [1000, signal, { reason: 'no_answer' }],
    ])
    expect(
      accountFor.mock.calls.map(([request]) => request.request_id),
    ).toEqual([requestId, requestId, requestId])
    for (const [request] of accountFor.mock.calls) {
      expect(request).toHaveProperty('step', 'main')
    }
  })

  test('throws the abort reason while waiting after a missing capacity answer', async () => {
    const controller = new AbortController()
    const reason = new Error('request cancelled')
    const accountFor = mock(async (): Promise<unknown> => selection)
    accountFor.mockImplementationOnce(async () => capacityRefusal(reset))
    accountFor.mockImplementationOnce(async () => undefined)
    install(() => ({ accountFor }))
    const sleep = mock<CapacitySleep>(async () => controller.abort(reason))
    sleep.mockImplementationOnce(async () => {})

    await expect(
      askRoutingUntilCapacity(input, {
        now: () => reset - 2000,
        signal: controller.signal,
        sleep,
      }),
    ).rejects.toBe(reason)
    expect(sleep.mock.calls).toEqual([
      [2000, controller.signal, { reason: 'capacity' }],
      [1000, controller.signal, { reason: 'no_answer' }],
    ])
    expect(accountFor).toHaveBeenCalledTimes(2)
  })

  test('joins an in-flight capacity ask on abort and does not re-ask', async () => {
    const controller = new AbortController()
    const reason = new Error('request cancelled')
    const bridge = Promise.withResolvers<unknown>()
    const accountFor = mock(
      (_request: unknown, _options: unknown) => bridge.promise,
    )
    install(() => ({ accountFor }))
    const pending = askRoutingUntilCapacity(input, {
      signal: controller.signal,
    })
    const settled = mock((_result: unknown) => {})
    const result = pending.catch((error: unknown) => error)
    void result.then(settled)

    expect(accountFor).toHaveBeenCalledTimes(1)
    controller.abort(reason)
    await nextTurn()
    expect(settled).not.toHaveBeenCalled()

    bridge.resolve(capacityRefusal(reset))
    expect(await result).toBe(reason)
    expect(accountFor.mock.calls[0]?.[1]).toHaveProperty(
      'signal',
      controller.signal,
    )
    expect(accountFor).toHaveBeenCalledTimes(1)
  })

  test('joins an injected wait on abort before rejecting', async () => {
    const controller = new AbortController()
    const reason = new Error('request cancelled')
    const entered = Promise.withResolvers<void>()
    const waiting = Promise.withResolvers<void>()
    const accountFor = mock(async () => capacityRefusal(reset))
    install(() => ({ accountFor }))
    const sleep = mock((_ms: number, _signal: AbortSignal | undefined) => {
      entered.resolve()
      return waiting.promise
    })
    const pending = askRoutingUntilCapacity(input, {
      now: () => reset - 2000,
      signal: controller.signal,
      sleep,
    })
    await entered.promise
    expect(sleep).toHaveBeenCalledWith(2000, controller.signal, {
      reason: 'capacity',
    })
    const settled = mock((_result: unknown) => {})
    const rejected = pending.catch((error: unknown) => error)
    void rejected.then(settled)
    controller.abort(reason)
    await nextTurn()
    expect(settled).not.toHaveBeenCalled()
    waiting.resolve()
    expect(await rejected).toBe(reason)
    expect(accountFor).toHaveBeenCalledTimes(1)
  })

  test('aborts between asks after the wait resolves', async () => {
    const controller = new AbortController()
    const accountFor = mock(async () => capacityRefusal(reset))
    install(() => ({ accountFor }))
    const sleep = mock(async () => {
      queueMicrotask(() => controller.abort())
    })
    await expect(
      askRoutingUntilCapacity(input, {
        now: () => reset - 2000,
        signal: controller.signal,
        sleep,
      }),
    ).rejects.toHaveProperty('name', 'AbortError')
    expect(sleep).toHaveBeenCalledTimes(1)
    expect(accountFor).toHaveBeenCalledTimes(1)
  })

  test('offers the current candidates on every repeated ask of a continue', async () => {
    const other = { accountId: 'other-account', credentialId: 'other-login' }
    const views: unknown[] = []
    const accountFor = mock(async (request: Record<string, unknown>) => {
      views.push((request.candidates as { accounts: unknown }).accounts)
      expect(request).toMatchObject({
        mode: 'continue',
        request_id: 'question',
        after: 'before',
        waits_for_capacity: true,
      })
      if (views.length < 4)
        return {
          refused: {
            code: 'concurrency_full',
            reason: 'saved_reset',
            resets_at_ms: reset,
          },
        }
      return { account_id: other.accountId }
    })
    install(() => ({ accountFor }))
    const sleep = mock<CapacitySleep>(async () => {})
    const lists = [[], [candidate], [candidate, other]]
    expect(
      await askRoutingUntilCapacity(
        {
          ...input,
          mode: 'continue',
          requestId: 'question',
          after: 'before',
          exhausted: {
            accountId: candidate.accountId,
            credentialId: candidate.credentialId,
            limitWindow: 'five_hour',
            observedAtMs: reset - 1,
          },
        },
        {
          now: () => reset - 1000,
          sleep,
          currentCandidates: async () => lists.shift() ?? [],
        },
      ),
    ).toEqual({ candidate: other })
    expect(sleep.mock.calls).toEqual(
      Array(3).fill([
        1000,
        undefined,
        { reason: 'capacity', cause: 'saved_reset' },
      ]),
    )
    const [shown] = candidateView.accounts
    expect(views).toEqual([
      [shown],
      [],
      [shown],
      [shown, { account_id: 'other-account', credential_id: 'other-login' }],
    ])
  })

  test('a first ask whose candidates all went away during the wait offers none', async () => {
    const views: unknown[] = []
    install(() => ({
      accountFor: async (request: Record<string, unknown>) => {
        views.push((request.candidates as { accounts: unknown })?.accounts)
        return views.length === 1
          ? capacityRefusal(reset)
          : { refused: { code: 'account_selection_final' } }
      },
    }))
    expect(
      await askRoutingUntilCapacity(input, {
        now: () => reset,
        sleep: async () => {},
        currentCandidates: () => [],
      }),
    ).toEqual({ refused: { code: 'account_selection_final' } })
    expect(views).toEqual([candidateView.accounts, []])
  })

  test('clears the unrefed default capacity timer on abort', async () => {
    const controller = new AbortController()
    const reason = new Error('request cancelled')
    const unref = mock(() => {})
    const timer = { unref } as unknown as ReturnType<typeof setTimeout>
    const scheduled = Promise.withResolvers<void>()
    const setTimeoutOriginal = setTimeout
    const setTimer = spyOn(globalThis, 'setTimeout').mockImplementation(((
      callback: () => void,
      ms: number,
    ) => {
      if (ms !== 2000) return setTimeoutOriginal(callback, ms)
      scheduled.resolve()
      return timer
    }) as typeof setTimeout)
    const clearTimer = spyOn(globalThis, 'clearTimeout')
    const accountFor = mock(async () => capacityRefusal(reset))
    install(() => ({ accountFor }))
    const pending = askRoutingUntilCapacity(input, {
      now: () => reset - 2000,
      signal: controller.signal,
    })
    await scheduled.promise
    expect(setTimer).toHaveBeenCalledWith(expect.any(Function), 2000)
    expect(unref).toHaveBeenCalledTimes(1)
    const rejected = pending.catch((error: unknown) => error)
    controller.abort(reason)
    expect(await rejected).toBe(reason)
    expect(clearTimer).toHaveBeenCalledWith(timer)
    expect(accountFor).toHaveBeenCalledTimes(1)
  })

  test.each([
    [selection, { candidate }],
    [
      { refused: { code: 'account_limit_exhausted' } },
      { refused: { code: 'account_limit_exhausted' } },
    ],
    [null, undefined],
    [undefined, undefined],
  ] as const)(
    'returns a non-capacity answer without waiting: %p',
    async (answer, expected) => {
      const accountFor = mock(async () => answer)
      install(() => ({ accountFor }))
      const sleep = mock(async () => {})
      expect(
        await askRoutingUntilCapacity(input, { now: () => reset, sleep }),
      ).toEqual(expected)
      expect(accountFor).toHaveBeenCalledTimes(1)
      expect(sleep).not.toHaveBeenCalled()
    },
  )
})

describe('askRoutingUntilCapacity selection waits', () => {
  type CapacitySleep = NonNullable<
    Parameters<typeof askRoutingUntilCapacity>[1]['sleep']
  >
  const reset = 1_750_000_060_000
  const selection = { account_id: candidate.accountId }
  const unavailable = (retryAfterSecs?: unknown) => ({
    refused: {
      code: 'account_selection_refused',
      routing_code: 'account_selection_unavailable',
      ...(retryAfterSecs === undefined
        ? {}
        : { retry_after_secs: retryAfterSecs }),
    },
  })
  const waiting = { ...input, waitsForSelection: true }

  test('decodes the unavailable refusal members for any opted-in ask', async () => {
    answerWith(unavailable(4))
    expect(await askRouting({ ...input, refusals: true })).toEqual({
      refused: {
        code: 'account_selection_refused',
        routingCode: 'account_selection_unavailable',
        retryAfterSecs: 4,
      },
    })
  })

  test('sends waits_for_selection only from the helper and only when requested', async () => {
    const accountFor = mock(
      async (_request: Record<string, unknown>): Promise<unknown> => selection,
    )
    install(() => ({ accountFor }))

    await askRoutingUntilCapacity(input, {})
    await askRouting({ ...waiting, refusals: true })
    await askRoutingUntilCapacity({ ...waiting, waitsForSelection: false }, {})
    await askRoutingUntilCapacity(
      // A continue ask holds an account, so the flag never reaches the wire.
      { ...continueAsk, waitsForSelection: true } as unknown as typeof input,
      {},
    )
    for (const [request] of accountFor.mock.calls) {
      expect(request).not.toHaveProperty('waits_for_selection')
    }

    accountFor.mockClear()
    await askRoutingUntilCapacity({ ...waiting, requestId: 'first-ask' }, {})
    expect(accountFor.mock.calls[0]?.[0]).toStrictEqual({
      provider: input.provider,
      modelId: input.modelId,
      request_id: 'first-ask',
      refusals: true,
      waits_for_capacity: true,
      waits_for_selection: true,
      candidates: candidateView,
    })
  })

  test.each([
    ['the advised delay', 4, 4000],
    ['a delay below one second at one second', 0.25, 1000],
    ['a zero delay at one second', 0, 1000],
    ['a delay above thirty seconds at thirty seconds', 120, 30_000],
    ['a missing delay as one second', undefined, 1000],
    ['a negative delay as one second', -5, 1000],
    ['a non-numeric delay as one second', '4', 1000],
  ] as const)(
    're-asks with the same id after %s and returns the account',
    async (_, retryAfterSecs, waitMs) => {
      const { signal } = new AbortController()
      const accountFor = mock(
        async (_request: Record<string, unknown>): Promise<unknown> =>
          selection,
      )
      accountFor.mockImplementationOnce(async () => unavailable(retryAfterSecs))
      install(() => ({ accountFor }))
      const sleep = mock<CapacitySleep>(async () => {})

      expect(
        await askRoutingUntilCapacity(
          { ...waiting, step: 'main' },
          {
            now: () => reset,
            signal,
            sleep,
          },
        ),
      ).toEqual({ candidate })
      expect(sleep.mock.calls).toEqual([
        [waitMs, signal, { reason: 'selection' }],
      ])
      const ids = accountFor.mock.calls.map(([request]) => request.request_id)
      expect(ids).toHaveLength(2)
      expect(ids[0]).toBeString()
      expect(ids[1]).toBe(ids[0])
      for (const [request] of accountFor.mock.calls) {
        expect(request).toHaveProperty('waits_for_selection', true)
        expect(request).toHaveProperty('step', 'main')
      }
    },
  )

  test.each([
    [
      'another refusal',
      { refused: { code: 'account_selection_final' } },
      { refused: { code: 'account_selection_final' } },
    ],
    [
      'a refusal with another routing code',
      {
        refused: {
          code: 'account_selection_refused',
          routing_code: 'no_route',
          retry_after_secs: 3,
        },
      },
      {
        refused: {
          code: 'account_selection_refused',
          routingCode: 'no_route',
          retryAfterSecs: 3,
        },
      },
    ],
    ['a missing answer', undefined, undefined],
  ] as const)('stops a selection wait on %s', async (_, answer, expected) => {
    const accountFor = mock(async (): Promise<unknown> => answer)
    accountFor.mockImplementationOnce(async () => unavailable(2))
    install(() => ({ accountFor }))
    const sleep = mock<CapacitySleep>(async () => {})

    expect(
      await askRoutingUntilCapacity(waiting, { now: () => reset, sleep }),
    ).toEqual(expected)
    expect(sleep.mock.calls).toEqual([
      [2000, undefined, { reason: 'selection' }],
    ])
    expect(accountFor).toHaveBeenCalledTimes(2)
  })

  test('returns the unavailable refusal as-is without the flag', async () => {
    const accountFor = mock(async (): Promise<unknown> => unavailable(2))
    install(() => ({ accountFor }))
    const sleep = mock<CapacitySleep>(async () => {})

    expect(
      await askRoutingUntilCapacity(input, { now: () => reset, sleep }),
    ).toEqual({
      refused: {
        code: 'account_selection_refused',
        routingCode: 'account_selection_unavailable',
        retryAfterSecs: 2,
      },
    })
    expect(accountFor).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()
  })

  test('lets each answer decide the next wait when capacity and selection mix', async () => {
    let now = reset - 2000
    const accountFor = mock(async (): Promise<unknown> => selection)
    accountFor.mockImplementationOnce(async () => unavailable(3))
    accountFor.mockImplementationOnce(async () => ({
      refused: { code: 'concurrency_full', resets_at_ms: now + 5000 },
    }))
    accountFor.mockImplementationOnce(async () => unavailable(8))
    // A capacity refusal was already seen, so silence is retried as before.
    accountFor.mockImplementationOnce(async () => undefined)
    install(() => ({ accountFor }))
    const sleep = mock<CapacitySleep>(async (ms) => {
      now += ms
    })

    expect(
      await askRoutingUntilCapacity(waiting, { now: () => now, sleep }),
    ).toEqual({ candidate })
    expect(sleep.mock.calls).toEqual([
      [3000, undefined, { reason: 'selection' }],
      [5000, undefined, { reason: 'capacity' }],
      [8000, undefined, { reason: 'selection' }],
      [1000, undefined, { reason: 'no_answer' }],
    ])
    expect(accountFor).toHaveBeenCalledTimes(5)
  })

  test('throws the abort reason from a selection wait and does not re-ask', async () => {
    const controller = new AbortController()
    const reason = new Error('request cancelled')
    const accountFor = mock(async (): Promise<unknown> => unavailable(30))
    install(() => ({ accountFor }))
    const pending = askRoutingUntilCapacity(waiting, {
      signal: controller.signal,
    })
    const rejected = pending.catch((error: unknown) => error)
    await nextTurn()
    expect(accountFor).toHaveBeenCalledTimes(1)
    controller.abort(reason)
    expect(await rejected).toBe(reason)
    expect(accountFor).toHaveBeenCalledTimes(1)
  })
})

describe('reportRouting transient backoff', () => {
  const backoff = {
    kind: 'transient_backoff',
    sessionId: 'session',
    accountId: 'vault-account',
    retryAtMs: 1700000005000,
  } satisfies ReportRoutingInput

  test('sends the exact payload through the session handle', () => {
    const report = mock((_payload: unknown) => {})
    const handle = { report }
    const accessor = mock((_sessionId: string) => handle)
    install(accessor)
    const full = {
      ...backoff,
      credentialId: 'c'.repeat(256),
      providerCode: ' RATE_LIMIT/Busy '.padEnd(128, 'x'),
      ignored: 'not forwarded',
    }
    expect(reportRouting(full)).toBeUndefined()
    expect(reportRouting(backoff)).toBeUndefined()
    expect(accessor.mock.calls).toEqual([['session'], ['session']])
    expect(report.mock.contexts).toEqual([handle, handle])
    expect(report.mock.calls).toStrictEqual([
      [
        {
          kind: 'transient_backoff',
          account_id: 'vault-account',
          credential_id: full.credentialId,
          retry_at_ms: 1700000005000,
          provider_code: full.providerCode,
        },
      ],
      [
        {
          kind: 'transient_backoff',
          account_id: 'vault-account',
          retry_at_ms: 1700000005000,
        },
      ],
    ])
  })

  test.each([
    ['sessionId', ''],
    ['sessionId', 1],
    ['accountId', ''],
    ['accountId', null],
    ['retryAtMs', undefined],
    ['retryAtMs', '1700000005000'],
    ['retryAtMs', 0],
    ['retryAtMs', -1],
    ['retryAtMs', 1.5],
    ['retryAtMs', Infinity],
    ['retryAtMs', Number.MAX_SAFE_INTEGER + 1],
    ['credentialId', null],
    ['credentialId', ''],
    ['credentialId', 'x'.repeat(257)],
    ['credentialId', 'bad\u0080credential'],
    ['providerCode', null],
    ['providerCode', ''],
    ['providerCode', 'x'.repeat(129)],
    ['providerCode', 'bad\ncode'],
  ])('drops the whole backoff when %s is invalid: %p', (field, value) => {
    const report = mock((_payload: unknown) => {})
    install(() => ({ report }))
    reportRouting({ ...backoff, [field]: value } as ReportRoutingInput)
    expect(report).not.toHaveBeenCalled()
  })
})

describe('reportRouting', () => {
  const served = {
    sessionId: 'session',
    accountId: candidate.accountId,
    credentialId: candidate.credentialId,
    outcome: 'served' as const,
    headers: { 'anthropic-ratelimit-requests-remaining': '9' },
  }

  test('does nothing without an accessor or handle', () => {
    Reflect.deleteProperty(globalThis, symbol)
    expect(reportRouting(served)).toBeUndefined()
    install('not an accessor')
    expect(reportRouting(served)).toBeUndefined()
    install(() => null)
    expect(reportRouting(served)).toBeUndefined()
    install(() => ({}))
    expect(reportRouting(served)).toBeUndefined()
  })

  test('sends nothing for an invalid exhausted window', () => {
    const report = mock((_payload: unknown) => {})
    install(() => ({ report }))
    expect(
      reportRouting({
        ...served,
        outcome: 'exhausted',
        window: 'non-gemini:5h',
      } as unknown as ReportRoutingInput),
    ).toBeUndefined()
    expect(report).not.toHaveBeenCalled()
  })

  test.each(['five_hour', 'seven_day', '1d', '', null, undefined, 5])(
    'rejects unsupported exhausted window %j',
    (window) => {
      const report = mock((_payload: unknown) => {})
      install(() => ({ report }))
      expect(
        reportRouting({
          ...served,
          outcome: 'exhausted',
          window,
        } as unknown as ReportRoutingInput),
      ).toBeUndefined()
      expect(report).not.toHaveBeenCalled()
    },
  )

  test.each([
    '',
    ':non-gemini',
    'non-gemini:5h',
    'non-gemini:',
    'Fable',
    'a'.repeat(65),
    'pool name',
    null,
    0,
    false,
    {},
  ])('sends nothing for invalid exhausted pool %j', (pool) => {
    const report = mock((_payload: unknown) => {})
    install(() => ({ report }))
    expect(
      reportRouting({
        ...served,
        outcome: 'exhausted',
        window: '5h',
        pool,
      } as unknown as ReportRoutingInput),
    ).toBeUndefined()
    expect(report).not.toHaveBeenCalled()
  })

  test('sends an exhausted pool name of 64 characters unchanged', () => {
    const report = mock((_payload: unknown) => {})
    install(() => ({ report }))
    const pool = 'a'.repeat(64)
    reportRouting({
      ...served,
      outcome: 'exhausted',
      window: '5h',
      pool,
    })
    expect(report.mock.calls).toEqual([
      [
        {
          account_id: 'vault-account',
          credential_id: 'vault-credential',
          outcome: 'exhausted',
          window: '5h',
          pool,
        },
      ],
    ])
  })

  test('sends only contract fields for a credential refusal', () => {
    const report = mock((_payload: unknown) => {})
    const handle = { report }
    const routing = mock((_sessionId: string) => handle)
    install(routing)
    expect(
      reportRouting({
        ...served,
        outcome: 'credential_refused',
        providerCode: 'prepaid_balance_exhausted',
        token: 'must not be sent',
        email: 'must not be sent',
        label: 'must not be sent',
        status: 402,
        message: 'must not be sent',
      } as ReportRoutingInput),
    ).toBeUndefined()
    expect(report.mock.calls).toEqual([
      [
        {
          account_id: 'vault-account',
          credential_id: 'vault-credential',
          outcome: 'credential_refused',
          provider_code: 'prepaid_balance_exhausted',
        },
      ],
    ])
    expect(report.mock.contexts).toEqual([handle])
    expect(routing.mock.calls).toEqual([['session']])
  })

  test.each(['a', 'a'.repeat(64), 'balance.v1-exhausted_0'])(
    'sends a credential refusal provider code %j unchanged',
    (providerCode) => {
      const report = mock((_payload: unknown) => {})
      install(() => ({ report }))
      reportRouting({
        ...served,
        outcome: 'credential_refused',
        providerCode,
      })
      expect(report.mock.calls).toEqual([
        [
          {
            account_id: 'vault-account',
            credential_id: 'vault-credential',
            outcome: 'credential_refused',
            provider_code: providerCode,
          },
        ],
      ])
    },
  )

  test.each([
    'bad:code',
    'a'.repeat(65),
    'Prepaid_balance_exhausted',
    'balance exhausted',
    '',
    undefined,
    null,
    402,
    false,
    {},
  ])(
    'sends nothing for an invalid credential refusal provider code %j',
    (providerCode) => {
      const report = mock((_payload: unknown) => {})
      install(() => ({ report }))
      expect(
        reportRouting({
          ...served,
          outcome: 'credential_refused',
          providerCode,
        } as unknown as ReportRoutingInput),
      ).toBeUndefined()
      expect(report).not.toHaveBeenCalled()
    },
  )

  test.each([undefined, '', null, 0])(
    'sends nothing for a credential refusal with a missing or invalid credential id %j',
    (credentialId) => {
      const report = mock((_payload: unknown) => {})
      install(() => ({ report }))
      expect(
        reportRouting({
          sessionId: 'session',
          accountId: candidate.accountId,
          ...(credentialId !== undefined ? { credentialId } : {}),
          outcome: 'credential_refused',
          providerCode: 'prepaid_balance_exhausted',
        } as unknown as ReportRoutingInput),
      ).toBeUndefined()
      expect(report).not.toHaveBeenCalled()
    },
  )

  test('sends only contract fields for served and pool exhausted outcomes', () => {
    const report = mock((_payload: unknown) => {})
    const handle = { report }
    const routing = mock((_sessionId: string) => handle)
    install(routing)
    reportRouting({
      ...served,
      token: 'must not be sent',
      email: 'must not be sent',
      label: 'must not be sent',
      window: 'must not be sent',
      pool: 'must not be sent',
      resetsAt: 123,
    } as ReportRoutingInput)
    reportRouting({
      ...served,
      outcome: 'exhausted',
      window: '7d',
      pool: 'non-gemini',
      resetsAt: 1_800_000_000_000,
    })
    expect(report.mock.calls).toEqual([
      [
        {
          account_id: 'vault-account',
          credential_id: 'vault-credential',
          outcome: 'served',
          headers: { 'anthropic-ratelimit-requests-remaining': '9' },
        },
      ],
      [
        {
          account_id: 'vault-account',
          credential_id: 'vault-credential',
          outcome: 'exhausted',
          window: '7d',
          pool: 'non-gemini',
          resets_at: 1_800_000_000_000,
        },
      ],
    ])
    expect(report.mock.contexts).toEqual([handle, handle])
    expect(routing.mock.calls).toEqual([['session'], ['session']])
    expect(
      report.mock.calls.map(([payload]) => JSON.stringify(payload)),
    ).toEqual([
      '{"account_id":"vault-account","credential_id":"vault-credential","outcome":"served","headers":{"anthropic-ratelimit-requests-remaining":"9"}}',
      '{"account_id":"vault-account","credential_id":"vault-credential","outcome":"exhausted","window":"7d","pool":"non-gemini","resets_at":1800000000000}',
    ])
  })

  test('treats an explicitly undefined pool as whole-account exhaustion', () => {
    // Callers often spread an optional field (`pool: maybePool`); that must not
    // drop a valid whole-account report.
    const report = mock((_payload: unknown) => {})
    install(() => ({ report }))
    reportRouting({
      ...served,
      outcome: 'exhausted',
      window: '7d',
      pool: undefined,
    } as ReportRoutingInput)
    expect(report).toHaveBeenCalledTimes(1)
    expect(report.mock.calls[0]?.[0]).not.toHaveProperty('pool')
  })

  test('omits pool for whole-account exhaustion and preserves header values', () => {
    const sent: unknown[] = []
    install(() => ({
      report: (payload: unknown) => {
        sent.push(payload)
      },
    }))
    const headers = {
      'x-ratelimit-reset': ' 001.500 ',
      'x-ratelimit-remaining': '0',
    }
    reportRouting({
      sessionId: 'session',
      accountId: 'vault-account',
      outcome: 'served',
      headers,
    })
    reportRouting({
      sessionId: 'session',
      accountId: 'vault-account',
      outcome: 'exhausted',
      window: '5h',
    })
    expect(sent).toEqual([
      { account_id: 'vault-account', outcome: 'served', headers },
      { account_id: 'vault-account', outcome: 'exhausted', window: '5h' },
    ])
    expect(sent.map((payload) => JSON.stringify(payload))).toEqual([
      '{"account_id":"vault-account","outcome":"served","headers":{"x-ratelimit-reset":" 001.500 ","x-ratelimit-remaining":"0"}}',
      '{"account_id":"vault-account","outcome":"exhausted","window":"5h"}',
    ])
    expect((sent[0] as { headers: unknown }).headers).toBe(headers)
  })

  test('ignores throwing global getters, accessors, methods and rejected reports', async () => {
    Object.defineProperty(globalThis, symbol, {
      configurable: true,
      get() {
        throw new Error('getter failed')
      },
    })
    expect(() => reportRouting(served)).not.toThrow()
    install(() => {
      throw new Error('accessor failed')
    })
    expect(() => reportRouting(served)).not.toThrow()
    install(() => ({
      get report() {
        throw new Error('report getter failed')
      },
    }))
    expect(() => reportRouting(served)).not.toThrow()
    install(() => ({
      report() {
        throw new Error('report failed')
      },
    }))
    expect(() => reportRouting(served)).not.toThrow()
    install(() => ({
      report: () => Promise.reject(new Error('rejected report')),
    }))
    expect(reportRouting(served)).toBeUndefined()
    await Promise.resolve()
  })

  test('returns immediately even when report never settles, including late registration', () => {
    Reflect.deleteProperty(globalThis, symbol)
    expect(reportRouting(served)).toBeUndefined()
    const report = mock(() => new Promise(() => {}))
    install(() => ({ report }))
    expect(reportRouting(served)).toBeUndefined()
    expect(report).toHaveBeenCalledTimes(1)
  })
})
