import { channel } from 'node:diagnostics_channel'
import {
  type ClaustrumClient,
  ClaustrumCredentialError,
  type ClaustrumReporterSource,
  type EnrollmentTokenFile,
  type ScopedInventoryRow,
} from '@cortexkit/claustrum-client'
import { createLogger } from '../logger/index.js'
import {
  accountIdentityMatches,
  type SameAccount,
} from '../util/account-identity.js'
import { combineAbortSignals } from '../util/any-signal.js'
import {
  type ClaustrumTransportCallbacks,
  ClaustrumUnreachableError,
  classifyVaultFailure,
  isPassingRefusal,
  notifyVaultTransport,
} from './availability.js'
import { readClaustrumEnrollmentToken } from './enrollment.js'
import { ClaustrumConsumerError, type ClaustrumLogger } from './errors.js'
import { connectVaultHost, hasVaultHost, isVaultHostClient } from './host.js'
import { CUSTODY_PLACEHOLDER_PREFIX } from './host-slot.js'
import type { InsulaUsageTransport } from './insula.js'
import { inventoryDecodeFailures } from './inventory-diagnostics.js'
import { drainShutdown, shutdownWarning } from './shutdown.js'
import {
  type ClaustrumUsageReading,
  type ClaustrumUsageReceipt,
  type ClaustrumUsageReportState,
  ScopedUsageReporter,
  type ScopedUsageSource,
} from './usage.js'
import {
  ScopedRosterWatch,
  type ScopedWatchSource,
  type WatchMode,
} from './watch.js'

// The vault may add auth methods; unknown values are refused by the classifier.
type ScopedRow = Omit<ScopedInventoryRow, 'authMethod' | 'condition'> & {
  readonly authMethod?: string
  readonly condition?: { readonly reason: string; readonly sinceMs: number }
  readonly incarnation?: string
}

type ScopedInventory = Omit<
  Awaited<ReturnType<ClaustrumClient['listScoped']>>,
  'rows'
> & { readonly rows: readonly ScopedRow[] }

/**
 * claustrum-client adds watchScoped in 0.12.0 and reportUsageScoped in 0.14.0.
 * Older clients keep polling and simply do not send reply quota readings.
 * The optional login condition methods match 0.21.0 without requiring it.
 */
export type ClaustrumScopedClient = Pick<
  ClaustrumClient,
  'getScoped' | 'reportAuthFailureScoped' | 'close'
> & {
  listScoped(enrollmentToken?: string): Promise<ScopedInventory>
  reportCondition?(input: {
    credentialId: string
    recordVersion: number
    reason: string
    providerStatus: number
    actionUrl?: string
    enrollmentToken?: string
  }): Promise<void>
  clearCondition?(input: {
    credentialId: string
    recordVersion: number
    enrollmentToken?: string
  }): Promise<boolean>
  insula?: InsulaUsageTransport
} & ScopedWatchSource &
  ScopedUsageSource

/** The two credential types a plugin's family can hold; routing differs by type. */
export type VaultCredentialType = 'oauth' | 'api_key'

export type VaultConditionReason =
  | 'provider_verification_required'
  | 'provider_ineligible'
  /**
   * The provider suspended the account (for example, Google's `TOS_VIOLATION`).
   * Requires status 403; `actionUrl` is never sent.
   */
  | 'provider_suspended'

export type VaultConditionOutcome =
  | 'reported'
  | 'skipped'
  | 'unsupported'
  | 'failed'

/**
 * Which vault rows belong to this plugin. `refreshAdapter` classifies an OAuth
 * row by the protocol it speaks; `category` is the grant that authorizes this
 * consumer to read it. Static API keys carry no refresh adapter, so they are
 * admitted only when `apiKeys` is set. If a row declares an auth method, it
 * must agree with the credential type.
 */
export interface ClaustrumFamily {
  refreshAdapter: string
  category: string
  apiKeys?: boolean
}

/** Non-secret classification facts, including rows decoded by older clients. */
export interface VaultRowFacts {
  readonly credentialId: string
  /** Internal serving type derived from `authMethod`, not the id's type hint. */
  readonly credentialType: VaultCredentialType
  readonly authMethod?: string
  readonly refreshAdapter?: string
  readonly providerIds?: readonly string[]
  readonly categories: readonly string[]
  /**
   * The person signed in on this record, when the vault knows it (one
   * ChatGPT Business workspace can hold several people's seats). Absent means
   * not known yet, never "the same person as another record".
   */
  readonly personId?: string
}

/** A policy that partitions one category without requiring one OAuth adapter. */
export interface ClassifyingClaustrumFamily<Code extends string> {
  category: string
  refusalCodes: readonly Code[]
  classify(
    row: VaultRowFacts,
  ):
    | { kind: 'not-mine' }
    | { kind: 'mine'; member: string }
    | { kind: 'refused'; code: Code }
}

export type ClaustrumFamilyInput =
  | ClaustrumFamily
  | ClassifyingClaustrumFamily<string>

/** One vault credential this consumer may serve. Never carries bearer material. */
export interface VaultCredential {
  readonly credentialId: string
  readonly credentialType: VaultCredentialType
  readonly member?: string
  /**
   * The provider account the credential logs into, when the vault's adapter
   * claims one. Absent means the adapter makes no claim, not a mismatch.
   */
  readonly accountIdentity?: string
  /**
   * The person signed in on this record, when the vault knows it. Several
   * people's seats can share one `accountIdentity` (a ChatGPT Business
   * workspace). Absent means not known yet, never "the same person"; the vault
   * learns it the next time it reads the record's token, and rows served from
   * another computer's vault never carry it.
   */
  readonly personId?: string
  readonly state: string
  readonly email?: string
  readonly orgName?: string
  readonly condition?: {
    readonly reason: VaultConditionReason
    readonly sinceMs: number
  }
}

/**
 * Why a listed vault record could not be used. A closed set of fixed codes, so
 * a log line or a roster file that carries one never echoes vault data.
 */
export type SkippedVaultReason =
  | 'empty credential id'
  | 'duplicate credential id'
  | 'blank account identity'
  | 'empty state'

/**
 * A vault record this consumer could not use. `credentialId` is absent when
 * the record's id itself was unusable, so nothing can say which account the
 * record was.
 */
export interface SkippedVaultRecord {
  readonly credentialId?: string
  readonly member?: string
  readonly reason: SkippedVaultReason
}

/**
 * One grant this consumer's enrollment holds, as the vault's list reply names
 * it: for example `{ selectorKind: 'category', selector: 'openai-native',
 * operation: 'read' }`. `selectorKind` is `exact` (the selector is a credential
 * id) or `category` (a bare category name); both open strings.
 */
export interface VaultGrantTuple {
  readonly selectorKind: string
  readonly selector: string
  readonly operation: string
}

/**
 * What this consumer is granted, independent of what those grants currently
 * reach. It is what tells two empty listings apart: no rows with `grants === 0`
 * means no grant at all (the fix is `ck auth grant`), while no rows with
 * `grants > 0` means a grant that reaches no credential, usually logins that
 * lack the category (`ck auth reclassify --from-registry`); `tuples` names the
 * selector that matched nothing. Never written to the roster file.
 */
export interface VaultGrantReach {
  /** How many grants the consumer holds, deposit grants excluded. */
  readonly grants: number
  readonly tuples: readonly VaultGrantTuple[]
}

/**
 * The grant fields of `listScoped`'s reply. claustrum-client 0.10.0 decodes
 * them (and refuses malformed values); older clients, and any client talking
 * to a vault too old to send them, leave them undefined.
 */
interface ListedGrantReach {
  readonly grants?: number
  readonly grantTuples?: readonly VaultGrantTuple[]
}

export interface VaultInventory {
  /**
   * The vault's change cursor: a digest over exactly what this consumer can see
   * (ids, grants, state, identity), never over record versions, so a routine
   * token refresh does not move it. Only equality is meaningful.
   */
  readonly view: string
  readonly credentials: readonly VaultCredential[]
  readonly skipped: readonly SkippedVaultRecord[]
  /** Rows rejected by the client decoder; used in memory, never persisted. */
  readonly undecodableCredentialIds?: readonly string[]
  /**
   * Refused rows and their codes, never classifier errors. Category families
   * omit this field if no rows were refused and use only `unknown-auth-method`.
   * Classifying families can also use declared policy codes, `unmapped` and
   * `unclassified`.
   */
  readonly refused?: readonly { credentialId?: string; code: string }[]
  /** Classifying families only: rows outside this family's responsibility. */
  readonly notMine?: number
  /**
   * The consumer's grants, as the vault's list reply named them. Undefined means unknown
   * (the vault or client predates the fields), never zero grants.
   */
  readonly grantReach?: VaultGrantReach
}

export interface ClaustrumScopedIdentity {
  readonly credentialId: string
  readonly credentialType: VaultCredentialType
  readonly accountIdentity?: string
}

export interface ClaustrumScopedAuthorizeOptions {
  /**
   * Set false for background work (keep-warm, quota, priming). On a transient
   * vault `refresh_failed` answer, refuse immediately instead of serving a
   * usable kept receipt or retrying within the vault receipt wait budget.
   * The same applies while the vault that holds the login is away, but then the
   * kept receipt stays for the next send.
   * Does not change handling of an unreachable vault.
   */
  refreshRetry?: boolean
}

/**
 * Where a receipt's `accountIdentity` came from: the vault asserted it in the
 * served reply, the plugin's `parseIdentity` read it from the served token, or
 * neither did and it is only the roster's expectation (`none`: no identity at
 * all).
 */
export type AccountIdentitySource = 'asserted' | 'parsed' | 'expected' | 'none'

/**
 * A receipt: what the vault served for one physical send. Each attempt gets
 * its own. It records the exact record version served, because a 401 for
 * this send is reported to the vault against that version.
 */
export interface ClaustrumScopedAttempt {
  readonly credentialId: string
  readonly credentialType: VaultCredentialType
  /**
   * The account this receipt is bound to: the vault's assertion, else the
   * plugin's parse of the token, else the roster's expectation. Check
   * `accountIdentitySource` before treating it as proof.
   */
  readonly accountIdentity?: string
  readonly accountIdentitySource: AccountIdentitySource
  /** The account the roster row named when this receipt was requested. */
  readonly expectedAccountIdentity?: string
  /** The credential id the vault itself put in the served reply, if any. */
  readonly assertedCredentialId?: string
  /**
   * The account the vault itself put in the served reply, if any. Never filled
   * in from the roster or from a token parse.
   */
  readonly assertedAccountIdentity?: string
  /**
   * The person the vault itself put in the served reply, if any (one seat of
   * a shared workspace account). Never filled in from the roster or a token
   * parse, and never compared by the served-identity checks, which compare
   * the account. Used to match insula readings under per-person grouping.
   */
  readonly assertedPersonId?: string
  /** The person on this served receipt, for matching reply usage. */
  readonly personId?: string
  /**
   * The non-secret Google Cloud project id the vault served in get_scoped for
   * this attempt, if any. Never filled in from list_scoped, the roster or a
   * token parse. A project change in the vault takes effect on the next send.
   */
  readonly projectId?: string
  /**
   * What the vault's list said about this credential when the receipt was
   * served, for spending records. Neither member is a secret. It comes from the
   * newest list this process held in memory when it asked for the receipt, and
   * only if that row describes the record that was served. So it is absent
   * before the first list, when that list has no single row for the credential,
   * and when another sign-in has taken the credential's id. It never changes
   * afterwards: a kept receipt repeats what it was first served with.
   */
  readonly rowFacts?: Pick<VaultRowFacts, 'providerIds' | 'authMethod'>
  /**
   * Kept in memory only and hidden from JSON.stringify and object spreads, so
   * logging a receipt never leaks it. Authorize again for every dispatch and retry.
   */
  readonly accessToken: string
  readonly recordVersion: number
  readonly expiresAtMs: number | null
  /**
   * True when this receipt was not freshly served but is the last token kept
   * from an earlier read, used because the vault was unreachable or answered
   * with a transient `refresh_failed`, or because the vault that holds the login
   * was away. A 401 with such a receipt must not be retried or reported to the
   * vault.
   */
  readonly fromKeptReceipt?: true
}

