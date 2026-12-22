import { setTimeout as delay } from 'node:timers/promises'
import { writeEnrollmentTokenFile } from '@cortexkit/claustrum-client'
import { type MenuTerminal, printLine } from '../auth-menu/terminal.js'
import {
  ClaustrumEnrollmentManager,
  connectClaustrumEnrollmentClient,
  enrollmentFileFailure,
  enrollmentFileOperation,
  hostEnrollmentPaths,
  isConsumedEnrollment,
  resetConsumedEnrollment,
  UNSUPPORTED_ENROLLMENT_CODE,
} from '../claustrum/enrollment.js'
import { hasVaultHost, VAULT_HOST_CONNECT_REFUSAL } from '../claustrum/host.js'
import {
  confirmEnrollmentAccess,
  enrollmentAccessLines,
} from './enrollment-access.js'
import {
  ProcessFenceViolationError,
  ProcessInspectionError,
} from './process-fence.js'
import { SetupProcessGuard } from './process-guard.js'
import type {
  SetupEnrollmentAccess,
  SetupHost,
  SetupIO,
  SetupPlugin,
} from './types.js'

const ENROLLMENT_INCOMPLETE_MESSAGE =
  'Claustrum enrollment did not complete. Inspect and approve with ck, then rerun setup.'

const UNSAVED_APPROVAL_MESSAGE =
  'The vault approved an earlier request, but its key was never saved here. Setup sends a new request; approve it again.'

/** Fixed text: no version, host or account detail, so it is safe to print anywhere. */
export const UNSUPPORTED_VAULT_MESSAGE =
  'This Claustrum vault is too old to connect plugins. Run ck upgrade to move to Claustrum v0.2.0 or newer (read "Upgrading from v0.1.3" in its release notes first), or run setup without --claustrum to use local accounts.'

/**
 * The longest setup waits, in total, for the vault to create the enrollment
 * request and for an operator to approve it. It matches the wait setup always
 * had (300 one-second polls), but is now measured on the clock: a vault that
 * answers each request slowly can no longer stretch it.
 */
export const ENROLLMENT_WAIT_MS = 300_000
/** The pause between polls while a created request waits for approval. */
const APPROVAL_POLL_MS = 1000
/**
 * Pauses between proposals the vault failed to accept for a reason worth
 * retrying; the last value repeats until the overall wait runs out.
 */
const PROPOSE_BACKOFF_MS = [1000, 2000, 4000, 8000, 16_000, 30_000] as const

/** Vault codes are short snake_case words; anything else is shown as `unknown`. */
function safeCode(code: string | undefined): string {
  return code && /^[a-z][a-z0-9_]{0,63}$/.test(code) ? code : 'unknown'
}

/** Why a host's enrollment ended without a token. */
export type HostNotEnrolledReason =
  | 'connection-failed'
  | 'unsupported-vault'
  | 'request-not-created'
  | 'approval-pending'
  | 'refused'
  | 'invalid-request'
  | 'local-files'
  | 'incomplete'

/**
 * Thrown when setup could not finish the host's enrollment: the vault could
 * not be reached, it cannot enroll plugins, it refused the request, it never
 * created one, approval never came before setup stopped waiting, a local file
 * operation failed (`local-files`), or enrollment failed in another way (`incomplete`).
 * Setup can then report the host as not connected without reading its files.
 * The message is fixed text built only from vetted values, never from what
 * the vault or client threw. `lastErrorCode` is the last enrollment error code
 * setup saw, from the vault or from the client's transport (for example
 * `transport_error`), for diagnostics; it carries no secret.
 * `path` and `code` are the enrollment path and filesystem code for `local-files`.
 */
export class HostNotEnrolledError extends Error {
  readonly reason: HostNotEnrolledReason
  readonly lastErrorCode?: string
  readonly path?: string
  readonly code?: string
  constructor(
    message: string,
    details:
      | {
          reason: Exclude<HostNotEnrolledReason, 'local-files'>
          lastErrorCode?: string
        }
      | { reason: 'local-files'; path: string; code: string },
  ) {
    super(message)
    this.name = 'HostNotEnrolledError'
    this.reason = details.reason
    if (details.reason === 'local-files') {
      this.path = details.path
      this.code = details.code
    } else if (details.lastErrorCode !== undefined) {
      this.lastErrorCode = safeCode(details.lastErrorCode)
    }
  }
}

