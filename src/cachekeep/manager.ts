import { resolveRetryAfter } from '../limits/header-classifier.js'
import type {
  SessionCacheHours,
  SessionKeepWarmMode,
  SessionToolWait,
} from '../routing-accessor/cache-policy.js'
import { combineAbortSignals } from '../util/any-signal.js'
import { type PackedText, packText, unpackBytes } from './compression.js'
import { type CacheKeepDecision, decideCacheKeep } from './decision.js'
import { classifyFailure, type Failure } from './failure.js'
import { type CacheKeepWindow, isWithinCacheKeepWindow } from './window.js'

export interface CacheKeepLogger {
  debug(message: string, data?: unknown): void
  warn(message: string, data?: unknown): void
}

/**
 * Per-target overrides a plugin derives from the captured request, usually
 * from its model: how long the provider keeps that model's prompt cache, how
 * many warms a session of that kind is worth, and how long it may sit idle.
 * Evaluated once at capture time and kept on the target.
 */
export interface CacheKeepProfile {
  /** Provider cache lifetime for this request; defaults to the manager's `ttlMs`. */
  ttlMs?: number
  /** Legacy/unpriced-auto warm cap; unlimited when absent. */
  maxWarms?: number
  /** Legacy/unpriced-auto idle bound replacing the main or subagent default. */
  maxIdleMs?: number
}

/** What the plugin sees of a tracked target. */
export interface CacheKeepTargetView<M> {
  sessionKey: string
  accountId: string | undefined
  /** Read lazily from the capture; repeated reads may rebuild the text. */
  bodyText: string
  isSubagent: boolean
  meta: M
  warmCount: number
  ttlMs: number
}

export interface CacheKeepSendInput<M> {
  target: CacheKeepTargetView<M>
  /** The replay body `buildBody` returned. */
  body: string
  /**
   * Aborted on timeout, shutdown, or when the tracked target is removed or replaced.
   * Check the signal after each await (including credential lookup) and pass
   * it to the network request so an outdated request is not replayed.
   */
  signal: AbortSignal
}

/** A fresh, plugin-validated session policy with optional provider prices. */
export interface CacheKeepPlan {
  mode: SessionKeepWarmMode
  hours?: SessionCacheHours
  costs?: { nextWarm: number; rewrite: number }
}

/**
 * The provider half of keep-warm. The manager decides when and what to warm;
 * the plugin turns a captured request into a replay, resolves the account's
 * credential, sends it and reads usage back.
 */
export interface CacheKeepAdapter<M> {
  /** Read a fresh policy; undefined preserves legacy only if never planned. */
  plan?(sessionKey: string): CacheKeepPlan | undefined
  /**
   * Report a successful warm only if the same target is still tracked after
   * reading usage. Never blocks scheduling.
   */
  onWarmed?(sessionKey: string, input: { at: number }): void | Promise<void>
  /** Report retirement only after a target has successfully warmed. */
  onWarmStopped?(
    sessionKey: string,
    input: { at: number; reason: string },
  ): void | Promise<void>
  /** Build the replay body from the captured one. A throw backs the target off. */
  buildBody(target: CacheKeepTargetView<M>): string | Promise<string>
  /**
   * Resolve the target account's credential and send the replay. A throw
   * (including "no credential") or a non-2xx response backs the target off.
   */
  send(input: CacheKeepSendInput<M>): Promise<Response>
  /** Read usage from a successful response, for the log line only. */
  readUsage?(input: {
    target: CacheKeepTargetView<M>
    response: Response
    text: string
  }): Record<string, unknown> | undefined
  /** Per-target TTL, warm cap and idle bound, from the captured request. */
  profile?(input: {
    /** Read only when the profile needs the captured text. */
    bodyText: string
    isSubagent: boolean
    accountId: string | undefined
    meta: M
  }): CacheKeepProfile | undefined
  /**
   * The account the session routes to now, asked before every warm. A
   * different account than the one that served the captured request drops
   * the target: its cache lives on the old account, which the session has
   * left, and replaying on the new one would only write a cache nobody asked
   * for. `undefined` means the plugin holds no session-to-account binding and
   * the captured account stands. A throw backs the target off.
   */
  activeAccount?(
    sessionKey: string,
    target: CacheKeepTargetView<M>,
  ): string | undefined | Promise<string | undefined>
}

export type CacheKeepBackoff =
  | number
  | ((input: { sessionKey: string; failures: number }) => number)

export interface CacheKeepManagerOptions<M> {
  adapter: CacheKeepAdapter<M>
  now: () => number
  /** Read the oldest active tool wait on each due `tool_waits` warm. */
  toolWait?: (sessionKey: string) => SessionToolWait | null
  /** Plugins should wire this to their in-flight primary request state. */
  isTurnActive?: (sessionKey: string) => boolean
  logger?: CacheKeepLogger
  /** Default provider cache lifetime. Default 5 minutes. */
  ttlMs?: number
  /** Warm this long before the cache expires. Default one tick plus 15 s. */
  leadMs?: number
  /**
   * How long before expiry a planned warm (a session with a cache plan) falls
   * due, capped at half the cache lifetime. Default 30 s, which leaves room
   * for only one send. Set it longer, for example 5 minutes, when a slow send
   * needs room for retries before the cache lapses.
   */
  planLeadMs?: number
  /** Idle bound for main sessions, from their last real request. Default 1 h. */
  maxIdleWarmMs?: number
  /** Idle bound for subagent sessions. Default 30 minutes. */
  maxSubagentIdleMs?: number
  /** How often the timer runs a tick. Default 60 s. */
  tickIntervalMs?: number
  /** Most sessions tracked at once. Default 32. */
  maxTargets?: number
  /** Total captured body bytes (UTF-8). Default 8 MiB. */
  maxBytes?: number
  /** One deadline for credential resolution and the send. Default 30 s. */
  warmTimeoutMs?: number
  /** Override failure delays, fixed or by consecutive failures. Defaults to expiry-bounded transient retries, otherwise 10 minutes. */
  backoffMs?: CacheKeepBackoff
  /** The configured clock window; undefined means always warm. Read on every call. */
  getWindow?: () => CacheKeepWindow | undefined
  /** When true, main sessions are exempt from idle pruning. Read on every call. */
  getSustain?: () => boolean
  setIntervalImpl?: typeof globalThis.setInterval
  clearIntervalImpl?: typeof globalThis.clearInterval
}

