import {
  afterEach,
  beforeEach,
  describe,
  expect,
  type Mock,
  mock,
  spyOn,
  test,
} from 'bun:test'
import { hasUnsafeWording } from '../../src/limits/wording.js'
import {
  AccountUnavailableError,
  ATTEMPT_HEADER,
  type ChooseAccountInput,
  type ChooseAccountResult,
  formatLocalRateLimitMessage,
  type InstallOpenCode2AuthOptions,
  installOpenCode2Auth,
  LOCAL_RATE_LIMIT_MESSAGE,
  MAX_RETRY_HOLD_MS,
  MAX_TERMINAL_HOLD_MS,
  type OpenCode2AuthAdapter,
  OpenCode2AuthError,
  type OpenCode2AuthEvents,
  placeholderSecret,
  type RequestRateLimit,
} from '../../src/opencode2/index.js'
import {
  fakeAdapter,
  fakeHost,
  PROVIDER,
  scopeFor,
  type TestQuota,
} from './fake-host.js'

type Adapter = OpenCode2AuthAdapter<TestQuota, unknown, ChooseAccountResult>
type Decision = { retry: false } | { retry: true; delay: number }
const scope = scopeFor('primary', 'ses_local_limit')
const url = 'https://provider.invalid/messages'
const placeholder = placeholderSecret(PROVIDER)
const local = {
  rateLimited: { retryAfterMs: 1_234, reason: 'all-accounts-limited' },
} satisfies RequestRateLimit
const hostDecision: Decision = { retry: true, delay: 2_000 }
const noAccount = {
  kind: 'no-account',
  message: `${PROVIDER} primary request refused (no-account)`,
}

async function setup(
  choose: Adapter['chooseAccount'] = () => local,
  overrides: Partial<Adapter> = {},
  options: InstallOpenCode2AuthOptions = {},
) {
  const host = fakeHost()
  const choices: ChooseAccountInput[] = []
  const drops = mock<NonNullable<Adapter['dropChoice']>>(() => {})
  const lastChoice = () => {
    const input = choices.at(-1)
    if (!input) throw new Error('Expected the installer to call chooseAccount')
    return input
  }
  const info = mock(() => {})
  const retries: OpenCode2AuthEvents<TestQuota>['retry'][] = []
  const adapter: Adapter = {
    ...fakeAdapter().adapter,
    chooseAccount(input) {
      choices.push(input)
      return choose(input)
    },
    dropChoice: drops,
    ...overrides,
  }
  const auth = await installOpenCode2Auth(host.ctx, adapter, {
    logger: { warn() {}, info },
    gateOnPlaceholder: {
      credential: (headers) =>
        headers.get('authorization')?.replace(/^Bearer /, ''),
    },
    ...options,
  })
  auth.on('retry', (event) => {
    retries.push(event)
  })
  const model = (requestScope = scope) =>
    host.fire('model.request', {
      ...requestScope,
      headers: {} as Record<string, string>,
    })
  const send = async (
    supportsReply = true,
    credential = placeholder,
    requestScope = scope,
  ) => {
    const { headers } = await model(requestScope)
    const draft: typeof scope & {
      request: Request
      response?: Response | undefined
    } = {
      ...requestScope,
      request: new Request(url, {
        headers: { ...headers, authorization: `Bearer ${credential}` },
      }),
      ...(supportsReply ? { response: undefined } : {}),
    }
    return host.fire('http.request', draft)
  }
  const respond = (request: Request, response: Response) =>
    host.fire('http.response', { ...scope, request, response })
  const reply = async () => {
    const { request, response } = await send()
    if (!response) throw new Error('Expected the installer to reply locally')
    return respond(request, response)
  }
  const retry = (decision: Decision = hostDecision, attempt = 2) =>
    host.fire('retry', {
      ...scope,
      decision,
      attempt,
      error: {
        type: 'provider.error',
        status: 429,
        message: LOCAL_RATE_LIMIT_MESSAGE,
      },
    })
  return {
    host,
    auth,
    choices,
    lastChoice,
    drops,
    info,
    retries,
    model,
    send,
    respond,
    reply,
    retry,
  }
}