function localEnrollmentError(
  error: unknown,
  host: SetupHost,
): HostNotEnrolledError | undefined {
  const failure = enrollmentFileFailure(error)
  if (!failure) return undefined
  const { path, code, operation, unsafe, token } = failure
  const where = `${path} (${code})`
  const action = unsafe ? 'use' : operation
  const fix = unsafe
    ? 'Use a local folder that only you, the system or administrators can change, on a drive that keeps file permissions, and make sure the path does not go through a link'
    : code === 'EROFS'
      ? 'Use a folder on a writable drive'
      : operation === 'read'
        ? 'Make sure your user can read the file and reach its folder'
        : 'Make that folder writable for your user, or fix its permissions'
  const message =
    token === 'not-saved'
      ? `The vault approved the connection, but setup couldn't save its token at ${where}, so ${host} isn't connected. ${fix}, then rerun setup and approve the new request.`
      : token === 'saved'
        ? `Setup can't ${action} ${where} after saving the token for ${host}. ${fix}, then rerun setup.`
        : `Setup can't ${action} ${where}, so it didn't connect ${host}. ${fix}, then rerun setup.`
  return new HostNotEnrolledError(message, {
    reason: 'local-files',
    path,
    code,
  })
}

function approveCommand(requestId: string, name: string): string {
  return `ck auth enroll approve --request-id ${requestId} --name ${name}`
}