export type CacheKeepTrackResult =
  | { tracked: true }
  | {
      tracked: false
      reason:
        | 'body-exceeds-max-bytes'
        // No longer returned: a request outside the clock window is captured,
        // and only its warms wait for the window. Kept so existing callers that
        // compare against it still compile.
        | 'outside-window'
        | 'unsupported'
        | 'session-ended'
    }

/** A captured body that its owner keeps in compact form and builds when read. */
export interface CacheKeepBodySource {
  /** UTF-8 bytes of the whole text. */
  readonly bytes: number
  /** Must give the same text for as long as a target holds the source. */
  text(): string
}

export type CacheKeepTrackInput<M> = {
  sessionKey: string
  /** The account that served this request; the one a warm replays on. */
  accountId?: string
  isSubagent?: boolean
} & (
  | { bodyText: string; body?: never }
  | { body: CacheKeepBodySource; bodyText?: never }
) &
  (undefined extends M
    ? {
        /** Plugin data handed back to the adapter, e.g. replay headers. */ meta?: M
      }
    : {
        /** Plugin data handed back to the adapter, e.g. replay headers. */ meta: M
      })

export interface CacheKeepTargetStatus {
  sessionKey: string
  mode?: SessionKeepWarmMode
  accountId: string | undefined
  isSubagent: boolean
  cacheExpiresAt: number
  lastRealRequestAt: number
  lastWarmedAt?: number
  backoffUntil?: number
  failures: number
  warmCount: number
  ttlMs: number
  bodyBytes: number
}

export interface CacheKeepStatus {
  running: boolean
  tracked: number
  totalBytes: number
  generatedAt: number
  startedAt: number | null
  ttlMs: number
  leadMs: number
  maxIdleWarmMs: number
  maxSubagentIdleMs: number
  sustain: boolean
  window?: CacheKeepWindow
  targets: CacheKeepTargetStatus[]
}

interface Capture {
  body:
    | { kind: 'text'; text: string }
    | { kind: 'packed'; packed: PackedText }
    | { kind: 'source'; source: CacheKeepBodySource }
}

function readBody({ body }: Capture): string {
  switch (body.kind) {
    case 'text':
      return body.text
    case 'packed':
      return unpackBytes(body.packed).toString(body.packed.encoding)
    case 'source':
      return body.source.text()
  }
}

interface Target<M> {
  plan?: CacheKeepPlan
  planTimer?: ReturnType<typeof setInterval>
  planDueAt?: number
  warmCostSoFar: number
  lastWarmWaitSince?: number
  hasWarmed: boolean
  capture: Capture
  bodyBytes: number
  accountId: string | undefined
  isSubagent: boolean
  meta: M
  ttlMs: number
  maxWarms: number | undefined
  maxIdleMs: number | undefined
  cacheExpiresAt: number
  lastRealRequestAt: number
  lastWarmedAt?: number
  backoffUntil?: number
  retryTimer?: ReturnType<typeof setInterval>
  warmPromise?: Promise<void>
  sendController?: AbortController
  failures: number
  warmCount: number
}

const DEFAULT_TTL_MS = 5 * 60_000
const DEFAULT_MAX_IDLE_WARM_MS = 60 * 60_000
const DEFAULT_MAX_SUBAGENT_IDLE_MS = 30 * 60_000
const DEFAULT_TICK_INTERVAL_MS = 60_000
const DEFAULT_MAX_TARGETS = 32
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024
const MIN_COMPRESS_BYTES = 16 * 1024
const DEFAULT_WARM_TIMEOUT_MS = 30_000
const DEFAULT_BACKOFF_MS = 10 * 60_000
const TRANSIENT_RETRY_STEP_MS = 20_000
const TRANSIENT_RETRY_MAX_MS = 60_000
const EXPIRY_SAFETY_MS = 5_000
const RETRY_TIMER_SLACK_MS = 1_000
const TURN_RECHECK_MS = 1_000
// Warms spend user quota, so don't let a fleet of due sessions fire at once.
const MAX_IN_FLIGHT_WARMS = 4

function positive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback
}

/**
 * Keeps idle prompt caches warm: one target per session holding the latest
 * request body, replayed just before the provider's cache would expire.
 *
 * Without a session plan, bounds act in this order: a target retires once its last confirmed
 * cache lifetime ends (`cacheExpiresAt`, set by its capture or its last
 * successful warm), whatever else holds, because replaying a history whose
 * cache has expired rebuilds a cold cache instead of keeping a warm one
 * alive; the clock window gates warming only (a request made outside it still
 * replaces the session's capture, and that capture warms once the window
 * reopens if its lifetime has not ended); idle caps prune a target its
 * session stopped using (`sustain` lifts only the main-session idle cap, not
 * the lifetime); the target-count and byte caps evict the least recently
 * touched target; a per-target warm cap retires short-lived sessions; and a
 * failed warm backs that target off without touching the others. Default
 * transient retries use 20/40/60-second delays, shortened when necessary to
 * leave room before the last safe start (expiry minus the warm timeout and 5
 * seconds). A 429's Retry-After is a lower bound, not a delay we can shorten.
 * Only default-policy retries observe that deadline: first attempts and
 * explicit backoff policies retain
 * their existing lead-time scheduling, bounded by the cache lifetime.
 * Session plans use the shared decision rule and one-shot due timers instead;
 * only unpriced auto and tool_waits keep the legacy idle and profile warm
 * bounds. Lifetime,
 * target-count, byte and LRU bounds apply to every target.
 */
