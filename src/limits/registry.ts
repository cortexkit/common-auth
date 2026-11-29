import { AsyncResource } from 'node:async_hooks'
import type { SessionActivityStore } from './activity.js'
import { createSessionActivityStore } from './activity.js'
import {
  type LimitsAbandonReason,
  limitsEnvelopeAbandonReason,
} from './envelope.js'
import type { IdentityBinding } from './identity.js'
import { isIdentityCompatible, retainVerifiedIdentity } from './identity.js'
import type { LimitMarkCause } from './marker.js'
import type { LimitsCommand, LimitsNamespace } from './namespace.js'
import {
  applyLimitsCommands,
  createLimitsNamespace,
  pruneLimitsNamespace,
  timedMarkKeyId,
} from './namespace.js'
import type {
  LimitsPersistenceOutcome,
  LimitsPersistenceSnapshot,
  PersistenceAdapter,
} from './persistence.js'
import { LimitsPersistenceRefusal } from './persistence.js'
import { sameAccount } from './request-history.js'

export const LIMITS_REGISTRY_KEY = Symbol.for(
  '@cortexkit/common-auth/limits-registry/schema-v1',
)
const PREFIX = '@cortexkit/common-auth/limits-registry/schema-v'
const RELOAD_MS = 1000
const IDLE_MS = 5000
const PUBLISH_DEBOUNCE_MS = 1_000
// Continuous traffic must not keep other processes from seeing pending marks.
const MAX_PUBLISH_DELAY_MS = 2_000
const MAX_PUBLISH_RETRY_DELAY_MS = 30_000
const SHUTDOWN_DRAIN_MS = 2_000
// Run timers and I/O in the module's async context rather than inheriting a
// caller's lock-holding callback context, which can prohibit store re-entry.
const detached = new AsyncResource('common-auth-limits')

export interface LimitsClock {
  now(): number
  setTimeout(callback: () => void, delayMs: number): unknown
  clearTimeout(timer: unknown): void
}
const clock: LimitsClock = {
  now: () => Date.now(),
  setTimeout(callback, delay) {
    const timer = setTimeout(callback, delay)
    timer.unref?.()
    return timer
  },
  clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
}

export interface LimitsRegistryEvent {
  readonly type: 'mark' | 'success'
  readonly command: LimitsCommand
  readonly revision: number
}
export interface LimitsRegistryOptions {
  readonly adapter: PersistenceAdapter
  readonly clock?: LimitsClock
  /** Access is provider-owned; the registry must not guess its stored shape. */
  readonly isAccessRestrictive: (state: unknown) => boolean
  readonly onEvent?: (event: LimitsRegistryEvent) => void
  /** Release this owner and serve without tracking; do not reacquire this store in this process. */
  readonly onAbandon?: (reason: LimitsAbandonReason) => void
  readonly onRejected?: (
    command: LimitsCommand,
    outcome: LimitsPersistenceOutcome,
  ) => void
}
export interface LimitsDispatchView {
  readonly snapshot: LimitsNamespace
  /** Pending commands and identity/access restrictions only; callers still evaluate timed marks. */
  readonly blocked: boolean
}
export interface LimitsRegistry {
  /** Terminal loss of tracking, not a dispatch refusal. Disposal never flushes after abandonment. */
  readonly abandoned: LimitsAbandonReason | undefined
  readonly snapshot: LimitsNamespace
  readonly lastReloadAt: number
  readonly degradedAgreement: boolean
  readonly lastFailure: unknown
  readonly pendingCommands: number
  readonly activity: SessionActivityStore
  /** Capture before observing provider evidence, never at publication time. */
  observe(binding: IdentityBinding): {
    readonly binding: IdentityBinding
    readonly baseRevision: number
  }
  /** Synchronous; a timed mark never waits for persistence on the request path. */
  enqueue(command: LimitsCommand, event?: 'success'): void
  beforeDispatch(binding: IdentityBinding): Promise<LimitsDispatchView>
  flush(): Promise<void>
  reload(): Promise<void>
  dispose(): Promise<void>
}

export type SuccessfulProbeClear = Omit<
  Extract<LimitsCommand, { type: 'clear' }>,
  'type'
> & {
  readonly cause: LimitMarkCause
  readonly evidenceAt: number
}

/** Publish a recovery fence even when expiry already removed the observed timer.
 * Capture binding/baseRevision with observe before the probe; dispatch to that
 * account joins the clear acknowledgment through beforeDispatch, not here.
 */
