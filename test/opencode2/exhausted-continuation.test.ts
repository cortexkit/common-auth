import { describe, expect, mock, test } from 'bun:test'
import type { SessionRetryDecision } from '@opencode/plugin/promise/session'
import {
  AccountLimitError,
  installOpenCode2Auth,
  type OpenCode2AuthEvents,
  placeholderSecret,
  type SameAccountRetryInput,
} from '../../src/opencode2/index.js'
import { fakeAdapter, fakeHost, PROVIDER, scopeFor, sse } from './fake-host.js'

// A reply was cut after output and is being continued on account A, which now
// reports a limit.
async function continuing(transport: 'http' | 'ws', exhausted: boolean) {
  const host = fakeHost()
  const scope = scopeFor()
  const dropChoice = mock((_input: { accountId: string }) => {})
  const limit = { reason: 'used-up', ...(exhausted && { exhausted }) }
  const { adapter, choices, plan } = fakeAdapter(undefined, {
    // A cut reply is continued; a limit is nothing this account can recover.
    retrySameAccount: (input: SameAccountRetryInput) =>
      input.limit ? undefined : { accountId: input.accountId },
    dropChoice,
  })
  adapter.limitFromResponse = ({ status }) =>
    status === 429 ? limit : undefined
  const { inspectEvent } = adapter
  adapter.inspectEvent = (event) =>
    JSON.parse(event.data).type === 'refused'
      ? { limit }
      : inspectEvent?.(event)
  adapter.limitFromError = ({ type }) =>
    type === 'provider.rate-limit' ? limit : undefined
  const auth = await installOpenCode2Auth(host.ctx, adapter, {
    hostRetryLimit: 4,
  })
  const retries: OpenCode2AuthEvents<unknown>['retry'][] = []
  auth.on('retry', (event) => {
    retries.push(event)
  })
  const authorization = `Bearer ${placeholderSecret(PROVIDER)}`
  const send = async () => {
    const { headers } = await host.fire('model.request', {
      ...scope,
      headers: { authorization } as Record<string, string>,
    })
    if (transport === 'ws') {
      const sent = await host.fire('experimental.ws.handshake', {
        ...scope,
        url: 'wss://provider.invalid/v1/responses',
        headers: { ...headers },
      })
      return { account: new Headers(sent.headers).get('x-account') }
    }
    const { request } = await host.fire('http.request', {
      ...scope,
      request: new Request('https://provider.invalid/v1/responses', {
        headers,
      }),
    })
    return { request, account: request.headers.get('x-account') }
  }
  const frame = (type: string) =>
    host.fire('experimental.ws.receive', {
      ...scope,
      frame: JSON.stringify({ type }),
    })
  /** Shows output on the attempt just sent, then loses its connection. */
  const cut = async (request: Request | undefined) => {
    if (!request) return void (await frame('delta'))
    let pulls = 0
    const { response } = await host.fire('http.response', {
      ...scope,
      request,
      response: new Response(
        new ReadableStream<Uint8Array>({
          pull: (controller) =>
            pulls++
              ? controller.error(new Error('ECONNRESET'))
              : controller.enqueue(
                  new TextEncoder().encode(sse([{ type: 'delta' }])),
                ),
        }),
      ),
    })
    await expect(response.text()).rejects.toThrow('ECONNRESET')
  }
  const refuse = async (request: Request | undefined) => {
    if (!request) return void (await frame('refused'))
    await host.fire('http.response', {
      ...scope,
      request,
      response: new Response('used up', { status: 429 }),
    })
  }
  const retry = async (
    attempt: number,
    type: string,
    decision: SessionRetryDecision,
  ) =>
    (
      await host.fire('retry', {
        ...scope,
        attempt,
        decision,
        error: { type, message: 'failed' },
      })
    ).decision
  const lost = (attempt: number) =>
    retry(attempt, 'provider.transport', { retry: true, delay: 37 })
  // The host doesn't retry an exhausted account by itself.
  const limited = (attempt: number) =>
    retry(attempt, 'provider.rate-limit', { retry: false })

  await cut((await send()).request)
  expect(await lost(2)).toEqual({ retry: true, delay: 37 })
  const continuation = await send()
  expect(continuation.account).toBe('A')
  plan.limited.add('A')
  plan.next = 'B'
  return {
    adapter,
    auth,
    choices,
    continuation: continuation.request,
    cut,
    dropChoice,
    limited,
    lost,
    refuse,
    retries,
    send,
  }
}