export class CacheKeepManager<M = undefined> {
  private readonly targets = new Map<string, Target<M>>()
  private readonly lastDropReasons = new Map<string, string>()
  private readonly adapter: CacheKeepAdapter<M>
  private readonly now: () => number
  private readonly toolWait: CacheKeepManagerOptions<M>['toolWait']
  private readonly isTurnActive: CacheKeepManagerOptions<M>['isTurnActive']
  private readonly log: CacheKeepLogger | undefined
  private readonly ttlMs: number
  private readonly leadMs: number
  private readonly planLeadMs: number | undefined
  private readonly maxIdleWarmMs: number
  private readonly maxSubagentIdleMs: number
  private readonly tickIntervalMs: number
  private readonly maxTargets: number
  private readonly maxBytes: number
  private readonly warmTimeoutMs: number
  private readonly backoff: CacheKeepBackoff | undefined
  private readonly getWindow: (() => CacheKeepWindow | undefined) | undefined
  private readonly getSustain: (() => boolean) | undefined
  private readonly setIntervalImpl: typeof globalThis.setInterval
  private readonly clearIntervalImpl: typeof globalThis.clearInterval

  private timer: ReturnType<typeof setInterval> | null = null
  private startedAt: number | null = null
  private totalBytes = 0
  private tickPromise: Promise<void> | null = null
  private readonly compressionQueue = new Set<string>()
  private compressionWake: ReturnType<typeof setImmediate> | undefined
  // An active job that has lost its target is null; undefined means idle.
  private compressionJob:
    | { sessionKey: string; target: Target<M> }
    | null
    | undefined
  private inFlightWarms = 0
  private readonly queuedWarms = new Map<
    Target<M>,
    {
      sessionKey: string
      resolve: () => void
      reject: (error: unknown) => void
    }
  >()
  private disposed = false
  private planWarningLogged = false
  private abortController = new AbortController()

  constructor(options: CacheKeepManagerOptions<M>) {
    this.adapter = options.adapter
    this.now = options.now
    this.toolWait = options.toolWait
    this.isTurnActive = options.isTurnActive
    this.log = options.logger
    this.ttlMs = positive(options.ttlMs, DEFAULT_TTL_MS)
    this.tickIntervalMs = positive(
      options.tickIntervalMs,
      DEFAULT_TICK_INTERVAL_MS,
    )
    // One tick of slack so a target that becomes due between ticks is still
    // warmed before its cache expires.
    this.leadMs = positive(options.leadMs, this.tickIntervalMs + 15_000)
    this.planLeadMs = options.planLeadMs
    this.maxIdleWarmMs = positive(
      options.maxIdleWarmMs,
      DEFAULT_MAX_IDLE_WARM_MS,
    )
    this.maxSubagentIdleMs = positive(
      options.maxSubagentIdleMs,
      DEFAULT_MAX_SUBAGENT_IDLE_MS,
    )
    this.maxTargets = positive(options.maxTargets, DEFAULT_MAX_TARGETS)
    this.maxBytes = positive(options.maxBytes, DEFAULT_MAX_BYTES)
    this.warmTimeoutMs = positive(
      options.warmTimeoutMs,
      DEFAULT_WARM_TIMEOUT_MS,
    )
    this.backoff = options.backoffMs
    this.getWindow = options.getWindow
    this.getSustain = options.getSustain
    this.setIntervalImpl = options.setIntervalImpl ?? globalThis.setInterval
    this.clearIntervalImpl =
      options.clearIntervalImpl ?? globalThis.clearInterval
  }