export function clearLimitsAfterProbe(
  registry: LimitsRegistry,
  input: SuccessfulProbeClear,
): void {
  registry.enqueue({ ...input, type: 'clear' }, 'success')
}

interface Pending {
  readonly command: LimitsCommand
  readonly enqueuedAt: number
  readonly event?: 'success'
  readonly recoveryRetries?: number
}
interface Listener {
  onAbandon?: LimitsRegistryOptions['onAbandon']
  onEvent?: LimitsRegistryOptions['onEvent']
  onRejected?: LimitsRegistryOptions['onRejected']
}
interface SchemaRegistry {
  readonly schemaVersion: 1
  readonly namespaces: Map<string, Runtime>
}

function schemaRegistry(): SchemaRegistry {
  for (const symbol of Object.getOwnPropertySymbols(globalThis)) {
    const key = Symbol.keyFor(symbol)
    if (key?.startsWith(PREFIX) && symbol !== LIMITS_REGISTRY_KEY) {
      throw new Error('limits-schema-mismatch')
    }
  }
  const current = Reflect.get(globalThis, LIMITS_REGISTRY_KEY) as
    | SchemaRegistry
    | undefined
  if (current) {
    if (current.schemaVersion !== 1 || !(current.namespaces instanceof Map))
      throw new Error('limits-schema-mismatch')
    return current
  }
  const created: SchemaRegistry = { schemaVersion: 1, namespaces: new Map() }
  Reflect.set(globalThis, LIMITS_REGISTRY_KEY, created)
  return created
}

function opId(command: { producerId: string; operationId: string }): string {
  return JSON.stringify([command.producerId, command.operationId])
}

type MarkCommand = Extract<LimitsCommand, { type: 'mark' }>

function markKey(command: MarkCommand): string {
  return timedMarkKeyId({
    account: command.binding.account,
    scope: command.scope,
    window: command.window,
  })
}

class Runtime {
  adapter: PersistenceAdapter
  readonly clock: LimitsClock
  readonly restrictive: LimitsRegistryOptions['isAccessRestrictive']
  readonly listeners = new Set<Listener>()
  owners = 0
  readonly activity = createSessionActivityStore()
  readonly journal = new Map<string, Pending>()
  readonly failed = new Set<string>()
  readonly restrictions = new Map<
    string,
    { command: LimitsCommand; revision: number }
  >()
  snapshot!: LimitsNamespace
  recoveryView?: LimitsPersistenceSnapshot
  bindings: readonly IdentityBinding[] = []
  lastReloadAt = Number.NEGATIVE_INFINITY
  lastActivity = Number.NEGATIVE_INFINITY
  lastReadAttempt = Number.NEGATIVE_INFINITY
  generation = 0
  degradedAgreement = false
  abandoned?: LimitsAbandonReason
  lastFailure: unknown
  dirty = true
  live = false
  publicationTimer: unknown
  retryAt?: number
  retryDelay?: number
  warnedPublicationFailure = false
  reloadTimer: unknown
  unsubscribe?: () => void
  reading?: Promise<void>
  writing?: Promise<void>
  handoff: Promise<void> = Promise.resolve()
  private resolveAbandonment!: () => void
  private readonly abandonment = new Promise<void>((resolve) => {
    this.resolveAbandonment = resolve
  })

  constructor(options: LimitsRegistryOptions) {
    this.adapter = options.adapter
    this.clock = options.clock ?? clock
    this.restrictive = options.isAccessRestrictive
  }

  fail(error: unknown): void {
    if (this.abandoned) return
    const reason = limitsEnvelopeAbandonReason(error)
    if (reason) {
      this.abandoned = reason
      this.lastFailure = error
      this.live = false
      this.generation++
      this.cancelTimers()
      this.unsubscribe?.()
      this.unsubscribe = undefined
      this.journal.clear()
      this.failed.clear()
      this.restrictions.clear()
      this.recoveryView = undefined
      this.resolveAbandonment()
      for (const listener of this.listeners) {
        try {
          listener.onAbandon?.(reason)
        } catch {
          // Owners cannot prevent terminal cleanup for other owners.
        }
      }
      return
    }
    this.degradedAgreement = true
    this.lastFailure = error
  }