export interface KeptReceiptState {
  readonly active: boolean
  readonly since: number | null
}

interface KeptReceipt {
  readonly attempt: ClaustrumScopedAttempt
  readonly routeId: string
  since: number | null
  /**
   * A listing showed a possible replacement for this OAuth login. The
   * receipt can still serve during an outage, but not after a refresh refusal.
   */
  superseded: boolean
}

/** How a receipt was read. Copies of one receipt share it. */
interface ReceiptProvenance {
  readonly token: string
  /** How many listings custody had applied when the read was sent. */
  readonly listing: number
  readonly incarnation?: string
}

interface ListedVersion {
  readonly recordVersion: number
  readonly listing: number
  readonly enrollment?: number
  readonly accountIdentity?: string
  readonly incarnation?: string
}

/** The last listing the vault answered. */
interface AppliedListing {
  readonly listing: number
  readonly token: string
  /** The rows as listed, whether or not this family can use them. */
  readonly rows: readonly ScopedRow[]
  /** Absent when an undecodable row could be any credential. */
  readonly inventory?: VaultInventory
}

interface VaultOutage {
  readonly since: number
  readonly error: ClaustrumUnreachableError
  restUntil: number
}

interface RefreshRetry {
  readonly identity: ClaustrumScopedIdentity
  readonly token: string
  readonly controller: AbortController
  readonly result: Promise<ClaustrumScopedAttempt>
  waiters: number
}

class VaultReceiptDeadlineError extends ClaustrumUnreachableError {}

export interface ClaustrumRosterWatchOptions {
  /**
   * Run the host's own discovery (`custody.discover()`, then its roster
   * commit). Called with the newest notice's view when that view differs from
   * the last discovered one, when a notice shows a sequence gap or a new
   * epoch, and on the first notice of a watch re-opened after a close (the
   * time between two watches was not observed). One call runs at a time;
   * notices that arrive meanwhile earn at most one more call, which runs only
   * if the view still differs. A rejection goes to `onError`.
   */
  onView: (view: string) => unknown
  /**
   * The view of the roster the host last committed. Defaults to the view of
   * the last successful `custody.discover()` (outage probes excluded). Pass it
   * when the host can commit a roster it did not list itself (a peer process
   * held the discovery lease) or can fail after listing.
   */
  view?: () => string | undefined
  /**
   * Called whenever the mode changes. The watch starts in `polling`. Keep the
   * host's own list timer at its usual pace unless the mode is `watching`.
   */
  onMode?: (mode: WatchMode) => void
  /**
   * The vault refused the watch, and its confirming `list_scoped` read it with
   * this error (a revoked enrollment answers `not_found`). Custody has already
   * applied it as it applies a refused discovery (`listFailed`: every kept
   * receipt is dropped); handle it as the host handles that refusal.
   */
  onRefused?: (error: unknown) => void
  /** A failed `onView`, or a watch that could not be opened. */
  onError?: (error: unknown) => void
}

/** A vault watch held by a custody; see `ClaustrumScopedCustody.watchRoster`. */
export interface ClaustrumRosterWatch {
  /** How the host currently learns about changes. */
  readonly mode: WatchMode
  /** Stop the watch and its timers. Safe to call more than once. */
  close(): void
}

/** Reads the provider identity a served token executes under, when the plugin can tell. */
export type IdentityParser = (accessToken: string) => string | undefined

/** Only a new version of the same account may replace an in-flight 401. */
export function isScopedCredentialRotation(
  served: ClaustrumScopedAttempt,
  current: ClaustrumScopedAttempt | undefined,
  sameAccount?: SameAccount,
): current is ClaustrumScopedAttempt {
  return (
    current !== undefined &&
    !current.fromKeptReceipt &&
    !served.fromKeptReceipt &&
    scopedRetryReason(served, current, sameAccount) === 'rotated'
  )
}

/** Why a scoped 401 did or did not retry. Never carries credential material. */
export type ScopedRetryReason =
  | 'rotated'
  | 'reauthorize-failed'
  | 'credential-changed'
  | 'account-changed'
  | 'version-unchanged'

function scopedRetryReason(
  served: ClaustrumScopedAttempt,
  current: ClaustrumScopedAttempt | undefined,
  sameAccount?: SameAccount,
): ScopedRetryReason {
  if (current === undefined) return 'reauthorize-failed'
  if (current.credentialId !== served.credentialId) return 'credential-changed'
  if (
    !accountIdentityMatches(
      served.accountIdentity,
      current.accountIdentity,
      sameAccount,
    )
  )
    return 'account-changed'
  if (current.recordVersion === served.recordVersion) return 'version-unchanged'
  return 'rotated'
}

const defaultLogger = createLogger('claustrum')

function checkedEnrollmentToken(value: EnrollmentTokenFile): string {
  if (
    !/^[0-9a-f]{64}$/.test(value.token) ||
    !Number.isSafeInteger(value.token_generation) ||
    value.token_generation < 1
  ) {
    throw new ClaustrumConsumerError(
      'invalid-token',
      'Invalid Claustrum enrollment token',
    )
  }
  return value.token
}
// Opt-in diagnostics let tests retain wait phases without logging each vault read.
const phaseDiagnostics = channel('common-auth.claustrum.phases')

/**
 * Decide whether a request that got a 401 should retry with the freshly
 * re-authorized receipt, and log the decision. The vault can refresh a
 * credential between the send and the 401; the log line lets that refresh be
 * matched against the consumer's retry. `site` names the kind of request.
 */
export function decideScopedRetryAfter401(
  site: string,
  served: ClaustrumScopedAttempt,
  current: ClaustrumScopedAttempt | undefined,
  logger: ClaustrumLogger = defaultLogger,
  sameAccount?: SameAccount,
): current is ClaustrumScopedAttempt {
  const fresh =
    current !== undefined && !current.fromKeptReceipt && !served.fromKeptReceipt
  const reason = scopedRetryReason(
    served,
    current,
    fresh ? sameAccount : undefined,
  )
  const retry = fresh && reason === 'rotated'
  logger.debug('scoped 401 re-authorized', {
    site,
    credentialId: served.credentialId,
    servedVersion: served.recordVersion,
    currentVersion: current?.recordVersion ?? null,
    retry,
    reason,
  })
  return retry
}

/**
 * How long a served OAuth token must stay valid after the vault hands it out,
 * so it cannot expire while a long request is still using it.
 */
export const SERVING_MARGIN_MS = 300_000

/** A kept receipt needs a minute of headroom, not the vault's refresh demand. */
export const KEPT_RECEIPT_MARGIN_MS = 60_000

/** Maximum request-path wait for a vault read without a usable kept receipt. */
export const VAULT_RECEIPT_WAIT_MS = 10_000

/** Longest wait for the listing that confirms a kept receipt before it serves. */
const KEPT_RECEIPT_LISTING_WAIT_MS = 2_000

/**
 * The vault has only a reference to the login, and the vault that holds it is
 * off or receives it now. This says nothing about the login itself.
 */
const HOME_AWAY_CODES: ReadonlySet<string> = new Set([
  'home_unreachable',
  'home_unavailable',
  'credential_moving',
])

const RETRYABLE_REFRESH_CODES: ReadonlySet<string> = new Set([
  'refresh_failed',
  ...HOME_AWAY_CODES,
])

function isRetryableRefreshFailure(
  error: unknown,
): error is ClaustrumCredentialError {
  return (
    error instanceof ClaustrumCredentialError &&
    error.class === 'transient' &&
    RETRYABLE_REFRESH_CODES.has(error.code)
  )
}

function isHomeAway(error: unknown): boolean {
  return isRetryableRefreshFailure(error) && HOME_AWAY_CODES.has(error.code)
}

/** A vault answer that refuses the caller, rather than a passing vault problem. */
function isDefiniteRefusal(error: unknown): boolean {
  return (
    error instanceof ClaustrumCredentialError &&
    error.class !== 'transient' &&
    classifyVaultFailure(error) !== 'unreachable'
  )
}

/** Only the first minute of each observed outage earns a request-path wait. */
export const VAULT_YOUNG_OUTAGE_MS = 60_000
/**
 * After a failed outage attempt, cold reads fail at once for this long, so a
 * vault that stays down costs turns no wait. Any vault answer ends it early.
 */
const VAULT_OUTAGE_REST_MS = 30_000

function invalidMaterial(): ClaustrumConsumerError {
  return new ClaustrumConsumerError(
    'invalid-material',
    'Claustrum returned invalid credential material',
  )
}

function accessTokenFromMaterial(material: string): string {
  let access = material.trim()
  if (access.startsWith('{')) {
    let parsed: unknown
    try {
      parsed = JSON.parse(access)
    } catch {
      throw invalidMaterial()
    }
    if (!parsed || typeof parsed !== 'object') throw invalidMaterial()
    const record = parsed as Record<string, unknown>
    const value = record.access_token ?? record.access
    access = typeof value === 'string' ? value : ''
  }
  // A header-safe token only: control characters could split the request,
  // and the custody placeholder must never be sent as a credential.
  if (
    !/^[\x21-\x7e]+$/.test(access) ||
    access.startsWith(CUSTODY_PLACEHOLDER_PREFIX)
  ) {
    throw invalidMaterial()
  }
  return access
}

type ClassifiedCredential =
  | { kind: 'not-mine' }
  | { kind: 'mine'; type: VaultCredentialType; member?: string }
  | { kind: 'refused'; code: string }

