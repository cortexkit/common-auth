import { expect, mock, test } from 'bun:test'
import { hasUnsafeWording } from '../../src/limits/wording.js'
import {
  type AttemptOutcome,
  installOpenCode2Auth,
  placeholderSecret,
} from '../../src/opencode2/index.js'
import { fakeAdapter, fakeHost, PROVIDER, scopeFor } from './fake-host.js'

const URL = 'https://provider.invalid/v1/responses'
const GATE = {
  gateOnPlaceholder: {
    credential: (headers: Headers) => headers.get('authorization') ?? undefined,
  },
}

function request(sessionID = 'ses_owned', signal?: AbortSignal) {
  return {
    ...scopeFor('primary', sessionID),
    request: new Request(URL, {
      headers: { authorization: placeholderSecret(PROVIDER) },
      signal,
    }),
  }
}

async function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`did not settle within ${ms} ms`)),
          ms,
        )
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

function recordEnds() {
  const ended: Array<{
    sessionID: string
    outcome: AttemptOutcome
    aborted: boolean | undefined
  }> = []
  const { adapter } = fakeAdapter(undefined, {
    onAttemptEnd: ({ sessionID }, outcome, context) => {
      ended.push({ sessionID, outcome, aborted: context?.signal.aborted })
    },
  })
  return { adapter, ended }
}

const abandoned = (sessionID: string) => ({
  sessionID,
  outcome: {
    outputStarted: false,
    error: {
      reason: 'abandoned' as const,
      message: 'the installation was disposed',
    },
  },
  aborted: true,
})

test('dispose limits the grace for uncooperative hooks and discards late results', async () => {
  const host = fakeHost()
  const { adapter, ended } = recordEnds()
  const late = Promise.withResolvers<Request>()
  const never = Promise.withResolvers<Request>()
  const bothEntered = Promise.withResolvers<void>()
  let entered = 0
  adapter.rewriteRequest = ({ sessionID }) => {
    if (++entered === 2) bothEntered.resolve()
    return sessionID === 'ses_late' ? late.promise : never.promise
  }
  const auth = await installOpenCode2Auth(host.ctx, adapter, GATE)
  const lateDraft = request('ses_late')
  const original = lateDraft.request
  const lateResult = host
    .fire('http.request', lateDraft)
    .catch((error: unknown) => error)
  void host.fire('http.request', request('ses_never')).catch(() => {})
  await bothEntered.promise

  const start = performance.now()
  const disposal = auth.dispose()
  let disposed = false
  try {
    expect(auth.dispose()).toBe(disposal)
    await within(disposal, 3_000)
    disposed = true
    expect(performance.now() - start).toBeGreaterThanOrEqual(1_900)
    expect(ended).toEqual([abandoned('ses_late'), abandoned('ses_never')])
    expect(host.hooks.every((hook) => hook.disposed)).toBe(true)
  } finally {
    late.resolve(new Request('https://changed.invalid'))
    if (!disposed) never.resolve(new Request(URL))
    await disposal
  }
  expect(await lateResult).toMatchObject({ kind: 'no-account' })
  expect(lateDraft.request).toBe(original)
  expect(auth.size).toBe(0)
  expect(ended).toEqual([abandoned('ses_late'), abandoned('ses_never')])
})

test('dispose aborts a cooperating hook and ends its attempt without waiting out the grace', async () => {
  const host = fakeHost()
  const { adapter, ended } = recordEnds()
  const entered = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  let observedAbort = false
  adapter.rewriteRequest = async ({ signal }) => {
    signal?.addEventListener(
      'abort',
      () => {
        observedAbort = true
        released.resolve()
      },
      { once: true },
    )
    entered.resolve()
    await released.promise
    signal?.throwIfAborted()
    return undefined
  }
  const auth = await installOpenCode2Auth(host.ctx, adapter, GATE)
  const result = host
    .fire('http.request', request())
    .catch((error: unknown) => error)
  await entered.promise
  const disposal = auth.dispose()
  try {
    await within(disposal, 500)
  } finally {
    released.resolve()
    await disposal
  }
  expect(observedAbort).toBe(true)
  expect(await result).toBeInstanceOf(Error)
  expect(ended).toEqual([abandoned('ses_owned')])
})

