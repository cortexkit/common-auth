import type { SessionRetryDecision } from '@opencode/plugin/promise/session'
import { MAX_TERMINAL_HOLD_MS } from '../limits/hold-bounds.js'
import { hasVaultHost } from '../util/vault-host.js'
import {
  AccountLimitError,
  AccountUnavailableError,
  OpenCode2AuthError,
} from './errors.js'
import { placeholderSecret } from './integration.js'
import { watchServerSentEvents } from './sse.js'
import type {
  AccountHeadersResult,
  AccountRequest,
  Attempt,
  AttemptOutcome,
  ChooseAccountInput,
  ChooseAccountResult,
  HeaderEdits,
  InstallOpenCode2AuthOptions,
  LimitSignal,
  OpenCode2AuthAdapter,
  OpenCode2AuthEventName,
  OpenCode2AuthEvents,
  OpenCode2AuthInstallation,
  OpenCode2HookContext,
  RequestKind,
  RequestScope,
  ResponseAccount,
  RetryDisposition,
  RetryReason,
  SameAccountRetryInput,
  SameAccountRetryResult,
  SelectingHook,
  Transport,
} from './types.js'
import { LOCAL_RATE_LIMIT_MESSAGE } from './types.js'

export const DEFAULT_MAX_RECORDS = 512

// OpenCode waits for disposal before loading a replacement. Leave room within
// the five seconds plugins budget for each disposal step.
const DISPOSE_GRACE_MS = 2_000

/** Cache-bound holds allow a one-hour cache lifetime plus maximum session jitter. */
export const MAX_RETRY_HOLD_MS = 3_621_000

export { MAX_TERMINAL_HOLD_MS }

/** Formats a local 429 message using epoch milliseconds for the reset and clock. */
export function formatLocalRateLimitMessage(
  resetAt: number | undefined,
  now: number,
): string {
  if (
    resetAt === undefined ||
    !Number.isFinite(resetAt) ||
    !(resetAt > now && resetAt - now <= MAX_TERMINAL_HOLD_MS)
  )
    return LOCAL_RATE_LIMIT_MESSAGE

  const minute = new Date(Math.ceil(resetAt / 60_000) * 60_000)
  const utc = minute.toISOString().slice(0, 16).replace('T', ' ')
  return `No account can serve this request until ${utc} UTC, when the earliest limit resets.`
}

/**
 * The request header `model.request` sets to the attempt it started. The
 * host builds the HTTP request and the WebSocket handshake from the headers
 * `model.request` leaves, so `http.request` and `experimental.ws.handshake`
 * read it to find their own attempt among several of one session and kind,
 * and remove it: it never reaches the wire.
 */
export const ATTEMPT_HEADER = 'x-common-auth-attempt'

type OpenAttempt<A> = { -readonly [K in keyof Attempt<A>]: Attempt<A>[K] }
type AttemptError = NonNullable<AttemptOutcome['error']>

interface RequestToken {
  readonly excluded: Set<string>
  outputRoute?: Pick<AccountRequest, 'accountId' | 'modelID' | 'agent'>
}

interface FallbackGuard {
  readonly sessionID: string
  readonly request: RequestToken
  readonly route: NonNullable<RequestToken['outputRoute']>
  readonly sameAccountRetry: boolean
  readonly continuesRead: boolean
  wsAttemptId: string
  httpAttemptId?: string
}

/**
 * One attempt: an account chosen for one send of one session and request
 * kind. Several attempts of one session and kind can be open at once.
 * Neither quota headers nor stream events name the account, and the retry
 * hook names only the session, agent and model, so every reading is attributed
 * through the attempt it was tied to.
 */
interface AttemptRecord<A> {
  /** Unique within the installation; also the attempt's `attemptId`. */
  readonly id: string
  /** Orders starts and ends so a past refusal cannot mask a later failure. */
  readonly startOrder: number
  endOrder?: number
  readonly key: string
  readonly scope: RequestScope
  readonly request: RequestToken
  /**
   * `undefined` when the adapter had no account for this attempt. Changes
   * only when `answeredBy` rebinds the attempt.
   */
  accountId: string | undefined
  readonly headers: HeaderEdits
  signal: AbortSignal
  /** The handle given to the adapter and listeners; absent without an account. */
  readonly attempt: OpenAttempt<A> | undefined
  readonly local?: ChooseAccountInput['localLimit']
  /**
   * The transport hook that carried this attempt. A second transport hook
   * for the same attempt is a new send and gets a new attempt.
   */
  transport?: Transport
  /** Older guarded HTTP sends cannot retire the current handoff's request. */
  fallbackHandoff?: FallbackGuard
  status?: number
  outputStarted: boolean
  /** An attributed read failed: witnessed by the HTTP reader or an unfinished socket response. */
  readFailed?: boolean
  /** An adapter's response, event or chooser veto belongs to this attempt only. */
  hostRetry?: RetryDisposition['hostRetry']
  limit?: { readonly signal: LimitSignal; readonly delivered: Promise<void> }
  /**
   * Set while a retry hook call decides about this attempt. The adapter can
   * keep that call waiting for minutes, and another call must not judge the
   * attempt again meanwhile.
   */
  deciding?: boolean
  /** Set once the retry hook has decided about this attempt. */
  judged?: boolean
  /** Set when the retry hook asked the host to retry it on another account. */
  rerouted?: boolean
  /** A recovery was checked, or this send is itself a same-account recovery. */
  sameAccountRetry?: boolean
  /**
   * This send continues an interrupted read. One reply can lose its connection
   * many times, so new output permits one more continuation.
   */
  continuesRead?: boolean
  /** The provider sent the reply's terminal event. */
  complete?: boolean
  /** Set when the attempt ended; settles once `onAttemptEnd` has. */
  ended?: Promise<void>
  /** Why the attempt ended without completing, when it did. */
  endError?: AttemptError
}

/**
 * What the retry hook decided about an attempt it asked the host to retry,
 * waiting for the next attempt of the same session and kind.
 */
interface PendingRetry {
  readonly request: RequestToken
  readonly attemptId: string
  readonly sessionID: string
  readonly order: number
  readonly accountId: string | undefined
  /** A host-approved transport retry that needs no new adapter choice. */
  readonly reuseFallbackAccount?: true
  /** A targeted hold must be re-checked rather than dispatched from next. */
  readonly wake?: ChooseAccountInput['wake']
  /** A retry that reuses its route without committing an adapter choice. */
  readonly sameAccount?: {
    readonly accountId: string
    readonly input: SameAccountRetryInput
    /** Output already exists in this turn: a changed route must fail rather than choose afresh. */
    readonly continuation?: boolean
  }
  readonly rerouteFrom?: {
    readonly accountId: string
    readonly limit: LimitSignal
  }
  /** The committed choice, including the refused account when it was returned. */
  readonly next?: {
    readonly accountId: string
    readonly input: ChooseAccountInput
  }
}

type HookDraft = {
  readonly sessionID: string
  readonly agent: string
  readonly model: { readonly providerID: string; readonly id: string }
  readonly kind: RequestKind
}

const keyOf = (sessionID: string, kind: string) =>
  JSON.stringify([sessionID, kind])

const scopeOf = (draft: HookDraft): RequestScope => ({
  providerID: draft.model.providerID,
  modelID: draft.model.id,
  sessionID: draft.sessionID,
  agent: draft.agent,
  kind: draft.kind,
})

// A header value is a string or null, so an object under `headers` can only
// be the `{headers, attempt}` form.
function isHeadersResult<A>(
  value: HeaderEdits | AccountHeadersResult<A>,
): value is AccountHeadersResult<A> {
  const headers = (value as { headers?: unknown }).headers
  return typeof headers === 'object' && headers !== null
}

/**
 * Forwards a response body and reports how it ended: read to the end
 * (`undefined`), errored, or cancelled by whoever was reading it.
 */
function trackBody(
  source: ReadableStream<Uint8Array>,
  onEnd: (error?: AttemptError) => boolean | undefined,
): ReadableStream<Uint8Array> {
  const reader = source.getReader()
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      let chunk: Awaited<ReturnType<typeof reader.read>>
      try {
        chunk = await reader.read()
      } catch (error) {
        const complete = onEnd({
          reason: 'failed',
          message: error instanceof Error ? error.message : String(error),
        })
        if (complete) controller.close()
        else controller.error(error)
        return
      }
      if (chunk.done) {
        onEnd()
        controller.close()
      } else {
        controller.enqueue(chunk.value)
      }
    },
    async cancel(reason) {
      onEnd({
        reason: 'cancelled',
        ...(reason === undefined ? {} : { message: String(reason) }),
      })
      await reader.cancel(reason)
    },
  })
}

/** Applies edits to a plain header record, replacing every spelling of each name. */
export function applyHeaderEdits(
  target: Record<string, string>,
  edits: HeaderEdits,
): void {
  for (const [name, value] of Object.entries(edits)) {
    const lower = name.toLowerCase()
    for (const existing of Object.keys(target)) {
      if (existing.toLowerCase() === lower) delete target[existing]
    }
    if (value !== null) target[name] = value
  }
}

function applyHeaderEditsTo(target: Headers, edits: HeaderEdits): void {
  for (const [name, value] of Object.entries(edits)) {
    if (value === null) target.delete(name)
    else target.set(name, value)
  }
}

type HookRegistration = { dispose(): Promise<void> | void }

/**
 * Installs multi-account auth on OpenCode 2's own provider drivers. Every
 * hook is scoped to `adapter.providerID`:
 *
 * - `model.request` picks the account for one model call of a session and
 *   request kind, which starts a new attempt, sets its headers and marks the
 *   request with the attempt (`ATTEMPT_HEADER`);
 * - `http.request` and `experimental.ws.handshake` find the attempt by that
 *   mark, remove it and set the account headers again, because the host
 *   applies its own credential after `model.request`;
 * - `experimental.ws.send` rewrites each outgoing frame if the adapter
 *   provides a rewrite, and refuses owned sends during disposal;
 * - `http.response` and `experimental.ws.receive` read quota, refusals,
 *   whether output has started and when the response ended, attributed to
 *   an attempt by the rules below;
 * - `retry` asks the host to retry at once when an account was refused
 *   before any output and `chooseAccount` names another account for the
 *   next attempt, keeps the host's decision when the refused account was the
 *   last one that can serve. After output, only a lost read (HTTP or
 *   WebSocket) with adapter-approved same-account continuation can keep the
 *   host's retry.
 *
 * Attribution. A send belongs to the attempt named by the mark
 * `model.request` left on it, so several attempts of one session and kind
 * can be in flight at once, each on its own account. An HTTP response
 * belongs to the attempt whose `http.request` produced its request object,
 * and to nothing else. The host hands `http.response` the request object the
 * `http.request` hooks left, so a different object means a later hook
 * replaced it; nothing then proves which send the response answers, and its
 * feedback is dropped rather than guessed by recency. A WebSocket frame
 * names no attempt, so frames go to the newest open attempt of their session
 * and kind that went out over WebSocket, and an older one is abandoned as
 * soon as a newer attempt of that session and kind begins or goes out over
 * WebSocket: the host runs one exchange at a time on a session's socket.
 * Anything else is attributed to no attempt and reaches no adapter callback
 * or listener.
 *
 * With `gateOnPlaceholder`, `model.request` is a no-op. Each transport hook
 * compares the host-prepared secret exactly, then selects a fresh attempt only
 * for an owned send. Request-object attribution therefore needs no attempt
 * header. Frames are owned by the latest handshake of their session and kind;
 * retry runs only when the session's latest transport was owned. The host's
 * retry hook has no request identity, so a session that has mixed owned and
 * foreign transports leaves failover and holds to the host. Identity-preserving
 * retries through `retrySameAccount` do not select an account and remain allowed.
 */