test('the reply is local when only limited accounts are left after an unavailable one', async () => {
  const fx = await setup(
    (input) => (input.unavailableAccountId ? local : 'A'),
    {
      accountHeaders: () => {
        throw new AccountUnavailableError('A needs a sign-in')
      },
    },
  )
  try {
    expect((await fx.reply()).response.status).toBe(429)
    expect(fx.choices).toHaveLength(2)
    expect(fx.drops.mock.calls.map(([c]) => c.accountId)).toEqual(['A'])
  } finally {
    await fx.auth.dispose()
  }
})

for (const [retryAfterMs, ms, seconds] of [
  [15, '1000', '1'],
  [1_234, '1234', '2'],
  [9_000_000, '900000', '900'],
] as const) {
  test(`local HTTP 429 advertises ${ms} ms and ${seconds} s for a ${retryAfterMs} ms wait`, async () => {
    const fx = await setup(() => ({
      rateLimited: { ...local.rateLimited, retryAfterMs },
    }))
    try {
      const { response } = await fx.reply()
      expect(response.status).toBe(429)
      expect(response.headers.get('content-type')).toBe('application/json')
      expect(response.headers.get('retry-after-ms')).toBe(ms)
      expect(response.headers.get('retry-after')).toBe(seconds)
      expect(await response.json()).toEqual({
        type: 'error',
        error: { type: 'rate_limit_error', message: LOCAL_RATE_LIMIT_MESSAGE },
      })
      expect(fx.info).toHaveBeenCalledTimes(1)
      expect(fx.info).toHaveBeenCalledWith(
        'opencode2 auth local rate limit reply',
        {
          sessionID: scope.sessionID,
          transport: 'http',
          reason: local.rateLimited.reason,
        },
      )
    } finally {
      await fx.auth.dispose()
    }
  })
}

const messageNow = Date.UTC(2030, 0, 31, 23, 58)
const resetWithSeconds = Date.UTC(2030, 0, 31, 23, 59, 1)

describe('local HTTP 429 reset message', () => {
  let clock: Mock<typeof Date.now>
  beforeEach(() => {
    clock = spyOn(Date, 'now').mockReturnValue(messageNow)
  })
  afterEach(() => {
    clock.mockRestore()
  })

  test.each([
    ['rounds up across midnight', resetWithSeconds, '2030-02-01 00:00'],
    [
      'accepts the exact bound',
      messageNow + MAX_TERMINAL_HOLD_MS,
      '2030-02-08 23:58',
    ],
  ])('%s', async (_label, resetAt, utc) => {
    const fx = await setup(() => ({
      rateLimited: { ...local.rateLimited, resetAt },
    }))
    try {
      const { response } = await fx.reply()
      expect(response.status).toBe(429)
      expect(response.headers.get('retry-after-ms')).toBe('1234')
      expect(response.headers.get('retry-after')).toBe('2')
      expect(await response.json()).toEqual({
        type: 'error',
        error: {
          type: 'rate_limit_error',
          message: `No account can serve this request until ${utc} UTC, when the earliest limit resets.`,
        },
      })
    } finally {
      await fx.auth.dispose()
    }
  })

  test.each([
    ['absent', {}],
    ['past', { resetAt: messageNow - 1 }],
    ['now', { resetAt: messageNow }],
    ['NaN', { resetAt: NaN }],
    ['infinite', { resetAt: Infinity }],
    ['beyond the bound', { resetAt: messageNow + MAX_TERMINAL_HOLD_MS + 1 }],
  ])('uses the generic message when resetAt is %s', async (_label, reset) => {
    const fx = await setup(() => ({
      rateLimited: { ...local.rateLimited, ...reset },
    }))
    try {
      const { response } = await fx.reply()
      expect(await response.json()).toEqual({
        type: 'error',
        error: { type: 'rate_limit_error', message: LOCAL_RATE_LIMIT_MESSAGE },
      })
    } finally {
      await fx.auth.dispose()
    }
  })
})