test('dispose refuses only owned HTTP responses even after hook deregistration', async () => {
  const host = fakeHost()
  const { adapter, ended } = recordEnds()
  let rewrites = 0
  adapter.rewriteResponse = () => {
    rewrites++
    return new Response('rewritten')
  }
  const auth = await installOpenCode2Auth(host.ctx, adapter, GATE)
  const retiredResponse = host.hooks.find(
    (hook) => hook.name === 'http.response',
  )!
  const owned = await host.fire('http.request', request())
  const foreign = request()
  foreign.request.headers.set('authorization', 'foreign')
  await host.fire('http.request', foreign)
  await auth.dispose()
  const replacement = await installOpenCode2Auth(host.ctx, adapter, GATE)
  try {
    const raw = new Response('raw provider response', {
      headers: { 'x-private': 'account detail' },
    })
    const late = { ...owned, response: raw }
    await retiredResponse.callback(late as never)
    // A replacement hook must not attribute this request object to its own adapter.
    await host.fire('http.response', late)
    expect(late.response.status).toBe(503)
    expect(late.response.headers.get('retry-after')).toBe('0')
    expect(late.response.headers.get('content-type')).toStartWith('text/plain')
    expect(late.response.headers.has('x-private')).toBe(false)
    const text = await late.response.text()
    expect(text).toBe('The authentication installation has closed.')
    expect(hasUnsafeWording(text)).toBe(false)

    const untouched = { ...foreign, response: raw }
    await retiredResponse.callback(untouched as never)
    await host.fire('http.response', untouched)
    expect(untouched.response).toBe(raw)
    expect(rewrites).toBe(0)
    expect(ended).toEqual([abandoned('ses_owned')])
  } finally {
    await replacement.dispose()
  }
})

function openProviderResponse() {
  const cancellation = Promise.withResolvers<void>()
  const cancel = mock(() => cancellation.promise)
  const body = new ReadableStream<Uint8Array>({ cancel })
  const response = new Response(body, {
    headers: { 'content-type': 'text/event-stream' },
  })
  return { response, cancel, finishCancellation: cancellation.resolve }
}

test('dispose cancels a late owned provider body without waiting for it', async () => {
  const host = fakeHost()
  const { adapter } = fakeAdapter()
  const auth = await installOpenCode2Auth(host.ctx, adapter, GATE)
  const retiredResponse = host.hooks.find(
    (hook) => hook.name === 'http.response',
  )!
  const owned = await host.fire('http.request', request())
  const { response, cancel, finishCancellation } = openProviderResponse()
  const draft = { ...owned, response }

  try {
    await auth.dispose()
    await within(Promise.resolve(retiredResponse.callback(draft as never)), 500)
    expect(draft.response.status).toBe(503)
    expect(await within(draft.response.text(), 500)).toBe(
      'The authentication installation has closed.',
    )
    expect(cancel).toHaveBeenCalledTimes(1)
  } finally {
    finishCancellation()
  }
})

test('dispose cancels a wrapped provider body without waiting for it', async () => {
  const host = fakeHost()
  const entered = Promise.withResolvers<Response>()
  const resume = Promise.withResolvers<void>()
  const { adapter } = fakeAdapter(undefined, {
    async rewriteResponse({ response }) {
      entered.resolve(response)
      await resume.promise
      return undefined
    },
  })
  const auth = await installOpenCode2Auth(host.ctx, adapter, GATE)
  const owned = await host.fire('http.request', request())
  const { response, cancel, finishCancellation } = openProviderResponse()
  const draft = { ...owned, response }
  const result = host.fire('http.response', draft)

  try {
    const wrapped = await within(entered.promise, 500)
    expect(wrapped.body).not.toBe(response.body)
    expect(response.body?.locked).toBe(true)
    const disposal = auth.dispose()
    resume.resolve()
    const published = await within(result, 500)
    expect(published.response.status).toBe(503)
    expect(await within(published.response.text(), 500)).toBe(
      'The authentication installation has closed.',
    )
    expect(cancel).toHaveBeenCalledTimes(1)
    await within(disposal, 500)
  } finally {
    resume.resolve()
    finishCancellation()
    await auth.dispose()
  }
})

