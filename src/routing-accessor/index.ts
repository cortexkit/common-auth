/**
 * Optional THALAMUS routing for vault mode, billing, wait and fallback reports,
 * and advisory turn notes. Account ids are vault account ids, not local pool
 * rows. Nothing is persisted here; plugins on routes the runner does not serve
 * get no turn notes.
 */

import { createHash, randomUUID } from 'node:crypto'
import {
  type CacheChainReason,
  type CacheWarmStopReason,
  isCacheWarmStopReason,
} from './cache-policy.js'
import { routingHandle, supportsBillingContinuation } from './handle.js'

const REQUEST_ID_MAX_LENGTH = 128
const ADMISSION_ID_MAX_LENGTH = 128
const ACCOUNT_CHOICE_MAX_LENGTH = 256
const SIGN_IN_FACT_MAX_LENGTH = 64
// Give the bridge time to abandon the ask without waiting forever on a broken bridge.
const ASK_JOIN_GRACE_MS = 500
const CAPACITY_RETRY_MS = 1_000
// Bounds on routing's advice while no account can be selected; routing's own
// backoff starts at one second and doubles up to thirty.
const SELECTION_RETRY_MIN_MS = 1_000
const SELECTION_RETRY_MAX_MS = 30_000

export type {
  CacheChainReason,
  CacheTouchInput,
  CacheWarmStoppedInput,
  CacheWarmStopReason,
  SessionCacheHours,
  SessionCachePolicy,
  SessionCacheTtl,
  SessionKeepWarmMode,
  SessionToolWait,
} from './cache-policy.js'
export {
  CACHE_WARM_STOP_REASONS,
  isCacheWarmStopReason,
  reportCacheTouch,
  reportCacheWarmStopped,
  sessionCachePolicy,
  sessionToolWait,
} from './cache-policy.js'

/** Whether the current session handle supports continuing an existing admission. */
export function canContinueBilling(sessionId: string): boolean {
  try {
    return supportsBillingContinuation(routingHandle(sessionId))
  } catch {
    return false
  }
}

/**
 * An opaque value that the host changes when the session's account must be
 * chosen again, for example after the person changed model or speed in the
 * middle of a turn. Compare it with the value read at the last account question
 * and ask again only when it differs; its content means nothing here.
 *
 * Read it afresh on every decision. `undefined` means the host doesn't say.
 * There is no I/O and no exception, and nothing is logged: the value belongs
 * to the host.
 */
export function accountChoice(sessionId: string): string | undefined {
  try {
    const handle = routingHandle(sessionId)
    const read = handle?.account_choice
    if (typeof read !== 'function') return undefined
    const answer: unknown = read.call(handle)
    if (isObject(answer) && typeof answer.then === 'function') {
      // Absorb a rejection from a bridge that broke the synchronous contract.
      void Promise.resolve(answer).catch(() => {})
      return undefined
    }
    return isBoundedControlFreeString(answer, ACCOUNT_CHOICE_MAX_LENGTH)
      ? answer
      : undefined
  } catch {
    return undefined
  }
}

/** An eligible vault route, not a local pool row. */
export interface RoutingCandidate {
  /** Vault account id, not the plugin's route id. */
  accountId: string
  credentialId: string
}

type ContinueExhaustion = {
  /** Vault account id, not the plugin's route id. */
  accountId: string
  credentialId: string
  /** Unix milliseconds recorded just before sending the failed model request. */
  startedAtMs?: number
  /** When the limit or sign-in signal was observed, in Unix milliseconds. */
  observedAtMs: number
} & (
  | {
      limitWindow: 'five_hour' | 'seven_day'
      /** Scoped quota group matching `^[a-z0-9._-]{1,64}$`. */
      pool?: string
      /** Reset time in Unix milliseconds. */
      resetsAtMs?: number
      /** Non-negative seconds until retry, rounded down. */
      retryAfterS?: number
    }
  | {
      limitWindow: 'signed_out'
      pool?: never
      resetsAtMs?: never
      retryAfterS?: never
    }
  | {
      /** The failed attempt ended before output and did not charge this key. */
      limitWindow: 'billing_exhausted'
      admissionId: string
      /** The `attemptId` of the failed attempt's own billing report. */
      attemptId: string
      status: number
      providerCode: string
      startedAtMs: number
      uncharged: true
      beforeOutput: true
      pool?: never
      resetsAtMs?: never
      retryAfterS?: never
    }
)

export type AskRoutingInput<
  Candidate extends RoutingCandidate = RoutingCandidate,
  Refusals extends boolean = false,
> = {
  sessionId: string
  provider: string
  modelId: string
  /**
   * Marks the run's own model step for Thalamus's per-step spending check.
   * Leave it out for side requests (titles, summaries, compaction, warms) and forks.
   */
  step?: 'main'
  /**
   * The routable set: routes the vault allows, minus any the user's own rules
   * exclude. It is not the account the plugin's local selection would choose,
   * so it can include routes that selection would skip for model or quota
   * reasons; routing picks among them.
   */
  candidates: readonly Candidate[]
  /** Defaults to 1500 ms, above routing's normal tail; clamped to 1–2000 ms. */
  deadlineMs?: number
  /** Cancels the ask and rejects with the signal's abort reason. */
  signal?: AbortSignal
  /** Opt in to refusals, which stop the request instead of using a local choice. */
  refusals?: Refusals
  /**
   * Longest same-account hold, in seconds, that routing may advise. The
   * holdWaitMaxS helper from `./limits` caps it by the setting and the current
   * account's cache expiry, returning 0 when there is no accepted prompt cache
   * worth waiting for. Fractions are floored and negatives become 0. Omit it to leave
   * routing's default cap in force.
   */
  holdWaitMaxS?: number
  /** Plugin sticky choice's vault credential id; an eligible-account hint, not a pin. */
  warmCredentialId?: string
  /**
   * Set this only when the plugin copies a selection's `paidCredits` to the
   * billing report of every attempt it sends on that selection. Routing then
   * marks the selections that it made for bought credit or paid extra usage.
   */
  paidCredits?: boolean
} & (
  | {
      mode?: never
      /** Ask a capable runner for an admission that can continue on another paid key. */
      continueBilling?: boolean
      /** One id per question (e.g. a fresh UUID); reuse it only to retry that same question. */
      requestId?: string
      after?: never
      exhausted?: never
      /**
       * Set this only when the run holds no account yet. Routing then answers
       * "no account can be selected right now" with an
       * `account_selection_refused` / `account_selection_unavailable` refusal
       * instead of silence, and `askRoutingUntilCapacity` waits and re-asks
       * until an account is selected. While it waits, the plugin must not send
       * on its own login. Only `askRoutingUntilCapacity` sends
       * `waits_for_selection: true`; plain `askRouting` cannot wait, so it
       * ignores this field and sends the ask without it.
       */
      waitsForSelection?: boolean
    }
  | {
      /**
       * Ask routing whether a run should move off its pinned account. Send to
       * the selected account, or wait on it if the answer includes a hold.
       * With `refusals: true`, a `{refused}` answer means keep the run paused
       * on its account until the reset or, for `signed_out`, until the user
       * signs in. Use `askRoutingUntilCapacity` to retry capacity waits.
       * For `billing_exhausted`, an undefined answer means do not send; end with
       * the provider's refusal, not a local choice or a fresh ask. Do not also
       * send a `credential_refused` report: the runner records it from the proof.
       */
      mode: 'continue'
      /** One id per question (e.g. a fresh UUID); reuse it only to retry that same question. */
      requestId: string
      /** The question id that selected the login for the failed model request. */
      after?: string
      /** A proved usage limit, definite sign-in signal or proved empty balance. */
      exhausted: ContinueExhaustion
      /** Billing continuations ask for the capability automatically. */
      continueBilling?: never
      /** A continue ask always comes from a run that already holds an account. */
      waitsForSelection?: never
    }
)

