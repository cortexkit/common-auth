import { describe, expect, mock, test } from 'bun:test'
import type { SessionRetryDecision } from '@opencode/plugin/promise/session'
import {
  installOpenCode2Auth,
  OpenCode2AuthError,
  type OpenCode2AuthEvents,
  placeholderSecret,
  type SameAccountRetryInput,
} from '../../src/opencode2/index.js'
import { fakeAdapter, fakeHost, PROVIDER, scopeFor, sse } from './fake-host.js'

const TIMEOUT = 'Timed out waiting for response data'

async function setup(gated: boolean) {
  const host = fakeHost()
  const scope = scopeFor()
  const onAttemptEnd = mock((_attempt: unknown, _outcome: unknown) => {})
  const dropChoice = mock((_input: { accountId: string }) => {})
  const dropSameAccountRetry = mock(() => {})
  const { adapter, choices, plan } = fakeAdapter(undefined, {
    retrySameAccount: ({ accountId }: SameAccountRetryInput) => ({ accountId }),
    onAttemptEnd,
    dropChoice,
    dropSameAccountRetry,
  })
  const auth = await installOpenCode2Auth(host.ctx, adapter, {
    hostRetryLimit: 4,
    ...(gated && {
      gateOnPlaceholder: {
        credential: (headers: Headers) =>
          headers.get('authorization')?.replace(/^Bearer /, ''),
      },
    }),
  })
  const retries: OpenCode2AuthEvents<unknown>['retry'][] = []
  auth.on('retry', (event) => {
    retries.push(event)
  })
  const prepare = async () =>
    (
      await host.fire('model.request', {
        ...scope,
        headers: {
          authorization: `Bearer ${placeholderSecret(PROVIDER)}`,
        } as Record<string, string>,
      })
    ).headers
  const http = async (headers?: Record<string, string>) =>
    (
      await host.fire('http.request', {
        ...scope,
        request: new Request('https://provider.invalid/v1/responses', {
          headers: headers ?? (await prepare()),
        }),
      })
    ).request
  const handshake = async (headers?: Record<string, string>) =>
    new Headers(
      (
        await host.fire('experimental.ws.handshake', {
          ...scope,
          url: 'wss://provider.invalid/v1/responses',
          headers: { ...(headers ?? (await prepare())) },
        })
      ).headers,
    )
  const frame = (type: string) =>
    host.fire('experimental.ws.receive', {
      ...scope,
      frame: JSON.stringify({ type }),
    })
  /** Answers with `events`, then leaves the body open until `fail`, `close` or a cancel. */
  const answer = async (request: Request, events: unknown[]) => {
    let fail!: () => void
    let close!: () => void
    const { response } = await host.fire('http.response', {
      ...scope,
      request,
      response: new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(sse(events)))
            fail = () => controller.error(new Error('ECONNRESET'))
            close = () => controller.close()
          },
        }),
      ),
    })
    const reader = response.body!.getReader()
    expect((await reader.read()).done).toBe(false)
    return { reader, fail, close }
  }
  const retry = (
    attempt: number,
    message: string,
    decision: SessionRetryDecision = { retry: true, delay: 37 },
  ) =>
    host.fire('retry', {
      ...scope,
      attempt,
      decision,
      error: { type: 'provider.transport', message },
    })
  return {
    auth,
    adapter,
    choices,
    dropChoice,
    dropSameAccountRetry,
    frame,
    handshake,
    host,
    http,
    onAttemptEnd,
    plan,
    prepare,
    answer,
    retries,
    retry,
    scope,
  }
}

type Path = 'http' | 'ws-to-http'
type Ending = 'cancelled' | 'closed'

/** Shows output on A, cuts it, and ends its continuation before any output. */
async function endContinuation(
  t: Awaited<ReturnType<typeof setup>>,
  path: Path,
  ending: Ending = 'cancelled',
) {
  if (path === 'http') {
    const first = await t.http()
    expect(first.headers.get('x-account')).toBe('A')
    const { reader, fail } = await t.answer(first, [{ type: 'delta' }])
    fail()
    await expect(reader.read()).rejects.toThrow('ECONNRESET')
  } else {
    expect((await t.handshake()).get('x-account')).toBe('A')
    await t.frame('delta')
  }
  expect((await t.retry(1, 'Connection lost')).decision.retry).toBe(true)
  expect(t.retries.at(-1)?.reason).toBe('continue-same-account')

  const headers = await t.prepare()
  if (path === 'ws-to-http')
    expect((await t.handshake(headers)).get('x-account')).toBe('A')
  const continuation = await t.http(headers)
  expect(continuation.headers.get('x-account')).toBe('A')
  const { reader, close } = await t.answer(continuation, [
    { type: 'keepalive' },
  ])
  if (ending === 'cancelled') await reader.cancel(TIMEOUT)
  else {
    close()
    expect((await reader.read()).done).toBe(true)
  }
  expect(t.onAttemptEnd.mock.calls.at(-1)?.[1]).toEqual({
    status: 200,
    outputStarted: false,
    ...(ending === 'cancelled' && {
      error: { reason: 'cancelled', message: TIMEOUT },
    }),
  })
  expect(t.choices).toHaveLength(1)
}

async function accountOrRefusal(send: () => Promise<{ headers: Headers }>) {
  try {
    return (await send()).headers.get('x-account')
  } catch (error) {
    if (error instanceof OpenCode2AuthError) return error.kind
    throw error
  }
}

