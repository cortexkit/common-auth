import { expect, mock, test } from 'bun:test'
import type { SessionRetryDecision } from '@opencode/plugin/promise/session'
import {
  AccountUnavailableError,
  type ChooseAccountInput,
  installOpenCode2Auth,
  placeholderSecret,
  type SameAccountRetryInput,
} from '../../src/opencode2/index.js'
import { fakeAdapter, fakeHost, PROVIDER, scopeFor, sse } from './fake-host.js'

/** Three accounts, of which those in `gone` need a person before they serve. */
async function setup(gone: string[]) {
  const host = fakeHost()
  const scope = scopeFor()
  const dropChoice = mock(
    (_input: ChooseAccountInput & { accountId: string }) => {},
  )
  const dropSameAccountRetry = mock((_input: { accountId: string }) => {})
  const unavailable = new Set(gone)
  const { adapter, choices, plan } = fakeAdapter(
    { next: 'A', limited: new Set(), accounts: ['A', 'B', 'C'] },
    {
      dropChoice,
      dropSameAccountRetry,
      retrySameAccount: (input: SameAccountRetryInput) =>
        input.limit ? undefined : { accountId: input.accountId },
    },
  )
  const { accountHeaders, chooseAccount } = adapter
  const asked: string[] = []
  adapter.accountHeaders = (input) => {
    asked.push(input.accountId)
    if (unavailable.has(input.accountId))
      throw new AccountUnavailableError(`${input.accountId} needs a sign-in`)
    return accountHeaders(input)
  }
  adapter.chooseAccount = async (input) => {
    await chooseAccount(input)
    const order = [plan.next, 'A', 'B', 'C']
    return order.find(
      (id) =>
        !plan.limited.has(id) &&
        id !== input.rerouteFrom?.accountId &&
        !input.excluded?.includes(id),
    )
  }
  const auth = await installOpenCode2Auth(host.ctx, adapter, {
    hostRetryLimit: 4,
  })
  const authorization = `Bearer ${placeholderSecret(PROVIDER)}`
  const send = async () => {
    const { headers } = await host.fire('model.request', {
      ...scope,
      headers: { authorization } as Record<string, string>,
    })
    const { request } = await host.fire('http.request', {
      ...scope,
      request: new Request('https://provider.invalid/v1/responses', {
        headers,
      }),
    })
    return request
  }
  const account = (request: Request) => request.headers.get('x-account')
  const respond = (request: Request, response: Response) =>
    host.fire('http.response', { ...scope, request, response })
  const retry = async (type: string, status?: number) =>
    (
      await host.fire('retry', {
        ...scope,
        attempt: 2,
        decision: { retry: true, delay: 37 } as SessionRetryDecision,
        error: {
          type,
          message: 'failed',
          ...(status === undefined ? {} : { status }),
        },
      })
    ).decision
  return {
    account,
    adapter,
    asked,
    auth,
    choices,
    dropChoice,
    dropSameAccountRetry,
    plan,
    respond,
    retry,
    send,
    unavailable,
  }
}

test('an unavailable account is released and another one serves the request', async () => {
  const t = await setup(['A', 'B'])
  try {
    expect(t.account(await t.send())).toBe('C')
    expect(t.asked).toEqual(['A', 'B', 'C'])
    expect(t.choices).toHaveLength(3)
    expect(t.choices[0]).not.toHaveProperty('unavailableAccountId')
    expect(t.choices.slice(1)).toMatchObject([
      { phase: 'request', excluded: ['A'], unavailableAccountId: 'A' },
      { phase: 'request', excluded: ['A', 'B'], unavailableAccountId: 'B' },
    ])
    for (const choice of t.choices)
      expect(choice).not.toHaveProperty('rerouteFrom')
    // Each account is handed back with the question that chose it.
    const ids = t.choices.map(({ choiceId }) => choiceId)
    expect(new Set(ids).size).toBe(3)
    expect(t.dropChoice.mock.calls.map(([c]) => c.choiceId)).toEqual(
      ids.slice(0, 2) as string[],
    )
    expect(
      t.dropChoice.mock.calls.map(([c]) => [c.accountId, c.excluded]),
    ).toEqual([
      ['A', undefined],
      ['B', ['A']],
    ])
  } finally {
    await t.auth.dispose()
  }
})

