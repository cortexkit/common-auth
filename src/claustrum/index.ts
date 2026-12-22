// Claustrum vault custody shared by the auth plugins: scoped enrollment (run
// from setup), discovery of this consumer's vault accounts as rows for this
// package's `/routing` subpath, per-send authorization, 401 reporting, the
// declined-account interlock and the host-slot guard. Needs the optional
// peer `@cortexkit/claustrum-client`.
import { ClaustrumClient } from '@cortexkit/claustrum-client'
import { ClaustrumUnreachableError } from './availability.js'
import {
  type CompatibleClaustrumClientOptions,
  claustrumWireOptions,
} from './client-options.js'
import type { ClaustrumScopedClient } from './custody.js'
import { insulaUsageTransport } from './insula.js'

export {
  ClaustrumCredentialError,
  type ClaustrumReporterSource,
  type EnrollmentTokenFile,
} from '@cortexkit/claustrum-client'
export {
  ClaustrumUnreachableError,
  classifyVaultFailure,
  VAULT_FAILURE_CLASSES,
  type VaultFailureClass,
} from './availability.js'
export {
  ClaustrumConsumer,
  type ClaustrumConsumerOptions,
  type ClaustrumWatchState,
  DEFAULT_CONNECT_TIMEOUT_MS,
  type SendOptions,
} from './consumer.js'
export {
  type AccountIdentitySource,
  type ClassifyingClaustrumFamily,
  type ClaustrumFamily,
  type ClaustrumFamilyInput,
  type ClaustrumRosterWatch,
  type ClaustrumRosterWatchOptions,
  type ClaustrumScopedAttempt,
  type ClaustrumScopedAuthorizeOptions,
  type ClaustrumScopedClient,
  ClaustrumScopedCustody,
  type ClaustrumScopedIdentity,
  decideScopedRetryAfter401,
  type IdentityParser,
  isScopedCredentialRotation,
  KEPT_RECEIPT_MARGIN_MS,
  type KeptReceiptState,
  type ScopedRetryReason,
  SERVING_MARGIN_MS,
  type SkippedVaultReason,
  type SkippedVaultRecord,
  VAULT_RECEIPT_WAIT_MS,
  VAULT_YOUNG_OUTAGE_MS,
  type VaultConditionOutcome,
  type VaultConditionReason,
  type VaultCredential,
  type VaultCredentialType,
  type VaultGrantReach,
  type VaultGrantTuple,
  type VaultInventory,
  type VaultRowFacts,
} from './custody.js'
export {
  type ClaustrumEnrollmentClient,
  type ClaustrumEnrollmentConnection,
  type ClaustrumEnrollmentDisconnectResult,
  ClaustrumEnrollmentManager,
  type ClaustrumEnrollmentPaths,
  type ClaustrumEnrollmentResetResult,
  type ClaustrumEnrollmentStatus,
  type ClaustrumRequestedGrant,
  classifyEnrollmentError,
  connectClaustrumEnrollmentClient,
  disconnectClaustrumEnrollment,
  type EnrollmentDisposition,
  enrollmentAuthority,
  enrollmentName,
  getClaustrumEnrollmentPaths,
  hostEnrollmentPaths,
  RETRYABLE_ENROLLMENT_CODES,
  readClaustrumEnrollmentStatus,
  readClaustrumEnrollmentToken,
  resetClaustrumEnrollmentState,
  TERMINAL_ENROLLMENT_CODES,
  validEnrollmentDisplayName,
  validEnrollmentRequestedGrants,
  vaultAuthority,
} from './enrollment.js'
export {
  ClaustrumConsumerError,
  type ClaustrumConsumerFailureKind,
  type ClaustrumLogger,
} from './errors.js'
export {
  connectVaultHost,
  hasVaultHost,
  VAULT_HOST_CONNECT_REFUSAL,
  VAULT_HOST_STATUS,
} from './host.js'
export {
  assertHostSlotMatchesMode,
  assertNotCustodyPlaceholder,
  CUSTODY_PLACEHOLDER_PREFIX,
  classifyHostSlot,
  custodyPlaceholder,
  custodyPlaceholderKey,
  type HostSlotContent,
  isCustodyPlaceholder,
  isCustodyPlaceholderValue,
} from './host-slot.js'
export {
  ClaustrumDiscoveryHub,
  type ClaustrumDiscoveryHubOptions,
  type ClaustrumHubMemberOptions,
  type ClaustrumHubRefusals,
  type ClaustrumLeasedCustody,
  type CustodyLease,
} from './hub.js'
export {
  acquireInsulaQuotaSource,
  type InsulaPersonMatch,
  type InsulaQuotaContext,
  type InsulaQuotaLookup,
  type InsulaQuotaMiss,
  type InsulaQuotaOptions,
  type InsulaQuotaReading,
  type InsulaQuotaResult,
  type InsulaQuotaSource,
  type InsulaUsageEntry,
  type InsulaUsageTransport,
  type InsulaUsageWatch,
  type InsulaUsageWindow,
  type InsulaWatchOptions,
} from './insula.js'
export {
  acceptAccount,
  type DeclinedAccount,
  declineAccount,
  isDeclined,
} from './interlock.js'
export { drainVaultQuota } from './quota-writer.js'
export {
  type AccountMapper,
  acceptVaultRoute,
  DEFAULT_ROUTE_PREFIX,
  declineVaultRoute,
  type MutateVaultRosterOptions,
  mutateVaultRoster,
  type ProjectionOptions,
  projectVaultRoster,
  type QuotaReceipt,
  type ReorderVaultRosterOptions,
  type ReorderVaultRosterResult,
  readVaultRoster,
  recordVaultAccountQuota,
  recordVaultQuota,
  refreshVaultRoster,
  reorderVaultRoster,
  resolveVaultPrimary,
  type VaultPrimary,
  type VaultPrimaryBinding,
  type VaultPrimaryUnavailableReason,
  type VaultRosterFile,
  type VaultRosterLockContext,
  type VaultRosterRow,
  type VaultRosterSeed,
  vaultRosterSeed,
  vaultRouteId,
  vaultRoutingRows,
} from './roster.js'
export type {
  ClaustrumUsageReading,
  ClaustrumUsageReceipt,
  ClaustrumUsageReportState,
} from './usage.js'
export {
  type ChangeNotice,
  ChangeNoticeReader,
  RESUBSCRIBE_BACKOFF_MS,
  SAFETY_POLL_MS,
  ScopedRosterWatch,
  type ScopedRosterWatchOptions,
  type ScopedWatchEnd,
  type ScopedWatchHandle,
  type ScopedWatchNoticeShape,
  type ScopedWatchSource,
  WATCH_RETRY_MS,
  type WatchMode,
} from './watch.js'