function credentialTypeOf(
  row: ScopedRow,
  family: ClaustrumFamilyInput,
): ClassifiedCredential {
  const notMine = { kind: 'not-mine' } as const
  if (!row.operations.includes('read')) return notMine
  if (!row.categories.includes(family.category)) return notMine
  if ('classify' in family) {
    const metadata = rowFactsOf(row)
    let type: VaultCredentialType
    // The id's type is only a hint; the vault's auth method determines serving.
    switch (metadata.authMethod) {
      case 'apikey':
        type = 'api_key'
        break
      case 'chatgpt':
      case 'antigravity':
      case 'oauth':
        type = 'oauth'
        break
      default:
        return { kind: 'refused', code: 'unknown-auth-method' }
    }
    const personId = personIdOf(row)
    const facts: VaultRowFacts = {
      credentialId: row.id,
      credentialType: type,
      categories: row.categories,
      refreshAdapter: row.refreshAdapter,
      ...metadata,
      ...(personId !== undefined && { personId }),
    }
    if (facts.providerIds === undefined)
      return { kind: 'refused', code: 'unmapped' }
    try {
      const result = family.classify(facts)
      if (result.kind === 'not-mine') return notMine
      if (result.kind === 'mine' && typeof result.member === 'string')
        return { kind: 'mine', type, member: result.member }
      if (
        result.kind === 'refused' &&
        typeof result.code === 'string' &&
        /^[a-z][a-z0-9-]{0,31}$/.test(result.code) &&
        !result.code.includes('\n') &&
        family.refusalCodes.includes(result.code)
      )
        return { kind: 'refused', code: result.code }
    } catch {
      // A classifier error may contain vault data; expose only a fixed code.
    }
    return { kind: 'refused', code: 'unclassified' }
  }
  const type = row.credentialType
  if (type === 'oauth') {
    if (row.refreshAdapter !== family.refreshAdapter) return notMine
  } else if (type === 'api_key') {
    if (!family.apiKeys || row.refreshAdapter !== undefined) return notMine
  } else {
    return notMine
  }
  const { authMethod } = rowFactsOf(row, { includeProviderIds: false })
  // Older vaults omit the method. If present, it must match the serving type.
  if (authMethod !== undefined) {
    const matchesType =
      type === 'oauth'
        ? authMethod === 'chatgpt' ||
          authMethod === 'antigravity' ||
          authMethod === 'oauth'
        : authMethod === 'apikey'
    if (!matchesType) return { kind: 'refused', code: 'unknown-auth-method' }
  }
  return { kind: 'mine', type }
}

/** Structural access keeps the public facts independent of client declarations. */
function rowFactsOf(
  row: { readonly id: string },
  { includeProviderIds = true } = {},
): Pick<VaultRowFacts, 'providerIds' | 'authMethod'> {
  const metadata = row as {
    readonly providerIds?: readonly string[]
    readonly authMethod?: string
  }
  return {
    providerIds: includeProviderIds ? metadata.providerIds : undefined,
    authMethod: metadata.authMethod,
  }
}

interface ListedRowFacts {
  readonly recordVersion: number
  readonly accountIdentity?: string
  readonly personId?: string
  readonly incarnation?: string
  readonly facts: ClaustrumScopedAttempt['rowFacts']
}