test('both local reply messages avoid unsafe triggers and OpenCode quota phrases', () => {
  expect(LOCAL_RATE_LIMIT_MESSAGE).toBe(
    'No account can serve this request right now. It is tried again after a short wait.',
  )
  // OpenCode v2.4.5 packages/ai/src/provider-error.ts:142-146,244-249:
  // This text match turns an HTTP 429 into non-retryable QuotaExceeded.
  const quotaText =
    /insufficient[-_\s]?(?:quota|balance)|(?<!token_)quota[-_\s]?exceeded|budget exceeded|usage limit|(?<!rate[-_\s]?)limit exhausted|package has expired|plan does not yet include/i
  for (const message of [
    LOCAL_RATE_LIMIT_MESSAGE,
    formatLocalRateLimitMessage(resetWithSeconds, messageNow),
  ]) {
    expect(hasUnsafeWording(message)).toBe(false)
    expect(message).not.toMatch(quotaText)
  }
})

test('ungated HTTP binds a local reply to its model attempt even after another selection', async () => {
  let choice: ChooseAccountResult = local
  const fx = await setup(() => choice, {}, { gateOnPlaceholder: undefined })
  try {
    const first = await fx.model()
    choice = 'A'
    await fx.model()
    const draft = await fx.host.fire('http.request', {
      ...scope,
      request: new Request(url, {
        headers: { ...first.headers, authorization: `Bearer ${placeholder}` },
      }),
      response: undefined as Response | undefined,
    })
    expect(draft.response?.status).toBe(429)
    expect(draft.request.headers.has(ATTEMPT_HEADER)).toBe(false)
    expect(fx.choices.map(({ phase }) => phase)).toEqual(['request', 'request'])
  } finally {
    await fx.auth.dispose()
  }
})

for (const transport of [
  'older HTTP',
  'inherited response',
  'WebSocket',
] as const) {
  test(`${transport} refuses a local result as today's no-account error`, async () => {
    const fx = await setup()
    try {
      const refused =
        transport === 'WebSocket'
          ? fx.host.fire('experimental.ws.handshake', {
              ...scope,
              url: 'wss://provider.invalid/messages',
              headers: { authorization: `Bearer ${placeholder}` },
            })
          : transport === 'inherited response'
            ? fx.host.fire(
                'http.request',
                Object.setPrototypeOf(
                  {
                    ...scope,
                    request: new Request(url, {
                      headers: { authorization: `Bearer ${placeholder}` },
                    }),
                  },
                  { response: undefined },
                ),
              )
            : fx.send(false)
      const error: unknown = await refused.catch((caught: unknown) => caught)
      expect(error).toBeInstanceOf(OpenCode2AuthError)
      expect(error).toMatchObject(noAccount)
      expect((await fx.retry()).decision).toEqual({ retry: false })
      expect(fx.retries.at(-1)?.reason).toBe('no-account')
      expect(fx.choices.map(({ phase }) => phase)).toEqual(['request'])
    } finally {
      await fx.auth.dispose()
    }
  })
}

test('Thalamus owns the wait even on HTTP that supports local replies', async () => {
  const fx = await setup()
  const previous = process.env.CORTEXKIT_VAULT_HOST
  process.env.CORTEXKIT_VAULT_HOST = 'thalamus'
  try {
    await expect(fx.send()).rejects.toMatchObject(noAccount)
    expect((await fx.retry()).decision).toEqual({ retry: false })
    expect(fx.choices.map(({ phase }) => phase)).toEqual(['request'])
  } finally {
    if (previous === undefined) delete process.env.CORTEXKIT_VAULT_HOST
    else process.env.CORTEXKIT_VAULT_HOST = previous
    await fx.auth.dispose()
  }
})