export interface RoutingHold {
  /** Uncapped advice from routing. The plugin must apply its own hold cap. */
  retry_after_ms: number
}

export interface RoutingSelection<
  Candidate extends RoutingCandidate = RoutingCandidate,
> {
  /** The original eligible candidate, including any plugin-specific metadata. */
  candidate: Candidate
  hold?: RoutingHold
  /** Opaque id for this attempt's `model_retired` report, when routing supports it. */
  admissionId?: string
  /**
   * ID of the question that a billing continuation answered. Use it instead of
   * the ID passed in, as `requestId` in this attempt's reports and as `after` if
   * this key also turns out to be empty.
   */
  requestId?: string
  /** This admission can continue if the provider refuses this key's empty balance. */
  continueBilling?: true
  /**
   * Routing chose this account for its bought credit or paid extra usage. The
   * mark belongs to this selection, not to the account: a later selection
   * without it is not paid. Sent only for an ask with `paidCredits: true`.
   */
  paidCredits?: true
}

export type RoutingRefusal = {
  refused: {
    code:
      | 'account_limit_exhausted'
      | 'account_selection_refused'
      | 'account_selection_final'
      | 'concurrency_full'
    routingCode?: string
    /**
     * The limit behind `account_limit_exhausted`, as routing names it:
     * `credit` for a used-up balance, `five_hour`, `seven_day` or
     * `seven_day_model`. Treat a name you don't know as some limit.
     */
    limitWindow?: string
    reason?: string
    retryAfterSecs?: number
    resetsAtMs?: number
  }
}

interface RoutingReportIdentity {
  sessionId: string
  accountId: string
  credentialId?: string
}

interface RoutingRequestMetadata {
  /**
   * The question id that selected the login. Several model requests can share it.
   * Leave it out when this request uses another model than the question named, or
   * its success would clear a limit of that other model.
   */
  requestId?: string
  /** Unix milliseconds just before sending this model request, even without a question id. */
  startedAtMs?: number
}

export type BillingRequestKind =
  | 'primary'
  | 'title'
  | 'compaction'
  | 'generate'
  | 'keep_warm'
  | 'prime'

export type BillingOutcome = 'completed' | 'cut' | 'failed'

/** Omit unread counts; zero represents a measured count, not a default. */
export interface BillingUsage {
  input?: number
  output?: number
  cacheRead?: number
  cacheWrite?: number
  cacheWrite5m?: number
  cacheWrite1h?: number
  reasoning?: number
  reasoningIncludedInOutput?: boolean
}

/** What was known about a credential's sign-in when it was chosen. */
export interface BillingSignIn {
  /** The provider id the sign-in was matched for. */
  provider?: string
  /** The sign-in method as the vault names it. */
  authMethod?: string
}

/**
 * The `signIn` of a billing report, from the `rowFacts` of the receipt this
 * attempt was sent with and the provider id the plugin asked for.
 *
 * The provider is named only when the vault's row lists exactly that id. A row
 * can list several ids, so its first one doesn't show which was matched, and a
 * host's own provider name is no evidence that the vault knows the sign-in by
 * it. A wrong provider in a spending record is worse than none.
 */
export function billingSignIn(
  facts:
    | {
        readonly providerIds?: readonly string[]
        readonly authMethod?: string
      }
    | undefined,
  provider: string,
): BillingSignIn | undefined {
  const matched = facts?.providerIds?.includes(provider)
  const authMethod = facts?.authMethod
  if (!matched && !authMethod) return undefined
  return {
    ...(matched ? { provider } : {}),
    ...(authMethod ? { authMethod } : {}),
  }
}

type FallbackBy = 'client' | 'provider'
type FallbackCause = 'refused_here' | 'round'

type BillingFallbackInput = {
  hostRequestId: string
  requestedModel: string
  category?: string
  round?: { steps: number; steps_left: number }
} & (
  | {
      role: 'refused'
      by: FallbackBy
      cause?: never
      credited?: never
      answerModel?: never
    }
  | {
      role: 'answer'
      by: 'client'
      cause: FallbackCause
      credited?: boolean
      /** The model that finally answered, when known. */
      answerModel?: string
    }
  | {
      role: 'answer'
      by: 'provider'
      cause: FallbackCause
      credited?: never
      /** The model that finally answered, when known. */
      answerModel?: string
    }
)

/** Keep this closed list aligned with the routing contract when adding a reason. */
export const PLUGIN_WAIT_REASONS = [
  'account_limit',
  'account_free',
  'rate_limited',
  'server_busy',
  'quota_reading',
  'routing_hold',
] as const

export type PluginWaitReason = (typeof PLUGIN_WAIT_REASONS)[number]

/**
 * The exact message a plugin throws when its own cap ends a selection wait, or
 * returns as the `message` of a structured 400 error body instead. Plugins
 * throw it on a host that can only surface a thrown error (OpenCode 2's
 * pre-send hooks). Thalamus's runner recognises this whole message, in either
 * form, and nothing else, as an account wait
 * (`provider_code: "account_selection_refused"`), so the apps show the run
 * waiting for an account. Never edit it without updating Thalamus's recogniser
 * first, and never reuse it for another refusal.
 */
export const SELECTION_WAIT_ENDED_MESSAGE =
  'No account is available yet. The wait for an account ended; send the message again to keep waiting.'

/**
 * The exact message a plugin throws when routing answers that the only usable
 * account needs a new sign-in, or returns as the `message` of a structured 400
 * error body instead. Thalamus recognises this whole message, in either form,
 * as `provider_code: "auth_required"`, so the apps say to sign in again. The
 * same rules as `SELECTION_WAIT_ENDED_MESSAGE` apply.
 */
export const SIGN_IN_REQUIRED_MESSAGE =
  'The account for this agent needs a new sign-in. Sign in again, then send the message again.'

