import type { LimitSignal } from './types.js'

/**
 * Why an OpenCode 2 auth hook refused a request.
 *
 * - `no-account`: the adapter had no account to offer for this request, so
 *   the request is stopped before the host picks a transport. Also used when
 *   session forgetting or installation disposal revokes an in-flight auth
 *   selection: that selection no longer has an account it may send under.
 * - `host-credential-on-wire`: after every rewrite, a header still carried
 *   one of the host's placeholder credentials. Sending it would leak a
 *   non-routable value to the provider and fail with a confusing error.
 * - `placement-refused`: an opt-in placeholder gate found the placeholder in
 *   multiple headers or outside the credential location it can serve. No
 *   account has been selected and no account headers have been read.
 */
export type OpenCode2AuthFailureKind =
  | 'no-account'
  | 'host-credential-on-wire'
  | 'placement-refused'

export class OpenCode2AuthError extends Error {
  readonly kind: OpenCode2AuthFailureKind
  readonly providerID: string
  readonly sessionID: string
  readonly requestKind: string

  constructor(details: {
    kind: OpenCode2AuthFailureKind
    providerID: string
    sessionID: string
    requestKind: string
    message?: string
  }) {
    super(
      details.message ??
        `${details.providerID} ${details.requestKind} request refused (${details.kind})`,
    )
    this.name = 'OpenCode2AuthError'
    this.kind = details.kind
    this.providerID = details.providerID
    this.sessionID = details.sessionID
    this.requestKind = details.requestKind
  }
}

/**
 * Thrown by an adapter's `accountHeaders` when it knows, before anything is
 * sent, that the account can't serve because of a limit the provider reported.
 * With `limit.exhausted`, the installer asks `chooseAccount` for another
 * account instead of failing the request.
 */
export class AccountLimitError extends Error {
  readonly limit: LimitSignal

  constructor(message: string, limit: LimitSignal) {
    super(message)
    this.name = 'AccountLimitError'
    this.limit = limit
  }
}

/**
 * Thrown by an adapter's `accountHeaders` when the account can't serve until a
 * person acts, for example because its login needs a new sign-in. Nothing was
 * sent and no limit was met. The installer asks `chooseAccount` for another
 * account, and the request fails with this error when there is none or when it
 * continues a reply that this account has shown.
 */
export class AccountUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AccountUnavailableError'
  }
}