test('dispose cancels a provider body through the response returned by a pending rewrite', async () => {
  const host = fakeHost()
  const entered = Promise.withResolvers<Response>()
  const resume = Promise.withResolvers<void>()
  const { adapter } = fakeAdapter(undefined, {
    async rewriteResponse({ response }) {
      const rewritten = new Response(
        response.body!.pipeThrough(new TransformStream()),
      )
      entered.resolve(response)
      await resume.promise
      return rewritten
    },
  })
  const info = mock(() => {})
  const warn = mock(() => {})
  const auth = await installOpenCode2Auth(host.ctx, adapter, {
    ...GATE,
    logger: { info, warn },
  })
  const owned = await host.fire('http.request', request())
  const { response, cancel, finishCancellation } = openProviderResponse()
  const result = host.fire('http.response', { ...owned, response })

  try {
    const wrapped = await within(entered.promise, 500)
    expect(wrapped.body?.locked).toBe(true)
    const disposal = auth.dispose()
    resume.resolve()
    const published = await within(result, 500)
    expect(published.response.status).toBe(503)
    expect(await within(published.response.text(), 500)).toBe(
      'The authentication installation has closed.',
    )
    await within(disposal, 500)
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(info).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  } finally {
    resume.resolve()
    finishCancellation()
    await auth.dispose()
  }
})

test('dispose leaves an already published provider body for the host to cancel', async () => {
  const host = fakeHost()
  const { adapter } = fakeAdapter()
  const auth = await installOpenCode2Auth(host.ctx, adapter, GATE)
  const owned = await host.fire('http.request', request())
  const { response, cancel, finishCancellation } = openProviderResponse()
  const published = await host.fire('http.response', { ...owned, response })

  try {
    expect(published.response.status).toBe(200)
    expect(published.response.body).not.toBe(response.body)
    expect(cancel).not.toHaveBeenCalled()
    await auth.dispose()
    expect(cancel).not.toHaveBeenCalled()
  } finally {
    finishCancellation()
    await within(published.response.body!.cancel(), 500)
    await auth.dispose()
  }
  expect(cancel).toHaveBeenCalledTimes(1)
})

test('dispose logs only the kind of a provider body cancellation failure', async () => {
  const host = fakeHost()
  const { adapter } = fakeAdapter()
  const logged = Promise.withResolvers<void>()
  const info = mock(() => logged.resolve())
  const auth = await installOpenCode2Auth(host.ctx, adapter, {
    ...GATE,
    logger: { warn: () => {}, info },
  })
  const retiredResponse = host.hooks.find(
    (hook) => hook.name === 'http.response',
  )!
  const owned = await host.fire('http.request', request())
  const response = new Response(
    new ReadableStream<Uint8Array>({
      cancel() {
        throw new TypeError('provider detail')
      },
    }),
  )
  const draft = { ...owned, response }

  await auth.dispose()
  await within(Promise.resolve(retiredResponse.callback(draft as never)), 500)
  expect(draft.response.status).toBe(503)
  await within(logged.promise, 500)
  expect(info).toHaveBeenCalledTimes(1)
  expect(info).toHaveBeenCalledWith(
    'opencode2 auth could not cancel a discarded response body',
    { error: 'TypeError' },
  )
})