  reconcile(view: LimitsPersistenceSnapshot): boolean {
    if (this.abandoned) return false
    if (
      view.snapshot.schemaVersion !== 1 ||
      view.snapshot.namespace !== this.adapter.namespace
    )
      throw new Error('limits-schema-mismatch')
    if (!view.authoritative) {
      // Use repaired restrictions for dispatch, but never expose an unwritten
      // recovery revision as a durable basis for new commands.
      if (
        view.degradedAgreement &&
        this.snapshot &&
        view.snapshot.revision > this.snapshot.revision
      )
        this.recoveryView = view
      this.fail(new Error('limits-unverifiable-snapshot'))
      return false
    }
    // A read started before a commit may finish after it. Never roll that commit back.
    if (
      this.snapshot &&
      view.snapshot.generation === this.snapshot.generation &&
      view.snapshot.revision < this.snapshot.revision
    )
      return false
    this.snapshot = view.snapshot
    this.recoveryView = undefined
    this.bindings = view.bindings.map((binding) => {
      const previous = this.bindings.find((b) =>
        sameAccount(b.account, binding.account),
      )
      return previous ? retainVerifiedIdentity(previous, binding) : binding
    })
    for (const [id, restriction] of this.restrictions) {
      const command = restriction.command
      const binding = this.bindings.find((b) =>
        sameAccount(b.account, command.binding.account),
      )
      const access = this.snapshot.access.find((a) =>
        sameAccount(a.account, command.binding.account),
      )
      if (
        !binding ||
        !isIdentityCompatible(binding, command.binding) ||
        (command.type === 'access' &&
          access &&
          access.committedRevision > restriction.revision &&
          access.eligibilityStateUpdatedAt >= command.eligibilityStateUpdatedAt)
      ) {
        this.restrictions.delete(id)
      }
    }
    if (view.degradedAgreement)
      this.fail(new Error('limits-envelope-recovered'))
    return !view.degradedAgreement
  }

  touch(): void {
    this.lastActivity = this.clock.now()
    this.armReload()
  }

  cancelPublicationTimer(): void {
    if (this.publicationTimer !== undefined)
      this.clock.clearTimeout(this.publicationTimer)
    this.publicationTimer = undefined
  }

  cancelTimers(): void {
    this.cancelPublicationTimer()
    if (this.reloadTimer !== undefined)
      this.clock.clearTimeout(this.reloadTimer)
    this.reloadTimer = undefined
  }

  schedulePublish(): void {
    if (!this.live || this.writing) return
    this.cancelPublicationTimer()
    const now = this.clock.now()
    const expiry = this.dropExpiredRetries(now)
    if (!this.journal.size) return
    let firstMarkAt = Infinity
    let lastMarkAt = -Infinity
    let hasControl = false
    for (const { command, enqueuedAt } of this.journal.values()) {
      if (command.type !== 'mark') hasControl = true
      else {
        firstMarkAt = Math.min(firstMarkAt, enqueuedAt)
        lastMarkAt = Math.max(lastMarkAt, enqueuedAt)
      }
    }
    // A control includes earlier evidence without waiting for the mark debounce.
    const at =
      this.retryAt ??
      (hasControl
        ? now
        : Math.min(
            lastMarkAt + PUBLISH_DEBOUNCE_MS,
            firstMarkAt + MAX_PUBLISH_DELAY_MS,
          ))
    detached.runInAsyncScope(() => {
      this.publicationTimer = this.clock.setTimeout(
        () => {
          this.publicationTimer = undefined
          detached.runInAsyncScope(() => {
            if (this.retryAt !== undefined && this.clock.now() < this.retryAt)
              this.schedulePublish()
            else void this.flush()
          })
        },
        Math.max(0, Math.min(at, expiry) - now),
      )
    })
  }

  dropExpiredRetries(now: number): number {
    let expiry = Infinity
    // An expired failed mark cannot justify another write. Fresh commands
    // still take the normal path, including an explicit zero-duration mark.
    for (const id of this.failed) {
      const command = this.journal.get(id)?.command
      if (command?.type !== 'mark') continue
      if (command.until <= now) {
        this.dropSupersededRetries(id, command)
        this.failed.delete(id)
        this.journal.delete(id)
      } else if (Number.isFinite(command.until)) {
        expiry = Math.min(expiry, command.until)
      }
    }
    if (!this.failed.size) this.retryAt = this.retryDelay = undefined
    return expiry
  }