  /**
   * Capture a session's latest request. The freshest body replaces the
   * previous one and restarts its cache clock, idle clock and warm count.
   * Arms the timer.
   */
  track(input: CacheKeepTrackInput<M>): CacheKeepTrackResult {
    const { sessionKey } = input
    const previous = this.targets.get(sessionKey)
    const plan = this.readPlan(sessionKey)
    if (!plan && previous?.plan) {
      this.drop(sessionKey, 'session-ended')
      return { tracked: false, reason: 'session-ended' }
    }
    if (plan?.mode === 'off') {
      this.drop(sessionKey, 'unsupported')
      return { tracked: false, reason: 'unsupported' }
    }
    this.pruneStale(plan ? sessionKey : undefined)

    const body = input.body
      ? ({ kind: 'source', source: input.body } as const)
      : ({ kind: 'text', text: input.bodyText } as const)
    const bodyBytes =
      body.kind === 'source'
        ? body.source.bytes
        : Buffer.byteLength(body.text, 'utf8')
    if (bodyBytes > this.maxBytes) {
      // The new request supersedes the old replay even if it cannot be stored.
      this.drop(sessionKey, 'evicted')
      this.log?.debug('cachekeep track skipped (body exceeds maxBytes)', {
        sessionKey,
        bodyBytes,
        maxBytes: this.maxBytes,
      })
      return { tracked: false, reason: 'body-exceeds-max-bytes' }
    }

    // The legacy window gates sending in isDue(), not capture. A request made
    // outside the window is still the session's latest body and must pass the
    // same plan, byte and target caps before replacing an older capture.

    // Delete before re-adding so a retracked session is also the most recent
    // in insertion order.
    const hasWarmed = this.targets.get(sessionKey)?.hasWarmed ?? false
    this.drop(sessionKey, null)

    while (
      this.targets.size >= this.maxTargets ||
      (this.totalBytes + bodyBytes > this.maxBytes && this.targets.size > 0)
    ) {
      const evictKey = this.leastRecentlyTouched()
      if (evictKey === undefined) break
      this.log?.debug('cachekeep evicted least recently used target', {
        sessionKey: evictKey,
      })
      this.drop(evictKey, 'evicted')
    }

    const isSubagent = input.isSubagent === true
    const accountId = input.accountId || undefined
    const capture: Capture = { body }
    const profile = this.adapter.profile?.({
      get bodyText() {
        return readBody(capture)
      },
      isSubagent,
      accountId,
      meta: input.meta as M,
    })
    const ttlMs = positive(profile?.ttlMs, this.ttlMs)
    const now = this.now()
    const target: Target<M> = {
      plan,
      warmCostSoFar: 0,
      hasWarmed,
      capture,
      bodyBytes,
      accountId,
      isSubagent,
      meta: input.meta as M,
      ttlMs,
      maxWarms:
        profile?.maxWarms !== undefined && profile.maxWarms > 0
          ? Math.floor(profile.maxWarms)
          : undefined,
      maxIdleMs:
        profile?.maxIdleMs !== undefined
          ? positive(profile.maxIdleMs, this.idleDefault(isSubagent))
          : undefined,
      cacheExpiresAt: now + ttlMs,
      lastRealRequestAt: now,
      failures: 0,
      warmCount: 0,
    }
    this.targets.set(sessionKey, target)
    this.lastDropReasons.delete(sessionKey)
    this.totalBytes += bodyBytes
    if (body.kind === 'text' && bodyBytes >= MIN_COMPRESS_BYTES) {
      this.compressionQueue.add(sessionKey)
      this.scheduleCompression()
    }
    this.log?.debug('cachekeep captured target', { sessionKey, accountId })
    this.start()
    if (plan) this.planDecision(sessionKey, target)
    return { tracked: true }
  }

  private scheduleCompression(): void {
    if (
      this.compressionWake ||
      this.compressionJob !== undefined ||
      !this.compressionQueue.size
    )
      return
    // Let capture and an already-due warm use the string without waiting for zlib.
    this.compressionWake = setImmediate(() => {
      this.compressionWake = undefined
      const next = this.compressionQueue.values().next()
      if (next.done) return
      const sessionKey = next.value
      this.compressionQueue.delete(sessionKey)
      const target = this.targets.get(sessionKey)
      const body = target?.capture.body
      if (!target || body?.kind !== 'text') return

      this.compressionJob = { sessionKey, target }
      try {
        packText(body.text, target.bodyBytes, this.finishCompression)
      } catch {
        this.finishCompression(true)
      }
    })
    this.compressionWake.unref()
  }

  private readonly finishCompression = (
    failed: boolean,
    packed?: PackedText,
  ): void => {
    const job = this.compressionJob
    this.compressionJob = undefined
    this.scheduleCompression()
    if (!job) return
    if (packed) job.target.capture.body = { kind: 'packed', packed }
    else if (failed)
      this.log?.debug('cachekeep kept uncompressed body (compression failed)', {
        sessionKey: job.sessionKey,
      })
  }

  /** Forget a session, e.g. when the host deletes it. */
  remove(sessionKey: string): void {
    if (this.drop(sessionKey)) {
      this.log?.debug('cachekeep removed target', { sessionKey })
    }
  }

  start(): void {
    this.disposed = false
    if (this.timer) return
    this.startedAt = this.now()
    this.timer = this.setIntervalImpl(() => {
      void this.runTick().catch((error) => {
        this.log?.warn('cachekeep tick failed', classifyFailure(error, 'send'))
      })
    }, this.tickIntervalMs)
    if (typeof this.timer === 'object' && 'unref' in this.timer) {
      this.timer.unref()
    }
    this.log?.debug('cachekeep started', {
      ttlMs: this.ttlMs,
      leadMs: this.leadMs,
      maxIdleWarmMs: this.maxIdleWarmMs,
    })
  }

  /** Disarm, abort any warm in flight and forget every target. */
  stop(): void {
    this.disposed = true
    this.abortController.abort()
    this.abortController = new AbortController()
    if (this.timer) {
      this.clearIntervalImpl(this.timer)
      this.timer = null
    }
    this.startedAt = null
    for (const sessionKey of this.targets.keys())
      this.drop(sessionKey, 'stopped')
    this.totalBytes = 0
    this.log?.debug('cachekeep stopped')
  }

  /**
   * Read whether a session is armed, without I/O or callbacks. Stop reasons
   * include manager-internal values: plugins must filter them through
   * isCacheWarmStopReason for billing, leaving unknown reasons out, not guessing.
   */
  warming(
    sessionKey: string,
  ): { on: true } | { on: false; stopReason?: string } {
    try {
      if (this.targets.has(sessionKey)) return { on: true }
      const stopReason = this.lastDropReasons.get(sessionKey)
      return { on: false, ...(stopReason !== undefined ? { stopReason } : {}) }
    } catch {
      return { on: false }
    }
  }

