# Vault access inside Thalamus

Thalamus starts a host with `CORTEXKIT_VAULT_HOST=thalamus`. Only that exact
value selects host authority. Use the `/claustrum` export
`vaultAuthority(paths: ClaustrumEnrollmentPaths, proposedName: string):
Promise<'host' | 'vault' | 'local' | 'unreadable'>` instead of
`enrollmentAuthority`. The latter is unchanged for compatibility. Read authority
per operation, including the final check before using a credential. Anything but
`local` is exclusive vault mode: local accounts must stay dormant even when the
host's vault is unavailable.

The host installs `globalThis[Symbol.for('cortexkit.vault')]`, a synchronous
function `(pluginId: string) => ClaustrumScopedClient`. Common-auth looks it up
at each connection, not at import, so a bridge that loads later can recover.
An accessor without the marker is ignored. With the marker, a missing or
throwing accessor means vault unavailable, never local mode.

## Connection options

`ClaustrumConsumerOptions` and `ClaustrumDiscoveryHubOptions` accept
`pluginId?: string` and `connect?: () => Promise<ClaustrumScopedClient>`.
For the default host connection supply the enrollment-name prefix:

- `openai-auth`
- `anthropic-auth`
- `antigravity-auth`
- `claustrum-auth`

Under host authority the relay is the only vault transport. Supply `pluginId`
for hosted operation and a native `connect` callback if the same consumer or hub
must connect to the vault outside Thalamus. The native callback is ignored while
hosted, and no native connector is created by default. A missing plugin id makes
the hosted connection unavailable; it never falls back to native `connect`.
The existing `tokenPath` remains the plugin's normal per-host path, but no token
file is read under host authority.

Direct `ClaustrumScopedCustody` callers may omit `client` and supply
`pluginId?: string` for the same host default. Under host authority an explicit
client is accepted only if `connectVaultHost` returned it; a native client is
refused with `ClaustrumUnreachableError`, without opening another connection.
Outside host authority explicit clients work as before.
For callers that also need the client's insula transport, `/claustrum` exports
`connectVaultHost(pluginId?: string): ClaustrumScopedClient`. Call it once per
connection with the plugin id and pass the wrapped client to custody. If the
client supplies `insula`, call `acquireInsulaQuotaSource(client.insula, tokenPath)`
and call the returned `release` when done with the source. The resolved
`client.insula.connectionFile` and `tokenPath` form its sharing key; acquisition
reads neither file. Use this connector instead of reading the global directly.
With no marker or plugin id it throws `ClaustrumUnreachableError` without
reading the global.
Custody's `tokenPath`/`readToken` is ignored while hosted. The empty enrollment argument
is only an interface placeholder; the host ignores it and it is never a vault
token. Do not synthesize a token or borrow another plugin's enrollment.

The host client has the existing `ClaustrumScopedClient` shape. The wrapper
forwards optional `watchScoped`, `reportUsageScoped`, `reportCondition`,
`clearCondition` and `insula` capabilities when supplied. Without a watch, the
client falls back to polling; absent reporting capabilities send no report.
Host error shapes are normalized only at this boundary. Structured vault
refusals become `ClaustrumCredentialError` without the host message, and relay
loss becomes `ClaustrumUnreachableError`. Native clients retain their original
error types.

`ClaustrumUnreachableError` has an optional, non-secret `reason`:
`host-accessor-missing` when the host accessor is not a function, or
`host-accessor-failed` when reading or calling
the accessor or wrapping its client throws. Other unreachable failures,
including a connection without the host marker or plugin id, have no reason.
The public message stays `Claustrum vault could not be reached`, the kind
stays `unavailable`, and `classifyVaultFailure` still returns `unreachable`.
A missing accessor at startup is expected to recover once the host bridge
installs; it still refuses requests until then and never permits local mode.
Plugins should log the reason alongside the fixed message to distinguish a
bridge that has not installed yet from a failed host connection.