test('every adapter hook gets a signal, composed with the HTTP request signal where available', async () => {
  const host = fakeHost()
  const signals = new Map<string, AbortSignal | undefined>()
  const record = (kind: string, signal: AbortSignal | undefined) => {
    signals.set(kind, signal)
    return undefined
  }
  const { adapter } = fakeAdapter(undefined, {
    chooseAccount({ phase, signal }) {
      record(`chooseAccount:${phase}`, signal)
      return 'A'
    },
    accountHeaders({ signal, sessionID }) {
      record(`accountHeaders:${sessionID}`, signal)
      return { authorization: 'owned account token' }
    },
    rewriteRequest: ({ signal }) => record('rewriteRequest', signal),
    answeredBy: ({ signal }) => record('answeredBy', signal),
    quotaFromHeaders: (_headers, _status, _attempt, context) =>
      record('quotaFromHeaders', context?.signal),
    limitFromResponse: ({ signal }) => record('limitFromResponse', signal),
    onAttemptEnd: ({ transport }, _outcome, context) =>
      record(`onAttemptEnd:${transport}`, context?.signal),
    rewriteResponse: ({ signal }) => record('rewriteResponse', signal),
    responseRetry: ({ signal }) => record('responseRetry', signal),
    retrySameAccount({ signal }) {
      record('retrySameAccount', signal)
      return { accountId: 'B' }
    },
    dropSameAccountRetry: ({ signal }) =>
      record('dropSameAccountRetry', signal),
    limitFromError(_error, _attempt, context) {
      record('limitFromError', context?.signal)
      return { reason: 'test limit' }
    },
    dropChoice: ({ signal }) => record('dropChoice', signal),
    rewriteHandshakeURL: ({ signal }) => record('rewriteHandshakeURL', signal),
    rewriteWebSocketFrame: ({ signal }) =>
      record('rewriteWebSocketFrame', signal),
    inspectEvent: ({ signal }) => record('inspectEvent', signal),
  })
  const auth = await installOpenCode2Auth(host.ctx, adapter, GATE)
  const requestAbort = new AbortController()
  const draft = await host.fire(
    'http.request',
    request('ses_owned', requestAbort.signal),
  )
  await host.fire('http.response', {
    ...draft,
    response: new Response(null, { status: 429 }),
  })
  await host.fire('retry', {
    ...draft,
    attempt: 2,
    decision: { retry: false },
    error: { type: 'provider.limit', message: 'test limit' },
  })
  const httpHooks = [
    'chooseAccount:request',
    'accountHeaders:ses_owned',
    'rewriteRequest',
    'answeredBy',
    'quotaFromHeaders',
    'limitFromResponse',
    'onAttemptEnd:http',
    'rewriteResponse',
    'responseRetry',
  ]
  requestAbort.abort('request stopped')
  for (const hook of httpHooks) {
    expect(signals.get(hook)?.reason).toBe('request stopped')
  }

  const ws = scopeFor('primary', 'ses_ws')
  await host.fire('experimental.ws.handshake', {
    ...ws,
    url: 'wss://provider.invalid',
    headers: { authorization: placeholderSecret(PROVIDER) },
  })
  await host.fire('experimental.ws.send', { ...ws, frame: 'outgoing' })
  await host.fire('experimental.ws.receive', { ...ws, frame: 'incoming' })
  const installerHooks = [
    'chooseAccount:request',
    'chooseAccount:retry',
    'accountHeaders:ses_ws',
    'retrySameAccount',
    'dropSameAccountRetry',
    'limitFromError',
    'dropChoice',
    'rewriteHandshakeURL',
    'rewriteWebSocketFrame',
    'inspectEvent',
  ]
  for (const hook of installerHooks)
    expect(signals.get(hook)?.aborted).toBe(false)
  await auth.dispose()
  for (const hook of [...installerHooks, 'onAttemptEnd:ws']) {
    expect(signals.get(hook)?.aborted).toBe(true)
  }
})