test('local response bypasses account callbacks and survives a late response hook after dispose', async () => {
  const unexpected = mock((): never => {
    throw new Error('Local response reached an account callback')
  })
  const fx = await setup(() => local, {
    accountHeaders: unexpected,
    answeredBy: unexpected,
    quotaFromHeaders: unexpected,
    limitFromResponse: unexpected,
    limitFromError: unexpected,
    rewriteRequest: unexpected,
    rewriteResponse: unexpected,
    responseRetry: unexpected,
    inspectEvent: unexpected,
    onAttemptEnd: unexpected,
  })
  fx.auth.on('select', unexpected)
  fx.auth.on('limit', unexpected)
  fx.auth.on('quota', unexpected)
  try {
    await fx.reply()
    expect((await fx.retry()).decision).toBe(hostDecision)
    const { request, response } = await fx.send()
    if (!response) throw new Error('Expected a local 429')
    const captured = fx.host.hooks.find(({ name }) => name === 'http.response')
    if (!captured)
      throw new Error('Expected the response hook to be registered')
    await fx.auth.dispose()
    const late = { ...scope, request, response }
    await captured.callback(late as never)
    expect(late.response).toBe(response)
    expect(late.response.headers.get('retry-after')).toBe('2')
    expect(unexpected).not.toHaveBeenCalled()
    expect(fx.auth.size).toBe(0)
  } finally {
    await fx.auth.dispose()
  }
})

test.each([0, -1, Infinity, NaN])(
  'invalid request wait %s fails as no-account',
  async (retryAfterMs) => {
    const fx = await setup(() => ({
      rateLimited: { ...local.rateLimited, retryAfterMs },
    }))
    try {
      await expect(fx.send()).rejects.toMatchObject(noAccount)
    } finally {
      await fx.auth.dispose()
    }
  },
)

for (const [label, choose] of [
  ['undefined', () => undefined],
  [
    'a throw',
    () => {
      throw new Error('test chooser failure')
    },
  ],
  ['leave', () => ({ hostRetry: 'leave' })],
  ['hold', () => ({ hold: { delayMs: 42, kind: 'terminal' } })],
  ['rateLimited in retry phase', () => local],
] satisfies Array<[string, () => ChooseAccountResult]>) {
  test(`local retry with ${label} keeps the host decision and commits nothing`, async () => {
    let requestChoice: ChooseAccountResult = local
    const fx = await setup(({ phase }) =>
      phase === 'request' ? requestChoice : choose(),
    )
    try {
      await fx.reply()
      expect((await fx.retry()).decision).toBe(hostDecision)
      expect(fx.retries.at(-1)?.reason).toBe('local-limit-host-decides')
      expect(fx.choices.at(-1)).toEqual({
        providerID: PROVIDER,
        modelID: scope.model.id,
        sessionID: scope.sessionID,
        agent: scope.agent,
        kind: scope.kind,
        phase: 'retry',
        signal: expect.any(AbortSignal),
        choiceId: expect.any(String),
        hostAttempt: 2,
        localLimit: local.rateLimited,
      })
      requestChoice = 'B'
      expect((await fx.send()).request.headers.get('x-account')).toBe('B')
      expect(fx.choices.map(({ phase }) => phase)).toEqual([
        'request',
        'retry',
        'request',
      ])
      expect(fx.drops).not.toHaveBeenCalled()
    } finally {
      await fx.auth.dispose()
    }
  })
}

test('local retry can veto a retry that the host would allow', async () => {
  const fx = await setup(({ phase }) =>
    phase === 'request' ? local : { hostRetry: 'veto' },
  )
  try {
    await fx.reply()
    expect((await fx.retry()).decision).toEqual({ retry: false })
    expect(fx.retries.at(-1)?.reason).toBe('adapter-veto')
    expect(fx.drops).not.toHaveBeenCalled()
  } finally {
    await fx.auth.dispose()
  }
})