export type ReportRoutingInput =
  | (RoutingReportIdentity &
      RoutingRequestMetadata &
      (
        | {
            outcome: 'served'
            /**
             * Pass only rate-limit headers, never the whole response headers.
             * Values are forwarded unchanged; do not include tokens, emails or labels.
             */
            headers: Readonly<Record<string, string>>
          }
        | {
            outcome: 'exhausted'
            /** The exhausted quota window; keep scoped quota groups in `pool`. */
            window: '5h' | '7d'
            /**
             * Scoped quota group, such as Antigravity's `3p` or `gemini`.
             * Must match `^[a-z0-9._-]{1,64}$`. Routing compares names exactly, so
             * callers must lowercase names from elsewhere (e.g. `Fable` to `fable`).
             * Names are never rewritten here. Omit or pass `undefined` to block the
             * whole account; include to block only this pool.
             */
            pool?: string
            /** Optional reset time in epoch milliseconds. */
            resetsAt?: number
            /** When the plugin saw the limit, in Unix milliseconds. */
            observedAtMs?: number
          }
        | {
            /**
             * A provider's typed refusal that condemns the API key until it is
             * topped up, such as an exhausted prepaid balance. Never use for
             * 401, 403 or short rate limits.
             */
            outcome: 'credential_refused'
            credentialId: string
            /**
             * What the provider actually sent: its own code from the structured
             * error (OpenRouter's `openrouter_credits`). When the body carries
             * no code, `http_<status>`, but only for a status the provider
             * documents with a single balance meaning (DeepSeek's `http_402`).
             * Never message text, and never a status with several meanings such
             * as 403 or 429. Must match `^[a-z0-9._-]{1,64}$`.
             */
            providerCode: string
          }
      ))
  | (RoutingReportIdentity &
      RoutingRequestMetadata & {
        /**
         * Report a 429 or similar response that isn't a proved quota limit. With
         * no provider retry time, use the final attempt's receipt time + 5,000 ms.
         * Routing blocks only new admissions on the account until `retryAtMs`.
         * The session's pin stays: wait until `retryAtMs` and retry the run on
         * the same account. For a proved quota limit, report `exhausted` and ask
         * routing to continue with the exhausted window. Use `credential_refused`
         * for an API key refused for any use.
         */
        kind: 'transient_backoff'
        /** Absolute retry time in Unix milliseconds. */
        retryAtMs: number
        providerCode?: string
      })
  | (RoutingReportIdentity & {
      kind: 'model_retired'
      credentialId: string
      /** The exact id returned in this attempt's selection. Do not reuse another attempt's id. */
      admissionId: string
      provider: string
      model: string
      status: 410
      /** The provider's structured error type as sent, never message text. */
      providerCode: string
    })
  | {
      sessionId: string
      kind: 'turn_notes_supported'
      model: string
      supported: boolean
    }
  | {
      sessionId: string
      kind: 'turn_note_skipped'
      after_tool_use_id: string
      reason:
        | 'anchor_missing'
        | 'before_user_message'
        | 'unsupported_model'
        | 'not_oauth'
    }
  | {
      sessionId: string
      kind: 'wait'
      phase: 'start' | 'end'
      waitId: string
      reason: PluginWaitReason
      /** Absolute epoch-millisecond time of the next attempt. */
      nextMs?: number
      attempt?: number
      /** Fixed plugin text, never provider text, an account label or an id. */
      message?: string
      outcome?: 'resumed' | 'cancelled' | 'abandoned'
    }
  | {
      sessionId: string
      kind: 'fallback_attempt'
      requestId: string
      by: FallbackBy
      cause: FallbackCause
    }
  | {
      sessionId: string
      kind: 'billing'
      attemptId: string
      requestKind: BillingRequestKind
      credentialId: string
      accountId?: string
      provider: string
      model: string
      outcome: BillingOutcome
      providerRequestId?: string
      providerResponseId?: string
      userMessageId?: string
      status?: number
      attempt?: number
      chargeBasis?: 'subscription_included' | 'metered_api'
      /**
       * `paidCredits` of the selection this attempt was sent on, not of the
       * session's newest one. It says what routing chose, not what the
       * provider charged.
       */
      paidCredits?: boolean
      /**
       * The provider refused this attempt before output because the key's
       * prepaid balance is empty, proved by its structured error. It is sent
       * only where `canContinueBilling` is true for the session: an older
       * runner may refuse a report with a member it doesn't know.
       */
      billingExhausted?: true
      /**
       * What was known about the credential when it was chosen for this attempt;
       * see `billingSignIn`. Leave unknown members out, and never fill them in
       * from a later vault reading. Unlike `billingExhausted` it is sent to
       * every runner: Thalamus 0.1.3 and newer ignore a billing member they
       * don't know.
       */
      signIn?: BillingSignIn
      usage?: BillingUsage
      usageByModel?: readonly { modelUsed: string; usage: BillingUsage }[]
      cache?: {
        ttlMs?: number
        implicit?: true
        warming?: { on: boolean; stopReason?: CacheWarmStopReason }
        /**
         * Whether this request extended the session's server-side
         * conversation chain (a message thread, a previous_response_id
         * chain), and, when it did not, why it was sent in full.
         */
        chain?: { continued: boolean; reason?: CacheChainReason }
      }
      fallback?: BillingFallbackInput
    }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isAdmissionId(value: unknown): value is string {
  return isNonEmptyString(value) && value.length <= ADMISSION_ID_MAX_LENGTH
}

function isBoundedControlFreeString(
  value: unknown,
  maxLength: number,
): value is string {
  return (
    isNonEmptyString(value) &&
    value.length <= maxLength &&
    !/\p{Cc}/u.test(value)
  )
}

function isRoutingCode(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9._-]{1,64}$/.test(value)
}

function isFallbackBy(value: unknown): value is FallbackBy {
  return value === 'client' || value === 'provider'
}

function isFallbackCause(value: unknown): value is FallbackCause {
  return value === 'refused_here' || value === 'round'
}

function roundedEpochMs(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : undefined
}

function routingRequestMetadata(input: RoutingRequestMetadata) {
  const { requestId } = input
  const startedAtMs = roundedEpochMs(input.startedAtMs)
  return {
    ...(isBoundedControlFreeString(requestId, REQUEST_ID_MAX_LENGTH)
      ? { request_id: requestId }
      : {}),
    ...(startedAtMs !== undefined ? { started_at_ms: startedAtMs } : {}),
  }
}

function billingExhaustion(
  value: Record<string, unknown>,
  account: string,
  credentialId: string,
  observedAtMs: number,
) {
  const {
    admissionId,
    attemptId,
    status,
    providerCode,
    uncharged,
    beforeOutput,
  } = value
  const startedAtMs = roundedEpochMs(value.startedAtMs)
  if (
    !isAdmissionId(admissionId) ||
    !isBoundedControlFreeString(attemptId, 256) ||
    typeof status !== 'number' ||
    !Number.isInteger(status) ||
    status < 400 ||
    status > 499 ||
    !isRoutingCode(providerCode) ||
    startedAtMs === undefined ||
    startedAtMs <= 0 ||
    startedAtMs > observedAtMs ||
    uncharged !== true ||
    beforeOutput !== true ||
    'pool' in value ||
    'resetsAtMs' in value ||
    'retryAfterS' in value
  )
    return undefined
  return {
    limit_window: 'billing_exhausted' as const,
    admission_id: admissionId,
    attempt_id: attemptId,
    account,
    credential_id: credentialId,
    status,
    provider_code: providerCode,
    started_at_ms: startedAtMs,
    observed_at_ms: observedAtMs,
    uncharged,
    before_output: beforeOutput,
  }
}