  private dropSupersededRetries(id: string, command: MarkCommand): void {
    // A longer max-until deadline is independent evidence and must survive.
    if (command.mergeLaw === 'max-until') return
    const key = markKey(command)
    let beforeWinner = true
    // Expiry ends a single-winner mark's hold, not its evidence order. Remove
    // the pending marks it already superseded, or deleting the expired winner
    // alone would make an older hold active again when the journal is replayed.
    // Journal order is future commit order: it orders overwrite marks and
    // breaks latest-evidence ties when their evidence timestamps are equal.
    for (const [otherId, pending] of this.journal) {
      if (otherId === id) {
        beforeWinner = false
        continue
      }
      const other = pending.command
      if (
        other.type !== 'mark' ||
        other.mergeLaw !== command.mergeLaw ||
        markKey(other) !== key
      ) {
        continue
      }
      const superseded =
        command.mergeLaw === 'overwrite'
          ? beforeWinner
          : other.evidenceAt < command.evidenceAt ||
            (other.evidenceAt === command.evidenceAt && beforeWinner)
      if (superseded) {
        this.failed.delete(otherId)
        this.journal.delete(otherId)
      }
    }
  }

  retryPublication(batch: readonly Pending[]): void {
    let markFailed = false
    for (const { command } of batch) {
      const id = opId(command)
      if (!this.journal.has(id)) continue
      this.failed.add(id)
      if (command.type === 'mark') markFailed = true
    }
    // Keep retry traffic bounded even if new marks arrive during an outage.
    this.retryDelay = Math.min(
      this.retryDelay === undefined ? PUBLISH_DEBOUNCE_MS : this.retryDelay * 2,
      MAX_PUBLISH_RETRY_DELAY_MS,
    )
    this.retryAt = this.clock.now() + this.retryDelay
    if (!markFailed || this.warnedPublicationFailure) return
    this.warnedPublicationFailure = true
    try {
      this.adapter.warnPublicationFailure?.()
    } catch {
      // A broken diagnostic sink must not stop retries.
    }
  }

  armReload(): void {
    if (
      !this.live ||
      this.reading ||
      this.reloadTimer !== undefined ||
      this.clock.now() - this.lastActivity >= IDLE_MS
    )
      return
    detached.runInAsyncScope(() => {
      this.reloadTimer = this.clock.setTimeout(
        () => {
          this.reloadTimer = undefined
          if (!this.live || this.clock.now() - this.lastActivity >= IDLE_MS)
            return
          detached.runInAsyncScope(() => {
            void this.reload()
          })
        },
        Math.max(0, this.lastReadAttempt + RELOAD_MS - this.clock.now()),
      )
    })
  }

  async start(adapter: PersistenceAdapter): Promise<void> {
    if (this.abandoned) throw this.lastFailure
    this.adapter = adapter
    this.live = true
    const generation = ++this.generation
    await this.reload()
    if (this.abandoned || !this.snapshot)
      throw this.lastFailure ?? new Error('limits-hydration-failed')
    this.unsubscribe = adapter.subscribe?.(() => {
      if (!this.live || this.generation !== generation) return
      this.dirty = true
      detached.runInAsyncScope(() => {
        void this.reload()
      })
    })
    this.schedulePublish()
  }

  reload(): Promise<void> {
    if (this.abandoned) return Promise.resolve()
    if (this.reading) return this.reading
    const started = this.clock.now()
    this.lastReadAttempt = started
    const generation = this.generation
    const reading = detached
      .runInAsyncScope(async () => {
        try {
          this.dirty = false
          const view = await this.adapter.read(this.snapshot)
          if (generation !== this.generation) return
          const clean = this.reconcile(view)
          if (clean) {
            this.lastReloadAt = started
            if (
              !this.journal.size &&
              !this.failed.size &&
              !this.restrictions.size
            ) {
              this.degradedAgreement = false
              this.lastFailure = undefined
            }
          }
        } catch (error) {
          if (generation !== this.generation) return
          this.dirty = true
          this.fail(error)
        }
      })
      .finally(() => {
        if (this.reading !== reading) return
        this.reading = undefined
        this.armReload()
      })
    this.reading = reading
    return reading
  }

  provisional(): LimitsNamespace {
    if (this.abandoned)
      return createLimitsNamespace(
        this.adapter.namespace,
        this.snapshot?.generation ?? '',
      )
    const snapshot = this.recoveryView?.snapshot ?? this.snapshot
    const pending = [...this.journal.values()]
      .map((p) => p.command)
      .filter((c) => c.type === 'mark')
    const provisional = applyLimitsCommands(
      pruneLimitsNamespace(snapshot, this.clock.now()),
      pending,
      {
        now: this.clock.now(),
        bindings: this.bindings,
        authorizeEpoch: (a, b) => a.credentialEpoch === b.credentialEpoch,
      },
    ).snapshot
    // Pending evidence may restrict routing, but cannot invent durable revisions
    // or acknowledged operation ids for subsequent observations.
    return {
      ...this.snapshot,
      marks: provisional.marks,
      tombstones: snapshot.tombstones,
      access: snapshot.access,
    }
  }