test("the request fails with the adapter's text once no account is left", async () => {
  const t = await setup(['A', 'B', 'C'])
  try {
    await expect(t.send()).rejects.toThrow('C needs a sign-in')
    expect(t.asked).toEqual(['A', 'B', 'C'])
    expect(t.dropChoice.mock.calls.map(([c]) => c.accountId)).toEqual([
      'A',
      'B',
      'C',
    ])
  } finally {
    await t.auth.dispose()
  }
})

test('naming an unavailable account again ends the request', async () => {
  const t = await setup(['A'])
  try {
    t.adapter.chooseAccount = () => 'A'
    await expect(t.send()).rejects.toThrow('A needs a sign-in')
    expect(t.asked).toEqual(['A'])
    expect(t.dropChoice).toHaveBeenCalledTimes(2)
  } finally {
    await t.auth.dispose()
  }
})

test('an account kept for a retry can turn out to be unavailable', async () => {
  const t = await setup(['B'])
  try {
    const first = await t.send()
    await t.respond(first, new Response('limit', { status: 429 }))
    expect(await t.retry('api', 429)).toEqual({ retry: true, delay: 0 })
    expect(t.choices.at(-1)).toMatchObject({ phase: 'retry' })
    expect(t.account(await t.send())).toBe('C')
    expect(t.choices.at(-1)).toMatchObject({
      phase: 'request',
      excluded: ['A', 'B'],
      unavailableAccountId: 'B',
    })
    expect(t.choices.at(-1)).not.toHaveProperty('hostAttempt')
    expect(
      t.dropChoice.mock.calls.map(([c]) => [c.accountId, c.phase]),
    ).toEqual([['B', 'retry']])
  } finally {
    await t.auth.dispose()
  }
})

test('a recovery on the same account before output moves on, too', async () => {
  const t = await setup([])
  try {
    await t.send()
    expect(await t.retry('provider.transport')).toMatchObject({ retry: true })
    expect(t.choices).toHaveLength(1)
    t.unavailable.add('A')
    expect(t.account(await t.send())).toBe('B')
    expect(t.dropSameAccountRetry.mock.calls.map(([c]) => c.accountId)).toEqual(
      ['A'],
    )
    expect(t.dropChoice).not.toHaveBeenCalled()
  } finally {
    await t.auth.dispose()
  }
})

test('a reply that has shown output stays on its account', async () => {
  const t = await setup([])
  try {
    const first = await t.send()
    let pulls = 0
    const { response } = await t.respond(
      first,
      new Response(
        new ReadableStream<Uint8Array>({
          pull: (controller) =>
            pulls++
              ? controller.error(new Error('ECONNRESET'))
              : controller.enqueue(
                  new TextEncoder().encode(sse([{ type: 'delta' }])),
                ),
        }),
      ),
    )
    await expect(response.text()).rejects.toThrow('ECONNRESET')
    expect(await t.retry('provider.transport')).toEqual({
      retry: true,
      delay: 37,
    })
    t.unavailable.add('A')
    await expect(t.send()).rejects.toThrow('A needs a sign-in')
    expect(t.choices).toHaveLength(1)
    expect(await t.retry('provider.transport')).toEqual({ retry: false })
  } finally {
    await t.auth.dispose()
  }
})

test('the next message may use the account again', async () => {
  const t = await setup(['A'])
  try {
    const first = await t.send()
    expect(t.account(first)).toBe('B')
    const { response } = await t.respond(first, new Response('done'))
    await response.text()
    t.unavailable.clear()
    expect(t.account(await t.send())).toBe('A')
    expect(t.choices.at(-1)).not.toHaveProperty('excluded')
  } finally {
    await t.auth.dispose()
  }
})

test('a choice revoked while another account is looked for sends nothing', async () => {
  const t = await setup(['A'])
  const asked = Promise.withResolvers<void>()
  const answer = Promise.withResolvers<string>()
  const { chooseAccount } = t.adapter
  t.adapter.chooseAccount = (input) => {
    if (!input.unavailableAccountId) return chooseAccount(input)
    asked.resolve()
    return answer.promise
  }
  const sent = t.send().catch((error: unknown) => error)
  await asked.promise
  const disposed = t.auth.dispose()
  answer.resolve('B')
  await disposed
  expect(await sent).toMatchObject({ kind: 'no-account' })
  expect(t.asked).toEqual(['A'])
})