function continueExhaustion(value: unknown) {
  if (!isObject(value) || Array.isArray(value)) return undefined
  const { accountId, credentialId, limitWindow, observedAtMs } = value
  if (
    !isBoundedControlFreeString(accountId, 256) ||
    !isBoundedControlFreeString(credentialId, 256) ||
    typeof observedAtMs !== 'number' ||
    !Number.isSafeInteger(observedAtMs) ||
    observedAtMs <= 0
  )
    return undefined
  if (limitWindow === 'billing_exhausted')
    return billingExhaustion(value, accountId, credentialId, observedAtMs)
  if (
    limitWindow !== 'five_hour' &&
    limitWindow !== 'seven_day' &&
    limitWindow !== 'signed_out'
  )
    return undefined

  const startedAtMs = roundedEpochMs(value.startedAtMs)
  const exhausted = {
    account: accountId,
    credential_id: credentialId,
    limit_window: limitWindow,
    observed_at_ms: observedAtMs,
    ...(startedAtMs !== undefined ? { started_at_ms: startedAtMs } : {}),
  } as const
  if (limitWindow === 'signed_out') {
    if ('pool' in value || 'resetsAtMs' in value || 'retryAfterS' in value)
      return undefined
    return exhausted
  }

  const { pool, resetsAtMs, retryAfterS } = value
  if (
    (pool !== undefined && !isRoutingCode(pool)) ||
    (resetsAtMs !== undefined &&
      (typeof resetsAtMs !== 'number' ||
        !Number.isSafeInteger(resetsAtMs) ||
        resetsAtMs <= 0)) ||
    (retryAfterS !== undefined &&
      (typeof retryAfterS !== 'number' ||
        !Number.isFinite(retryAfterS) ||
        retryAfterS < 0))
  )
    return undefined
  return {
    ...exhausted,
    ...(pool !== undefined ? { pool } : {}),
    ...(resetsAtMs !== undefined ? { resets_at_ms: resetsAtMs } : {}),
    ...(retryAfterS !== undefined
      ? { retry_after_s: Math.floor(retryAfterS) }
      : {}),
  }
}

function billingSignInPayload(
  input: Extract<ReportRoutingInput, { kind: 'billing' }>,
): Record<string, string> | undefined {
  let signIn: unknown
  try {
    signIn = input.signIn
  } catch {
    // Unreadable sign-in facts must not suppress billing.
  }
  if (!isObject(signIn)) return
  const facts: Record<string, string> = {}
  for (const [inputKey, payloadKey] of [
    ['provider', 'provider'],
    ['authMethod', 'auth_method'],
  ] as const) {
    try {
      const value = signIn[inputKey]
      if (isBoundedControlFreeString(value, SIGN_IN_FACT_MAX_LENGTH))
        facts[payloadKey] = value
    } catch {
      // An unreadable member must not hide the other one or suppress billing.
    }
  }
  return Object.keys(facts).length > 0 ? facts : undefined
}

// Readers class an unknown reason as unexplained, so a reason a plugin adds
// later passes as long as it is a plain code.
function billingChain(value: unknown): Record<string, unknown> | undefined {
  if (!isObject(value) || Array.isArray(value)) return
  const { continued, reason } = value
  if (typeof continued !== 'boolean') return
  // A continued request was not sent in full, so a reason contradicts it.
  if (continued) return reason === undefined ? { continued } : undefined
  return {
    continued,
    ...(typeof reason === 'string' && /^[a-z0-9_]{1,64}$/.test(reason)
      ? { reason }
      : {}),
  }
}

function billingCache(value: unknown): Record<string, unknown> | undefined {
  if (!isObject(value) || Array.isArray(value)) return
  const { ttlMs, implicit, warming, chain } = value
  const cache: Record<string, unknown> = {}
  // Conflicting lifetime claims cannot prove what the request cached.
  if (!(ttlMs !== undefined && implicit !== undefined)) {
    if (typeof ttlMs === 'number' && Number.isSafeInteger(ttlMs) && ttlMs > 0) {
      cache.ttl_ms = ttlMs
    } else if (implicit === true) {
      cache.implicit = true
    }
  }
  if (isObject(warming) && !Array.isArray(warming)) {
    const { on, stopReason } = warming
    if (typeof on === 'boolean') {
      cache.warming = {
        on,
        ...(!on && isCacheWarmStopReason(stopReason)
          ? { stop_reason: stopReason }
          : {}),
      }
    }
  }
  const sentChain = billingChain(chain)
  if (sentChain) cache.chain = sentChain
  return Object.keys(cache).length > 0 ? cache : undefined
}

function billingFallbackRound(value: unknown) {
  if (!isObject(value) || Array.isArray(value)) return
  const { steps, steps_left } = value
  if (
    typeof steps !== 'number' ||
    typeof steps_left !== 'number' ||
    !Number.isSafeInteger(steps) ||
    !Number.isSafeInteger(steps_left) ||
    steps_left < 0 ||
    steps_left > steps
  )
    return
  return { steps, steps_left }
}

function billingFallback(value: unknown): Record<string, unknown> | undefined {
  if (!isObject(value) || Array.isArray(value)) return
  const {
    hostRequestId,
    role,
    by,
    requestedModel,
    answerModel,
    category,
    cause,
    credited,
  } = value
  if (
    !isBoundedControlFreeString(hostRequestId, 256) ||
    !isNonEmptyString(requestedModel) ||
    !isFallbackBy(by) ||
    (role !== 'refused' && role !== 'answer')
  )
    return
  if (role === 'answer' ? !isFallbackCause(cause) : 'cause' in value) return

  const round = billingFallbackRound(value.round)
  return {
    host_request_id: hostRequestId,
    role,
    by,
    requested_model: requestedModel,
    ...(typeof category === 'string' && /^[a-z0-9_-]{1,64}$/.test(category)
      ? { category }
      : {}),
    ...(role === 'answer' ? { cause } : {}),
    ...(role === 'answer' && by === 'client' && typeof credited === 'boolean'
      ? { credited }
      : {}),
    ...(role === 'answer' && isNonEmptyString(answerModel)
      ? { answer_model: answerModel }
      : {}),
    ...(round ? { round } : {}),
  }
}

function billingUsage(
  value: unknown,
): Record<string, number | boolean> | undefined {
  if (!isObject(value) || Array.isArray(value)) return
  const usage: Record<string, number | boolean> = {}
  for (const [inputKey, payloadKey] of [
    ['input', 'input'],
    ['output', 'output'],
    ['cacheRead', 'cache_read'],
    ['cacheWrite', 'cache_write'],
    ['cacheWrite5m', 'cache_write_5m'],
    ['cacheWrite1h', 'cache_write_1h'],
    ['reasoning', 'reasoning'],
  ] as const) {
    const count = value[inputKey]
    if (
      typeof count === 'number' &&
      Number.isSafeInteger(count) &&
      count >= 0
    ) {
      usage[payloadKey] = count
    }
  }
  const reasoningIncludedInOutput = value.reasoningIncludedInOutput
  if (typeof reasoningIncludedInOutput === 'boolean') {
    usage.reasoning_included_in_output = reasoningIncludedInOutput
  }
  return Object.keys(usage).length > 0 ? usage : undefined
}

/**
 * Read advisory input for request shaping, in landing order, without persisting
 * it. If no routing handle is available or the runner does not serve the route,
 * returns [].
 */
export function turnNotes(
  sessionId: string,
): readonly { afterToolUseId: string; text: string }[] {
  try {
    const handle = routingHandle(sessionId)
    if (!handle) return []
    const read = handle.turn_notes
    if (typeof read !== 'function') return []
    const answer: unknown = read.call(handle)
    if (isObject(answer) && typeof answer.then === 'function') {
      void Promise.resolve(answer).catch(() => {})
      return []
    }
    if (!Array.isArray(answer)) return []
    const notes: { afterToolUseId: string; text: string }[] = []
    const encoder = new TextEncoder()
    for (const entry of answer) {
      try {
        if (!isObject(entry) || Array.isArray(entry)) continue
        const afterToolUseId = entry.after_tool_use_id
        const text = entry.text
        if (
          typeof afterToolUseId !== 'string' ||
          afterToolUseId.length === 0 ||
          typeof text !== 'string' ||
          // A whitespace-only note says nothing and a provider may refuse it.
          text.trim().length === 0 ||
          encoder.encode(text).byteLength > 16_384
        )
          continue
        notes.push({ afterToolUseId, text })
      } catch {
        // One unreadable note entry must not hide its valid neighbours.
      }
    }
    return notes
  } catch {
    // Turn notes are optional and must not break request shaping.
    return []
  }
}