for (const [first, delayMs, kind, expected] of [
  ['local', 2_500.25, undefined, 2_501],
  ['local', MAX_TERMINAL_HOLD_MS, 'terminal', MAX_TERMINAL_HOLD_MS],
  ['local', MAX_TERMINAL_HOLD_MS + 1, 'terminal', undefined],
  ['local', MAX_RETRY_HOLD_MS + 1, undefined, undefined],
  ['provider', MAX_RETRY_HOLD_MS + 1, 'terminal', undefined],
] as const) {
  test(`${first} waitThenReselect (${kind ?? 'default'}, ${delayMs} ms) ${expected === undefined ? 'leaves' : 'overrides'} the host decision`, async () => {
    let requestChoice: ChooseAccountResult = first === 'local' ? local : 'A'
    const fx = await setup(({ phase }) =>
      phase === 'request'
        ? requestChoice
        : { waitThenReselect: { delayMs, kind } },
    )
    try {
      if (first === 'local') await fx.reply()
      else
        await fx.respond(
          (await fx.send()).request,
          new Response('provider refusal', { status: 429 }),
        )
      const { decision } = await fx.retry()
      if (expected === undefined) {
        expect(decision).toBe(hostDecision)
        expect(fx.retries.at(-1)?.reason).toBe(
          first === 'local'
            ? 'local-limit-host-decides'
            : 'host-decides-last-account',
        )
      } else {
        expect(decision).toEqual({ retry: true, delay: expected })
        expect(fx.retries.at(-1)?.reason).toBe('wait-then-reselect')
      }
      requestChoice = 'B'
      expect((await fx.send()).request.headers.get('x-account')).toBe('B')
      expect(fx.choices.map(({ phase }) => phase)).toEqual([
        'request',
        'retry',
        'request',
      ])
      expect(fx.choices.at(-1)?.localLimit).toBeUndefined()
      expect(fx.drops).not.toHaveBeenCalled()
    } finally {
      await fx.auth.dispose()
    }
  })
}

for (const supportsReply of [true, false]) {
  test(`committed local retry sends the account Authorization (own response=${supportsReply})`, async () => {
    const accountHeaders = mock(fakeAdapter().adapter.accountHeaders)
    const fx = await setup(({ phase }) => (phase === 'request' ? local : 'B'), {
      accountHeaders,
    })
    try {
      await fx.reply()
      expect((await fx.retry()).decision).toEqual({ retry: true, delay: 0 })
      expect(fx.retries.at(-1)?.reason).toBe('reroute')
      expect(accountHeaders).not.toHaveBeenCalled()
      const draft = await fx.send(supportsReply)
      expect(Object.hasOwn(draft, 'response')).toBe(supportsReply)
      expect(draft.response).toBeUndefined()
      expect(draft.request.headers.get('authorization')).toBe('Bearer tok-B')
      expect([...draft.request.headers.values()].join('\n')).not.toContain(
        placeholder,
      )
      expect(accountHeaders).toHaveBeenCalledTimes(1)
      expect(accountHeaders).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: 'B' }),
      )
      expect(fx.choices.map(({ phase }) => phase)).toEqual(['request', 'retry'])
      expect(fx.drops).not.toHaveBeenCalled()
    } finally {
      await fx.auth.dispose()
    }
  })
}