function knownIncarnation(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/**
 * A snapshot of what the one row listed for `credentialId` says, with the
 * record it said it about. Rows are read only when a receipt is requested, not
 * while listing, because discovery for a `ClaustrumFamily` must not depend on
 * `providerIds`. These facts only describe a send, so a row that cannot be
 * read leaves them out instead of failing it.
 */
function listedRowFacts(
  rows: readonly ScopedRow[],
  credentialId: string,
): ListedRowFacts | undefined {
  try {
    const [row, duplicate] = rows.filter(({ id }) => id === credentialId)
    // Two rows with one id may disagree, and nothing says which one applies.
    if (!row || duplicate) return undefined
    const { providerIds, authMethod } = rowFactsOf(row)
    // The vault client turns a missing provider list into an empty one, so an
    // empty list doesn't say anything.
    const facts = {
      ...(Array.isArray(providerIds) &&
        providerIds.length > 0 &&
        providerIds.every((id) => typeof id === 'string') && {
          providerIds: Object.freeze([...providerIds]),
        }),
      ...(typeof authMethod === 'string' && authMethod && { authMethod }),
    }
    return {
      recordVersion: row.recordVersion,
      accountIdentity: row.accountId?.trim() ? row.accountId : undefined,
      personId: personIdOf(row),
      incarnation: knownIncarnation(row.incarnation),
      facts: Object.keys(facts).length > 0 ? Object.freeze(facts) : undefined,
    }
  } catch {
    return undefined
  }
}

/**
 * The listed facts if they describe the record that was served. The vault can
 * put another sign-in under the same credential id, so the id alone proves
 * nothing. A token refresh raises the version without a new list; an older row
 * therefore still counts, but only for the same account and person. Anything
 * unclear leaves the facts out: a wrong sign-in in a spending record is worse
 * than none.
 */
function factsOfServedRecord(
  listed: ListedRowFacts | undefined,
  served: {
    readonly recordVersion: number
    readonly accountIdentity: string | undefined
    readonly personId: string | undefined
  },
  sameAccount: SameAccount | undefined,
): ClaustrumScopedAttempt['rowFacts'] {
  if (!listed?.facts || listed.recordVersion > served.recordVersion)
    return undefined
  const sameVersion = listed.recordVersion === served.recordVersion
  const { accountIdentity, personId } = listed
  // One version is one record, so there a missing name is no contradiction.
  if (accountIdentity === undefined || served.accountIdentity === undefined) {
    if (!sameVersion) return undefined
  } else {
    try {
      if (
        !accountIdentityMatches(
          accountIdentity,
          served.accountIdentity,
          sameAccount,
        )
      )
        return undefined
    } catch {
      return undefined
    }
  }
  if (personId !== served.personId) {
    const bothKnown = personId !== undefined && served.personId !== undefined
    if (bothKnown || !sameVersion) return undefined
  }
  return listed.facts
}

/**
 * The person a vault row or served reply names, or undefined when it names
 * none. Clients before 0.27.2 never decode one; a blank value is treated as
 * not known rather than as a person, since the vault never sends an empty
 * person id.
 */
function personIdOf(value: object): string | undefined {
  const personId = (value as { readonly personId?: unknown }).personId
  return typeof personId === 'string' && personId.trim() ? personId : undefined
}

function isVaultConditionReason(
  reason: unknown,
): reason is VaultConditionReason {
  return (
    reason === 'provider_verification_required' ||
    reason === 'provider_ineligible' ||
    reason === 'provider_suspended'
  )
}

function vaultConditionOf(row: ScopedRow): VaultCredential['condition'] {
  const condition = row.condition
  if (!condition) return undefined
  const { reason, sinceMs } = condition
  if (
    isVaultConditionReason(reason) &&
    Number.isSafeInteger(sinceMs) &&
    sinceMs > 0
  )
    return Object.freeze({ reason, sinceMs })
  return undefined
}

function httpsActionUrl(actionUrl: string | undefined): string | undefined {
  if (typeof actionUrl !== 'string') return undefined
  try {
    // Keep the original spelling so the vault can enforce its own link rules.
    if (new URL(actionUrl).protocol === 'https:') return actionUrl
  } catch {
    // An unparseable link does not invalidate the condition itself.
  }
  return undefined
}

/**
 * The grants named in the vault's list reply, or undefined when it names none.
 * Both fields must be present: a reply carrying only one of them is treated as
 * unknown rather than completed with a guess. claustrum-client already refuses
 * a malformed value, so nothing here validates it again.
 */
function grantReachOf(
  listed: ListedGrantReach & { readonly view: string },
): VaultGrantReach | undefined {
  const { grants, grantTuples } = listed
  if (grants === undefined || grantTuples === undefined) return undefined
  return Object.freeze({
    grants,
    tuples: Object.freeze(
      grantTuples.map(({ selectorKind, selector, operation }) =>
        Object.freeze({ selectorKind, selector, operation }),
      ),
    ),
  })
}

/**
 * Reads this consumer's vault credentials (list, fetch, 401 report), with the
 * enrollment token or the host's grant as authorization. Used by every host of a
 * plugin. While reachable, physical sends ask the vault or join a refresh retry.
 * An unreachable vault or a transient refresh failure can allow reuse of the
 * last validated receipt, in memory and bounded by its expiry. Outside host
 * authority the enrollment token is re-read per operation so revocation and
 * disconnect still take effect without a restart.
 */
export class ClaustrumScopedCustody {
  #client: ClaustrumScopedClient
  readonly #readToken: () => Promise<EnrollmentTokenFile>
  readonly #now: () => number
  readonly #family: ClaustrumFamilyInput
  readonly #parseIdentity?: IdentityParser
  readonly #sameAccount?: SameAccount
  readonly #requireAssertion: boolean
  readonly #logger: ClaustrumLogger
  readonly #transportCallbacks: ClaustrumTransportCallbacks
  readonly #provenance = new WeakMap<
    ClaustrumScopedAttempt,
    ReceiptProvenance
  >()
  readonly #reports = new WeakMap<ClaustrumScopedAttempt, Promise<void>>()
  readonly #conditionReports = new Map<string, Promise<VaultConditionOutcome>>()
  readonly #conditionClears = new Map<string, Promise<VaultConditionOutcome>>()
  #conditionsUnsupported = false
  #pendingConditionCalls = 0
  readonly #kept = new Map<string, KeptReceipt>()
  readonly #keptAttempts = new WeakMap<ClaustrumScopedAttempt, string>()
  /** The enrollment token of the last completed token read. */
  #enrollmentToken?: string
  #enrollmentGeneration = 0
  #listings = 0
  /** The newest version listed per credential, and the last listing to show it. */
  readonly #listedVersions = new Map<string, ListedVersion>()
  /** The latest listings of up to two distinct incarnations per credential. */
  readonly #listedIncarnations = new Map<string, readonly ListedVersion[]>()
  #lastListing?: AppliedListing
  /** One listing shared by the sends that must confirm a kept receipt. */
  #keptListing?: { readonly done: Promise<void>; readonly until: number }
  readonly #usage: ScopedUsageReporter
  readonly #usageServed = new Map<
    string,
    ClaustrumScopedIdentity & {
      readonly served: { readonly accountIdentity?: string; personId?: string }
    }
  >()
  readonly #setTimeout: typeof setTimeout
  readonly #clearTimeout: typeof clearTimeout
  #reachabilityGeneration = 0
  #outage?: VaultOutage
  #outageAttempt?: VaultOutage
  readonly #authorizing = new Set<AbortController>()
  readonly #refreshRetries = new Map<string, RefreshRetry>()
  #probeTimer?: ReturnType<typeof setTimeout>
  #probing = false
  #lastProbeAt = -Infinity
  #probeDelay = 2_000
  #closed = false
  /** The view of the last successful `discover()`, for `watchRoster`. */
  #discoveredView?: string
  readonly #discoveredConditions = new Map<
    string,
    NonNullable<VaultCredential['condition']>
  >()
  readonly #watches = new Set<{ restart(): void; stop(): void }>()
  readonly #shutdownWork = new Set<Promise<unknown>>()
  readonly #warnShutdown: (pendingOperations: number) => void
  #onDrainTimeout?: (pendingOperations: number) => void
  #disposing?: Promise<void>

  constructor(
    options: ClaustrumTransportCallbacks & {
      /** While hosted, only a client returned by connectVaultHost is accepted. */
      client?: ClaustrumScopedClient
      /** Enrollment-name prefix, required when using the default host client. */
      pluginId?: string
      family: ClaustrumFamilyInput
      tokenPath?: string
      readToken?: () => Promise<EnrollmentTokenFile>
      parseIdentity?: IdentityParser
      /** Synchronous and pure, with no I/O. Only compares unequal account identities on fresh authorization. */
      sameAccount?: SameAccount
      /**
       * Issue a receipt only when the vault's served reply itself names the
       * requested credential id and the roster's (known) account identity. For
       * providers whose tokens are opaque, where nothing else can prove which
       * account a token belongs to. Off by default: then an absent assertion is
       * no claim, and the receipt says where its identity came from.
       */
      requireAssertion?: boolean
      now?: () => number
      logger?: ClaustrumLogger
      setTimeoutImpl?: typeof setTimeout
      clearTimeoutImpl?: typeof clearTimeout
    },
  ) {
    if (hasVaultHost() && options.client && !isVaultHostClient(options.client))
      throw new ClaustrumUnreachableError()
    const tokenPath = options.tokenPath
    if (options.readToken) {
      this.#readToken = options.readToken
    } else if (tokenPath) {
      this.#readToken = () => readClaustrumEnrollmentToken(tokenPath)
    } else if (hasVaultHost()) {
      this.#readToken = async () => {
        throw new ClaustrumConsumerError(
          'not-enrolled',
          'Claustrum enrollment token path is required',
        )
      }
    } else {
      throw new ClaustrumConsumerError(
        'not-enrolled',
        'Claustrum enrollment token path is required',
      )
    }
    this.#client = options.client ?? connectVaultHost(options.pluginId)
    this.#family = options.family
    this.#parseIdentity = options.parseIdentity
    this.#sameAccount = options.sameAccount
    this.#requireAssertion = options.requireAssertion ?? false
    this.#now = options.now ?? Date.now
    this.#logger = options.logger ?? defaultLogger
    this.#transportCallbacks = {
      onTransportLost: options.onTransportLost,
      onReachable: options.onReachable,
      onFirstAnswer: options.onFirstAnswer,
    }
    this.#warnShutdown = shutdownWarning(this.#logger)
    this.#setTimeout = options.setTimeoutImpl ?? setTimeout
    this.#clearTimeout = options.clearTimeoutImpl ?? clearTimeout
    const currentClient = () => this.#client
    this.#usage = new ScopedUsageReporter({
      client: {
        // Queued readings follow a replacement without losing client capability checks.
        get reportUsageScoped() {
          const client = currentClient()
          return client.reportUsageScoped?.bind(client)
        },
      },
      binding: (id) => this.#usageServed.get(id)?.served,
      token: async () =>
        hasVaultHost() ? '' : checkedEnrollmentToken(await this.#readToken()),
      logger: this.#logger,
      setTimeout: this.#setTimeout,
      clearTimeout: this.#clearTimeout,
    })
  }

  /**
   * Replace the connection to the same vault without discarding receipts or
   * their enrollment tokens. Open roster watches restart on the new client;
   * their existing handles remain usable. Passing the current client does nothing.
   * Neither client is closed here: the caller closes the old one, and custody's
   * close()/dispose() still closes the client it holds at shutdown.
   * While hosted, next must come from connectVaultHost, as in the constructor.
   */
  replaceClient(next: ClaustrumScopedClient): void {
    this.#check()
    if (next === this.#client) return
    if (hasVaultHost() && !isVaultHostClient(next))
      throw new ClaustrumUnreachableError()
    this.#client = next
    this.#conditionsUnsupported = false
    for (const watch of this.#watches) watch.restart()
  }

  /** A watch losing its transport is the same outage as an unreachable read. */
  transportLost(error?: unknown): void {
    if (this.#closed || this.#outage) return
    const unreachable = new ClaustrumUnreachableError(
      error instanceof ClaustrumUnreachableError ? error.reason : undefined,
    )
    this.#outage = {
      since: this.#now(),
      error: unreachable,
      restUntil: -Infinity,
    }
    this.#logger.warn('serving kept vault receipt', { reason: 'unreachable' })
    this.#scheduleProbe()
    notifyVaultTransport(
      this.#logger,
      'onTransportLost',
      this.#transportCallbacks.onTransportLost,
      Object.freeze(
        unreachable.reason === undefined ? {} : { reason: unreachable.reason },
      ),
    )
  }

  /** Any vault answer ends transport fallback, even when it refuses access. */
  reachable(): void {
    if (this.#closed) return
    const firstAnswer = this.#reachabilityGeneration === 0
    this.#reachabilityGeneration++
    if (this.#outage) {
      this.#outage = undefined
      if (this.#probeTimer) this.#clearTimeout(this.#probeTimer)
      this.#probeTimer = undefined
      this.#probeDelay = 2_000
      for (const kept of this.#kept.values()) kept.since = null
      ;(this.#logger.info ?? defaultLogger.info)(
        'vault receipt serving resumed',
        { reason: 'reachable' },
      )
      notifyVaultTransport(
        this.#logger,
        'onReachable',
        this.#transportCallbacks.onReachable,
      )
    }
    if (firstAnswer)
      notifyVaultTransport(
        this.#logger,
        'onFirstAnswer',
        this.#transportCallbacks.onFirstAnswer,
      )
  }

  #transportLostIfCurrent(generation: number, error: unknown): void {
    // A vault answer after the call started is newer evidence of reachability.
    if (generation === this.#reachabilityGeneration) this.transportLost(error)
  }

  #scheduleProbe(): void {
    if (this.#closed || !this.#outage || this.#probeTimer || this.#probing)
      return
    this.#probeTimer = this.#setTimeout(() => {
      this.#probeTimer = undefined
      this.#probe(true)
    }, this.#probeDelay)
    this.#probeTimer.unref?.()
  }

  #probe(idle = false): void {
    if (this.#closed || !this.#outage || this.#probing) return
    if (this.#now() - this.#lastProbeAt < 1_000) {
      this.#scheduleProbe()
      return
    }
    this.#lastProbeAt = this.#now()
    this.#probing = true
    // Both triggers share list_scoped discovery, including its receipt-drop rules.
    // Sends never await discovery or let idle backoff delay the next send probe.
    // A probe commits no roster, so it is not the host's discovery and does
    // not move the view a roster watch compares notices against.
    void this.#list()
      .catch(() => {
        if (idle && this.#outage)
          this.#probeDelay = Math.min(this.#probeDelay * 2, 30_000)
      })
      .finally(() => {
        this.#probing = false
        this.#scheduleProbe()
      })
  }

  #check(signal?: AbortSignal): void {
    if (this.#closed)
      throw new ClaustrumConsumerError(
        'closed',
        'Claustrum scoped custody is closed',
      )
    signal?.throwIfAborted()
  }

  async #token(signal?: AbortSignal): Promise<string> {
    this.#check(signal)
    // The host ignores this empty argument; it never reaches a vault as a token.
    if (hasVaultHost()) return this.#useEnrollment('')
    if (phaseDiagnostics.hasSubscribers)
      phaseDiagnostics.publish({
        logger: this.#logger,
        phase: 'token read begin',
      })
    const pending = this.#readToken()
    this.#shutdownWork.add(pending)
    let value: EnrollmentTokenFile
    try {
      value = await pending
    } finally {
      this.#shutdownWork.delete(pending)
      if (phaseDiagnostics.hasSubscribers)
        phaseDiagnostics.publish({
          logger: this.#logger,
          phase: 'token read end',
        })
    }
    this.#check(signal)
    return this.#useEnrollment(checkedEnrollmentToken(value))
  }

  /** Drop every receipt that a different enrollment read, for all credentials. */
  #useEnrollment(token: string): string {
    if (token !== this.#enrollmentToken) {
      this.#enrollmentToken = token
      this.#enrollmentGeneration++
      this.#listedIncarnations.clear()
      for (const [id, { attempt }] of this.#kept)
        if (this.#provenance.get(attempt)?.token !== token) this.forget(id)
    }
    return token
  }

  /** Compare listed records with the kept receipts and with reads in flight. */
  #applyListedVersions(rows: readonly ScopedRow[], token: string): number {
    const listing = ++this.#listings
    const enrollment =
      token === this.#enrollmentToken ? this.#enrollmentGeneration : undefined
    for (const row of rows) {
      const { id, recordVersion, accountId } = row
      if (!Number.isSafeInteger(recordVersion)) continue
      const incarnation = knownIncarnation(row.incarnation)
      const listed: ListedVersion = {
        recordVersion,
        listing,
        enrollment,
        incarnation,
        accountIdentity:
          typeof accountId === 'string' && accountId.trim()
            ? accountId
            : undefined,
      }
      const previous = this.#listedVersions.get(id)
      // Listings can answer out of order; an older one must not hide a newer.
      if (!previous || recordVersion >= previous.recordVersion)
        this.#listedVersions.set(id, listed)
      if (incarnation !== undefined && enrollment !== undefined) {
        // A replacement may have a lower version. Remember the most recent
        // other incarnation even if a later listing repeats the original one.
        const other = this.#listedIncarnations
          .get(id)
          ?.find((row) => row.incarnation !== incarnation)
        this.#listedIncarnations.set(id, other ? [listed, other] : [listed])
      }
      const kept = this.#kept.get(id)
      if (!kept || !this.#supersedes(listed, kept.attempt)) continue
      // API keys are never refreshed, so a newer version is another key.
      if (kept.attempt.credentialType === 'api_key') this.forget(id)
      else {
        kept.superseded = true
        kept.since = null
      }
    }
    return listing
  }

  /**
   * Whether a listing that arrived after this read was sent shows a possible
   * replacement. A read sent after the listing is newer evidence.
   */
  #supersededDuringRead(attempt: ClaustrumScopedAttempt): boolean {
    const listed = this.#listedVersions.get(attempt.credentialId)
    const read = this.#provenance.get(attempt)
    if (!read) return false
    if (
      listed &&
      listed.listing > read.listing &&
      this.#supersedes(listed, attempt)
    )
      return true
    return (
      attempt.credentialType === 'oauth' &&
      read.token === this.#enrollmentToken &&
      read.incarnation !== undefined &&
      (this.#listedIncarnations
        .get(attempt.credentialId)
        ?.some(
          (candidate) =>
            candidate.listing > read.listing &&
            candidate.incarnation !== read.incarnation,
        ) ??
        false)
    )
  }

  #supersedes(listed: ListedVersion, attempt: ClaustrumScopedAttempt): boolean {
    const newer = listed.recordVersion > attempt.recordVersion
    const read = this.#provenance.get(attempt)
    if (
      attempt.credentialType !== 'oauth' ||
      listed.enrollment !== this.#enrollmentGeneration ||
      !read ||
      read.token !== this.#enrollmentToken ||
      read.incarnation === undefined ||
      listed.incarnation === undefined
    )
      return newer
    if (listed.incarnation !== read.incarnation) return true
    if (!newer || listed.accountIdentity === undefined) return newer
    try {
      return !accountIdentityMatches(
        attempt.accountIdentity,
        listed.accountIdentity,
        this.#sameAccount,
      )
    } catch {
      return newer
    }
  }

  /**
   * The newest listing answered after a send's vault read began (`since`), read
   * now if there is none. Undefined when no listing answers in time: a short
   * vault problem must not refuse a request that a kept receipt can serve. This
   * never commits a roster or counts as the host's discovery.
   */
  async #listingSince(
    since: number,
    token: string,
    deadline: number,
    signal: AbortSignal,
  ): Promise<AppliedListing | undefined> {
    const answered = () => {
      const last = this.#lastListing
      return last && last.listing > since && last.token === token
        ? last
        : undefined
    }
    const known = answered()
    const now = this.#now()
    if (known || now >= deadline) return known
    let shared = this.#keptListing
    if (!shared || now >= shared.until) {
      const settled = () => {
        if (this.#keptListing === started) this.#keptListing = undefined
      }
      const started = {
        done: this.#list(undefined, isDefiniteRefusal).then(settled, settled),
        until: now + KEPT_RECEIPT_LISTING_WAIT_MS,
      }
      this.#keptListing = started
      shared = started
    }
    const stop = new AbortController()
    const wait = combineAbortSignals([signal, stop.signal])
    try {
      await Promise.race([
        shared.done,
        this.#receiptBackoff(
          Math.min(shared.until, deadline) - now,
          wait.signal,
        ),
      ])
    } finally {
      stop.abort()
      wait.dispose()
    }
    this.#check(signal)
    return answered()
  }

  /**
   * Whether a listing shows that this receipt's credential is gone, unusable or
   * bound to another account: the changes that make the roster check drop it.
   * `sameAccount` decides whether two spellings name one account.
   */
  #departed(
    inventory: VaultInventory | undefined,
    attempt: ClaustrumScopedAttempt,
  ): boolean {
    if (!inventory) return false
    const { credentialId } = attempt
    const listed = inventory.credentials.find(
      (credential) => credential.credentialId === credentialId,
    )
    if (listed) {
      if (
        listed.state !== 'active' ||
        listed.credentialType !== attempt.credentialType
      )
        return true
      // A row that names no account makes no claim, so it is no mismatch.
      if (listed.accountIdentity === undefined) return false
      try {
        return !accountIdentityMatches(
          attempt.accountIdentity,
          listed.accountIdentity,
          this.#sameAccount,
        )
      } catch {
        // A failing plugin comparison proves no match, so nothing is served.
        return true
      }
    }
    // An unreadable record is unknown, not removed. One without a usable id
    // could be any credential.
    return !(
      inventory.undecodableCredentialIds?.includes(credentialId) ||
      inventory.skipped.some(
        (record) =>
          record.credentialId === undefined ||
          record.credentialId === credentialId,
      )
    )
  }

  async #call<T>(
    operation: () => Promise<T>,
    signal?: AbortSignal,
    receiptWait?: { deadline?: number },
  ): Promise<T> {
    this.#check(signal)
    const generation = this.#reachabilityGeneration
    const deadline = receiptWait?.deadline
    let result: T
    let removeAbortListener: (() => void) | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let timedOut: VaultReceiptDeadlineError | undefined
    try {
      const pending = operation()
      if (receiptWait) {
        // getScoped cannot be cancelled. Observe a late answer for reachability
        // only; the caller's race can no longer deliver its receipt.
        const lateAnswer = () => {
          if (timedOut || signal?.aborted) this.reachable()
        }
        void pending.then(lateAnswer, (error: unknown) => {
          if (classifyVaultFailure(error) === 'answered') lateAnswer()
        })
      }
      result =
        signal || deadline !== undefined
          ? await Promise.race([
              pending,
              new Promise<never>((_resolve, reject) => {
                if (deadline !== undefined) {
                  timer = this.#setTimeout(
                    () => {
                      if (signal?.aborted) return
                      timedOut = new VaultReceiptDeadlineError()
                      this.#transportLostIfCurrent(generation, timedOut)
                      reject(timedOut)
                    },
                    Math.max(0, deadline - this.#now()),
                  )
                  timer.unref?.()
                }
                if (signal) {
                  const abort = () => reject(signal.reason)
                  signal.addEventListener('abort', abort, { once: true })
                  removeAbortListener = () =>
                    signal.removeEventListener('abort', abort)
                  if (signal.aborted) abort()
                }
              }),
            ])
          : await pending
    } catch (error) {
      this.#check(signal)
      // The timer already considered whether to record a transport loss.
      if (timedOut) throw timedOut
      if (classifyVaultFailure(error) === 'unreachable') {
        this.#transportLostIfCurrent(generation, error)
        throw new ClaustrumUnreachableError(
          error instanceof ClaustrumUnreachableError ? error.reason : undefined,
        )
      }
      this.reachable()
      // Keep answered refusals (code, class and action), not raw errors whose
      // text may echo request parameters that include the enrollment token.
      if (error instanceof ClaustrumCredentialError) throw error
      throw new ClaustrumConsumerError(
        'unavailable',
        'Claustrum scoped operation failed',
      )
    } finally {
      if (timer !== undefined) this.#clearTimeout(timer)
      removeAbortListener?.()
    }
    this.#check(signal)
    this.reachable()
    return result
  }

  /**
   * List this consumer's credentials. A record that cannot be used is skipped
   * and warned about rather than failing the whole list, so one bad record
   * never hides every other account. Records outside the family are not
   * skipped records: they simply are not this consumer's.
   */
  async discover(signal?: AbortSignal): Promise<VaultInventory> {
    const inventory = await this.#list(signal)
    this.#discoveredView = inventory.view
    this.#discoveredConditions.clear()
    for (const { credentialId, condition } of inventory.credentials) {
      if (condition) this.#discoveredConditions.set(credentialId, condition)
    }
    return inventory
  }

  async #list(
    signal?: AbortSignal,
    /** Which listing failures drop every kept receipt. */
    dropsReceipts = (error: unknown) =>
      classifyVaultFailure(error) !== 'unreachable' && !isPassingRefusal(error),
  ): Promise<VaultInventory> {
    let inventory: Awaited<ReturnType<ClaustrumScopedClient['listScoped']>>
    let token: string
    try {
      token = await this.#token(signal)
    } catch (error) {
      if (!signal?.aborted) this.#dropAllReceipts()
      throw error
    }
    if (phaseDiagnostics.hasSubscribers)
      phaseDiagnostics.publish({
        logger: this.#logger,
        phase: 'list scoped begin',
      })
    try {
      inventory = await this.#call(() => this.#client.listScoped(token), signal)
    } catch (error) {
      // The call already handled reachability; only apply the receipt drop here.
      if (!signal?.aborted && dropsReceipts(error)) this.#dropAllReceipts()
      throw error
    } finally {
      if (phaseDiagnostics.hasSubscribers)
        phaseDiagnostics.publish({
          logger: this.#logger,
          phase: 'list scoped end',
        })
    }
    const listing = this.#applyListedVersions(inventory.rows, token)
    const { rows } = inventory
    this.#lastListing = { listing, token, rows }
    const decodeFailures = inventoryDecodeFailures(inventory)
    if (decodeFailures) {
      this.#logger.warn('undecodable vault rows', {
        count: decodeFailures.count,
      })
      // The vault answered, but an unidentified row could be any account.
      // Fail discovery outside the refusal handler to preserve the roster
      // and the receipts held in memory for outages.
      if (!decodeFailures.credentialIds)
        throw new ClaustrumConsumerError(
          'invalid-state',
          'Claustrum inventory contains an unidentified undecodable row',
        )
    }
    const skipped: SkippedVaultRecord[] = []
    const refused: { credentialId?: string; code: string }[] = []
    let notMine = 0
    const candidates: Array<{
      row: ScopedRow
      type: VaultCredentialType
      member?: string
    }> = []
    const counts = new Map<string, number>()
    for (const row of inventory.rows) {
      const classified = credentialTypeOf(row, this.#family)
      if (classified.kind === 'not-mine') {
        notMine++
        continue
      }
      if (classified.kind === 'refused') {
        refused.push({
          ...(row.id.trim() && { credentialId: row.id }),
          code: classified.code,
        })
        continue
      }
      candidates.push({
        row,
        type: classified.type,
        ...(classified.member !== undefined && { member: classified.member }),
      })
      counts.set(row.id, (counts.get(row.id) ?? 0) + 1)
    }
    const credentials: VaultCredential[] = []
    for (const { row, type, member } of candidates) {
      let reason: SkippedVaultReason | undefined
      if (!row.id.trim()) reason = 'empty credential id'
      else if ((counts.get(row.id) ?? 0) > 1) reason = 'duplicate credential id'
      else if (row.accountId !== undefined && !row.accountId.trim())
        reason = 'blank account identity'
      else if (!row.state.trim()) reason = 'empty state'
      if (reason) {
        skipped.push({
          ...(row.id.trim() && { credentialId: row.id }),
          ...(member !== undefined && { member }),
          reason,
        })
        continue
      }
      const condition = vaultConditionOf(row)
      const personId = personIdOf(row)
      credentials.push(
        Object.freeze({
          credentialId: row.id,
          credentialType: type,
          ...(member !== undefined && { member }),
          ...(row.accountId !== undefined && {
            accountIdentity: row.accountId,
          }),
          ...(personId !== undefined && { personId }),
          state: row.state,
          ...(row.email !== undefined && { email: row.email }),
          ...(row.orgName !== undefined && { orgName: row.orgName }),
          ...(condition && { condition }),
        }),
      )
    }
    for (const record of skipped)
      this.#logger.warn('skipped malformed vault record', record)
    const grantReach = grantReachOf(inventory)
    const classifying = 'classify' in this.#family
    const result: VaultInventory = {
      view: inventory.view,
      credentials: Object.freeze(credentials),
      skipped: Object.freeze(skipped),
      ...(decodeFailures?.credentialIds && {
        undecodableCredentialIds: Object.freeze(decodeFailures.credentialIds),
      }),
      ...((classifying || refused.length > 0) && {
        refused: Object.freeze(refused),
      }),
      ...(classifying && { notMine }),
      ...(grantReach && { grantReach }),
    }
    this.#lastListing = { listing, token, rows, inventory: result }
    return result
  }

  /**
   * Apply a failed account listing: an answer from the vault (a refusal such
   * as a revoked enrollment's `not_found`) drops every kept receipt, while an
   * unreachable vault and a refusal that passes by itself keep them. A vault
   * watch that ends with the same refusal calls this too, so both paths treat
   * it alike.
   */
  listFailed(error: unknown): void {
    if (classifyVaultFailure(error) === 'unreachable') this.transportLost(error)
    else {
      this.reachable()
      if (!isPassingRefusal(error)) this.#dropAllReceipts()
    }
  }

  /** Discard bearer material when a route is removed, declined or rebound. */
  forget(credentialId: string): void {
    this.#kept.delete(credentialId)
    this.#usageServed.delete(credentialId)
    this.#usage.forget(credentialId)
  }

  /**
   * After a refused or unreadable enrollment, no receipt may serve. A caller
   * that cancels says nothing about the enrollment, so callers skip this then.
   */
  #dropAllReceipts(): void {
    this.#kept.clear()
    this.#clearUsageOwnership()
  }

  #clearUsageOwnership(): void {
    for (const id of this.#usageServed.keys()) this.#usage.forget(id)
    this.#usageServed.clear()
  }

  /** Apply an already-held roster; this never fetches credentials or writes it. */
  retain(
    identities: readonly (ClaustrumScopedIdentity & {
      enabled: boolean
      state: string
    })[],
  ): void {
    const current = new Map(
      identities.map((identity) => [identity.credentialId, identity]),
    )
    for (const [id, kept] of this.#kept) {
      const identity = current.get(id)
      if (
        !identity?.enabled ||
        identity.state !== 'active' ||
        identity.credentialType !== kept.attempt.credentialType ||
        identity.accountIdentity !== kept.attempt.expectedAccountIdentity
      )
        this.forget(id)
    }
    for (const [id, served] of this.#usageServed) {
      const identity = current.get(id)
      if (
        !identity?.enabled ||
        identity.state !== 'active' ||
        identity.credentialType !== served.credentialType ||
        identity.accountIdentity !== served.accountIdentity
      )
        this.forget(id)
    }
  }

  /** A frozen, non-secret summary for a plugin's status display. */
  keptReceiptState(): KeptReceiptState {
    let since: number | null = null
    for (const [id, kept] of this.#kept) {
      if (!this.#usable(kept.attempt)) {
        this.forget(id)
        continue
      }
      if (kept.since !== null) since = Math.min(since ?? kept.since, kept.since)
    }
    return Object.freeze({ active: since !== null, since })
  }

  #usable(attempt: ClaustrumScopedAttempt): boolean {
    return attempt.expiresAtMs === null
      ? attempt.credentialType === 'api_key'
      : attempt.expiresAtMs - this.#now() > KEPT_RECEIPT_MARGIN_MS
  }

  /** Ask the vault while reachable; retain one validated receipt in memory only. */
  async authorize(
    identity: ClaustrumScopedIdentity,
    signal?: AbortSignal,
    routeId = 'vault',
    options?: ClaustrumScopedAuthorizeOptions,
  ): Promise<ClaustrumScopedAttempt> {
    this.#check(signal)
    const controller = new AbortController()
    const combined = signal && combineAbortSignals([signal, controller.signal])
    this.#authorizing.add(controller)
    try {
      return await this.#authorize(
        identity,
        combined?.signal ?? controller.signal,
        routeId,
        options?.refreshRetry !== false,
      )
    } finally {
      this.#authorizing.delete(controller)
      combined?.dispose()
    }
  }

  async #authorize(
    identity: ClaustrumScopedIdentity,
    signal: AbortSignal,
    routeId: string,
    refreshRetry: boolean,
  ): Promise<ClaustrumScopedAttempt> {
    const { credentialId, credentialType, accountIdentity } = identity
    // A missing or invalid enrollment is not a transport outage.
    let token: string
    try {
      token = await this.#token(signal)
    } catch (error) {
      if (!signal?.aborted) this.#dropAllReceipts()
      throw error
    }
    // Look the receipt up only now: the token read drops receipts of an earlier
    // enrollment. Concurrent token reads can finish out of order, so also
    // compare the receipt with the token this call will use.
    let kept = this.#kept.get(credentialId)
    if (
      kept &&
      (this.#provenance.get(kept.attempt)?.token !== token ||
        kept.attempt.credentialType !== credentialType ||
        kept.attempt.expectedAccountIdentity !== accountIdentity ||
        !this.#usable(kept.attempt))
    ) {
      this.forget(credentialId)
      kept = undefined
    }
    if (this.#outage && kept) {
      this.#probe()
      return this.#serveKept(
        credentialId,
        kept,
        token,
        routeId,
        this.#outage.error,
      )
    }
    const binding = { credentialId, credentialType, accountIdentity }
    const deadline = this.#now() + VAULT_RECEIPT_WAIT_MS
    const listingsBeforeRead = this.#listings
    let handlingRefreshFailure = false
    try {
      let attempt: ClaustrumScopedAttempt
      // Existing waiters can recover together, but new arrivals during an
      // outage must go through its single-attempt and cooldown checks.
      const active =
        refreshRetry && !this.#outage
          ? this.#refreshRetries.get(credentialId)
          : undefined
      if (active && this.#matchesRefreshRetry(active, binding, token)) {
        handlingRefreshFailure = true
        attempt = await this.#joinRefreshRetry(active, signal)
      } else {
        try {
          attempt = await this.#authorizeFromVault(
            binding,
            token,
            kept !== undefined,
            signal,
            deadline,
          )
        } catch (error) {
          this.#check(signal)
          if (!refreshRetry || active || !isRetryableRefreshFailure(error))
            throw error
          handlingRefreshFailure = true
          const servable = () =>
            kept !== undefined &&
            this.#kept.get(credentialId) === kept &&
            !kept.superseded &&
            this.#usable(kept.attempt)
          if (kept && servable()) {
            // The refusal does not say whether the record was replaced. A
            // listing does, and marks or drops the receipt when it was.
            const listed = await this.#listingSince(
              listingsBeforeRead,
              token,
              deadline,
              signal,
            )
            if (listed && this.#departed(listed.inventory, kept.attempt))
              throw error
          }
          const concurrent = this.#refreshRetries.get(credentialId)
          if (
            concurrent &&
            !this.#matchesRefreshRetry(concurrent, binding, token)
          )
            throw error
          if (this.#kept.get(credentialId) === kept) {
            if (kept && servable())
              return this.#serveKept(credentialId, kept, token, routeId, error)
            this.forget(credentialId)
          }
          kept = undefined
          attempt = await this.#joinRefreshRetry(
            concurrent ??
              this.#startRefreshRetry(binding, token, deadline, error),
            signal,
          )
        }
      }
      this.#check(signal)
      const current = this.#kept.get(credentialId)
      // An older read can still serve its caller without replacing a newer
      // receipt or changing its queued usage ownership.
      if (current && current.attempt.recordVersion > attempt.recordVersion)
        return attempt
      // The enrollment changed while this read was in flight. Its caller may
      // send this fresh answer, but no later request may reuse it.
      if (this.#enrollmentToken !== token) return attempt
      const superseded = this.#supersededDuringRead(attempt)
      if (superseded && credentialType === 'api_key') return attempt
      this.#kept.set(credentialId, {
        attempt,
        routeId,
        since: null,
        superseded,
      })
      // Preserve queued usage across repeated sends for the same binding, but
      // discard it if the served account or known person changes. The roster
      // does not always name the account, and a workspace can have many people.
      const served = this.#usageServed.get(credentialId)
      if (
        !served ||
        served.accountIdentity !== accountIdentity ||
        served.credentialType !== credentialType ||
        served.served.accountIdentity !== attempt.accountIdentity ||
        (served.served.personId !== undefined &&
          attempt.personId !== undefined &&
          served.served.personId !== attempt.personId)
      ) {
        this.#usage.forget(credentialId)
        this.#usageServed.set(credentialId, {
          ...identity,
          served: {
            accountIdentity: attempt.accountIdentity,
            personId: attempt.personId,
          },
        })
      } else {
        // An unknown person does not invalidate queued readings.
        served.served.personId = attempt.personId
      }
      return attempt
    } catch (error) {
      this.#check(signal)
      if (classifyVaultFailure(error) !== 'unreachable') {
        // A refusal after refresh retries must not drop a concurrently replaced receipt.
        // A read without retries keeps the receipt while another vault is away. A read
        // with retries gets here when the listing no longer has the login, so it drops it.
        if (
          handlingRefreshFailure
            ? !isRetryableRefreshFailure(error) ||
              this.#kept.get(credentialId) === kept
            : !isHomeAway(error)
        )
          this.forget(credentialId)
        throw error
      }
      return this.#serveKept(
        credentialId,
        kept,
        token,
        routeId,
        error instanceof ClaustrumUnreachableError
          ? error
          : new ClaustrumUnreachableError(),
      )
    }
  }

  async #authorizeFromVault(
    identity: ClaustrumScopedIdentity,
    token: string,
    hasKept: boolean,
    signal: AbortSignal,
    deadline: number,
    refreshFailure?: ClaustrumCredentialError,
  ): Promise<ClaustrumScopedAttempt> {
    if (this.#outage) {
      return this.#authorizeDuringOutage(
        this.#outage,
        identity,
        token,
        deadline,
        signal,
      )
    }
    try {
      return refreshFailure
        ? await this.#retryFreshReads(
            identity,
            token,
            signal,
            deadline,
            refreshFailure,
          )
        : await this.#authorizeFresh(identity, token, signal, deadline)
    } catch (error) {
      this.#check(signal)
      const outage = this.#outage
      if (
        !outage ||
        hasKept ||
        error instanceof VaultReceiptDeadlineError ||
        this.#now() >= deadline ||
        classifyVaultFailure(error) !== 'unreachable'
      )
        throw error
      // An early failure can spend the rest of this request's wait on recovery.
      return this.#authorizeDuringOutage(
        outage,
        identity,
        token,
        deadline,
        signal,
      )
    }
  }

  #matchesRefreshRetry(
    retry: RefreshRetry,
    identity: ClaustrumScopedIdentity,
    token: string,
  ): boolean {
    // Sharing a read must not bypass a changed enrollment or roster binding.
    return (
      retry.token === token &&
      retry.identity.credentialType === identity.credentialType &&
      retry.identity.accountIdentity === identity.accountIdentity
    )
  }

  #startRefreshRetry(
    identity: ClaustrumScopedIdentity,
    token: string,
    deadline: number,
    error: ClaustrumCredentialError,
  ): RefreshRetry {
    const { credentialId } = identity
    const controller = new AbortController()
    const retry: RefreshRetry = {
      identity,
      token,
      controller,
      waiters: 0,
      result: this.#authorizeFromVault(
        identity,
        token,
        false,
        controller.signal,
        deadline,
        error,
      ).finally(() => {
        if (this.#refreshRetries.get(credentialId) === retry)
          this.#refreshRetries.delete(credentialId)
      }),
    }
    this.#refreshRetries.set(credentialId, retry)
    return retry
  }

  async #joinRefreshRetry(
    retry: RefreshRetry,
    signal: AbortSignal,
  ): Promise<ClaustrumScopedAttempt> {
    const { credentialId } = retry.identity
    const attempt = await new Promise<ClaustrumScopedAttempt>(
      (resolve, reject) => {
        let waiting = true
        retry.waiters++
        const finish = () => {
          if (!waiting) return false
          waiting = false
          signal.removeEventListener('abort', abort)
          if (
            --retry.waiters === 0 &&
            this.#refreshRetries.get(credentialId) === retry
          ) {
            this.#refreshRetries.delete(credentialId)
            retry.controller.abort(signal.reason)
          }
          return true
        }
        const abort = () => {
          if (finish()) reject(signal.reason)
        }
        signal.addEventListener('abort', abort, { once: true })
        void retry.result.then(
          (value) => {
            if (finish()) resolve(value)
          },
          (error: unknown) => {
            if (finish()) reject(error)
          },
        )
        if (signal.aborted) abort()
      },
    )
    // Each send owns its receipt (and its own deduplicated 401 report).
    return this.#copyAttempt(attempt, retry.token)
  }

  async #retryFreshReads(
    identity: ClaustrumScopedIdentity,
    token: string,
    signal: AbortSignal,
    deadline: number,
    error: ClaustrumCredentialError,
  ): Promise<ClaustrumScopedAttempt> {
    const remaining = deadline - this.#now()
    if (remaining <= 0) throw error
    const budget = new AbortController()
    const wait = combineAbortSignals([signal, budget.signal])
    // A read already sent cannot be cancelled. When the retry is abandoned,
    // #call observes its late answer only for reachability, not for a receipt.
    const timer = this.#setTimeout(() => budget.abort(error), remaining)
    timer.unref?.()
    try {
      let delay = 250
      for (;;) {
        await this.#receiptBackoff(delay, wait.signal)
        this.#check(wait.signal)
        if (this.#now() >= deadline) throw error
        if (this.#outage) throw this.#outage.error
        try {
          return await this.#authorizeFresh(identity, token, wait.signal)
        } catch (failure) {
          this.#check(wait.signal)
          if (!isRetryableRefreshFailure(failure)) throw failure
          error = failure
          delay = Math.min(delay * 2, 1_000)
        }
      }
    } finally {
      this.#clearTimeout(timer)
      wait.dispose()
    }
  }

  async #authorizeDuringOutage(
    outage: VaultOutage,
    identity: ClaustrumScopedIdentity,
    token: string,
    deadline: number,
    signal: AbortSignal,
  ): Promise<ClaustrumScopedAttempt> {
    const now = this.#now()
    if (this.#outageAttempt === outage || now < outage.restUntil)
      throw outage.error
    this.#outageAttempt = outage
    try {
      const youngUntil = outage.since + VAULT_YOUNG_OUTAGE_MS
      return now < youngUntil
        ? await this.#waitForReceipt(
            identity,
            token,
            Math.min(deadline, youngUntil),
            outage.error,
            signal,
          )
        : await this.#authorizeFresh(identity, token, signal, deadline)
    } catch (error) {
      this.#check(signal)
      if (
        this.#outage === outage &&
        classifyVaultFailure(error) === 'unreachable'
      )
        outage.restUntil = this.#now() + VAULT_OUTAGE_REST_MS
      throw error
    } finally {
      if (this.#outageAttempt === outage) this.#outageAttempt = undefined
    }
  }

  async #waitForReceipt(
    identity: ClaustrumScopedIdentity,
    token: string,
    deadline: number,
    error: ClaustrumUnreachableError,
    signal: AbortSignal,
  ): Promise<ClaustrumScopedAttempt> {
    const remaining = deadline - this.#now()
    if (remaining <= 0) throw error
    const budget = new AbortController()
    const wait = combineAbortSignals([signal, budget.signal])
    let readingGeneration: number | undefined
    // One deadline covers both the backoffs and the reads they start.
    const timer = this.#setTimeout(() => {
      if (readingGeneration !== undefined && !signal.aborted)
        this.#transportLostIfCurrent(readingGeneration, error)
      budget.abort(error)
    }, remaining)
    timer.unref?.()
    try {
      let delay = 250
      for (;;) {
        await this.#receiptBackoff(delay, wait.signal)
        readingGeneration = this.#reachabilityGeneration
        try {
          return await this.#authorizeFresh(identity, token, wait.signal)
        } catch (failure) {
          this.#check(wait.signal)
          if (!(failure instanceof ClaustrumUnreachableError)) throw failure
          error = failure
          delay = Math.min(delay * 2, 1_000)
        } finally {
          readingGeneration = undefined
        }
      }
    } finally {
      this.#clearTimeout(timer)
      wait.dispose()
    }
  }

  #receiptBackoff(delay: number, signal: AbortSignal): Promise<void> {
    this.#check(signal)
    return new Promise((resolve, reject) => {
      const abort = () => {
        this.#clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        reject(signal.reason)
      }
      const timer = this.#setTimeout(() => {
        signal.removeEventListener('abort', abort)
        resolve()
      }, delay)
      timer.unref?.()
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) abort()
    })
  }

  #serveKept(
    credentialId: string,
    kept: KeptReceipt | undefined,
    token: string,
    routeId: string,
    error: ClaustrumUnreachableError | ClaustrumCredentialError,
  ): ClaustrumScopedAttempt {
    // Only discard this call's snapshot; a concurrent call may have replaced it.
    if (!kept || this.#kept.get(credentialId) !== kept) throw error
    if (!this.#usable(kept.attempt)) {
      this.forget(credentialId)
      throw error
    }
    if (kept.since === null) kept.since = this.#now()
    const attempt = this.#copyAttempt(kept.attempt, token, true)
    this.#keptAttempts.set(attempt, routeId)
    return attempt
  }

  #copyAttempt(
    original: ClaustrumScopedAttempt,
    token: string,
    fromKeptReceipt?: true,
  ): ClaustrumScopedAttempt {
    const attempt = Object.freeze(
      Object.defineProperty(
        { ...original, ...(fromKeptReceipt && { fromKeptReceipt }) },
        'accessToken',
        { value: original.accessToken, enumerable: false },
      ),
    )
    this.#provenance.set(
      attempt,
      this.#provenance.get(original) ?? { token, listing: this.#listings },
    )
    return attempt
  }

  /**
   * Fetch and validate a fresh receipt before retaining it. The vault assertion
   * (or the plugin's token parse) must agree with the roster when both exist.
   * With requireAssertion, an absent assertion also refuses rather than
   * treating the roster's expectation as proof of the served account.
   */
  async #authorizeFresh(
    identity: ClaustrumScopedIdentity,
    token: string,
    signal: AbortSignal,
    deadline?: number,
  ): Promise<ClaustrumScopedAttempt> {
    if (!identity.credentialId)
      throw new ClaustrumConsumerError(
        'route-unavailable',
        'Claustrum dispatch requires a credential id',
      )
    // Capture the caller's fields before yielding so a later mutation cannot move the fence.
    const { credentialId, credentialType, accountIdentity } = identity
    if (this.#requireAssertion && accountIdentity === undefined)
      throw new ClaustrumConsumerError(
        'identity-unasserted',
        'Claustrum dispatch requires a known account identity',
      )
    const listing = this.#listings
    // Taken before the request: a list that arrives while it runs can already
    // name another sign-in under this id. A list read with another enrollment
    // may come from another vault.
    const listed =
      this.#lastListing?.token === token
        ? listedRowFacts(this.#lastListing.rows, credentialId)
        : undefined
    const get = (minTtlMs?: number) =>
      this.#call(
        () =>
          this.#client.getScoped({
            credentialId,
            enrollmentToken: token,
            ...(minTtlMs !== undefined && { minTtlMs }),
          }),
        signal,
        { deadline },
      )
    let served: Awaited<ReturnType<ClaustrumScopedClient['getScoped']>>
    let moving: ClaustrumCredentialError | undefined
    try {
      served = await get(
        credentialType === 'oauth' ? SERVING_MARGIN_MS : undefined,
      )
    } catch (error) {
      if (
        credentialType !== 'oauth' ||
        !(error instanceof ClaustrumCredentialError) ||
        error.code !== 'credential_moving' ||
        error.class !== 'transient'
      )
        throw error
      this.#check(signal)
      if (deadline !== undefined && this.#now() >= deadline) throw error
      // The vault cannot renew a login in transit, but may still have a usable token.
      moving = error
      try {
        served = await get()
      } catch (failure) {
        this.#check(signal)
        if (failure instanceof ClaustrumUnreachableError) throw failure
        throw moving
      }
    }
    try {
      const attempt = this.#checkedAttempt(
        { credentialId, credentialType, accountIdentity },
        served,
        listed,
        moving ? KEPT_RECEIPT_MARGIN_MS : SERVING_MARGIN_MS,
      )
      this.#provenance.set(attempt, {
        token,
        listing,
        incarnation: listed?.incarnation,
      })
      return attempt
    } catch (error) {
      if (moving) {
        this.#check(signal)
        throw moving
      }
      throw error
    }
  }

  #checkedAttempt(
    { credentialId, credentialType, accountIdentity }: ClaustrumScopedIdentity,
    served: Awaited<ReturnType<ClaustrumScopedClient['getScoped']>>,
    listed: ListedRowFacts | undefined,
    margin: number,
  ): ClaustrumScopedAttempt {
    // Older clients may omit the descriptor. Keep the older decoder's
    // refusal for schemes the dispatch path does not support.
    const { auth } = served as typeof served & { auth?: { scheme: unknown } }
    if (auth !== undefined && auth.scheme !== 'bearer' && auth.scheme !== 'raw')
      throw new ClaustrumCredentialError(
        'invalid_response',
        'permanent',
        'gone',
      )
    if (
      served.credentialId !== undefined &&
      served.credentialId !== credentialId
    ) {
      throw new ClaustrumConsumerError(
        'identity-changed',
        'Claustrum served credential identity changed',
      )
    }
    const expiresAtMs = served.expiresAtMs
    if (
      !Number.isSafeInteger(served.recordVersion) ||
      served.recordVersion < 0 ||
      (expiresAtMs === null && credentialType === 'oauth') ||
      (expiresAtMs !== null &&
        (!Number.isFinite(expiresAtMs) || expiresAtMs - this.#now() < margin))
    ) {
      throw new ClaustrumConsumerError(
        'insufficient-validity',
        'Claustrum served credential has insufficient validity',
      )
    }
    const accessToken = accessTokenFromMaterial(served.material)
    const assertedIdentity = served.accountId?.trim()
      ? served.accountId
      : undefined
    const assertedPersonId = personIdOf(served)
    if (
      this.#requireAssertion &&
      (served.credentialId === undefined || assertedIdentity === undefined)
    )
      throw new ClaustrumConsumerError(
        'identity-unasserted',
        'Claustrum served credential did not assert its identity',
      )
    const parsedIdentity =
      assertedIdentity === undefined
        ? this.#parseIdentity?.(accessToken)
        : undefined
    const servedIdentity = assertedIdentity ?? parsedIdentity
    if (
      accountIdentity !== undefined &&
      servedIdentity !== undefined &&
      servedIdentity !== accountIdentity
    ) {
      let matches: boolean
      try {
        matches = accountIdentityMatches(
          accountIdentity,
          servedIdentity,
          this.#sameAccount,
        )
      } catch (cause) {
        // A plugin failure is a refusal, not a vault outage that can serve a kept receipt.
        throw Object.defineProperty(
          new ClaustrumConsumerError(
            'identity-changed',
            'Claustrum could not verify the served account identity',
          ),
          'cause',
          { value: cause },
        )
      }
      if (!matches)
        throw new ClaustrumConsumerError(
          'identity-changed',
          'Claustrum served credential identity changed',
        )
    }
    // Keep the roster spelling after an accepted match so later exact checks
    // still attribute the receipt to that roster row.
    const resolvedIdentity = accountIdentity ?? servedIdentity
    const source: AccountIdentitySource =
      assertedIdentity !== undefined
        ? 'asserted'
        : parsedIdentity !== undefined
          ? 'parsed'
          : accountIdentity !== undefined
            ? 'expected'
            : 'none'
    const rowFacts = factsOfServedRecord(
      listed,
      {
        recordVersion: served.recordVersion,
        accountIdentity: servedIdentity,
        personId: assertedPersonId,
      },
      this.#sameAccount,
    )
    return Object.freeze(
      Object.defineProperty(
        {
          credentialId,
          credentialType,
          ...(resolvedIdentity !== undefined && {
            accountIdentity: resolvedIdentity,
          }),
          accountIdentitySource: source,
          ...(accountIdentity !== undefined && {
            expectedAccountIdentity: accountIdentity,
          }),
          ...(served.credentialId !== undefined && {
            assertedCredentialId: served.credentialId,
          }),
          ...(assertedIdentity !== undefined && {
            assertedAccountIdentity: assertedIdentity,
          }),
          ...(assertedPersonId !== undefined && {
            assertedPersonId,
            personId: assertedPersonId,
          }),
          ...(served.projectId !== undefined && {
            projectId: served.projectId,
          }),
          ...(rowFacts && { rowFacts }),
          recordVersion: served.recordVersion,
          expiresAtMs,
        },
        'accessToken',
        { value: accessToken, enumerable: false },
      ),
    ) as ClaustrumScopedAttempt
  }

  /**
   * Report that a send this consumer actually made was rejected. Only a 401
   * is reported (the vault refuses 429, 402 and 5xx reports), addressed by
   * credential id with the exact record version that send was served, and
   * sent through the current client with the enrollment token that authorized
   * it. A receipt this custody did not issue is refused rather than reported.
   */
  async reportFailure(
    attempt: ClaustrumScopedAttempt,
    status: number,
    reporterSource: ClaustrumReporterSource,
  ): Promise<void> {
    if (status !== 401) return
    this.#check()
    const provenance = this.#provenance.get(attempt)
    if (!provenance)
      throw new ClaustrumConsumerError(
        'no-receipt',
        'Claustrum failure report requires an original dispatch receipt',
      )
    // Drop the rejected record version so it cannot serve during a later
    // outage, even if the vault report fails or is skipped.
    const kept = this.#kept.get(attempt.credentialId)
    if (kept && kept.attempt.recordVersion === attempt.recordVersion)
      this.forget(attempt.credentialId)
    const keptRoute = this.#keptAttempts.get(attempt)
    if (keptRoute !== undefined) {
      this.#logger.debug('scoped 401 not reported', {
        routeId: keptRoute,
        reason: 'kept-receipt',
      })
      return
    }
    const pending = this.#reports.get(attempt)
    if (pending) return pending
    const report = this.#call(() =>
      this.#client.reportAuthFailureScoped({
        credentialId: attempt.credentialId,
        enrollmentToken: provenance.token,
        providerStatus: 401,
        recordVersion: attempt.recordVersion,
        reporterSource,
      }),
    )
    this.#reports.set(attempt, report)
    try {
      await report
      this.#logger.debug('scoped 401 reported', {
        credentialId: attempt.credentialId,
        recordVersion: attempt.recordVersion,
        reporterSource,
      })
    } catch (error) {
      this.#reports.delete(attempt)
      throw error
    }
  }

  /**
   * Report a provider login condition as bookkeeping after handing back the
   * reply, never on the request path. Pass the receipt actually sent with it.
   */
  reportCondition(
    attempt: ClaustrumScopedAttempt,
    input: {
      reason: VaultConditionReason
      providerStatus: number
      actionUrl?: string
    },
  ): Promise<VaultConditionOutcome> {
    const provenance = this.#provenance.get(attempt)
    if (!provenance)
      return Promise.reject(
        new ClaustrumConsumerError(
          'no-receipt',
          'Claustrum condition report requires an original dispatch receipt',
        ),
      )
    const { reason, providerStatus } = input ?? {}
    if (
      this.#closed ||
      this.#keptAttempts.has(attempt) ||
      providerStatus !== 403 ||
      !isVaultConditionReason(reason)
    )
      return Promise.resolve('skipped')
    const { credentialId, recordVersion } = attempt
    const actionUrl =
      reason === 'provider_verification_required'
        ? httpsActionUrl(input.actionUrl)
        : undefined
    return this.#conditionOnce(
      this.#conditionReports,
      JSON.stringify([credentialId, recordVersion, reason]),
      { credentialId, recordVersion, reason },
      (client) =>
        client.reportCondition?.({
          credentialId,
          recordVersion,
          reason,
          providerStatus,
          ...(actionUrl !== undefined && { actionUrl }),
          enrollmentToken: provenance.token,
        }),
    )
  }

  /**
   * Clear a listed condition as bookkeeping after handing back a successful
   * reply, never on the request path. Pass the receipt actually sent with it.
   */
  clearCondition(
    attempt: ClaustrumScopedAttempt,
  ): Promise<VaultConditionOutcome> {
    const provenance = this.#provenance.get(attempt)
    if (!provenance)
      return Promise.reject(
        new ClaustrumConsumerError(
          'no-receipt',
          'Claustrum condition clear requires an original dispatch receipt',
        ),
      )
    if (this.#closed || this.#keptAttempts.has(attempt))
      return Promise.resolve('skipped')
    const { credentialId, recordVersion } = attempt
    const condition = this.#discoveredConditions.get(credentialId)
    if (!condition) return Promise.resolve('skipped')
    return this.#conditionOnce(
      this.#conditionClears,
      JSON.stringify([credentialId, condition.sinceMs]),
      { credentialId, recordVersion, reason: condition.reason },
      (client) =>
        client.clearCondition?.({
          credentialId,
          recordVersion,
          enrollmentToken: provenance.token,
        }),
    )
  }

  #conditionOnce(
    outcomes: Map<string, Promise<VaultConditionOutcome>>,
    key: string,
    details: {
      credentialId: string
      recordVersion: number
      reason: VaultConditionReason
    },
    send: (
      client: ClaustrumScopedClient,
    ) => Promise<void> | Promise<boolean> | undefined,
  ): Promise<VaultConditionOutcome> {
    const previous = outcomes.get(key)
    if (previous) return previous
    if (this.#conditionsUnsupported) return Promise.resolve('unsupported')
    // A lost reply may already have committed. Keep the result so a later call
    // for the same key does not retry it, even after client replacement.
    const pending = Promise.resolve().then(
      async (): Promise<VaultConditionOutcome> => {
        const client = this.#client
        if (this.#conditionsUnsupported) return 'unsupported'
        try {
          const sent = send(client)
          if (!sent) return 'unsupported'
          if ((await sent) === false)
            this.#debugCondition('scoped login condition not cleared', details)
          return 'reported'
        } catch (error) {
          if (
            error instanceof ClaustrumCredentialError &&
            error.code === 'unknown_method'
          ) {
            if (client === this.#client) this.#conditionsUnsupported = true
            return 'unsupported'
          }
          this.#debugCondition('scoped login condition update failed', details)
          return 'failed'
        }
      },
    )
    outcomes.set(key, pending)
    this.#pendingConditionCalls++
    this.#shutdownWork.add(pending)
    void pending.then(() => {
      this.#pendingConditionCalls--
      this.#shutdownWork.delete(pending)
    })
    return pending
  }

  #debugCondition(message: string, details: object): void {
    try {
      this.#logger.debug(message, details)
    } catch {
      // A caller's logger must not turn bookkeeping into a rejection.
    }
  }

  /**
   * Watch this consumer's visible vault accounts instead of listing them on a
   * short timer. Opens one `watchScoped` on this custody's client and calls
   * `onView` when the host must run its discovery (see
   * `ClaustrumRosterWatchOptions`). A claustrum-client without `watchScoped`
   * (before 0.12.0) or a vault that answers `unknown_method` reports
   * `fallback` and opens nothing. A watch that closes before any notice was
   * never accepted: the client reads once to learn why, and the watch reports
   * `fallback` and tries one new watch after `WATCH_RETRY_MS`, never in a
   * loop. A watch that closes after notices is re-opened after
   * `RESUBSCRIBE_BACKOFF_MS`, doubling per close in a row. A lost transport
   * starts this custody's outage, exactly as an unreachable call does, and
   * the first notice of a watch ends it. Timers are unreferenced; `close()`
   * on the returned watch or on this custody stops it.
   *
   * The watch keeps no history, so the host still lists on a slow timer while
   * the mode is `watching`: every `SAFETY_POLL_MS` (five minutes). In any
   * other mode the host keeps its usual list timer.
   */
  watchRoster(options: ClaustrumRosterWatchOptions): ClaustrumRosterWatch {
    this.#check()
    const currentView = options.view ?? (() => this.#discoveredView)
    let discovering: Promise<unknown> | undefined
    let watch: ScopedRosterWatch
    const create = (resubscribed = false): ScopedRosterWatch => {
      const client = this.#client
      const watchScoped = client.watchScoped
      let watchGeneration: number
      const opened = new ScopedRosterWatch({
        client: {
          ...(typeof watchScoped === 'function' && {
            watchScoped: (...args: Parameters<typeof watchScoped>) => {
              // The watch doesn't expose when its confirming read starts, so
              // use the earlier generation from when the watch opens.
              watchGeneration = this.#reachabilityGeneration
              return watchScoped.apply(client, args)
            },
          }),
        },
        enrollmentToken: () => this.#token(),
        // Nothing observed the gap between clients, even if the view is unchanged.
        view: () => (resubscribed ? undefined : currentView()),
        discover: async (view) => {
          // An old watch's discovery may still be committing the host's roster.
          while (discovering) await discovering.catch(() => {})
          if (watch !== opened) return
          resubscribed = false
          discovering = Promise.resolve().then(() => options.onView(view))
          try {
            await discovering
          } finally {
            discovering = undefined
          }
        },
        onRefused: (error) => {
          if (classifyVaultFailure(error) === 'unreachable')
            this.#transportLostIfCurrent(watchGeneration, error)
          else this.listFailed(error)
          options.onRefused?.(error)
        },
        onTransportLost: () => this.transportLost(),
        onReachable: () => this.reachable(),
        onError: options.onError,
        onMode: options.onMode,
        logger: this.#logger,
        now: this.#now,
        setTimeoutImpl: this.#setTimeout,
        clearTimeoutImpl: this.#clearTimeout,
      })
      return opened
    }
    watch = create()
    const tracked = {
      restart: () => {
        const previousMode = watch.mode
        watch.stop()
        watch = create(true)
        if (previousMode !== watch.mode) options.onMode?.(watch.mode)
        watch.start()
      },
      stop: () => watch.stop(),
    }
    this.#watches.add(tracked)
    watch.start()
    return {
      get mode() {
        return watch.mode
      },
      close: () => {
        this.#watches.delete(tracked)
        watch.stop()
      },
    }
  }

  /**
   * Queue reply quota metadata and return synchronously. Pass rate-limit
   * headers only, never tokens: the library does not filter header names.
   * Only credentials served by this custody and retained in its roster report.
   * Hosts managing their own roster must call retain() when that roster changes.
   * Pass the serving receipt: without it, custody cannot tell which account
   * produced a late reading.
   */
  reportUsage(input: {
    credentialId: string
    reading: ClaustrumUsageReading
    receipt?: ClaustrumUsageReceipt
  }): void {
    if (this.#closed) return
    try {
      this.#usage.report(input.credentialId, input.reading, input.receipt)
    } catch {
      // Quota bookkeeping must never reject a provider request.
    }
  }

  usageReportState(): ClaustrumUsageReportState {
    return this.#usage.state()
  }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    for (const controller of this.#authorizing) controller.abort()
    this.#authorizing.clear()
    if (this.#probeTimer) this.#clearTimeout(this.#probeTimer)
    this.#probeTimer = undefined
    for (const watch of this.#watches) watch.stop()
    this.#watches.clear()
    this.#kept.clear()
    const usage = this.#usage.close()
    const keepClientOpen =
      usage !== undefined || this.#pendingConditionCalls > 0
    if (usage) {
      this.#shutdownWork.add(usage)
      void usage.then(() => this.#shutdownWork.delete(usage))
    }
    if (!keepClientOpen) this.#client.close()
    this.#disposing = drainShutdown(this.#shutdownWork, (count) =>
      (this.#onDrainTimeout ?? this.#warnShutdown)(count),
    ).finally(() => {
      this.#usage.drop()
      this.#usageServed.clear()
      if (keepClientOpen) this.#client.close()
    })
  }

  /** Stop accepting work; give token reads and reply reports one shared 2 s drain. */
  async dispose(onTimeout = this.#warnShutdown): Promise<void> {
    this.#onDrainTimeout = onTimeout
    this.close()
    await this.#disposing
  }
}
