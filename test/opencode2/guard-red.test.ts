import { expect, mock, test } from 'bun:test'
import {
  type HostError,
  installOpenCode2Auth,
  OpenCode2AuthError,
  type OpenCode2AuthEvents,
  placeholderSecret,
} from '../../src/opencode2/index.js'
import { fakeAdapter, fakeHost, scopeFor } from './fake-host.js'

const transportError = (message: string): HostError => ({
  type: 'provider.transport',
  message,
})

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function setup() {
  const host = fakeHost()
  const scope = scopeFor()
  const { adapter, choices, plan } = fakeAdapter(undefined, {
    retrySameAccount: ({ accountId }) => ({ accountId }),
  })
  const prepare = adapter.accountHeaders
  const accountHeaders = mock(prepare)
  const rewriteRequest = mock(() => undefined)
  const auth = await installOpenCode2Auth(
    host.ctx,
    { ...adapter, accountHeaders, rewriteRequest },
    {
      hostRetryLimit: 4,
      gateOnPlaceholder: {
        credential: (headers: Headers) =>
          headers.get('authorization')?.replace(/^Bearer /, ''),
      },
    },
  )
  const retries: OpenCode2AuthEvents<unknown>['retry'][] = []
  auth.on('retry', (event) => {
    retries.push(event)
  })
  const hostHeaders = () => ({
    authorization: `Bearer ${placeholderSecret(scope.model.providerID)}`,
  })
  const handshake = () =>
    host.fire('experimental.ws.handshake', {
      ...scope,
      url: 'wss://provider.invalid/v1/responses',
      headers: hostHeaders(),
    })
  const http = async (requestScope = scope, body = 'continued prompt') => {
    const { headers } = await host.fire('model.request', {
      ...requestScope,
      headers: hostHeaders(),
    })
    return host.fire('http.request', {
      ...requestScope,
      request: new Request('https://provider.invalid/v1/responses', {
        method: 'POST',
        headers,
        body,
      }),
    })
  }
  const retry = (attempt: number, error: HostError) =>
    host.fire('retry', {
      ...scope,
      attempt,
      decision: { retry: true, delay: 37 },
      error,
    })
  const queueContinuation = async () => {
    expect(new Headers((await handshake()).headers).get('x-account')).toBe('A')
    await host.fire('experimental.ws.receive', {
      ...scope,
      frame: JSON.stringify({ type: 'delta' }),
    })
    plan.next = 'B'
    const result = await retry(1, transportError('WebSocket read cut'))
    expect(result.decision).toEqual({ retry: true, delay: 37 })
    expect(retries.at(-1)?.reason).toBe('continue-same-account')
  }
  const startFallback = async () => {
    await queueContinuation()
    expect(new Headers((await handshake()).headers).get('x-account')).toBe('A')
  }
  return {
    auth,
    host,
    scope,
    choices,
    prepare,
    accountHeaders,
    rewriteRequest,
    handshake,
    http,
    retry,
    queueContinuation,
    startFallback,
  }
}

async function accountOrRefusal(send: () => Promise<string | null>) {
  try {
    return await send()
  } catch (error) {
    if (error instanceof OpenCode2AuthError) return error.kind
    throw error
  }
}

test('ca0602-01: approved HTTP retry reaches the recovered transport on A', async () => {
  const t = await setup()
  try {
    await t.startFallback()
    const unreachable = new Error('connect EAI_AGAIN')
    const sends: (string | null)[] = []
    let reachable = false
    const send = async () => {
      const { request } = await t.http()
      const account = request.headers.get('x-account')
      sends.push(account)
      if (!reachable) throw unreachable
      return account
    }

    await expect(send()).rejects.toBe(unreachable)
    expect(sends).toEqual(['A'])
    const result = await t.retry(2, transportError(unreachable.message))
    expect(result.decision).toEqual({ retry: true, delay: 37 })
    reachable = true

    expect(
      { result: await accountOrRefusal(send), sends },
      'After a pre-response transport failure, the approved retry must reach the transport on pinned A',
    ).toEqual({ result: 'A', sends: ['A', 'A'] })
  } finally {
    await t.auth.dispose()
  }
})

test('ca0602-02: local fallback refusal does not pin the next prompt', async () => {
  const fresh = async (changeModel: boolean) => {
    const t = await setup()
    try {
      await t.startFallback()
      t.accountHeaders.mockImplementation((input) => {
        if (input.accountId === 'A') throw new Error('A cannot be prepared')
        return t.prepare(input)
      })
      t.accountHeaders.mockClear()
      const fallback = await accountOrRefusal(async () =>
        (await t.http()).request.headers.get('x-account'),
      )
      expect(fallback).toBe('no-account')
      expect(
        t.accountHeaders.mock.calls.map(([input]) => input.accountId),
      ).toEqual(['A'])
      expect(t.choices).toHaveLength(1)

      await t.host.publish('session.execution.failed', {
        sessionID: t.scope.sessionID,
      })
      const freshScope = changeModel
        ? { ...t.scope, model: { ...t.scope.model, id: 'different-model' } }
        : t.scope
      return await accountOrRefusal(async () =>
        (await t.http(freshScope, 'fresh prompt')).request.headers.get(
          'x-account',
        ),
      )
    } finally {
      await t.auth.dispose()
    }
  }

  const [sameModel, differentModel] = await Promise.all([
    fresh(false),
    fresh(true),
  ])
  expect(
    { sameModel, differentModel },
    'The continuation must refuse locally, but a fresh prompt must reach B with either model',
  ).toEqual({ sameModel: 'B', differentModel: 'B' })
})

test('ca0602-03: an interrupted handshake does not pin the next prompt', async () => {
  const t = await setup()
  const entered = deferred()
  const release = deferred()
  try {
    await t.queueContinuation()
    t.accountHeaders.mockImplementationOnce(async (input) => {
      expect(input.accountId).toBe('A')
      entered.resolve()
      await release.promise
      return t.prepare(input)
    })
    const stopped = accountOrRefusal(async () =>
      new Headers((await t.handshake()).headers).get('x-account'),
    )
    await Promise.race([
      entered.promise,
      stopped.then(() => {
        throw new Error('Handshake settled before blocking in preparation')
      }),
    ])
    await t.host.publish('session.execution.interrupted', {
      sessionID: t.scope.sessionID,
      reason: 'user',
    })
    release.resolve()
    await stopped

    const fresh = await accountOrRefusal(async () =>
      (await t.http(t.scope, 'fresh prompt')).request.headers.get('x-account'),
    )
    expect(fresh).toBe('B')
  } finally {
    release.resolve()
    await t.auth.dispose()
  }
})

test('a retry of a locally refused HTTP rewrite still cannot change accounts', async () => {
  const t = await setup()
  try {
    await t.startFallback()
    const refusal = new Error('cannot rewrite the continuation')
    t.rewriteRequest.mockImplementationOnce(() => {
      throw refusal
    })
    await expect(t.http()).rejects.toBe(refusal)

    // The host does not retry a hook exception; simulate one to check the
    // logical request keeps its output pin even though the handoff is gone.
    expect(
      (await t.retry(2, transportError(refusal.message))).decision,
    ).toEqual({
      retry: true,
      delay: 37,
    })
    t.accountHeaders.mockClear()
    expect(
      await accountOrRefusal(async () =>
        (await t.http()).request.headers.get('x-account'),
      ),
    ).toBe('no-account')
    expect(t.accountHeaders).not.toHaveBeenCalled()
    expect(
      (await t.http(t.scope, 'fresh prompt')).request.headers.get('x-account'),
    ).toBe('B')
  } finally {
    await t.auth.dispose()
  }
})