  enqueue(command: LimitsCommand, event?: 'success'): void {
    if (this.abandoned) return
    if (command.binding.account.namespace !== this.adapter.namespace)
      throw new Error('wrong-namespace')
    const id = opId(command)
    if (
      this.journal.has(id) ||
      this.snapshot.operationIds.some((op) => opId(op) === id)
    )
      return
    this.journal.set(id, {
      command: structuredClone(command),
      enqueuedAt: this.clock.now(),
      event,
    })
    this.touch()
    this.schedulePublish()
  }

  flush(): Promise<void> {
    if (this.abandoned) return this.writing ?? Promise.resolve()
    if (this.writing) return this.writing
    this.cancelPublicationTimer()
    this.dropExpiredRetries(this.clock.now())
    if (!this.journal.size) return Promise.resolve()
    const generation = this.generation
    const writing = detached
      .runInAsyncScope(async () => {
        let batch = [...this.journal.values()]
        while (batch.length && !this.abandoned) {
          try {
            const result = await this.adapter.commit(
              batch.map((p) => p.command),
              this.snapshot,
            )
            if (generation !== this.generation) return
            this.reconcile(result)
            if (!result.authoritative)
              throw new Error('limits-unverifiable-commit')
            for (const pending of batch) {
              const outcome = result.outcomes.find(
                (o) => opId(o) === opId(pending.command),
              )
              if (!outcome) throw new Error('limits-missing-acknowledgement')
              this.settle(pending, outcome)
            }
            this.retryAt = this.retryDelay = undefined
            this.warnedPublicationFailure = false
          } catch (error) {
            if (generation !== this.generation) return
            if (limitsEnvelopeAbandonReason(error)) {
              this.fail(error)
              return
            }
            if (
              error instanceof LimitsPersistenceRefusal &&
              error.code === 'pool-not-ready'
            ) {
              for (const pending of batch)
                this.settle(pending, {
                  ...pending.command,
                  status: 'rejected',
                  reason: 'pool-not-ready',
                })
            } else {
              this.fail(error)
              this.retryPublication(batch)
              break
            }
          }
          const remaining = [...this.journal.values()]
          const lastControl = remaining.findLastIndex(
            (p) => p.command.type !== 'mark',
          )
          // Marks arriving while adapter.commit() runs retain their own debounce.
          // Only a later control needs earlier marks in its acknowledgement.
          batch = remaining.slice(0, lastControl + 1)
        }
      })
      .finally(() => {
        if (this.writing !== writing) return
        this.writing = undefined
        this.schedulePublish()
        if (this.degradedAgreement) this.armReload()
      })
    this.writing = writing
    return writing
  }

  settle(pending: Pending, outcome: LimitsPersistenceOutcome): void {
    const command = pending.command
    const id = opId(command)
    this.journal.delete(id)
    this.failed.delete(id)
    if (outcome.status === 'rejected') {
      this.fail(new Error(outcome.reason ?? 'limits-command-rejected'))
      if (command.type === 'access' && this.restrictive(command.state)) {
        this.restrictions.set(id, { command, revision: this.snapshot.revision })
        // Recovery rejects pre-barrier observations. Restrictive access alone
        // can be resubmitted at that barrier without granting availability.
        // Repeated competing recoveries must not keep a dispatch waiting forever;
        // after three retries, keep the account blocked and agreement degraded
        // instead of retrying again.
        if (
          outcome.reason === 'below-watermark' &&
          command.baseRevision < this.snapshot.lowWatermark &&
          (pending.recoveryRetries ?? 0) < 3
        ) {
          this.journal.set(id, {
            ...pending,
            recoveryRetries: (pending.recoveryRetries ?? 0) + 1,
            command: { ...command, baseRevision: this.snapshot.revision },
          })
        }
      }
      for (const listener of this.listeners) {
        try {
          listener.onRejected?.(command, outcome)
        } catch {
          /* Observers cannot change settlement. */
        }
      }
    } else if (
      outcome.revision !== undefined &&
      (command.type === 'mark' || pending.event === 'success')
    ) {
      for (const listener of this.listeners) {
        try {
          listener.onEvent?.({
            type: command.type === 'mark' ? 'mark' : 'success',
            command,
            revision: outcome.revision,
          })
        } catch {
          /* Observers cannot change settlement. */
        }
      }
    }
  }