Report a 401 on a fresh receipt with its record version and the enrollment
argument used for that send. A 401 on a kept receipt discards it locally without
reporting to the vault. During a transport outage, a matching kept receipt can
serve if it has more than 60 s left or is for a non-expiring API key. A
non-transport failure or a failed local check can discard it even without a vault
reply. Hosted receipts get the same expiry and identity checks as receipts from
a direct vault connection.

After a relay outage, direct-custody callers can obtain a new wrapped client with
`connectVaultHost(pluginId)`, confirm it can read the vault's roster, then call
`custody.replaceClient(next)` on the existing custody before closing the old
client themselves. Replace only the connection to the same vault: receipts and
kept last-good receipts survive, and a 401 on an earlier fresh receipt goes through
the new client with its original credential id, record version and enrollment
argument (empty while hosted). Open roster watches automatically restart on
`next`, keeping their existing handles; the first notice asks for discovery to
cover the unwatched gap. Usage reports also follow the new client.
`replaceClient` closes neither client; `close()`/`dispose()` still closes the
client custody currently holds. Passing that same client is a no-op, and a
disposed custody refuses replacement. Replacing the client does not replace the
insula source. If the transport changes, release the old source and acquire one
for the new transport separately. With the same key, acquisition keeps returning
the original source until its last reference is released.

## Plugin adoption checklist

Every plugin must switch its authority reads to `vaultAuthority`, and accept
`host` in OpenCode 2 login activation. On Pi, use `openPiSlot` from
`@cortexkit/common-auth/pi-slot` (it holds Pi's `auth.json` lock while it
writes) to discard the native login and replace the provider's
`auth.json` slot with the vault placeholder, just as for enrolled vault mode. The placeholder is a
non-secret sentinel from `placeholderSecret(provider)`, not a usable credential.
Disconnect clears the placeholder rather than restoring a login. If the vault
lacks the login, the operator imports it first with `ck auth import --source pi`;
plugins cannot write to the vault.

For hosted OpenCode 2, register the vault login with
`registerOpenCode2AuthMethods`. When the host invokes that login, the plugin's
`activate` callback must accept host authority and verify that the vault relay
is available. Only after `activate` succeeds does the login callback return a
placeholder for OpenCode 2 to store in the provider's auth slot. Without that
slot, OpenCode 2 does not route requests through the plugin. Do not use
`runSetup` for this activation: it refuses hosted runs before detection,
enrollment, registration or local sign-in. Its `VAULT_HOST_CONNECT_REFUSAL`
message is: “This host gets its vault accounts from Thalamus, so it can't connect
to the vault itself.”

In hosted mode, `runAccountMenu` shows **Served by Thalamus** (`VAULT_HOST_STATUS`)
and hides the built-in local login and removal actions. It does not filter
`extraActions`. Remove or disable your plugin's own Connect and Disconnect
extras under host authority.

- **openai-auth:** pass `pluginId: 'openai-auth'` to its consumer; preserve reply
  usage reports and insula through the host client. Its native `connect` may stay.
- **anthropic-auth:** while hosted, use `connectVaultHost('anthropic-auth')` once
  per connection. Give the wrapped client to direct custody and, if it supplies
  `insula`, acquire the quota source with that transport and `tokenPath`. Keep
  assertion checks; do not open a separate native vault connection. A
  direct-custody adopter that does not need the client for anything else may
  instead omit `client` and supply its `pluginId`.
- **antigravity-auth:** pass `pluginId: 'antigravity-auth'` to its consumer; use
  the host insula transport rather than opening a separate daemon connection.
  Its native `connect` may stay.
- **claustrum-auth:** pass `pluginId: 'claustrum-auth'` to its discovery hub;
  retain its classifier and per-host integration checks. Its native `connect`
  may stay.

Do not require a connection file on disk to initialize the hosted vault
consumer, or share a consumer across plugin identities. Keep each plugin's
existing writable vault state folder for roster, pins and quota. The connection
and enrollment paths still identify an insula source even though it does not
read those files when acquired.

Each plugin should pin fail-closed behavior with a test: marker present and
accessor absent must not serve, refresh, warm or poll any local account. No plugin
repository is changed by common-auth's relay support.