  /** A snapshot without captured bodies, which can hold prompt content. */
  status(): CacheKeepStatus {
    const window = this.getWindow?.()
    return {
      running: this.timer !== null,
      tracked: this.targets.size,
      totalBytes: this.totalBytes,
      generatedAt: this.now(),
      startedAt: this.startedAt,
      ttlMs: this.ttlMs,
      leadMs: this.leadMs,
      maxIdleWarmMs: this.maxIdleWarmMs,
      maxSubagentIdleMs: this.maxSubagentIdleMs,
      sustain: this.getSustain?.() === true,
      ...(window ? { window } : {}),
      targets: [...this.targets].map(([sessionKey, target]) => ({
        sessionKey,
        ...(target.plan ? { mode: target.plan.mode } : {}),
        accountId: target.accountId,
        isSubagent: target.isSubagent,
        cacheExpiresAt: target.cacheExpiresAt,
        lastRealRequestAt: target.lastRealRequestAt,
        ...(target.lastWarmedAt !== undefined
          ? { lastWarmedAt: target.lastWarmedAt }
          : {}),
        ...(target.backoffUntil !== undefined
          ? { backoffUntil: target.backoffUntil }
          : {}),
        failures: target.failures,
        warmCount: target.warmCount,
        ttlMs: target.ttlMs,
        bodyBytes: target.bodyBytes,
      })),
    }
  }

  /**
   * Prune, then warm every target within `leadMs` of expiry that is not
   * backing off. Overlapping calls share the tick already running.
   */
  tick(): Promise<void> {
    if (this.tickPromise) return this.tickPromise
    const run = this.runTick().finally(() => {
      if (this.tickPromise === run) this.tickPromise = null
    })
    this.tickPromise = run
    return run
  }

  private async runTick(): Promise<void> {
    this.pruneStale()
    const warms: Promise<void>[] = []
    for (const [sessionKey, target] of [...this.targets]) {
      const warm = this.dispatchWarm(sessionKey, target)
      if (warm) warms.push(warm)
    }
    await Promise.all(warms)
  }

  private outsideWindow(now: number): boolean {
    const window = this.getWindow?.()
    return (
      window !== undefined && !isWithinCacheKeepWindow(window, new Date(now))
    )
  }

  private isDue(sessionKey: string, target: Target<M>): boolean {
    if (!this.isCurrent(sessionKey, target)) return false
    if (this.retireIfExpired(sessionKey, target)) return false
    if (!this.refreshPlan(sessionKey, target)) return false
    const now = this.now()
    if (target.plan) {
      if (this.planDecision(sessionKey, target, true).action !== 'warm')
        return false
    } else {
      if (
        this.retireIfIdle(sessionKey, target, this.getSustain?.() === true, now)
      ) {
        return false
      }
      // Keep a live capture outside the window so it can warm if it reopens.
      if (
        this.outsideWindow(now) ||
        target.cacheExpiresAt > now + this.leadMs ||
        this.isTurnActive?.(sessionKey)
      ) {
        return false
      }
    }
    return (
      (target.backoffUntil === undefined || now >= target.backoffUntil) &&
      this.canRetry(target)
    )
  }

  private dispatchWarm(
    sessionKey: string,
    target: Target<M>,
  ): Promise<void> | undefined {
    if (!this.isCurrent(sessionKey, target)) return
    // Ticks and one-shot timers share work only for the same capture. A slow
    // send must not hold up another session whose cache is about to expire.
    if (target.warmPromise) return target.warmPromise
    if (!this.isDue(sessionKey, target) || !this.isCurrent(sessionKey, target))
      return
    const { promise, resolve, reject } = Promise.withResolvers<void>()
    target.warmPromise = promise
    if (this.inFlightWarms < MAX_IN_FLIGHT_WARMS) {
      void this.runWarm(sessionKey, target).then(resolve, reject)
    } else {
      this.queuedWarms.set(target, { sessionKey, resolve, reject })
    }
    return promise
  }

  private async runWarm(
    sessionKey: string,
    target: Target<M>,
    queued = false,
  ): Promise<void> {
    this.inFlightWarms++
    try {
      // A queued target can expire or become ineligible before a slot frees up.
      await (!queued || this.isDue(sessionKey, target)
        ? this.warm(sessionKey, target)
        : undefined)
    } finally {
      target.warmPromise = undefined
      this.inFlightWarms--
      const next = this.queuedWarms.entries().next()
      if (!next.done) {
        const [nextTarget, nextWarm] = next.value
        this.queuedWarms.delete(nextTarget)
        void this.runWarm(nextWarm.sessionKey, nextTarget, true).then(
          nextWarm.resolve,
          nextWarm.reject,
        )
      }
    }
  }

  /**
   * Retires `target` when its last confirmed cache lifetime has ended; true
   * when it did. Check again before sending, since waiting for a slot,
   * looking up an account and building a replay body can all take time.
   */
  private retireIfExpired(sessionKey: string, target: Target<M>): boolean {
    if (this.now() < target.cacheExpiresAt) return false
    this.log?.debug('cachekeep retired target (cache lifetime ended)', {
      sessionKey,
      accountId: target.accountId,
      cacheExpiresAt: target.cacheExpiresAt,
      failures: target.failures,
    })
    this.drop(sessionKey, target.plan ? 'deadline-missed' : 'expired')
    return true
  }

  private isCurrent(sessionKey: string, target: Target<M>): boolean {
    return !this.disposed && this.targets.get(sessionKey) === target
  }

  private view(sessionKey: string, target: Target<M>): CacheKeepTargetView<M> {
    return {
      sessionKey,
      accountId: target.accountId,
      get bodyText() {
        return readBody(target.capture)
      },
      isSubagent: target.isSubagent,
      meta: target.meta,
      warmCount: target.warmCount,
      ttlMs: target.ttlMs,
    }
  }

  private readPlan(sessionKey: string): CacheKeepPlan | undefined {
    try {
      return this.adapter.plan?.(sessionKey)
    } catch {
      if (!this.planWarningLogged) {
        this.planWarningLogged = true
        this.log?.warn('cachekeep plan unavailable')
      }
      return undefined
    }
  }

  private refreshPlan(sessionKey: string, target: Target<M>): boolean {
    const plan = this.readPlan(sessionKey)
    if (!plan && target.plan) {
      this.drop(sessionKey, 'session-ended')
      return false
    }
    target.plan = plan
    if (plan?.mode === 'off') {
      this.drop(sessionKey, 'unsupported')
      return false
    }
    return true
  }