function candidateView(candidates: readonly RoutingCandidate[]) {
  const accounts: { account_id: string; credential_id: string }[] = []
  for (const { accountId, credentialId } of candidates) {
    if (
      isNonEmptyString(accountId) &&
      isBoundedControlFreeString(credentialId, 256)
    ) {
      accounts.push({ account_id: accountId, credential_id: credentialId })
    }
  }
  const lines = accounts
    .map(({ account_id, credential_id }) =>
      Buffer.from(`${account_id}\t${credential_id}\n`, 'utf8'),
    )
    .sort(Buffer.compare)
  const hash = createHash('sha256')
  for (const line of lines) hash.update(line)
  return { view_digest: hash.digest('hex'), accounts }
}

function selectionFor<Candidate extends RoutingCandidate>(
  answer: unknown,
  candidates: readonly Candidate[],
  asksContinueBilling: boolean,
  billing?: BillingContinuation,
): RoutingSelection<Candidate> | undefined {
  if (!isObject(answer)) return undefined
  const accountId = answer.account_id
  const credentialId = answer.credential_id
  if (typeof accountId !== 'string') return undefined
  if (credentialId !== undefined && typeof credentialId !== 'string') {
    return undefined
  }
  const candidate = candidates.find(
    (route) =>
      route.accountId === accountId &&
      (credentialId === undefined || route.credentialId === credentialId),
  )
  if (!candidate) return undefined
  const selection: RoutingSelection<Candidate> = { candidate }
  try {
    const admissionId = answer.admission_id
    if (isAdmissionId(admissionId)) selection.admissionId = admissionId
  } catch {
    // An unreadable optional id must not discard the selected account.
  }
  if (billing) {
    const { proof, provider, modelId } = billing
    const { provider: chosenProvider, modelId: chosenModelId, model } = answer
    if (
      selection.admissionId !== proof.admission_id ||
      answer.continued_from !== proof.admission_id ||
      (chosenProvider !== undefined && chosenProvider !== provider) ||
      (chosenModelId !== undefined && chosenModelId !== modelId) ||
      (model !== undefined && model !== modelId) ||
      accountId === proof.account ||
      credentialId === proof.credential_id ||
      !billing.accounts.some(
        (route) =>
          route.account_id === accountId &&
          route.credential_id === credentialId,
      )
    )
      return undefined
    selection.requestId = billing.requestId
  }
  if (asksContinueBilling && selection.admissionId !== undefined) {
    try {
      if (answer.account_continue_billing === true)
        selection.continueBilling = true
    } catch {
      // An unreadable optional mark cannot promise another continuation.
    }
  }
  try {
    if (answer.paid_credits === true) selection.paidCredits = true
  } catch {
    // An unreadable optional mark must not discard the selected account.
  }
  const hold = answer.hold
  const retryAfterMs = isObject(hold) ? hold.retry_after_ms : undefined
  if (
    typeof retryAfterMs === 'number' &&
    Number.isFinite(retryAfterMs) &&
    retryAfterMs >= 0
  ) {
    selection.hold = { retry_after_ms: retryAfterMs }
  }
  return selection
}

function refusalFor(value: unknown): RoutingRefusal | undefined {
  if (!isObject(value)) return undefined
  const code = value.code
  if (
    code !== 'account_limit_exhausted' &&
    code !== 'account_selection_refused' &&
    code !== 'account_selection_final' &&
    code !== 'concurrency_full'
  ) {
    return undefined
  }
  const refused: RoutingRefusal['refused'] = { code }
  const { routing_code: routingCode, limit_window: window, reason } = value
  if (isRoutingCode(routingCode)) refused.routingCode = routingCode
  if (code === 'account_limit_exhausted' && isRoutingCode(window))
    refused.limitWindow = window
  if (isRoutingCode(reason)) refused.reason = reason
  const retryAfterSecs = value.retry_after_secs
  if (
    typeof retryAfterSecs === 'number' &&
    Number.isFinite(retryAfterSecs) &&
    retryAfterSecs >= 0
  ) {
    refused.retryAfterSecs = retryAfterSecs
  }
  const resetsAtMs = value.resets_at_ms
  if (
    typeof resetsAtMs === 'number' &&
    Number.isSafeInteger(resetsAtMs) &&
    resetsAtMs > 0
  ) {
    refused.resetsAtMs = resetsAtMs
  } else if (code === 'concurrency_full') {
    return undefined
  }
  return { refused }
}

interface BillingContinuation {
  proof: NonNullable<ReturnType<typeof billingExhaustion>>
  after: string
  provider: string
  modelId: string
  requestId: string
  accounts: ReturnType<typeof candidateView>['accounts']
}

interface RoutingQuestion {
  request: Record<string, unknown>
  asksContinueBilling: boolean
  billing: BillingContinuation | undefined
}

function routingQuestion(
  input: AskRoutingInput<RoutingCandidate, boolean>,
  waitsForCapacity: boolean,
  candidatesReread: boolean,
  previousBilling?: BillingContinuation,
): { handle: Record<string, unknown>; question: RoutingQuestion } | undefined {
  const { provider, modelId, requestId } = input
  const request: Record<string, unknown> = { provider, modelId }
  let billing: BillingContinuation | undefined
  if (input.mode === 'continue') {
    if (!isBoundedControlFreeString(requestId, REQUEST_ID_MAX_LENGTH))
      return undefined
    const exhausted =
      previousBilling?.proof ?? continueExhaustion(input.exhausted)
    if (!exhausted) return undefined
    request.mode = 'continue'
    request.request_id = requestId
    const after = previousBilling?.after ?? input.after
    const validAfter = isBoundedControlFreeString(after, REQUEST_ID_MAX_LENGTH)
    if (validAfter) request.after = after
    if (exhausted.limit_window === 'billing_exhausted') {
      if (!validAfter || after === requestId) return undefined
      billing = {
        proof: exhausted,
        after,
        provider,
        modelId,
        requestId,
        accounts: [],
      }
    }
    request.exhausted = exhausted
  } else if (
    input.mode === undefined &&
    isBoundedControlFreeString(requestId, REQUEST_ID_MAX_LENGTH)
  ) {
    request.request_id = requestId
  }
  if (input.step === 'main') request.step = 'main'
  const handle = routingHandle(input.sessionId)
  if (!handle) return undefined
  const asksContinueBilling =
    (billing !== undefined ||
      (input.mode === undefined && input.continueBilling === true)) &&
    supportsBillingContinuation(handle)
  if (billing && !asksContinueBilling) return undefined
  const cap = input.holdWaitMaxS
  if (typeof cap === 'number' && Number.isFinite(cap)) {
    request.hold_wait_max_s = Math.max(0, Math.floor(cap))
  }
  if (input.refusals === true) request.refusals = true
  if (input.paidCredits === true) request.paid_credits = true
  if (asksContinueBilling) request.account_continue_billing = true
  if (waitsForCapacity) request.waits_for_capacity = true
  if (waitsForCapacity && sendsSelectionWait(input))
    request.waits_for_selection = true
  const warmCredentialId = input.warmCredentialId
  if (
    isBoundedControlFreeString(warmCredentialId, 256) &&
    input.candidates.some(
      (candidate) => candidate.credentialId === warmCredentialId,
    )
  ) {
    request.warm_credential = warmCredentialId
  }
  const candidates = candidateView(input.candidates)
  // A first ask with nothing usable sends no view, so routing is unrestricted
  // as before. A continue ask always sends one: an empty view after the only
  // account was refused tells routing nothing is left to offer, where a
  // missing view would let it hand back the refused account.
  if (
    candidates.accounts.length > 0 ||
    request.mode === 'continue' ||
    candidatesReread
  )
    request.candidates = candidates
  if (billing) billing.accounts = candidates.accounts
  return { handle, question: { request, asksContinueBilling, billing } }
}