export async function installOpenCode2Auth<Q, A = unknown>(
  ctx: OpenCode2HookContext,
  adapter: OpenCode2AuthAdapter<Q, A, ChooseAccountResult>,
  options: InstallOpenCode2AuthOptions = {},
): Promise<OpenCode2AuthInstallation<Q, A>> {
  const registrations: HookRegistration[] = []
  try {
    return await installAuth(ctx, adapter, options, registrations)
  } catch (error) {
    // A failed install leaves no handle for the caller to clean up. A disposal
    // failure must neither skip another hook nor hide the installation error.
    await Promise.allSettled(
      registrations.map(async (registration) => registration.dispose()),
    )
    throw error
  }
}

async function installAuth<Q, A>(
  ctx: OpenCode2HookContext,
  adapter: OpenCode2AuthAdapter<Q, A, ChooseAccountResult>,
  options: InstallOpenCode2AuthOptions,
  registrations: HookRegistration[],
): Promise<OpenCode2AuthInstallation<Q, A>> {
  const { providerID } = adapter
  const ownership = options.gateOnPlaceholder
  const owns = (headers: Headers) =>
    ownership === undefined ||
    ownership.credential(headers) === placeholderSecret(providerID)
  const logger = options.logger
  const maxRecords = Math.max(1, options.maxRecords ?? DEFAULT_MAX_RECORDS)
  const hostRetryLimit = options.hostRetryLimit ?? 10
  // Retry labels start at 2; count the retry being decided as still available.
  const remainingHostRetries = (attempt: number) => hostRetryLimit + 2 - attempt
  const forbidden = [
    ...(options.hostCredentials ?? [placeholderSecret(providerID)]),
    // An owned request must replace its placeholder even if a caller customizes
    // the list of other host credentials forbidden on the wire.
    ...(ownership ? [placeholderSecret(providerID)] : []),
  ].filter((value) => value !== '')
  /** Every attempt still held, oldest first. */
  const attempts = new Map<string, AttemptRecord<A>>()
  const byRequest = new WeakMap<Request, AttemptRecord<A>>()
  /** Retries the retry hook asked for, by `sessionID:kind`. */
  const pendingRetries = new Map<string, PendingRetry>()
  // OpenCode can fall back to HTTP after a WebSocket handshake. The HTTP hook
  // carries no link to it, so keep the output account by session and kind.
  // An ambiguous send failure can leave the next request pinned or refused.
  // A terminal may belong to an earlier run, so only a user interrupt clears
  // the guard without an attributable reply, local refusal or session cleanup.
  const fallbackGuards = new Map<string, FallbackGuard>()
  let warnedFallbackLimit = false
  // A shared clock orders retries and terminal observations without retaining session state.
  let retryOrder = 0
  // The host names only session/kind for frames, and for retry no kind at all.
  // A transport's prepared credential, never global login state, owns these.
  const ownedSockets = new Set<string>()
  const latestTransportOwned = new Map<string, boolean>()
  const transportSeen = new Map<
    string,
    { ownedSeen: boolean; foreignSeen: boolean }
  >()
  let disposal: Promise<void> | undefined
  const abort = new AbortController()
  const mixed = (sessionID: string) => {
    const seen = transportSeen.get(sessionID)
    return seen?.ownedSeen === true && seen.foreignSeen
  }
  const recordTransport = (sessionID: string, owned: boolean) => {
    latestTransportOwned.set(sessionID, owned)
    const seen = transportSeen.get(sessionID) ?? {
      ownedSeen: false,
      foreignSeen: false,
    }
    if (owned) seen.ownedSeen = true
    else seen.foreignSeen = true
    transportSeen.set(sessionID, seen)
  }
  const transportOwned = (scope: RequestScope, headers: Headers) => {
    const refuse = ownership?.refuseMisplaced
    const carriers = refuse
      ? [...headers].filter(([, value]) =>
          value.includes(placeholderSecret(providerID)),
        )
      : []
    const owned = owns(headers) && (!refuse || carriers.length > 0)
    if (refuse) {
      if (carriers.length > 0 && (carriers.length !== 1 || !owned)) {
        if (!disposal) recordTransport(scope.sessionID, false)
        throw new OpenCode2AuthError({
          kind: 'placement-refused',
          providerID,
          sessionID: scope.sessionID,
          requestKind: scope.kind,
          message: refuse(carriers[0]?.[0] ?? ''),
        })
      }
    }
    if (!disposal) recordTransport(scope.sessionID, owned)
    return owned
  }
  let warnedUnprovenResponse = false
  let warnedUnmarkedSend = false
  const listeners = new Map<
    OpenCode2AuthEventName,
    Set<(payload: never) => void | Promise<void>>
  >()
  let seq = 0
  let choiceSeq = 0
  const newChoiceId = () => `choice-${++choiceSeq}`
  let attemptOrder = 0
  /** Only active hook calls are held; forgetting never leaves a session tombstone. */
  const inFlight = new Map<
    string,
    { tokens: Set<object>; interruptGeneration: number }
  >()

  const warn = (message: string, data?: unknown) => {
    try {
      logger?.warn(message, data)
    } catch {}
  }
  const describe = (error: unknown) =>
    error instanceof Error ? error.message : String(error)
  const requestSignal = (request: Request) =>
    AbortSignal.any([abort.signal, request.signal])

  // Track completion without changing when the adapter is called or what it returns.
  const adapterWork = new Set<Promise<void>>()
  const trackAdapterWork = <T>(run: () => T): T => {
    const { promise, resolve } = Promise.withResolvers<void>()
    adapterWork.add(promise)
    const settle = () => {
      adapterWork.delete(promise)
      resolve()
    }
    try {
      const result = run()
      void Promise.resolve(result).then(settle, settle)
      return result
    } catch (error) {
      settle()
      throw error
    }
  }

  const retireRequest = (request: RequestToken) => {
    request.excluded.clear()
    delete request.outputRoute
  }
  const exclusions = (request: RequestToken) =>
    request.excluded.size === 0 ? {} : { excluded: [...request.excluded] }
  const rejectsExcluded = (
    accountId: string | undefined,
    input: ChooseAccountInput,
    request: RequestToken,
  ) => {
    if (
      (!options.enforceRequestExclusion && !input.localLimit) ||
      accountId === undefined ||
      !request.excluded.has(accountId)
    )
      return false
    warn(
      'opencode2 auth ignored a chooser result for a request-excluded account',
      {
        sessionID: input.sessionID,
        kind: input.kind,
        phase: input.phase,
        accountId,
      },
    )
    return true
  }

  // Adapter choices may enqueue work by session and request kind. Serialize
  // their consumption and release so a new choice of that kind cannot overtake
  // cleanup, even after forgetting. Kinds have separate queues because the
  // adapter may wait for minutes in one: a title must not wait for the main
  // task's next account, nor the main task for a background compaction's.
  const choiceWork = new Map<string, Promise<void>>()
  const inChoiceOrder = <T>(key: string, run: () => Promise<T>): Promise<T> => {
    const result = (choiceWork.get(key) ?? Promise.resolve()).then(run)
    const settled = result.then(
      () => {},
      () => {},
    )
    choiceWork.set(key, settled)
    void settled.then(() => {
      if (choiceWork.get(key) === settled) choiceWork.delete(key)
    })
    return result
  }
  const afterChoiceWork = <T>(
    key: string,
    run: () => Promise<T>,
  ): Promise<T> => {
    const pending = choiceWork.get(key)
    // A request-side choice runs outside the queue but may enqueue its own release.
    return pending ? pending.then(() => afterChoiceWork(key, run)) : run()
  }
  const releaseChoice = async (next: NonNullable<PendingRetry['next']>) => {
    if (disposal) return
    try {
      await trackAdapterWork(() =>
        adapter.dropChoice?.({ ...next.input, accountId: next.accountId }),
      )
    } catch (error) {
      if (disposal) return
      warn('opencode2 auth dropChoice threw; the request is unaffected', {
        sessionID: next.input.sessionID,
        error: describe(error),
      })
    }
  }
  const releaseSameAccount = async (
    next: NonNullable<PendingRetry['sameAccount']>,
  ) => {
    if (disposal) return
    try {
      await trackAdapterWork(() =>
        adapter.dropSameAccountRetry?.({
          ...next.input,
          accountId: next.accountId,
        }),
      )
    } catch (error) {
      if (disposal) return
      warn(
        'opencode2 auth dropSameAccountRetry threw; the request is unaffected',
        {
          sessionID: next.input.sessionID,
          error: describe(error),
        },
      )
    }
  }
  const releaseRetry = async (pending: PendingRetry) => {
    if (pending.next) await releaseChoice(pending.next)
    if (pending.sameAccount) await releaseSameAccount(pending.sameAccount)
  }
  const discardPending = (key: string) => {
    const pending = pendingRetries.get(key)
    pendingRetries.delete(key)
    if (pending) void inChoiceOrder(key, () => releaseRetry(pending))
  }

  const emit = async <E extends OpenCode2AuthEventName>(
    event: E,
    payload: OpenCode2AuthEvents<Q, A>[E],
  ): Promise<void> => {
    const set = listeners.get(event)
    if (!set || set.size === 0) return
    await Promise.all(
      [...set].map(async (listener) => {
        try {
          await (listener as (value: OpenCode2AuthEvents<Q, A>[E]) => unknown)(
            payload,
          )
        } catch (error) {
          warn('opencode2 auth listener threw; the request is unaffected', {
            event,
            error: describe(error),
          })
        }
      }),
    )
  }

  const emitRetry = async (payload: OpenCode2AuthEvents<Q, A>['retry']) => {
    const transports = new Set(
      [...attempts.values()]
        .filter((rec) => rec.scope.sessionID === payload.sessionID)
        .map((rec) => rec.transport)
        .filter((transport) => transport !== undefined),
    )
    const transport =
      payload.handle?.transport ??
      (transports.size === 1 ? [...transports][0] : 'unknown')
    try {
      logger?.info?.('opencode2 auth retry decision', {
        sessionID: payload.sessionID,
        transport,
        attempt: payload.attempt,
        reason:
          payload.reason === 'host-decides' && mixed(payload.sessionID)
            ? 'mixed-session'
            : payload.reason,
        retry: payload.decision.retry,
      })
    } catch {}
    await emit('retry', payload)
  }

  const deliverEnd = async (
    attempt: Attempt<A>,
    outcome: AttemptOutcome,
    signal: AbortSignal,
  ) => {
    try {
      await trackAdapterWork(() =>
        adapter.onAttemptEnd?.(attempt, outcome, { signal }),
      )
    } catch (error) {
      if (disposal) return
      warn('opencode2 auth onAttemptEnd threw; the request is unaffected', {
        attemptId: attempt.attemptId,
        error: describe(error),
      })
    }
  }

  /** Ends an attempt once; later calls for the same attempt do nothing. */
  const finish = (
    rec: AttemptRecord<A>,
    error?: AttemptError,
    disposing = false,
  ) => {
    if ((disposal && !disposing) || rec.ended) return
    if (!rec.attempt) {
      if (rec.local) {
        rec.endOrder = ++attemptOrder
        rec.ended = Promise.resolve()
      }
      return
    }
    const outcome: AttemptOutcome = {
      ...(rec.status === undefined ? {} : { status: rec.status }),
      outputStarted: rec.outputStarted,
      ...(rec.limit ? { limit: rec.limit.signal } : {}),
      ...(error ? { error } : {}),
    }
    if (error) rec.endError = error
    // An error status can end before retry runs, and a limit may have arrived
    // on an earlier event. Neither is a successful logical request.
    // Only the exclusions end here, not the pin to the account whose output was
    // shown: the host can cancel a body it stopped waiting for, or read one that
    // closed empty, and then retry the same request. A new prompt starts a new
    // request without the pin.
    if (
      fallbackGuards.get(rec.key)?.request !== rec.request &&
      (!rec.fallbackHandoff || rec.fallbackHandoff.httpAttemptId === rec.id) &&
      (error?.reason === 'cancelled' ||
        (!error &&
          !rec.limit &&
          (rec.status === undefined || rec.status < 400)))
    )
      rec.request.excluded.clear()
    rec.endOrder = ++attemptOrder
    // Mark the attempt before calling the adapter, which may reenter disposal.
    const { promise, resolve } = Promise.withResolvers<void>()
    rec.ended = promise
    void deliverEnd(rec.attempt, outcome, rec.signal).then(resolve)
  }

  const abandon = (rec: AttemptRecord<A>, message: string) =>
    finish(rec, { reason: 'abandoned', message })

  /** The attempts of one session and kind, oldest first. */
  const attemptsOf = (key: string) =>
    [...attempts.values()].filter((rec) => rec.key === key)
  const newestOf = (key: string) => attemptsOf(key).at(-1)

  /** Forgets an attempt and any pending retry it owns, or whose key is no longer held. */
  const drop = (rec: AttemptRecord<A>) => {
    attempts.delete(rec.id)
    if (
      pendingRetries.get(rec.key)?.attemptId === rec.id ||
      !attemptsOf(rec.key).length
    )
      discardPending(rec.key)
  }

  const remember = (rec: AttemptRecord<A>) => {
    attempts.set(rec.id, rec)
    while (attempts.size > maxRecords) {
      const oldest = attempts.values().next().value
      if (oldest === undefined) break
      abandon(oldest, 'dropped to keep the record bound')
      drop(oldest)
    }
  }

  const accountOf = (rec: AttemptRecord<A>): AccountRequest | undefined =>
    rec.accountId === undefined
      ? undefined
      : { ...rec.scope, accountId: rec.accountId }

  const noAccount = (scope: RequestScope, message?: string) =>
    new OpenCode2AuthError({
      kind: 'no-account',
      providerID,
      sessionID: scope.sessionID,
      requestKind: scope.kind,
      ...(message === undefined ? {} : { message }),
    })
  const selectionRevoked = (scope: RequestScope) =>
    noAccount(
      scope,
      `${providerID} ${scope.kind} request has no account: its auth selection was revoked by session forgetting or installation disposal`,
    )

  const requireFallbackRoom = (key: string, scope: RequestScope) => {
    if (fallbackGuards.has(key) || fallbackGuards.size < maxRecords) return
    // Dropping an unresolved guard could let its eventual fallback change accounts.
    if (!warnedFallbackLimit) {
      warnedFallbackLimit = true
      warn('opencode2 auth reached the continuation fallback guard limit', {
        maxRecords,
      })
    }
    throw noAccount(scope)
  }

  const checkFallbackRoute = (scope: RequestScope, fallback: FallbackGuard) => {
    if (
      fallback.route.modelID !== scope.modelID ||
      fallback.route.agent !== scope.agent ||
      mixed(scope.sessionID)
    )
      throw noAccount(scope)
  }

  /** Lets another account go on with a shown reply. */
  const releaseOutputRoute = (key: string, request: RequestToken) => {
    delete request.outputRoute
    if (fallbackGuards.get(key)?.request === request) fallbackGuards.delete(key)
  }

  const onFallbackRefusal = (key: string, fallback: FallbackGuard) => {
    const { wsAttemptId, httpAttemptId } = fallback
    return () => {
      // A local refusal ends this handoff but must not clear a newer one or
      // unpin a retry that still carries this logical request's output route.
      if (
        fallbackGuards.get(key) === fallback &&
        fallback.wsAttemptId === wsAttemptId &&
        fallback.httpAttemptId === httpAttemptId
      )
        fallbackGuards.delete(key)
    }
  }

  const guardFallback = (rec: AttemptRecord<A>) => {
    const route = rec.request.outputRoute
    if (!route) return
    requireFallbackRoom(rec.key, rec.scope)
    const fallback = fallbackGuards.get(rec.key)
    if (fallback) {
      if (fallback.request !== rec.request) throw noAccount(rec.scope)
      fallback.wsAttemptId = rec.id
      delete fallback.httpAttemptId
    } else {
      fallbackGuards.set(rec.key, {
        sessionID: rec.scope.sessionID,
        request: rec.request,
        route,
        sameAccountRetry: rec.sameAccountRetry === true,
        continuesRead: rec.continuesRead === true,
        wsAttemptId: rec.id,
      })
    }
  }

  const revokeSelections = (sessionID: string) => {
    inFlight.get(sessionID)?.tokens.clear()
    inFlight.delete(sessionID)
  }

  /**
   * Owns selection through its transport handoff, not just the adapter calls.
   * Deleting a session's tokens revokes its old calls without poisoning reuse of
   * that id. Each await must recheck before calling the adapter or publishing.
   * `interrupted` tells whether the user stopped the session's run since this
   * call began. It does not revoke the call, which still records what it learned.
   */
  const withSelection = async <T>(
    scope: RequestScope,
    run: (assertActive: () => void, interrupted: () => boolean) => Promise<T>,
  ): Promise<T> => {
    if (disposal) throw selectionRevoked(scope)
    let selections = inFlight.get(scope.sessionID)
    if (!selections) {
      selections = { tokens: new Set(), interruptGeneration: 0 }
      inFlight.set(scope.sessionID, selections)
    }
    const token = {}
    selections.tokens.add(token)
    const assertActive = () => {
      if (disposal || !selections.tokens.has(token))
        throw selectionRevoked(scope)
    }
    const generation = selections.interruptGeneration
    // State created again for a reused session id counts its interrupts from
    // zero, so an equal count proves nothing unless the state is the same one.
    const interrupted = () =>
      inFlight.get(scope.sessionID) !== selections ||
      selections.interruptGeneration !== generation
    try {
      return await run(assertActive, interrupted)
    } finally {
      selections.tokens.delete(token)
      // An old call may settle after a new call has reused the session id.
      if (
        selections.tokens.size === 0 &&
        inFlight.get(scope.sessionID) === selections
      )
        inFlight.delete(scope.sessionID)
    }
  }

  /** Runs a retry hook call's decision and keeps other calls off its attempt. */
  const whileDeciding = async (
    rec: AttemptRecord<A>,
    run: Parameters<typeof withSelection<void>>[1],
  ) => {
    rec.deciding = true
    try {
      await withSelection(rec.scope, run)
    } finally {
      delete rec.deciding
    }
  }

  const guard = (scope: RequestScope, headers: Iterable<[string, string]>) => {
    for (const [name, value] of headers) {
      if (forbidden.some((secret) => value.includes(secret))) {
        throw new OpenCode2AuthError({
          kind: 'host-credential-on-wire',
          providerID,
          sessionID: scope.sessionID,
          requestKind: scope.kind,
          message: `${providerID} ${scope.kind} request still carries the host's placeholder credential in ${name}; the adapter's account headers must replace it`,
        })
      }
    }
  }

  /**
   * Retires the attempts a new attempt of the same session and kind
   * supersedes. One that has ended is dropped. One still open stays when it
   * may yet be sent or answered (waiting for its transport, or an HTTP send
   * whose response will name it), since another call of the same session and
   * kind may run beside this one. One on WebSocket is abandoned, because
   * frames name no attempt and the host runs one exchange at a time on a
   * session's socket; one the retry hook already judged is abandoned too,
   * because the host has finished with that call.
   */
  const supersede = (key: string) => {
    for (const rec of attemptsOf(key)) {
      if (rec.ended || (!rec.attempt && !rec.local)) {
        drop(rec)
      } else if (rec.transport === 'ws' || rec.judged) {
        abandon(rec, 'a newer attempt of its session and kind began')
        drop(rec)
      }
    }
  }

  const localLimitOf = (choice: ChooseAccountResult) =>
    choice &&
    typeof choice === 'object' &&
    'rateLimited' in choice &&
    Number.isFinite(choice.rateLimited.retryAfterMs) &&
    choice.rateLimited.retryAfterMs > 0 &&
    !hasVaultHost()
      ? choice.rateLimited
      : undefined

  const selectAttempt = async (
    scope: RequestScope,
    hook: SelectingHook,
    assertActive: () => void,
    transport: Transport | undefined,
    signal: AbortSignal,
    onRequest: (request: RequestToken) => void,
  ): Promise<AttemptRecord<A>> => {
    const key = keyOf(scope.sessionID, scope.kind)
    const selected = await afterChoiceWork(key, async () => {
      assertActive()
      const retried = pendingRetries.get(key)
      const fallback = fallbackGuards.get(key)
      if (fallback) {
        checkFallbackRoute(scope, fallback)
        if (retried && retried.request !== fallback.request)
          throw noAccount(scope)
      }
      const handoff = fallback && {
        fallback,
        refuse: onFallbackRefusal(key, fallback),
      }
      if (transport === 'ws' && retried?.request.outputRoute)
        requireFallbackRoom(key, scope)
      pendingRetries.delete(key)
      const others = attemptsOf(key)
      if (
        retried &&
        others.some(
          (rec) =>
            rec.id !== retried.attemptId &&
            (rec.attempt || rec.local) &&
            !rec.ended,
        )
      )
        warn(
          'opencode2 auth bound a pending retry to an ambiguous concurrent request; keeping its exclusions',
          {
            sessionID: scope.sessionID,
            kind: scope.kind,
          },
        )
      if (!retried && !fallback) {
        // A failed attempt that the host never retried must not seed the next
        // logical request. Live attempts keep their own independent tokens.
        const live = new Set(
          others
            .filter((rec) => (rec.attempt || rec.local) && !rec.ended)
            .map((rec) => rec.request),
        )
        for (const rec of others)
          if (!live.has(rec.request)) retireRequest(rec.request)
      }
      const request = fallback?.request ??
        retried?.request ?? { excluded: new Set<string>() }
      onRequest(request)
      const previousAccountId =
        retried?.accountId ??
        fallback?.route.accountId ??
        newestOf(key)?.accountId
      supersede(key)
      if (disposal) assertActive()
      const next = retried?.next
      const sameAccount = retried?.sameAccount
      const sameRoute =
        sameAccount !== undefined &&
        sameAccount.input.modelID === scope.modelID &&
        sameAccount.input.agent === scope.agent
      const matches =
        next !== undefined &&
        next.input.modelID === scope.modelID &&
        next.input.agent === scope.agent
      const wake = retried?.wake
      const committed = matches && wake === undefined ? next : undefined
      const outputRoute = fallback?.route ?? request.outputRoute
      const input: ChooseAccountInput = {
        ...scope,
        signal,
        phase: 'request',
        choiceId: newChoiceId(),
        ...exclusions(request),
        ...(previousAccountId === undefined ? {} : { previousAccountId }),
        ...(retried?.rerouteFrom ? { rerouteFrom: retried.rerouteFrom } : {}),
        ...(outputRoute ? { pinnedAccountId: outputRoute.accountId } : {}),
        ...(wake === undefined
          ? {}
          : { wake, hostAttempt: next?.input.hostAttempt }),
      }
      if (next && !committed) {
        await inChoiceOrder(key, () => releaseChoice(next))
        assertActive()
      }
      if (sameAccount && !sameRoute) {
        await inChoiceOrder(key, () => releaseSameAccount(sameAccount))
        assertActive()
      }
      if (
        (sameAccount?.continuation && (!sameRoute || mixed(scope.sessionID))) ||
        (outputRoute &&
          (outputRoute.modelID !== scope.modelID ||
            outputRoute.agent !== scope.agent ||
            mixed(scope.sessionID)))
      ) {
        if (sameRoute)
          await inChoiceOrder(key, () => releaseSameAccount(sameAccount))
        if (committed) await inChoiceOrder(key, () => releaseChoice(committed))
        throw noAccount(scope)
      }
      // An HTTP fallback or its approved pre-response transport retry
      // needs no new choice; a quota hold must not skip its recheck.
      let choice: ChooseAccountResult = sameRoute
        ? sameAccount.accountId
        : committed?.accountId
      if (choice === undefined) {
        if (!fallback)
          choice = await trackAdapterWork(() => adapter.chooseAccount(input))
        else if (!retried || retried.reuseFallbackAccount)
          choice = fallback.route.accountId
      }
      if (disposal) assertActive()
      const local = localLimitOf(choice)
      let accountId = typeof choice === 'string' ? choice : undefined
      if (
        (outputRoute &&
          (accountId !== outputRoute.accountId || mixed(scope.sessionID))) ||
        rejectsExcluded(accountId, input, request)
      ) {
        const denied = accountId
        if (sameRoute && sameAccount)
          await inChoiceOrder(key, () => releaseSameAccount(sameAccount))
        else if (denied !== undefined)
          await inChoiceOrder(key, () =>
            releaseChoice(committed ?? { accountId: denied, input }),
          )
        if (outputRoute && !fallback) throw noAccount(scope)
        handoff?.refuse()
        accountId = undefined
        assertActive()
      }
      return {
        input,
        accountId,
        local,
        recovery: {
          sameAccountRetry: sameRoute || fallback?.sameAccountRetry === true,
          continuesRead: sameRoute
            ? sameAccount.input.continuation === 'interrupted-read'
            : fallback?.continuesRead === true,
        },
        request,
        handoff,
        choiceInput: committed?.input ?? input,
        recovered: sameRoute ? sameAccount : undefined,
      }
    })
    assertActive()
    const { request } = selected
    let { local, input, accountId, recovery, handoff } = selected
    // What to release when the account turns out to be unavailable.
    let { choiceInput, recovered } = selected
    let preparedAccountId = accountId
    let headers: HeaderEdits = {}
    let data: A | undefined
    const usedUp = new Set<string>()
    while (accountId !== undefined) {
      const account = accountId
      accountId = undefined
      let result: Awaited<ReturnType<typeof adapter.accountHeaders>> | undefined
      try {
        result = await trackAdapterWork(() =>
          adapter.accountHeaders({ ...scope, accountId: account, signal }),
        )
      } catch (error) {
        if (
          error instanceof AccountLimitError &&
          error.limit.exhausted &&
          !mixed(scope.sessionID)
        ) {
          assertActive()
          // The account is used up before anything was sent, so the request may
          // go to another one, and a shown reply is no longer tied to it.
          usedUp.add(account)
          request.excluded.add(account)
          releaseOutputRoute(key, request)
          handoff = undefined
          recovery = { sameAccountRetry: false, continuesRead: false }
          input = {
            ...scope,
            signal,
            phase: 'request',
            ...exclusions(request),
            previousAccountId: account,
            choiceId: newChoiceId(),
            rerouteFrom: { accountId: account, limit: error.limit },
          }
          choiceInput = input
          recovered = undefined
          const next = await afterChoiceWork(key, async () =>
            trackAdapterWork(() => adapter.chooseAccount(input)),
          )
          const chosen = typeof next === 'string' ? next : undefined
          if (
            chosen !== undefined &&
            (usedUp.has(chosen) || mixed(scope.sessionID))
          )
            await inChoiceOrder(key, () =>
              releaseChoice({ accountId: chosen, input }),
            )
          else if (chosen !== undefined) {
            assertActive()
            accountId = preparedAccountId = chosen
            continue
          }
          throw error
        }
        // A shown reply stays on its account, so only a request without a pin
        // may ask for another one.
        if (
          error instanceof AccountUnavailableError &&
          input.pinnedAccountId === undefined &&
          !mixed(scope.sessionID)
        ) {
          assertActive()
          const unused = { accountId: account, input: choiceInput }
          const retry = recovered
          await inChoiceOrder(key, () =>
            retry ? releaseSameAccount(retry) : releaseChoice(unused),
          )
          assertActive()
          request.excluded.add(account)
          const { wake: _wake, hostAttempt: _hostAttempt, ...before } = input
          input = {
            ...before,
            ...exclusions(request),
            choiceId: newChoiceId(),
            unavailableAccountId: account,
          }
          choiceInput = input
          recovered = undefined
          recovery = { sameAccountRetry: false, continuesRead: false }
          const next = await afterChoiceWork(key, async () =>
            trackAdapterWork(() => adapter.chooseAccount(input)),
          )
          assertActive()
          local = localLimitOf(next)
          if (local) {
            preparedAccountId = undefined
            break
          }
          if (typeof next !== 'string') throw error
          if (request.excluded.has(next) || mixed(scope.sessionID)) {
            await inChoiceOrder(key, () =>
              releaseChoice({ accountId: next, input }),
            )
            throw error
          }
          accountId = preparedAccountId = next
          continue
        }
        if (!handoff) throw error
        assertActive()
        handoff.refuse()
        // Keep the refusal with its request token so a retry cannot fall through
        // to a fresh account selection just because no credentials were sent.
        preparedAccountId = undefined
      }
      assertActive()
      if (handoff) checkFallbackRoute(scope, handoff.fallback)
      if (result !== undefined) {
        if (isHeadersResult(result)) {
          headers = result.headers
          data = result.attempt
        } else {
          headers = result
        }
      }
    }
    const id = `attempt-${++seq}`
    const rec: AttemptRecord<A> = {
      id,
      startOrder: ++attemptOrder,
      key,
      scope,
      request,
      accountId: preparedAccountId,
      headers,
      signal,
      attempt:
        preparedAccountId === undefined
          ? undefined
          : {
              ...scope,
              accountId: preparedAccountId,
              attemptId: id,
              transport,
              data,
            },
      ...(local === undefined ? {} : { local }),
      ...(transport === undefined ? {} : { transport }),
      outputStarted: false,
      ...recovery,
    }
    remember(rec)
    if (rec.attempt) {
      void emit('select', {
        ...scope,
        accountId: rec.attempt.accountId,
        hook,
        ...(input.previousAccountId === undefined
          ? {}
          : { previousAccountId: input.previousAccountId }),
        ...(input.rerouteFrom === undefined
          ? {}
          : { rerouteFrom: input.rerouteFrom }),
        handle: rec.attempt,
      })
    }
    return rec
  }

  /**
   * Starts an attempt. When that fails for a request that continues a reply
   * already shown, a record without an account stays behind: the retry hook
   * then ends the turn. With nothing left, the host's retry would count as a
   * new request and could move the reply to another account.
   */
  const select = async (
    scope: RequestScope,
    hook: SelectingHook,
    assertActive: () => void,
    transport?: Transport,
    signal = abort.signal,
  ): Promise<AttemptRecord<A>> => {
    let request: RequestToken | undefined
    try {
      return await selectAttempt(
        scope,
        hook,
        assertActive,
        transport,
        signal,
        (token) => {
          request = token
        },
      )
    } catch (error) {
      let active = true
      try {
        assertActive()
      } catch {
        active = false
      }
      if (active && request?.outputRoute)
        remember({
          id: `attempt-${++seq}`,
          startOrder: ++attemptOrder,
          key: keyOf(scope.sessionID, scope.kind),
          scope,
          request,
          accountId: undefined,
          headers: {},
          signal,
          attempt: undefined,
          ...(transport === undefined ? {} : { transport }),
          outputStarted: false,
        })
      throw error
    }
  }

  // The transport hooks normally follow `model.request` and carry the mark
  // of the attempt it started. Choosing here too keeps a request that skipped
  // it from going out under the host credential, and a second send of the
  // same attempt from reusing the first send's attempt.
  const bind = async (
    scope: RequestScope,
    hook: SelectingHook,
    transport: Transport,
    mark: string | undefined,
    assertActive: () => void,
    signal = abort.signal,
  ): Promise<AttemptRecord<A>> => {
    const key = keyOf(scope.sessionID, scope.kind)
    let rec = mark === undefined ? undefined : attempts.get(mark)
    if (rec?.key !== key) rec = undefined
    if (!rec) {
      // No mark: the newest attempt of the session and kind is the only
      // candidate the hook can name. Say so once when that is a guess.
      rec = newestOf(key)
      const waiting = attemptsOf(key).filter(
        (other) => other.transport === undefined && !other.ended,
      )
      if (waiting.length > 1 && !warnedUnmarkedSend) {
        warnedUnmarkedSend = true
        warn(
          'opencode2 auth tied a send without its attempt mark to the newest of several waiting attempts',
          { sessionID: scope.sessionID, kind: scope.kind },
        )
      }
    }
    const fallback = fallbackGuards.get(key)
    if (fallback) {
      checkFallbackRoute(scope, fallback)
      if (rec?.request !== fallback.request) rec = undefined
    }
    if (!rec || rec.transport !== undefined || rec.ended)
      rec = await select(scope, hook, assertActive, transport, signal)
    else {
      if (transport === 'ws' && rec.request.outputRoute)
        requireFallbackRoom(key, scope)
      rec.transport = transport
      rec.signal = signal
      if (rec.attempt) rec.attempt.transport = transport
    }
    if (transport === 'ws') {
      if (disposal) assertActive()
      for (const other of attemptsOf(key)) {
        if (other !== rec && other.transport === 'ws')
          abandon(
            other,
            'a newer attempt of its session and kind went out over WebSocket',
          )
      }
    }
    return rec
  }

  // A transport hook that throws stops the send, so its attempt is over.
  const failing = async <T>(rec: AttemptRecord<A>, run: () => Promise<T>) => {
    try {
      return await run()
    } catch (error) {
      finish(rec, { reason: 'failed', message: describe(error) })
      throw error
    }
  }

  const preparing = (rec: AttemptRecord<A>, run: () => Promise<void>) => {
    const fallback = fallbackGuards.get(rec.key)
    const refuse =
      fallback?.request === rec.request
        ? onFallbackRefusal(rec.key, fallback)
        : undefined
    return failing(rec, run).catch((error) => {
      refuse?.()
      throw error
    })
  }

  /** The attempt a frame of this session and kind belongs to, if any. */
  const liveOnSocket = (sessionID: string, kind: string) => {
    const rec = attemptsOf(keyOf(sessionID, kind))
      .filter((each) => each.transport === 'ws')
      .at(-1)
    return rec?.attempt !== undefined && !rec.ended ? rec : undefined
  }

  const noteLimit = (
    rec: AttemptRecord<A>,
    signal: LimitSignal,
    via: Transport | 'error',
  ) => {
    const account = accountOf(rec)
    if (!account || !rec.attempt || rec.limit) return
    rec.limit = {
      signal,
      delivered: emit('limit', {
        ...account,
        via,
        limit: signal,
        outputStarted: rec.outputStarted,
        handle: rec.attempt,
      }),
    }
  }

  const noteQuota = (
    rec: AttemptRecord<A>,
    transport: Transport,
    quota: Q,
    status?: number,
  ) => {
    const account = accountOf(rec)
    if (!account || !rec.attempt) return
    void emit('quota', {
      ...account,
      transport,
      ...(status === undefined ? {} : { status }),
      quota,
      handle: rec.attempt,
    })
  }

  const inspect = (
    rec: AttemptRecord<A>,
    transport: Transport,
    data: string,
    event?: string,
  ) => {
    const attempt = rec.attempt
    if (disposal || !attempt) return
    const verdict = adapter.inspectEvent?.(
      event === undefined
        ? { transport, data, attempt, signal: rec.signal }
        : { transport, data, event, attempt, signal: rec.signal },
    )
    if (disposal || !verdict) return
    if (verdict.quota !== undefined) noteQuota(rec, transport, verdict.quota)
    if (disposal) return
    if (verdict.outputStarted) {
      rec.outputStarted = true
      rec.request.outputRoute ??= {
        accountId: attempt.accountId,
        modelID: attempt.modelID,
        agent: attempt.agent,
      }
    }
    if (verdict.hostRetry === 'veto') rec.hostRetry = 'veto'
    if (verdict.limit) noteLimit(rec, verdict.limit, transport)
    if (verdict.error !== undefined)
      finish(rec, { reason: 'failed', message: verdict.error })
    else if (verdict.done) {
      rec.complete = true
      finish(rec)
    }
  }

  /** Moves an attempt to the account that answered its response. */
  const rebind = (rec: AttemptRecord<A>, answered: ResponseAccount<A>) => {
    const attempt = rec.attempt
    if (!attempt || answered.accountId === rec.accountId) return
    attempt.reboundFrom ??= attempt.accountId
    attempt.accountId = answered.accountId
    if ('data' in answered) attempt.data = answered.data
    rec.accountId = answered.accountId
  }

  const failedOutcome = (rec: AttemptRecord<A>) =>
    !rec.attempt ||
    rec.endError !== undefined ||
    (rec.status !== undefined && rec.status >= 400)

  /**
   * The attempt a retry is about. The retry hook names the session, agent and
   * model, but not the request kind. OpenCode 2.2.7 and 2.6.7 give it the same
   * agent and model as the request's other hooks, and run it only for primary
   * requests and compactions: a failed title is dropped, and generated text is
   * retried without asking plugins.
   *
   * So only attempts with that agent and model are candidates, and titles and
   * generated text only when no primary or compaction attempt is among them. An
   * attempt that another hook call is still deciding about is left out. Of the
   * candidates it is the newest refusal since the latest start, unless already
   * rerouted; else a compaction that failed and was not yet judged, when no
   * primary one did; else, among the primary ones (or all when none is
   * primary), the only one, the newest that failed and was not yet judged, the
   * only one still open, or the newest. Two or more open with nothing else to tell them apart
   * is `ambiguous`: deciding for one could reroute or end the other.
   *
   * A running hook call passes its `own` attempt to check that it still is the
   * one to retry. Then only attempts of the same request kind compete with it:
   * other kinds go on while the adapter keeps the call waiting, and what they
   * send or how they fail says nothing about this attempt.
   */
  const pickForRetry = (
    failure: Pick<HookDraft, 'sessionID' | 'agent' | 'model'>,
    own?: AttemptRecord<A>,
  ): AttemptRecord<A> | 'ambiguous' | undefined => {
    const matching = [...attempts.values()].filter(
      (rec) =>
        rec.scope.sessionID === failure.sessionID &&
        rec.scope.agent === failure.agent &&
        rec.scope.modelID === failure.model.id &&
        (own === undefined || rec.key === own.key),
    )
    const asked = matching.filter(
      ({ scope: { kind } }) => kind === 'primary' || kind === 'compaction',
    )
    const held = (asked.length > 0 ? asked : matching).filter(
      (rec) => rec === own || !rec.deciding,
    )
    const newest = held.at(-1)
    if (!newest) return undefined
    // A refusal on the newest attempt counts while it is still open: a
    // WebSocket limit frame leaves its attempt open until the socket moves on.
    if (newest.limit && !newest.rerouted && newest.endOrder === undefined)
      return newest
    let refused: AttemptRecord<A> | undefined
    for (const rec of held) {
      if (
        rec.limit &&
        !rec.rerouted &&
        rec.endOrder !== undefined &&
        rec.endOrder > (refused?.endOrder ?? newest.startOrder)
      )
        refused = rec
    }
    if (refused) return refused
    const primary = held.filter((rec) => rec.scope.kind === 'primary')
    const pool = primary.length > 0 ? primary : held
    const newestFailed = (recs: AttemptRecord<A>[]) =>
      recs.filter((rec) => !rec.judged && failedOutcome(rec)).at(-1)
    if (pool.length < held.length && !newestFailed(pool)) {
      // Nothing primary is known to have failed, but a compaction is: the
      // retry is about that one. One that was cancelled or replaced is not
      // retried, so it doesn't count.
      const other = newestFailed(
        held.filter(
          (rec) =>
            rec.endError?.reason === 'failed' ||
            (rec.status !== undefined && rec.status >= 400),
        ),
      )
      if (other) return other
    }
    if (pool.length <= 1) return pool[0]
    const failed = newestFailed(pool)
    if (failed) return failed
    const open = pool.filter((rec) => rec.attempt && !rec.ended)
    if (open.length > 1) return 'ambiguous'
    return open[0] ?? pool.at(-1)
  }

  const scoped = { providerID }
  registrations.push(
    await ctx.session.hook(
      'model.request',
      (draft) => {
        if (ownership) return
        return withSelection(scopeOf(draft), async (assertActive) => {
          const rec = await select(
            scopeOf(draft),
            'model.request',
            assertActive,
          )
          assertActive()
          // Only the transport hook knows whether the host can use a local reply.
          if (rec.accountId === undefined && !rec.local)
            throw noAccount(rec.scope)
          applyHeaderEdits(draft.headers, {
            ...rec.headers,
            [ATTEMPT_HEADER]: rec.id,
          })
        })
      },
      scoped,
    ),
  )
  registrations.push(
    await ctx.session.hook(
      'http.request',
      (draft) => {
        if (ownership) {
          const owned = transportOwned(scopeOf(draft), draft.request.headers)
          if (!owned) return
        }
        return withSelection(scopeOf(draft), async (assertActive) => {
          const signal = requestSignal(draft.request)
          const mark = draft.request.headers.get(ATTEMPT_HEADER) ?? undefined
          // With gateOnPlaceholder, each owned transport call creates its own
          // attempt. No ATTEMPT_HEADER is needed to link it to model.request.
          const rec = ownership
            ? await select(
                scopeOf(draft),
                'http.request',
                assertActive,
                'http',
                signal,
              )
            : await bind(
                scopeOf(draft),
                'http.request',
                'http',
                mark,
                assertActive,
                signal,
              )
          assertActive()
          if (rec.local && Object.hasOwn(draft, 'response')) {
            const delay = Math.min(
              900_000,
              Math.max(1_000, rec.local.retryAfterMs),
            )
            const response = Response.json(
              {
                type: 'error',
                error: {
                  type: 'rate_limit_error',
                  message: formatLocalRateLimitMessage(
                    rec.local.resetAt,
                    Date.now(),
                  ),
                },
              },
              {
                status: 429,
                headers: {
                  'content-type': 'application/json',
                  'retry-after-ms': String(delay),
                  'retry-after': String(Math.ceil(delay / 1_000)),
                },
              },
            )
            // Older plugin typings do not declare the response field.
            const reply = draft as typeof draft & { response?: Response }
            if (mark !== undefined) {
              const headers = new Headers(draft.request.headers)
              headers.delete(ATTEMPT_HEADER)
              draft.request = new Request(draft.request, { headers })
            }
            rec.status = response.status
            byRequest.set(draft.request, rec)
            reply.response = response
            try {
              logger?.info?.('opencode2 auth local rate limit reply', {
                sessionID: rec.scope.sessionID,
                transport: 'http',
                reason: rec.local.reason,
              })
            } catch {}
            return
          }
          const account = accountOf(rec)
          const attempt = rec.attempt
          if (!account || !attempt) {
            finish(rec)
            throw noAccount(rec.scope)
          }
          await preparing(rec, async () => {
            let request = draft.request
            if (adapter.rewriteRequest) {
              if (mark !== undefined) {
                // The mark is the installer's own; the adapter's rewrite never
                // sees it.
                const unmarked = new Headers(request.headers)
                unmarked.delete(ATTEMPT_HEADER)
                request = new Request(request, { headers: unmarked })
              }
              request =
                (await trackAdapterWork(() =>
                  adapter.rewriteRequest?.({
                    ...account,
                    request,
                    attempt,
                    signal,
                  }),
                )) ?? request
              assertActive()
            }
            const headers = new Headers(request.headers)
            headers.delete(ATTEMPT_HEADER)
            applyHeaderEditsTo(headers, rec.headers)
            guard(rec.scope, headers.entries())
            const final = new Request(request, { headers })
            const fallback = fallbackGuards.get(rec.key)
            if (fallback?.request === rec.request) {
              checkFallbackRoute(rec.scope, fallback)
              fallback.httpAttemptId = rec.id
              rec.fallbackHandoff = fallback
            }
            rec.signal = requestSignal(final)
            byRequest.set(final, rec)
            draft.request = final
          })
        })
      },
      scoped,
    ),
  )
  registrations.push(
    await ctx.session.hook(
      'http.response',
      async (draft) => {
        const rec = byRequest.get(draft.request)
        if (!rec) {
          if (disposal || ownership) return
          if (!warnedUnprovenResponse) {
            warnedUnprovenResponse = true
            warn(
              'opencode2 auth dropped an http.response whose request it did not produce',
              { sessionID: draft.sessionID, kind: draft.kind },
            )
          }
          return
        }
        // A local reply did not use an account or a provider response body.
        if (rec.local) {
          finish(rec)
          return
        }
        const signal = rec.signal
        const original = draft.response
        let response = original
        let wrappedBody: ReadableStream<Uint8Array> | undefined
        try {
          if (disposal) return
          if (fallbackGuards.get(rec.key)?.httpAttemptId === rec.id)
            fallbackGuards.delete(rec.key)
          if (adapter.answeredBy && rec.attempt) {
            const attempt = rec.attempt
            const answered = await failing(rec, async () =>
              trackAdapterWork(() =>
                adapter.answeredBy?.({
                  request: draft.request,
                  response: original,
                  attempt,
                  signal,
                }),
              ),
            )
            if (disposal) return
            if (answered) rebind(rec, answered)
          }
          const account = accountOf(rec)
          const attempt = rec.attempt
          if (!account || !attempt) return
          rec.status = original.status
          const quota = adapter.quotaFromHeaders?.(
            original.headers,
            original.status,
            attempt,
            { signal },
          )
          if (disposal) return
          if (quota !== undefined)
            noteQuota(rec, 'http', quota, original.status)
          if (disposal) return
          if (!original.ok && adapter.limitFromResponse) {
            const limit = await trackAdapterWork(() =>
              adapter.limitFromResponse?.({
                status: original.status,
                headers: original.headers,
                body: () => original.clone().text(),
                attempt,
                signal,
              }),
            )
            if (disposal) return
            if (limit) noteLimit(rec, limit, 'http')
          }
          // An error response carries no output, so its status is the outcome;
          // ending here keeps the end from depending on whether the host reads
          // the error body to the end.
          if (!original.ok || !original.body) finish(rec)
          if (disposal) return
          if (original.body && (adapter.inspectEvent || adapter.onAttemptEnd)) {
            let body = original.body
            if (adapter.inspectEvent) {
              body = body.pipeThrough(
                watchServerSentEvents(
                  (event) => inspect(rec, 'http', event.data, event.event),
                  (error) =>
                    warn('opencode2 auth event inspection threw', {
                      error: describe(error),
                    }),
                ),
              )
            }
            wrappedBody = trackBody(body, (error) => {
              if (disposal) return
              if (error?.reason === 'failed') {
                // The reply is complete. If the host saw the lost connection,
                // it would ask for the whole reply again.
                if (rec.complete) return true
                rec.readFailed = true
              }
              finish(rec, error)
            })
            response = new Response(wrappedBody, {
              status: original.status,
              statusText: original.statusText,
              headers: original.headers,
            })
          }
          if (adapter.rewriteResponse) {
            const rewritten = await trackAdapterWork(() =>
              adapter.rewriteResponse?.({
                ...account,
                request: draft.request,
                response,
                attempt,
                signal,
              }),
            )
            response = rewritten ?? response
            if (disposal) return
          }
          if (adapter.responseRetry) {
            const disposition = await trackAdapterWork(() =>
              adapter.responseRetry?.({
                ...account,
                request: draft.request,
                response,
                attempt,
                signal,
              }),
            )
            if (disposal) return
            if (disposition === 'veto') rec.hostRetry = 'veto'
          }
          if (response !== original) draft.response = response
        } catch (error) {
          if (!disposal) throw error
        } finally {
          if (disposal) {
            // Cancel the outermost unlocked body so cancellation can reach
            // the provider through any pipes the installer or rewriter added.
            const discardedBody = [
              response.body,
              wrappedBody,
              original.body,
            ].find((body) => body && !body.locked)
            draft.response = new Response(
              'The authentication installation has closed.',
              {
                status: 503,
                headers: {
                  'content-type': 'text/plain; charset=utf-8',
                  'retry-after': '0',
                },
              },
            )
            void discardedBody?.cancel().catch((error: unknown) => {
              try {
                logger?.info?.(
                  'opencode2 auth could not cancel a discarded response body',
                  { error: error instanceof Error ? error.name : typeof error },
                )
              } catch {}
            })
          }
        }
      },
      scoped,
    ),
  )
  registrations.push(
    await ctx.session.hook(
      'experimental.ws.handshake',
      (draft) => {
        if (ownership) {
          const key = keyOf(draft.sessionID, draft.kind)
          // Clear the previous handshake's ownership before selecting: if no
          // account can serve, subsequent frames must not use the old attempt.
          if (!disposal) ownedSockets.delete(key)
          const owned = transportOwned(
            scopeOf(draft),
            new Headers(draft.headers),
          )
          if (!owned) return
        }
        return withSelection(scopeOf(draft), async (assertActive) => {
          const selections = inFlight.get(draft.sessionID)
          const generation = selections?.interruptGeneration
          let mark: string | undefined
          for (const name of Object.keys(draft.headers)) {
            if (name.toLowerCase() !== ATTEMPT_HEADER) continue
            mark ??= draft.headers[name]
            delete draft.headers[name]
          }
          const rec = ownership
            ? await select(
                scopeOf(draft),
                'experimental.ws.handshake',
                assertActive,
                'ws',
              )
            : await bind(
                scopeOf(draft),
                'experimental.ws.handshake',
                'ws',
                mark,
                assertActive,
              )
          assertActive()
          const account = accountOf(rec)
          const attempt = rec.attempt
          if (!account || !attempt) {
            finish(rec)
            throw noAccount(rec.scope)
          }
          await preparing(rec, async () => {
            if (!ownership?.refuseMisplaced)
              applyHeaderEdits(draft.headers, rec.headers)
            const url = adapter.rewriteHandshakeURL?.({
              ...account,
              url: draft.url,
              attempt,
              signal: abort.signal,
            })
            if (disposal) assertActive()
            if (url !== undefined) draft.url = url
            if (ownership?.refuseMisplaced)
              applyHeaderEdits(draft.headers, rec.headers)
            guard(rec.scope, Object.entries(draft.headers))
            assertActive()
            // Credential preparation can finish after the user stops the run.
            if (generation === selections?.interruptGeneration)
              guardFallback(rec)
            ownedSockets.add(rec.key)
          })
        })
      },
      scoped,
    ),
  )
  const rewriteFrame = adapter.rewriteWebSocketFrame?.bind(adapter)
  registrations.push(
    await ctx.session.hook(
      'experimental.ws.send',
      async (draft) => {
        const scope = scopeOf(draft)
        const owned = ownedSockets.has(keyOf(scope.sessionID, scope.kind))
        if (disposal) {
          if (owned) throw selectionRevoked(scope)
          return
        }
        if ((ownership && !owned) || !rewriteFrame) return
        const rec = liveOnSocket(scope.sessionID, scope.kind)
        const frame = await trackAdapterWork(() =>
          rewriteFrame({
            ...scope,
            attempt: rec?.attempt,
            frame: draft.frame,
            signal: abort.signal,
          }),
        )
        if (disposal) throw selectionRevoked(scope)
        if (frame !== undefined) draft.frame = frame
      },
      scoped,
    ),
  )
  registrations.push(
    await ctx.session.hook(
      'experimental.ws.receive',
      (draft) => {
        if (disposal) return
        const key = keyOf(draft.sessionID, draft.kind)
        if (ownership && !ownedSockets.has(key)) return
        const fallback = fallbackGuards.get(key)
        if (fallback && fallback.httpAttemptId === undefined)
          fallbackGuards.delete(key)
        const rec = liveOnSocket(draft.sessionID, draft.kind)
        if (!rec) return
        try {
          inspect(rec, 'ws', draft.frame)
        } catch (error) {
          warn('opencode2 auth frame inspection threw', {
            error: describe(error),
          })
        }
      },
      scoped,
    ),
  )
  registrations.push(
    await ctx.session.hook(
      'retry',
      async (draft) => {
        if (disposal) return
        if (ownership && latestTransportOwned.get(draft.sessionID) !== true)
          return
        const hostDecision = draft.decision
        const hostDecides = () =>
          emitRetry({
            sessionID: draft.sessionID,
            attempt: draft.attempt,
            reason: 'host-decides',
            hostDecision,
            decision: hostDecision,
          })
        if (mixed(draft.sessionID) && !adapter.retrySameAccount) {
          await hostDecides()
          return
        }
        const picked = pickForRetry(draft)
        if (!picked) return
        if (picked === 'ambiguous') {
          // Nothing tells which open attempt failed: keep the host's
          // decision and leave every attempt as it is.
          await emitRetry({
            sessionID: draft.sessionID,
            attempt: draft.attempt,
            reason: 'host-decides',
            hostDecision,
            decision: hostDecision,
          })
          return
        }
        const rec = picked
        const vetoed = () => rec.hostRetry === 'veto'
        // Nothing above awaits on the way here, so `interrupted` covers the
        // whole hook. Once the user stops the run, the host discards this hook's
        // decision: it may still record limits, but must queue no account for
        // the next prompt to inherit.
        await whileDeciding(rec, async (assertActive, interrupted) => {
          const checkRetryActive = assertActive
          const retrySameAccount = adapter.retrySameAccount?.bind(adapter)
          const handle = rec.attempt
          const afterOutput = rec.outputStarted
          const outputAccount = rec.request.outputRoute?.accountId
          const pinned = !afterOutput && outputAccount !== undefined
          const canRecoverPinned = () =>
            !pinned ||
            (handle?.accountId === outputAccount &&
              remainingHostRetries(draft.attempt) >= 1 &&
              !mixed(draft.sessionID))
          if (
            rec.transport === 'ws' &&
            afterOutput &&
            !rec.ended &&
            !rec.limit &&
            !(rec.status !== undefined && rec.status >= 400) &&
            !(draft.error.status !== undefined && draft.error.status >= 400) &&
            draft.error.type === 'provider.transport'
          ) {
            rec.readFailed = true
            finish(rec, { reason: 'failed', message: draft.error.message })
            if (disposal) checkRetryActive()
          }
          if (
            afterOutput &&
            rec.readFailed &&
            retrySameAccount &&
            handle &&
            !mixed(draft.sessionID)
          ) {
            if (!rec.limit) {
              const signal = adapter.limitFromError?.(draft.error, handle, {
                signal: abort.signal,
              })
              if (disposal) checkRetryActive()
              if (signal) noteLimit(rec, signal, 'error')
            }
            if (rec.ended) await rec.ended
            if (rec.limit) await rec.limit.delivered
            checkRetryActive()
          }
          // The host drops read-operation metadata from its retry error. HTTP
          // needs our body reader's failure; WebSocket needs inspected output
          // without a terminal frame, since the host only sends before reading.
          // Ending the socket attempt above also excludes any late frames.
          const canContinue = () =>
            rec.readFailed === true &&
            draft.error.type === 'provider.transport' &&
            hostDecision.retry &&
            remainingHostRetries(draft.attempt) >= 1 &&
            !rec.limit &&
            !(rec.status !== undefined && rec.status >= 400) &&
            !(draft.error.status !== undefined && draft.error.status >= 400) &&
            !handle?.reboundFrom &&
            !vetoed() &&
            !mixed(draft.sessionID)
          const recoveryUsed = () =>
            rec.sameAccountRetry && !(afterOutput && rec.continuesRead)
          if (
            retrySameAccount &&
            handle &&
            (!afterOutput || canContinue()) &&
            canRecoverPinned() &&
            (!vetoed() || mixed(draft.sessionID)) &&
            !recoveryUsed()
          ) {
            if (rec.ended) await rec.ended
            if (rec.limit) await rec.limit.delivered
            const retried = await inChoiceOrder(rec.key, async () => {
              checkRetryActive()
              const accountId = handle.accountId
              const active = () =>
                !interrupted() &&
                attempts.has(rec.id) &&
                rec.accountId === accountId &&
                pickForRetry(draft, rec) === rec &&
                rec.outputStarted === afterOutput &&
                (!afterOutput || canContinue()) &&
                canRecoverPinned() &&
                (!vetoed() || mixed(draft.sessionID)) &&
                (!ownership ||
                  latestTransportOwned.get(draft.sessionID) === true)
              if (!active() || recoveryUsed()) return false
              rec.sameAccountRetry = true
              rec.continuesRead = false
              const input: SameAccountRetryInput = {
                ...rec.scope,
                signal: abort.signal,
                accountId,
                error: draft.error,
                attempt: draft.attempt,
                ...(rec.limit ? { limit: rec.limit.signal } : {}),
                ...(afterOutput
                  ? { continuation: 'interrupted-read' as const }
                  : {}),
              }
              let result: SameAccountRetryResult | undefined
              let usedUp: LimitSignal | undefined
              try {
                result = await trackAdapterWork(() => retrySameAccount(input))
              } catch (error) {
                if (disposal) checkRetryActive()
                if (
                  (afterOutput || pinned) &&
                  error instanceof AccountLimitError &&
                  error.limit.exhausted
                )
                  usedUp = error.limit
                else
                  warn(
                    'opencode2 auth retrySameAccount threw; recovery declined',
                    {
                      sessionID: draft.sessionID,
                      error: describe(error),
                    },
                  )
              }
              if (usedUp) {
                checkRetryActive()
                if (!active()) return false
                // The shown reply goes on, but its account is used up: the
                // continuation chooses another one when it is sent.
                const old = pendingRetries.get(rec.key)
                pendingRetries.delete(rec.key)
                if (old) await releaseRetry(old)
                checkRetryActive()
                if (!active()) return false
                releaseOutputRoute(rec.key, rec.request)
                rec.request.excluded.add(accountId)
                rec.rerouted = true
                rec.judged = true
                pendingRetries.set(rec.key, {
                  request: rec.request,
                  attemptId: rec.id,
                  sessionID: rec.scope.sessionID,
                  order: ++retryOrder,
                  accountId,
                  rerouteFrom: { accountId, limit: usedUp },
                })
                draft.decision = afterOutput
                  ? hostDecision
                  : { retry: true, delay: 0 }
                return 'reroute'
              }
              if (disposal) checkRetryActive()
              if (!result) {
                checkRetryActive()
                return false
              }
              const sameAccount = {
                accountId: result.accountId,
                input,
                ...(afterOutput || pinned ? { continuation: true } : {}),
              }
              try {
                checkRetryActive()
              } catch (error) {
                await releaseSameAccount(sameAccount)
                throw error
              }
              if (!active() || result.accountId !== accountId) {
                await releaseSameAccount(sameAccount)
                return false
              }
              const old = pendingRetries.get(rec.key)
              pendingRetries.delete(rec.key)
              if (old) await releaseRetry(old)
              try {
                checkRetryActive()
              } catch (error) {
                await releaseSameAccount(sameAccount)
                throw error
              }
              if (!active()) {
                await releaseSameAccount(sameAccount)
                return false
              }
              // Reuse the route so token refresh or path recovery cannot
              // switch accounts in a session with both owned and foreign sends.
              pendingRetries.set(rec.key, {
                request: rec.request,
                attemptId: rec.id,
                sessionID: rec.scope.sessionID,
                order: ++retryOrder,
                accountId,
                sameAccount,
              })
              rec.judged = true
              draft.decision = afterOutput
                ? hostDecision
                : { retry: true, delay: 0 }
              return true
            })
            checkRetryActive()
            if (retried) {
              await emitRetry({
                sessionID: draft.sessionID,
                accountId: rec.accountId,
                kind: rec.scope.kind,
                attempt: draft.attempt,
                reason:
                  retried === 'reroute'
                    ? 'reroute'
                    : afterOutput
                      ? 'continue-same-account'
                      : 'same-account',
                hostDecision,
                decision: draft.decision,
                handle: rec.attempt,
              })
              return
            }
          }
          // Recheck after entering selection before attributing an identity-less error.
          if (mixed(draft.sessionID) && !pinned) {
            if (interrupted()) draft.decision = { retry: false }
            else await hostDecides()
            return
          }
          rec.judged = true
          const attempt = rec.attempt
          if (attempt && !rec.outputStarted && !mixed(draft.sessionID)) {
            if (!rec.limit) {
              const signal = adapter.limitFromError?.(draft.error, attempt, {
                signal: abort.signal,
              })
              if (disposal) checkRetryActive()
              if (signal) noteLimit(rec, signal, 'error')
            }
            // Account selection must observe all feedback from the refused send.
            if (rec.ended) await rec.ended
            if (rec.limit) await rec.limit.delivered
          }
          checkRetryActive()
          const mixedOutcome = () => {
            if (disposal) checkRetryActive()
            if (!pinned)
              return { decision: hostDecision, reason: 'host-decides' as const }
            const decision = { retry: false } as const
            draft.decision = decision
            retireRequest(rec.request)
            return { decision, reason: 'output-started' as const }
          }
          // No outcome means the user stopped the run before a retry was queued.
          const retryOutcome = await inChoiceOrder(rec.key, async () => {
            checkRetryActive()
            // Any retry still held belongs to the interrupt's own cleanup, or
            // to a newer run.
            if (interrupted()) return undefined
            if (mixed(draft.sessionID) && !pinned) return mixedOutcome()
            const old = pendingRetries.get(rec.key)
            pendingRetries.delete(rec.key)
            if (old) await releaseRetry(old)
            checkRetryActive()
            if (interrupted()) return undefined
            if (mixed(draft.sessionID)) return mixedOutcome()
            let decision: SessionRetryDecision = hostDecision
            let reason: RetryReason
            let rerouteFrom: PendingRetry['rerouteFrom']
            let next: PendingRetry['next']
            let wake: PendingRetry['wake']
            // A chooser result is not a local reply until the HTTP hook has answered.
            const local = rec.status === undefined ? undefined : rec.local
            if (!local && (rec.accountId === undefined || !attempt)) {
              decision = { retry: false }
              reason = 'no-account'
            } else if (
              rec.outputStarted ||
              (pinned && rec.accountId !== outputAccount)
            ) {
              // Only the guarded same-account path may continue partial output.
              decision = { retry: false }
              reason = 'output-started'
            } else if (vetoed()) {
              // Refusals formatted by the adapter carry policy on the attributed attempt,
              // not in message wording or a session-wide flag.
              decision = { retry: false }
              reason = 'adapter-veto'
            } else {
              if (rec.limit || local) {
                // The account that showed the reply is used up and this
                // continuation has shown nothing, so another account may go
                // on with it. The host continues in a new assistant message.
                const released = pinned && rec.limit?.signal.exhausted === true
                if (released) releaseOutputRoute(rec.key, rec.request)
                const refused =
                  rec.limit && rec.accountId !== undefined
                    ? { accountId: rec.accountId, limit: rec.limit.signal }
                    : undefined
                const hostReason = local
                  ? 'local-limit-host-decides'
                  : 'host-decides-last-account'
                // Ask before the next request so the host can skip its wait
                // when an eligible account is ready. An account that just
                // refused still needs the host's delay or an explicit hold.
                let choice: Awaited<ReturnType<typeof adapter.chooseAccount>>
                const input: ChooseAccountInput = {
                  ...rec.scope,
                  signal: abort.signal,
                  phase: 'retry',
                  choiceId: newChoiceId(),
                  ...exclusions(rec.request),
                  hostAttempt: draft.attempt,
                  ...(local
                    ? { localLimit: local }
                    : {
                        previousAccountId: refused?.accountId,
                        rerouteFrom: refused,
                      }),
                  ...(outputAccount === undefined || released
                    ? {}
                    : { pinnedAccountId: outputAccount }),
                }
                try {
                  choice = await trackAdapterWork(() =>
                    adapter.chooseAccount(input),
                  )
                } catch (error) {
                  if (disposal) checkRetryActive()
                  // Treated as no other account: the host's own decision
                  // stands, and the next attempt asks the adapter again.
                  warn(
                    local
                      ? 'opencode2 auth chooseAccount threw after a local rate limit reply; the host decides the retry'
                      : 'opencode2 auth chooseAccount threw while the retry hook looked for another account; the host decides the retry',
                    {
                      sessionID: rec.scope.sessionID,
                      error: describe(error),
                    },
                  )
                }
                if (disposal) checkRetryActive()
                const chosenAccount =
                  typeof choice === 'string'
                    ? choice
                    : !local &&
                        choice &&
                        typeof choice === 'object' &&
                        'hold' in choice
                      ? rec.accountId
                      : undefined
                if (rejectsExcluded(chosenAccount, input, rec.request)) {
                  if (chosenAccount !== undefined)
                    await releaseChoice({ accountId: chosenAccount, input })
                  choice = undefined
                }
                const hold =
                  !local &&
                  choice &&
                  typeof choice === 'object' &&
                  'hold' in choice
                    ? choice.hold
                    : undefined
                const wait =
                  choice &&
                  typeof choice === 'object' &&
                  'waitThenReselect' in choice
                    ? choice.waitThenReselect
                    : undefined
                const disposition =
                  choice && typeof choice === 'object' && 'hostRetry' in choice
                    ? choice.hostRetry
                    : undefined
                const accountId =
                  typeof choice === 'string'
                    ? choice
                    : hold
                      ? rec.accountId
                      : undefined
                if (accountId !== undefined) next = { accountId, input }
                try {
                  checkRetryActive()
                } catch (error) {
                  // A selection revoked while the adapter was choosing cannot be used.
                  if (next) await releaseChoice(next)
                  throw error
                }
                if (interrupted()) {
                  if (next) await releaseChoice(next)
                  return undefined
                }
                // A foreign transport may have arrived while choosing. Do not
                // publish or retain a retry choice for an unidentified call.
                if (mixed(draft.sessionID)) {
                  if (next) await releaseChoice(next)
                  return mixedOutcome()
                }
                if (vetoed() || disposition === 'veto') {
                  if (next) await releaseChoice(next)
                  next = undefined
                  checkRetryActive()
                  if (mixed(draft.sessionID)) return mixedOutcome()
                  rec.hostRetry = 'veto'
                  decision = { retry: false }
                  reason = 'adapter-veto'
                } else if (!(remainingHostRetries(draft.attempt) >= 1)) {
                  if (next) await releaseChoice(next)
                  next = undefined
                  if (pinned) decision = { retry: false }
                  reason = pinned ? 'output-started' : hostReason
                } else if (
                  wait &&
                  Number.isFinite(wait.delayMs) &&
                  wait.delayMs >= 0 &&
                  wait.delayMs <=
                    (local && wait.kind === 'terminal'
                      ? MAX_TERMINAL_HOLD_MS
                      : MAX_RETRY_HOLD_MS)
                ) {
                  // Only the failed attempt's context is kept. No next choice
                  // exists to dispatch or release when the host wakes or cancels.
                  decision = { retry: true, delay: Math.ceil(wait.delayMs) }
                  reason = 'wait-then-reselect'
                } else if (
                  hold &&
                  Number.isFinite(hold.delayMs) &&
                  hold.delayMs >= 0 &&
                  hold.delayMs <=
                    (hold.kind === 'terminal'
                      ? MAX_TERMINAL_HOLD_MS
                      : MAX_RETRY_HOLD_MS)
                ) {
                  // A recognised account limit can be recoverable even when
                  // the host treats its provider error as final.
                  decision = {
                    retry: true,
                    delay: Math.ceil(hold.delayMs),
                  }
                  if (hold.target !== undefined) {
                    wake = {
                      target: hold.target,
                      ...(hold.checkpoint === undefined
                        ? {}
                        : { checkpoint: hold.checkpoint }),
                      ...(hold.kind === undefined ? {} : { kind: hold.kind }),
                    }
                  }
                  reason = 'hold'
                } else if (
                  pinned &&
                  !released &&
                  (hold || accountId !== outputAccount || !hostDecision.retry)
                ) {
                  decision = { retry: false }
                  reason = 'output-started'
                } else if (
                  !hold &&
                  accountId !== undefined &&
                  accountId !== rec.accountId
                ) {
                  rec.rerouted = true
                  if (refused) {
                    rec.request.excluded.add(refused.accountId)
                    rerouteFrom = refused
                  }
                  // The next attempt takes this choice rather than asking
                  // again, so an account limited between here and the host's
                  // retry costs one refused send, which this hook judges
                  // again, rather than a `no-account` refusal.
                  // No delay: the next attempt goes to another account, and the
                  // host would otherwise wait out the refused account's backoff,
                  // or not retry at all for errors it deems final.
                  decision = { retry: true, delay: 0 }
                  reason = 'reroute'
                } else {
                  if (hold && next) {
                    await releaseChoice(next)
                    next = undefined
                  }
                  // A refused account can serve after the host's wait.
                  // Without a choice, the next request chooses afresh.
                  reason = hostReason
                }
              } else {
                reason = 'host-decides'
              }
            }
            if (disposal) checkRetryActive()
            // The user can also stop the run while an unused choice is released.
            if (interrupted()) {
              if (next) await releaseChoice(next)
              return undefined
            }
            draft.decision = decision
            // The host's retry runs `model.request` again for this attempt's
            // session and kind; that next attempt, and no other attempt of the
            // session, is told what this one ended with.
            if (
              decision.retry &&
              (rec.accountId !== undefined || local) &&
              attempts.has(rec.id)
            ) {
              pendingRetries.set(rec.key, {
                request: rec.request,
                attemptId: rec.id,
                sessionID: rec.scope.sessionID,
                order: ++retryOrder,
                accountId: rec.accountId,
                ...(reason === 'host-decides' &&
                draft.error.type === 'provider.transport' &&
                fallbackGuards.get(rec.key)?.httpAttemptId === rec.id
                  ? { reuseFallbackAccount: true }
                  : {}),
                ...(rerouteFrom === undefined ? {} : { rerouteFrom }),
                ...(next === undefined ? {} : { next }),
                ...(wake === undefined ? {} : { wake }),
              })
            } else if (next) {
              // Only the computed decision is final here: an incoming veto may
              // have been overridden by a reroute to another account.
              await releaseChoice(next)
            }
            if (!decision.retry) retireRequest(rec.request)
            return { decision, reason }
          })
          checkRetryActive()
          if (!retryOutcome) {
            draft.decision = { retry: false }
            retireRequest(rec.request)
            return
          }
          const { decision, reason } = retryOutcome
          await emitRetry({
            sessionID: draft.sessionID,
            ...(rec.accountId === undefined
              ? {}
              : { accountId: rec.accountId }),
            kind: rec.scope.kind,
            attempt: draft.attempt,
            reason,
            hostDecision,
            decision,
            ...(attempt === undefined ? {} : { handle: attempt }),
          })
        })
      },
      scoped,
    ),
  )

  const clearFallbackGuards = (sessionID: string) => {
    for (const [key, fallback] of fallbackGuards) {
      if (fallback.sessionID === sessionID) fallbackGuards.delete(key)
    }
  }

  const forgetSession = (sessionID: string) => {
    if (disposal) return
    revokeSelections(sessionID)
    clearFallbackGuards(sessionID)
    latestTransportOwned.delete(sessionID)
    // A foreign send can retry after forgetting and reuse of this session id.
    // Retain its ownership history until disposal; owned-only ids need no tombstone.
    if (!transportSeen.get(sessionID)?.foreignSeen)
      transportSeen.delete(sessionID)
    for (const key of ownedSockets) {
      if (JSON.parse(key)[0] === sessionID) ownedSockets.delete(key)
    }
    for (const rec of [...attempts.values()]) {
      if (rec.scope.sessionID !== sessionID) continue
      abandon(rec, 'its session was forgotten')
      retireRequest(rec.request)
      attempts.delete(rec.id)
    }
    for (const [key, pending] of pendingRetries) {
      if (pending.sessionID === sessionID) discardPending(key)
    }
  }

  const releaseTerminalRetries = (
    sessionID: string,
    userInterrupted: boolean,
  ) => {
    const observedOrder = ++retryOrder
    // OpenCode does not identify which run ended. Keep output pins on other
    // terminals, but let the next prompt choose afresh after a user interrupt.
    // A late interrupt could let a newer reply change accounts or lose its
    // retry, but only if the installer falls far enough behind for the next run
    // to start, fail and reach its retry hook before the interrupt is observed.
    if (userInterrupted) {
      const selections = inFlight.get(sessionID)
      if (selections) selections.interruptGeneration++
      clearFallbackGuards(sessionID)
    }
    // Only retries published before this event belong to it, and all of those
    // are in the map now: a hook call still running publishes with a later
    // order. Each kind's queue checks again, since work ahead of the release
    // can consume or replace the retry.
    for (const [key, { sessionID: owner }] of pendingRetries) {
      if (owner !== sessionID) continue
      void inChoiceOrder(key, async () => {
        const pending = pendingRetries.get(key)
        if (
          disposal ||
          !pending ||
          pending.order >= observedOrder ||
          (!userInterrupted && pending.request.outputRoute)
        )
          return
        pendingRetries.delete(key)
        retireRequest(pending.request)
        await releaseRetry(pending)
      })
    }
  }

  const events = ctx.event
  if (events) {
    // Deletion cleanup and run endings use separate subscriptions, so a host
    // that refuses or ends one stream does not silently stop the other: losing
    // deletion would leave held retries, fallback guards and other per-session
    // records behind. Each warns on its own and both end with `abort.signal`.
    const listen = (what: string, run: () => Promise<void>) => {
      void (async () => {
        try {
          await run()
        } catch (error) {
          if (!abort.signal.aborted) {
            warn(`opencode2 auth stopped listening for ${what}`, {
              error: describe(error),
            })
          }
        }
      })()
    }
    // OpenCode 2.2.0 added bus filtering; older hosts ignore `types` and still
    // deliver all public events, so each loop checks the type itself. The
    // options are built before the call because the plugin typings this package
    // builds against do not declare `types`, so an inline object literal would
    // be rejected as having an unknown property.
    listen('session deletion', async () => {
      const deletionOptions = {
        signal: abort.signal,
        types: ['session.deleted'] as const,
      }
      const deletions: ReturnType<typeof events.subscribe> =
        events.subscribe(deletionOptions)
      for await (const event of deletions) {
        if (disposal) break
        if (event.type === 'session.deleted')
          forgetSession(event.data.sessionID)
      }
    })
    listen('session run endings', async () => {
      const runEndingOptions = {
        signal: abort.signal,
        types: [
          'session.execution.succeeded',
          'session.execution.failed',
          'session.execution.interrupted',
        ] as const,
      }
      const runEndings: ReturnType<typeof events.subscribe> =
        events.subscribe(runEndingOptions)
      for await (const event of runEndings) {
        if (disposal) break
        if (
          event.type === 'session.execution.succeeded' ||
          event.type === 'session.execution.failed' ||
          (event.type === 'session.execution.interrupted' &&
            event.data.reason !== 'shutdown')
        )
          releaseTerminalRetries(
            event.data.sessionID,
            event.type === 'session.execution.interrupted' &&
              event.data.reason === 'user',
          )
      }
    })
  }

  const stop = async () => {
    abort.abort()
    for (const sessionID of inFlight.keys()) revokeSelections(sessionID)
    for (const rec of attempts.values())
      finish(
        rec,
        { reason: 'abandoned', message: 'the installation was disposed' },
        true,
      )
    attempts.clear()
    pendingRetries.clear()
    fallbackGuards.clear()
    // Per-session transport state goes. `byRequest` is kept, so a callback the
    // host already captured still finds its owned attempt and is refused.
    latestTransportOwned.clear()
    transportSeen.clear()
    listeners.clear()
    choiceWork.clear()
    if (adapterWork.size) {
      // No more adapter calls can start once abandonment has been delivered.
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          Promise.all(adapterWork),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, DISPOSE_GRACE_MS)
          }),
        ])
      } finally {
        clearTimeout(timer)
        adapterWork.clear()
      }
    }
    await Promise.all(
      registrations.map(async (registration) => {
        try {
          await registration.dispose()
        } catch (error) {
          warn('opencode2 auth hook did not dispose cleanly', {
            error: describe(error),
          })
        }
      }),
    )
  }

  return {
    on(event, listener) {
      let set = listeners.get(event)
      if (!set) {
        set = new Set()
        listeners.set(event, set)
      }
      const entry = listener as (payload: never) => void | Promise<void>
      set.add(entry)
      return () => {
        set.delete(entry)
      }
    },
    accountFor(sessionID, kind) {
      return newestOf(keyOf(sessionID, kind))?.accountId
    },
    forgetSession,
    get size() {
      return attempts.size
    },
    dispose() {
      if (disposal) return disposal
      const { promise, resolve, reject } = Promise.withResolvers<void>()
      disposal = promise
      void stop().then(resolve, reject)
      return promise
    },
  }
}