  private usesLegacyBounds(target: Target<M>): boolean {
    const plan = target.plan
    // tool_waits follows auto: without the plugin's prices its warms need the
    // same idle and warm-count bounds, or a long tool wait warms without limit.
    return (
      !plan ||
      ((plan.mode === 'auto' || plan.mode === 'tool_waits') && !plan.costs)
    )
  }

  private planDecision(
    sessionKey: string,
    target: Target<M>,
    checkDue = false,
  ): CacheKeepDecision & { toolWaitSince?: number } {
    const plan = target.plan
    if (!plan) return { action: 'stop', reason: 'session-ended' }
    if (this.usesLegacyBounds(target)) {
      if (this.retireIfIdle(sessionKey, target, this.getSustain?.() === true)) {
        return { action: 'stop', reason: 'idle' }
      }
      if (
        target.maxWarms !== undefined &&
        target.warmCount >= target.maxWarms
      ) {
        this.drop(sessionKey, 'count-cap')
        return { action: 'stop', reason: 'count-cap' }
      }
    }
    const now = this.now()
    const input = {
      ...(plan.mode === 'hours'
        ? { mode: plan.mode, hours: plan.hours as SessionCacheHours }
        : { mode: plan.mode }),
      now,
      ttlMs: target.ttlMs,
      ...(this.planLeadMs !== undefined ? { leadMs: this.planLeadMs } : {}),
      lastRealRequestAt: target.lastRealRequestAt,
      lastWarmAt: target.lastWarmedAt,
      warmsSinceLastRealRequest: target.warmCount,
    }
    const costs = plan.costs
    let decision: CacheKeepDecision & { toolWaitSince?: number } =
      plan.mode === 'hours' && !plan.hours
        ? { action: 'stop', reason: 'unsupported' }
        : decideCacheKeep({
            ...input,
            ...(costs && plan.mode !== 'tool_waits'
              ? {
                  warmCostSoFar: target.warmCostSoFar,
                  nextWarmCost: costs.nextWarm,
                  rewriteCost: costs.rewrite,
                }
              : {}),
          })
    if (checkDue && decision.action === 'warm') {
      if (this.isTurnActive?.(sessionKey)) {
        // A primary request may replace this capture. Recheck without reading
        // tool state while the request still holds the session.
        decision = {
          action: 'wait',
          until: now + Math.min(TURN_RECHECK_MS, this.tickIntervalMs),
        }
      } else if (
        target.backoffUntil !== undefined &&
        now < target.backoffUntil
      ) {
        decision = { action: 'wait', until: target.backoffUntil }
      } else if (plan.mode === 'tool_waits') {
        const wait = this.toolWait?.(sessionKey)
        if (!wait) decision = { action: 'stop', reason: 'run-ended' }
        else {
          // A different wait may be running by the next due time. Only apply
          // the cost cap after reading which wait would receive this warm.
          if (costs) {
            decision = decideCacheKeep({
              ...input,
              warmCostSoFar:
                target.lastWarmWaitSince === wait.since
                  ? target.warmCostSoFar
                  : 0,
              nextWarmCost: costs.nextWarm,
              rewriteCost: costs.rewrite,
            })
          }
          if (decision.action === 'warm') decision.toolWaitSince = wait.since
        }
      }
    }
    if (decision.action === 'stop') this.drop(sessionKey, decision.reason)
    else if (decision.action === 'wait') {
      this.schedulePlan(
        sessionKey,
        target,
        Math.max(decision.until, target.backoffUntil ?? 0),
      )
    } else this.clearPlanTimer(target)
    return decision
  }

  private clearPlanTimer(target: Target<M>): void {
    if (target.planTimer === undefined) return
    this.clearIntervalImpl(target.planTimer)
    target.planTimer = undefined
    target.planDueAt = undefined
  }

  private schedulePlan(
    sessionKey: string,
    target: Target<M>,
    until: number,
  ): void {
    // A backoff can outlast the retry window; don't arm an unusable plan wake.
    if (
      until >= target.cacheExpiresAt ||
      (target.failures > 0 &&
        this.backoff === undefined &&
        until > this.lastRetryStart(target))
    ) {
      this.clearPlanTimer(target)
      return
    }
    if (target.planTimer !== undefined && target.planDueAt === until) return
    this.clearPlanTimer(target)
    target.planDueAt = until
    // Clear the injected interval before dispatch to make it a one-shot, just
    // like retries.
    target.planTimer = this.setIntervalImpl(
      () => {
        this.clearPlanTimer(target)
        return this.wakeTarget(sessionKey, target)
      },
      Math.max(0, until - this.now()),
    )
    if (typeof target.planTimer === 'object' && 'unref' in target.planTimer) {
      target.planTimer.unref()
    }
  }

  private report(callback: () => void | Promise<void>): void {
    try {
      void Promise.resolve(callback()).catch(() => {
        this.log?.debug('cachekeep report failed')
      })
    } catch {
      this.log?.debug('cachekeep report failed')
    }
  }