test('a changed model releases the committed local choice before choosing afresh', async () => {
  let requestChoice: ChooseAccountResult = local
  const order: string[] = []
  const dropChoice = mock<NonNullable<Adapter['dropChoice']>>(() => {
    order.push('drop')
  })
  const fx = await setup(
    ({ phase }) => {
      if (phase === 'retry') return 'B'
      if (requestChoice === 'C') order.push('choose')
      return requestChoice
    },
    { dropChoice },
  )
  try {
    await fx.reply()
    await fx.retry()
    const input = fx.lastChoice()
    requestChoice = 'C'
    const next = await fx.send(true, placeholder, {
      ...scope,
      model: { ...scope.model, id: 'other-model' },
    })
    expect(next.request.headers.get('authorization')).toBe('Bearer tok-C')
    expect(dropChoice.mock.calls).toEqual([[{ ...input, accountId: 'B' }]])
    expect(order).toEqual(['drop', 'choose'])
  } finally {
    await fx.auth.dispose()
  }
})

test('exhausted host retry budget releases the local account choice', async () => {
  const fx = await setup(({ phase }) => (phase === 'request' ? local : 'B'))
  try {
    await fx.reply()
    const noRetry = { retry: false } as const
    expect((await fx.retry(noRetry, 12)).decision).toBe(noRetry)
    expect(fx.retries.at(-1)?.reason).toBe('local-limit-host-decides')
    expect(fx.drops.mock.calls).toEqual([
      [{ ...fx.lastChoice(), accountId: 'B' }],
    ])
  } finally {
    await fx.auth.dispose()
  }
})

test('an exhausted retry budget also prevents a full local wait', async () => {
  const fx = await setup(({ phase }) =>
    phase === 'request'
      ? local
      : {
          waitThenReselect: { delayMs: MAX_TERMINAL_HOLD_MS, kind: 'terminal' },
        },
  )
  try {
    await fx.reply()
    const noRetry = { retry: false } as const
    expect((await fx.retry(noRetry, 12)).decision).toBe(noRetry)
    expect(fx.drops).not.toHaveBeenCalled()
  } finally {
    await fx.auth.dispose()
  }
})

test('local retry passes on exclusions and releases a choice of an excluded account', async () => {
  let requestChoice: ChooseAccountResult = 'A'
  const fx = await setup((input) => {
    if (input.phase === 'request') return requestChoice
    if (input.localLimit) return 'A'
    if (input.rerouteFrom?.accountId === 'A') return 'B'
  })
  const providerRefusal = () =>
    new Response('provider refusal', { status: 429 })
  try {
    await fx.respond((await fx.send()).request, providerRefusal())
    expect((await fx.retry()).decision).toEqual({ retry: true, delay: 0 })
    const second = await fx.send()
    expect(second.request.headers.get('x-account')).toBe('B')
    await fx.respond(second.request, providerRefusal())
    expect((await fx.retry(hostDecision, 3)).decision).toBe(hostDecision)
    requestChoice = local
    await fx.reply()
    expect((await fx.retry(hostDecision, 4)).decision).toBe(hostDecision)
    const input = fx.lastChoice()
    expect(input.excluded).toEqual(['A'])
    expect(input.localLimit).toEqual(local.rateLimited)
    expect(fx.drops.mock.calls).toEqual([[{ ...input, accountId: 'A' }]])
  } finally {
    await fx.auth.dispose()
  }
})

test('a foreign send during local retry choice releases the account and leaves the host decision', async () => {
  const entered = Promise.withResolvers<void>()
  const choice = Promise.withResolvers<string>()
  const fx = await setup(({ phase }) => {
    if (phase === 'request') return local
    entered.resolve()
    return choice.promise
  })
  try {
    await fx.reply()
    const retry = fx.retry()
    // Let the test fail promptly even if a regression skips the retry chooser.
    await Promise.race([entered.promise, retry])
    await fx.send(true, 'foreign-key')
    choice.resolve('B')
    expect((await retry).decision).toBe(hostDecision)
    expect(fx.retries.at(-1)?.reason).toBe('host-decides')
    expect(fx.drops.mock.calls).toEqual([
      [{ ...fx.lastChoice(), accountId: 'B' }],
    ])
  } finally {
    choice.resolve('B')
    await fx.auth.dispose()
  }
})