for (const gated of [true, false]) {
  for (const path of ['http', 'ws-to-http'] as const) {
    describe(`a continuation ended before output (${path}, gated=${gated})`, () => {
      for (const ending of ['cancelled', 'closed'] as const) {
        test(`${ending}: its retry goes out on the account that showed the output`, async () => {
          const t = await setup(gated)
          try {
            await endContinuation(t, path, ending)
            expect((await t.retry(2, TIMEOUT)).decision).toEqual({
              retry: true,
              delay: 37,
            })
            expect((await t.http()).headers.get('x-account')).toBe('A')
            expect(t.choices[0]).not.toHaveProperty('pinnedAccountId')
            expect(t.choices.slice(1).length).toBeGreaterThan(0)
            for (const choice of t.choices.slice(1))
              expect(choice).toMatchObject({ pinnedAccountId: 'A' })
            expect(t.dropChoice).not.toHaveBeenCalled()
          } finally {
            await t.auth.dispose()
          }
        })

        test(`${ending}: its retry ends the turn rather than moving to another account`, async () => {
          const t = await setup(gated)
          try {
            await endContinuation(t, path, ending)
            expect((await t.retry(2, TIMEOUT)).decision.retry).toBe(true)
            t.plan.limited.add('A')
            t.plan.next = 'B'
            expect(await accountOrRefusal(() => t.http())).toBe('no-account')
            expect(
              t.dropChoice.mock.calls.map(([input]) => input.accountId),
            ).toEqual(['B'])
          } finally {
            await t.auth.dispose()
          }
        })
      }

      for (const release of [
        'new prompt',
        'user interrupt',
        'deletion',
        'veto',
      ] as const) {
        test(`${release} frees the next prompt to choose an account`, async () => {
          const t = await setup(gated)
          try {
            if (release === 'veto') {
              let responses = 0
              t.adapter.responseRetry = () =>
                ++responses === (path === 'http' ? 2 : 1) ? 'veto' : undefined
            }
            await endContinuation(t, path)
            // Without a retry hook call the host has given up on the reply, so
            // the next request can only be a new prompt.
            if (release !== 'new prompt')
              expect((await t.retry(2, TIMEOUT)).decision.retry).toBe(
                release !== 'veto',
              )
            if (release === 'user interrupt')
              await t.host.publish('session.execution.interrupted', {
                sessionID: t.scope.sessionID,
                reason: 'user',
              })
            if (release === 'deletion')
              await t.host.publish('session.deleted', {
                sessionID: t.scope.sessionID,
              })
            t.plan.limited.add('A')
            t.plan.next = 'B'
            expect((await t.http()).headers.get('x-account')).toBe('B')
            expect(t.choices.at(-1)).not.toHaveProperty('pinnedAccountId')
            expect(t.dropChoice).not.toHaveBeenCalled()
            expect(t.dropSameAccountRetry).not.toHaveBeenCalled()
          } finally {
            await t.auth.dispose()
          }
        })
      }
    })
  }

  for (const transport of ['http', 'ws'] as const) {
    for (const failing of ['accountHeaders', 'chooseAccount'] as const) {
      test(`a continuation that ${failing} fails to start never moves accounts (${transport}, gated=${gated})`, async () => {
        const t = await setup(gated)
        const send = async () =>
          transport === 'http' ? (await t.http()).headers : await t.handshake()
        try {
          if (failing === 'chooseAccount') await endContinuation(t, 'http')
          else {
            const first = await t.http()
            const { reader, fail } = await t.answer(first, [{ type: 'delta' }])
            fail()
            await expect(reader.read()).rejects.toThrow('ECONNRESET')
          }
          expect((await t.retry(2, 'Connection lost')).decision.retry).toBe(
            true,
          )
          const works = t.adapter[failing]
          Object.assign(t.adapter, {
            [failing]: () => {
              throw new Error('vault away')
            },
          })
          await expect(send()).rejects.toThrow('vault away')
          Object.assign(t.adapter, { [failing]: works })
          t.plan.limited.add('A')
          t.plan.next = 'B'
          // The turn ends here, and only a new prompt may choose B.
          expect((await t.retry(3, 'vault away')).decision).toEqual({
            retry: false,
          })
          expect(t.retries.at(-1)?.reason).toBe('no-account')
          expect((await send()).get('x-account')).toBe('B')
        } finally {
          await t.auth.dispose()
        }
      })
    }
  }

  // A WebSocket has no body the host can cancel: a timed-out socket reaches the
  // plugin only as the retry hook's error, with the attempt still open.
  for (const frames of [0, 1]) {
    test(`a WebSocket continuation that times out after ${frames} frames never moves accounts (gated=${gated})`, async () => {
      const t = await setup(gated)
      try {
        await t.handshake()
        await t.frame('delta')
        expect((await t.retry(1, 'Connection lost')).decision.retry).toBe(true)
        expect((await t.handshake()).get('x-account')).toBe('A')
        if (frames) await t.frame('keepalive')
        expect((await t.retry(2, TIMEOUT)).decision.retry).toBe(true)
        t.plan.limited.add('A')
        t.plan.next = 'B'
        expect(
          await accountOrRefusal(async () => ({
            headers: await t.handshake(),
          })),
        ).toBe('no-account')
      } finally {
        await t.auth.dispose()
      }
    })
  }
}