  private fail(
    sessionKey: string,
    target: Target<M>,
    message: string,
    failure: Failure,
    transient = false,
    status?: number,
    retryAfterAt?: number,
  ): void {
    if (!this.isCurrent(sessionKey, target)) return
    target.failures += 1
    const now = this.now()
    const delay =
      typeof this.backoff === 'function'
        ? this.backoff({ sessionKey, failures: target.failures })
        : (this.backoff ?? DEFAULT_BACKOFF_MS)
    // A clipped retry needs time for a late timer and replay preparation;
    // arming it exactly at the last safe start leaves no room for either.
    const latestRetryAt = this.lastRetryStart(target) - RETRY_TIMER_SLACK_MS
    const step = Math.min(
      TRANSIENT_RETRY_STEP_MS * target.failures,
      TRANSIENT_RETRY_MAX_MS,
    )
    // Never clip a provider's Retry-After to fit the cache lifetime.
    const fastRetryAt = Math.max(
      Math.min(now + step, latestRetryAt),
      retryAfterAt ?? now,
    )
    const fastRetry =
      this.backoff === undefined &&
      transient &&
      fastRetryAt > now &&
      fastRetryAt <= latestRetryAt
    target.backoffUntil = fastRetry
      ? fastRetryAt
      : Math.max(
          now + (Number.isFinite(delay) && delay > 0 ? delay : 0),
          retryAfterAt ?? now,
        )
    this.clearRetry(target)
    if (fastRetry) this.scheduleRetry(sessionKey, target, fastRetryAt - now)
    else if (target.plan) {
      this.schedulePlan(sessionKey, target, target.backoffUntil)
    }
    this.log?.warn(message, {
      sessionKey,
      accountId: target.accountId,
      failures: target.failures,
      backoffUntil: target.backoffUntil,
      ...failure,
      ...(status !== undefined && { status }),
    })
  }

  private lastRetryStart(target: Target<M>): number {
    return target.cacheExpiresAt - this.warmTimeoutMs - EXPIRY_SAFETY_MS
  }

  private canRetry(target: Target<M>): boolean {
    return (
      this.backoff !== undefined ||
      target.failures === 0 ||
      this.now() <= this.lastRetryStart(target)
    )
  }

  private clearRetry(target: Target<M>): void {
    if (target.retryTimer === undefined) return
    this.clearIntervalImpl(target.retryTimer)
    target.retryTimer = undefined
  }

  private scheduleRetry(
    sessionKey: string,
    target: Target<M>,
    delay: number,
  ): void {
    // Use the same injected timer pair as the regular tick, but clear this
    // interval before dispatch so it acts as a one-shot retry timer.
    target.retryTimer = this.setIntervalImpl(() => {
      this.clearRetry(target)
      return this.wakeTarget(sessionKey, target)
    }, delay)
    if (typeof target.retryTimer === 'object' && 'unref' in target.retryTimer) {
      target.retryTimer.unref()
    }
  }

  private async wakeTarget(
    sessionKey: string,
    target: Target<M>,
  ): Promise<void> {
    try {
      await this.dispatchWarm(sessionKey, target)
    } catch (error) {
      this.log?.warn('cachekeep tick failed', classifyFailure(error, 'send'))
    }
  }

  private async warm(sessionKey: string, target: Target<M>): Promise<void> {
    if (!this.isCurrent(sessionKey, target)) return
    if (this.retireIfExpired(sessionKey, target)) return
    if (!this.canRetry(target)) return
    this.clearRetry(target)
    const view = this.view(sessionKey, target)
    if (this.adapter.activeAccount) {
      let active: string | undefined
      try {
        active = await this.adapter.activeAccount(sessionKey, view)
      } catch (error) {
        this.fail(
          sessionKey,
          target,
          'cachekeep skip (active account unknown)',
          classifyFailure(error, 'authorization'),
          true,
        )
        return
      }
      if (!this.isCurrent(sessionKey, target)) return
      if (active !== undefined && active !== target.accountId) {
        this.log?.debug('cachekeep dropped target (session changed account)', {
          sessionKey,
          accountId: target.accountId,
          activeAccountId: active,
        })
        this.drop(sessionKey, 'account-changed')
        return
      }
    }

    let body: string
    try {
      body = await this.adapter.buildBody(view)
    } catch (error) {
      this.fail(
        sessionKey,
        target,
        'cachekeep skip (replay body unbuildable)',
        classifyFailure(error, 'authorization'),
      )
      return
    }
    if (!this.isCurrent(sessionKey, target)) return
    if (this.retireIfExpired(sessionKey, target)) return
    if (!this.canRetry(target)) return

    if (!this.refreshPlan(sessionKey, target)) return
    let toolWaitSince: number | undefined
    if (target.plan) {
      const decision = this.planDecision(sessionKey, target, true)
      if (decision.action !== 'warm') return
      toolWaitSince = decision.toolWaitSince
    } else {
      // Preparation can cross the legacy hours window or idle bound. Check
      // again here, before handing the replay to the adapter.
      const now = this.now()
      if (
        this.retireIfIdle(sessionKey, target, this.getSustain?.() === true, now)
      )
        return
      if (this.outsideWindow(now) || this.isTurnActive?.(sessionKey)) return
    }
    if (!this.isCurrent(sessionKey, target)) return
    const nextWarmCost = target.plan?.costs?.nextWarm ?? 0

    const sendController = new AbortController()
    const combined = combineAbortSignals([
      AbortSignal.timeout(this.warmTimeoutMs),
      this.abortController.signal,
      sendController.signal,
    ])
    target.sendController = sendController
    const signal = combined.signal
    let response: Response
    let text = ''
    let stage: 'send' | 'response' = 'send'
    let status: number | undefined
    let retryAfterAt: number | undefined
    try {
      response = await this.adapter.send({ target: view, body, signal })
      stage = 'response'
      status = response.status
      // Keep the provider's earliest retry time even if draining the 429 fails.
      if (status === 429) {
        retryAfterAt = resolveRetryAfter(response.headers, this.now())?.resetAt
      }
      // Drain the body to release the connection and let the adapter read usage.
      text = await response.text()
      signal.throwIfAborted()
    } catch (error) {
      this.fail(
        sessionKey,
        target,
        'cachekeep failed',
        classifyFailure(error, stage, status),
        status === undefined ||
          (status >= 200 && status < 300) ||
          status === 408 ||
          status === 429 ||
          status >= 500,
        status,
        retryAfterAt,
      )
      return
    } finally {
      combined.dispose()
      target.sendController = undefined
    }
    if (!this.isCurrent(sessionKey, target)) return

    if (!response.ok) {
      this.fail(
        sessionKey,
        target,
        'cachekeep failed',
        classifyFailure(undefined, 'response', response.status),
        response.status === 408 ||
          response.status === 429 ||
          response.status >= 500,
        response.status,
        retryAfterAt,
      )
      return
    }

    let usage: Record<string, unknown> | undefined
    try {
      usage = this.adapter.readUsage?.({ target: view, response, text })
    } catch {
      // Usage is for the log line only and must never fail a warm that worked.
    }
    const now = this.now()
    // Reading usage can retire or replace the target. Log the served request
    // either way, but only count a warm for the target that was replayed.
    const current = this.isCurrent(sessionKey, target)
    if (current) {
      target.cacheExpiresAt = now + target.ttlMs
      target.lastWarmedAt = now
      target.backoffUntil = undefined
      this.clearRetry(target)
      target.failures = 0
      target.warmCount += 1
      target.hasWarmed = true
      if (
        toolWaitSince !== undefined &&
        target.lastWarmWaitSince !== toolWaitSince
      )
        target.warmCostSoFar = 0
      target.lastWarmWaitSince = toolWaitSince
      target.warmCostSoFar += nextWarmCost
      if (this.adapter.onWarmed) {
        this.report(() => this.adapter.onWarmed?.(sessionKey, { at: now }))
      }
    }
    this.log?.debug('cachekeep fired', {
      sessionKey,
      accountId: target.accountId,
      warmCount: target.warmCount,
      ...usage,
    })
    // A synchronous report can capture a fresh request for this session.
    // Its warm count is independent of the replay that just finished.
    if (!this.isCurrent(sessionKey, target)) return
    if (
      this.usesLegacyBounds(target) &&
      target.maxWarms !== undefined &&
      target.warmCount >= target.maxWarms
    ) {
      this.log?.debug('cachekeep retired target (warm cap reached)', {
        sessionKey,
        warmCount: target.warmCount,
      })
      this.drop(sessionKey, 'count-cap')
    }
    if (target.plan && this.isCurrent(sessionKey, target)) {
      if (this.refreshPlan(sessionKey, target))
        this.planDecision(sessionKey, target)
    }
  }