/** Enroll an independently revocable host; plugin callbacks choose its credential store and account permissions. */
export async function connectSetupHost(
  plugin: SetupPlugin,
  host: SetupHost,
  io: SetupIO,
  terminal: MenuTerminal,
  fence: (() => Promise<void>) | SetupProcessGuard,
): Promise<SetupEnrollmentAccess | undefined> {
  if (hasVaultHost()) throw new Error(VAULT_HOST_CONNECT_REFUSAL)
  const {
    name,
    displayName,
    requestedGrants,
    grantFallback,
    paths: input,
  } = plugin.vault.hosts[host]
  const paths = hostEnrollmentPaths(input)
  const guard =
    typeof fence === 'function' ? new SetupProcessGuard(fence, io.now) : fence
  // Fail before connecting; an uninterrupted caller inspection is sufficient.
  await guard.check({ reuse: true })
  const client = await (io.connect ?? connectClaustrumEnrollmentClient)({
    connectionFile: plugin.vault.connectionFile,
    handshakeTimeoutMs: 2000,
  }).catch(() => {
    throw new HostNotEnrolledError(
      'Claustrum connection failed; start ck and rerun setup.',
      { reason: 'connection-failed' },
    )
  })
  const now = io.now ?? (() => performance.now())
  const wait = io.wait ?? delay
  try {
    const manager = new ClaustrumEnrollmentManager({
      proposedName: name,
      displayName,
      requestedGrants,
      paths,
      // Each tick of the wait below checks the fence once, just before
      // reconcile proposes or polls. Checking again inside every vault call
      // doubled the process listings per tick, and on Windows each listing
      // starts PowerShell.
      client,
      writeTokenFile: async (path, file) => {
        // Writing the token is what connects the host: check once more.
        await guard.check()
        await guard.step(() =>
          enrollmentFileOperation(
            path,
            'write',
            () => writeEnrollmentTokenFile(path, file),
            'not-saved',
          ),
        )
      },
    })
    const initial = await manager.status()
    if (initial.state === 'approved') {
      printLine(
        terminal,
        `Already connected as ${initial.approvedName ?? initial.proposedName}.`,
      )
      const access = await confirmEnrollmentAccess(
        client,
        initial,
        paths.tokenPath,
        requestedGrants,
      )
      if (access)
        for (const line of enrollmentAccessLines(access, grantFallback))
          printLine(terminal, line)
      return access
    }
    printLine(terminal, `Asking the vault to connect ${name}…`)
    const deadline = now() + ENROLLMENT_WAIT_MS
    let printedRequest: string | undefined
    let lastCode: string | undefined
    let reportedCode: string | undefined
    let failedProposals = 0
    let consumedHandled = false
    for (;;) {
      // Reconcile may create or update the host's enrollment state.
      await guard.check({ reuse: true })
      let status = await guard.step(() => manager.reconcile())
      // Once per run: a vault that answers every request this way must not make
      // setup send requests in a loop.
      if (!consumedHandled && isConsumedEnrollment(status)) {
        // The reset deletes the host's enrollment state.
        await guard.check({ reuse: true })
        const reset = await guard.step(() =>
          resetConsumedEnrollment(paths, name),
        )
        if (reset !== 'busy') {
          consumedHandled = true
          if (reset === 'reset') {
            printLine(terminal, UNSAVED_APPROVAL_MESSAGE)
            // Later messages must not name the used-up request or its errors.
            printedRequest = undefined
            lastCode = undefined
            reportedCode = undefined
          }
          // Reconcile sends the new request, or reports what is there now.
          continue
        }
        status = { state: 'busy' }
      }
      if (status.state === 'approved') {
        printLine(terminal, `Connected ${host} to Claustrum.`)
        const access = await confirmEnrollmentAccess(
          client,
          status,
          paths.tokenPath,
          requestedGrants,
        )
        if (access)
          for (const line of enrollmentAccessLines(access, grantFallback))
            printLine(terminal, line)
        return access
      }
      if (
        status.state === 'unavailable' &&
        status.code === UNSUPPORTED_ENROLLMENT_CODE
      )
        throw new HostNotEnrolledError(UNSUPPORTED_VAULT_MESSAGE, {
          reason: 'unsupported-vault',
          lastErrorCode: status.code,
        })
      if (status.state !== 'pending' && status.state !== 'busy')
        throw new HostNotEnrolledError(
          'Claustrum enrollment refused; inspect its status with ck before rerunning setup.',
          {
            reason: 'refused',
            ...('code' in status && { lastErrorCode: status.code }),
          },
        )
      let pause = APPROVAL_POLL_MS
      if (status.state === 'busy') lastCode = 'busy'
      else if (status.retryCode) lastCode = status.retryCode
      if (status.state === 'pending' && status.requestId) {
        failedProposals = 0
        if (status.requestId !== printedRequest) {
          if (!/^[a-zA-Z0-9_-]+$/.test(status.requestId))
            throw new HostNotEnrolledError('Invalid enrollment request id.', {
              reason: 'invalid-request',
            })
          printedRequest = status.requestId
          printLine(terminal, 'Waiting for approval. In another terminal, run:')
          printLine(terminal, `  ${approveCommand(status.requestId, name)}`)
          printLine(
            terminal,
            `Enrollment files: ${paths.statePath}, ${paths.tokenPath}`,
          )
        }
      } else if (status.state === 'pending' && status.retryCode) {
        // No request id came back. Back off instead of asking
        // again every second, and say so once per distinct code.
        pause =
          PROPOSE_BACKOFF_MS[
            Math.min(failedProposals, PROPOSE_BACKOFF_MS.length - 1)
          ] ?? APPROVAL_POLL_MS
        failedProposals++
        const code = safeCode(status.retryCode)
        if (code !== reportedCode) {
          reportedCode = code
          printLine(
            terminal,
            `The vault has not created the request yet (${code}); retrying.`,
          )
        }
      }
      const remaining = deadline - now()
      if (remaining <= 0) break
      await guard.step(() => wait(Math.min(pause, remaining)))
      // Approval waits allow a host to start before the next reconcile.
      await guard.check()
    }
    if (printedRequest)
      throw new HostNotEnrolledError(
        `Claustrum approval is still pending. In another terminal, run: ${approveCommand(printedRequest, name)} and then rerun setup.`,
        {
          reason: 'approval-pending',
          ...(lastCode !== undefined && { lastErrorCode: lastCode }),
        },
      )
    const code = safeCode(lastCode)
    throw new HostNotEnrolledError(
      `The vault never created the enrollment request (last error: ${code}). Check that ck is running, then rerun setup.`,
      { reason: 'request-not-created', lastErrorCode: code },
    )
  } catch (error) {
    if (
      error instanceof ProcessFenceViolationError ||
      error instanceof ProcessInspectionError ||
      // Built above from fixed text and vetted values only.
      error instanceof HostNotEnrolledError
    )
      throw error
    const local = localEnrollmentError(error, host)
    if (local) throw local
    // Enrollment exceptions can carry request secrets or bearer tokens; never
    // display them. Only a vetted error code goes into the diagnostics.
    const code = (error as { code?: unknown } | null)?.code
    throw new HostNotEnrolledError(ENROLLMENT_INCOMPLETE_MESSAGE, {
      reason: 'incomplete',
      ...(typeof code === 'string' && { lastErrorCode: code }),
    })
  } finally {
    client.close()
  }
}