  async beforeDispatch(binding: IdentityBinding): Promise<LimitsDispatchView> {
    if (this.abandoned) return { snapshot: this.provisional(), blocked: false }
    this.touch()
    const controls = () =>
      [...this.journal.values()].some(
        (p) =>
          p.command.type !== 'mark' &&
          sameAccount(p.command.binding.account, binding.account),
      )
    if (controls()) await Promise.race([this.flush(), this.abandonment])
    if (this.dirty || this.clock.now() - this.lastReloadAt >= RELOAD_MS)
      await Promise.race([this.reload(), this.abandonment])
    if (this.abandoned) return { snapshot: this.provisional(), blocked: false }
    const current = (this.recoveryView?.bindings ?? this.bindings).find((b) =>
      sameAccount(b.account, binding.account),
    )
    const snapshot = this.provisional()
    return {
      snapshot,
      blocked:
        controls() ||
        !current ||
        !isIdentityCompatible(current, binding) ||
        [...this.restrictions.values()].some((r) =>
          sameAccount(r.command.binding.account, binding.account),
        ) ||
        [...this.snapshot.access, ...snapshot.access].some(
          (a) =>
            sameAccount(a.account, binding.account) &&
            this.restrictive(a.state),
        ),
    }
  }

  async stop(): Promise<void> {
    this.live = false
    this.cancelTimers()
    this.unsubscribe?.()
    this.unsubscribe = undefined
    const generation = this.generation
    const writing = this.writing
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        (async () => {
          await writing
          if (generation !== this.generation) return
          // Marks queued behind an in-flight write still need one final batch.
          if (
            !writing ||
            [...this.journal.keys()].some((id) => !this.failed.has(id))
          )
            await this.flush()
          if (generation === this.generation) await this.reading
        })(),
        new Promise<void>((resolve) => {
          // Use a real deadline even if the publication clock is paused.
          timer = setTimeout(() => {
            // Do not let a late read or write settle commands on a new owner.
            this.generation++
            this.reading = this.writing = undefined
            resolve()
          }, SHUTDOWN_DRAIN_MS)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }
}

/** Shared owners use one journal/listener; a last-owner replacement waits for handoff. */
export async function acquireLimitsRegistry(
  options: LimitsRegistryOptions,
): Promise<LimitsRegistry> {
  const registry = schemaRegistry()
  let runtime = registry.namespaces.get(options.adapter.namespace)
  if (!runtime) {
    runtime = new Runtime(options)
    registry.namespaces.set(options.adapter.namespace, runtime)
  }
  const state = runtime
  const listener: Listener = {
    onAbandon: options.onAbandon,
    onEvent: options.onEvent,
    onRejected: options.onRejected,
  }
  // Reserve the owner synchronously so concurrent acquisitions cannot start two listeners.
  const first = state.owners++ === 0
  state.listeners.add(listener)
  if (first)
    state.handoff = state.handoff
      .catch(() => {})
      .then(() => state.start(options.adapter))
  try {
    await state.handoff
  } catch (error) {
    state.listeners.delete(listener)
    state.owners--
    state.live = false
    state.cancelTimers()
    throw error
  }
  let disposal: Promise<void> | undefined
  const active = () => {
    if (disposal) throw new Error('limits-registry-disposed')
  }
  return {
    get abandoned() {
      return state.abandoned
    },
    get snapshot() {
      active()
      return state.provisional()
    },
    get lastReloadAt() {
      return state.lastReloadAt
    },
    get degradedAgreement() {
      return state.degradedAgreement
    },
    get lastFailure() {
      return state.lastFailure
    },
    get pendingCommands() {
      return state.journal.size
    },
    activity: state.activity,
    observe(binding) {
      active()
      return {
        binding: structuredClone(binding),
        baseRevision: state.snapshot.revision,
      }
    },
    enqueue(command, event) {
      active()
      state.enqueue(command, event)
    },
    beforeDispatch(binding) {
      active()
      return state.beforeDispatch(binding)
    },
    flush() {
      active()
      return state.flush()
    },
    reload() {
      active()
      return state.reload()
    },
    dispose() {
      if (disposal) return disposal
      state.owners--
      if (!state.owners) {
        state.handoff = state.handoff
          .then(() => state.stop())
          .finally(() => state.listeners.delete(listener))
      } else {
        state.listeners.delete(listener)
      }
      disposal = state.handoff
      return disposal
    },
  }
}