  private idleDefault(isSubagent: boolean): number {
    return isSubagent ? this.maxSubagentIdleMs : this.maxIdleWarmMs
  }

  private pruneStale(skipSessionKey?: string): void {
    const now = this.now()
    const sustain = this.getSustain?.() === true
    for (const [sessionKey, target] of [...this.targets]) {
      if (sessionKey === skipSessionKey) continue
      if (this.retireIfExpired(sessionKey, target)) continue
      if (!this.refreshPlan(sessionKey, target)) continue
      if (!this.usesLegacyBounds(target)) continue
      this.retireIfIdle(sessionKey, target, sustain, now)
    }
  }

  private retireIfIdle(
    sessionKey: string,
    target: Target<M>,
    sustain: boolean,
    now = this.now(),
  ): boolean {
    // Sustain exempts main sessions from the idle cap only; the lifetime,
    // window, count, byte and warm caps still apply to them.
    if (sustain && !target.isSubagent) return false
    const maxIdleMs = target.maxIdleMs ?? this.idleDefault(target.isSubagent)
    if (target.lastRealRequestAt >= now - maxIdleMs) return false
    this.log?.debug('cachekeep pruned idle target', {
      sessionKey,
      accountId: target.accountId,
      lastRealRequestAt: target.lastRealRequestAt,
      maxIdleMs,
    })
    this.drop(sessionKey, 'idle')
    return true
  }

  private leastRecentlyTouched(): string | undefined {
    let evictKey: string | undefined
    let evictTouchedAt = Number.POSITIVE_INFINITY
    for (const [key, target] of this.targets) {
      // A warm counts as a touch, so a session kept warm outlives one whose
      // only activity is an older real request.
      const touchedAt = Math.max(
        target.lastRealRequestAt,
        target.lastWarmedAt ?? 0,
      )
      if (touchedAt < evictTouchedAt) {
        evictKey = key
        evictTouchedAt = touchedAt
      }
    }
    return evictKey
  }

  private drop(
    sessionKey: string,
    reason: string | null = 'session-ended',
  ): boolean {
    const target = this.targets.get(sessionKey)
    if (!target) return false
    const queued = this.queuedWarms.get(target)
    if (queued) {
      this.queuedWarms.delete(target)
      target.warmPromise = undefined
      queued.resolve()
    }
    this.clearRetry(target)
    this.clearPlanTimer(target)
    this.totalBytes -= target.bodyBytes
    this.targets.delete(sessionKey)
    this.compressionQueue.delete(sessionKey)
    if (this.compressionJob?.target === target) this.compressionJob = null
    if (this.compressionWake && !this.compressionQueue.size) {
      clearImmediate(this.compressionWake)
      this.compressionWake = undefined
    }
    if (reason !== null) {
      this.lastDropReasons.delete(sessionKey)
      this.lastDropReasons.set(sessionKey, reason)
      while (this.lastDropReasons.size > this.maxTargets * 4) {
        const oldest = this.lastDropReasons.keys().next()
        if (oldest.done) break
        this.lastDropReasons.delete(oldest.value)
      }
    }
    target.sendController?.abort()
    if (reason !== null && target.hasWarmed && this.adapter.onWarmStopped) {
      this.report(() =>
        this.adapter.onWarmStopped?.(sessionKey, { at: this.now(), reason }),
      )
    }
    return true
  }
}