for (const transport of ['http', 'ws'] as const) {
  describe(`a continuation at its account's limit (${transport})`, () => {
    test('goes on with another account once the provider confirmed the limit', async () => {
      const t = await continuing(transport, true)
      try {
        await t.refuse(t.continuation)
        expect(await t.limited(3)).toEqual({ retry: true, delay: 0 })
        expect(t.retries.at(-1)?.reason).toBe('reroute')
        expect(t.choices.at(-1)).toMatchObject({
          phase: 'retry',
          previousAccountId: 'A',
        })
        expect(t.choices.at(-1)).not.toHaveProperty('pinnedAccountId')
        const next = await t.send()
        expect(next.account).toBe('B')
        expect(t.dropChoice).not.toHaveBeenCalled()

        // What B shows belongs to B from here on.
        await t.cut(next.request)
        expect(await t.lost(4)).toEqual({ retry: true, delay: 37 })
        expect(t.retries.at(-1)?.reason).toBe('continue-same-account')
        expect((await t.send()).account).toBe('B')
      } finally {
        await t.auth.dispose()
      }
    })

    test('ends the turn on a limit the provider did not confirm', async () => {
      const t = await continuing(transport, false)
      try {
        await t.refuse(t.continuation)
        expect(await t.limited(3)).toEqual({ retry: false })
        expect(t.retries.at(-1)?.reason).toBe('output-started')
        expect(t.choices.at(-1)).toMatchObject({ pinnedAccountId: 'A' })
        expect(t.dropChoice.mock.calls.map(([c]) => c.accountId)).toEqual(['B'])
      } finally {
        await t.auth.dispose()
      }
    })
  })
}

// A refused WebSocket upgrade reaches the plugin only as the host's error, while
// the plugin still expects the request to fall back to HTTP on the same account.
test('a continuation whose WebSocket upgrade meets the limit goes on with another account', async () => {
  const t = await continuing('ws', true)
  try {
    expect(await t.limited(3)).toEqual({ retry: true, delay: 0 })
    expect((await t.send()).account).toBe('B')
  } finally {
    await t.auth.dispose()
  }
})

for (const transport of ['http', 'ws'] as const) {
  // The cut reply itself used the account up, and the adapter knows it before
  // it sends the continuation.
  const knownUsedUp = async (exhausted: boolean, accounts: string[]) => {
    const t = await continuing(transport, true)
    await t.cut(t.continuation)
    expect(await t.lost(3)).toEqual({ retry: true, delay: 37 })
    const { accountHeaders } = t.adapter
    t.adapter.accountHeaders = (input) => {
      if (accounts.includes(input.accountId))
        throw new AccountLimitError('used up', {
          reason: 'used-up',
          exhausted,
        })
      return accountHeaders(input)
    }
    return t
  }

  test(`a continuation whose account is known to be used up goes out on another one (${transport})`, async () => {
    const t = await knownUsedUp(true, ['A'])
    try {
      const next = await t.send()
      expect(next.account).toBe('B')
      expect(t.choices).toHaveLength(2)
      expect(t.choices[1]).toMatchObject({
        phase: 'request',
        previousAccountId: 'A',
        rerouteFrom: { accountId: 'A', limit: { exhausted: true } },
      })
      expect(t.choices[1]).not.toHaveProperty('pinnedAccountId')
      expect(t.choices[1]?.choiceId).not.toBe(t.choices[0]?.choiceId)
      await t.cut(next.request)
      expect(await t.lost(4)).toEqual({ retry: true, delay: 37 })
      expect((await t.send()).account).toBe('B')
    } finally {
      await t.auth.dispose()
    }
  })

  test(`a cut reply whose recovery finds the account used up goes on with another one (${transport})`, async () => {
    const t = await continuing(transport, true)
    try {
      await t.cut(t.continuation)
      t.adapter.retrySameAccount = () => {
        throw new AccountLimitError('used up', {
          reason: 'used-up',
          exhausted: true,
        })
      }
      expect(await t.lost(3)).toEqual({ retry: true, delay: 37 })
      expect(t.retries.at(-1)?.reason).toBe('reroute')
      expect((await t.send()).account).toBe('B')
      expect(t.choices.at(-1)).toMatchObject({
        phase: 'request',
        rerouteFrom: { accountId: 'A', limit: { exhausted: true } },
      })
      expect(t.choices.at(-1)).not.toHaveProperty('pinnedAccountId')
    } finally {
      await t.auth.dispose()
    }
  })

  test(`the request fails once every account is used up (${transport})`, async () => {
    const t = await knownUsedUp(true, ['A', 'B'])
    try {
      await expect(t.send()).rejects.toThrow('used up')
      expect(t.choices).toHaveLength(3)
      expect(t.dropChoice.mock.calls.map(([c]) => c.accountId)).toEqual(['B'])
    } finally {
      await t.auth.dispose()
    }
  })

  test(`an unconfirmed limit before the send ends the turn (${transport})`, async () => {
    const t = await knownUsedUp(false, ['A'])
    try {
      await expect(t.send()).rejects.toThrow('used up')
      expect(t.choices).toHaveLength(1)
      expect(await t.lost(4)).toEqual({ retry: false })
    } finally {
      await t.auth.dispose()
    }
  })
}

test('a continuation that showed output before its limit stays on its account', async () => {
  const t = await continuing('ws', true)
  try {
    await t.cut(undefined)
    await t.refuse(undefined)
    expect(await t.limited(3)).toEqual({ retry: false })
    expect(t.retries.at(-1)?.reason).toBe('output-started')
    expect(t.choices).toHaveLength(1)
  } finally {
    await t.auth.dispose()
  }
})