type BillingWait = {
  question?: RoutingQuestion
  recheck: boolean
  sent: boolean
}

/**
 * Ask routing for an eligible vault route. Bridge failures and unfamiliar answers
 * yield undefined so the plugin can keep its own choice. Aborting rejects with
 * the signal's reason after the bridge settles or the join grace passes.
 * For a billing continuation, undefined instead means do not send; end with the
 * provider's refusal. Never use a local choice or make a fresh ask in that case.
 * Opted-in routing refusals withhold selection. This does not admit routes. Callers never
 * pass an account the vault refused. Beyond that, a plugin may leave accounts
 * out only under a user-configured eligibility rule, such as a killswitch floor
 * the user turned on (the minimum share of a quota window an account must keep
 * to be offered) or a per-model account list. Plugins ship no floors of
 * their own by default. Routing's pick is final: never reject it under a local
 * floor or choose another account afterwards.
 */
export function askRouting<
  Candidate extends RoutingCandidate,
  Refusals extends boolean = false,
>(
  input: AskRoutingInput<Candidate, Refusals>,
): Promise<
  | RoutingSelection<Candidate>
  | (Refusals extends true ? RoutingRefusal : never)
  | undefined
>
export function askRouting<Candidate extends RoutingCandidate>(
  input: AskRoutingInput<Candidate, boolean>,
): Promise<RoutingSelection<Candidate> | RoutingRefusal | undefined> {
  return askRoutingOnce(input, false)
}

async function askRoutingOnce<Candidate extends RoutingCandidate>(
  input: AskRoutingInput<Candidate, boolean>,
  waitsForCapacity: boolean,
  // The candidates were read again during a wait, so none left means none.
  candidatesReread = false,
  billingWait?: BillingWait,
): Promise<RoutingSelection<Candidate> | RoutingRefusal | undefined> {
  const interrupted = Symbol()
  let signal: AbortSignal | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  try {
    signal = input.signal
    signal?.throwIfAborted()
    const replay = billingWait?.recheck ? undefined : billingWait?.question
    const prepared = replay
      ? { handle: routingHandle(input.sessionId), question: replay }
      : routingQuestion(
          input,
          waitsForCapacity,
          candidatesReread,
          billingWait?.question?.billing,
        )
    if (!prepared?.handle) return undefined
    const { handle, question } = prepared
    if (replay && !supportsBillingContinuation(handle)) return undefined
    const accountFor = handle.accountFor
    if (typeof accountFor !== 'function') return undefined
    const requested = input.deadlineMs ?? 1500
    const deadlineMs = Number.isNaN(requested)
      ? 1500
      : Math.min(2000, Math.max(1, requested))
    const stopped = new Promise<typeof interrupted>((resolve) => {
      const stop = () => resolve(interrupted)
      if (signal) {
        onAbort = stop
        signal.addEventListener('abort', onAbort, { once: true })
      }
      timer = setTimeout(stop, deadlineMs)
      timer.unref()
    })
    signal?.throwIfAborted()
    if (billingWait && question.billing) {
      billingWait.question = question
      billingWait.sent = true
      billingWait.recheck = false
    }
    const pending: unknown = accountFor.call(
      handle,
      question.request,
      signal ? { deadlineMs, signal } : { deadlineMs },
    )
    if (!isObject(pending) || typeof pending.then !== 'function')
      return undefined
    const bridge = Promise.resolve(pending)
    const answer = await Promise.race([bridge, stopped])
    if (answer === interrupted) {
      clearTimeout(timer)
      const grace = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ASK_JOIN_GRACE_MS)
        timer.unref()
      })
      await Promise.race([bridge, grace])
      return undefined
    }
    signal?.throwIfAborted()
    if (
      question.request.refusals === true &&
      isObject(answer) &&
      'refused' in answer
    ) {
      return refusalFor(answer.refused)
    }
    return selectionFor(
      answer,
      input.candidates,
      question.asksContinueBilling,
      question.billing,
    )
  } catch {
    // The process-global bridge is optional and must not break authentication.
    return undefined
  } finally {
    clearTimeout(timer)
    if (onAbort) signal?.removeEventListener('abort', onAbort)
    signal?.throwIfAborted()
  }
}

/**
 * Whether the waiting helper puts `waits_for_selection: true` on the wire for
 * this ask. A continue ask is excluded at runtime as well as by type, because
 * its run already holds an account.
 */
function sendsSelectionWait(input: AskRoutingInput<RoutingCandidate, boolean>) {
  return input.waitsForSelection === true && input.mode !== 'continue'
}

function selectionRetryMs(retryAfterSecs: number | undefined): number {
  if (retryAfterSecs === undefined) return SELECTION_RETRY_MIN_MS
  return Math.min(
    SELECTION_RETRY_MAX_MS,
    Math.max(SELECTION_RETRY_MIN_MS, retryAfterSecs * 1000),
  )
}

async function sleepForCapacity(
  ms: number,
  signal?: AbortSignal,
): Promise<void> {
  do {
    signal?.throwIfAborted()
    // A delay above the platform timer limit would fire almost immediately.
    const delay = Math.min(ms, 2_147_483_647)
    await new Promise<void>((resolve, reject) => {
      function onAbort() {
        clearTimeout(timer)
        reject(signal?.reason)
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }, delay)
      timer.unref()
      signal?.addEventListener('abort', onAbort, { once: true })
    })
    ms -= delay
  } while (ms > 0)
}

export type RoutingCapacityWaitReason = 'capacity' | 'no_answer' | 'selection'

/**
 * Retry the same routing question until capacity opens or routing gives a
 * different answer. An initial missing answer returns undefined as usual.
 * Retries keep the original `requestId` except for a billing continuation:
 * rechecking a capacity refusal uses a fresh id with the same `after` and proof.
 * A missing answer during that wait repeats the last billing question unchanged.
 * Use the returned `requestId` for a billing continuation's account reports and
 * as `after` for the next billing continuation; otherwise use the supplied id.
 * An undefined billing continuation answer means do not send; end with the
 * provider's refusal, not a local choice or a fresh ask. Do not separately report
 * `credential_refused` for that refusal, which routing records from the proof.
 * After a capacity refusal, retry a missing answer after one second: routing
 * already reported a full cap, and silence does not show capacity has opened.
 * A custom `sleep(ms, signal, { reason })` gets `capacity` after a capacity
 * refusal, `no_answer` after a missing answer during the wait, and `selection`
 * while routing has no account to select.
 * Its details also carry `cause` when a capacity refusal names one, such as
 * `saved_reset` while Thalamus uses a saved limit reset for the run.
 * `currentCandidates` is called before each repeated ask (except for a billing
 * question repeated after a missing answer), because a login can
 * change or stop being allowed during a long wait. Routing then picks among
 * the new list only; an empty list is sent as such. An error it throws ends
 * the wait. Without it, every ask offers `input.candidates`.
 * There is no overall deadline. Pass an AbortSignal when available; OpenCode 2's
 * WebSocket handshake has no AbortSignal.
 *
 * Each ask sends `waits_for_capacity: true`. Without that flag, the relay
 * maps a capacity refusal to `account_selection_final` so a caller that
 * cannot wait does not send past the cap.
 *
 * With `waitsForSelection: true` (only for a run that holds no account yet),
 * each ask also sends `waits_for_selection: true`. Routing then answers
 * "no account can be selected right now" with an `account_selection_refused`
 * refusal whose routing code is `account_selection_unavailable`, instead of
 * silence. The helper waits `retryAfterSecs` (clamped to 1–30 seconds, or one
 * second when missing) and asks again with the same request id, with no
 * overall cap. While it waits, the plugin must not send on its own login.
 * The wait ends on a selected account, any other refusal, a missing answer
 * outside a capacity wait, or cancellation. Without the flag that refusal is
 * returned as-is.
 */