/** How long `connectClaustrumScopedClient` waits by default. */
export const SCOPED_CONNECT_TIMEOUT_MS = 10_000

/**
 * Connect the client that lists and fetches this consumer's vault credentials
 * on the request path. `connectionFile` is required: this library
 * reads no environment, so the plugin resolves the vault's connection file.
 *
 * The wait is bounded by `connectTimeoutMs` (default 10 s) so a connect that
 * never settles cannot leave a consumer with a pending connection forever; the
 * caller then gets an unreachable error and may try again. A socket handshake
 * has its own limit, but local reads before it (the connection file) do not,
 * and a client that arrives after this deadline is closed, not returned.
 */
export async function connectClaustrumScopedClient(
  options: CompatibleClaustrumClientOptions & {
    connectionFile: string
    connectTimeoutMs?: number
  },
): Promise<ClaustrumScopedClient> {
  const { connectTimeoutMs, ...client } = options
  const limit = connectTimeoutMs ?? SCOPED_CONNECT_TIMEOUT_MS
  const connecting = ClaustrumClient.connect(claustrumWireOptions(client))
  let expired = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      expired = true
      reject(new ClaustrumUnreachableError())
    }, limit)
    timer.unref?.()
  })
  try {
    const client = await Promise.race([connecting, deadline])
    return Object.assign(client, { insula: insulaUsageTransport(options) })
  } catch (error) {
    // A connection that arrives after the deadline still owns a socket.
    void connecting.then(
      (client) => client.close(),
      () => {},
    )
    throw error
  } finally {
    if (!expired && timer) clearTimeout(timer)
  }
}