export async function askRoutingUntilCapacity<
  Candidate extends RoutingCandidate,
>(
  input: AskRoutingInput<Candidate, boolean>,
  options: {
    signal?: AbortSignal
    now?: () => number
    sleep?: (
      ms: number,
      signal: AbortSignal | undefined,
      details: { reason: RoutingCapacityWaitReason; cause?: string },
    ) => Promise<void>
    currentCandidates?: () =>
      | readonly Candidate[]
      | Promise<readonly Candidate[]>
  },
): Promise<RoutingSelection<Candidate> | RoutingRefusal | undefined> {
  const {
    signal = input.signal,
    now = Date.now,
    sleep = sleepForCapacity,
    currentCandidates,
  } = options
  signal?.throwIfAborted()
  let request: AskRoutingInput<Candidate, true> =
    input.mode === 'continue'
      ? { ...input, refusals: true, signal }
      : {
          ...input,
          refusals: true,
          signal,
          requestId: isBoundedControlFreeString(
            input.requestId,
            REQUEST_ID_MAX_LENGTH,
          )
            ? input.requestId
            : randomUUID(),
        }
  const waitsForSelection = sendsSelectionWait(request)
  const billingWait: BillingWait = { sent: false, recheck: false }
  let waitingForCapacity = false
  let candidatesReread = false
  while (true) {
    signal?.throwIfAborted()
    billingWait.sent = false
    const answer = await askRoutingOnce(
      request,
      true,
      candidatesReread,
      billingWait,
    )
    signal?.throwIfAborted()
    let waitMs = CAPACITY_RETRY_MS
    let reason: RoutingCapacityWaitReason
    let cause: string | undefined
    if (
      answer &&
      'refused' in answer &&
      answer.refused.code === 'concurrency_full' &&
      answer.refused.resetsAtMs !== undefined
    ) {
      waitingForCapacity = true
      const remainingMs = answer.refused.resetsAtMs - now()
      waitMs = remainingMs < 0 ? CAPACITY_RETRY_MS : remainingMs
      reason = 'capacity'
      cause = answer.refused.reason
    } else if (
      waitsForSelection &&
      answer &&
      'refused' in answer &&
      answer.refused.code === 'account_selection_refused' &&
      answer.refused.routingCode === 'account_selection_unavailable'
    ) {
      waitMs = selectionRetryMs(answer.refused.retryAfterSecs)
      reason = 'selection'
    } else if (answer === undefined && waitingForCapacity) {
      // If the handle no longer supports billing continuations, nothing was sent.
      if (billingWait.question && !billingWait.sent) return undefined
      reason = 'no_answer'
    } else {
      return answer
    }
    signal?.throwIfAborted()
    try {
      await sleep(waitMs, signal, { reason, ...(cause && { cause }) })
    } finally {
      signal?.throwIfAborted()
    }
    if (billingWait.question && reason === 'capacity') {
      // A confirmed refusal belongs to the old id. Use a fresh id to ask again.
      request = { ...request, requestId: randomUUID() }
      billingWait.recheck = true
    }
    if (currentCandidates && (!billingWait.question || billingWait.recheck)) {
      request = { ...request, candidates: await currentCandidates() }
      candidatesReread = true
    }
  }
}

let warnedInvalidModelRetired = false

function modelRetiredReport(
  input: Extract<ReportRoutingInput, { kind: 'model_retired' }>,
) {
  try {
    const {
      sessionId,
      accountId,
      credentialId,
      admissionId,
      provider,
      model,
      status,
      providerCode,
    } = input
    if (
      isNonEmptyString(sessionId) &&
      isNonEmptyString(accountId) &&
      isNonEmptyString(credentialId) &&
      isAdmissionId(admissionId) &&
      isNonEmptyString(provider) &&
      isNonEmptyString(model) &&
      status === 410 &&
      typeof providerCode === 'string' &&
      /^[A-Za-z0-9._-]{1,64}$/.test(providerCode)
    ) {
      return {
        sessionId,
        payload: {
          kind: 'model_retired',
          admission_id: admissionId,
          provider,
          model,
          account_id: accountId,
          credential_id: credentialId,
          status,
          provider_code: providerCode,
        },
      }
    }
  } catch {
    // Unreadable fields are invalid too; warn without logging input values.
  }
  if (!warnedInvalidModelRetired) {
    warnedInvalidModelRetired = true
    console.warn('[common-auth] Ignoring invalid model_retired routing report')
  }
}

function reportTarget(
  sessionId: string,
): ((payload: unknown) => void) | undefined {
  const handle = routingHandle(sessionId)
  const report = handle?.report
  if (typeof report !== 'function') return undefined
  return (payload) => {
    // A broken bridge may return a rejected promise despite its void contract.
    const pending: unknown = report.call(handle, payload)
    if (isObject(pending) && typeof pending.then === 'function') {
      void Promise.resolve(pending).catch(() => {})
    }
  }
}

/**
 * Report a vault request, account backoff, model retirement, billing result,
 * fallback attempt, plugin wait or turn-note event without waiting for routing.
 * Only contract fields are sent, and all accessor failures are ignored. Headers
 * must already be limited to rate-limit headers by the caller; values are not
 * filtered or redacted here.
 */
export function reportRouting(input: ReportRoutingInput): void {
  try {
    if ('kind' in input) {
      const { kind } = input
      if (kind === 'model_retired') {
        const event = modelRetiredReport(input)
        if (event) reportTarget(event.sessionId)?.(event.payload)
        return
      }
      const sessionId = input.sessionId
      const report = reportTarget(sessionId)
      if (!report) return
      let payload: unknown
      switch (kind) {
        case 'transient_backoff': {
          const { accountId, credentialId, retryAtMs, providerCode } = input
          if (
            !isNonEmptyString(sessionId) ||
            !isNonEmptyString(accountId) ||
            !Number.isSafeInteger(retryAtMs) ||
            retryAtMs <= 0 ||
            (credentialId !== undefined &&
              !isBoundedControlFreeString(credentialId, 256)) ||
            (providerCode !== undefined &&
              !isBoundedControlFreeString(providerCode, 128))
          )
            return
          payload = {
            kind: 'transient_backoff',
            account_id: accountId,
            ...(credentialId !== undefined
              ? { credential_id: credentialId }
              : {}),
            retry_at_ms: retryAtMs,
            ...(providerCode !== undefined
              ? { provider_code: providerCode }
              : {}),
            ...routingRequestMetadata(input),
          }
          break
        }
        case 'wait': {
          const { phase, waitId, reason, nextMs, attempt, message, outcome } =
            input
          if (
            !isNonEmptyString(sessionId) ||
            (phase !== 'start' && phase !== 'end') ||
            !isNonEmptyString(waitId) ||
            waitId.length > 64 ||
            /[^A-Za-z0-9._:-]/.test(waitId) ||
            !PLUGIN_WAIT_REASONS.includes(reason)
          )
            return
          payload = {
            kind: 'wait',
            phase,
            wait_id: waitId,
            reason,
            ...(typeof nextMs === 'number' &&
            Number.isSafeInteger(nextMs) &&
            nextMs > 0
              ? { next_ms: nextMs }
              : {}),
            ...(typeof attempt === 'number' &&
            Number.isInteger(attempt) &&
            attempt >= 1
              ? { attempt }
              : {}),
            ...(typeof message === 'string' &&
            message.length >= 1 &&
            message.length <= 160 &&
            !/\p{Cc}/u.test(message)
              ? { message }
              : {}),
            ...(phase === 'end' &&
            (outcome === 'resumed' ||
              outcome === 'cancelled' ||
              outcome === 'abandoned')
              ? { outcome }
              : {}),
          }
          break
        }
        case 'fallback_attempt': {
          const { requestId, by, cause } = input
          if (
            !isNonEmptyString(sessionId) ||
            !isBoundedControlFreeString(requestId, 256) ||
            !isFallbackBy(by) ||
            !isFallbackCause(cause)
          )
            return
          payload = {
            kind: 'fallback_attempt',
            request_id: requestId,
            by,
            cause,
          }
          break
        }
        case 'billing': {
          const {
            attemptId,
            requestKind,
            credentialId,
            provider,
            model,
            outcome,
            accountId,
            providerRequestId,
            providerResponseId,
            userMessageId,
            status,
            attempt,
            chargeBasis,
            paidCredits,
            billingExhausted,
            usage: inputUsage,
            usageByModel: inputUsageByModel,
            cache: inputCache,
          } = input
          if (
            !isNonEmptyString(attemptId) ||
            !isNonEmptyString(credentialId) ||
            !isNonEmptyString(provider) ||
            !isNonEmptyString(model) ||
            (requestKind !== 'primary' &&
              requestKind !== 'title' &&
              requestKind !== 'compaction' &&
              requestKind !== 'generate' &&
              requestKind !== 'keep_warm' &&
              requestKind !== 'prime') ||
            (outcome !== 'completed' &&
              outcome !== 'cut' &&
              outcome !== 'failed')
          )
            return
          const usage = billingUsage(inputUsage)
          const cache = billingCache(inputCache)
          const signIn = billingSignInPayload(input)
          let fallback: ReturnType<typeof billingFallback>
          try {
            fallback = billingFallback(input.fallback)
          } catch {
            // Unreadable fallback metadata must not suppress billing.
          }
          const usageByModel: Record<string, unknown>[] = []
          if (Array.isArray(inputUsageByModel)) {
            for (const entry of inputUsageByModel) {
              if (!isObject(entry) || Array.isArray(entry)) continue
              const modelUsed = entry.modelUsed
              if (!isNonEmptyString(modelUsed)) continue
              const modelUsage = billingUsage(entry.usage)
              // Thalamus rejects the whole report when an entry has no usage
              // object, so an entry without a valid reading is dropped.
              if (!modelUsage) continue
              usageByModel.push({ model_used: modelUsed, usage: modelUsage })
            }
          }
          payload = {
            kind: 'billing',
            attempt_id: attemptId,
            request_kind: requestKind,
            credential_id: credentialId,
            provider,
            model,
            outcome,
            ...(isNonEmptyString(accountId) ? { account_id: accountId } : {}),
            ...(isNonEmptyString(providerRequestId)
              ? { provider_request_id: providerRequestId }
              : {}),
            ...(isNonEmptyString(providerResponseId)
              ? { provider_response_id: providerResponseId }
              : {}),
            ...(isNonEmptyString(userMessageId)
              ? { user_message_id: userMessageId }
              : {}),
            ...(typeof status === 'number' &&
            Number.isInteger(status) &&
            status >= 0
              ? { status }
              : {}),
            ...(typeof attempt === 'number' &&
            Number.isInteger(attempt) &&
            attempt >= 1
              ? { attempt }
              : {}),
            ...(chargeBasis === 'subscription_included' ||
            chargeBasis === 'metered_api'
              ? { charge_basis: chargeBasis }
              : {}),
            ...(paidCredits === true ? { paid_credits: true } : {}),
            ...(billingExhausted === true && canContinueBilling(sessionId)
              ? { billing_exhausted: true }
              : {}),
            ...(signIn ? { sign_in: signIn } : {}),
            ...(usage ? { usage } : {}),
            ...(usageByModel.length > 0
              ? { usage_by_model: usageByModel }
              : {}),
            ...(cache ? { cache } : {}),
            ...(fallback ? { fallback } : {}),
          }
          break
        }
        case 'turn_notes_supported': {
          const { model, supported } = input
          if (
            typeof model !== 'string' ||
            model.length === 0 ||
            typeof supported !== 'boolean'
          )
            return
          payload = {
            kind: 'turn_notes_supported',
            model,
            supported,
          }
          break
        }
        case 'turn_note_skipped': {
          const { after_tool_use_id, reason } = input
          if (
            typeof after_tool_use_id !== 'string' ||
            after_tool_use_id.length === 0 ||
            (reason !== 'anchor_missing' &&
              reason !== 'before_user_message' &&
              reason !== 'unsupported_model' &&
              reason !== 'not_oauth')
          )
            return
          payload = {
            kind: 'turn_note_skipped',
            after_tool_use_id,
            reason,
          }
          break
        }
        default:
          return
      }
      report(payload)
    } else {
      const report = reportTarget(input.sessionId)
      if (!report) return
      let payload: unknown
      const identity = {
        account_id: input.accountId,
        ...(input.credentialId !== undefined
          ? { credential_id: input.credentialId }
          : {}),
        ...routingRequestMetadata(input),
      }
      switch (input.outcome) {
        case 'served':
          payload = { ...identity, outcome: 'served', headers: input.headers }
          break
        case 'exhausted': {
          const { window, pool } = input
          if (window !== '5h' && window !== '7d') return
          // An undefined pool means the whole account, as an omitted one does.
          if (pool !== undefined && !isRoutingCode(pool)) return
          const observedAtMs = roundedEpochMs(input.observedAtMs)
          payload = {
            ...identity,
            outcome: 'exhausted',
            window,
            ...(pool ? { pool } : {}),
            ...(input.resetsAt !== undefined
              ? { resets_at: input.resetsAt }
              : {}),
            ...(observedAtMs !== undefined
              ? { observed_at_ms: observedAtMs }
              : {}),
          }
          break
        }
        case 'credential_refused': {
          const { credentialId, providerCode } = input
          if (
            !isNonEmptyString(credentialId) ||
            typeof providerCode !== 'string' ||
            !/^[a-z0-9._-]{1,64}$/.test(providerCode)
          )
            return
          payload = {
            ...identity,
            outcome: 'credential_refused',
            provider_code: providerCode,
          }
          break
        }
        default:
          return
      }
      report(payload)
    }
  } catch {
    // Reporting must never change the result of an auth request.
  }
}
