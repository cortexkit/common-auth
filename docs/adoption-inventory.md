# Adoption inventory

This revision is publish-ready, not published, and does not adopt the library into any plugin. A later adoption into the openai-auth plugin must use a published npm range for `@cortexkit/common-auth` as a build-time devDependency, bundle/inline it, and verify its absence from the consumer's node_modules. No git, file or link dependency is permitted.

Only **moves** machinery and its covering tests are removed/replaced. A partial-file move does not authorize deleting policy in the same file. Origins in [sources.md](sources.md) are historical provenance labels, not required files or runtime imports; both inventories remain usable without the supplied reference tree.

## Moves and stays

Component legend: 1 rpc, 2 tui-build, 3 tui-preferences, 4 fs, 5 logger, 6 sidebar-file, plus tooling and shim. The commit identifies the plugin snapshot from which machinery was extracted, not a dependency pin. A shim is the plugin's entry wrapper. Test groups below identify subsets, not permission to remove an entire mixed-policy test file. The complete unchanged moved titles are recorded in sources.md.

| plugin | commit | component | role (moves/stays) | path | symbol or — | test path or — | test name or — |
| --- | --- | --- | --- | --- | --- | --- | --- |
| openai-auth | e6837be | 1 rpc | moves | packages/opencode/src/rpc/rpc-server.ts | startRpcServer, RpcServerHandle, RpcServerOptions | packages/opencode/src/tests/rpc-server.test.ts | Standalone server machinery titles in sources.md; integration tests stay |
| openai-auth | e6837be | 1 rpc | moves | packages/opencode/src/rpc/rpc-client.ts | createRpcClient, RpcClient, DEFAULT_RPC_TIMEOUT_MS | packages/opencode/src/tests/rpc-server.test.ts | RPC client preserves sessionId through the server apply callback; keeps the default call timeout at two seconds; apply honors a per-call timeout override |
| openai-auth | e6837be | 1 rpc | moves | packages/opencode/src/rpc/port-file.ts | PortFileEntry, isManagedRpcStateDir, isUsablePortFileEntry, writePortFile, sweepRpcState, discoverPortFile | packages/opencode/src/tests/rpc-port-file.test.ts | 18 port-file machinery titles in sources.md |
| openai-auth | e6837be | 1 rpc | moves | packages/opencode/src/rpc/notifications.ts | pushNotification, drainNotifications, isTuiConnected, resetNotificationsForTest | packages/opencode/src/tests/rpc-notifications.test.ts | Six wire-session notification titles in sources.md |
| openai-auth | e6837be | 1 rpc | moves | packages/opencode/src/index.ts | — | — | — |
| anthropic-auth | b504bc84 | 1 rpc | moves | packages/opencode/src/rpc/server-registry.ts | adoptRpcServer | packages/opencode/src/tests/rpc-server-registry.test.ts | serializes same-directory replacement and fences predecessor release; does not serialize different project directories |
| openai-auth | e6837be | 1 rpc | stays | packages/opencode/src/rpc/rpc-dir.ts | getRpcDir, resolveRpcDir | packages/opencode/src/tests/rpc-dir.test.ts | Host environment/path-resolution tests |
| openai-auth | e6837be | 1 rpc | stays | packages/opencode/src/rpc/protocol.ts | Plugin protocol types | — | — |
| openai-auth | e6837be | 1 rpc | stays | packages/opencode/src/tests/rpc-server.test.ts | Plugin integration fixtures | packages/opencode/src/tests/rpc-server.test.ts | Plugin integration tests |
| openai-auth | e6837be | 2 tui-build | moves | packages/opencode/scripts/build-tui.ts | resolveShippedSource, rewriteGeneratedImports, resolveSolidTransformPath; top-level build driver | packages/opencode/src/tests/tui-packaging.test.ts | Build/linking and emitted-set checks replaced by library linking and publish-list checks |
| openai-auth | e6837be | shim | stays | packages/opencode/src/tui/entry.mjs | default export wrapper | packages/opencode/src/tests/tui-packaging.test.ts | Packed wrapper and host-only entry checks |
| openai-auth | e6837be | 2 tui-build | stays | packages/opencode/src/tui/ | TUI source, request handlers and dialog contents | — | — |
| openai-auth | e6837be | 2 tui-build | stays | packages/opencode/package.json | Published files list | packages/opencode/src/tests/tui-packaging.test.ts | Plugin bundle/publish-list checks; update for emitted closure |
| openai-auth | e6837be | 3 tui-preferences | moves | packages/opencode/src/tui-preferences.ts | readTuiPreferencesFile, queueTuiPreferenceUpdate, watchTuiPreferences (generic machinery only) | packages/opencode/src/tests/tui-preferences.test.ts | Reader/writer/watcher machinery titles in sources.md |
| anthropic-auth | b504bc84 | 3 tui-preferences | moves | packages/opencode/src/tui-preferences.ts | readTuiPreferencesFile, queueTuiPreferenceUpdate, watchTuiPreferences | packages/opencode/src/tests/tui-preferences.test.ts | Reader/writer/watcher titles in sources.md; synchronous baseline and polling fallback borrowed |
| antigravity-auth | 44eb8fa | 3 tui-preferences | moves | packages/opencode/src/tui-preferences.ts | queueTuiPreferenceUpdate (cross-process lock and pre-rename ownership check) | — | — |
| openai-auth | e6837be | 3 tui-preferences | stays | packages/opencode/src/tui-preferences.ts | getTuiPreferencesFile, resolveOpenaiAuthPrefs; plugin key, schema, defaults and ordering policy | packages/opencode/src/tests/tui-preferences.test.ts | Host resolver, schema and ordering-policy tests |
| openai-auth | e6837be | 4 fs | moves | packages/core/src/refresh-file-lock.ts | acquireRefreshFileLock, isLostMarkerRaceError; acquisition options and handle | packages/opencode/src/tests/refresh-file-lock.test.ts | 12 acquireRefreshFileLock machinery titles in sources.md |
| antigravity-auth | 44eb8fa | 4 fs | moves | packages/core/src/file-lock.ts | assertOwned; temp+rename renewal mechanism | — | — |
| openai-auth | e6837be | 4 fs | moves | packages/core/src/atomic-write.ts | writeJsonAtomic | — | — |
| antigravity-auth | 44eb8fa | 4 fs | moves | packages/core/src/atomic-write.ts | writeJsonAtomic (staging cleanup) | — | — |
| openai-auth | e6837be | 5 logger | moves | packages/core/src/logger.ts | Level, InitLoggerOptions, initLogger, setLogLevel, redact, redactStrings, flushLogs, createLogger, flushForTest, resetLoggerForTest | packages/core/src/tests/logger.test.ts | logger levels, logger safety and logger redaction titles in sources.md |
| openai-auth | main | redaction | moves | packages/core/src/util/credential-redaction.ts | redactCredentialText, redactCredentialError, redactCredentialFrame, redactCredentialResponse | packages/core/src/tests/credential-redaction*.test.ts | All titles in the three dedicated redaction test files, copied to test/redaction/ |
| anthropic-auth | b504bc84 | 5 logger | moves | packages/core/src/logger.ts | In-memory capture sink machinery | — | — |
| openai-auth | e6837be | 5 logger | stays | packages/opencode/src/logger.ts | Host logger adapter, getLogFile, getEnvLogLevel, exit handler installation | — | — |
| antigravity-auth | 44eb8fa | 5 logger | stays | packages/core/src/logger.ts | Separate debug stream | — | — |
| openai-auth | e6837be | 6 sidebar-file | moves | packages/opencode/src/sidebar-state.ts | enqueueSidebarWrite, readSidebarState, writeMergedSidebarState, doWriteSidebarState (generic file machinery only) | packages/opencode/src/tests/sidebar-state.test.ts | Generic file/queue/merge tests replaced by sidebar-file tests in sources.md |
| openai-auth | e6837be | 6 sidebar-file | stays | packages/opencode/src/sidebar-state.ts | setSidebarState host API, getSidebarStateFile; schema and normalization policy | packages/opencode/src/tests/sidebar-state.test.ts | empty object {} returns well-formed default shape; getSidebarStateFile() returns the floor temp path, not the live default |
| openai-auth | e6837be | 6 sidebar-file | stays | packages/opencode/src/sidebar-state.ts | Quota, routing and sticky-pin policy | packages/opencode/src/tests/sidebar-state.test.ts | machine writes cannot clobber fresher main and fallback quota from disk; preserves valid active routing entries by session id; normalizes sticky assignments without retaining malformed siblings |
| openai-auth | a1edb00 | tooling | stays | scripts/check-installed-ranges.mjs | Installed dependency range check (adapted separately for the library) | — | — |
| openai-auth | a1edb00 | tooling | stays | package.json, biome.json, lefthook.yml, .github/workflows/ci.yml, .github/workflows/release.yaml | Plugin tooling and release configuration (library adapts copies separately) | — | — |
| anthropic-auth | 77e4c900 | claustrum | moves | packages/core/src/claustrum-enrollment.ts | ClaustrumEnrollmentManager, getClaustrumEnrollmentPaths, readClaustrumEnrollmentStatus, readClaustrumEnrollmentToken, resetClaustrumEnrollmentState, connectClaustrumEnrollmentClient (getHostClaustrumEnrollmentPaths becomes hostEnrollmentPaths; the env lookup stays) | packages/core/src/tests/claustrum-enrollment.test.ts | Every title, per ./claustrum below |
| anthropic-auth | 77e4c900 | claustrum | moves | packages/core/src/claustrum-scoped.ts | ClaustrumScopedCustody, isScopedCredentialRotation, decideScopedRetryAfter401 | packages/core/src/tests/claustrum-scoped.test.ts | Every title but one, per ./claustrum below |
| anthropic-auth | 77e4c900 | claustrum | moves | packages/core/src/claustrum-scoped-runtime.ts | ClaustrumScopedRuntime (as ClaustrumConsumer; fetchQuota and fetchProfile become send) | packages/core/src/tests/claustrum-scoped-runtime.test.ts | All but three titles, per ./claustrum below |
| anthropic-auth | 77e4c900 | claustrum | moves | packages/core/src/claustrum-scoped-roster.ts | projectClaustrumScopedRoster, refreshClaustrumScopedRoster (as the roster file) | packages/core/src/tests/claustrum-scoped-roster.test.ts | Five titles, per ./claustrum below |
| anthropic-auth | 77e4c900 | claustrum | moves | packages/core/src/claustrum.ts | custody tombstone helpers (as custodyPlaceholder, isCustodyPlaceholder, assertNotCustodyPlaceholder) | — | — |
| anthropic-auth | 77e4c900 | claustrum | stays | packages/core/src/claustrum.ts | connection-file detection and resolution (environment and host paths) | — | — |
| anthropic-auth | 77e4c900 | claustrum | stays | packages/core/src/accounts.ts | getClaustrumMode, account-config custody fields, Claude Code device identity | packages/core/src/tests/claustrum-scoped-roster.test.ts | Account-config persistence titles |
| openai-auth | main | claustrum | stays | packages/core/src (handle-based custody) | replaced at adoption, not moved | — | — |

**Unresolved inline registry:** the openai-auth index.ts copy was not supplied. The adoption task must locate the inline registry symbol inside its own openai-auth checkout, replace it with `adoptRpcServer`, then delete only that registry machinery. The symbol remains `—`; no guessed identifier authorizes deletion. The borrowed anthropic registry is not assumed equivalent to an unread inline implementation. Rows for other plugins document borrowed machinery, not adoption or deletion in those plugins.

## Adoption inputs: public exports and parameters

### ./setup

`@cortexkit/common-auth/setup` is a Node-compatible ESM subpath, not a plugin
bin. Each plugin's later adoption supplies its own Node bin and calls
`await runSetup(plugin, process.argv.slice(3))` after dispatching `setup`.
No prompt-library dependency is required.
The `/setup` subpath requires the `@cortexkit/claustrum-client` peer (the package's
supported floor is `>=0.6.2`), including for local sign-in and dry runs. Its
Claustrum imports are static so plugin bundlers keep the setup code in the entry
bundle rather than emit lazy chunks that a running host could lose when `dist`
is rebuilt. The three adopting auth plugins already depend on this peer.
The peer remains optional in package-wide metadata for consumers of subpaths
that do not use Claustrum; `/setup` consumers must install it.

The minimal `SetupPlugin` contract is:

```ts
import type { SetupPlugin } from '@cortexkit/common-auth/setup'

const plugin: SetupPlugin = {
  packages: { opencode: '@cortexkit/opencode-example-auth', pi: '@cortexkit/pi-example-auth' },
  version: '1.2.3', // The plugin's concrete published version, not a range.
  displayName: 'Example Auth',
  slashCommand: '/example',
  vault: {
    connectionFile, // Resolve provider-specific environment overrides in the plugin.
    hosts: {
      opencode: { name: 'example-auth-opencode', paths: { stateDir, host: 'opencode' } },
      pi: { name: 'example-auth-pi', paths: { stateDir, host: 'pi', override: piTokenPath, cwd } },
    },
  },
  signInLocal: async (host, context) => { /* provider login and local-custody checks */ },
  beforeRegister: async (host, mode, context) => { /* optional provider activation and custody checks */ },
  migrate: async (host, context) => { /* optional provider-specific migration */ },
}
```

`migrate` is optional. A plugin with nothing to migrate, such as one that only
reads credentials from the vault, leaves it out: setup then never calls it, and
a dry run omits its `Would migrate <host> using the plugin callback
(provider-specific writes).` lines. Nothing else in the output changes, and a
plugin that supplies `migrate` sees exactly the output it did before.

`vault.hosts[host].paths` is exactly the input to `/claustrum`'s
`hostEnrollmentPaths`, with separate host identities and enrollment files.
Each host can optionally supply `displayName` (also an option on
`ClaustrumEnrollmentManager`, alongside `proposedName`) for the person-facing
name proposed for approval and shown in the vault apps' Permissions page. It must
be 1–40 Unicode code points of plain text, with no control characters (Cc),
bidirectional controls or zero-width characters; invalid names throw rather than
being shortened. `/claustrum` exports `validEnrollmentDisplayName` to share this
validation. Older vaults are handled by one retry without both `displayName` and
`requestedGrants` when the proposal is refused with `invalid_params`. The name reaches the vault only
through `@cortexkit/claustrum-client` 0.17.0 or newer: older clients send just the
proposed name and request hash, silently dropping it, so a plugin that sets
`displayName` needs `^0.17.0` in its own dependency range.

Each host can also supply `requestedGrants` (likewise an option on
`ClaustrumEnrollmentManager`). For example, a plugin can request
`[{ selector: { category: 'openai-native' }, operation: 'read' }]`; common-auth
does not choose the plugin's category. The list must contain 1–4 entries, each
with operation `read` or `list` and exactly one selector: `{ category: string }`
or `{ exact: string }` for a credential id. Selector strings must be non-empty
and not whitespace-only. Invalid lists throw locally before any proposal is
sent; `/claustrum` exports `validEnrollmentRequestedGrants` for the same check.
The list reaches the wire as `requested_grants` only with
`@cortexkit/claustrum-client` 0.18.0 or newer. Older clients silently drop it,
so a plugin that sets it needs `^0.18.0` in its own dependency range, even though
common-auth retains its `>=0.6.2` peer floor. An older vault's `invalid_params`
gets just one retry with neither optional field; the enrollment status records
whether the grants were sent or dropped. The first pending proposal keeps its
original list, including across restarts: changing the list requires a new
enrollment, not a re-proposal of the pending one.

Each host can set `grantFallback: 'plugin'` beside `requestedGrants` to own the
fallback when grants were not sent with enrollment. The default, `'setup'`,
keeps setup's access messages and grant commands. With `'plugin'`, setup
suppresses that host's access output only when `requestedGrantsStatus` is
`'dropped'` or absent (for enrollments made before 0.44.0); setup enrollment
outcomes still record the access result and commands unchanged. Each access
result includes optional `requestedGrantsStatus: 'sent' | 'dropped'`, absent for
those older enrollments, while the access state remains unchanged. A
plugin choosing `'plugin'` should run its fallback only when the status is
`'dropped'` or absent, never when it is `'sent'`: sent grants reflect the
operator's choice during approval, and setup prints all access states normally
in that case.

Approval can omit the requested grants at the operator's choice. After saving
the token, setup therefore calls `listScoped` once on the same connection. It
reports the count of reachable logins for each requested selector and operation,
and omits the grant command only for access that listing confirms. An empty
listing says "Approved, but no logins are reachable yet" and prints one canonical
`ck auth grant` command per unconfirmed grant, using the actual approved name.
An older-vault fallback explicitly says the vault could not grant access with
approval and prints the same commands. A failed listing reports access as
unconfirmed, never as granted. These access results are also included in the
per-host final lines and `setupEnrollment(error)` outcomes after a later failure.

Setup proves availability by finding `ck` on PATH and handshaking the supplied
connection file within two seconds. Connect uses the existing enrollment manager,
prints the `ck auth enroll approve` command, and polls for up to five minutes;
pending requests survive for a later rerun. Requested grants can accompany
approval, but enrollment does not switch the serving store: provider-specific
grant choices, consent to use vault-backed logins in Pi, migration-path overlap checks and exclusive
vault-mode policy remain in the callbacks. `signInLocal` must reject non-local
custody before initiating login, as the existing plugins do. Callbacks are never
called during a dry run.

When setup cannot create, read or write an enrollment file or lock, it throws
`HostNotEnrolledError` with reason `local-files`, the enrollment `path`, and the
filesystem `code`. The message names the affected path without printing the
underlying exception. `lastErrorCode` still describes vault or transport errors
on the other reasons. A failure to save the one-time token after vault approval
is reported separately in the message. The vault does not hand out that token
again, so once the folder is fixed, the next setup run (full or `--enroll-only`)
sends a new request that an operator approves again. Setup does this when the
stored enrollment is `blocked` with `already_consumed`, or when its own poll
learns that code, and no token file exists. It checks this again under the
`ceremony` lock before it removes the state, prints one line about the new
request, and does it at most once per host in a run; a second `already_consumed`
ends in the usual refusal. Denials, other blocked codes, pending requests,
existing token files and unreadable files are left as they are, and
`ClaustrumEnrollmentManager.reconcile()` never replaces a blocked enrollment by
itself.

Since 0.17.0 each callback also receives a `SetupCallbackContext`:
`{ opencodeGeneration: '1' | '2' | 'both', mode: 'local' | 'claustrum', hosts }`:
the generation being registered after `--opencode` or the interactive choice,
and every host this run sets up, so the first `beforeSignIn` can check
conditions across all of them before any host changes. It also carries `piAgentDir`, Pi's agent folder resolved the way Pi does
(`PI_CODING_AGENT_DIR` with `~` expanded, else `~/.pi/agent`): Pi's own
`auth.json` is there, so plugins use it instead of their own path settings.
OpenCode 2 does not read OpenCode 1's login file, so a plugin signs in the way
the registered generation expects. Callbacks written for 0.16.0 that ignore the
argument keep working.

Cancelling any setup question (Escape or Ctrl-C) stops setup with no change;
at the vault question that is distinct from an explicit "No", which chooses
local sign-in.

A full setup dry run changes nothing, so it previews running hosts with
`previewRunningHosts`: on Windows that skips the PowerShell query for Node and
Bun command lines, because PowerShell writes a startup cache into the user's
profile, and only reports how many Node or Bun programs are running. A real
full setup run does the full inspection. `--enroll-only` does neither.

The process fence names a host from the program a process runs, or the script
a Node or Bun runtime was started with (skipping runtime options and their
values, and `bun run`); other arguments never count. `ps` prints arguments
unquoted, so on macOS and Linux a program or script path containing spaces is
not recognized. npm and Bun install OpenCode and Pi under paths without spaces;
Windows reads quoted command lines and has no such limit.

The optional `beforeSignIn(host, context)` runs on a real run for each host
after the host, mode and generation are chosen and before the vault ceremony
or `signInLocal`, while nothing has changed yet. Rejecting stops setup for that
host with no enrollment, authority change or registration; use it for consent
(for example before moving an existing Pi login aside) or other preconditions.
A dry run prints it instead of calling it. Provider category grants belong in
`beforeRegister(host, 'claustrum', context)`: the shared vault Connect runs
only the enrollment ceremony.

The shared flow detects and reports hosts and offers a toggle multiselect with
found hosts preselected. Full setup refuses while OpenCode, LiteCode or Pi is
running. It chooses vault or local sign-in, runs `beforeRegister(host, mode)`,
registers, migrates (when the plugin supplies `migrate`), and prints a next step.
The process check runs again between side effects and before atomic config
publication. Failed or malformed process inspection stops a real full setup
run; a full setup dry run only reports active hosts or inspection failure and
proceeds with its no-mutation plan.

Before replacing an OpenCode config, setup checks that its bytes (or absence)
still match the registration plan. If the file has changed, setup plans again
once; if it changes again, setup leaves the latest save in place and asks the
operator to run setup again.

For a real registration, setup holds a per-profile lease through `beforeRegister`,
registration and migration. All plugins use the same lease at
`<state>/cortexkit/setup-locks/<key>`, where `<key>` is the first 16 hex digits of
the SHA-256 of the config folder's real path. For a new profile, setup resolves
the nearest existing ancestor and appends the missing path components. The state
directory is `XDG_STATE_HOME` if set, otherwise
`~/.local/state` on Linux and macOS or `%LOCALAPPDATA%` on Windows. Keeping the
lease in user state means the config folder's parent doesn't have to be private.
Setup waits up to five seconds for a held lease before refusing. Dry runs do not
acquire a lease or create its directory.

On Windows, each real fence uses one PowerShell
`Get-CimInstance Win32_Process` query for host and runtime images, recognizing npm
Pi/OpenCode entry scripts from Node/Bun command lines. A missing completion marker,
malformed row or unreadable runtime command line fails closed. The full process
listing uses `tasklist /FO CSV /NH` (accepting its idle PID 0 row), then a CIM
command-line query for other Node/Bun processes; a dry-run preview uses only
tasklist. Both CIM queries prefer `<ProgramFiles>\PowerShell\7\pwsh.exe` when it
is a regular file, else use
`<SystemRoot>\System32\WindowsPowerShell\v1.0\powershell.exe`. Tasklist runs from
`<SystemRoot>\System32\tasklist.exe`. All paths are absolute: no PATH or
current-directory program search. The fence takes `SystemRoot` (else `windir`,
else `C:\Windows`) and `ProgramFiles` (else `C:\Program Files`) from its supplied
environment, or the process environment if none is supplied.

CIM gets 45 seconds for pwsh on any architecture and for Windows PowerShell 5.1
on x64. Only 5.1 on ARM64 gets 90 seconds, based on measured 22–44 second process
queries. `PROCESSOR_ARCHITEW6432` takes precedence over `PROCESSOR_ARCHITECTURE`
to recognize native ARM64 even under an emulated runtime. Setup prints a warning
before every slow ARM fallback check and recommends installing PowerShell 7.
CIM inspection records and `ProcessInspectionError` include `program` (`pwsh` or
`powershell`); the existing refusal text is unchanged. The exported
`listSetupProcesses` returns the unfiltered snapshot (including the current
process) for inspection tests; callers must not print its command-line arguments.
Process diagnostics retain only recognized executable names, not arguments.

Flags: `--yes`, `--dry-run`, `--claustrum`, `--no-claustrum`, `--login`,
`--opencode=1|2|both`, `--host=opencode|pi`, and `--enroll-only`.
`--host` also takes its value as the next argument: `--host pi` and
`--host opencode` are the same as `--host=pi` and `--host=opencode`. A
`--host` with no value after it, or with any other value, refuses with the
fixed message below. `--opencode` keeps only the `=` form.
`--host` is repeatable (not a comma list): `--host=opencode --host=pi` selects
both, with duplicates ignored. It bypasses the host picker and selects only
requested hosts, in OpenCode/Pi order. Unknown or unavailable hosts refuse with
the fixed message `Requested setup host is unknown or unavailable. Use
--host=opencode or --host=pi with a detected host.` A Pi folder without its CLI
is unavailable. `--host` works with `--yes`, `--opencode=1|2|both`, and
`--dry-run`; a dry run's final summary names the selection. Without `--host`,
interactive selection is unchanged and `--yes` selects all found hosts.
`--yes` does **not** implicitly authorize vault enrollment.
`--login` chooses local sign-in and conflicts with
`--claustrum`; the two Claustrum flags also conflict. Without a TTY, `--yes` is
required. A Pi agent folder counts as installed but registration still requires
its CLI on PATH. Dry runs print exact shared config paths and contents,
enrollment paths, the Pi install command, and which opaque plugin callbacks
would run. Temporary, isolated version-probe profiles are removed; the user's
profile and callback-owned files are not changed.

`setupUsage(options?)` returns these flags as help text, one per line under
`Flags:`, with a short description of each; `setupUsage({ command:
'example-auth setup' })` puts `Usage: example-auth setup [flags]` and a blank
line in front. The parser and `setupUsage` read the same flag table, so the
help never lists a flag setup refuses or leaves out one it accepts. The shared
parser has no `--help`: a plugin's bin checks for `--help` or `-h` before
calling `runSetup`, prints `setupUsage()` and any lines of its own, and exits 0
without detecting or changing anything. Any other unknown argument, including
`--help` reaching `runSetup`, refuses before detection with `Unknown setup
argument: <arg>. Run the plugin's own setup --help to list the flags setup
accepts.`; before this the message ended after the argument.

`--enroll-only` implies vault mode and requires an available Claustrum vault,
with or without `--claustrum`. It conflicts with `--login` and
`--no-claustrum`, refusing with `--enroll-only and --login cannot be used
together.` or `--enroll-only and --no-claustrum cannot be used together.`
It still runs `beforeSignIn` preconditions, proposes enrollment and waits for
approval, writing the selected hosts' enrollment state and token files. It
does not plan or validate registration config, call `beforeRegister` (vault
activation/category grants), register either plugin, or call `migrate`.
The final report says that no host config or plugin registration was written
and tells the user to register the plugin themselves and enable vault access
as required by the plugin. A dry run reports just enrollment and preconditions,
without any writes. Failure outcomes from `setupEnrollment` are unchanged.
It does not check for running hosts, even in a dry run. The enrollment state
and token files are the same ones in-app Connect writes while the host is running.
Callbacks receive `context.enrollOnly` and must avoid other changes a running host could observe.

OpenCode uses `OPENCODE_CONFIG_DIR`, else `XDG_CONFIG_HOME/opencode`, else
`~/.config/opencode` on **all** OSes. A config folder alone, an AFT Desktop
marker, or `opencode` or `opencode2` on PATH proves installation, independently of
the version probe's success. Windows PATH lookup prefers `.exe`, `.cmd`, `.bat`
to npm's extensionless POSIX shim, and version/install batch launches use fixed
arguments through `cmd.exe /d /s /c`. Shell-expanding launcher paths or arguments refuse.
Pi honors `PI_CODING_AGENT_DIR`, including `~` and `file://` overrides.

Generation inference never starts OpenCode: it reads npm launcher targets and
owning package metadata, shared targets and the `opencode2` name. An unclassified
CLI, config-only or Desktop-only installation infers v2 from an existing plural
`plugins` key; otherwise it defaults to v1. Conflicting v1/v2 evidence prompts
interactively and refuses with `--yes` unless the generation flag is supplied.
The flag overrides inference everywhere. An end-to-end test against OpenCode
2.0.22 uses a package whose root exports the OpenCode 1 plugin, with a `./server`
entry for OpenCode 2. Registered only under `plugin`, the package's server entry
loads and fires a model hook in OpenCode 2. Consequently `both` uses the single
compatible `plugin` registration plus TUI config, not two config roots.

V1 writes `plugin` in OpenCode and TUI config; v2 writes `plugins` in OpenCode
config only. Existing `.jsonc` is preferred to `.json`; absent files get a
minimal schema config. JSONC edits preserve unrelated comments and whitespace,
replace any version of the package, preserve tuple/object options, remove
duplicates and remove the package's entry from the alternate key. Other
plugins' entries are never removed. Setup's ordinary-config writer stages and
atomically replaces each config so readers never see a partially written file.
Existing POSIX file modes are preserved; Windows configs inherit the parent
folder's ACL without a protected DACL. Sharing-related Windows rename failures
retry for about two seconds, rechecking that OpenCode/Pi are stopped before each attempt.
Actual enrollment and credential secrets still use their private writers; setup
does not weaken their permissions. Pi is
registered by its resolved `pi install npm:<package>@<version>` command.
On install failure, the `./setup` subpath exports `SetupCommandError` with
`step`, `exitCode`, `signal`, and a `stderrTail` capped at 4 KiB of UTF-8 and
scrubbed by the shared credential redactor; its user-facing message is unchanged
except for the vault lines below.
Common-auth writes no diagnostic file, so a plugin chooses whether and where to
retain the error details.

Since 0.19.0, when a vault-mode setup fails after enrollment began for any
host, setup says which hosts are connected to the vault, because an approved
host stays enrolled when a later step fails. It prints one line per selected
host to the setup terminal, in setup order: `OpenCode: connected to the vault`,
`Pi: not connected` or `Pi: unknown, check with ck auth status`. It then
rethrows the original thrown value untouched: the same value, never read,
rewritten, wrapped or stringified, so a getter, a proxy, a thrown string or an
error classified by its exact message behaves exactly as without setup in
between. When the thrown value is an object, `setupEnrollment(error)` returns
the same outcomes as `{ host, outcome }` entries (`SetupHostEnrollment`, with
`outcome` `'enrolled' | 'not-enrolled' | 'unknown'`), kept beside the value
rather than on it; for a thrown primitive, or when there are none, it returns
`undefined`, and the printed lines are the only report. A failure while
working out or printing the report is ignored, so it never replaces the
original failure. The record belongs to the copy of the module that ran
`runSetup`, so a plugin that bundles common-auth must import `setupEnrollment`
from the same bundle as `runSetup`.
The outcomes are what setup recorded while it ran: `enrolled` once approval
landed and the token was written, `not-enrolled` for a host setup never asked
or whose enrollment the vault refused, could not be reached for, or never
approved before setup stopped waiting. Only a host whose enrollment was in
flight when setup failed is checked afterwards, by reading its enrollment files
once with `enrollmentAuthority`: `vault` reads as connected, `local` as not
connected, and an unreadable result stays `unknown`. A host is never re-probed
otherwise, so a host setup did not reach reads `not connected` even if an
earlier run enrolled it. A failure before any enrollment began, a local-mode
failure, a cancelled vault question and a successful setup are unchanged: no
lines and no record.

`runSetup` returns `{ hosts, dryRun, mode, detection }` and throws on refusal;
the bin owns exit codes. Optional `SetupIO` provides the existing menu terminal,
environment, platform/home/cwd and injectable filesystem, command runner,
process fence, enrollment connection and polling delay for tests. The subpath
also exports detection, registration and fence helpers and their types; it
does not depend on a Bun runtime, OpenTUI or a provider plugin.

All ten subpaths are ESM, with `dist/<subpath>/index.js` and adjacent `index.d.ts` targets. Since 0.1.1, `/fs` also exports the try-once lock underneath `withLock`, `acquireRefreshFileLock({name, ttlMs, path, renew?, renewIntervalMs?, onStep?})`, which returns a `{release, assertOwned}` handle or `null` when the lock is held, and `isLostMarkerRaceError`. It is for callers that hold a lock across several steps or poll rather than wait; openai-auth's refresh leases use it to retain exclusive ownership across a provider request and its token write-back. The adopting plugin supplies its file paths, directory prefixes, registry key, preferences key, logger channels and schema/merge policy.

### ./rpc

(0.9.4) The `applyDeadlineMs` timer no longer keeps the process alive on its own: once `stop()` has closed the connections, an `apply` handler that never settles does not hold the process open until its deadline. The deadline still answers a live request as before; the handler itself is still not cancelled.

(0.9.3) `./rpc/client` exports only the client side (`createRpcClient`, `discoverPortFile`, `DEFAULT_RPC_TIMEOUT_MS` and their types) and loads only the client and port-file modules, so a sidebar process can talk to its server without loading the server, its notification queue or the server registry. The same functions stay exported from `./rpc`.

(0.9.2) RPC discovery files containing server tokens are published by renaming unpredictable, exclusively created staging files with descriptor-enforced 0600 permissions; an existing staging name rejects the write without publishing or removing that existing file.

Default pending parsing (0.9.1) rejects present cursors that are not non-negative safe integers and present sessions that are not strings with 400 `invalid params`, while preserving absent cursors as 0, empty-string sessions, and the existing `requireSession` check; plugins can instead supply `parsePending` over the raw parsed JSON value, including non-object bodies and throw `RpcRequestError` for their own 4xx wire response (other parser errors return 400 `invalid params`).
Exactly one of synchronous `drain` or `drainAsync` is required (0.9.1), with `RpcServerAsyncOptions` describing the async alternative without changing `RpcServerOptions['drain']`; async failures log at warn and return 500 `drain failed` without exposing the exception message.
Server `stop()` (0.9.1) closes the listener and destroys tracked sockets, so unfinished requests cannot delay shutdown. The port file is removed only if its port and token still identify this server so a successor's registration is not deleted.

Server `stop()` also closes peers that sent incomplete headers: it calls `closeAllConnections` before `close()`, because Bun's `close()` disables `closeAllConnections` and such peers may not have reached the tracked connection set.

Runtime exports:
- `pushNotification(scope, payload, sessionId?)`, `drainNotifications(scope, lastReceivedId?, sessionId?)`, `isTuiConnected(scope, sessionId)`, `resetNotificationsForTest(scope)`, `isSessionId(value)`, `RpcSessionRequiredError`. Scope is `{ rpcRoot, directoryPrefix, registrationSessionId, requireSession? }`; payload is `{ command, text, knobs }`; wire sessionId remains optional unless the scope is strict.
- **Strict sessions (library decision: opt-in).** By default a drain with no session returns every session's notifications and a push with no session reaches every session; openai-auth drains from one process-wide TUI scope and relies on that, so making strict the default would change its behaviour. A plugin that needs per-session isolation (anthropic-auth's native drain rejects a missing session) sets `requireSession: true` on the scope and `requireSession: true` on `startRpcServer`. The strict scope then throws `RpcSessionRequiredError` on a push or drain whose session is absent or empty, a drain returns only that session's notifications (the strict queue holds no session-less ones), and the strict queue is separate from the same scope without the flag. The server answers a `pending-notifications` call whose `sessionId` is absent, empty or not a string with 400 `{error: 'session required'}` and never calls `drain`. A plugin must not alias a mandatory-session drain to the lenient default.
- **Sessionless drain (added in 0.8.0, opt-in).** `NotificationScope.sessionlessDrain` is `'all'` (default, the behaviour above, which openai-auth relies on) or `'broadcast-only'`. In `'broadcast-only'` a drain with no session returns only broadcasts (notifications pushed without a session), never a session's targeted ones, and `isTuiConnected(scope, undefined)` is true while any drain on the queue, with or without a session, happened less than 3000 ms ago (live at +2999 ms, dead at +3000 ms). `isTuiConnected` now takes `string | undefined`; the argument stays required, and a default scope still answers false without a session. **Acknowledged broadcasts follow antigravity-auth:** after a sessionless ack in `'broadcast-only'` the acknowledged broadcasts are dropped from the queue, so a later session drain no longer sees them (`['session-b']`, not `['broadcast','session-b']`); targeted notifications are never consumed by a sessionless ack. The default mode keeps every notification on a sessionless ack. The option applies to each call made with the scope and does not split the queue, unlike `requireSession`.
- A handler that throws is answered 500 `{error: 'internal error'}`; the exception text goes only to the plugin's log channel (`rpc request failed`), since it can quote a request or a credential. **Since 0.8.0** a handler (`apply` or `drain`) can throw the exported `RpcRequestError(status, message)` (status must be an integer 400..499, otherwise the constructor throws `RangeError`) to answer that status with `{error: message}`; its message is sent on the wire, so the plugin writes it for the client. Anything else, including an error with a `status` field, still answers 500.
- **Request boundary fixes (0.8.0, default).** A body that is not JSON answers 400 `{error: 'invalid json'}` (was 500 plus a warn). A body over the 1 MB cap answers 413 `{error: 'body too large'}` with `connection: close`, with streamed overflow read and discarded so the uploader can finish; a declared `content-length` over the cap is refused before reading and its socket is half-closed once the 413 response finishes, while discarding incoming data. For declared oversize, the server destroys the refused connection when its request body ends or after a fixed two-second linger bound (matching the default request-delivery timeout), and clears the timer on close. This stops Bun 1.3.14 fetch reuse of refused connections while delivering complete 413 JSON to measured slow declared-length uploaders. Streaming overflow also discards incoming bytes, but sends complete 413 JSON with an explicit `content-length` before waiting for the upload to end and finishing the response. Deferring response finish prevents Bun 1.4.4 from closing the socket while the client is still sending, and avoids the EPIPE observed with immediate destroy on Bun 1.4.2. An early response can still cancel a Bun node:http uploader's write side; callers must consume the response even when subsequent writes are rejected. The sidebar raw-socket client already opens a new socket per call and is unchanged. Routing uses the URL pathname, so `/rpc/pending-notifications?probe=1` and `/health?x=1` reach their method (was 404). openai-auth's client already turns any non-2xx answer or a connection error into its fallback, so its behaviour is unchanged.
- **`applyDeadlineMs` (0.8.0, opt-in).** When set, an `apply` handler still running at the deadline is answered 504 `{error: 'handler deadline exceeded'}` at about that time; the handler is not cancelled and its later result or failure is discarded. Unset (the default), only the socket inactivity timeout `timeoutMs` (90 s) bounds a handler, by destroying the socket. The 90 s and 2 s defaults are unchanged; antigravity-auth's own deadline is 120 s, which it passes explicitly.
- **Port files (0.8.0, default).** An entry is usable only if its body PID equals the PID in its file name (`port-<pid>.json`), is a positive safe integer, its port is an integer in 1..65535, and its token is a non-empty string. Unusable entries are ignored by discovery and removed by the sweep, as malformed ones already were. A PID that is not a positive safe integer is never probed with `process.kill` (0 and negatives address process groups). A failed write removes its temp file (it holds the server token), and a server whose port-file write fails at start closes its listener and leaves no temp file. `writePortFile` always writes a well-formed entry, so openai-auth's files are unaffected.
- **Exact PID (0.8.0, opt-in).** `discoverPortFile(dir, expectedPid, { exactPid: true })` returns the expected PID's live entry or null, never another live entry; with no expected PID it returns null. `createRpcClient(dir, expectedPid, onSelected, { exactPid: true })` uses it on every call, so no request ever goes to another server: a call with no matching server returns its fallback without opening a socket. Without the option both still fall back to the newest live entry.
- **Cached selection (0.11.4).** A client reuses the server it validated, per resolved directory, expected PID and `exactPid`, while that server's port file is unchanged (same path, inode, modification time and token); it does not rescan the directory on every call. A connection refused before any request was sent, or a 401, 403, 404 or 410 answer, drops the cache, rediscovers, and resends once in the same call, and only to a different server. A 5xx answer (including the 504 an apply past its deadline returns, whose handler may still be running) and any failure after the connection opened are never resent. `exactPid` still refuses rather than falling back. Additive surface in 0.11.4: `portFileIdentity(dir, entry)` from `./rpc` (the identity the cache compares), and the `discover` option on `RpcClientOptions`, a test seam that replaces `discoverPortFile` and is not meant for plugins. `./rpc/client` exports are unchanged.
- **`onSelected` is a report, not a gate (0.8.0).** It counts as reported only after it returns: an observer that throws rejects that call before any request is sent and is called again on the next call. Once one call of it has returned, later calls do not consult it. A plugin that must never reach another server uses `exactPid`, not a throwing observer.
- **Direct loopback RPC.** The RPC client connects to `127.0.0.1` via `node:net`, so no runtime HTTP proxy configuration can receive its bearer token (including Bun 1.3.14 and Node's `NODE_USE_ENV_PROXY`). Each call writes one HTTP/1.0 JSON POST with `Connection: close`. It completes and destroys the socket once exactly Content-Length bytes arrive (rejecting any overrun already received), or reads to EOF if there is no length. The raw-socket server probe in `test/rpc/client-proxy.test.ts` asserts an unchunked JSON reply and EOF on Bun 1.3.14, Bun 1.4.2 and Node 24; Bun 1.3.14 can keep a delayed HTTP/1.0 apply reply open even after sending its complete length-delimited body, so completion must not depend on EOF. The client rejects non-2xx, invalid JSON, Content-Length underruns or overruns, any Transfer-Encoding, socket errors, headers over 16 KiB and bodies over 8 MiB with the existing fallback. The total deadline covering connect, request and the full response (not an idle timeout) remains 2 seconds by default, with a per-apply override; sockets are destroyed after completion and never pooled.
- `createManagedRpcStateDirPredicate(directoryPrefix)`, `isManagedRpcStateDir(name, directoryPrefix)`, `getRpcDir(rpcRoot, directoryPrefix, projectDirectory)` (pure layout helper, not the host resolver).
- `writePortFile(dir, { port, token, pid }, { secureDir?, beforeWrite? }?)`, `sweepRpcState(root, activeDir, isManagedDir, log?)`, `discoverPortFile(dir, expectedPid?, { exactPid? }?)`.
- `DEFAULT_RPC_TIMEOUT_MS`, `createRpcClient(dir, expectedPid?, onSelected?, { exactPid? }?)`; client methods `pending(lastReceivedId, sessionId?, timeoutMs?)` (the per-call timeout added in 0.9.0), `apply(request, timeoutMs?)`; both use a total deadline over connect, request and the full reply, default `DEFAULT_RPC_TIMEOUT_MS`. The deadline starts after port-file discovery, which it does not bound, and it is an ordinary timer: if the event loop is blocked past the deadline, the timeout runs when the loop resumes. Measured on the 0.9.0 package with a 250 ms deadline (Bun 1.3.14, Bun 1.4.2, Node 24.16): calls settled in 250-256 ms with discovery taking 0.1-2.3 ms; with the event loop blocked for 600 ms they settled in 701-704 ms.
- `startRpcServer({ dir, isManagedDir, drain, apply, log?, secureDir?, sweepRoot?, timeoutMs?, receiptTimeoutMs?, requireSession?, applyDeadlineMs? })`; handle `{ port, token, stop() }`. Injected apply receives opaque command/arguments/sessionId; the plugin keeps its command handlers. `RpcRequestError(status, message)`.
- `adoptRpcServer(registryKey, rpcDir, create)` returns `{ server, release() }`. Registry key is required, with no plugin default. When retrying an earlier adoption, pass `{ shouldAdopt: (atEnqueue, atExecution) => atEnqueue === atExecution }` as the fourth argument to avoid stopping a successor that took over while the retry waited. The optional guard runs synchronously in the directory's queue before any stop or removal. Each argument is the current handle at the named point, or `undefined` if none exists. Returning `false` resolves to `undefined`, leaves the current server and port file untouched, and does not call `create`. Omitting the guard keeps the usual replacement behaviour.

Type exports: `RpcLogChannel`, `ApplyRequest`, `ApplyResult`, `OpenDialogPayload`, `RpcNotification`, `NotificationScope`, `PortFileEntry`, `DiscoverPortFileOptions`, `RpcClient`, `RpcClientOptions`, `RpcServerHandle`, `RpcServerOptions`, `RpcServerAdoption`, `RpcServerAdoptionOptions`. Logging is optional channel-bound `{ warn, debug }`; directory hardening and sweep are host-selected, never inferred from environment.

#### ./rpc guarantees (agreed with antigravity-auth for its private OpenCode 1 bridge, after 0.9.2)

What the shared server and client promise, which a plugin can rely on instead of keeping its own HTTP engine:
- The server binds only to 127.0.0.1 on an ephemeral port, with a fresh 32-byte bearer token per server, never written to logs or terminal streams.
- Authorization is checked before a known call is parsed; unauthorized and malformed calls are refused and never reach `apply` or a drain. Unexpected handler errors answer with a fixed code, without their message.
- Plugin policy stays in the narrow callbacks: `apply` validates its own commands; `parsePending` sees the raw parsed body and may require the cursor or keep its own session rules; `drainAsync` results are awaited and a rejection is sanitized. Late `apply` results past `applyDeadlineMs` are discarded; that does not cancel the callback.
- Port files are published atomically as regular 0600 files in a 0700 directory (POSIX), from unpredictable exclusively created stages; an existing stage is never followed, reused or removed. `stop()` removes the port file only when it still holds this server's port and token.
- Discovery with `exactPid` never falls back to another process; malformed or mismatched entries are rejected.
- Loopback calls go straight to the socket and never through proxy environment variables. The client deadline covers connect, request and reply after discovery, as an ordinary timer (event-loop delay can make it fire late).
- `timeoutMs` (default 90 000) is the per-request socket inactivity timer and `receiptTimeoutMs` (default 2 000) bounds receipt of the request; a plugin whose `apply` runs longer sets `timeoutMs` at least that long.
- On Bun 1.3.14 that per-request timer is coarse. Its `node:http` `req.setTimeout` hands the value to uSockets in whole seconds, rounded up (`src/js/node/_http_incoming.ts:404`), and uSockets checks socket timeouts on a 4-second sweep (`LIBUS_TIMEOUT_GRANULARITY` 4, `libusockets.h:64`; scheduled in `loop.c:53-56`, applied in `socket.c:104-109`); on the node:http path the value is also capped at 255 seconds (`NodeHTTPResponse.zig:1166`). So a non-zero `timeoutMs` closes the request only at the first sweep after it lapses, possibly several seconds late, and a handler shorter than that sweep finishes normally. Measured on macOS arm64 with a silent 6.5 s `apply` and `drain`: `timeoutMs: 1500` closed at about 4.01 s on Bun 1.3.14 and at 1.51-1.54 s on Bun 1.4.2, Node 20.0.0 and Node 24.16. `0` disables the timer on all four runtimes, and the 90 000 default is unaffected. The library does not claim a precise elapsed bound, or the exact activity semantics, on Bun 1.3.14.
- `stop()` closes active and half-sent connections (verified on Bun 1.3.14, Bun 1.4.2 and Node 24.16, the runtimes CI and local runs exercise); it does not cancel callbacks already running, but from 0.9.4 a still-pending `apply` no longer keeps the process alive through its deadline timer.

Documented differences that are not reasons for another engine or option: the body cap is 1,000,000 bytes (not 1 MiB); error text capitalisation and the order of authorization versus parsing for unknown paths; the JSON charset spelling in the content type; malformed port files are left in place rather than removed. An empty body parses as `{}` and must be rejected by the plugin's `parsePending` if its policy requires fields.

### Peer version floors

The optional OpenTUI peer floor is `@opentui/core` and `@opentui/solid` `>=0.4.5`, verified by isolated authored-frame typechecking and rendering (see `./quota-sidebar`). The separate 0.5.11 compatibility recipe still checks the development TUI builder/loader, package build and typecheck. The `@cortexkit/claustrum-client` `>=0.6.2` floor is verified by its package build, typecheck and vault suite. These typechecks use common-auth's configuration (`skipLibCheck: true`, `types: ["bun"]`); they do not claim that a consumer checking every dependency's declarations (`skipLibCheck: false`) passes: with OpenTUI 0.5.11 and bun-types 1.4.2, declarations inside those packages fail under both @types/node 24.10.1 and 26.6.3 without common-auth present. common-auth's own declarations reference neither Bun nor Node types.

### ./fs

#### Windows owner-only persistence

Windows: safe-parent everywhere. POSIX: unchanged from 0.14.2; only enrollment checks ancestry.

`@cortexkit/private-files@^0.2.1` is a **runtime dependency**, not an optional
peer. Only the Windows branch dynamically imports it; its own loader selects
the published x64/ARM64 N-API prebuild. Unsupported volumes, ambiguous/local
namespaces, reparse points, unsafe ancestors, unavailable native loading and
failed descriptor verification refuse without falling back to mode bits.
`PrivateFileError` (exported from `/fs`) identifies `path`, `stage`, normalized
`code`, optional `win32Code`/`reason`, `published`, `fileDurable`,
`durabilityConfirmed`, rename `attempts`/`elapsedMs` and an optional private
`orphanPath`. Its message contains remediation, never file contents. POSIX secret-file
bytes, modes, atomic replacement and directory syscalls are unchanged from 0.14.2.
POSIX paths do not import private-files or check ancestry; enrollment alone retains
its original realpath/stat ancestor walk, including the Ubuntu private-group rule
and sticky-ancestor acceptance. POSIX logger flushes remain synchronous.

Reads use the backend's same-handle verify-and-read, not verify-then-Node-open.
The exact published read policy (including elevated owners and file inheritance
under a pinned protected parent) supersedes the earlier design.
New stages are protected and verified while empty by `createPrivateFile` before
bytes are written. Windows replacement never unlinks its destination first:
only rename gets six maximum attempts, with delays 10/20/40/80/100 ms and a
500 ms monotonic elapsed cap. A pending filesystem call can overrun the cap;
no overlapping late retry is started. Lease renewal has an additional lifetime
cap and repeats the owner/expiry/marker fence before each rename attempt.
Sharing/access errors are never acquisition, release or contention success.
Only demonstrated exclusive collisions and missing-object Win32 codes are
normalized; original errors remain available as the cause.

On Windows, existing containing directories use `verifySafeParent`, not the
owner-only secret-file template. Safe real config parents can retain
SYSTEM/Administrators/user inheritance. Missing directories are created
owner-only; no existing parent, dedicated root or sibling is implicitly tightened.
Windows retains `secureDir` and `privateParents` for compatibility, not as
permission-repair opt-ins. On POSIX, sidebar parents are tightened unless
`secureDir: false`, RPC directories are tightened when `secureDir: true`, and
dump and enrollment directories are tightened to 0700. Atomic JSON and lease
locks retain their original mkdir calls without ancestry checks; Pi retains its
0700 stash-directory requirement without tightening an existing stash parent.

Only the specific secret file paths common-auth owns can be permission-migrated
after their parent passes that policy. Published `private-files@0.2.1` accepts the
user, Administrators and LocalSystem as file owners, refuses reparse points and
foreign owners, replaces the DACL by handle without changing ownership and
verifies again by handle. TrustedInstaller is accepted for parents, not secret
files. Once per process/path, migration warns that the file may previously have
been readable and credentials may need rotation. Enrollment token cleanup is
not part of migration. Enrollment token publication belongs to
claustrum-client's coordinated adoption, not this common-auth change.

The private-file writers and readers are implemented as follows:

| Site | Windows protection and caller obligation |
| --- | --- |
| Atomic JSON (including tracked writes) | Verify the safe parent, create/verify the empty stage before bytes, replace in place, then verify the published file. Store, settings, preferences and roster inherit this writer. |
| Refresh lease | Secure acquire/renewal stages, the eviction-marker directory and its owner file; verify reads and retain ownership/lifetime fences. Acquisition access/sharing errors reject rather than implying another owner won; release access/sharing errors reject rather than reporting the lease released. |
| RPC token | Verify-and-read tokens; safe-parent validation and owner-only staging irrespective of `secureDir`, with no parent tightening. |
| Sidebar | Verify its safe parent without tightening and use the shared writer; missing parents are created owner-only. |
| Logger | Ordered asynchronous append sink under a verified safe parent; retain the handle for automatic flushes, close before verified rotation/path changes, and discard it on IO errors. Hosts await `flushLogs()` to drain and close before shutdown; writable-by-others parents refuse. |
| Dump | Dedicated private directory, exclusive private artifacts and secure baseline/response staging; unverified parents refuse rather than silently losing a dump. |
| Enrollment | Handle-based token/status reads, shared safe-parent namespace checks, owner-only creation of missing directories and pending-state publication. Specific owned legacy files may migrate in safe default or override parents. No incidental token deletion. |
| Pi slot | Handle-based auth reads and owner-only staging; legacy stashes are deleted without reading them. Existing parents must pass the safe-parent policy, irrespective of `privateParents`, and are never tightened. File-only Windows durability is explicit. |

`durable: true` retains the file-and-directory contract. On Windows directory
metadata durability is unqualified, so it throws after rename with
`published: true`, `fileDurable: true`, `durabilityConfirmed: false`. An explicit
`durability: 'file-only-on-windows'` opt-in permits that weaker guarantee:
`FlushFileBuffers` on the stage precedes rename, without a directory-metadata
promise. `onOutcome` reports these flags without bytes; tracked publication
callbacks fire once at rename even if verification/durability fails afterward.

**Bundlers:** openai-auth bundles common-auth and antigravity-auth embeds its
files. Both must keep `@cortexkit/private-files` external and ship it as a runtime
dependency; do not inline its loader or native binary, and do not redirect its
architecture resolution. The common-auth build runs
`bun scripts/check-private-files-external.ts` over emitted JavaScript, requiring
bare external imports and refusing an inlined native-loader signature. This
check is a packaging fence, not Windows ACL certification.

Real qualification lives in `.github/workflows/windows-private-files.yml`:
Windows latest/2022/11 ARM, Node 24, Bun 1.3.14 and 1.4.2. It uses independent
PowerShell/.NET descriptor inspection, a non-admin second-user probe with a
public read positive control, real common-auth writers, and held handles without
`FILE_SHARE_DELETE` for within/beyond-budget replacement. Portable fake-clock
tests prove logic only. Evidence is stored in `windows-private-files-evidence/`,
outside regenerable build directories; a missing capability fails, never skips.
Runtime steps have separate six-minute limits and stream assertions, native
codes and pending-operation labels to the job log while appending the evidence
log. Each real test has a 30/60-second watchdog: expiry identifies the test and
pending await, interrupts the caller's wait and kills its owned helpers. Native
IO itself is not cancellable; timed-out private fixtures are retained, and the
runner exits unsuccessfully after reporting rather than waiting indefinitely.

**Qualified result:** [run 38497115986](https://github.com/cortexkit/common-auth/actions/runs/38497115986)
passed on implementation/harness commit `9044ba1c033b8764c4d6c13eace5311bbb33e9ee`:
seven real tests on each runner/runtime. The job provisions and warms one
standard-user profile before the suites, then reuses its masked credential while
retaining a fresh public-read positive control for every denial; cleanup is an
always-run required gate. Per-probe timeouts were not increased. This qualifies
the tested local-NTFS combinations, not arbitrary Windows volumes or consumers'
direct writers.

(0.9.2) Atomic JSON writes and refresh-lock lease updates write complete contents into exclusively created staging files, enforcing 0600 through the open descriptor before rename so readers never observe partial bytes.

0.9.0 keeps the 0.8.0 lease lock. A lease holder that stalls past its lease can still overwrite or remove a successor's lock record (measured); the replacement is an OS kernel lock (`@cortexkit/file-lock`), now background hardening with no release target. Taking the lease over needs the holder to stall past its lease while holding the lock with a contender waiting.

(0.10.0) Post-recreation marker-loss cleanup now uses the same owner-ID fence as release, preserving an already-installed successor rather than unconditionally removing its record. This closes the demonstrated case where B is already installed before A starts relinquishing. Between A's owner read and its removal, a successor record written in that interval can still be deleted; the kernel lock, when it lands, removes that window.

(0.10.0) The `onStep` union adds `stale-lock-recreated`, an awaited control barrier emitted after exclusive stale-lock recreation succeeds and before the final marker ownership check. Its rejection propagates as the acquisition's rejection, and finally releases the marker. The recreated record is left in place, without renewal or a handle, until its lease expires; no immediate cleanup is promised. Exhaustive TypeScript switches over fs `onStep` or the store's forwarded `onLockStep` fail typechecking until they handle the new member. Observers must ignore steps they do not recognise; trace consumers see the new value on successful stale recreation. With no hook there is no extra awaited scheduling boundary. This barrier does not extend the lease or guarantee marker ownership.

Runtime exports: `writeJsonAtomic(path, value, { serialize?, beforeRename? }?)`; `lockPathFor(target, name)`; `withLock(target, { name, ttlMs, timeoutMs, renew? }, fn)`; `LockContentionError`, `LockOwnershipError`, `WRITER_LOCK_CONSTANTS`; `isChangingLockRecord(error, target, name)` and `isChangingLockRecordAtPath(error, lockPath)`, true for the Windows lock-record refusals withLock retries as contention, for callers that retry `acquireRefreshFileLock` themselves. `fn` gets `{ assertOwned(): Promise<void> }`. `renew` defaults false; timeoutMs is mandatory for direct withLock calls. Atomic default bytes are two-space JSON plus newline, mode 0600; sidebar explicitly uses compact JSON without newline.

`acquireRefreshFileLock({ path, name, ttlMs, renew?, renewIntervalMs?, onContended?, onRenewalTimer?, onStep? })` returns `RefreshFileLock | null`. `onContended()` is called, synchronously and never awaited, each time an attempt finds a live owner, just before the `null` return; a throwing callback is ignored, and a returned promise or thenable is not awaited, but its rejection is absorbed and ignored, so it does not become an unhandled rejection. Asynchronous work the callback starts without returning it remains the caller's responsibility. Stale takeover, eviction-marker contention and success do not call it. The handle exposes its actual file `ownerId`, `assertOwned()`, `release()`, `hasLost()` and `whenLost(): Promise<LockLoss>`. Loss is sticky and the promise resolves once on actual renewal/assertion events, with reason `taken-over`, `expired`, `unreadable` (assertion read failure), `renewal-failed` (renewal cannot verify ownership after an error), or `marker-lost` (post-write fencing failure). Known owner and numeric expiry are included as `expectedOwnerId`, `observedOwnerId`, `observedExpiresAt`. No observer polling is added; without renewal, detection requires `assertOwned()`. Transient renewal errors still retry if a live owned lease can be verified; terminal loss stops renewal and future assertions fail even if the file later looks owned again. Owner release is not loss: `whenLost()` stays pending after release unless it already resolved, and assertions after release throw without recording loss. Release is idempotent and retains its successor-owner deletion fence.

Filesystem leases always use wall time (`Date.now`) for acquisition, expiry, renewal, staleness and eviction, including the pool, generic `withLock`, Claustrum roster/enrollment, sidebar-file and Pi-slot locks on POSIX and Windows. No public lease API accepts an injected clock. Adapters supply the target path, lease durations, and opt-in renewal (`renew` still defaults false). They receive the persisted lease `ownerId`, used to check that the same caller still owns the lock, and event-driven loss state rather than inventing an identity or polling private files. This supports lease adapters without their own ownership tracking. Callers that previously supplied `now` to the filesystem lock must remove it; store-level `now` remains supported for logical stamps only. `LockOwnershipError` keeps its existing message and adds optional `expectedOwnerId`, `observedOwnerId`, `observedExpiresAt` details when known.

(0.15.0) Missing leases now retry exclusive creation without stale eviction. Stale removal is bound to the observed owner ID and expiry, or the legacy file's device/inode/mtime identity, and revalidated immediately before removal. Renewal rechecks expiry before publishing its staged lease. These are cooperative lease fences, not kernel-lock guarantees against arbitrary direct writers or filesystem changes.

(0.15.0) `withLock` accepts and forwards optional `onStep` and `onRenewalTimer` hooks. `openPoolStore` forwards its existing `onLockStep` through every store lock and additionally accepts `onRenewalTimer(lock, event)`, where `lock` is `{ name, path }` and `event` is `scheduled` or `cancelled`; `acquirePoolLock` forwards the same timer hook from its environment. The store's `onStep` remains a separate write-step hook. Timer observers are synchronous, never awaited, and their throws/returned rejections are isolated by the primitive; lock steps are awaited control barriers. New primitive steps are `lock-read-ready`, `lock-missing`, and `renewal-write-finished`. Lock-step observers must ignore values they do not recognise, and exhaustive switches must be updated to handle the new values. Downstream runtime wrappers must pass these optional callbacks into `openPoolStore`/`withLock` to observe them; no instrumentation of published files is needed.

Type exports: `AtomicWriteOptions`, `LockOptions`, `LockOwnershipDetails`, `RefreshFileLock`, `LockLoss`. Frozen sidebar defaults: name sidebar-write, ttlMs 10000, timeoutMs 15000, renew true; preferences: name preferences, ttlMs 10000, timeoutMs 2000, renew true. Writers only permit timeoutMs override. Contention details identify target/name/timeoutMs; ownership details identify target/name plus optional expected/observed ownership.

### ./pi-slot

On Windows Pi explicitly opts into file-only durability: auth bytes are
file-flushed before rename. There is no directory metadata guarantee for the
auth rename or legacy stash deletion. This is not a claim about NTFS journal
ordering. Windows checks safe auth/stash ancestry
regardless of `privateParents`; it never tightens an existing parent. Specific
trusted secret files may be permission-migrated after that check.
The Windows private-files workflow covers Pi transitions, ACLs and second-user denial.

`openPiSlot({authPath, provider, stashPath, placeholderKey, lockTimeoutMs?})`
returns asynchronous `inspect()`, `enterVault()` and `exitVault()` operations.
`inspect()` reports `{slot: 'original'|'placeholder'|'empty'}` without returning
credentials or reading a legacy stash. Any non-placeholder entry is `original`;
an absent slot is `empty`.
`exitVault()` returns `'cleared'|'nothing-to-do'`. `PiSlotError`
has a credential-free `code`; malformed auth input, unsafe paths, lost locks
and lock timeouts throw typed errors rather than exposing filesystem or JSON
parser messages. Invalid auth input is refused without rewriting it.
An I/O error after a durable rename may have committed that step: retry using
the recovery rules below.

The plugin retains its legacy stash path per auth file/provider and a non-secret,
deliberately unusable placeholder key. The key must be nonempty, must not start
with `!`, and must not contain `$` anywhere (including Pi's interpolation and
escape forms). Keep the same key and paths across restarts and upgrades. The
helper never creates a stash. Legacy stash cleanup requires a 0700 parent on
POSIX; non-private stash directories are refused, not chmodded. Only regular
files at the exact stash path are deleted; symlinks and directories are refused
with `unsafe-path`, regardless of their contents. Do not use symlinked auth files.
POSIX reads open with `O_NOFOLLOW`, validate the open descriptor, and read from
that same descriptor; Windows uses the private-files handle-based read. A pathname replaced before the read's identity check is refused.

All operations share Pi's `<authPath>.lock` mkdir/mtime/rmdir protocol: atomically
creating the directory acquires the lock, renewing its modification time keeps
it live, and removing it releases the lock. An old modification time permits
takeover after a crashed holder. Both Pi 0.86.1 and 1.0.4 use `realpath:false`,
but have two lock paths: `FileAuthStorageBackend.acquireLockAsync` sets a
30-second stale threshold (proper-lockfile renews every 15 seconds), while
`acquireLockSyncWithRetry`/`withLock` uses proper-lockfile defaults of 10 seconds
stale and 5 seconds renewal. The helper keeps its **takeover threshold at 30
seconds** so it never reclaims a live async Pi writer, but **renews every 3
seconds** to stay fresh for sync writers with margin below their 5-second update.
ELOCKED retries remain bounded (default 30 seconds). The lock implementation
uses Node builtins and common-auth's atomic writer, not a runtime
proper-lockfile dependency; Windows private-file operations use the published
`@cortexkit/private-files` runtime dependency. Normal process exit releases owned locks; an abrupt
kill or signal may leave a lock until its mtime becomes stale. Auth writes
use a private same-directory temp, file fsync and rename;
directory fsync is confirmed on POSIX only. Unrelated provider values are never reserialized.

Renewal and release check that the directory's device and inode match those
recorded after acquisition and its mtime still equals the last mtime written by
this holder. A changed or missing directory compromises the
lease: no further renewal or release touches it, and the next auth rename or
stash deletion is refused. More than 10 seconds without a confirmed successful renewal
also compromises the lease, even if the directory identity and mtime still match:
a sync Pi writer is already entitled to take over. The helper checks this bound
before renewal (including after an awaited stat) and at every write/deletion lock
assertion, including immediately before an auth rename or stash deletion. Failed renewals
still retry after one second unless the directory is missing or the 10-second
loss bound has passed. These checks narrow, but do not eliminate, the protocol's
takeover race. `stat` and `rmdir`/`utimes` are not atomic: a holder paused between
its own check and the operation can still remove or renew a successor's
directory. Pi's own proper-lockfile writers have the same limit. The shared
protocol has no on-disk owner identity; the device/inode checks are local only
and do not change Pi's on-disk protocol. Adding an owner token would not fence
Pi's writers.

On entry, any non-placeholder slot (including absence) is replaced with the
`{type:'api_key', key:placeholderKey}` placeholder. The old login is discarded,
never copied to another file. An existing placeholder leaves `auth.json`
untouched. In either case, any legacy stash is then deleted without reading or
parsing its secret contents, even if the file is malformed.

On exit, the placeholder is removed entirely and the helper returns `cleared`.
Any other entry, including a new Pi sign-in or an absent slot, is left untouched
and returns `nothing-to-do`. Any legacy stash is then deleted in either case;
nothing is ever restored. Auth writes always precede stash deletion, with a
POSIX directory fsync after deletion. A crash between those steps leaves at
most a legacy stash that the next enter or exit deletes. A cleanup refusal may
therefore occur after the auth change has committed.

#### Adopting 0.53.0

This is a breaking Pi-slot change: `exitVault()` now returns
`'cleared'|'nothing-to-do'`, not `'restored'|'conflict'|'nothing-to-do'`.
`PiSlotInspection.stash` and the `foreign` slot state are removed; any
non-placeholder entry is `original`. `PiSlotErrorCode` no longer includes
`missing-stash`, `invalid-stash` or `conflict`. Keep `stashPath` configured to
delete the credentials older versions left there.

Connecting to the vault deletes Pi's saved sign-in for that provider. Disconnect
leaves Pi signed out unless the user signed in again through Pi while connected.
If the vault lacks the login, the operator must import it **before connecting**
with `ck auth import --source pi`; plugins cannot write to the vault. After
disconnect, Pi needs a new sign-in rather than recovering the discarded one.

Pi's auth storage reloads when the file revision changes, but the model registry
caches availability. **After a successful enter/exit, the extension must call
and await `ctx.modelRegistry.refresh()`**, including after restart recovery.
This helper does not change Pi or register alternate providers/models: local
and vault modes retain `google/`, `openai-codex/` and `anthropic/` identifiers.
While in vault mode the plugin must route exclusively through vault accounts;
the placeholder is not a usable account or a fallback. Enter before returning
control to Pi, and exit when disconnecting. This cannot prevent a refresh Pi
already completed before the extension's first opportunity to enter vault mode.

### ./claustrum

**Provider login conditions.** After handing back the provider reply, pass the
receipt actually sent to `custody.reportCondition(attempt, { reason,
providerStatus, actionUrl? })` for a 403 that indicates
`provider_verification_required` or `provider_ineligible`. Only verification
reports can include an HTTPS action link, which the vault validates. After a
successful reply, call `custody.clearCondition(attempt)`; custody sends nothing
unless the latest listing marks that login, and sends at most once per mark.
Plugins that obtain receipts through `ClaustrumConsumer` call
`consumer.reportCondition` and `consumer.clearCondition` instead.
Neither call belongs on the request path. These are best-effort updates tied
to the receipt's record version, not token invalidations. A marked login can
still serve its token.
The vault initially supports these operations for Antigravity logins only.
Older clients, vaults, or host relays may return `unsupported`.

**Provider suspension reason (next minor).** `VaultConditionReason` also
accepts `provider_suspended` for an account suspension, such as Google's
`TOS_VIOLATION`. The `antigravity-auth` plugin can report it with
`providerStatus: 403`; other statuses are skipped. Common-auth drops any
`actionUrl` on this reason. Google's suspensions can only be appealed with
Google. A suspended condition from a compatible vault listing can be cleared
after a successful provider reply, like other login conditions.

**Reply quota reporting.** `consumer.reportUsage({ routeId, credentialId,
reading, receipt })` and `custody.reportUsage({ credentialId, reading, receipt })`
return `void` synchronously, never a promise. Use the credential id and receipt
from the authorization that served the reply, so a change of account or known
person drops the reading without sending the receipt to the vault. The receipt
is optional, but without it the library cannot tell which account produced a
late reading. `ClaustrumUsageReading` names `provider: string`, `observedAtMs: number`,
optional `headers: Record<string, string>`, optional `frame: unknown` (for example
a Codex `codex.rate_limits` frame), and optional `account: string`. Supply headers
and/or a frame from the provider reply. **Headers only means rate-limit headers
only: never Authorization, cookies, tokens, or a complete reply-header dump.**
The library does not filter header names or scrub frame contents; callers must
extract quota metadata before reporting it.

Reporting opens no connection and never waits on the vault from a provider
request. One in-memory queue per custody connection (shared by hub members)
coalesces each credential to its newest `observedAtMs`, even when older replies
arrive later. After a 1 s debounce, one background call at a time sends the
newest queued readings through the vault to insula. Only credentials actually
served by this host and still retained in its active roster are eligible; a
consumer additionally checks the route. A host using custody with its own
roster must call `custody.retain(rows)` after roster changes, as it does for kept
receipts. No reading is persisted to disk.

Non-plain objects, top-level `credentialId` or `vouched`, non-serializable JSON,
non-finite timestamps, and compact UTF-8 JSON over 15,360 bytes are dropped
locally. Queued readings are snapshots, so later caller mutation cannot bypass
validation. `usageReportState()` on consumer or custody exposes only
`{ pending, inFlight, dropped }`; custody counts discarded readings, including
invalid inputs, superseded readings, lost ownership, failures and shutdown
drops. No reading contents are logged. Refusals and transport failures drop the
reading and emit at most one debug line per distinct error code on that custody
connection, with no credential, token or header values. common-auth invokes
`reportUsageScoped` once per reading and never retries it. The installed
Claustrum client may reconnect and replay a transport-failed call internally;
the vault coalesces the identical timestamp, so this replay is harmless.

This capability requires claustrum-client 0.14.0 at runtime, detected without
raising the `>=0.6.2` peer floor: an older client is a silent no-op. Disposing a
connection flushes the pending debounce within the existing 2 s shutdown drain,
then drops remaining work and closes the client; reports after close/dispose
are ignored. A hub member does not close the shared custody: the hub owns its
connection drain. An accepted vault report means queued, not that insula has
applied it; neither layer promises delivery.

**Discovery observation (0.30.0).** `ClaustrumConsumerOptions.onDiscovery(promise)`
is called once for each newly started, coalesced discovery, whether it comes
from `refresh()`, a poll, a watch notice, or a send (initial discovery or the
background refresh after a final 401). The promise resolves to that consumer's
`VaultRosterFile | undefined` after installation, or rejects with the discovery
error; handle rejection in any async work attached to it. Joining an existing
discovery does not notify again. Same-view discoveries still notify; ordinary
`get_scoped` authorization is not discovery. Synchronous callback errors go to
`onError`. `ClaustrumHubMemberOptions.onDiscovery` provides the same observation
for hub-driven discoveries, including ticks and notices that never call the
member's public `refresh()`. Use this hook instead of overriding `refresh()` in
downstream observers such as openai-auth's `ObservedConsumer` in
`packages/core/src/vault.ts`; that path belongs to openai-auth, not this package.

`mutateVaultRoster` callbacks receive `{ assertOwned }` for ownership fencing immediately before a caller-managed rename; existing one-argument callbacks remain compatible. If the assertion rejects, the caller must not rename.

**Classifying families (next minor).** `ClaustrumScopedCustody` accepts the new
`ClaustrumFamilyInput = ClaustrumFamily | ClassifyingClaustrumFamily<string>`.
`ClaustrumFamily` remains the same extendable interface, including required
`refreshAdapter` and optional `apiKeys`. `ClaustrumConsumerOptions.family` still
accepts only that interface. Several provider consumers share one classifying
family through `ClaustrumDiscoveryHub`, below.

`ClassifyingClaustrumFamily<Code>` supplies `category`, `refusalCodes: readonly
Code[]`, and `classify(row: VaultRowFacts)`. The library first requires `read`,
the family category, and a recognized `authMethod`: `apikey` derives internal
type `api_key`; `chatgpt`, `antigravity` and `oauth` derive internal type `oauth`.
The row's `credentialType` is only an id-derived hint and does not gate admission.
`refreshAdapter` identifies an OAuth refresher, never whether a row is an API key.
Then the policy is called
once per eligible row, returning `{ kind: 'not-mine' }`, `{ kind: 'mine', member
}` or `{ kind: 'refused', code }`. It may admit several OAuth refresh adapters
and static keys together; provider tables, reserved ids and host policy belong
to the caller, not this library.

`VaultRowFacts` is common-auth's own non-secret structure: `credentialId`,
`credentialType`, `categories`, and optional `refreshAdapter`, `providerIds` and
`authMethod`. Its `credentialType` is the derived internal `oauth | api_key` type,
not the raw vault hint. It does not depend on newer client declarations. A read
row in the family category with no or an unknown `authMethod` is refused as the
fixed library code `unknown-auth-method` before calling policy or checking provider
ids. Older vaults or clients before 0.6 may omit `authMethod`; the library never
guesses from the id. A row with a recognized method but
no `providerIds` (including claustrum-client 0.12 rows) is refused as the
fixed library code `unmapped` before calling policy. An empty array still reaches
policy: it can mean an old daemon or a row without provider mapping.

Category families still use `credentialType`, category, and refresh adapter to
decide whether a row belongs to them. Once a row passes those checks, an absent
`authMethod` is allowed for compatibility with older vaults. If present, the
method must be `chatgpt`, `antigravity`, or `oauth` for OAuth rows, or `apikey`
for opt-in API-key rows. Other methods, including `gateway`, are refused as
`unknown-auth-method`.

Only declared refusal codes matching `^[a-z][a-z0-9-]{0,31}$` are published.
Thrown classifier errors, invalid results and undeclared or malformed codes
become the fixed library code `unclassified`; error messages are never published.
Callers should account for the library codes `unknown-auth-method`, `unmapped`
and `unclassified` in addition to their declared codes.

`VaultInventory.refused` lists `{ credentialId?, code }` (blank ids omitted).
Category families omit the field if they refuse no rows. For classifying families
only, `notMine` counts rows outside the family's responsibility.
Admitted `VaultCredential` and malformed admitted `SkippedVaultRecord` values
carry optional `member`. No refusal is admitted as a credential. These are
in-memory discovery fields only: the roster file format is unchanged, including
its rejected-record representation. No existing plugin adoption is included.

**Discovery hub and hub members (next minor).** `ClaustrumDiscoveryHub` is one
per host process for a plugin that serves several providers from one
classifying family. It owns the only vault connection and the only
`ClaustrumScopedCustody` (so kept receipts, outage state and the outage probe
exist once), one vault watch, and one `list_scoped` per refresh, fanned out to
one roster per provider. It refuses a legacy `ClaustrumFamily`. Options:
`stateDir`, `hostGeneration` (for example `opencode2`), `classifierInput` (the
exact plain-JSON object the plugin hands its classifier: classifier version,
supported-table entries, reserved provider set and host facts), the fixed
`members` set (lowercase file-safe ids; Windows device names are refused),
`routePrefix`, `mapAccount` and `groupByPerson` for every member, `tokenPath`, `family`,
`connect`, `isCustodyActive`, plus the custody and timer options a consumer
passes today (`parseIdentity`, `requireAssertion`, `now`, `logger`,
`setTimeoutImpl`, `clearTimeoutImpl`, `pollIntervalMs`) and `onError`.

Members are built only by `hub.member(provider, options)` with the new
`ClaustrumHubMemberOptions`: `reservedRouteIds`, `onRoster`, `onDiscovery`, `onError` and
`logger`, nothing else. The factory returns an ordinary `ClaustrumConsumer`
and throws `wrong-consumer` for a provider outside the member set, a second
build of one provider, or a hub-owned field (`rosterPath`, `tokenPath`,
`family`, `connect`, `isCustodyActive`, `insula`, `pollIntervalMs`,
`routePrefix`, `mapAccount`, `groupByPerson`, `sameAccount`, `useSavedRoster`) passed through a cast. The hub gives member `P`
the roster path `hub.rosterPath(P)` =
`<stateDir>/rosters/<hostGeneration>/<fingerprint>/<P>.json`, where the
fingerprint is 16 hex digits of a SHA-256 over the canonical JSON of
`classifierInput`, the sorted member set, `routePrefix`, `mapAccount`'s
source text and, only when it is true, `groupByPerson` (a `classifierInput` that is not plain JSON throws
`invalid-state`). Every lock file of a roster sits beside it. The member's
quota writer, `authorize` re-read and `close` use that path. If a member lists
no rows and has no current or older roster, it saves no file. Its running
consumer still reports a listed, empty snapshot. An existing file is kept
up to date even when the member has no rows. A member never
connects, lists, watches or ticks: `start()` starts the hub's tick;
`refresh()` is the hub's coalesced refresh and resolves after the hub pushed
this member's committed roster into memory (`undefined` while vault mode is
off; rejects with this member's own commit error while the others resolve);
`watchState()` is the hub's watch; `grantReach()` is the hub's reach while the
member's view equals the hub's committed view; `keptReceiptState()` is the
shared custody's; `authorize()` holds one custody lease at a time;
`reportFailure()` reports only through the lease that issued the receipt;
`decline()` retains kept receipts against the union of every member's roster;
`close()`/`dispose()` release the lease and never close the shared custody.
A member without a roster while vault mode is on fails `route-unavailable` on
its own.

Set `useSavedRoster: true` on `ClaustrumConsumer` or on the hub for all its
members. It is off by default. On startup the consumer can publish the saved
roster for its configured path before the vault connects or lists. This
snapshot has `saved: true`; the mark is not written to disk. A request for a
saved route still checks the current file and asks the vault for that exact
credential. A route not in the saved roster waits for the list. A failed list
leaves the saved snapshot in place, but the normal vault outage rules still
apply. Turning off vault mode or detecting a changed host or enrollment while
starting clears the saved snapshot.

Use the discovery promise to wait for the real list, not the first roster
notification. The real list replaces the saved snapshot even if the file did
not change. Grant reach, refusals, watches and quota writes still wait for the
list. Installing a saved roster does not fire `onFirstAnswer` or `onReachable`;
those still reflect a real vault answer, including an answer to a credential
request before the list finishes.

`hub.acquire(signal?)` returns a `CustodyLease { custody, generation, release()
}`. Each connection is one generation; its lease count includes acquirers still
waiting. An abort or a rejected connect gives the count back; a connect that
resolves after its generation ended closes its client and never becomes a
custody; a lease's narrowed `custody` (`authorize`, `reportFailure`, `forget`,
`keptReceiptState`) throws `closed` after `release()` or once its generation
ended. The hub's own discovery holds a lease while vault mode is on, so the
connection stays open with no member lease. `hub.leaseState()` reports the
current generation and count.

`hub.start()` runs one unreferenced tick until `hub.close()`. Each tick reads
`isCustodyActive()` (local state only), installs member files that changed
under the same view (a decline, accept, reorder or quota reading written
outside the member) without calling `onRoster`, and lists when due (every tick
without an open watch, else on change notices and the five-minute safety
poll). Only the hub's own false authority read runs the inactive transition:
the current generation ends (every lease revoked, pending acquires reject
`not-active`), the watch stops, the custody closes with its kept receipts and
client, and every member is reset; later ticks make no vault request. Every
member commit, push, `retain`, committed view and watch opening checks the
generation it started in, so work in flight across off and on publishes
nothing. `hub.refusals()` (`{ view, refused, notMine }`) and `hub.grantReach()`
describe the last discovery every member committed and are undefined while
unknown.

**Several processes on one profile.** Each process's hub lists for itself;
there is no leader between processes. Each member commit is
`refreshVaultRoster` with the new optional `listedOver: { view }`: the view the
file held before the hub listed. The commit runs under the per-path discovery
lease and the roster write lock, as a plain consumer's does, and projects only
while the file still holds that view or the list's own view; otherwise another
process committed since the list, and its roster is returned unchanged.
Decline, accept, reorder and quota writes take the same write lock, so a
preference changed in one process survives another process's concurrent
commit. A tick installs a member file another writer changed under the same
view; a different view (or no roster in memory, or a route id that is one of
the member's `reservedRouteIds`) makes the member pending instead. A member is
**pending** while it holds no commit of the hub's latest list (its commit
failed, was refused, or returned another process's roster), and a pending
member makes the next tick list even while the watch is `watching`: on each of
the next three ticks, then after 2, 4, 8 ... ticks up to the five-minute safety
poll. A commit lost to another writer's roster lock (`roster-busy`, a lock
timeout or loss, or on Windows a `PrivateFileError` naming one of the roster's
lock files) is retried and is not a member error;
any other commit error goes to that member's `onError` only. A failed list and
a vault refusal of the watch go to the hub's `onError` and once to every
member's; a watch that only fails goes to the hub's alone. A member's first
roster under a new key takes the declines and account order (never the rows)
of its newest roster under an older key of the same host generation, the
layout without a fingerprint included, through the new optional
`ProjectionOptions.seed` (`vaultRosterSeed(roster)`); the older files are only
read.

### ./logger

On Windows `flushLogs()` returns a promise and hosts **must await it before
shutdown** to drain the queue and close the append handle, rather than registering
only a synchronous process-exit hook. Each instance serializes its sink operations,
verifies the protected owner-only parent, and securely creates or verifies its
log file before opening it with `fs.open(file, 'a')`. Other ordinary users cannot
create, replace or link entries in that parent between verification and open;
the owner and administrators are outside the threat model. Automatic 500 ms or
50-line flushes retain the handle and append only new bytes, without reading or
replacing the whole log. Rotation retains verified replace-in-place operations;
rotation, configure/path changes and open/append errors discard the handle, and
its next open requires fresh verification. Explicit flushes close the handle
after draining, so a later logging session opens it again. Explicit flushes reject
with typed, content-free errors; timer-triggered failures are retained for a later
flush to report. The log must live under a private dedicated directory; no
shared/custom log parent is silently chmodded. POSIX keeps the existing
synchronous append and exit behavior.
Windows preferences watchers likewise have no synchronous secret-read baseline:
they read asynchronously through the backend and surface refusals via `onError`
(or a content-free warning when it is not supplied).

Runtime exports: `initLogger({ file, level?, captureSink?, extraSecretKeys?, extraValuePatterns? })`, `createLogger(channel)`, `setLogLevel(levelOrUndefined)`, `flushLogs()`, `flushForTest()`, `resetLoggerForTest()`, `createCaptureSink()`, `createRedactor(options?)`, `redact(value)`, `redactStrings(value)`. File and level accept host providers; the host installs exit flushing. Capture returns records/sink/clear. A logger exposes error/warn/info/debug/trace methods taking message and optional data.

Type exports: `CaptureSink`, `LogTestRecord`, `InitLoggerOptions`, `SinkOnlyLoggerOptions`, `LoggerOptions`, `Level`, `RedactionOptions`, `Redactor`, `ChannelLogger`, `LoggerInstance`. ExtraSecretKeys receives the normalized key only; openai adoption supplies chatgptaccountid/email/orgname/organizationname extras and any value patterns. These are not common-set literals.

Configuration is owned by an instance. `createLoggerInstance(options)` (added in 0.4.0, same options as `initLogger`) returns `{ createLogger(channel), configure(options), setLogLevel(level), flushLogs() }` with its own file, level floor, runtime level, redaction, capture sink, buffer and flush timer; nothing one instance does reaches another. The module functions (`initLogger`, `createLogger`, `setLogLevel`, `flushLogs`, `flushForTest`, `resetLoggerForTest`) act on one default instance and behave as before; `initLogger` now also returns that default instance. A plugin whose copy of this module may be shared with another plugin in one runtime (one externalized package instance) must hold its own instance, since two `initLogger` callers on one copy still replace each other's file, level, redaction and capture sink; it installs `instance.flushLogs` as its exit handler. openai-auth's single-plugin use of the module functions is unchanged.

**Errors in logged data (added in 0.9.0).** An Error anywhere in the data (top level, in an object or array, any subclass, or one from another realm such as a vm context) is rendered as a plain object: `name`, `message`, `stack`, then `code` and `status` when defined (own or inherited, so DOMException's `code` getter counts), then `cause`, then the error's other own enumerable properties. 0.8.0 rendered only those enumerable properties, so a plain Error came out as `{}`. Every field goes through the same scrubbing as any other value: a token inside a message or stack is masked, and a secret-shaped key on the error (`accessToken`) is redacted. A cause is rendered the same way, whether it is an Error or not. A cyclic chain ends in `'[Circular]'`, and a chain is followed eight errors deep (counting every Error nested inside another), after which the next Error is the string `'[Truncated]'`. Non-Error values render exactly as before.

**Sink-only logger (added in 0.8.0).** `createLoggerInstance({ captureSink })` (and `initLogger`/`configure` with the same options) with no `file` delivers every record at or above its level to the sink, scrubbed exactly as with a file, prints nothing, buffers nothing and creates no file; it is for a host that forwards records to its own log (antigravity-auth forwards to the host's `app.log`). The options are `LoggerOptions = InitLoggerOptions | SinkOnlyLoggerOptions`: `InitLoggerOptions` keeps the file shape every earlier release accepted (`file` required), so a caller deriving a type from it with `Pick` or `extends` keeps compiling; `SinkOnlyLoggerOptions` requires `captureSink` and has no `file`. Options with neither do not type-check. A `file: () => ''` stand-in is not a supported mode. A logger with neither a file nor a sink (never configured) is still a silent no-op.

### ./redaction

`@cortexkit/common-auth/redaction` supplies `redactCredentialText`,
`redactCredentialError`, `redactCredentialFrame` and
`redactCredentialResponse`. These helpers are moved from openai-auth's
`packages/core/src/util/credential-redaction.ts`, with its three dedicated test
files, without changing their behavior. The only implementation change is the
relative import of the shared logger's `redactStrings`. Imports are static; the
subpath requires no host or vault peer dependencies and produces no lazy chunks.

Text redaction scans literal and escaped credentials. Error redaction returns a
fresh, scrubbed Error containing only the data needed for abort, quota and host
retry decisions, with 16,384-character diagnostic fields and a 64 KiB
`responseBody` projection that preserves retry markers. Frame redaction rewrites
only JSON error envelopes, retaining ordinary model output byte for byte and
keeping the escaped-error prefilters.

`await redactCredentialResponse(response, secret)` scrubs non-2xx HTTP bodies,
status text and diagnostic headers. Successful responses pass through unchanged
in the default `'http'` mode. Pass `'event-stream'` when the caller will parse
server-sent events (SSE), even if the provider omits or mislabels its content type:
the wrapper streams ordinary output and scrubs error frames, including failures
during reads and cancellation. It does not add a transport-error hook or scrub successful response
headers; callers that own the fetch must separately catch and redact thrown
errors, and scrub any successful headers they expose as diagnostics.

openai-auth's dedicated plugins keep their existing imports until they adopt this
subpath in a release; this move neither changes openai-auth nor makes common-auth
depend on it. The three source test files live under `test/redaction/`. Their separate
test-only TypeScript configuration keeps the original DOM response declarations
without changing the production compiler's libraries.

### ./sidebar-file

Runtime export: `createSidebarFile<T>({ path, defaultValue, normalize, timeoutMs?, secureDir?, logger?, repair?, lockName? })` returns `read()`, `write(value, hooks?)`, `update(merge, hooks?)`. The caller owns schema, normalization, quota, routing and sticky pins; merge receives current state and may return undefined to skip writing. `secureDir` (default true, since 0.1.2) tightens an existing parent directory to 0o700 before each write; pass false for a directory the user chose, such as an override path. A parent the library has to create is always created 0o700 (since 0.1.3). Internal hooks `beforeRecheck?`, `beforeCommit?` and `afterRename?` are for tests, not plugin policy. Type exports: `SidebarFile`, `SidebarFileHooks`, `SidebarFileOptions`, `SidebarRepair`, `SidebarWriteOptions`, `SidebarWriteResult`.

**Lock lost during the rename (added in 0.4.0).** The fence before the rename stops a write whose lock is already gone, but a lease that lapses between that fence and the rename lets the write land over a successor that took the lock meanwhile. After every rename the write checks ownership again and reports the outcome through the per-write `onResult(result)` callback in the write options (`write(value, options?)`, `update(merge, options?)`, where options are the hooks plus `repair?` and `onResult?`): `{ status: 'skipped' }` (merge returned undefined), `{ status: 'written' }` (lock held after the rename) or `{ status: 'lost-after-rename', repair }`. `write` and `update` still resolve to nothing, because openai-auth passes them on as `Promise<void>`. The plugin may supply `repair(current, written)`, on the file options or per write (the per-write one wins). It runs once, after the first lock is released, under a newly taken lock, on the file as it is now (the successor's state) and the value that was written; it returns what to write instead (typically the successor's state with only the fields this write is the authority on, as anthropic-auth republishes `activeId`, `route`, `relay`, `fastMode` and `cacheKeep`), or undefined to leave the file. `repair` reports `none` (no repair supplied; the write only reports, which is the earlier behaviour plus the report), `written`, `skipped`, `lock-unavailable` (the lock was not retaken within `timeoutMs`; logged, not rejected) or `lost-again` (the repaired write lost its lock too; logged and not repeated, since the newer holder is writing). Which fields a write may republish is the plugin's decision per write: anthropic-auth's writes that do not own routing (`routingAuthoritative: false`) keep the routing already on disk by re-running `resolvePreservedRouting` on the current state, and such a plugin passes a per-write `repair` that does the same. **Differs from anthropic-auth:** the repair lock waits up to `timeoutMs` like any write, where anthropic-auth tries once and drops the frame; a failed repair is reported through `onResult` instead of being swallowed by a `.catch`.

**Lock name (added in 0.8.0).** `lockName` (default `'sidebar-write'`, so openai-auth and anthropic-auth are unchanged) names the lock a write coordinates on, `<path>.<lockName>.lock`. It routes both lock acquisition and the ownership fence checked before the rename, so a takeover of the configured name between merge and rename refuses the write with `LockOwnershipError` and keeps the file. The option allows antigravity-auth to pass `lockName: 'sidebar'` and keep its existing writer's lock identity when it adopts the shared writer; that adoption is planned, not yet active. **Scope of the interop:** the library excludes another writer only while that writer holds a live lease of the same name in the same lock-file format (`wx`-created, `{ownerId, expiresAt}`), and with the same limit as every lease here (see ./fs): there is no guarantee once a holder stalls past its lease. Stale-lock reclamation, eviction markers and renewal shared with an older writer of a different implementation are not promised; that writer also checks ownership only before reading, so the library's before-rename fence is the stronger of the two during a mixed-version upgrade.

### ./settings

`@cortexkit/common-auth/settings` supplies shared JSONC settings files. All exports
in this section are **since 0.45.0**. Plugins own their settings, defaults, path
environment variable, legacy readers, mapping and version fence. Keep credentials,
account rosters and runtime state in their existing stores, not in this file.

| export | parameters | returns / refusals |
| --- | --- | --- |
| `defineSettings` | `{ plugin: string, settings: Record<string, SettingDeclaration> }` | A copied, deeply frozen `SettingsDefinition` with inferred value types. Throws `TypeError` for a bad name, default or descriptor/override combination described below. |
| `boolean`, `string` | No arguments. | Frozen boolean or string `ValueDescriptor`. |
| `integer`, `number` | `{ min?: number, max?: number }`, optional. | Frozen numeric descriptor. Bounds are inclusive. Values must be finite; `integer` also requires an integer. |
| `oneOf` | A readonly array of strings. | Frozen descriptor accepting exactly those strings. `ValueOf` preserves their literal union. |
| `list` | An item descriptor. | Descriptor for an array of those values. |
| `object` | A record of field names to descriptors. | Descriptor for declared fields. Objects resolve field by field. |
| `record` | A value descriptor. | Descriptor for arbitrary string keys with values of that type. Records and lists resolve as whole values, not merged entries. |
| `settingsJsonSchema` | `definition: SettingsDefinition` | A deterministic JSON Schema object; see the schema check below. |

`ValueDescriptor` is the descriptor union. `ValueOf<D>` is its inferred value type.
List items and record values that are objects must contain all declared fields.
Ordinary object settings may omit fields in a file; lower levels fill them in.

**Declarations.** `SettingDeclaration` has these fields:

| field | meaning |
| --- | --- |
| `value` | Required descriptor from the table above. |
| `default` | Required value matching `value`. Object defaults must be complete, including nested objects, and contain no unknown fields. |
| `hosts` | Required string: `'both'`, `'opencode'`, `'pi'` or descriptive text. Documentation only; it does not gate reads. |
| `overrides.host` | Optional `true`. Allows `opencode` and `pi` keys in an override object. |
| `overrides.model` | Optional `true`. Allows model-id keys. Matching uses the exact model id the plugin passes. Canonicalize ids in the plugin if needed. |
| `overrides.isolatedHosts` | Optional non-empty readonly array of host names, for example `['pi']`. Requires `overrides.host: true` and cannot be combined with `overrides.model: true`. |
| `project` | `'user-only'` by default, or `'allowed'`. Only the latter accepts project values. The plugin reviews which settings are safe to allow per project. |
| `legacy` | Optional readonly array of `{ source: string, path: readonly string[] }`. Metadata only; the plugin still supplies the move's `map`. |

A setting may allow both kinds of override. When `overrides` is present, a file
may hold either a plain value or an override object. Its optional `default` key
is allowed even with host-only overrides. `opencode` and `pi` are reserved host
keys, never model ids; `default` is never a model id. With no `overrides`, a setting
accepts only its declared value. Object and record settings cannot declare
`overrides`, even an empty object, because their keys already belong to the value.

Setting names must match `^[a-z][a-z0-9_]*$` and contain no whitespace.
`schema_version` and `$schema` are reserved. A setting named `sidebar` must use an
object descriptor. `defineSettings` checks these rules at declaration time, so
bad declarations fail before a plugin handles requests.

**Paths.** The path helpers read no environment themselves. The plugin passes
`env: Readonly<Record<string, string | undefined>>`, `platform: NodeJS.Platform`
and `homedir: string`.

| export | parameters | returns / refusals |
| --- | --- | --- |
| `cortexkitConfigDir` | `{ env, platform, homedir }` | The shared folder from the rules below. Throws `SettingsRefusal` with `settings-unavailable` if no absolute config or home path is available. |
| `settingsFilePath` | `{ plugin: string, override?: string, env, platform, homedir }` | An absolute `override`, unchanged, wins before folder resolution. Otherwise returns `<cortexkitConfigDir>/<plugin>.jsonc`; absent, empty or relative overrides are ignored. Folder failure has the same refusal as above. |
| `isAbsoluteForPlatform` | `(path: string, platform: NodeJS.Platform)` | `boolean`. Non-Windows paths need a leading `/`. Windows accepts a rooted drive, a UNC server/share, or a verbatim/device prefix; a drive-relative `C:x` or root-only `\x` is not absolute. |

The folder rule uses only absolute values:

- Every OS: `XDG_CONFIG_HOME` wins, yielding `<XDG_CONFIG_HOME>/cortexkit`.
- Linux and macOS: otherwise use `<HOME>/.config/cortexkit`. macOS does not use
  `~/Library`. If `HOME` is unusable, use the injected absolute `homedir` instead.
- Windows: otherwise use `<APPDATA>\cortexkit`, then
  `<USERPROFILE>\AppData\Roaming\cortexkit`. If `USERPROFILE` is unusable, use
  the injected absolute `homedir` for that last form. `HOME`, `LOCALAPPDATA`,
  `HOMEDRIVE` and `HOMEPATH` do not choose the Windows base.
- Empty or relative variables are ignored. No `CORTEXKIT_*` variable chooses it.

**Opening and reading.** `openSettings(definition, options)` returns a
`SettingsHandle` without reading the files. `OpenSettingsOptions` is:

| option | meaning |
| --- | --- |
| `file` | Required user-file path, resolved to an absolute path when the handle opens. |
| `log` | Required logger with `warn` and `info`. |
| `separateInstall` | Required boolean, decided by the plugin. When true, disables shared-file reads and watching, and refuses updates with `settings-unavailable`. `get` returns declared defaults (or `undefined` with `fallback: false`); it does not read legacy settings for the plugin. |
| `createMissing` | Defaults to `false`. Allows `update` to create a missing folder/file; opening or reading never creates them. |
| `lockTimeoutMs` | Write-lock timeout; defaults to 2,000 ms. |
| `legacyProject` | Optional `(project: string) => LegacyProjectSource \| undefined`. A source is `{ path: string, read(text: string): unknown }`. Its reader returns an object keyed by setting name, not JSONC text. |

| handle call | parameters | returns / refusals |
| --- | --- | --- |
| `read` | Optional `{ project?: string }`. | `Promise<void>`. Refreshes the user file and, when supplied, that project's file. Bad files become report entries, not content errors thrown to the caller. |
| `get` | `(name, options)` with `GetOptions` (`host`, optional `model` and `project`); pass `fallback: false` to skip the declaration default. | `Promise<ValueOf<...>>`, or `Promise<ValueOf<...> \| undefined>` with `fallback: false`. Refreshes files first. An undeclared name throws `TypeError`. |
| `report` | No arguments. | A copied `ReportEntry[]` for the user file and selected project sources read by this handle. |
| `update` | `(edits: readonly SettingsEdit[] \| SettingsUpdatePlan, { host: string, model?: string })`. | `Promise<UpdateResult>`: `{ outcome: 'updated' \| 'unchanged' }`, or a refusal below. Writes only the user file. |
| `watch` | `(onChange: () => void)`. | A disposer. Watches the user file through the shared preferences watcher (`./tui-prefs`), with polling recovery. It does not watch project files. Reads remain authoritative even if an event is missed. |

Resolution is project file `<project>/.cortexkit/<plugin>.jsonc`, then user file,
then declared default. The project level participates only when `project` is
supplied and the setting declares `project: 'allowed'`. Inside one file, an allowed
model override wins, then an allowed host override, then the override object's
`default` key. A plain value supplies that file's value directly. Invalid or
disallowed values are skipped before resolution. Objects fill fields recursively
from lower files and the declaration default. Lists and records replace whole
values. Returned values are copies, so mutating them cannot change later reads.

Use `get(name, { host, fallback: false })` to distinguish an explicitly
configured empty list (`[]`) from no usable configured value (`undefined`). The
same precedence and validation apply, including any usable `default` key from a
file. The declaration default is not used. If the configured levels don't
complete an object, the result is `undefined`.

For a host listed in `overrides.isolatedHosts`, only an override object's own
entry for that host counts at each level. Plain values and `default` keys are
skipped for that host without a report if valid. With no usable host entry in
any participating file, the declaration default applies unless `fallback: false`
was passed. Other hosts keep the usual read rules. `isolatedHosts` does not
change writes or the JSON Schema.

Only a missing new project file triggers `legacyProject`. An unreadable or
unparseable new project file does not. The legacy source follows the same project
policy and reports user-only keys it skips. No project file or legacy source is
written automatically.

An unreadable or unparseable file keeps that file's last good snapshot. Without
one, that level contributes no values. A missing file clears its snapshot and
contributes no values; with no usable file values, the declaration defaults apply.
Missing files are not errors. On Linux and macOS, `get()` can reuse a snapshot
for up to one second. Call `read()` before a write or adoption decision: it
rechecks file identity, updates `report()` and starts a new window for `get()`.
Writes through the library in the same process are visible on the next read.
Windows reads the file on every `get` and `read`, because a quick same-size
rewrite can retain the metadata used by the cache. Reads take no settings lock.

`ReportEntry` is `{ file: { kind: 'user' | 'project' | 'legacy-project', path },
keyPath: string[], reason: ReportReason, detail?: string }`. Each distinct
`(file path, keyPath, reason)` is logged at warn once per process, across handles.
The report remains available to show in the menu.

| `ReportReason` | what was found |
| --- | --- |
| `unknown-key` | An undeclared setting or object field. |
| `override-not-allowed` | A disallowed override key or override-shaped value. |
| `user-only-in-project` | A project or legacy-project value for a user-only setting. |
| `invalid-value` | A value that fails its descriptor. Invalid list/record contents skip that whole list/record; partial objects keep usable fields. |
| `invalid-schema-version` | A present `schema_version` that is not an integer of at least 1. |
| `newer-version-key-ignored` | An unknown setting or object field in a file with `schema_version > 1`. Known usable values still apply. |
| `duplicate-key` | A duplicate key in the parsed file. Reads report it; writes refuse it. |
| `unparseable` | The file cannot be parsed as a settings object. |
| `unreadable` | The file could not be read, or the legacy reader threw. |

The envelope starts at `schema_version: 1`; an absent version is read as 1.
`$schema` is ignored by resolution and may point an editor at the plugin's schema.

**Menu writes.** `SettingsEdit` is `{ setting: string, path?: readonly string[], level?: 'default' | 'opencode' | 'pi' }`
plus either `{ value: unknown }` or `{ remove: true }`, never both. A `path` edits
fields of an object or record setting from its root. It is not a list index or an
override selector. Without `path` or `level`, the edit chooses the existing model override
that decides for this context, else the existing host override, else `default` in
an existing override object. A setting holding a plain value stays top-level.

Use `update(plan, options)` for whole-list settings or to restore protection values
(such as killswitches and account floors saved in plugin memory) only when the
file is missing: `SettingsUpdatePlan` computes edits under
the write lock from `SettingsCurrent`, either `{ status: 'missing' }` (only with
`createMissing: true`) or `{ status: 'ready', document }`, a deeply frozen plain
copy of the parsed document (an empty file gives `{}`). The plan must be
synchronous and pure; a thenable result refuses with `settings-invalid-value`,
and a thrown value propagates unchanged without writing.
Use an edit's explicit `level` to restore distinct default and host protection
values rather than choosing the current-context destination; it requires declared
overrides (host overrides for a host level) and cannot be combined with `path`.

All edits are validated. Writes preserve unknown keys, key order and unrelated
comments. Removal deletes only the selected member, its comma and its same-line
trailing comment (including a block comment that starts there). Separate comment
lines survive. Removing the last override also removes its empty setting wrapper.

The writer locks `settings-write` on the file's canonical target, so symlink aliases
serialize. It resolves folders with `realpath` and follows file symlinks with
`readlink`, avoiding file `realpath` races during atomic replacement. Dangling
links and symlink loops refuse as unavailable. `lockTimeoutMs` defaults to 2 s.
It rereads and edits under that lock, then publishes a synced temporary file.
Before replacing an existing file by rename, the writer checks that the file
hasn't changed. If an editor saved a newer document, the writer reads and plans
once more under the same lock. If the file is deleted or changes again, the
update refuses as busy. The check is best-effort for editors that don't use
the lock. New files are published by hard link so a file that appeared meanwhile
is never overwritten. There is no unsafe fallback on filesystems without hard links.

With `createMissing: true`, a new folder is requested as 0700 and a new file as
0644. Existing file permission bits are kept on Linux and macOS; Windows uses
the private-directory helper for folder creation. An empty file, or a missing
file allowed by `createMissing`, starts from this template (`<plugin>` is the
definition's name):

```jsonc
// <plugin> settings
{
  "schema_version": 1
}
```

An unchanged edit returns `{ outcome: 'unchanged' }` without publishing a file,
even when the file is missing. Otherwise it returns `{ outcome: 'updated' }`.
`SettingsRefusal` extends `Error` with `name: 'SettingsRefusal'`, `code`, `message`
and an optional cause. `SETTINGS_REFUSAL_CODES` is this frozen list;
`SettingsRefusalCode` is its union:

| code | refusal |
| --- | --- |
| `settings-unparseable` | The file is not parseable as an object, or has duplicate keys. Nothing is rewritten. |
| `settings-newer-version` | The file has an integer `schema_version > 1`. Older code must not rewrite a newer file. |
| `settings-invalid-value` | An undeclared setting, invalid field path or value, or an edit that leaves its value invalid. |
| `settings-busy` | Lock contention or a changing lock record, a changed real-path target, a file appearing before creation, deletion of the input or another change during the redo, or Windows refusing a rename as busy/denied. |
| `settings-unavailable` | A separate install, unavailable folder/file, a missing file when `createMissing` is false, an unsafe/unavailable lock folder, or new-file publication on a filesystem without hard links. Also used by path resolution when no absolute base is available. |

Other I/O or lock errors can still propagate. Do not treat every thrown error as
a `SettingsRefusal`.

**One-time move.** `moveSettingsOnce(options: MoveOptions)` returns
`Promise<MoveResult>`. It never changes source bytes.

| `MoveOptions` field | meaning |
| --- | --- |
| `definition`, `target`, `separateInstall` | The settings definition, destination path and plugin's separate-install decision. |
| `sources` | `MoveSource[]` in precedence order. Each is `{ host: string, path: string, locks: PoolLockSpec[], read(text: string): unknown }`. Put OpenCode first when it should win. |
| `map` | `(legacy: LegacySource[]) => MapResult \| Promise<MapResult>`. Each input has `{ host, path, present: true, value }` or `{ host, path, present: false }`. A missing source is not an error. |
| `fence` | `() => boolean \| Promise<boolean>`. The plugin permits the move only when no incompatible older process is running. Checked before locking and again under the locks. |
| `log` | Logger with `warn` and `info`. |

`MapResult` is `{ entries: { source: number, setting: string, value: unknown }[],
unmapped: { source: number, key: string, reason: string }[] }`. `source` indexes
the input array. Entries must refer to present sources. Unknown settings and
invalid mapped values join `unmapped` with `unknown-setting` or `invalid-value`.
The plugin maps old keys and re-keys account settings using its live account
records; it must not guess a replacement for an unmappable account.

The move takes `settings-move` at the target, then each source's locks in the
order given, including the order within each source. Duplicate path/name pairs
are taken once. A lock whose folder is absent is skipped; if that folder appears
before publication, the move returns `busy`. Supply the same lock order as the
source writers, such as config `save` then state `save`.

**The `map` callback runs under these locks.** It must not take `settings-move`
or any `sources[].locks`, directly or through a store call: it would wait on
itself. Read live account records without taking those locks.

For each setting, the first non-isolated mapped source's value is primary;
isolated values go only in their host blocks, including when there is no primary.
If host overrides are allowed, differing values from the first `opencode` and
`pi` entries also become host overrides. The primary goes in `default` when there
are any host overrides, or stays plain top-level otherwise.
`differing` reports only differences the chosen plain/host values
cannot preserve, such as conflicting entries for one host or values without an
allowed host override. Each entry is `{ setting, values: { source, host, value }[] }`
and is logged at info. A difference fully preserved by host overrides is not in
`differing`.

The move stages and syncs a 0644 temporary file, with a header naming source paths
and the UTC move date. It publishes by hard link, never replacing an existing
target. After publication it attempts a `<source>.MOVED_READPLEASE` note for each
present source, without overwriting an existing note. The note names the target
and warns that rollback loses later changes. Notes are best-effort and never read
by the move. Source files remain byte-identical.

`MoveResult` has `outcome`, `unmapped`, `differing`, `noteFailures`,
`postPublishFailures` and optional `cause`:

| `MoveOutcome` | when it happens |
| --- | --- |
| `moved` | The target was published. It remains `moved` if later cleanup, sync, note writing or lock release fails. |
| `done-already` | The target already exists, either before locking or at the locked recheck. It is not parsed or replaced. |
| `fence-closed` | The plugin's fence is false at either check. |
| `aborted-target-appeared` | Hard-link publication finds a target created after the recheck. That file is kept. |
| `busy` | Move/source lock contention or a changing lock record, or a skipped source-lock folder appearing during the move. |
| `separate-install` | `separateInstall` is true; no move is attempted. |
| `failed` | Another pre-publication failure, such as a source read/map error, invalid source index, unavailable lock folder or unsupported hard link. `cause` carries the error when available. |

`noteFailures` contains `{ path, error }` for failed notes. `postPublishFailures`
contains `{ step: 'temp-unlink' | 'directory-sync' | 'lock-release', error }`.
These describe work after the target was published, not a reason to repeat or
roll back the move. Directory sync is attempted on non-Windows systems.

**Schema check.** Ship the result of `settingsJsonSchema(definition)` in the
plugin package. It describes the envelope, descriptors and permitted overrides
using JSON Schema draft 2020-12. Reject schema drift in a plugin test by parsing
the shipped file and checking
`expect(shippedSchema).toEqual(settingsJsonSchema(definition))`.

**Adopting.**

1. Declare settings and compute the path and `separateInstall` in plugin code.
   A separate install keeps its legacy reader until the operator opts into the
   shared file; common-auth does not make that decision or perform that read.
   For the rollout, mark an install separate when a legacy store/settings path
   override is set, or `OPENCODE_CONFIG_DIR` resolves to a non-default host folder,
   while the new settings path variable is unset. Compare against the host's
   default with `XDG_CONFIG_HOME` respected. This keeps deliberately isolated
   servers and test homes from picking up the user's shared settings.
2. At startup, run `moveSettingsOnce` with legacy sources, their writer locks,
   mapping and version fence. Keep the move off the request path. Handle a closed
   fence or failure with the plugin's retry/backoff and legacy-read policy.
3. After the move decision, call `openSettings`. Stop reading legacy user
   settings once the shared target exists. Keep the request path off the file:
   `get` reads it (on Windows on every call), so resolve the values a request
   needs into memory at startup and again on `watch`, and let requests read that
   copy. Use `report` in menus and `watch` for menu/sidebar refresh.
4. A menu calls `await handle.update(edits, { host, model })`. Catch
   `SettingsRefusal` and show its `code` and `message`; do not claim the edit
   succeeded. Handle other errors separately. Show skipped project keys from the
   report, and keep project-file changes manual.
5. The shared Routing and Limits sections of `./commands` write
   `routing.mode`, `routing.maxSameAccountWait`, `killswitch.enabled` and
   `killswitch.accounts` in the store's settings shape. Pass
   `createCommandMenu({ settings })`, a `BuiltinSettingsPort` that maps that
   view to your declared settings and calls `handle.update` with the host
   context, so those sections write the new file.

### ./tui-prefs

Runtime exports: `readTuiPreferencesFile(file)` for raw parsed object; `readTuiPreferences<T>({ file, pluginKey, defaults, schema })`, where schema receives `(entry: unknown, defaults: T)` and returns T; `createTuiPreferenceWriter({ file, pluginKey, timeoutMs?, beforeCommit? })` returning `queueTuiPreferenceUpdate(path, value)` (path is readonly string/number segments); `watchTuiPreferences(file, onChange, { watchDirectory? }?)` returning a disposer. Plugin schema/defaults/order stay in the host. BeforeCommit is an internal test seam. Type exports: `PreferenceValue`, `TuiPreferencesReaderOptions`, `TuiPreferenceWriter`, `TuiPreferenceWriterOptions`, `TuiPreferencesWatchOptions`.

**Watcher cost and recovery.** Subscriptions to the same canonical file path share one directory watcher and one reference-counted poll through a process-wide `Symbol.for` registry, including separately bundled library copies. Each subscriber keeps its own callback and disposer; callback errors do not block other subscribers, and the last disposer closes the native watcher and stops both timers. Native events remain the primary path with a 150 ms debounce. The safety path now probes mtime, size and inode every **1,000 ms**, and reads bytes only after a metadata change; raw-text equality still suppresses unchanged writes. Atomic replacement, an initially missing file/directory, and native-watch failure recover through the probe. **Consumer adaptation:** missed native events now take about **1 s**, rather than the former 100 ms full-file poll; callers and tests must allow that latency (plus I/O/scheduling), not rely on sub-second fallback. The optional `fs` seam and `watchDirectory` seam are internal test facilities; the first subscriber supplies the shared watcher's I/O.

### ./tui-build

Runtime exports: `buildTui(entryFile, variant, destinationDir, options?)`, `assertEmittedPublishList(packageRoot, destinationDir, emitted)`, `runtimeModules`, `runtimeModuleId(specifier)`, `loadSolidTransform()`. Variant is raw/runtime; options are `inline` (package names or `{ name, root }` pairs), `runtimeModules`, `loadSolidTransform`. Result `{ emitted, sources, selector, externals }` includes every emitted destination file and one absolute source per entry. Type exports: `BuildTuiOptions`, `TransformSolidSource`, `TuiBuildResult`. Transform takes `(code, { filename, moduleName, resolvePath })` and resolves to code. Build one destination per variant and compare the complete emitted set against the plugin publish list. The authored frame supports the optional OpenTUI peer floor of 0.4.5 (see `./quota-sidebar`). The development builder/loader compatibility recipe separately pins both OpenTUI packages to exactly 0.5.11 and runs the TUI build and runtime tests, build, and typecheck.

**Reproducible output (since 0.9.0).** The same source graph produces byte-identical output, file names and contents, wherever the checkout lives, so a compiled tree a plugin tracks in git stays clean on another machine. 0.8.0 named each shared copy after a hash of the source's absolute path. A shared copy is now `shared/<hash>-<basename>.js`, where the hash is the first 16 hex digits of sha256 of a key holding no absolute path: `package:<name>/<path inside the package>` for a file inside an inlined package (the innermost root when roots nest), otherwise `path:<path relative to the entry's directory>`. Distinct sources get distinct keys (one root per package name, one base directory for relative paths, distinct prefixes); the name is deliberately not derived from file contents, because two files with the same bytes at different paths are two modules with their own state, and the build throws rather than writing two sources to one name if two keys ever share a truncated hash. Names are computed from the entry's real path, so an entry passed through a symlink (macOS's `/var` temp directory, a linked checkout) no longer treats its own siblings as outside files. Consequences for a plugin: every shared file name changes once from 0.8.0, so a tracked tree is rebuilt once; a file outside every inlined package is named by its position relative to the entry, so moving the entry or that file renames its copy.

### ./tui

Runtime export: `loadTui({ rawEntry, runtimeEntry, importModule? })`; type export `LoadTuiOptions`. Entry values must be absolute paths or absolute file URLs. It probes exactly `opentui:runtime-module:%40opentui%2Fsolid`, selects raw only for a missing-registry error, otherwise runtime, and returns the selected module's default. Other probe errors propagate. Importing this subpath loads no OpenTUI.

### ./quota-sidebar

Opt-in terminal UI exports: `SidebarFrame`, `SidebarSection({ title, children? })`, `SidebarStatRow({ label, value, tone? })` and `SidebarTextRow({ text, tone?, wrapMode? })`. Type exports: `AccountView`, `SidebarFrameProps`, `SidebarTheme`, `SidebarAppearance`, `Tone`, `PaceView`, `QuotaGroupView`. No provider names, registration, polling, preferences, persistence or quota/pacing policy live in the frame. Existing `./tui` remains the renderer-free loader above; non-UI subpaths do not import the frame.

**One host runtime is mandatory.** The package exports the quota adapter's authored build-input TSX at `src/quota-sidebar/index.tsx` plus declarations in `dist/quota-sidebar/index.d.ts` and the local quota source dependencies. The frame lives in the optional peer `@cortexkit/opencode-sidebar` (`>=0.1.0 <0.4.0`); UI consumers must install a compatible version for their TUI build. The public `AccountView.quota` and slot callbacks remain unchanged: the adapter computes the frame's quota text, presence and age using the caller's `now`, and callbacks receive the original account. `./quota` never imports the UI peer. Import the subpath from the plugin's TSX TUI entry and run that entry through `buildTui` for **both** raw and runtime variants, just as for `./tui`. The builder inlines common-auth and automatically resolves and inlines the frame's TSX when reached, including with a custom `inline` list. It transforms reachable JSX with the plugin, rewriting Solid/OpenTUI imports to the host's `opentui:runtime-module:` identities in the runtime variant. The emitted plugin needs no bare frame-package import at runtime. Do not leave the frame external in another build pipeline, separately bundle a Solid/OpenTUI copy, compile the frame as an independent renderer, lazy-load frame chunks, or import this JSX subpath directly from a server entry: an untransformed dependency can render once and stop updating. Solid/OpenTUI remain optional peers, not normal dependencies. Check the packed artifact, not only the source checkout.

**Since 0.54.0**, the `@cortexkit/opencode-sidebar` peer range accepts 0.3.x as well as 0.1.x (`>=0.1.0 <0.4.0`; development pin 0.3.0), so a plugin can move to sidebar 0.3.0 without bundling a second frame copy. The adapter's exports, props and rendered frames are unchanged on both versions; it does not use the collapsible frame, gauge row or `afterBadge` header slot added in sidebar 0.2.0 and 0.3.0.

**Host floor:** OpenCode 1.18.4+ with `@opentui/core` and `@opentui/solid` **0.4.5+**, and Solid 1.9.12. `bun run check:quota-sidebar-floor` typechecks the authored frame and renders all 32 frozen frames plus the focused layout/theme regressions against exact OpenTUI 0.4.5 packages in an isolated consumer. The frame uses only Solid primitives and OpenTUI's basic box/text/span JSX, refs, size-change and mouse callbacks; it imports no OpenTUI runtime APIs. This floor concerns the authored frame, not the newer development compiler/loader runtime.

`SidebarFrameProps`:

| Prop | Contract |
|---|---|
| `header: { badge, version? }` | Badge text and optional **display-ready** version (e.g. `v1.8.4`); omit/empty version to hide it. Blocked accounts never replace the version. |
| `accounts: readonly AccountView[]` | Already ordered/filtered by the plugin. Empty accounts remove the disclosure arrow and disable toggling; `sections` still renders, even if collapsed. Supply plugin-specific waiting/empty wording through `sections`. |
| `theme?: SidebarTheme` | Optional flat RGBA/string fields `text`, `textMuted`, `accent`, `success`, `warning`, `error`, `background`, `borderActive`. Missing semantic colors inherit `text`; missing `text`/`background` use terminal defaults. An empty or unset theme is valid. The badge uses accent foreground unless both accent/background are supplied for inversion. The last field is retained for palette compatibility, unused by the borderless shell. |
| `appearance: SidebarAppearance` | `barWidth`, `barFilledChar`, `barEmptyChar`, `warnThreshold`, `errorThreshold`; thresholds apply to **used** percentages. Pass existing validated preferences, not a new preference schema. |
| `showQuota`, `now`, `collapsed`, `onToggle` | Controlled quota visibility, clock (milliseconds), disclosure state and callback. The plugin retains preference validation and collapse persistence. The frame uses its full allocated width without outer padding; the header badge keeps its own horizontal padding. |
| `beforeQuota(account)`, `afterQuota(account)` | Optional expanded-only JSX, before the account's quota rows and after its checked-age line respectively. Hidden with `showQuota: false`. Keep auth notes, credits and other metadata in the plugin. |
| `sections()` | Optional expanded-only JSX after Quota. Compose Routing, Health/Killswitch, Cache, Prime or other plugin-owned sections here. Primitives read reactive theme/layout context and must be used inside a section callback or the account callbacks. |
| `collapsedSections()` | Optional JSX immediately after the collapsed account rows, only when collapsed and accounts are present. Compose plugin-owned compact rows here; expanded `sections`, `beforeQuota` and `afterQuota` remain hidden. |

`AccountView` contains `id`, `label`, optional expanded-only `titleSuffix` (drawn as `label · suffix`), `status: { text, tone }`, `blocked`, independent `indicatorTone`, `quota: ProjectedQuota | undefined`, and `groups: readonly QuotaGroupView[]`. Each group has an optional title and ordered `rows: { part: QuotaWindowPart, pace?: PaceView }[]`. Build parts with `quotaWindowParts(quota, { now })`; the same projection feeds the collapsed `formatQuota(..., { now, form: 'narrow' })`. Do not join expanded rows to invent a narrow summary or abbreviate model names again. Budget figures already include `credits`; the expanded row removes that redundant prefix after its `credits` label. Checked-age wording comes from the projection.

`QuotaWindowPart.reading` explicitly distinguishes `'known'` from `'unknown'`. A window needs a finite `remainingPercent` and a finite `checkedAt` to have a reading; a missing/null percentage or an undated check is not 100% remaining. `quotaWindowParts` retains incomplete `kind: 'reading'` limits as unknown parts with `figure: 'no reading'`, no percentage, no reset and no reading time. Pass those parts in the group's rows instead of dropping the windows or the whole model group. The expanded frame shows a muted window label (when named) and `no reading`, without a bar, percentage, reset or pace. Unknown windows add nothing to the collapsed narrow text or checked age; an account with only unknown windows uses its ordinary collapsed empty-quota text. Limits marked `absent` (not reported) or `retired` (no longer tracked) remain omitted, and credit budgets retain their existing wording even without a percentage. Plugins composing parts themselves must set `reading`; the unknown state suppresses even leftover figure/reset/pace data.

`collapsed?: { quotaTone?: Tone; muted?: boolean }` is explicitly **plugin-decided presentation**, not inferred from status or freshness. Defaults render an active/current line: normal label, bold success quota. `muted` dims label/quota and removes quota bold; `quotaTone` selects the active quota color. For a consistent look across plugins, follow openai-auth: mute a collapsed row when its reading is stale or its account is not serving the displayed session. `indicatorTone` remains independent, including a red blocked `⊘`. The frame owns the glyph (`blocked ? '⊘' : '●'`). `emptyQuotaText: { expanded, collapsed }` applies only with no displayable quota items: expanded text replaces rows, collapsed text replaces the quota but keeps the glyph. Defaults are `—`; adapters can preserve `checking…` versus an empty reading. The glyph is always last, including accounts without readings. Collapsed rows ellipsize the label first, reserving at least one cell for it and a space before the complete narrow text plus indicator. If that suffix cannot fit, omit the quota text as a whole and show the fitted label plus indicator; never clip or wrap a quota figure.

Expanded bars show **used** quota, while figures say **left**. Named windows share an account-wide name gutter across groups; unnamed windows have no gutter. Bar width and reset visibility are fitted using each row's own gutter width, while the right-aligned reset column keeps its account-wide width. Shrink the bar before dropping resets: the minimum is four cells, enough to distinguish quarters of a window (or the configured bar width if smaller). Reserve room for `100% left` so ordinary percentage changes do not move the fitting boundary. Drop resets only if that minimum cannot fit; omit the bar if even the minimum without resets cannot fit. A window that reset after its reading shows dim `reset since last check` instead of the historical bar, figure and pace. Checked age stays on its own line below the windows, group titles use normal text color, and expanded names are ellipsized to keep a space before status.

`PaceView` has display-ready `text`, semantic `tone`, and optional `overlay: { kind: 'reserve' | 'deficit', percent }`. The percentage is the elapsed-window target, **not the delta from usage**. The frame draws/rounds the bar and clips the pace line with `…`; the plugin calculates pacing and omits `pace` to hide it. Stat labels never shrink: values are fitted with `…` after reserving one blank cell. Plugin text rows retain ordinary OpenTUI wrapping unless `wrapMode` is supplied. The frame's empty-quota text, group titles and checked-age lines use `wrapMode: 'none'`. The shell is always borderless, and account degradation never replaces the version with a `LIMITED` header badge; neither behavior is configurable. Credit rows with different clipping rules may remain plugin JSX inside `afterQuota`.

**Proving adoption parity.** Freeze the released plugin renderer before replacing it: fixed clock, accounts/session, preferences, theme, effective widths 16/36/37/42, expanded/collapsed, version shown/hidden, long labels/stat values, blocked/stale/empty/missing quotas, credits, low percentages and pace. Capture `captureCharFrame()` as raw UTF-8 (including all trailing spaces and blank rows) and `captureSpans()` as serialized style spans. Commit those independent goldens with source/version provenance. Render the same inputs through the adapter/shared frame; compare buffers directly, without trim, normalization or expected output computed by the new renderer. Also render built raw/runtime entries with the host runtime, test controlled click/persistence behavior, and inspect package contents and runtime imports. Deliberately break a gap or ellipsis, observe the parity test fail, and restore it. Common-auth's frozen shared-frame captures are in `test/quota-sidebar/goldens`; they intentionally revise the original OpenAI 1.8.4 baseline under the shared presentation rules and do **not** establish parity for Anthropic or Antigravity. Each plugin adopts separately with its own frames and plugin-specific sections.

### ./quota

Pure functions over plain JSON; no file I/O, locks or clock reads (every time is a parameter).

**Quota map** (`QuotaMap`): `{ limits: QuotaEntry[], budget? }`. Each limit is keyed by `(scope, label)`: `scope` is `all` (`ALL_SCOPE`) or a model family, `label` names the provider's window. An entry is a reading `{ kind: 'reading', checkedAt, usedPercent, resetsAt?, windowMinutes? }`, a retirement tombstone `{ kind: 'retired', retiredAt }` or an absence record `{ kind: 'absent', checkedAt }`. A missing key is unknown; a tombstone or absence record is evidence that the key is unlimited, and admission treats both alike. The budget is a tri-state: absent (never reported), `{ kind: 'reading', checkedAt, reached, remainingPercent?, usedPercent?, resetsAt?, limit?, used?, remaining?, unit? }`, or `{ kind: 'cleared', checkedAt }`. Merge writes limits sorted by scope then label, so identical content serialises identically.

**Observation** (`QuotaObservation`): `{ checkedAt, readings?: [{ scope?, label, usedPercent, resetsAt?, windowMinutes? }], coverage?: [{ scope?, label }], budget?: { kind: 'reading', ... } | { kind: 'cleared' } }`; `scope` defaults to `all`. Coverage lists the pairs the observation speaks for with authority; every reading is implicitly covered. A header-shaped push covers only what it carries; a full poll covers every pair the source reports on. An absent `budget` says nothing about the budget.

**Merge rules** (`mergeQuotaObservation`). An observation applies to a key when `checkedAt` is not older than the key's reading, retirement or absence time (equal applies, the observation applied last wins). If the caller passes `now`, a stored reading more than 30 seconds ahead of the writer's clock is treated as bad clock data and can also be replaced by an older observation. The vault roster and pool store pass `now` explicitly; without it, only the newer-or-equal rule applies. A covered pair without a reading turns an existing reading or tombstone into a tombstone at `checkedAt`, and an empty or absent-recorded key into an absence record at `checkedAt`. Pairs outside the coverage are never touched. The budget always follows the newer-or-equal rule against the stored budget's `checkedAt`. Unrecognised top-level keys of a stored map are carried over.

**Named counters (0.17.0).** `QuotaObservation` and `QuotaMap` also accept `counters?: Record<string, QuotaCounter>`, where `QuotaCounter` is `{ value: number, checkedAt: number }`: a non-negative finite integer and its finite timestamp in milliseconds. Names belong to the plugin; for example, openai-auth uses `resetCredits` for banked rate-limit resets. Each name merges by its own `checkedAt`, not the observation's limit/budget timestamp: older counts never overwrite newer ones, and equal timestamps apply last-writer-wins. An absent name (including an observation with no counters) leaves the stored count alone; report a newer zero to record depletion. Budget clears and limit coverage cannot clear counters. The codec's `decode: decodeQuotaMap` and roster reads drop malformed counters individually without losing valid quota, while validation and merge refuse malformed writes. `projectQuota` carries counters unchanged in every scope, including quota passed through a caller-owned sidebar file; counters do not affect projected limit freshness, formatting or routing. Empty counters are omitted from writes, so observations without counters keep the earlier file shape and bytes. `/store` codecs may optionally supply `decode(value)` to normalize persisted quota before validation; existing codecs need no change.

**Prepaid credits (0.23.0).** `QuotaObservation` and `QuotaMap` also accept `credits?: QuotaCredits`, where `QuotaCredits` is `{ hasCredits: boolean, unlimited: boolean, balance?: number, overageLimitReached?: boolean, checkedAt: number }` with a finite `balance` and a finite timestamp in milliseconds. It is a typed state, neither a counter nor the spend-control budget: for example openai-auth fills it from ChatGPT workspace credits (wham/usage `credits` and the `x-codex-credits-*` headers), which keep requests working after a rate-limit window is used up. The record merges by its own `checkedAt`, independently of the limits, budget and counters, exactly as one counter does: an older record never overwrites a newer one, an equal timestamp applies (the observation applied last wins), and an observation without `credits` leaves the stored record alone. Budget clears and limit coverage cannot clear it. `decodeQuotaMap` (and so the codec's `decode`, store reads and roster reads) drops a malformed stored credits record while keeping the limits, budget, counters and unknown keys, and returns a valid map as the same object; `mergeQuotaObservation` decodes the stored map the same way, so a malformed stored record is dropped on the next write instead of refusing it, while a malformed `credits` in an observation is refused like any malformed observation. `isQuotaCredits(value)` is the record check. `projectQuota` carries the record unchanged in every scope; it does not affect projected freshness, routing or any existing formatter output. Maps written without credits keep the earlier shape and bytes. Readers from 0.22 and earlier treat `credits` as an unrecognised top-level key: `isQuotaMap` tolerates it and `mergeQuotaObservation` carries it over untouched, so a pool shared with an older plugin keeps it. `quotaCreditsText(credits)` words the record as the official Codex client does: `Unlimited` when `unlimited` (even if `hasCredits` is false), `<n> credits` for a finite positive balance rounded to a whole number, `Available` when `hasCredits` with no usable balance, and `undefined` when there are no credits (or no record), so the caller shows no credits row. No existing formatter adds this text; a surface that wants a credits row calls the helper.

| export | parameters | returns | errors |
| --- | --- | --- | --- |
| `quotaCodec` | — | frozen `{ validate: isQuotaMap, decode: decodeQuotaMap, merge: mergeQuotaObservation }`, the codec `/store` is opened with | — |
| `decodeQuotaMap(value)` (0.17.0) | `unknown` | a map with malformed counters and (0.23.0) a malformed credits record dropped, or `undefined` for malformed limits/budget; a valid map is returned as the same object; unknown top-level keys preserved | — |
| `isQuotaCredits(value)` (0.23.0) | `unknown` | `true` for a well-formed `QuotaCredits` record | — |
| `isQuotaMap(value)` | `unknown` | `true` for a well-formed map; unknown top-level keys tolerated; a malformed entry or budget, or a duplicated `(scope, label)`, makes the whole map invalid (the store treats that row as row-level malformed) | — |
| `isQuotaObservation(value)` | `unknown` | `true` for a well-formed observation; the same pair read twice is malformed | — |
| `mergeQuotaObservation(stored, observation, now?)` | `stored`: a map or `undefined`; `observation`; optional `now`: the writer's current time in milliseconds | a new `QuotaMap`; neither input object is modified | `QuotaCodecError` (a `TypeError`) when the map or observation is malformed, so the store refuses the write |
| `projectQuota(map, scope = 'all')` | a map or `undefined`, the request scope | `ProjectedQuota { scope, limits, checkedAt?, budget?, counters?, credits?, groups? }`; `credits` (0.23.0) is the stored record unchanged; `groups` (next minor, `QuotaGroup[]`) is never set by `projectQuota` | — |
| `budgetExhaustedResetAt(projection, now)` | projection, `now` ms | `{ resetsAt, resetAtMs }` when the budget is `reached` with a parsable reset after `now`, else `undefined` | — |
| `readsExhausted(limit)`, `futureResetAt(limit, now)` | a projected limit | numeric reading at or above 100% used, not a provider refusal; the reset in ms when it parses and lies after `now` | — |
| `emptyQuotaMap()` | — | `{ limits: [] }` | — |
| `formatQuota(projection, { now, form?, staleAfterMs? })` (0.13.0) | a `ProjectedQuota` or `undefined`; `form` is `compact`, `full` (default) or `narrow` (next minor) | one line: `5h 58% left · 7d 90% left` (compact), `5h 58% left, resets 2h · 7d 90% left, resets 3d` (full), `5h 58% · 7d 90% left` (narrow); `no quota reading yet` or `no limits reported` when nothing is shown | — |
| `quotaTextParts(projection, options)`, `quotaWindowName(limit)`, `QUOTA_STALE_AFTER_MS`, `NO_QUOTA_READING`, `NO_LIMITS_REPORTED` (0.13.0) | as above; a projected limit | the same text as one piece per window (for one line per window); a window's display name; 15 minutes; the two empty sentences | — |
| `isQuotaStale(projection, { now, staleAfterMs? })` (next minor) | as above | `true` exactly when the compact and full forms end with `checked … ago`; the narrow form leaves out that `checked … ago` age, so a caller showing a narrow line uses this to draw that line dim instead | — |
| `quotaWindowParts(projection, options)`, `QuotaWindowPart`, `QuotaParts` | as above | display-ordered structured windows (budget last) and optional shared stale age | — |
| `quotaCreditsText(credits)` (0.23.0) | a `QuotaCredits` (or its `hasCredits`, `unlimited`, `balance`) or `undefined` | `'Unlimited'`, `'<n> credits'`, `'Available'`, or `undefined` when there are no credits | — |

**Quota wording (0.13.0).** Every surface that shows quota (the command menu on OpenCode and Pi, the terminal auth menu, each plugin's sidebar) calls `formatQuota`, `quotaTextParts`, or `quotaWindowParts`, so the wording is the same in every plugin. Every figure is "% left". A general window (scope `all`) is named by its stored `windowMinutes` (`300` → `5h`, `10080` → `7d`, `1440` → `1d`, otherwise minutes); a model-scoped window keeps the label the plugin stored it under (`seven_day_opus`); a general window stored without a length falls back to its label. Windows read shortest first. A window the provider did not report is left out (never "not reported"): either an absence record (the provider answered without that window) or a tombstone (a window it reported before and has since dropped). The full form adds each reset as a short time from now (`resets 45m`, `resets 2h`, `resets 3d`; a reset already passed is left out); the compact form, for a dialog footer or a sidebar row, has none. The credit budget follows the windows (`credits 75% left`, `credits spent`, `credits available`). When the oldest reading shown is more than `QUOTA_STALE_AFTER_MS` old, both forms end with its age (`checked 3h ago`). The formatter reads no clock; `now` is a parameter.

**Narrow quota form (next minor).** `form: 'narrow'` fits one line per account in a 42-column sidebar beside the account label. Each window reads `<name> N%`, joined by ` · `, with ` left` once at the end: `5h 92% · 7d 66% left`, `7d 80% left`. `N` is the compact figure (remaining, rounded, clamped to 0–100). Account-wide windows (scope `all`) always show, first, in the compact order. After them comes at most one more item: the tightest (lowest remaining) of the model-scoped windows and the credit budget, so the longest line is like `5h 38% · 7d 59% · Fa 22% left`. On a tie a scoped window wins over the budget, and among scoped windows the first in display order wins; tightness compares the unrounded figure. The rule takes no width: the line depends only on the reading. A scoped window is named by its scope's model, not its label: any namespace before a colon is dropped and the first letter capitalized (`fable` → `Fable`, `model:claude-opus-4` → `Claude-opus-4`), then the first two letters are kept (`Fa`, `Cl`). When two scopes in the row would get the same name, each colliding name is extended one letter at a time until they differ (`fable` and `fabric` read `Fabl` and `Fabr`); a name that runs out of letters stays whole while the longer one keeps extending (`fa` and `fable` read `Fa` and `Fab`), so two different model names never share a short name; windows of the same scope share a name. Names are computed over every scoped window in the row, so a model keeps its name whichever window is tightest. Callers do not pass abbreviations. The credit budget, when it is the tightest item, reads `cr N%` (the compact remaining), `cr 0%` when spent (a spent budget counts as 0% left); a budget with no percentage never takes the slot, and when nothing else is shown the line keeps compact's `credits available`. A stale reading adds no age; `isQuotaStale` tells the caller to draw the line dim. A window whose reset arrived since the reading keeps its figure, as in compact (which has no separate wording for it). With nothing reported, narrow returns what compact returns. `quotaTextParts` with `form: 'narrow'` gives the pieces that join into the line (`['5h 92%', '7d 66% left']`). The compact and full forms are unchanged.

**Narrow quota form for named groups (next minor).** A plugin whose windows all belong to named groups, with no account-wide window (antigravity-auth: `Gemini` and `Other models`, each with its own 5h and 7d window), lists them on the projection as `ProjectedQuota.groups`: `[{ scope, label }]` in its own order, where every window stored under `scope` belongs to that group. This is an optional field; `projectQuota` never sets it, so a plugin building its own projection adds it. When the projection lists groups and has no account-wide window, the narrow line shows one item per group instead of the one-slot rule: the group's tightest window (least remaining, compared before rounding; the shorter window on a tie) as `<group> <window> N%`, then ` left` once: `Ge 7d 62% · Ot 7d 48% left`. The group is named by the short name of its label, derived exactly as a model-scoped window's is (first letter capitalized, the first two letters kept, colliding names extended one letter at a time until they differ): `Gemini` → `Ge`, `Other models` → `Ot`, `Gemini Pro` and `Gemini Flash` → `Gemini P` and `Gemini F`. Names are computed over every listed group, so a group keeps its name whichever groups show; a blank label falls back to the scope. The window is named by its stored length (`5h`, `7d`); a window stored without a length shows the group and figure only (`Ge 72% left`). Groups read in the order the projection lists them, so the line does not reorder as figures move. At most two groups show: with more, the two with least left, the earlier-listed on a tie, still in listed order. A group with no reported window is skipped and takes no place; when no listed group has a window, the ordinary narrow rule applies. Windows outside the listed groups and the credit budget are left out of a grouped line. As with every narrow line, the text takes no width and adds no age (`isQuotaStale` still reports staleness). A projection with an account-wide window, or without `groups`, reads exactly as in 0.20.0; a test compares every form against a frozen copy of the 0.20.0 formatter over generated readings. `quotaTextParts` with `form: 'narrow'` gives the grouped pieces (`['Ge 7d 62%', 'Ot 7d 48% left']`); `quotaWindowParts` has no narrow variant and is unchanged.

**Structured quota parts.** `quotaWindowParts` returns display-ordered windows, with each `kind` distinguishing a window from the budget, `name` giving its display name, `short` (0.23.0) the label the narrow line gives it (`5h` for an account-wide window, the model's short name such as `Fa` for a model-scoped one, `cr` for the budget), for rows too narrow for `name`, `figure` its shared figure wording, `remainingPercent` the clamped value when known, `resetIn` a bare future span, `checkedAt` the reading time, and `resetSinceReading` whether a reset arrived after that reading and no later than `now`; `age` is the optional stale marker. `figure` and `age` use the same wording as `quotaTextParts`, so callers can lay out rows without parsing strings.

**Where each plugin supplies a window's length.** The quota map already carries it: `windowMinutes` on a reading (`QuotaReadingEntry`, `ObservedReading`), projected as `ProjectedLimit.windowMinutes`; nothing was added to the map. openai-auth sets it from the usage response's `limit_window_seconds` (converted to minutes), the WebSocket `window_minutes` and the `x-codex-*-window-minutes` headers (`packages/core/src/pool-quota.ts`, `quota-normalize.ts`), only when the provider gave one. anthropic-auth must set `300` on `five_hour` and `10080` on `seven_day`: those field names fix the length, and without it the window is shown under its label. antigravity-auth's windows are model-scoped, so they are shown by label and a length is optional. (The anthropic-auth and antigravity-auth sources were not read for this note.)

**Projection.** A family request sees only its family's keys and the `all` keys, one entry per label. The label says how a family limit relates to a general one. Under the **same label** a family *reading* replaces the `all` entry for that label: use it only when the provider's family figure is a more specific view of the same cap (no current plugin relies on it; openai-auth stores only `all` keys). Under **different labels** both are projected and admission, selection weight and the break decision judge both, so a family cap that applies *on top of* the general cap must have its own label, or a family request never sees the general cap (pinned by `a family limit under its own label is projected beside the general limit of the same length`, `an exhausted general week refuses a family request whose own week is healthy` and `an exhausted family week refuses the family request and leaves the general request admitted`). A family *reading* shadows the `all` entry for its label; a family tombstone or absence record says only that no family-specific limit exists, so it does not hide an `all` entry for the same label and reaches the primitives only when there is none (library decision, pinned by `a family tombstone or absence record does not hide an all-models entry`). Limits are ordered longest stored `windowMinutes` first, unknown lengths last, then by label. Each limit carries its stored length as `windowMinutes`; an unknown stored length stays `undefined` and is never filled in by slot the way openai-auth's `getPresentQuotaWindows` fills `LEGACY_WINDOW_MINUTES` (declared divergence: a pre-dynamic-window snapshot migrated without a length sorts last and shows no length). `checkedAt` is the minimum reading time (the minimum evidence time when there is no reading), so a projection is only as fresh as its stalest reading; both the selection primitives and pending-bytes attribution see that minimum. A cleared budget projects no budget.

**Provider → (scope, window) mapping.** The library infers no labels; a plugin maps its provider's windows when it builds observations and passes the required labels per admission call. openai-auth: the wham/header primary window → `(all, primary)`, secondary → `(all, secondary)`, spend control → the budget, and a full poll covers both pairs; required labels `['primary']` (the default). anthropic-auth: `five_hour` and `seven_day` → `(all, five_hour)` and `(all, seven_day)`; a model-scoped week such as `seven_day_opus` → `(opus, seven_day_opus)`, keeping the provider's own field name as the label. The scoped week is an additional cap, not a more specific view of the general week, so it must **not** be stored as `(opus, seven_day)`: that label would replace the general week in an `opus` projection, and an exhausted general week would then admit an `opus` request. The adapter passes its own required labels, and records a scoped week as absent only when its source covers scoped limits with authority (a poll that lists them), never because a header-shaped push lacked one. Extra usage is not mapped to the budget by default; see *Native policy that stays in the adapter* under ./routing. antigravity-auth: each per-model quota → `(<model family>, <its window label>)`.

### ./limits

Shared limit policy for plugin adoption, not automatic adoption into any plugin.
Import from `@cortexkit/common-auth/limits`; the sibling
`@cortexkit/common-auth/limits/vault` entry supplies roster persistence. Both
published entries load without the optional peers `@cortexkit/claustrum-client`
and `@cortexkit/subc-client`. `test/limits/dist-import.test.ts` exercises both
entries and runs `decideAfterLimit` in an isolated project containing only the
package's published manifest and built `dist`, without the source tree or peers.
Build before running that test.

Key runtime exports and adoption inputs:

| export | input and responsibility |
| --- | --- |
| `decideAfterLimit(facts, axes)` | `PolicyFacts` and `LimitAxes`; returns a `LimitDecision`, without I/O |
| `limitPresets`, `confirmedAffinity`, `earliestPoolEngine`, `windowRouter`, `statusVaultOrder` | named immutable axis bundles listed below |
| `classifyHeaders`, `resolveReset`, `markFromSignal` | supplied response/reset evidence and failure history; no provider-specific wire parser |
| `createSessionActivityStore`, `sameAccountHoldFacts`, `readMaxSameAccountWait` | process-local session cache activity and normalized setting/hold facts |
| `holdWaitMaxS` | whole-second routing advice cap from current account identity, accepted cache activity and `routing.maxSameAccountWait`; pass the result to `askRouting`'s optional `holdWaitMaxS` input |
| `acquireLimitsRegistry`, `LIMITS_REGISTRY_KEY` | shared namespace ownership and dispatch/control coordination |
| `canonicalLimitsPath(path)` | nearest existing ancestor resolved through links, plus the missing folders and the store basename, for path-based namespaces |
| `LimitsEnvelopeConflictError`, `LimitsEnvelopeUnsupportedError` | terminal adapter errors: competing namespace writers or an unknown envelope schema |
| `createPoolLimitsAdapter({ namespace, store, now?, logger? })` | async reference adapter returning `PersistenceAdapter`; canonical provider/store namespace |
| `buildRefusal`, `registerLimitMessages`, `sanitizeRefusalLabel`, `formatDuration`, `formatReset` | typed refusal families, safe templates/labels and shared duration rendering |
| `waitForPi` | abortable wait/countdown only; the caller owns sending and final presentation |

**Same-account routing hold cap.** Import `holdWaitMaxS` from
`@cortexkit/common-auth/limits`. Calling
`holdWaitMaxS({ sessionId, activity?, accountKey, maxSameAccountWait?, now })`
returns whole seconds for `askRouting`'s
optional `holdWaitMaxS` input (forwarded as `hold_wait_max_s`). Supply the current
`activityStore.get(sessionId)` snapshot and the authoritative current `AccountKey`,
not an account id alone. The helper computes
`floor(max(0, min(settingMs, cacheExpiresAt - now)) / 1000)`, using the
limits activity rules: `0` disables a hold, `15` caps it at 900 seconds,
and `'max'` caps it at cache expiry. It returns `0` for a missing, evicted,
expired, mismatched or replaced-incarnation record, or a known zero TTL. With
no usable routing accessor it returns `undefined`, so an optional integration
does not impose a cap when routing is absent. This helper does not wait or
authorize a send; the plugin still caps the returned routing hold and re-checks
account eligibility and authorization to serve its credential before dispatch.

The entry also exports the contracts for `AccountKey`, `LimitSignal`, scopes,
request history, wait checkpoints and persistence commands. A plugin keeps its
own admission and transport code; these exports are not a replacement fetch loop.

**Decision boundary.** `decideAfterLimit(facts, axes)` is pure: callers supply
time, account bindings, admission, quota evidence, request history and host
facts. Its actions are `reroute`, `hold`, `retain`, `wait-then-reselect`,
`exclude-for-request`, `refuse` and `pass`, carrying `retryable` and
`hostRetry: 'leave' | 'veto'`. Provider wire parsers stay in plugins. The shared
generic header classifier is opt-in, produces unconfirmed hints on 429/503,
and is not selected by a preset. `markFromSignal` produces pool, family or exact-model
marks; the plugin supplies the effective model and `familyOf(model)` mapping.
The existing narrow `./opencode2` `LimitSignal` is unchanged; bridge a shared
signal with `toOpenCode2LimitSignal`, rather than replacing that host type.

**Presets are immutable axis bundles, not stored configuration.**

| preset | adoption target | same-account setting |
| --- | --- | --- |
| `confirmed-affinity` | anthropic-auth | cache-TTL-bounded holds and setting-capped fresh local-pool terminal metadata |
| `earliest-pool-engine` | antigravity-auth | disabled; conformance runs with `0` |
| `window-router` | openai-auth | disabled; baseline terminal metadata |
| `status-vault-order` | claustrum-auth | disabled; baseline terminal metadata |

**Antigravity long resets and readings.** `earliestPoolEngine` sets
`readingClearsCoveredScopes: 'on'`, and antigravity-auth applies two rules with it.

- **Long resets need a reading.** A `QUOTA_EXHAUSTED` reset longer than the
  failure ladder's longest step stands only when a dated quota reading for that
  model's pool shows 0% remaining. Otherwise the plugin stores the ordinary
  ladder mark. Google can state a multi-day reset for one oversized request
  while the pool still has quota, and that reset would otherwise block small
  requests too.
- **A newer reading clears.** A dated reading above 0% that is newer than a mark
  removes that pool's marks, under the mark's own lock. A mark written after the
  reading stays. In vault mode, a reading insula still serves after its last
  provider check failed counts by its own `checkedAt`, never by when it was
  served. A newer 0% reading only lengthens an existing mark and never creates
  one.

The axis is descriptive: the plugin implements both rules, and no shared
function reads it yet.

**Confirmed payment balance.** `statusVaultOrder` consumes a plugin-supplied
`payment-balance` signal, never a bare 402 or a provider body. It marks and
advances in vault order, defaulting to five minutes rather than the rate-limit
default of one minute. Numeric zero expires immediately; an invalid retry hint
or a non-finite millisecond deadline uses the default. OpenCode 1 and Pi retain
the signal's absolute retry deadline; OpenCode 2 uses the event-relative delay.
`payment-cap` and unknown 402 responses pass through without a mark or advance.

Optional `LimitMarkCause` metadata (`'rate-limit' | 'payment-balance'`) travels
with the deadline on `LimitMark`, `TimedMarkEntry`, mark commands and candidate
`TimedBlocker`s. Overwrite replaces cause and deadline together; legacy marks
with no cause stay unknown. Plugins must forward the cause from stored entries
when constructing blockers. No provider text, labels, credentials or bodies
belong in this field. The optional hint-marker axes `defaultMsByKind`, `causes`
and `ignoredKinds` keep other presets' mark policies unchanged.

The optional response-event `kind` records `RequestHistory.sawPaymentBalance`
only from parsed evidence. With this preset, an attempted balance failure and a
429 in either order produce the existing synthetic 429 at exhaustion; balance
alone passes the last provider response. For a fresh OpenCode 1 or Pi request, when
every admitted, placement-eligible account is actively balance-marked, including
a sole account, the local refusal is `claustrum-402`, message key
`payment.insufficient-balance`, status 402, JSON
`{"error":"claustrum-auth: insufficient balance"}`. Its Retry-After uses the
earliest eligible balance deadline, rounded up with a one-second minimum. Mixed
or unknown mark causes retain the existing 429. OpenCode 2 still permits its
request phase to dispatch a timed-marked account when all accounts are marked,
and leaves exhausted retry delays to the host. It forbids replay after output
and never reroutes foreign or unattributable attempts. When formatting any
actual local refusal on OpenCode 2, pass `host: 'opencode2'` to `buildRefusal`
and carry the returned `hostRetry: 'veto'` through the adapter's `responseRetry`
hook using response/attempt metadata, never response text matching.

After a successful top-up probe (or an unconfirmed cap response on an expired
balance probe), call `clearLimitsAfterProbe(registry, input)`. Supply the
`binding` and `baseRevision` captured by `observe` before the probe, unique
producer/operation ids, `evidenceAt`, `cause` and the covered `keys`. The operation
publishes a tombstone even if expiry already pruned the timer. It leaves other
accounts and active different-cause marks alone, and retains identity, epoch,
newer-evidence and revision fences. It does not wait; `beforeDispatch` joins the
clear acknowledgment before the next send to that account. Timed mark
publication never blocks the request path. Deadline equality permits a new
probe, not an extra millisecond wait.

Only `confirmed-affinity` currently selects `shortLimit.holdBound: 'cache-ttl'`
and `terminalMetadata: 'setting-capped-fresh'`. Its terminal cap from
`maxSameAccountWait` applies to `terminal.source: 'pool'`, not vault refusals.
The other presets select `'disabled'` and `'baseline'`, and changing that setting
does not change their decisions. Choosing these axes for another plugin is
adoption work.

**Opt-in terminal reset wait.** Set `TerminalScanFacts.waitForReset: { jitterMs }`
only when the user has enabled waiting for quota reset. The opt-in applies to
terminal quota on pool or vault routes, independent of the terminal metadata
axis. Every scan candidate must have a fresh, known future reset for each
blocking window. The scan takes the latest blocking reset per account, then the
earliest across accounts. If the scan cannot establish that reset, or if jitter
is not a finite non-negative integer, the decision is unchanged.

The wait rounds the time until reset up to whole seconds, then adds `jitterMs`.
Neither the cache TTL nor `maxSameAccountWait` (including `0`) bounds it.
OpenCode 1 refuses with a retryable `Retry-After` for the full wait. OpenCode 2
offers a terminal hold only in the retry phase with a retry left and a delay of
at most eight days. Pi waits and reselects once; a terminal wake that still
cannot send refuses instead of waiting again.

**Counted unconfirmed retains.** `confirmed-affinity` also sets
`unconfirmedRetainLimit: 2`; the other three presets leave it unset. This is an
axis, not a branch on the preset name. Supplying
`PolicyFacts.unconfirmedRetainCount` opts into the counted unconfirmed-429 rule
on all three hosts: counts `0` and `1` return `retain`, and count `2` reroutes to
the ready alternative with reason `unconfirmed-retry-limit`. If no alternative
is ready, ordinary exhausted-pool handling applies instead of retaining again.
Without the count fact, every legacy host-specific decision is unchanged,
including OpenCode 2 reselect and Pi pass-through. The legacy `retainBound: 'none'`
field still describes that uncounted path; anthropic-auth must supply the count
when adopting its current retry rule.

The counted retain carries `incrementUnconfirmedRetain: true` and `retryMs`.
Its wait is the minimum of 60,000 ms and all finite upstream retry/reset hints,
each clamped to at least zero, with no jitter or rounding. With no valid hint it
is 60,000 ms. Plugins parse retry-after seconds or HTTP dates, retry-after-ms,
and applicable reset timestamps into `retryHintsMs` (and/or `signal.retryAfterMs`)
without discarding shorter or past hints. Provider headers remain evidence, not
shared-parser inputs. A confirmed hold, credential recovery, elapsed hold or
move does not carry the increment flag. `retain` delegates the retry to the host;
it does not introduce a plugin-owned sleep.

Use the exported plugin-owned `UnconfirmedRetainCounter`, not `RequestHistory`,
for this budget. History belongs to one logical request, while an OpenCode 2
user turn can span several logical requests. The counter keeps only the current
turn and full `AccountKey` per session, with at most 4,096 sessions by default
(oldest insertion evicted; constructor accepts a positive integer capacity).
Reading `count(sessionId, turnId, account)` does not mutate it. Pass that value
into the pure decision, then call `increment(sessionId, turnId, account)` once
only when executing a retain carrying the flag, never on repeated decision polls.
The owning plugin must serialize decision/commit for the session. A changed turn
or account starts at zero; no counter state is persisted or sent to a provider.

Use the billing-lineage prompt id, falling back to the session id, for OpenCode 1
turns; `requestOptions.billingLineage.promptId`, falling back to request kind,
for OpenCode 2; and the latest user message's timestamp (as a string) for Pi.
Call `clear(sessionId)` on a move, API fallback, session idle or delete, and on
Pi `agent_settled`; call `clearAll()` on shutdown. Clearing on a move is required
even when returning to an account already used in the same turn. These lifecycle
hooks belong to plugins; the shared decision has no session lifecycle side effects.

**Activity and waiting.** `routing.maxSameAccountWait` is `0 | 15 | 'max'`,
defaulting to `15` for an absent or invalid value. A same-account hold must fit
both that setting and the session cache expiry, including once-per-hold
deterministic jitter and whole-second rounding. An activity record holds the
full `AccountKey` (namespace, row reference and identity incarnation),
`lastAcceptedAt` and the longest `ttlMs` written by the accepted response.
Call `activityStore.recordAccepted({ sessionId, accountKey, currentAccountKey,
lastAcceptedAt, ttlMs? })` for accepted responses and successful 2xx keep-warm
prewarms; both count as cache activity. `currentAccountKey` is the authoritative
binding at completion, so a stale incarnation's update is rejected. Unknown,
negative or non-finite TTL means five minutes; known TTL `0` means no cache and
never holds. Records are process-local, one per session, overwritten on an
account change and evicted oldest-first beyond 256 sessions. Call
`activityStore.forgetSession(sessionId)` when the plugin forgets a session or
the host deletes it. Missing, account-mismatched, evicted or replaced-incarnation
records cannot hold.

A wait returns a target and a checkpoint of the account incarnation and
confirmed blocker resets. Before sending, reload/revalidate admission, access,
identity, custody and control fences, and the cache bound for a same-account
hold. A checkpointed blocker is lifted for one dispatch only if its current
reset is no later than both its checkpointed reset and the target, and its
incarnation still matches. Passing time does not refresh a reading. A newer
reset, changed incarnation, floor or capped target before the reset must
re-decide; never send solely because a timer elapsed. Pass lifted windows to
`./routing` admission's optional `liftedWindows` input so its unknown-reset gate
does not reject that one dispatch; quota pulls are still requested.

The library supplies host refusal envelopes, duration rendering and wording
validation. Plugins supply typed message templates, not replacement wire
builders. New local-pool terminal text distinguishes the capped retry delay
from the true reset; stale or unknown evidence never becomes a real wait.
Without an applicable `waitForReset` opt-in, setting `0` uses non-retryable
refusal plus veto, with only a known true reset as informational Retry-After.
Recorded-format conformance tests marked "changes on adoption" capture the
original plugin text, not wording the shared formatter promises to preserve.
Auth wording and Pi error-event presentation remain plugin-owned. The Pi wait
helper only waits with an abortable countdown and returns `'elapsed'` or
`'aborted'`; it never sends. The caller performs the wake re-check, sends or
gives the final refusal after elapsed, and ends without refusal after abort.

**Registry and persistence.** One process-wide schema-v1 registry shares each
canonical store/roster namespace. Timed marks publish detached and debounced at
1000 ms; clear/access commands are ordered and acknowledged before dispatch to
the affected account only. Dispatch joins one in-flight namespace reload when
the last successful read is older than 1000 ms; there is no read on every
decision within the fresh interval. Active namespaces reload at least every
1000 ms plus read latency; timers stop after 5 seconds idle and the next dispatch
joins a reload. A failed write/reload sets `degradedAgreement`; a later read
alone does not clear it before pending failures settle and an authoritative
snapshot loads. There is no convergence bound while storage is unavailable.
Dispose flushes/unsubscribes; failed flushes retain pending commands and their
per-account dispatch barriers for the replacement owner to hydrate before
dispatch.

A dated clear checks each listed scope/window independently. A `committed`
outcome means the operation was recorded, not that every listed key was cleared.
Check the resulting snapshot before treating a particular key as clear.

**With older writers.** The protection against a delayed older mark restarting
an expired `latest-evidence` hold requires an updated process to prune the
expired winner and retain its evidence until the revision watermark covers it.
A mark that wins on newer evidence over a dated clear is stored with its base
revision raised to that clear's revision, so a 0.60.2 reader, which prunes by
stored base, keeps it. If the file is later rolled back or forked and a 0.60.2
process runs the lost-history recovery, that recovery keeps one clear per key
and can drop an older undated clear the raised mark never saw, so the mark can
hold until it expires. Clears published by 0.60.2 are
undated on disk and all-or-nothing. These mixed-version limits go away once all
writers are updated.

Build path-based namespaces with `canonicalLimitsPath(path)`, for example
`JSON.stringify(['my-plugin', provider, canonicalLimitsPath(path)])`. It resolves
the nearest existing ancestor folder with `fs.realpathSync.native` and appends
the missing folders and the file name unchanged, so symlinked folders agree
even before the store file or its folders exist, and still agree after they are
created. When no ancestor exists it returns `path.resolve(path)`; no lowercasing
is performed. Adapters use the namespace they receive unchanged.

Both adapters treat a foreign-namespace or malformed schema-v1 envelope (including
a non-object value) as fresh, authoritative state. The next commit replaces it
under the existing store lock and emits one redacted logger warning containing
only `foreign-namespace` or `malformed`, not a path, namespace or account. Timed
marks are advisory; losing them costs at most another provider answer per account.
Commands bound to the old namespace remain rejected as `wrong-namespace`. Each
adapter can replace once in its lifetime. Another replaceable envelope then
permanently throws `LimitsEnvelopeConflictError`; an object with any schemaVersion
other than 1 permanently throws `LimitsEnvelopeUnsupportedError` without writing.
Neither terminal error permits internal envelope-loss repair to write. For valid
envelopes, missing or rolled-back state still triggers restrictive recovery from
durable observations; agreement stays degraded until repair is acknowledged.

If the first registry read throws either terminal error, acquisition rejects with
that error. After hydration, a terminal read or commit abandons tracking instead:
the read-only `registry.abandoned` becomes `'conflict'` or `'unsupported'`
(`LimitsAbandonReason`), and optional `onAbandon(reason)` acquire callbacks notify
owners. Abandonment stops reload/publication timers, unsubscribes, drops pending
journals and restrictions without flushing, and initiates no more adapter writes.
`beforeDispatch` returns an empty limits snapshot and `blocked: false`; abandonment
means no limits tracking, never a refusal to send requests. `dispose()` after
abandonment does not flush. Owners should release the registry, serve without it,
and not reacquire that store in the same process. A commit already in flight
cannot be cancelled by the registry; its result is ignored after abandonment.

The pool reference adapter stores `commonAuthLimits` at the config's top level,
outside `POOL_OWNED_KEYS`, through the optional
`PoolStore.updateLimitsNamespace`. Activate after `initialize()` or ready
`load()`; activation refuses with `pool-not-ready`, or `limits-unsupported` for a
structural store lacking that method. The method reads current envelope and row
bindings under the store locks; do not substitute `updateSettings`.
`updateSettings` preserves the envelope and refuses attempts to alter it.
`readSettings` and `POOL_OWNED_KEYS` keep their existing meaning. Calls inside
`onPersisted`, `onFailure` or a pull are supported; hooks/mutators executing
under the store locks refuse reentry immediately with `PoolReentryError`.
Refresh/rotate and first identity discovery remain compatible; replacement or
a conflicting known identity rejects commands observed against the old binding.
The optional second argument to `updateLimitsNamespace` is
`PoolLimitsWriteOptions`: `beforePublish()` checks immediately before publication,
and non-throwing `onPublished()` records publication while the locks remain held,
even if a later step fails. The limits adapter uses these hooks to consume its
replacement allowance before post-write failures or another writer can intervene.
`MutateVaultRosterOptions.onPublished` provides the same notification for rosters.

### ./limits/vault

The vault reference persistence adapter uses the roster's top-level `limits`
field through `mutateVaultRoster`, not the local account store. It imports the
roster module directly, not the optional-peer-loading `./claustrum` barrel.
Its runtime export is
`createVaultLimitsAdapter({ namespace, path, now?, logger? })`, returning
`Promise<PersistenceAdapter>`; `VaultLimitsAdapterOptions` is its options type.
`VaultRosterFile.limits` and `decodeRoster` preserve a valid envelope through
discovery, accept, decline, reorder and quota writes. No store migration is
required. A custom namespace may instead supply the `PersistenceAdapter`
contract exported from `./limits`.

The vault incarnation is `(routeId, addedAt)`, validated against the current
roster under its write lock. Removal/re-addition or a conflicting known account
rejects an old command. Alias changes, a new representative credential for the
same account, and an unclaimed observation later bound to that account accept.

**Declared persistence limits (both adapters).**

- Revision ordering and clear preservation require cooperating writers holding
  live leases. A holder stalled beyond lease expiry can still overwrite its
  successor. This stalled-holder case is not tested or covered by the ordering
  guarantee; writes are not fenced at commit time.
- Older common-auth writers can strip either envelope. Loss detection sets
  `degradedAgreement`, merges known marks, clear tombstones, operation ids and
  access state into the present generation, and advances a recovery barrier so
  pre-recovery commands are rejected. Restrictive access commands can be rebased
  and resubmitted; stale timed marks cannot. A clear that no running new-version
  process ever observed cannot be recovered. Do not promise safety against
  arbitrary older writers.
- At most 1024 tombstones and 1024 operation ids are kept per namespace;
  compaction advances a low-watermark that rejects older commands. Consecutive
  failure history is process-local; reloading persisted timed marks and reset
  deadlines does not restore consecutive-failure counters.
- A vault route removed and returned within the same millisecond cannot be
  distinguished by `addedAt`. If a Claustrum hub member's plugin changes its
  roster file path (for example after a plugin fingerprint change), that path
  starts an empty limits namespace.
- A different registry schema version refuses activation. Provider parsing,
  plugin adoption, the insula reply-quota feed, background quota scheduling,
  and new pacing modes are outside this release's shared policy. Counted retains
  require the plugin-owned counter and lifecycle hooks described above.
  Conformance over supplied facts is not whole-plugin validation: each adopter
  must check its provider parsers, real transport and installed host/coordinator
  version.

### ./routing

Pure functions; every input is per call and nothing is persisted. Rate-limit marks, refresh backoff, killswitch verdicts, reserve percent, pending bytes, pins, identities and `formerMainId` are all caller-held.

| export | parameters | returns | errors |
| --- | --- | --- | --- |
| `admit(input)` | `{ rows: { id, kind: 'oauth' \| 'api-key', quota? }[], scope = 'all', requiredLabels = ['primary'], now, rateLimitMarks?: Map<id, expiresAtMs>, refreshBackoff?: Map<id, retryAtMs>, requestPull?: (id) => void }` | `{ admitted: { id, kind, projection?, lastPath? }[], refused: AdmissionRefusal[], excluded: { id, reason: 'rate-limited' \| 'refresh-backoff', until }[], pulls: id[] }` | — |
| `routeOrdered(input)` | `admit`'s input plus `placement = 'roster'`, `formerMainId = 'main'`, `killswitch?: Map<id, boolean>` | `{ order: id[], admission }` | — |
| `nextOrderedAttempt(order, attempts, retryStatuses)` | the order, `{ id, status? }[]` tried so far, the statuses that move on | next id, or `undefined` when the last status is not a retry status (a missing status never retries) or every row was tried | — |
| `resolveRoutingMode(value)` | the persisted `routing.mode` | `{ mode: 'ordered' \| 'sticky-balanced', placement: 'roster' \| 'main-first' \| 'fallback-first' }` | — |
| `orderForPlacement(ids, placement, formerMainId = 'main')` | roster ids | reordered copy | — |
| `routeSticky(input)` | `admit`'s input plus `requestBytes`, `pendingBytes?`, `killswitch?`, `reservePercent?: Record<label, percent>`, `rowReservePercent?: Map<id, Record<label, percent>> \| (row) => Record<label, percent> \| undefined` (since 0.2.3), `refusedPinPolicy?: 'keep' \| 'move-on-confirmed-exhaustion'` (since 0.2.3, default `keep`), `resetCreditsApplicable?`, `pin?: StickyPin`, `identities?: Map<id, wireIdentity>`, `onEmptyWeightedSet?` | `{ outcome: 'dispatch', accountId, source: 'pin' \| 'weighted' \| 'mode-fallback', quotaCheckedAt?, pin: PinAction, refusedSelections, admission }` or `{ outcome: 'no-admissible-account', pin, refusedSelections, admission }` | — |
| `decideStickyBreak({ quota, quotaCheckedAt?, status?, now, killswitchPasses?, classifyStatus? })` | a projection; `classifyStatus?: (status \| undefined) => 'permanent' \| 'transient' \| 'healthy'`, default `defaultStickyStatusClass` | openai-auth's decision; an exhausted decision names `window: { scope, label }`; `permanent` migrates before quota is consulted, `transient` and `healthy` become the retain reason unless the quota says the row is spent | — |
| `defaultStickyStatusClass(status)` | the failed response's status, `undefined` for no response | openai-auth's rule: 401 and 403 `permanent`; no response, 0, non-finite, 429 and 5xx `transient`; anything else `healthy` | — |
| `selectStickyCandidate(input)` | openai-auth's input with `quota` a projection and `reservePercent` keyed by label | `{ accountId, quotaCheckedAt?, source }` or `undefined` | throws on an empty candidate list, as openai-auth does |
| `isPinValid(pin, validIds, currentIdentity)`, `pendingBytesForPins(pins, quotaCheckedAtById, excludedSessionKey?)` | pins as `[sessionKey, StickyPin]` pairs | validity; bytes per row | — |

**Admission.** A marked row is excluded before any quota gate while `now < expiresAt`; a backed-off row is likewise excluded until its retry time. At expiry the row is evaluated again in its roster position. Neither exclusion reorders or re-weights any other row. Stage-1 gates, in order:

1. API-key rows are admitted without quota.
2. No projected entry for the scope → `needs-first-reading`.
3. A required label with no entry → `unknown-window`.
4. A reading at or above 100% whose reset is missing, unparsable or not after `now` → `unknown-reset`, whether or not the row has prepaid billing. A reading below 100% does not fail this gate. A matching wake lift waives only this gate for one dispatch and still requests a pull.
5. A reading at or above 100% with a future reset → `exhausted` only if the projection has usable prepaid credits (`hasCredits` or `unlimited`) or a recorded workspace spending cap (`budget`). A missing, invalid or false/false credit record does not establish prepaid billing. Without credits or a cap, a full reading with a future reset stays admitted unless another gate or a live mark excludes the row.

Gates 4 and 5 judge every projected limit, including a third window. Gates 2 to 4 request a pull: `requestPull(id)` is called synchronously without waiting, once per row. Every call evaluates every candidate, so a caller that fires a real pull should dedupe pulls already in flight. In stage 2, a surviving row with a spent budget (`budgetExhaustedResetAt`) is refused as `budget-spent` unless every serving survivor is spent; those rows are kept with `lastPath: true`. API-key rows count as survivors; a marked, backed-off, stage-1-refused or killswitch-killed row cannot use the last path. The budget signal ignores staleness, as openai-auth's `isQuotaExhausted` does.

**Ordered.** `routing.mode` absent or unrecognised resolves to `ordered` in roster order, where legacy readers defaulted to `main-first`; the persisted value is never rewritten. `main-first` and `fallback-first` place the row named by `formerMainId` (default `main`) first or last when that row exists. The follow-up supplies the recorded former-main id; nothing here reads `commonAuthPool`. The retry statuses have no default and are always the caller's.

**Sticky-balanced.** Each window's placement weight is its spendable percent over the hours to its reset. The account's weight is its most constrained window (including a third window when one exists) or credit budget. A full window still has zero positive weight even when it is admitted for a valid pin or a fallback. Reserves are per window label: `reservePercent` applies to every row, and `rowReservePercent` (a map by row id or a function of the row, since 0.2.3) replaces it on rows it covers.

`decideStickyBreak` migrates on permanent failure, a fresh killswitch verdict or a spent budget. On a row with prepaid billing it also migrates on a full reading whose reset has not passed, reporting `window: { scope, label }` and naming the longest when several are full. A full reading without prepaid billing does not by itself break a pin. `classifyStatus` lets the adapter distinguish a policy 403 from a permanent account failure. The classifier sees only the status, so an adapter that needs the response body makes that distinction before calling it.

`routeSticky` dispatches a valid pin whose row is admitted and not killed. Otherwise it runs selection over the non-excluded rows, drops each selected row that admission refused, and re-runs until a row is admitted or none is left (`no-admissible-account`). Under `refusedPinPolicy: 'keep'` (the default), a valid pin is retained even if its row is refused, excluded or killed. Under `'move-on-confirmed-exhaustion'` (since 0.2.3), the pin moves to the dispatched row if its own row was refused `exhausted` or `budget-spent`, or killed by the killswitch. Unknown quota, a live mark and refresh backoff cause a detour without changing the pin. With nothing admissible, a valid pin is retained under either policy. If the pinned row is missing or both it and the pin have known identities that differ, the pin is replaced on dispatch (`assign`, carrying the row's current identity) or `clear`ed when nothing is admissible. An unknown identity on either side keeps the pin valid. This subpath does not persist pins, pending bytes or assignment maps.

**Native policy that stays in the adapter.** Each of the following was considered for a new library option or hook; none is needed, because the adapter already controls the input that decides it, and each is provider policy the library must not encode.

- *API-key admission.* Admission's first gate admits an API-key row without consulting quota, so a spent OAuth budget beside it is refused rather than kept as the last path. An adapter that only permits a paid fallback after confirmed OAuth exhaustion first evaluates the OAuth rows alone. It uses its own provider refusal evidence for excluded rows as well as `exhausted` refusals for prepaid-protected rows: a live mark is an exclusion, not a gate-5 refusal, and a full reading alone cannot confirm exhaustion on other rows. It includes API keys in the dispatch pool only when its fallback rule is met; model-only exhaustion, unknown quota, token failures and an empty OAuth pool are not evidence of fresh general-window exhaustion.
- *Short-reset holds.* Exclusions (`rateLimitMarks`, `refreshBackoff`) route a request around a pin while keeping the pin record. A provider that instead holds through a short window's reset decides that before calling `routeSticky`. It checks scoped and longer windows for blockers from provider refusals or prepaid protection, then waits within its own bound before selecting again. Gate 5 reports the longest full window on a prepaid-protected row; a full reading elsewhere does not confirm a blocker. After the reset passes, a stored 100% reading with a passed reset is refused `unknown-reset` with a pull unless a matching wake lift applies.
- *Model-change pin invalidation.* `StickyPin` carries no model. The pin is caller-held, so the adapter clears it, and anything it derives from it such as a preferred keepalive route, when the user-selected model changes (within a family too), keeps it through its own internal recovery, and calls `routeSticky` without a pin to get a fresh `assign`. What counts as a model change is the provider's decision, so a model field on the pin would encode policy.
- *Extra usage versus the budget.* The budget axis has openai-auth's semantics: a reached budget is refused unless every survivor is spent (the last path), and its remaining percent weighs placement. A provider's paid overflow allowance is not that unless its billing rules say so; by default it stays out of the quota map, and any billing eligibility it gates is applied by the adapter when it chooses rows.
- *Status and refusal classification.* `classifyStatus` (above) is the seam for a 403 that is not an account failure. A model safety refusal inside a successful response is not a status at all: the adapter does not call `decideStickyBreak` for it. For an actual limit refusal before output, the adapter can retry on an admitted alternative and supply a live mark for later routing. Store the reported `usedPercent` without rounding it to a whole percent: 99.5% does not meet the numeric threshold, and display rounding does not establish a provider refusal.

### ./routing-accessor

Optional process-global THALAMUS routing for **vault mode only**, plus advisory
turn notes for request shaping and reports for plugin waits and refusal fallback.
Routing's account ids are vault account ids, not plugin route ids or local pool
row ids. Local pool rows are unknown to routing. No auth plugin adopts this
client yet.

Runtime exports: `accountChoice`, `askRouting`, `askRoutingUntilCapacity`, `billingSignIn`, `canContinueBilling`, `reportRouting`, `turnNotes`,
`CACHE_WARM_STOP_REASONS`, `isCacheWarmStopReason`, `PLUGIN_WAIT_REASONS`. Type exports:
`RoutingCandidate`, `AskRoutingInput`, `RoutingHold`, `RoutingSelection`, `RoutingRefusal`,
`RoutingCapacityWaitReason`, `ReportRoutingInput`, `BillingUsage`, `BillingRequestKind`,
`BillingOutcome`, `BillingSignIn`, `PluginWaitReason`.

| export | parameters | returns | errors |
| --- | --- | --- | --- |
| `askRouting(input)` | `{ sessionId, provider, modelId, candidates: { accountId, credentialId, ...metadata }[], deadlineMs?, signal?, holdWaitMaxS?, refusals?, warmCredentialId?, requestId?, step?, paidCredits?, continueBilling? }`; deadline defaults to 1500 ms, allowing for slower responses without bypassing routing | `Promise<RoutingSelection<Candidate> \| undefined>`; `refusals: true` also admits `RoutingRefusal`. The selection keeps the original `candidate` with its inferred type and may include `admissionId` for a model retirement report, `paidCredits` for billing reports, and `continueBilling: true` when a capable runner confirms an opted-in admission can be continued | Rejects with the signal's abort reason on cancellation; bridge failures still return `undefined` |
| `askRouting(input)` (continue) | Adds `{ mode: 'continue', requestId, after?, exhausted }` to the base input | Sends `mode`, `request_id`, optional `after` and `exhausted` for a proved quota limit or definite sign-in signal | Invalid `after` or `exhausted.startedAtMs` is omitted; validation of the rest of the proof is unchanged |
| `askRouting(input)` (billing continuation) | `{ mode: 'continue', requestId, after, exhausted: { limitWindow: 'billing_exhausted', admissionId, attemptId, accountId, credentialId, status, providerCode, startedAtMs, observedAtMs, uncharged: true, beforeOutput: true } }`; `after` names the question that chose the key that just ran out | Only asks a capable runner; a confirmed selection keeps the original admission id, provides the answering `requestId`, and may include `continueBilling: true` for another continuation | An invalid proof sends nothing; an unsupported handle or unconfirmed answer gives `undefined` |
| `canContinueBilling(sessionId)` | session id | `true` only if the current handle advertises `account_continue_billing: true` | Missing or unreadable capability returns `false` |
| `accountChoice(sessionId)` | session id | `string \| undefined`: what the handle's `account_choice()` says now | never throws and never logs; a missing function, a promise, a throw or a value that is not a non-empty string of at most 256 characters without control characters returns `undefined` |
| `billingSignIn(facts, provider)` | a receipt's `rowFacts` (or `undefined`) and the provider id the plugin asked for | `{ provider?, authMethod? } \| undefined`, for `signIn` in a billing report | pure; `undefined` when neither member is known |
| `askRouting(input)` (warm account hint) | Optional `warmCredentialId`: the vault credential id of the account the plugin's own sticky choice has this session on | Adds `warm_credential` to the account question only for a non-empty string of at most 256 characters, with no control characters (U+0000–U+001F or U+007F–U+009F), equal to a candidate's `credentialId` | Invalid or filtered-out hints are omitted without failing the call |
| `askRoutingUntilCapacity(input, options)` | Same input, plus `{ signal?, now?, sleep?, currentCandidates? }`; a first ask may set `waitsForSelection: true` when the run holds no account yet | Waits on `concurrency_full` and retries missing answers while waiting; with `waitsForSelection`, also waits on `account_selection_refused` / `account_selection_unavailable`; otherwise returns the answer with the same type as `askRouting` with refusals enabled | Rejects with the signal's abort reason on cancellation |
| `reportRouting(input)` | `{ sessionId, accountId, credentialId?, requestId?, startedAtMs? }` with `served` (`headers`), `exhausted` (`window: '5h' \| '7d', pool?, resetsAt?, observedAtMs?`), or `credential_refused` (`credentialId` required, `providerCode`) as `outcome` | `void`; fire-and-forget, never awaits routing | never throws; invalid request ids or times are omitted; invalid exhausted windows or pools, or invalid credential-refusal codes or credential ids, send nothing |
| `reportRouting(input)` (transient backoff) | `{ sessionId, accountId, credentialId?, kind: 'transient_backoff', retryAtMs, providerCode?, requestId?, startedAtMs? }` | `void`; sends `{ kind: 'transient_backoff', account_id, credential_id?, retry_at_ms, provider_code?, request_id?, started_at_ms? }` through the session handle | never throws; invalid `requestId` and `startedAtMs` are omitted; other invalid fields drop the report |
| `reportRouting(input)` (model retired) | `{ sessionId, accountId, credentialId, admissionId, kind: 'model_retired', provider, model, status: 410, providerCode }`; all fields required | `void`; sends `{ kind: 'model_retired', admission_id, provider, model, account_id, credential_id, status: 410, provider_code }` through the session handle without waiting | never throws; invalid input is dropped, with one warning per process that includes no input values |
| `turnNotes(sessionId)` | session id | `readonly { afterToolUseId: string, text: string }[]` in the order returned by `turn_notes()`; fresh objects | never throws; if no routing handle is available or reading it fails, returns `[]`; invalid entries are dropped |
| `reportRouting(input)` (turn notes) | `{ sessionId, kind: 'turn_notes_supported', model: string, supported: boolean }` or `{ sessionId, kind: 'turn_note_skipped', after_tool_use_id: string, reason: 'anchor_missing' \| 'before_user_message' \| 'unsupported_model' \| 'not_oauth' }` | `void`; one fire-and-forget call per event, never batched | never throws; invalid payloads send nothing |
| `reportRouting(input)` (billing) | `{ sessionId, kind: 'billing', attemptId, requestKind, credentialId, provider, model, outcome, accountId?, providerRequestId?, providerResponseId?, userMessageId?, status?, attempt?, chargeBasis?, paidCredits?, billingExhausted?, signIn?, usage?, usageByModel?, cache?, fallback? }` | `void`; synchronous and fire-and-forget, never waits for the handle | never throws; invalid required fields send nothing, invalid optional members are omitted |
| `reportRouting(input)` (wait) | `{ sessionId, kind: 'wait', phase, waitId, reason: PluginWaitReason, nextMs?, attempt?, message?, outcome? }` | `void`; fire-and-forget through the session handle's `report({ kind: 'wait', phase, wait_id, reason, next_ms?, attempt?, message?, outcome? })`, with no session or account fields on the wire | never throws; invalid required fields send nothing, invalid optional members are dropped, and `outcome` is dropped on `start`; missing or throwing accessors are ignored |
| `reportRouting(input)` (fallback attempt) | `{ sessionId, kind: 'fallback_attempt', requestId, by, cause }` | `void`; fire-and-forget through the session handle's `report({ kind: 'fallback_attempt', request_id, by, cause })` | never throws; invalid inputs send nothing |

`warmCredentialId` is a hint, never a pin, and does not change how `askRouting`
reads the answer. Routing uses it only while it holds no account for the
conversation and only if that account passes its normal checks. Thalamus's relay
forwards the hint only while routing advertises the capability.

**Empty paid balance.** If a billing continuation returns `undefined`, do not
send again: end with the provider's refusal, not a local choice or a fresh ask.
Do not also send a `credential_refused` report; the runner records the refusal
from the proof. Only a capacity refusal triggers a recheck, with a new question
id and the same `after` and proof. A missing answer during the wait repeats that
question unchanged. Use the selection's returned `requestId` in the attempt's
reports and as `after` if the next key also runs empty. The proof's `attemptId`
is the one of the failed attempt's own billing report, and that report carries
`billingExhausted: true`, so the runner never takes it for the successful
attempt, whichever report arrives first.

**Spending checks (since 0.68.0).** Set `step: 'main'` on asks for the run's own
model step so Thalamus can check the spending limit. Leave it out for titles,
summaries, compaction, warms, and forks. The accessor sends the marker on plain
and continue asks and on every capacity or selection re-ask. An unset or invalid
value leaves the wire body unchanged. With refusals enabled, a blocked step
returns `{ refused: { code: 'account_selection_final', routingCode: 'spend_limit' } }`.

**Plugin wait reports.** `sessionId` must be a non-empty string, `phase` must be
`start` or `end`, and `waitId` must match `^[A-Za-z0-9._:-]{1,64}$`.
`PluginWaitReason` and the readonly `PLUGIN_WAIT_REASONS` array define the closed
set `account_limit`, `account_free`, `rate_limited`, `server_busy`, `quota_reading`,
`routing_hold`; add new reasons here and in the routing contract together. An
invalid or missing required field sends nothing. Optional fields are copied only
when valid: `nextMs` is a positive safe integer giving the absolute epoch-millisecond
time of the next attempt, `attempt` is an integer of at least 1, and `message` is a
string of 1–160 characters with no C0, DEL or C1 control characters. Invalid
messages are dropped, never trimmed. `outcome` is `resumed`, `cancelled` or
`abandoned` and is copied only on `end`. No other input fields are forwarded.

Plugins report only waits planned to last 2 s or more and report `end` when they
see the wait end. The runner also clears an open wait at the next account question,
served or billing report, stored reply, or run end, so a plugin that cannot see
the end (OpenCode 2, where the host owns the retry delay) may skip `end`. Starting
a new `waitId` replaces the open wait. `message` must be one of the plugin's fixed
texts, never provider text, an account label or an id.

`turnNotes` synchronously reads the handle's `turn_notes()` member as advisory
input for request shaping. Nothing is persisted by this module. Plugins on routes
the runner does not serve simply get `[]`. Each note's `afterToolUseId` is the
provider's tool-call id exactly as it appears in the request body. Both fields
must be strings; the id must be non-empty, `text` must contain something other
than whitespace, and `text` must be at most 16,384 UTF-8 bytes. Async or
non-array results are ignored; valid neighbours of invalid entries keep their
original order. The returned array and objects do not share mutable state with
the values returned by `turn_notes()`.

Turn-note reports use the same session handle's `report(payload)` path, without
a session field or account identity in the payload. `model` and
`after_tool_use_id` must be non-empty strings, `supported` must be a boolean, and
the four skip reasons above form a closed set. Reporting once per session and
model or anchor is the caller's responsibility; the accessor does not deduplicate.

**Account choice.** A plugin that asks for an account once per user turn can call
`accountChoice(sessionId)` before each request. The host changes the value when
the account must be chosen again, for example after the person changed model or
speed in the middle of a turn. Keep the value from the last account question and
ask again only when the new one is different. The text has no meaning of its own:
only compare it, and don't log it. `undefined` means the host doesn't say, so
keep asking once per turn. Nothing is cached, and there is no I/O.

**Billing reports.** Callers send one `kind: 'billing'` report per physical model
request, after the request ends (including a cut or failed request), not a start
report or a report with a `final` member. The accessor does not deduplicate.
The required input strings are `attemptId`, `credentialId` (the vault record id),
`provider` and `model`. `requestKind` must be `primary`, `title`, `compaction`,
`generate`, `keep_warm` or `prime`; `outcome` must be `completed`, `cut` or `failed`.
An empty or missing required string or an invalid required enum sends nothing.

The optional strings are `accountId`, `providerRequestId`, `providerResponseId`
and `userMessageId`. `status` is a non-negative integer HTTP status; `attempt` is
a positive integer (THALAMUS defaults it to 1 when omitted). `chargeBasis` is
only `subscription_included` or `metered_api`. Invalid optional members are left
out without dropping the report. Input names are camelCase; the handle receives
only `kind`, `attempt_id`, `request_kind`, `credential_id`, `provider`, `model`,
`outcome` and the valid optional `account_id`, `provider_request_id`,
`provider_response_id`, `user_message_id`, `status`, `attempt`, `charge_basis`,
`paid_credits`, `billing_exhausted`, `sign_in`, `usage`, `usage_by_model`, `cache` and `fallback`. The session id is used to find
the handle, not sent in the payload. Unknown input members are never copied.

**Sign-in facts.** `signIn` is `{ provider?: string, authMethod?: string }`, sent
as `sign_in: { provider, auth_method }`. It says what was known about the
credential when it was chosen for this attempt, so Thalamus can record whose
sign-in paid. Build it with
`billingSignIn(receipt.rowFacts, provider)`, using the receipt this attempt was
sent with:

- `receipt.rowFacts` is what the vault's list said about the credential when the
  receipt was served. Don't replace it with a later reading.
- `provider` is the provider id the plugin asked for. It is reported only if the
  vault's row lists exactly that id. Never pass the first id of the row or the
  host's own provider name to fill a gap.

Leave a member out when it is unknown. Each must be a non-empty string of at
most 64 characters without control characters; a bad member is left out alone
and the report is still sent. Without a valid member there is no `sign_in`, and
a report without `signIn` has the same bytes as before. Unlike
`billing_exhausted`, `sign_in` is sent to every runner, because Thalamus 0.1.3
and newer ignore a billing member they don't know.

`BillingUsage` accepts optional `input`, `output`, `cacheRead`, `cacheWrite`,
`cacheWrite5m`, `cacheWrite1h` and `reasoning` counts, plus the optional boolean
`reasoningIncludedInOutput`. Counts must be non-negative safe integers. The wire
names are `input`, `output`, `cache_read`, `cache_write`, `cache_write_5m`,
`cache_write_1h`, `reasoning` and `reasoning_included_in_output`. An unread or
omitted count is **left out, never sent as 0**; an explicit zero is preserved as a
real reading. Invalid counts are dropped, and `usage` is omitted when no valid
members remain. `usageByModel` accepts `{ modelUsed, usage }` entries, sent as
`usage_by_model: [{ model_used, usage }]` with the same usage filtering. Entries
without a non-empty string `modelUsed`, or without a valid reading in `usage`,
are dropped, because THALAMUS rejects the whole report when an entry has no usage
object. An empty resulting list is omitted.

The optional `cache` input is `{ ttlMs?: number, implicit?: true,
warming?: { on: boolean, stopReason?: CacheWarmStopReason } }`. It belongs on the
same end-of-request billing report, not a second report. `ttlMs` is the provable
lifetime of the cache entry this request wrote or refreshed, in positive safe
integer milliseconds, sent as `ttl_ms`. Use `implicit: true` instead when the
provider caches without a lifetime the client chose; `implicit: false` is never
sent. If both lifetime members are supplied, neither is sent, but valid warming
state is kept. Missing facts mean unknown, never a default.

`warming` is sent only when `on` is a boolean. `stopReason` becomes `stop_reason`
only when `on` is false and the reason is `cost-cap`, `count-cap`,
`deadline-missed` (since 0.51.0), `outside-hours`, `run-ended`, `session-ended` or
`unsupported`; an unknown reason or a reason with `on: true` is omitted without
dropping `on`. `CACHE_WARM_STOP_REASONS` lists those reasons, and
`isCacheWarmStopReason(value)` guards them. `CacheWarmStopReason`
still accepts future strings, and `reportCacheWarmStopped` still forwards any
string unchanged; only billing has the closed reason set. No other cache or
warming members are copied. An empty sanitized cache object is omitted, and
billing reports without cache facts are unchanged.

Since 0.62.0, `cache.chain` is `{ continued: boolean, reason?: CacheChainReason }`:
whether the request extended the session's server-side conversation chain (a
message thread, a `previous_response_id` chain), and when it did not, why it
was sent in full. It is sent as `chain: { continued, reason }`. `reason` is
`first`, `expired`, `account_changed`, `request_changed`, `history_changed` or
`not_chained` (a request kind that never chains), or any later lowercase code
matching `^[a-z0-9_]{1,64}$`. Send a reason with every `continued: false`;
readers class a bare `false` as unexplained. A malformed reason is dropped and
`continued: false` kept. `continued: true` with any reason, or a non-boolean
`continued`, drops `chain` alone; the other cache facts are kept. A plugin
that does not track chains leaves `chain` out.

**Refusal fallback.** Add `fallback` to a billing row for a physical request
involved in refusal fallback. Every fallback row has:

- `hostRequestId` (wire `host_request_id`): the host request id shared by the
  physical attempts for that request. It must have 1–256 characters and no
  C0, DEL or C1 control characters.
- `role`: `refused` for the attempt that ended in a refusal or `answer` for the
  attempt that served the step on another model.
- `by`: `client` for the plugin's retry or round, or `provider` for server-side
  fallback.
- `requestedModel` (wire `requested_model`): the non-empty name of the model
  the host requested.

An `answer` row requires `cause`: `refused_here` for a retry after a refusal
on this step or `round` for a later step in the fallback round. A `refused` row
must not have `cause`. An `answer` row may add `answerModel` (wire
`answer_model`): the non-empty name of the model that finally answered, when
the plugin knows it. Leave it out when the answerer isn't known, and never put
it on a `refused` row, where it is left out. An invalid optional member
(`category`, `credited`, `answerModel` or `round`) is left out on its own. An invalid required member, or `cause` on a
`refused` row, drops the whole `fallback`. In both cases the billing row is
still sent.
Optional members are copied only when valid: `category` must match
`^[a-z0-9_-]{1,64}$`; `credited` must be a boolean and is only sent on client
answer rows; `round` is `{ steps, steps_left }` in both input and output, with
non-negative safe integers and `steps_left <= steps`. Unknown members are never
copied.

Send `fallback_attempt` when starting a fallback retry or round step so the
runner knows to wait for the matching billing rows. Its `requestId` (wire
`request_id`) is the same id as `fallback.hostRequestId` and follows the same
validation. `by` and `cause` use the same values as billing answer rows.
`sessionId` must be a non-empty string and is not sent in the payload.

The optional `holdWaitMaxS` input can use the cap computed by
[`holdWaitMaxS` from `./limits`](#limits). The routing accessor does not import
limits policy, so callers that only ask or report routes import an entry point
with no third-party dependencies.

**Selection and fallback.** Each call looks up
`globalThis[Symbol.for('cortexkit.routing')]` at call time, so a bridge installed
after the auth plugin is found without reloading. A missing accessor, unserved
session, malformed answer or accessor failure yields `undefined`: the plugin
keeps its own choice. `candidates` never include a route the vault refused.
They are the routable set, not the account the plugin's local selection would
choose, so they can include routes that selection would skip for model or quota
reasons.
Beyond that, plugins may leave out accounts only under a user-configured
eligibility rule, such as a killswitch floor the user turned on (the minimum share of a quota
window an account must keep to be offered) or a per-model
account list. Plugins ship no floors of their own by default. Routing's pick is
final: never reject it under a local floor or choose another account afterwards.
The answer must name a candidate's `accountId`; if it names a credential too,
it must match the same candidate's `credentialId`.
On any selection, including a continue or an ask after a wait, the accessor
copies `admission_id` to `selection.admissionId` unchanged if it is a non-empty
string of at most 128 characters. An absent or invalid id is omitted without
affecting the selection or its hold.

With `paidCredits: true` in the ask, the plugin promises to repeat the mark on
its bills, and Thalamus marks a selection that routing made for bought credit
or paid extra usage: `selection.paidCredits` is then `true`, otherwise missing.
Keep the mark with the selection and put it on the `billing` report of each
attempt sent on that selection. A resend without a new ask keeps its mark; a
new selection replaces it, also when it has none. Never set it from a quota
reading: it says what routing chose, not what the provider charged.

The account question includes the provider and model id, with the deadline in
the call options. The optional fields are `hold_wait_max_s`, `refusals` (only
when exactly `true`), `paid_credits` (likewise), `warm_credential`, `request_id`, `mode`, `step` (only when
exactly `'main'`), and `candidates`.
Use a unique `requestId` per question (for example a fresh UUID), reused only
to retry that same question. The accessor sends it as `request_id` only if it
is non-empty, control-free and at most 128 characters. The wire
`candidates` contains `accounts: [{ account_id, credential_id }]` in input order
and `view_digest`, the lowercase SHA-256 hex of the UTF-8 lines
`account_id + "\t" + credential_id + "\n"` sorted by byte order and joined. Only
non-empty account and credential ids are sent; credential ids must also be at
most 256 characters with no control characters. If no valid pair remains, the
entire wire member is omitted. No candidate metadata or credential secrets are
sent.

**Continuing a run.** For a proved quota limit, report `exhausted` with its
window and ask with `mode: 'continue'`. A definite sign-in signal can also
justify a continue, with `limitWindow: 'signed_out'`. Give the continue question
its own `requestId` and, if known, set `after` to the question id behind the
failed model request. The accessor sends `after` under the same name and with
the same validation as `requestId`. An ordinary ask may send `requestId` but
does not send `after` or `exhausted`. Thalamus derives `selection_id` from
the session and `request_id` and fills in `run_id`, `admission_id`,
`conversation_key` and `previous_decision_id`.

`exhausted` carries `accountId` (the vault account id) and `credentialId`,
each non-empty, control-free and at most 256 characters. It also requires
`limitWindow` (`five_hour`, `seven_day` or `signed_out`) and `observedAtMs`
(a positive safe integer in Unix milliseconds). Optionally include `startedAtMs`
from the failed model request, not the continue question. For a quota window, `pool`
may name a group matching `^[a-z0-9._-]{1,64}$`, `resetsAtMs` may give the
reset as a positive safe integer in Unix milliseconds, and `retryAfterS` may
give a finite, non-negative retry delay in seconds, rounded down. These three
optional fields must be absent for `signed_out`. On the wire the member is
`{ account, credential_id, limit_window, observed_at_ms, started_at_ms?, pool?, resets_at_ms?, retry_after_s? }`.

Send to the account routing selects, or wait on it if the answer includes a
hold. Pass `refusals: true` to receive `{refused}`. On a continue refusal,
keep the run paused on its account until the reset or, for `signed_out`,
until the user signs in. Use `askRoutingUntilCapacity` when the caller can
wait and re-ask on a capacity refusal.

**Opt-in refusals.** With `refusals: true`, a routing answer of
`{ refused: { code, routing_code?, limit_window?, reason?, retry_after_secs?, resets_at_ms? } }`
returns `{ refused: { code, routingCode?, limitWindow?, reason?, retryAfterSecs?, resetsAtMs? } }`. The code must
be exactly `account_limit_exhausted`, `account_selection_refused`,
`account_selection_final` or `concurrency_full`. A missing or unknown code or a non-object `refused`
yields `undefined`, as does any refusal when the caller has not opted in.
`limitWindow` comes only with `account_limit_exhausted` and names the limit as routing
does: `credit` (a used-up balance), `five_hour`, `seven_day`, `seven_day_model` or a
newer name, which means some limit.
Optional members are copied only when valid: `routing_code`, `limit_window` and `reason` must match
`^[a-z0-9._-]{1,64}$`, `retry_after_secs` must be finite and non-negative, and
`resets_at_ms` must be a positive safe integer. An invalid optional member is
dropped without losing the refusal, except that `concurrency_full` requires a
valid reset and otherwise yields `undefined`. If none of the offered accounts are servable
by routing, the relay can return `account_selection_final` with
`routing_code: 'account_unservable'` and `reason: 'candidates_disjoint'`.

A plugin receiving a refusal sends nothing: no own choice and no other account.
On a non-capacity admission refusal, it fails the request with a fixed local error, not
message text from routing. The runner, rather than the plugin, uses the refusal's
`retryAfterSecs` / `resetsAtMs` timing advice to continue the turn. On a continue
refusal, keep the run paused as described above.
A missing handle, timeout, thrown or rejected call or unreadable answer
still means the plugin keeps its own choice, even with refusals enabled, unless
`askRoutingUntilCapacity` is already waiting on a full cap. With
`waitsForSelection`, routing reports that it has no account to select as a
refusal instead of silence (see selection waits below). Existing callers keep
the selection-only return type; explicitly typed opt-in inputs use
`AskRoutingInput<Candidate, true>` (or `boolean` for a dynamic flag), while its
second type parameter defaults to `false` for existing typed inputs.

**Capacity waits.** `askRoutingUntilCapacity` opts into refusals and sends
`waits_for_capacity: true` on every ask. Plain `askRouting` does not send that
flag, so the relay maps a capacity refusal to `account_selection_final` rather
than letting a caller that cannot wait send past the cap. The helper pauses the
same run until `resetsAtMs` (or waits one second if the reset is in the past),
then re-asks with the same `requestId` and, on a continue, the same `after`.
Supply a valid `requestId` so later reports can carry the id of the question
that picked the login. If a first ask has no valid id, the helper creates a UUID.
A missing answer after a capacity refusal prompts another
ask after one second, because it does not show the cap has opened. An injected
`sleep(ms, signal, { reason })` receives the `RoutingCapacityWaitReason` value
`capacity` after a capacity refusal, `no_answer` after a missing answer during
the wait, or `selection` during a selection wait (below). `cause` stands beside
it when the refusal names one, such as `saved_reset` while Thalamus uses a saved
limit reset for the run.
Pass `currentCandidates` (sync or async) when a login can change or stop being
allowed during the wait. The helper calls it before each repeated ask and offers
only what it returns; an empty list is sent as an empty view, and an error it
throws ends the wait.
There is no overall cap because the wait is not a failure. Pass an `AbortSignal`
if the host provides one; OpenCode 2's WebSocket handshake does not.
`options.signal` takes precedence over `input.signal`.
The helper passes the signal to every ask and waits for the current ask or
sleep to finish before rejecting on cancellation. It does not start another ask
after cancellation. The default wait uses a timer that does not keep the
process alive and is cleared on abort.

**Selection waits.** When routing does not answer and the run holds no account
yet, the plugin must not use its own login; the run waits and asks routing
again. A first ask opts in with `waitsForSelection: true`, which
`askRoutingUntilCapacity` sends as `waits_for_selection: true` beside
`waits_for_capacity`. Plain `askRouting` cannot wait, so it never sends the
flag, as with `waits_for_capacity`; a continue ask cannot set it, because its
run already holds an account. With the flag, routing answers "no account can be
selected right now" with
`{ refused: { code: 'account_selection_refused', routing_code: 'account_selection_unavailable', retry_after_secs } }`
instead of silence; without it, routing keeps answering silence. The helper
waits `retryAfterSecs` seconds, clamped to 1–30 (one second when missing or
invalid), then re-asks with the same `requestId`; an injected `sleep` receives
the reason `selection`. There is no overall cap: the wait ends on a selected
account, any other refusal, a missing answer (unless the helper is already in a
capacity wait), or cancellation. Capacity and selection refusals can follow
each other in the same wait; each answer decides the next one. Without the
flag, the helper returns that refusal unchanged and sends exactly what it sent
before.

A plugin using selection waits must:

- set `waitsForSelection` only on an ask for a run that holds no account yet;
- never send on its own login while the helper waits;
- on OpenCode 2, end the run as an account wait
  (`provider_code: "account_selection_refused"`) if a plugin-side cap ends it,
  never as a final or generic error, and never fall back to its own login.

OpenCode 2's pre-send hooks can only throw, and a thrown error reaches the
session error as its message alone. So a plugin that ends a selection wait
there throws exactly `SELECTION_WAIT_ENDED_MESSAGE`, and when routing answers
that the only usable account needs a new sign-in, exactly
`SIGN_IN_REQUIRED_MESSAGE`. Thalamus's runner matches each whole message and
maps it to `account_selection_refused` or `auth_required`. A plugin that really
answers OpenCode with a response, such as one with its own loopback bridge, may
instead return status 400 with the body
`{"type":"error","error":{"type":"cortexkit.runner_error","provider_code":"account_selection_refused","message":"…"}}`
(or `auth_required`). The texts are a contract with Thalamus: change
them only after its recogniser accepts the new text.

**Deadlines and holds.** `deadlineMs` defaults to 1500, clamps to 1–2000 ms, and
uses 1500 for `NaN`. Routing's normal admission tail is under a second outside
host starvation; the default sits above that tail so ordinary latency does not
make the plugin skip routing and pick for itself.
The same bound is sent to the bridge and enforced locally with a timer that does
not keep the process alive.
Pass `signal: AbortSignal` to cancel an ask. If it is already aborted,
`askRouting` rejects without calling the bridge. A routing ask does not outlive
the caller awaiting it: on abort or local expiry, the accessor waits for the
bridge call to settle and discards any late answer. Older bridges ignore the
signal but still honour `deadlineMs`. The accessor waits at most 500 ms beyond
abort or local expiry to protect against a bridge that fails to settle. It then
returns `undefined` on expiry or rejects with `signal.reason` on abort.

A hold is returned only when `retry_after_ms` is finite and non-negative. It is
not capped here: the plugin must apply its own hold cap before waiting, and still
performs its normal vault authorization before a send.

**Transient backoff.** Report `transient_backoff` for a 429 or similar response
that isn't a proved quota limit. `retryAtMs` is a positive safe integer in Unix
milliseconds. Use the provider's retry time, or the time the final attempt's
response was received plus 5,000 ms if the provider gave no retry time. Routing
blocks only new admissions on that account until then. The session's pin stays:
the run waits until `retryAtMs` and retries on the same account without a continue
ask. For a proved quota limit, report `exhausted` and continue with its window
instead. Use `credential_refused` for an API key refused for any use.
`sessionId` (used to look up the handle) and `accountId` must be non-empty strings.
If supplied, `credentialId` and `providerCode` must be non-empty strings with no
control characters, at most 256 and 128 characters respectively. The provider
code is sent verbatim. Invalid backoff fields drop the report; invalid
`requestId` and `startedAtMs` are omitted instead.

**Model retirement.** When the provider answers HTTP 410 with a structured error
type that means the model is retired, report `model_retired` only if that attempt's
selection has an `admissionId`. Its presence is Thalamus's offer; there is no
separate capability query. Use that exact id and the account, credential,
provider and model used for the attempt. Do not generate an id or reuse one from
another selection. `sessionId`, `accountId`, `credentialId`, `provider` and `model`
must be non-empty strings. Pass the provider's error type verbatim as
`providerCode` (for example `ModelDeprecated`, matching `^[A-Za-z0-9._-]{1,64}$`),
never its error message or response body. Thalamus checks support again before
forwarding the report.

**Correlating account reports.** For each model request, record `startedAtMs`
(the local Unix time in milliseconds right before sending it) and the
`requestId` of the routing question whose answer picked that login. Several
model requests may share one question id, but each has its own send time.
Report these values on `served`, `exhausted`, `credential_refused` and
`transient_backoff` as `request_id` and `started_at_ms`. For keep-warm traffic
or a login chosen locally, omit the id when there was no routing question but
still include the send time. For `exhausted`, also record `observedAtMs` when
you see the limit and report it as `observed_at_ms`. On the same login and
model, Thalamus clears a limit on `served` only if that model request started
after the limit was observed. The new times must be positive finite numbers
and are rounded to whole milliseconds; invalid values are omitted individually.

**Routing-outcome reporting and privacy.** In addition to the optional fields
above, these reports send only `account_id`,
`outcome`, and either `headers` for `served`, `window` and optional `pool` and
`resets_at` for `exhausted`, or `provider_code` for `credential_refused`.
`credential_id` is required for `credential_refused` and optional for the other
outcomes. Send `credential_refused` only for a provider's typed refusal that
condemns an API key until topped up (such as an exhausted prepaid balance), never
for 401, 403 or short rate limits. `providerCode` is what the provider actually
sent: its own code from the structured error (OpenRouter's `openrouter_credits`),
or, when the body carries none, `http_<status>` for a status the provider documents
with a single balance meaning (DeepSeek's `http_402`). Never message text, and
never a status with several meanings such as 403 or 429. It must match
`^[a-z0-9._-]{1,64}$`; an invalid code or a missing or empty `credentialId` silently
drops the report. Routing parks the refused key for at most an hour, then sends it
one test request.
`resetsAt` is epoch milliseconds;
`window` must be `5h` or `7d`. The THALAMUS bridge maps these to routing's
`five_hour` and `seven_day`. `pool` names a scoped quota group, such as
Antigravity's `3p` or `gemini`: omitting it or passing `undefined` blocks the whole
account, while including it blocks only that pool. A pool must match
`^[a-z0-9._-]{1,64}$`; never combine a pool and window in one string. Routing
compares names exactly, so callers must lowercase names from elsewhere (for
example, `Fable` to `fable`). The accessor never rewrites names. Invalid windows
or present but invalid pools are silently ignored, including for plain JavaScript
callers. No token, email, label or other input metadata is forwarded. Callers
**must pass only rate-limit headers**, not the whole response headers: values are passed
through unchanged, not filtered or redacted by this client. Credential
authorization remains the vault's responsibility, separate from these routing
outcomes.

### ./catalog-trust

Create one `createCatalogTrustCheck()` per plugin at startup. The check is off
outside Thalamus: without `CORTEXKIT_MODEL_FACTS_TRUST`, `enabled` is false and
`check()` allows the request without reading a file. Under Thalamus the check
reads Model Catalog's trust file and compares its id to the launch id
(`CORTEXKIT_MODEL_FACTS_TRUST_ID`) when one was supplied. Without a launch id the
program runs on its own model tables, so only a readable withdrawal refuses; a
missing or unreadable file then allows the request. Once the check has read a
withdrawal, it keeps refusing if the file disappears, until a readable verified
file returns (the hold lasts for the process).

Await `check()` before every model send, including retries, side requests, keep-warm
replays and sends on reused connections. Run it before asking routing, reading the
vault or choosing an account. If the `CatalogTrustResult` has `ok: false`, don't
send or retry. Surface `result.message`, or throw `new CatalogTrustRefusal(result.reason)`
where the host expects an error. Quota checks and vault reads are not model sends.

### ./certificates

`certificateFailure(error, program)` takes what a failed `fetch` or WebSocket gave
you and returns `{ problem, code, message }` when the server's HTTPS certificate was
the reason, else `undefined`. `program` is `'OpenCode'` or `'Pi'`, the name the person
restarts. It finds the code on the error (Bun) or on its `cause` (Node, whose own
text is only "fetch failed").

Use it where the plugin sends a request itself, and throw or show `message` in place
of the error; it is a final text that Pi and OpenCode 1 don't retry. Keep the code in
brackets at its end, because Thalamus reads it there. A request that the host sends
(most of OpenCode 2) keeps the host's error. OpenCode 1's WebSocket gives no code,
only close 1015, so nothing is found there.

### ./store

Runtime exports: `openPoolStore(options)`, `PoolOperationError`, `PoolReentryError`, `POOL_LOCK_DEFAULTS`, `POOL_KEY` (`commonAuthPool`), `POOL_ROWS_KEY` (`rows`), `POOL_SCHEMA_VERSION` (1), `LEGACY_STORE_VERSION` (1), `REFRESH_STAMP_TOLERANCE_MS` (300 000), `DUPLICATE_IDENTITY_REASON`, `countUnknownIdentityRows(rows)`, `fingerprintOf(credential)`, `rowLockKey(row)`, `PROVIDER_STATE_KEY` (`commonAuthProviderState`, since 0.6.0), `DECLINE_TRANSITION` (since 0.7.0). Type exports (since 0.7.0 also `RowTransitionOptions`, `RowTransitionResult`, `RowTransitionMutator`; since 0.6.0 also `ProviderStateCodec`, `ProviderStateReplacement`, `ProviderStateDrop`, `ProviderStateMutator`, `UpdateProviderStateResult`, `CredentialWriteInput`): `OpenPoolStoreOptions`, `PoolStore`, `PoolLoad`, `PoolRow`, `PoolCredential`, `OAuthCredential`, `ApiKeyCredential`, `StoredCredential`, `CredentialStampStatus` (since 0.4.3), `QuotaCodec`, `Attribution`, `ReplaceAttribution`, `AddInput`, `AddResult`, `RowOperationOptions`, `ReplaceOptions`, `RowWriteOptions`, `RowToggleOptions`, `RemoveOptions`, `RemoveView`, `RemoveResult`, `FailureHook`, `RefreshOptions`, `RefreshOutcome`, `ProviderRefresh`, `ProviderRefreshResult`, `PullHook`, `PullRequest`, `PullReason`, `PoolLockSpec`, `PoolLockOptions`, `LockEvent`, `WriteStep`, `HoldPoint`, `PoolOperation`, `PoolFailurePhase`, `PoolFailureKind`, `PoolLogger`. Nothing in `/store` reads or writes the host login slot, and no API takes a host-slot adapter or a custody mode.

`openPoolStore` takes `{ provider, configPath, statePath, quota: { validate, merge }, providerState?: { validate, credentialBound?, merge?, onReplace? } (since 0.6.0, see *Provider state*), requireCredentialStamps?, now?, storeLocks?, lockOptions?, rowLockOptions?, providerLock?, pull?, onPullFailure?, logger?, onStep?, hold?, onLockEvent?, onLockStep? }`. Every identity is a parameter; the store derives no path. `storeLocks` defaults to the older writers' `save` lock at the config path, then at the state path; `providerLock` defaults to `provider-<provider>` beside the state file. The table below is the only place the store's method signatures are stated:

| call | parameters | returns | failure kinds (on `PoolOperationError`) |
| --- | --- | --- | --- |
| `load()` | — | `PoolLoad`: `{status:'ready', schemaVersion, rows}`, `{status:'pending-migration', roster}` or `{status:'error', file, reason}`; fires first-reading pulls without awaiting them (since 0.3.1 also for an enabled OAuth row marked `torn`, whose pull completes it first) and never writes | never throws for file content |
| `read()` | — | the same `PoolLoad`, firing nothing; since 0.12.0 a reserved row shows `staged: {reservation}` and `candidate: false`, even if enabled-shaped | — |
| `initialize({dropKeys?}?)` | top-level config keys to drop | `{status:'initialized'\|'already-ready'}`; since 0.2.1, the one write the store makes to a pending-migration config: adds `commonAuthPool` with no row entries in one locked config write, keeps the roster and every other key, never touches the state file; a ready pool is left alone | `load-error`, `lock-contention`, `lock-ownership` (operation `initialize`) |
| `add(input, options?)` | `input {id, credential, identity?, label?, providerState?}` (`providerState` since 0.6.0); `options {onFailure?, providerLock?, extraLocks?}` (since 0.2.2, `extraLocks` are taken after the row and provider-wide locks and before the store locks, as in `refresh`; the same option applies to `replace`, `rotate` and `recordIdentity`) | `{id, outcome:'added'\|'added-disabled'\|'completed'\|'rotated', credential}`; `id` is the existing row's on a fingerprint-equal re-add | `invalid-input`, `id-removed`, `id-exists`, `type-mismatch`, `invalid-row`, `pending-migration`, `load-error`, `lock-contention`, `lock-ownership`; since 0.4.1 a fingerprint-equal re-add, or an add completing a roster row that holds no credential, is a rotation of that row: an `identity` other than its recorded one refuses (`identity-mismatch`), and an API key whose `baseURL` or `authHeader` differs from the row's refuses (`endpoint-mismatch`), both before writing (a left-out `authHeader` is the row's); since 0.4.3, with `requireCredentialStamps`, either path on a row that is not `bound` refuses (`unbound-credential`); since 0.60.4, without `requireCredentialStamps`, an `add` onto a legacy row marked `corrupt: true` clears the mark, and a different OAuth secret starts a new credential epoch as `replace` does (old quota and limit marks no longer attach, the row needs its first reading, and the add's `identity` is bound, or the old one when none is given), while re-adding the same secret keeps its epoch and reading. A strict store keeps refusing that `add`, because the corrupt row is unbound: recover it with `replace` |
| `replace(id, credential, {identity?, providerState?}?, options?)` | options as `add`, plus `attribution?` (`ReplaceOptions`, see *Attributed replace and rotate*); since 0.6.0 the row's provider state is what the codec's `onReplace` returns, else the `providerState` given, else cleared | `{id, credential, credentialEpoch}` | `attribution` (retryable, when fenced), `unknown-row`, `invalid-row`, `type-mismatch`, `row-key-changed`, `invalid-input`, `invalid-provider-state` (since 0.6.0), `pending-migration`, `load-error`, `lock-contention`, `lock-ownership` |
| `rotate(id, credential, {identity?, providerState?}?, options?)` | `RowWriteOptions` (epoch and identity attribution only); since 0.6.0 a `providerState` is merged with the row's and written with the credential, and without one the row keeps its own; since 0.3.1 an `identity` other than the row's recorded one refuses before writing: rotation keeps one account (it may record the first identity a row learns), and a credential of another known account is a `replace`. Since 0.4.1 the credential is a `RotateCredential`: an API key may leave out `baseURL` and `authHeader` to keep the row's, and one that gives a `baseURL` (compared trimmed) or `authHeader` other than the row's refuses before writing (`endpoint-mismatch`, a new kind rather than `identity-mismatch`, since the account is not what differs): rotation refreshes the key of one endpoint, and moving a row to another endpoint is a `replace`. Earlier versions wrote the new key and kept the row's endpoint, so the key was sent to an endpoint it was not issued for | `{id, credential}`; `credential` is the row's endpoint with the new key | as `replace`, and `identity-mismatch`, `endpoint-mismatch`, `unbound-credential` (since 0.4.3, `requireCredentialStamps` only) |
| `disable(id, reason, {onFailure?, extraLocks?, attribution?, providerState?}?)` | since 0.2.3 the row lock, then `extraLocks`, then the store locks (before 0.2.3 the store locks only); no provider-wide lock. `attribution {credentialEpoch, identity?}` and `providerState(current, row) → next \| undefined \| DECLINE_TRANSITION \| Promise<…>` since 0.7.0, see *Attributed disable and enable* | `{id}`; with a mutator also `providerStateOutcome` (`updated`, `cleared`, `unchanged`) and `providerState`, or `{id, declined: true}` when it declined | `unknown-row`, `row-key-changed`, `pending-migration`, `load-error`, `lock-contention`, `lock-ownership`; since 0.7.0 with the new options also `attribution` (retryable), `invalid-row`, `invalid-input`, `no-credential`, `unbound-credential`, `invalid-provider-state` |
| `enable(id, {onFailure?, extraLocks?, attribution?, providerState?}?)` | since 0.2.3; locks as `disable`; one config write setting the roster row's `enabled: true` and dropping the entry's `disabledReason`; an enabled row with no reason is left unwritten. Since 0.7.0 the same options as `disable` | as `disable` | `duplicate-identity` (another enabled OAuth row holds the row's identity, the rule `add` applies when it stores a duplicate disabled), `unknown-row`, `invalid-row`, `row-key-changed`, `pending-migration`, `load-error`, `lock-contention`, `lock-ownership`; since 0.7.0 with the new options also the kinds `disable` adds |
| `remove(id, {onFailure?, extraLocks?, protect?, attribution?}?)` | since 0.2.3; locks as `disable`; `attribution` (since 0.11.7, the `Attribution` `{credentialEpoch, identity?}` the other row writes take) is checked under every lock, before `protect` and before any write or torn-row repair: a roster row must be bound, not torn, and hold exactly that epoch and recorded identity; a state-only orphan must carry a stamp the store can bind to the credential beside it, naming exactly that epoch and identity. Epochs only grow per id, so an orphan a later interrupted `add` of the id left never matches the removed row's epoch. The epoch survives refresh and `rotate`, so a caller that must match one exact token still checks the loaded credential in `protect`. Without `attribution`, behaviour is unchanged; `protect(id, {row, config, state}) → reason \| undefined \| Promise<…>` is awaited under every lock before any write, with the files as read under the store locks, so a plugin refuses an id it reserves or one its own pending-operation record names (the store keeps no record of a plugin's in-flight work); a store operation called from inside it rejects with `PoolReentryError` | `{id, outcome:'removed'\|'completed'}`: the roster row and its entry (quota, epoch, disabled reason; the identity is the roster row's `accountId`) go in one config write, then the row's state-file entry (credential and runtime fields) in one state write; `completed` when only a state entry was left by a removal interrupted between the two writes, which is then dropped | `row-protected`, `invalid-input` (empty id, malformed attribution), `attribution` (retryable; another epoch or identity, or a torn row), `unbound-credential` (no bindable stamp), `unknown-row`, `row-key-changed`, `pending-migration`, `load-error`, `lock-contention`, `lock-ownership`; both attribution refusals leave both files byte for byte unchanged. These are existing kinds: no exported union gains a member |
| `reorder(ids, {onFailure?, extraLocks?}?)` | since 0.2.4; `ids` is the new roster order and must name every roster id exactly once; `extraLocks`, then the store locks, and no row or provider-wide lock (no row's credential, identity or quota changes); `onFailure(error)` takes no row id; one config write that reorders the legacy `accounts` array and nothing else: every roster row and pool entry keeps its bytes and the state file is not written; an order equal to the current one writes nothing. A roster row with no string id keeps its position; a second row with an already-seen id travels right after the first. Older readers load the new order | `{ids, outcome:'reordered'\|'unchanged'}` | `invalid-order` (an id missing, unknown, repeated or not a string; nothing written), `pending-migration`, `load-error`, `lock-contention`, `lock-ownership` |
| `readSettings()` | since 0.2.6 | `{status:'ready'\|'pending-migration', settings}` or `{status:'error', file, reason}`; `settings` is every top-level config key except the pool-owned ones (`POOL_OWNED_KEYS`: `version`, `accounts`, `commonAuthPool`); takes no lock and never writes. The same read without a store is the exported `readPoolSettingsAt(configPath)` (since 0.50.0): it reads only that file (no state file, lock, write or migration), for a plugin that has already resolved which config file to trust. On Linux and macOS, both calls recheck file identity on every read. Windows reads the file every time | never throws for file content |
| `updateSettings(mutator, {onFailure?, extraLocks?}?)` | since 0.2.6; `mutator(settings) → next \| undefined` gets a private copy and either edits it in place or returns the whole next object; it runs inside the store's hook guard, so a store call from it is refused; `extraLocks`, then the store locks, as `reorder` | `{settings, outcome:'updated'\|'unchanged'}`; one config write that replaces the settings keys (kept in place, dropped ones removed, new ones appended) and writes every pool-owned key back exactly as read; an unchanged result writes nothing; the state file is never written | `invalid-input` (the result sets a pool-owned key, or is not an object), `pending-migration`, `load-error`, `lock-contention`, `lock-ownership`, `unexpected` (the mutator threw) |
| `recordIdentity(id, identity, {credentialEpoch}, options?)` | since 0.3.1 the third argument is required: the credential epoch the identity lookup was issued for (a row without an entry is at epoch 1), read from the row before the lookup; options as `add` | `{id, disabled: ids disabled as duplicates}` | as `replace`; `attribution` (retryable: the row was replaced after the lookup was issued, nothing written), `identity-mismatch` (the row is recorded for another account: that is a replacement), `invalid-input` (no integer epoch from 1), `unbound-credential` (since 0.4.3, `requireCredentialStamps` only) |
| `restampIdentity(id, {from, to}, {credentialEpoch}, options?)` | same locks and options as `recordIdentity`; verifies the exact old identity and epoch before writing | `{id, disabled: ids disabled as exact duplicates of to}` | `attribution` (retryable: epoch or old identity changed), `identity-mismatch` (equal identities, missing hook, or identities the hook does not match), `invalid-input` (empty identity or invalid epoch), `unbound-credential` (strict mode only), plus the usual row and lock refusals |
| `updateProviderState(id, {credentialEpoch, identity?}, mutator, {onFailure?, extraLocks?}?)` | since 0.6.0; the fence is the epoch and recorded identity the caller read the row at (as `recordQuota`'s attribution: an identity left out means the row had none); `mutator(current, row) → next \| undefined \| Promise<…>` gets a private copy of the shown value (undefined when none) and returns the next value, undefined clearing it; it runs inside the hook guard. Row lock, `extraLocks`, store locks; no provider-wide lock | `{id, outcome:'updated'\|'cleared'\|'unchanged', providerState?}`; one state write, the config untouched; an unchanged result writes nothing | `attribution` (retryable: another epoch or identity), `unknown-row` (removed), `unbound-credential` (strict and unbound, or no stamp of this store to bind to), `invalid-provider-state`, `invalid-input` (no codec, no epoch), `no-credential`, `invalid-row`, `row-key-changed`, `pending-migration`, `load-error`, `lock-contention`, `lock-ownership` |
| `refresh(id, provider, options?)` | `provider(credential, row) → {access, refresh, expires, expiresIn?, identity?, providerState?}` (`providerState` since 0.6.0: merged with the row's and written with the rotated credential under the commit fence); `options {providerLock?, extraLocks?, onPersisted?, onFailure?, refuse?}` | `{status:'rotated', rowId, credential, identity?}` or `{status:'refused', rowId, reason}` | `unbound-credential` (since 0.4.3, `requireCredentialStamps` only), `unknown-row`, `invalid-row`, `no-credential`, `row-disabled`, `row-key-changed`, `refresh-stamp-ahead`, `provider`, `attribution`, `after-persist-hook`, `pending-migration`, `load-error`, `lock-contention`, `lock-ownership` |
| `recordQuota(id, attribution, observation)` | `attribution {credentialEpoch, identity?}`; the observation is handed to the codec's `merge` | resolves when merged and written; clears needs-first-reading; since 0.3.1 refused for a `torn` row (`attribution`) and for a row holding no credential (`no-credential`), and it never completes a torn row itself | `unbound-credential` (since 0.4.3, `requireCredentialStamps` only), `attribution`, `no-credential`, `invalid-quota`, `unknown-row`, `invalid-row`, `pending-migration`, `load-error`, `lock-contention`, `lock-ownership` (all with phase `pull`) |
| `requestReading(id)` | the admission caller's pull trigger for a row refused at stage-1 gates 2–4 | nothing; the pull is fired, not awaited | failures reach `onPullFailure` |
| `pullsSettled()` | — | resolves when every pull fired so far has settled | — |
| Preparing reserved accounts (0.12.0) | `stage` requires explicit `onExisting: 'refuse'` or `'stage-duplicate'`; omitted mode is still ordinary `'rotate'`; a plain `disabled` without `stage` is allowed in ordinary rotate/refuse modes | preparing replacement accounts must not rotate an old account; invalid combinations refuse before taking locks or writing either file | `invalid-input` for stage + omitted/explicit rotate, or stage-duplicate without both fields |
| `add` additions (0.12.0) | `AddInput` also takes `disabled: {reason}` and `stage: {reservation}`; `AddOptions` adds `onExisting: 'rotate' \| 'refuse' \| 'stage-duplicate'` (default `rotate`) and `protect?: ProtectFn` | every outcome also returns the genuine stored `credentialEpoch`; exact complete staged replay returns `exists`, orphan replay `completed`; ordinary calls retain their earlier outcomes | `credential-exists` names the holder when `refuse` finds the secret or an occupied id; `stage-duplicate` requires both staging fields (`invalid-input`); staged replay mismatch is `unbound-credential` for an orphan, `id-exists` for a complete row, with no repair or rotation |
| `enable` / `disable` additions (0.12.0) | `RowTransitionOptions` also takes `protect?: ProtectFn`; the same protect applies to `add` | awaited after every lock, before torn repair, replay, attribution checks or writes; sees no credential | a reason refuses `row-protected`, `before-first-write`, files unchanged |
| `remove` addition (0.12.0) | `RemoveOptions.staged?: {reservation}`; its existing `protect(id, {row, config, state})` signature is unchanged | a reserved row is deleted only under its exact reservation | `row-staged` for missing/wrong reservation; `attribution` for a staged fence on a non-reserved row, including after publication |
| Reserved-row writers (0.12.0) | `enable`, `disable`, `refresh`, `replace`, `rotate`, `recordIdentity`, `recordQuota`, `updateProviderState`, and an ordinary `add` that would rotate or complete the reservation | neither file changes; no reserved row routes, admits or polls | `row-staged`, regardless of whether strict credential stamps are required |
| `publishRoster(plan, options?)` (0.12.0) | `PublishPlan {operationId, remove: [{id, attribution, fingerprint?}], finalize: [{id, attribution, reservation, enabled, disabledReason?}], order: string[]}`; `PublishOptions {protect?, providerLock?, extraLocks?, onFailure?}`; `openPoolStore({requireRemovedFingerprint:true})` requires every removal fingerprint | `PublishResult {outcome:'published'\|'cleaned'\|'already-cleaned', receipt: PublicationReceipt}`; one durable config publication, forward state cleanup, durable receipt advance; `onFailure(operationId, error)` uses `FailureHook` | `invalid-input`, `attribution`, `unbound-credential`, `row-staged`, `row-protected`, `row-key-changed`, `publication-mismatch`, plus load and lock failures; no torn repair |
| `publication(operationId)` (0.12.0) | operation id | `PublicationReceipt \| undefined`: `{operationId, planDigest, phase:'committed'\|'cleaned', removed:[{id, credentialEpoch}], finalized:[{id, credentialEpoch, reservation, enabled}]}`; reads only | load errors; malformed stored receipt refuses `invalid-input` |
| Retry classification (0.12.0) | `PoolLoad` errors may carry `kind: 'snapshot-contended', retryable: true`; lock-key pre-reads convert that same condition to a `PoolOperationError` | snapshot attempts remain bounded and lock-free, with 2–5 ms jitter between attempts; a torn survivor instead requires explicit normal-operation completion | new `snapshot-contended`, `publication-sync`, `publication-incomplete` are retryable; the post-decision kind directs same-plan replay or `publication()` query; torn-survivor `attribution` is non-retryable |
| Carried roster descriptors (0.12.0) | unnamed/invalid raw rows are excluded from publication `order` | kept after ordered valid survivors, in original relative order; always non-candidates | duplicate named ids still refuse `invalid-input`; valid named rows with invalid entries still participate in the order |
| `ProtectFn` / `ProtectView` / `RowProjection` (0.12.0 type exports) | `protect(view) → reason \| undefined \| Promise<…>`; `view {id, row?, rows, config}`; each projection has only `{id, type, label?, enabled, disabledReason?, identity?, credentialEpoch?, stamp?, staged?, torn?, invalid?}` | config and rows read under all locks; no credential, fingerprint, provider state or quota in a projection; store reentry from the hook is refused | `row-protected` for a reason; pure input/attribution shape validation precedes the hook; publication's locked plan validation also precedes it |

Admission itself is a pure function in the `/routing` subpath over rows the caller passes in; `/store` supplies the rows (`PoolRow.quota` is the codec's opaque map) and `requestReading` is how a refusal fires the pull.

**Lock-free validated reads (0.12.0).** Every pool snapshot reads config bytes, then state bytes, then config bytes again. If the config changed, the reader discards the pair and retries, at most three attempts; continued churn returns `snapshot-contended`, `retryable: true`, with the fixed message `The store was changing; retry the operation once writes settle.` Readers and lock-key pre-reads share this classification; parse/load errors remain non-retryable. Attempts yield for a jittered 2–5 ms before the next attempt, never taking a lock. Readers take no locks and never write. In particular, a read that captured the old roster before publication cannot pair it with state after removed credentials were cleaned away. Tests park the first config read while publication and cleanup finish to exercise that exact interleaving, and separately force all three attempts to change. This byte check is a best-effort race detector, **not a correctness fence**: an ABA sequence such as reorder → state-only rotate → reorder back can restore identical config bytes and let a pair be accepted. It does not prove a generation-consistent snapshot against every writer. Publication receipts and their correctness rely on the store locks, stamps, permanent plan digest and ordered durability barriers, not on this lock-free check.

**Reserved secrets and refusal ordering (0.12.0).** All add modes scan state-only staged orphans for the same secret under another id; a hit refuses `row-staged` before writes or repair, and the owner can still replay the original id exactly. For `onExisting: 'refuse'`, this staged-orphan refusal used to be `credential-exists`; callers must now handle `row-staged` as a reservation, not an ordinary duplicate. A rotating add checks the store-owned staging marker of the exact account whose credential it is about to update. An earlier account with the same secret but an invalid entry (for example epoch zero) is not selected for rotation, so checking only that earlier account would miss the reserved account actually selected. Enable/disable decide attribution, identity quarantine, duplicate-identity and provider-state mutator refusals on the completed projection before repairing any row. Only an accepted call repairs interrupted writes. `add` likewise plans the endpoint, provider-state merge and full stamped account, and decides occupied/invalid ids, binding, type, identity and epoch exhaustion on the projection before any repair. A fenced enable/disable whose target is itself torn is pinned against an already-completed control: credential epoch, binding, full state account and provider-state stamp remain the same for replacements and pending transitions. A reserved pull capture exits before even pool-wide repair, and quota recording refuses the reserved row without writing, even when the row is enabled-shaped or has no valid entry.

#### Staged replacement (0.12.0)

Prepare fresh ids with `add` using `onExisting: 'refuse'` (no held secret accepted) or `'stage-duplicate'` (the same secret may be staged beside an old holder), plus both `disabled` and `stage`. A `stage` with omitted or explicit `'rotate'` refuses `invalid-input` before locks or writes: staging requires one of the two non-rotating modes explicitly. `'stage-duplicate'` also refuses a `disabled` without `stage`; an ordinary disabled add without `stage` stays allowed under `'refuse'` or `'rotate'`. Preparation never rotates an old holder and does no torn repair or pull capture that might repair an old row. The first, state-first write puts a store-owned replay record in the credential stamp: `staged: {reservation, label?, disabledReason, providerState?}`. `label` is raw, absence included; `providerState` is SHA-256 of the **full canonical encoded provider state**, not merely `credentialBound`, and is absent only when the add had none. Parsing rejects unknown staged-record keys, wrong types and empty reservations. The following config write records `staged: {reservation}` in the per-row entry and the disabled flag/reason.

After a crash, repeat the exact staged add. Ownership requires the id, type, label (including absence), secret, full dispatch material (OAuth access/expiry; API trimmed endpoint/effective header), exact identity including absence, full canonical provider state, stamp reservation and disabled reason to agree. An orphan is verified by loading its stored material against its stamped descriptor, not by trusting public status or a caller's desired reservation. Complete rows must also have the same config marker. A proved orphan completes with a config-only write and returns its stored epoch; a complete replay returns `exists` without writing. No missing marker is synthesized.

A config reservation, or a state-only orphan's stamp reservation, reserves the row until publication. Every credential/identity/quota/provider-state writer and plain deduplicating add refuses it; only exactly fenced removal may delete it. Readers never make it a candidate, even when another writer enabled its on-disk roster shape. Older library/plugin writers do not enforce this rule: staged replacement requires all writers to adopt the new store.

Pass the complete final roster order to `publishRoster`. Under all locks it checks removed rows exist, their stored credentials match their stamps, no interrupted write needs completion, no staging marker reserves them, and their epoch and recorded identity exactly equal the supplied attribution; optional fingerprints must match their current secrets. Finalized rows must be disabled and carry the exact config **and** stamp reservation, and their attribution must match. The stamp's original label, disabled reason and full canonical provider-state hash must still match the files, including absence. Enabled finalizations forbid a reason; disabled ones require it. Duplicate string ids in the raw roster are refused. The order must name exactly the valid named surviving roster descriptors, without repeats or unknown ids; unnamed and invalid descriptors are carried separately. Any surviving row with an interrupted credential or transition write refuses `attribution`, **non-retryable**, naming the row and directing a normal store operation to complete it first; publication does no repair. Unnamed rows and invalid roster descriptors do not enter the order bijection or become candidates: their parsed contents are carried verbatim after ordered survivors, in their original relative order. Duplicate named ids still refuse. A valid roster descriptor with an invalid per-row entry retains its ordinary roster position in the order. No two final enabled OAuth rows may share a known identity. No two rows in the resulting pool, including untouched survivors and disabled finalized rows, may share a secret under different known identities; a finalized secret that is also removed cannot claim a different known identity either. Absent identities are never normalized or collisions. Rows outside the plan keep their roster fields, entry and state, apart from position. Then publication calls its protect hook.

The publication's single durable config rename removes old roster/entry records, retires their epochs, clears finalized config markers and writes their flags/reasons, applies the order and records `commonAuthPool.publications[operationId]` with phase `committed`. This is the only irreversible decision. Cleanup uses only that receipt's references: one durable state write drops matching removed epochs and clears the finalized stamps' whole staged records without unbinding credentials, then a durable config write advances the receipt to `cleaned`. Cleanup checks the receipt's stored row ids and epochs, plus each finalized reservation. It never deletes a credential written later at another epoch or clears another operation's staged stamp just because the same local id appears in the old receipt. Re-running a committed receipt with the same digest first fsyncs the visible config file and its directory, then finishes cleanup without plan re-validation and returns `cleaned`; an equal cleaned receipt returns `already-cleaned` without writes. A different digest refuses `publication-mismatch`. Query `publication()` after any failure. **Every full receipt is retained forever**, committed or cleaned, with its genuine reference epochs: the receipt is the permanent operation-id/digest fence. No separate tombstone or completion-order list is needed, and no receipt is compacted. Publications are rare user-driven replacements, so this small history's growth is negligible; never reuse an operation id for another plan. The committed-receipt preservation test is a regression pin of behavior that was already correct, not a red-first defect fix; its mutation explicitly deletes a committed receipt to prove the pin fails.

**Digest definition.** `planDigest` is lowercase hexadecimal SHA-256 of the UTF-8 canonical JSON serialization of the full plan: JSON round-trip encoding (undefined object members omitted), object keys sorted recursively by JavaScript's default string sort, no insignificant whitespace, array order preserved. The full encoded provider-state digest uses the same canonicalization. Credential lineage and dispatch digests keep their existing definitions.

**Locks and durability.** Publication takes every named row's `rowLockKey`, deduplicated and sorted, then `options.providerLock ?? rt.providerLock`, then extra locks, then store locks. It recomputes keys under store locks and releases/retries once if any changed, refusing `row-key-changed` on the second change. This is the only multi-row-lock operation. A refresh acquires one row lock before its provider lock and never waits for another row while holding that provider lock. Publication acquires its entire sorted row set before requesting the provider lock. Consequently publication cannot hold the provider lock while waiting for a row owned by refresh, and refresh cannot hold the provider lock while waiting for a second row owned by publication. Every rename asserts every lease, and cleanup also asserts them before editing/writing state. `writeJsonAtomic({durable:true})` fsyncs the temp file before rename and the parent directory after rename. Before the durable roster decision, publication fsyncs the existing state file and its directory, making staged credentials durable before the old rows can be durably gone. The publication rename then syncs config temp file → config rename → config directory. Cleanup syncs state temp file → state rename → state directory **before** the cleaned receipt's config temp file → config rename → config directory. A visible committed receipt is re-synced (config file → config directory) before any recovery cleanup write. Failure of any barrier stops the next irreversible write. A sync failure before the decision is `publication-sync`, retryable, with nothing written to the pool. Once the decision rename landed, or a matching committed receipt was loaded, failures are `publication-incomplete`, retryable, with fixed guidance to replay the **same plan** or check `publication(operationId)`. This includes the decision directory sync, committed-config resync, cleanup-state sync and cleaned-receipt sync. Failure phases count writes made in the current call, so committed-receipt recovery can report `before-first-write` while its kind correctly signals the earlier decision. Ordinary writes and staged preparation remain atomic-rename-only; publication supplies their required durability barrier. Process crashes recover through stamps/receipts as above. A before-config-write observer or lost lease refuses before the publication rename; removed ids enter process memory only after a successful rename, so an aborted removal does not poison later adds. An after-config-write observer failure leaves the committed receipt and can only resume forward.

**Schema.** `commonAuthPool` is one top-level key of the config file holding `schemaVersion: 1` and `rows`, a map keyed by local id. An entry holds `credentialEpoch` (an integer from 1 to `Number.MAX_SAFE_INTEGER`; since 0.4.1 an epoch outside that range makes the entry malformed, so the row is invalid and never a candidate, because past it adding one can give back the same number and a replace would not move the epoch), `needsFirstReading`, `disabledReason` and the codec's `quota` map; every other sub-key of the pool and of an entry is preserved. The recorded wire identity lives in the legacy roster row's `accountId`, which the older normaliser round-trips. Every config write emits `version: 1` and the legacy-shaped `accounts` array (id, label, type, addedAt, accountId, enabled, and baseURL/authHeader for api rows), never `mainAccountId`, and keeps every other top-level key. Credentials stay in the state file under the older field names (`access`, `refresh`, `expires`, `lastRefreshedAt`, `apiKey`); unknown state keys survive. Both files go through `writeJsonAtomic`. A missing config is an empty pool; a config with no `accounts` is an empty roster; `accounts` without `commonAuthPool` is pending migration; malformed JSON, a non-object root, a non-array `accounts`, a malformed `commonAuthPool` or `rows`, a newer `schemaVersion`, and a malformed or non-object state file (or a non-object state `accounts`) are load errors. Pending migration and load errors refuse every write, bytes unchanged. A roster row the older normaliser rejects, a second row with an already-seen id, and a malformed entry are row-level: never candidates, preserved verbatim. A pool created here carries `commonAuthPool` with no migration marker; the migration work must treat key-present/marker-absent as a pool to import into.

**Credential stamps and torn rows (since 0.3.1).** Every credential the store writes to the state file carries, in the same account entry, `commonAuthPool: {credentialEpoch, digest, dispatch, binding, replace?}`: the credential epoch the credential belongs to, a SHA-256 digest of its secret (refresh token or API key) under a prefix of its own (so it is not the dedupe fingerprint), the dispatch digest (since 0.4.4, see *Dispatch digest and complete bindings*), and the `binding` (`identity` when known, and `baseURL`/`authHeader` for an API key): for `replace` the config it is about to write, marked `replace: true`; for every other write (since 0.4.4) the row's config as it stands when the credential is written. Up to 0.4.3 only `replace` wrote a binding and no write wrote `dispatch` or `replace`. `replace` and `add` write the state file first. A row whose stamp is well formed, is a replace's (it carries `replace: true`, or, written by 0.4.3 or earlier, a binding and no dispatch digest), matches the credential beside it by digest, and names an epoch above the config's (a row without an entry is at epoch 1) is torn: a `replace` stopped between its writes. Every reader (`load`, `read`, every operation's re-read) shows a torn row as that replace leaves it once completed (the stamped identity or endpoint and epoch beside the stamped credential, quota dropped, needs-first-reading set, later rows sharing the identity disabled), marks it `torn: true`, and never makes it a candidate. Every row write (`add`, `replace`, `rotate`, `disable`, `enable`, `remove`, `recordIdentity`, a refresh, a pull's capture) first writes the config of every torn row to match its stamp, in one config write of its own counted as setup (a later refusal still reports `before-first-write`); `recordQuota` and `reorder` never do, and `recordQuota` refuses a torn row. `load()` fires the pull of an enabled torn OAuth row, so it heals at the next load when a pull hook is set; an API-key row heals at its next row write. A state entry without a stamp (written by 0.3.0 or earlier, or by an older writer that rebuilds state entries), with a malformed stamp (since 0.4.1 that includes an epoch outside the safe integer range), with a stamp whose digest does not match the credential beside it (another writer put the credential there), or with a stamp at or behind the config's epoch loads exactly as before.

**Stamp status and strict stamps (since 0.4.3).** Every loaded row carries `stamp: 'none' | 'bound' | 'missing' | 'malformed' | 'mismatched'` (since 0.4.4 also `'legacy'`, and `bound` also requires the dispatch digest; see below) (typed optional on `PoolRow` only so rows built by hand, such as openai-auth's test fixtures, still type; the store always sets it). `none`: no credential is loaded for the row (an invalid roster row is `none` too). `bound`: the stamp parses, its digest is the loaded credential's, its epoch is the row's `credentialEpoch` (1 without an entry), and a binding it carries agrees with the row: a bound `identity` equals the roster `accountId`, a bound `baseURL`/`authHeader` equals the API-key row's endpoint; a binding without an identity (a `replace` that named none) is not contradicted by an identity recorded later for the same epoch (in 0.4.3; since 0.4.4 the identity must match exactly, see below). `missing`: a credential with no stamp key. `malformed`: a stamp this store would not write (wrong shape, or an epoch outside the positive safe integers). `mismatched`: the digest, epoch or binding disagrees. A torn row reports the stamp of the row as it is shown completed, so it is `bound` and still `torn`, never a candidate until the completion is written. With the option unset nothing else changes: candidacy and every operation are as in 0.4.2, and `stamp` is the only new field. `openPoolStore({ requireCredentialStamps: true })` makes the store refuse what it did not stamp: a row whose `stamp` is not `bound` loads `unbound: true` and `candidate: false` (the new `unbound` field is the stated reason; it is never set with the option off), `load()` fires no pull for it, and `refresh`, a pull (reported to `onPullFailure`), `recordQuota`, `recordIdentity` and `rotate` refuse it with the new failure kind `unbound-credential` (not retryable; phase `before-first-write`, or `pull` for pulls and `recordQuota`) before any provider call or write. The check runs on every locked read the operation makes: a refresh checks at its locked capture (before giving a row without an entry its entry) and again at commit after the provider call, because a credential another writer swaps in under the same epoch passes the epoch-and-identity attribution fence; a pull checks at its capture and again when `recordQuota` records the reading; `rotate` and `recordIdentity` check at their locked re-read, after any lock wait. Where an operation already needs a credential, a credential-less row keeps its earlier refusal (`no-credential` from `refresh` and `recordQuota`); `rotate`, `recordIdentity` and `add` refuse it with `unbound-credential`. **No healing:** nothing but `replace` makes an unbound row bound. `rotate` and `refresh` keep the row's epoch, identity, quota and runtime fields, the very record that is unproved, so they refuse rather than stamp it. `replace` (any credential the caller supplies, with the binding it names) advances the epoch, sets or clears the identity, drops the quota and sets needs-first-reading exactly as it always has, and the row is then `bound`. Library decision for `add`: a fingerprint-equal re-add of an unbound row's secret, and an `add` that would complete a credential-less roster row under its id, refuse with `unbound-credential` instead of rotating or completing it, since both paths keep the row's epoch, identity and quota and the re-added secret is exactly what is unproved; the caller replaces the row, which keeps the epoch move and the dropped readings visible. An `add` of a new secret under a new id is unaffected. An interrupted `replace` under strict mode is the existing torn row: its new credential is stamped and binds the completed row, it loads torn and not a candidate, and the existing forward completion (any row write, or the pull `load()` fires) completes it to a bound candidate. Only a replace's stamp that parses, matches the credential's digest and is ahead of the config's epoch is torn; any other stamp ahead (written by `add`, `rotate` or a refresh, or one with no binding) or a stamp beside another credential is `mismatched` (or `malformed`, see below) and is never completed. Rows that are unbound still count for identity dedupe as before (an earlier unbound row holding an identity keeps a later row with that identity disabled).

**Dispatch digest and complete bindings (since 0.4.4).** In 0.4.3 a stamp was `bound` while its lineage `digest` (refresh token or API key only) matched, so another writer that swapped only an OAuth access token, or changed only an API row's `baseURL`/`authHeader` or a row's `accountId` in the config, left the row `bound` and admitted under strict mode; only `replace` wrote a binding, so a row stamped by `add`, `rotate` or a refresh had no identity or endpoint bound at all (a rotate even dropped the binding a replace wrote), and an identity learnt by `recordIdentity` was never bound. Four changes close that. (1) Every stamp carries `dispatch`, a SHA-256 over everything a request sends or is served by, under its own input prefix (`credential-dispatch`), so it never equals the fingerprint or `digest`: the OAuth access token, refresh token and `expires` (the expiry decides whether the access token is used or refreshed first; an access token or expiry the state file cannot hold counts as absent, as the loader reads it); the API key, its trimmed `baseURL` and its `authHeader`. `digest` keeps its exact 0.4.3 definition: it is the lineage value torn detection matches, including against stamps older versions wrote, and redefining it would stop a torn replace an older version wrote from being recognised and completed. The fingerprint is unchanged too. (2) Every stamp write carries a complete binding: `replace` passes the binding it is about to write; every other write (`add`, a re-`add` that rotates, `rotate`, a refresh) binds the row's config as it stands in the transaction when the credential is written (its recorded identity, an API row's endpoint), plus the identity the same operation is about to record. (3) The identity is bound exactly: for a stamp with `dispatch`, the binding's identity, or its naming none, must equal the roster `accountId`; an identity-less binding no longer accepts a later identity. Every write that gives a row an identity writes the stamp naming it first and the config second: `recordIdentity` on a bound row restamps the unchanged credential with the identity (same epoch, one state write), then records it in the config (one config write), so it is now two writes; a `rotate` or refresh that learns the first identity stamps it in the rotated credential's binding before its config write. So this store never leaves a config identity beside a stamp that names none or another, and that shape is `mismatched`: another writer's doing. The reverse shape, a stamp at the row's epoch that matches the credential beside it by `digest` and `dispatch` and names an identity the config does not record, is such a write stopped between its writes: every reader shows the row with that identity, `torn: true` and no candidate (stamp `bound`), and the next store write on it (or the pull `load()` fires) records the identity in the config, disabling later rows sharing it, exactly as `recordIdentity` would. A row whose stamp is not `bound` (default mode only; strict refuses `recordIdentity` on it) gets no new stamp from `recordIdentity`: its identity is recorded in the config only, as before, and the row stays as unproved as it was. (4) `bound` requires `dispatch` present and equal to the loaded row's. A well-formed stamp with no `dispatch` whose digest matches (written by 0.4.3 or earlier) is the new status `legacy`, whatever its epoch or binding says, since it proves neither the token sent nor the account: strict mode refuses it like every non-`bound` status (recovery is `replace`, as for any unbound row), and default mode loads and routes it as before; a default-mode `rotate` or refresh rewrites it with a dispatch digest and binding. Adopters turning on strict mode after upgrading from 0.4.3 therefore see every row stamped by 0.4.3 as `legacy` until it is refreshed or rotated in default mode, or replaced. A stamp carrying `dispatch` or `replace` but no binding, a non-string `dispatch`, or a `replace` other than `true` is `malformed`. Torn replace detection keeps its rule (a replace's stamp, matched by `digest`, ahead of the config's epoch); because every stamp now has a binding, "has a binding" no longer means "written by replace", so a 0.4.4 replace marks its stamp `replace: true` and only such a stamp, or a 0.4.3-shaped one with a binding (only a 0.4.3 replace wrote one), is completed as a replace. A torn replace written by 0.4.3 is completed forward by a store without `requireCredentialStamps`, as before, and once completed loads `legacy`; a strict store does not complete it, in its reads or its writes, so it loads as on disk (the old epoch and identity beside the new credential), `legacy`, unbound and no candidate, and strict mode never shows it bound. Older readers (0.4.3 and earlier) ignore `dispatch` and `replace` and still read the binding identity-leniently; they would treat a 0.4.4 non-replace stamp sitting ahead of the config's epoch, which only a foreign epoch rollback produces, as torn.

**Strict completion of a torn replace checks the dispatch digest (since 0.4.5).** In 0.4.4 a replace's stamp ahead of the config's epoch was completed on its lineage `digest` (refresh token or API key) and, under `requireCredentialStamps`, the mere presence of a `dispatch` digest. Another writer that changed only the access token or `expires` beside an interrupted replace's credential left a row that loaded `mismatched` and unbound, yet every strict row write (a refresh or a pull's capture included) first wrote the replace's completion into the config (new epoch, the stamped identity, quota dropped) and only then refused the row with `unbound-credential`: no provider call, but the config moved on a stamp that did not describe the credential. Since 0.4.5 a strict store completes a replace's stamp only when its `dispatch` equals the dispatch digest of the projected replacement: the credential loaded beside the stamp, with an API key's `baseURL` and `authHeader` taken from the stamp's binding rather than the config (a replace that moves a key to a new endpoint leaves the old endpoint in the config until its config write, so comparing against the config's would refuse every legitimate torn API replace); an OAuth credential is projected as loaded (access token, refresh token, expiry). Otherwise the row is not completed, in reads or writes: it loads as on disk (old epoch, identity, quota and endpoint beside the new credential), `mismatched`, unbound and no candidate, `refresh`, a pull, `recordQuota`, `recordIdentity` and `rotate` refuse it with the config byte for byte unchanged and no provider call, and no store write (`disable`, `enable` and the rest included) completes it; recovery is `replace`, as for any unbound row. An untouched interrupted replace still loads torn and `bound` and is completed forward by the next write, an API replace to a new endpoint included. A store without `requireCredentialStamps` keeps its 0.4.4 rule and never compares the dispatch digest when completing a replace: such a row is still shown completed and `torn`, and the next write still completes it (it then loads `mismatched`, as the dispatch digest disagrees). Every other strict path was checked for a write ahead of its `requireBound` check: completing a row whose identity was stamped but not yet recorded already requires the stamp's `dispatch` to equal the loaded credential's (and moves nothing but the identity); a refresh's or pull's entry materialisation runs after the check; `rotate`, `recordIdentity` and `add` check before their first write; `recordQuota` and `reorder` never complete torn rows. Completion of torn rows is pool-wide (a write on one row completes every torn row), so the guard also keeps an operation on another row from completing the corrupted one.

**Provider state (since 0.6.0).** A plugin may keep its own per-row state beside each credential: what belongs to the account the credential signs in to (antigravity-auth: the Google project id, the managed project id, the device fingerprint and its history, eligibility times) and what only tracks its use (cooldowns, cursors). It passes `providerState: ProviderStateCodec` to `openPoolStore`; the store never interprets the value. *The seam.* `validate(value)` is asked before every write and on every load. `credentialBound?(value)` projects the part that belongs to the credential (pure, JSON with a deterministic key order; without it the whole value is credential-bound). `merge?(onDisk, incoming)` combines the stored value with one a credential write brings (a re-`add` of the secret a row holds, `rotate`, a refresh whose provider returned `providerState`); it is called only when the row shows a value, and without it the incoming value wins. `onReplace?(previous, {id, credentialEpoch, previousIdentity?, identity?, incoming?})` decides the value after a `replace`: `previousIdentity` is the identity the locked row recorded before the replace, and `identity` is the incoming one; each is omitted when absent. Neither the whole row nor its credential is passed. Every hook is synchronous and runs under the store locks; each result is validated, and a value is stored as its JSON round trip (`invalid-provider-state` when it is not JSON or the codec rejects it, `invalid-input` when the store has no codec), refused before anything is written. *Where it is stored.* In the state file, in the row's account entry under `commonAuthProviderState`, beside the credential. That is the only place it can change in the same atomic file write as the credential: every write that changes both (`add`, `replace`, `rotate`, a refresh) writes the value, the credential and the stamp in its one state write, so no reader, and no crash at any write point, ever pairs a credential with the other credential's value. A torn `replace` (stopped after its state write) is shown completed with the new credential and the new value; stopped before it, the old credential and the old value. The config entry was not used: it is written in a separate file write, so a torn replace would show the new credential beside the old value. A sidecar file would race the store locks and lose the crash guarantees. Older readers ignore the key. *Binding rule.* The stamp beside the credential carries `providerState`, a SHA-256 of the credential-bound projection under its own prefix (`provider-state`). `digest` and `dispatch` keep their definitions and the stamp status never depends on `providerState`; a row without provider state gets a stamp without the field, byte for byte what 0.5.0 wrote. A row shows `providerState` only when the stamp beside its credential carries the field, matches the credential by lineage `digest`, names the row's credential epoch (1 without an entry) and its recorded identity exactly, the codec accepts the value, and the projection of the value has the stamped digest. So a reader serving a credential reads, in one state-file read, a credential-bound part bound to that row's exact credential, epoch and identity. A foreign edit of the bound part, a credential swapped by a writer that does not know stamps, a config that moved to another epoch or identity, or a stamp written by 0.5.0 (which names no provider state) leaves the value hidden: the row shows `providerStateDropped: 'uncovered'`. A covered value the codec rejects, or any value read by a store opened without a codec, shows `providerStateDropped: 'invalid'`. A dropped value is kept on disk untouched and the row stays usable (candidacy, `invalid` and `stamp` are unchanged): the value is the plugin's derived data, which it can rebuild by setting a new one, and marking the row invalid as a malformed quota map does would take a working credential out of rotation and leave `remove` as the only way out, since `replace` refuses invalid rows. The part outside the projection is not covered and may change through `updateProviderState` without the stamp being rewritten; a foreign edit of that part is not detected, by design. *Writes.* `add` writes the value given (a new row, or completing a credential-less one) or merges it (a re-`add` that rotates); `rotate` and a refresh merge a given value, and without one keep the row's value, carrying the stamp's digest forward only when the old stamp bound it to the row as it stood (same lineage, epoch and identity), so a hidden value stays hidden rather than being vouched for. `recordIdentity`, and a `rotate` or refresh that learns the first identity, keep the value bound to the identity now recorded. `disable`, `enable` and `reorder` do not touch it. *Replace policy.* `replace` moves the row to a new epoch, so the old value never carries over by default: the new value is what `onReplace(previous, ...)` returns (`previous` is the old shown value, undefined when none; returning undefined clears), and without that hook the `providerState` passed to `replace`, else nothing (the key and the stamp's digest are both removed). An `onReplace` that throws or returns a rejected value fails the replace before anything is written. *Fences.* `updateProviderState(id, {credentialEpoch, identity?}, mutator)` takes the row lock, runs the mutator on a copy under the store locks, and refuses (`attribution`, retryable, nothing written) when the row is no longer at that epoch or identity, so a writer that read the row before a `replace` or `recordIdentity` cannot land a value on it. A refresh commits its provider's value under its existing commit fence (epoch, identity, stamp). `remove` drops the row's whole account entry, value included; every later write naming the id refuses (`unknown-row`, and `add` `id-removed` in the same process), and an `add` of the id from another process drops any state entry an interrupted removal left before writing, so no stale writer brings a removed row's value back. *Strict stamps.* With `requireCredentialStamps`, an unbound row refuses `updateProviderState` (`unbound-credential`), as `rotate`, `recordIdentity`, `recordQuota` and `refresh` already do. Without it, `updateProviderState` still refuses (`unbound-credential`) a row whose stamp was not written by this store with this credential at the row's epoch and identity: no stamp could bind the value, so no reader would show it, and writing a fresh stamp would vouch for a credential the store never proved; `rotate` or `replace` stamps such a row. *What differs from the plugins.* None of them had a pool; antigravity-auth keeps these fields on its own account records and moves them here.

**Strict interrupted-add and transition recovery (since 0.11.3).** With `requireCredentialStamps`, a state-only orphan left by an interrupted `add` is completed only when the store can bind its stored material at the expected new-row epoch and compare it with the replay: the secret, OAuth access token and expiry, a supplied identity, and an API key's complete trimmed `baseURL` and effective `authHeader`. Missing, malformed, legacy or mismatched stamps refuse with existing `PoolOperationError` kind `unbound-credential` (not retryable, `before-first-write`), before any file write or unrelated torn-row repair. A matching replay returns `added` (or the existing duplicate-identity `added-disabled`), retains the stamped identity when omitted, and writes only the config, preserving the credential, stamp and any covered provider state byte for byte. Covered provider state must still validate and match its stamp; a supplied value must have the same credential-bound digest. `remove(id)` already discards a state-only orphan as `completed`, under the row lock, extra locks, then store locks; a subsequent add can use new material. Add's lock order is unchanged (row, provider-wide for OAuth, extras, store), and non-strict replay still overwrites an orphan as before. No consumer decodes the private stamp. Strict completion of a pending stamped transition (including a contradicted refresh's quarantine) also requires `dispatch` to match the loaded credential, in addition to lineage, epoch and identity. An access-token-only or expiry-only edit, or a missing dispatch digest, leaves the row as on disk, unbound and never a candidate; credential-preserving operations refuse with existing `unbound-credential` without repairing the config or changing file bytes. Unchanged dispatch still completes the transition forward, and non-strict completion retains its previous behavior. These rules add no exported union member.

**Attributed replace and rotate.** Both accept optional `attribution: {credentialEpoch, identity?}` (`ReplaceOptions` for `replace`, `RowWriteOptions` for `rotate`). A fence compares the epoch and exact recorded identity under the row and store locks, before any write or `onReplace` hook; an absent identity matches only a row recording none. For `replace` only, a caller acting on an empty row can also pass `expect: {credential: 'absent'}` inside the attribution. This refuses the write if another caller has filled the row, even if `add` preserved the epoch and identity. A mismatch refuses `attribution` (retryable, nothing written, `onFailure` awaited); a removed id stays `unknown-row`. The lock order is unchanged: row, provider-wide when applicable, extra locks, store locks. For an interrupted replace, the fence compares the projected replacement every reader sees: a mismatch leaves even its pending config completion untouched, while a match completes it forward as before, including in strict mode. Without attribution the existing behavior is unchanged.

**Attributed disable and enable (since 0.7.0).** A provider refusal that means the account cannot serve (antigravity-auth's `ACCOUNT_INELIGIBLE`, or a permanent 401/403 a plugin acts on) has to record the provider state (an ineligibility time) and disable the row, both fenced on the credential that was refused; a verification that finds the account eligible again has to record that and enable the row, fenced the same way. In 0.6.0 `updateProviderState` was fenced but `disable` and `enable` were not, so a request served by credential A at epoch 1, whose 403 arrived after the row was replaced with credential B (epoch 2), had its state update refused but its `disable` land on the row now holding B; likewise a late enable from A's verification switched B back on after B had been disabled for its own refusal (antigravity-auth's verify flow probes a credential, then clears the access blocks and re-enables the account). Two separate calls could also interleave with other writers. *What a plugin supplies.* `disable(id, reason, options)` and `enable(id, options)` take the same two optional fields. `attribution: {credentialEpoch, identity?}` is the fence `recordQuota` and `updateProviderState` use (an identity left out means the row had none): another epoch or identity refuses with `attribution` (retryable) and nothing is written; an invalid entry refuses `invalid-row`, an epoch outside the positive safe integers `invalid-input`. `providerState: (current, row) => next | undefined | DECLINE_TRANSITION` runs under every lock in the same transaction, with the rules of `updateProviderState` (a private copy of the shown value, undefined clears it, codec validation, the stamp's provider-state digest rebound only when the credential-bound part moves, `no-credential` and `unbound-credential` refusals); it requires `attribution` and a codec (`invalid-input` otherwise). Returning `DECLINE_TRANSITION` (a `Symbol.for` value, since `undefined` already means clear) declines the whole call: nothing is written, the flag included, and the call resolves `{id, declined: true}`; this is how a late refusal steps aside for an eligibility recorded after the request it is about. `updateProviderState` has no transition to decline and refuses that value as not JSON (`invalid-provider-state`). *Disable and enable share one shape and one internal transition* rather than a new generic status operation: the two differ only in the flag they set and in `enable`'s duplicate-identity rule, which still applies before the mutator runs. Lock order is `updateProviderState`'s: row lock, `extraLocks`, store locks. A call with neither field is byte for byte what 0.6.0 did. *How the two land together.* The flag lives in the config and the value in the state file, so a transition that changes both is written as a replace is. The state write carries the new value and, in the credential stamp, `transition: {mark, enabled, reason?}` (`mark` a random UUID unique to the write); the config write then flips the row and records the mark in the entry as `transitionMark` (older readers ignore both keys). A stamp bound to the row (same lineage digest, epoch and recorded identity: the binding that also decides whether the value beside it is shown) whose mark the entry does not record is a transition stopped between its writes; every reader shows the row as the transition leaves it, beside the new value, marked `torn` and never a candidate, and the next store write completes it (an enable then applies the duplicate-identity rule, earlier row in roster order winning). So no reader, and no crash at any write point, sees the flag without the value or the value without the flag; once the stamp no longer binds the row (another epoch or identity), the value and the transition are hidden together. Once the entry records the mark the transition says nothing more, so a later plain `enable` or `disable` is never undone by it; a credential write replaces the stamp and drops it. When the config already says what the transition writes (an `enable` of an enabled row) only the value is written, in one state write and without a transition; when the value is unchanged only the config is written, as a plain call would. *Strict stamps.* With `requireCredentialStamps`, an attributed `disable` or `enable` without a mutator is allowed on an unbound row: disabling a credential the store cannot prove is safe, plain `disable` already does it, and an unbound row is never a candidate either way. With a mutator it refuses `unbound-credential` and writes nothing, as `updateProviderState` does: writing provider state for an unproved credential would vouch for it, and the call asked for both or neither. *What differs from each plugin.* antigravity-auth's `markAccountIneligible` and verify-then-`clearAccountAccessBlocks` become one attributed call each, with the eligibility fields in its provider state; openai-auth and anthropic-auth keep calling `disable`/`enable` without the options and see no change.

**Ids and dedupe.** Ids are stored verbatim; an empty id, an id with surrounding whitespace (older readers trim it) and prototype keys are refused as `invalid-input`. `disable` sets the roster row's `enabled: false` and the entry's `disabledReason`; `enable` sets `enabled: true` and drops the reason; only `remove` deletes a row. A removed id is remembered, like every id a library write drops, and `add` refuses it (`id-removed`) for the rest of the process. A crash between `remove`'s config and state writes leaves a pool from which every reader (this store and the older openai-auth reader, which ignores state entries without a roster row) has already lost the row, plus an orphaned state entry that a second `remove` of the id drops. Two enabled OAuth rows with one wire identity: the earlier in roster order stays enabled, later ones are disabled with `duplicate-identity`. The credential fingerprint (SHA-256 of the refresh token or API key) is computed on load, never persisted, and is only a dedupe key.

**Rows without an entry.** A roster row appended or stripped by an older writer loads as a candidate needing a first reading. Before a pull or refresh is issued for it, the store gives it an entry at `credentialEpoch: 1` in its own locked config write; there is no epoch-0 capture. `load()` rewrites nothing.

**Recognizing the same account.** Pass `sameAccount(recorded, observed)` to
`openPoolStore` and, for vault-backed accounts, to `ClaustrumConsumer` (or to
the discovery hub for all its members). This optional plugin hook must be
**synchronous and pure, with no I/O**: it can run under locks. The library
does not parse identities. Equal strings always match without calling the
hook; an exception refuses the comparison. Without the hook only exact
matches count.

The store consults it when a refresh or rotation observes an identity, when
an add reuses the same credential or fills an ordinary credential-less row,
and when `recordIdentity` compares a lookup with an already known identity.
An accepted observation leaves the recorded string unchanged. A vault
consumer uses the hook on fresh authorization, on scoped 401 retries, and when
it compares a kept receipt with the vault's listing after `refresh_failed`. The
fresh receipt keeps the roster identity as its resolved identity so later
exact checks still identify the row. The hook does not change corrupt legacy
add handling, attribution fences (including a refresh already in flight),
duplicate detection between rows, routing pins, or the roster's own
exact checks, which decide when a kept receipt is forgotten and which row served
usage and quota readings belong to.

Discovery uses it too (`ProjectionOptions.sameAccount`, which the consumer and
the hub fill from their own option). When the vault lists an account under
another spelling than its row records (Claustrum adding the organization to an
existing Claude login, `<person>` to `<person>:<organization>`, or an older
vault taking it away again), the account keeps its row: route id, position and
`addedAt`, so everything saved under the route id still applies. The row then
records the listed identity. The hook must therefore be true only for two
spellings of one account: two different organizations of a person are two
accounts.

- *Which account keeps the row.* First the account that holds the row's own
  credential, under either spelling: a vault may rename its records one by one,
  and until it is done an alias can still have the old identity. When two rows
  join that way, the one listed first stays. Then an exact
  match, then an account that holds an alias of the row; all of them also keep
  the quota. An account that shares no credential with the
  row (a new sign-in) keeps it only if the two are each other's single
  candidate, and without the quota. With `groupByPerson`, a row that names a
  person never goes to anyone else.
- *Switched-off accounts.* A decline moves to the listed identity in the same
  commit. It follows the login: another organization of the same person stays
  on, and switching one on leaves the other off. If the declined account has
  no row any more, every matching account that is new to the roster is
  switched off, and so is one that holds the credential the decline names, even
  when it already has a row. The last case repairs a roster that a version
  without this rule wrote after the vault had changed: the account is switched
  off once, and switching it on again lasts.
- *During the change.* A quota reading or usage report of a request sent before
  the commit is dropped once, and a kept receipt is fetched again. Requests
  themselves are not refused for longer than it takes a process to load the new
  roster.

Without the hook, or with one that never matches, the projection and the roster
file are exactly what they were.

**Changing the recorded spelling.** Use `restampIdentity` to change a known
identity in place. Supply the exact recorded `from`, the new `to`, and the
row's credential epoch. The two strings must be non-empty, distinct, and
accepted by `sameAccount`. The credential, epoch, quota, provider state and
enablement are kept. The normal duplicate pass still disables later enabled
OAuth rows with the exact same `to`. For a bound credential, the store writes
the new stamp first; if interrupted, it completes the config forward only
when the stamp still matches the credential and the config still records the
exact predecessor. Recovery does not call the hook. Outside strict mode a
legacy unbound or credential-less row is updated in config only, without
vouching for a credential. With `requireCredentialStamps`, such a row is
refused.

**Locks.** Order everywhere: row lock, provider-wide lock, extra locks (mapping order), store locks (config then state); release in reverse. The row lock is `row-<encodeURIComponent(key)>` beside the state file, where `key(row)` is the recorded identity when known, else the local id. The provider-wide lock is one `(name, path)` per provider, not keyed by identity; `add` and `replace` of an OAuth row, `recordIdentity`, `rotate` carrying an identity, and every refresh take it. `disable`, `enable` and `remove` take the row lock and extra locks but not the provider-wide lock, so a removal waits for a refresh of its row instead of landing during the provider call; a caller holding its own legacy locks around one of them passes those locks as `extraLocks` rather than holding them outside the call. `reorder` names no row and takes only its extra locks, then the store locks. Defaults (`POOL_LOCK_DEFAULTS`): ttlMs 10 000, timeoutMs 15 000, retry 50 ms plus up to 50 ms jitter, renew true; `renewIntervalMs` is optional; all overridable per store, per lock spec and for row locks. Each wait is bounded and ends in `lock-contention` wrapping `LockContentionError`. `assertOwned()` runs on every held lease after each acquisition, immediately before the provider call and immediately before each file rename; a lost lease fails `lock-ownership`, retryable. The store locks are never held across the provider call. A refresh whose row-lock key is stale at the locked re-read releases, retries once under the new key and aborts `row-key-changed` on a second change.

**Account-keyed refresh lock (supported since 0.4.2).** A plugin may pass its own `providerLock` to a single `refresh` call, keyed by the account being refreshed (anthropic-auth does this so different accounts refresh side by side), while `add`, `replace`, `recordIdentity` and `rotate` with an identity keep the provider-wide lock. The spec is fixed for the call: a refresh that re-keys at its locked re-read retries under the new row lock but the same override. Compared with a refresh under the default provider-wide lock, what still holds: a refresh's row lock is never re-keyed while it is held, because every identity change on a row takes that row's lock; a row's refresh token reaches the provider once; a rotation the provider has consumed is committed to its row even if that row was disabled as a duplicate while the call was in flight, or is disabled by the dedupe of its own commit, and the refresh never re-enables it; after each commit exactly one enabled OAuth row holds each identity, the earlier in roster order; an `add` given a known identity waits on that identity's row lock. What changes: refreshes of different accounts overlap, and an identity-changing operation on another row (an `add` of an unknown or not-yet-held identity, a `recordIdentity` on a row still keyed by its local id) no longer waits for the refresh, so it can land during the provider call and change which row the dedupe keeps; and an `add` of an unknown-identity row no longer waits for a running refresh. An override must not name a row lock (`row-…` beside the state file): lock files are not re-entrant, so the refresh waits on its own row lock until the override's `timeoutMs` and fails `lock-contention` without calling the provider.

**Failure value.** One `PoolOperationError {operation, rowId, phase, retryable, kind, committed?}`. `operation` is `initialize`, `add`, `replace`, `rotate`, `disable`, `enable`, `remove`, `reorder`, `updateSettings`, `recordIdentity`, `updateProviderState` (since 0.6.0), `refresh` or `pull` (`rowId` is absent for `initialize`, `reorder` and `updateSettings`); `phase` is `before-first-write`, `after-first-write` or `pull` (a provider failure is `before-first-write`, kind `provider`). `committed` is present only on `after-first-write` when the operation's state write had landed: since 0.3.1 every two-write operation except `remove` writes the state first, so a rotate, add or replace failing before its config write carries the credential it wrote (for a replace, the row is then torn). Nothing is rolled back. `add`, `replace`, `rotate`, `disable`, `enable`, `remove`, `recordIdentity` and `refresh` take `onFailure(rowId, error)`, and `reorder` takes `onFailure(error)`, each awaited once on every non-success path with the store locks released and the outer locks still held. Pull failures (a rejecting pull, a failed attribution) go to the store-level `onPullFailure`, phase `pull`, leaving needs-first-reading set and releasing the once-per-process load guard.

**Hooks.** A refresh's `onPersisted(rowId, credential)` runs once the rotation is persisted and the store locks released, before any extra or outer lock is released; there is none when attribution or persistence failed. If it throws, the caller gets kind `after-persist-hook`, phase `after-first-write`, with the committed credential; the commit stands, the provider is not called again and `onFailure` does not fire. Inside `onPersisted` and every `onFailure`, and in every timer, promise or continuation created inside them (async context is inherited), `add`, `replace`, `rotate`, `disable`, `enable`, `remove`, `reorder`, `recordIdentity`, `updateProviderState` and `refresh` reject at once with `PoolReentryError` before touching a lock. Reads and `recordQuota` are permitted. A hook that needs a row operation hands it to its caller's continuation after the operation returns. A throwing `onFailure` or `onPullFailure` is logged through `logger.warn` and swallowed.

**`refuse`.** `refuse(row) → reason | undefined | Promise<…>` is awaited before any lock, at the locked re-read and at commit time under the store locks; a reason returns `{status:'refused'}` and leaves the stored credential untouched, discarding rotated material. The row carries the stored credential including `refresh`.

**Refresh stamps.** A rotation's `lastRefreshedAt` is the injected clock at commit time, raised to one past a prior stamp that is still trusted (at most `now + 5 min`), so an older copy of the token never compares newer in the older writers' `applyNewerTokenState`; a prior stamp above the bound is ignored. When that floor would itself pass the bound (a prior stamp at exactly `now + 5 min`), the refresh refuses with `refresh-stamp-ahead`, retryable, before the provider call, and again at commit. `expires` is the provider's value verbatim.

**Attribution.** A pull or refresh captures the credential and `(id, credentialEpoch, identity)` in one read under the store locks and applies only if all three still match exactly. `add` starts a new row at epoch 1 (since 0.8.0 one past the highest epoch its id held before), and the entry materialisation above starts a row without an entry at epoch 1; `replace` bumps it, sets identity to the given one or clears it, clears the quota map and sets needs-first-reading; `rotate` changes none of them. Learning a row's first identity and rotating a credential of the same known account are rotations; a credential of another known account is a replacement, so `rotate` and `recordIdentity` refuse a different account (`identity-mismatch`) rather than relabel the row and keep its epoch, quota and errors. `recordIdentity` takes the credential epoch its lookup was issued for and refuses (`attribution`) when the row has been replaced since, so the first credential's account is never recorded beside the second credential. A refresh's identity write-back is fenced by the epoch and identity it captured and never replaces an already known identity. Since 0.4.1 every epoch is a positive safe integer: a captured epoch passed to `recordIdentity` or `recordQuota` outside that range refuses (`invalid-input`) before writing, and a `replace` of a row at `Number.MAX_SAFE_INTEGER` refuses (`invalid-row`, not retryable) before writing, leaving the row as it was; such a row takes a new credential only as a new row (`remove`, then `add`).

**What an attribution proves, and a reused id (since 0.8.0).** An attribution `{credentialEpoch, identity?}` (with the row id beside it) names one credential lineage: the credential an `add` or `replace` gave the row, through every refresh and `rotate` of it, which keep the epoch. Work attributed to it (`recordQuota`, `recordIdentity`, `updateProviderState`, an attributed `disable` or `enable`, a pull, a refresh's write-back) applies only while the row holds that lineage, so quota recorded for a response served just before a refresh still lands. Up to 0.7.0 a lineage was told apart only within one row's life: `remove` dropped the row's entry, and an `add` of the same id, with a new credential, started at epoch 1 again. Plugins choose their ids and reuse them (`main`), so process 1 could add `main` with credential A (epoch 1, identity X), serve a request, and remove it; process 2 could add `main` with credential B and identity X (or, as A, none); and process 1's late `disable(main, {attribution: {credentialEpoch: 1, identity: X}, providerState})` then disabled B and gave it A's provider state. The same reuse let every attributed write through, and the in-process guard on removed ids (`id-removed`) does not reach another process. Since 0.8.0 epochs never repeat for an id: every config write that drops an id (a `remove`, or an entry left behind by a writer that removed only the roster row) records the epoch it held in `commonAuthPool.retiredEpochs` (`{[id]: epoch}`, 1 for a row without an entry; a value only ever rises), and `add` starts a new row one past the highest of that record and any entry left under the id. Every existing fence then refuses the stale attribution by its epoch, so no API changes and every caller is covered, including those that build `{credentialEpoch, identity}` themselves. An id that held `Number.MAX_SAFE_INTEGER` refuses `add` (`id-removed`, before writing). Rows and configs written by 0.7.0 and earlier load unchanged (no record means epoch 1, as before); older readers ignore the record and older writers keep it as they keep every pool key. Alternatives not taken: the stamp's lineage digest covers only the refresh token or API key, so it changes on a refresh that rotates the refresh token and cannot name a lineage across refreshes; a random lineage id carried in the attribution would protect only callers that pass the new field. Limits: a writer older than 0.8.0 ignores the record and re-adds at epoch 1, and a writer that does not know the pool can remove and re-add a row without the store seeing it (see *D7 compatibility limits*); an entry whose epoch cannot be read records epoch 1. The record keeps one number per id ever dropped. `requireCredentialStamps` refuses exactly what it refused before (see *Stamp status and strict stamps*).

**Pulls.** `pull(request) → Promise<observation>`, where `request` is `{id, credential, credentialEpoch, identity?, reason: 'load'|'add'|'replace'|'admission'}`, is never awaited by a caller. It fires from `load()` once per process per row while needs-first-reading is set, on `add` of an enabled OAuth row, on `replace` of an OAuth row, and on `requestReading`; never for api-key, disabled, credential-less or invalid rows, and never from a refresh's re-read.

**Test and migration seams.** `now` affects logical stamps only (refresh stamps and `addedAt`), never filesystem leases, which always use wall time (`Date.now`); `onStep(step, {operation, rowId})` awaited at `before-config-write`, `after-config-write`, `before-state-write`, `after-state-write` (the `before-*` steps run inside `writeJsonAtomic`'s `beforeRename`, ahead of the ownership assertion); `hold(point, rowId)` awaited at `refresh-before-provider` and `pull-before-request`; `onLockEvent` (acquired/released, per lock) and `onLockStep` (the primitive's renewal steps). Crash rows exit a child process from `onStep`. `onStep` is also supported as a production guard (since 0.11.7 this is a stated contract, not only a test seam): each `before-*` step is awaited inside the atomic writer's `beforeRename`, after the new file is staged and immediately before the store asserts its own leases and renames, so a rejection there aborts that write with the target file unchanged and fails the operation. A rejection at an `after-*` step fails the call after the file was already renamed into place. The hook is one per opened store and fires for every operation on it, so a guard filters on `info.operation` (and `info.rowId`). New step names may be added in a minor release; a guard must ignore steps it does not recognise. Any change to the timing or abort semantics above ships as a minor release with a note here. Plugins migrating a legacy store and host-slot credential into the pool can use: `add` with a given id and credential, `disable` with a reason, `extraLocks` taken after the provider-wide lock, and `onPersisted` after a successful refresh.

**Store portability.** A pool store's `config.json` and `state.json` record no absolute path, folder or file identity, or host identity: only roster rows, per-row entries (credential epochs, quota, disabled reasons, staged reservations, publication receipts), state-file credentials with their stamps and provider states, and the plugin's settings keys. A byte copy of both files, taken while the store's `save` locks are held (so no write is half-applied), opens in any other folder as the same pool: the same rows, ids, credential epochs, identities, stamps, credentials and settings. Lock and sidecar files beside them (`*.lock`, staging files) are not part of the store and are not copied. A copied store is a separate store: per-process memory keyed by path (removed-id reuse guards, load-time pull dedup) and unflushed coalesced quota readings stay with the original opener, as they would for any second store.

### ./cachekeep

Keeps idle prompt caches warm: one target per session holding its latest request body, replayed just before the provider's cache would expire. The manager is openai-auth's (`packages/opencode/src/core/cachekeep.ts` at b7ceb56), chosen because it is the better-tested copy: its suite tests sustain, the clock window, both idle caps, LRU and byte eviction, backoff, abort on stop and per-model TTL and warm caps, where anthropic-auth's tests scheduling, body shaping and the hybrid-mode gate. From anthropic-auth (`packages/core/src/cachekeep.ts` at 77e4c900) it takes coalesced ticks (an overlapping `tick()` returns the run in flight), an injectable `setInterval`/`clearInterval`, and a backoff that may depend on the consecutive failure count, which expresses anthropic-auth's exponential-with-jitter retry.

**The plugin supplies** `new CacheKeepManager<M>({ adapter, now, logger?, ttlMs? = 5 min, leadMs? = tick + 15 s, planLeadMs? = 30 s (since 0.51.0: how long before expiry a planned warm falls due, capped at half the lifetime; set it longer so a timed-out send has room for its retries), maxIdleWarmMs? = 1 h, maxSubagentIdleMs? = 30 min, tickIntervalMs? = 60 s, maxTargets? = 32, maxBytes? = 8 MiB, warmTimeoutMs? = 30 s, backoffMs? = 10 min or ({ sessionKey, failures }) => ms, getWindow?, getSustain?, setIntervalImpl?, clearIntervalImpl? })`. `getWindow` and `getSustain` are read on every call, so a config change applies without recreating the manager. The adapter is the provider half:

| adapter member | contract |
| --- | --- |
| `buildBody(target)` | the replay body from the captured one; `target.bodyText` is a lazy getter, and a throw while reading or building the body backs the target off |
| `send({ target, body, signal })` | resolve the account's credential and send; returns a `Response`; a throw (including no credential) or a non-2xx backs off. Provider auth-failure reporting and a 401 retry with a rotated credential live here |
| `readUsage?({ target, response, text })` | usage fields for the `cachekeep fired` log line; a throw is ignored |
| `profile?(input)` | `{ ttlMs?, maxWarms?, maxIdleMs? }`, evaluated once at capture and kept on the target: the model-aware TTL, per-model warm cap and idle bound. Use `input.meta`, `input.accountId` or `input.isSubagent` when possible so there is no need to read the lazy `input.bodyText` |
| `activeAccount?(sessionKey, target)` | the account the session routes to now, asked before every warm. A different account than the captured one drops the target without sending; `undefined` (no session binding, e.g. ordered routing) keeps the captured account; a throw backs off |
| `plan?(sessionKey)` | fresh `CacheKeepPlan`: `{ mode: 'off' \| 'hours' \| 'always' \| 'auto', hours?: { from, to, tz }, costs?: { nextWarm, rewrite } }`, with validated hours required for `hours`. Asked at capture, each decision and immediately before send. The plugin reads/maps the routing accessor; the manager never imports it at runtime. `undefined` preserves legacy scheduling only for a never-planned target; a disappeared/throwing plan stops an existing planned target with `session-ended`. Throws warn once without error text |
| `onWarmed?(sessionKey, { at })` | called after a 2xx warm only if the same target is still tracked after reading usage; fire-and-forget, with thrown/rejected reports debug-logged and ignored |
| `onWarmStopped?(sessionKey, { at, reason })` | called on retirement only if the target successfully warmed during its life; fire-and-forget with the same failure isolation |

**Opt-in session plans.** `off` refuses capture and drops a target with `unsupported`. Other plans use `decideCacheKeep` and unref'd one-shot due timers rather than waiting for the legacy periodic timer or using its clock window. `hours`/`always` use the rule's 24-warm cap, and priced `auto` uses its cost cap; only unpriced `auto` and `tool_waits` retain legacy idle/profile warm bounds. Lifetime, target-count, byte and LRU bounds apply to every target. Real requests reset counts, costs and warm timestamps. `CacheKeepTargetStatus.mode` is present only for planned targets. `CacheKeepTrackResult` additionally permits `unsupported` and `session-ended` false-result reasons on the plan path; legacy callers never see them. See [per-session cache policy](session-cache-policy.md) for the rule and reporting contract.

**It gets** `track({ sessionKey, bodyText, accountId?, isSubagent?, meta })` or the same call with `body: CacheKeepBodySource` instead of `bodyText` → `{ tracked: true } | { tracked: false, reason: 'body-exceeds-max-bytes' | 'outside-window' | 'unsupported' | 'session-ended' }` (arms the timer; the freshest body replaces the previous one and restarts its cache clock, idle clock and warm count, even outside the clock window, which delays only warming; `outside-window` is no longer returned and stays in the type for existing callers), `remove(sessionKey)`, `start()`, `stop()` (aborts a warm in flight, whose result then changes nothing, and forgets every target), `tick()`, and `status()` (no bodies: per target the account, subagent flag, expiry, last real request, last warm, backoff, failures, warm count, TTL and bytes). `meta` is plugin data handed back to the adapter, such as replay headers. Also `normalizeCacheKeepWindow(value)` (a persisted `{ startHour, endHour }` block, or undefined) and `isWithinCacheKeepWindow(window, date)`.

**Body storage.** The manager counts the uncompressed UTF-8 bytes for caps and status. It compresses string captures of at least 16 KiB in the background, one at a time, keeping the string until a smaller result is ready. It skips work queued for a vanished capture and discards results for replaced or removed captures. Compression uses zstd level 1 when available, otherwise deflate level 1. A source supplies `bytes` and a `text()` method that always returns the same text while tracked. The manager stores the source without compressing it or reading it on capture unless the adapter explicitly reads the profile getter. The target getter never caches the rebuilt text.

For growing conversations, a plugin can use `PackedJsonItems.empty` and `append(texts)` with item texts from `JSON.stringify`. Each append returns a new version sharing the old compressed parts and holding a small unpacked UTF-8 tail. `join()` returns those exact texts separated by commas, without brackets; `count` is the number of items and `bytes` is their total UTF-8 size without separators.

`warming(sessionKey)` is a synchronous, read-only, never-throwing lookup with no
I/O or callbacks. It returns `{ on: true }` while the manager holds a target for
the session (armed, not necessarily already warmed), otherwise `{ on: false,
stopReason?: string }`. The last actual drop reason is remembered even if the
target never warmed; an unseen session has no reason. At most `maxTargets × 4`
drop reasons are retained, oldest drop first out; reads do not refresh their age.
Tracking a session again clears its remembered reason. Plugins use
`isCacheWarmStopReason` before including the reason in billing: internal reasons
such as `idle`, `expired`, `evicted`, `account-changed` and `stopped` become
`on: false` with no reason, because an unknown contract reason must be left out,
not guessed. The lookup does not change scheduling or the off-path stop reports.

**Bounds.** A target retires once its last confirmed cache lifetime ends (`cacheExpiresAt`: its capture plus its TTL, moved on by each successful warm), checked on every `track` and `tick` and again before each send, whatever the window, sustain or a pending retry say: replaying a history whose cache has expired rebuilds a cold cache instead of keeping a warm one alive, and with large histories that is a real cost, not a heartbeat (library decision, from anthropic-auth's native keeper). A failed warm backs off, and a retry is sent only while the lifetime lasts. Default transient retries leave slack before the last safe start, and a valid `Retry-After` on a 429 is a lower bound even when it leaves no time to retry. Explicit cold prewarming (sending a source body whose cache is not known to be live) is a separate operation the manager does not offer; a plugin that wants one sends it from its own code. The window gates capture and warming; targets captured inside it survive outside it until their lifetime ends, and warm when it reopens if they are still alive. A target idle past its bound (the profile's `maxIdleMs`, else `maxSubagentIdleMs` or `maxIdleWarmMs`) is pruned on every `track` and `tick`, including while it is backing off. `sustain` exempts main sessions from that idle pruning only: the lifetime, subagents, the window, the count and byte caps and warm caps still apply. The count and byte caps evict the target touched least recently, where a warm counts as a touch; an oversized body is refused and retires any previous capture for that session with `evicted`, without evicting other sessions for space. Library decision: byte caps count UTF-8 bytes.

**Differs from openai-auth.** Header capture (`buildKeepwarmCapture`), the replay body (`buildKeepwarmBody`), `ttlForModel` and the gpt-5.6 subagent policy (two warms, 75-minute idle bound), token resolution (`getMainToken`, `refreshFallback`, `onAuthFailure`), the account-id header and JSON/SSE usage parsing stay in the plugin as adapter members and a profile. `track` takes an object and reports why it skipped; `route` is gone from targets; log payloads no longer add the pid. Byte caps count UTF-8 bytes rather than string length. A tick queues due targets in insertion order; periodic, plan and retry wakes need not wait for unrelated sends. At most four warms can be in flight, and queued targets are checked again when a slot opens. Openai-auth ran backed-off-and-expired targets first. A failed warm also counts consecutive failures. openai-auth retried a failed warm after its backoff even when the cache had expired meanwhile, and kept a failing target until its idle bound; the manager retires it at the end of its cache lifetime instead. The active-account check is new; openai-auth always warmed the captured account.

**Differs from anthropic-auth.** The manager reads no storage: the plugin calls `track` only when keep-warm is enabled and the hybrid cache mode is on, and passes `getWindow` (no window is its `always`). Its 60-minute TTL and 5-minute lead are `ttlMs` and `leadMs`. As in anthropic-auth, a target is dropped when its confirmed cache lifetime ends without a successful warm, so a failed warm is never followed by a replay into an expired cache; it is not dropped at the end of a window period while its lifetime lasts. An unbuildable body backs off instead of deleting the target (an adapter that wants deletion calls `remove` before throwing). `prewarmNow`, `trackedOAuthRoute`, `onTrackedSessionsChanged` and the per-attempt hooks are not carried: `status()` and the adapter cover them. A plugin that dumps warm requests does so from its adapter's `send`, with `./dump`.

### ./dump

Request-body dumps for cache debugging, from openai-auth's `packages/opencode/src/dump.ts` (b7ceb56) with anthropic-auth's choice of the newest earlier dump on disk as the diff baseline (`packages/core/src/dump.ts`, 77e4c900).

**The plugin supplies** `createDumper({ dir, enabled? = false, pid? = process.pid, now? = Date.now, logger?, secretKeys?, secretPatterns?, schemaKeys? = ['tools'], summarize? })`. `dir` may be a function read on every dump. `secretKeys` are key names redacted wherever they appear (compared lower-cased without `-` and `_`) on top of the common credential set (`authorization`, `x-api-key`, `cookie`, `set-cookie`, any `*apikey*`, `*secret`, `*password`, `*token`); openai-auth passes `chatgpt-account-id`. `secretPatterns` add value patterns to the common token patterns. `schemaKeys` name keys, at any depth of the body, whose values are declarations: their strings are scrubbed but their key names are never redacted, so a tool parameter named `api_key` keeps its schema. `summarize(redactedBody)` is the provider's body summary, stored as metadata `body`.

**It gets** `{ isEnabled(), setEnabled(enabled), dump(input) }` and `diffDumpBodies(previous, current)`. `dump({ session?, channel, phase?, bodyText, accountId?, url?, method?, headers?, status?, error?, meta? })` writes `<id>.body.json` (the redacted body; the original bytes when nothing was redacted), `<id>.meta.json` and `<id>.request.json` (url, method, account and headers, redacted), each 0600 and created exclusively, in a directory created or tightened to 0700, and returns `{ id, files }`, or undefined when dumps are off or the write failed (logged, never thrown). The id is `<ISO time>-<pid>-<6-digit counter>-<session>-<channel>[-<phase>]`; the pid keeps processes sharing a directory apart. A dump is diffed against the previous dump of the same session and channel; phases share the baseline. The baseline is the last body in memory, else the newest earlier dump on disk whose metadata `baselineKey` (sha256 of channel and session) matches, so it survives a restart and is cleared with the directory; it is never stored anywhere else. The diff runs on the redacted text, so its offsets index the body file.

**Differs from openai-auth.** `transport` becomes `channel`. The mask is the common `***REDACTED***`, not `[redacted]`. Bodies that are not JSON are string-scrubbed instead of written raw. The disk baseline is matched by `baselineKey`, so dumps written before adoption (which have none) are not used as baselines; it is looked up whenever the memory baseline is missing, including after eviction from the 100-key memory, instead of once per key per process. The counter has six digits. Its `bodySummary` (which reads OpenAI Responses fields), `dumpDiagnostic`, `DUMP_SESSION_HEADER` and reading the settings stay in the plugin.

**Operational options (added in 0.4.0; each defaults to the earlier behaviour).** `maxBytes` (default 0, no cap) holds the dump artifacts in the directory to a byte cap: after a successful dump, at most once per `sweepIntervalMs` (default five minutes, and on a dumper's first dump), a background sweep evicts whole dumps (body, metadata, request and response files together, grouped by id), oldest first by each group's newest mtime, until the total fits. Dumps younger than `sweepMinAgeMs` (default one minute) and the dump just written are kept; response staging files older than `partialStaleMs` (default ten minutes) are removed even under the cap. Only names a dumper writes (`<ISO>-<pid>-<counter of six or more digits>-<segments>.(body|meta|request|response).json` and their `.<24 hex>.partial` staging files) are counted or removed, so a directory the user chose may hold other files; a symlinked directory is refused. `dumper.sweep(protectedPaths?)` applies the cap now, and `sweepDumpDirectory({ dir, maxBytes, protectedPaths?, now?, minAgeMs?, partialStaleMs?, logger? })` is the same sweep for any directory. `cleanupFailedDumps` (default false) removes the files a failed dump did write once all its writes have settled, so no half group is left; a file whose exclusive create failed with EEXIST belongs to another writer and is left. `dumper.dumpResponse(dump, { status?, requestId?, usage?, complete? = true, fields? })` writes the dump's `<id>.response.json` (path in `DumpResult.responseFile`), redacted like the request, 0600, through an exclusively created staging file renamed into place, replacing any earlier artifact so a stream can record its opening and then its final usage; it does nothing for an undefined dump and returns the path, or undefined after a logged failure. The plugin passes evidence about the response, never its content.

**Differs from anthropic-auth.** Bodies, request headers and metadata are redacted; files are 0600 in a 0700 directory; names carry the pid. The byte cap, grouped eviction, stale-partial reclaim and response artifacts are ported (`packages/core/src/dump.ts` at 77e4c900, with its test titles), with these differences: the cap and its timings are options instead of `OPENCODE_ANTHROPIC_AUTH_DUMP_MAX_BYTES` and constants, and default off instead of 512 MiB (anthropic-auth passes `maxBytes: 512 * 1024 * 1024`); there is no environment-configured directory, so the guard that refuses a directory other than the configured one (its test "refuses a directory that is not configured for dumps") is not carried: a dumper sweeps only its own directory and a direct `sweepDumpDirectory` caller names it; the response artifact's fields are generic (`requestId` for `message_id`, `complete` for `stream_complete`, provider fields such as `model`, `diagnostics` and `stop_reason` under `fields`) and redacted; body, metadata and request files are created exclusively in place rather than through staging files, which is why failed-group cleanup exists. The relay payload file and the `/claude-dump` command stay in the plugin. Its `direct`/`http`/`websocket` transports and `cachekeep`/`start` tags map to channel and phase; the ported tests' "failed request dumps" case fails a write by stubbing it rather than by a read-only directory, because the dumper tightens its directory to 0700 first.
### ./auth-menu

The `opencode auth login` account menu. Three layers, each usable alone: the menu runtime, the OpenCode v1 `authorize` contract around it, and the account actions over a `/store` pool. Nothing here reads the environment, a host path or the host's login slot; the terminal, the store, the login and every provider detail come in as parameters.

| export | parameters | returns |
| --- | --- | --- |
| `runMenu(options)` | `{ title, subtitle?, status?: string[], actions: MenuAction[], terminal? }`; `MenuAction` is `{ id, label, hint?, destructive?, confirm?, run(context) }` | `{status:'ran'\|'declined'\|'failed', action}`, `{status:'cancelled'}` or `{status:'not-interactive'}` |
| `menuContext(terminal)` | a `MenuTerminal` | `{ terminal, interactive, print, confirm, select }`, what an action is handed |
| `select(terminal, items, options)`, `confirm(terminal, message, defaultYes?)` | items `{ label, value, color?, hint? }`; options `{ message, subtitle?, lines?, clearScreen? }` | the chosen value or `null`; `confirm` a boolean |
| `processTerminal()`, `isInteractive(terminal)`, `printLine(terminal, line)` | — | the process's stdin/stdout/signals; whether keys can be read |
| `menuCompletedResult()` | — | `{url:'', instructions:'', method:'auto', callback: async () => ({type:'failed'})}` |
| `isCliAuthorize(inputs)`, `menuAuthorize({ hasCredential, openMenu, login })` | `authorize`'s `inputs` | an `authorize(inputs?)` |
| `runAccountMenu(options)`, `accountMenuActions(options)` | `AccountMenuOptions` below | a `MenuOutcome`; the actions for the current mode |
| `addAccountAction`, `reauthenticateAction`, `removeAccountAction`, `toggleAccountAction`, `listAccountsAction`, `checkQuotasAction`, `deleteAllAction` | `AccountMenuOptions` | one `MenuAction` each, for a plugin composing its own list |
| `doctorAction({ checks, title?, label? })`, `runDoctorChecks(checks)`, `applyChosenRepairs(context, report)`, `formatDoctorReport(title, report)` | `DoctorCheck` is `{ id, run() → DoctorFinding[] }`; `DoctorFinding` is `{ code, message, accountId?, repair?: { label, apply() } }` | a `MenuAction`; `{findings}`; `{applied, declined, failed}`; lines |
| `runMenuLogin(login, context)`, `openBrowserForMenu(url, platform?, exec?)` | `MenuLogin` below | the login's `LoginAccount`; whether a browser opened |
| `poolHasCredential(store)`, `quotaLines(row, now?)`, `MENU_DISABLE_REASON`, `DOCTOR_CHECK_FAILED`, `ANSI`, `parseKeys`, `parseKey`, `stripAnsi`, `truncateAnsi` | — | helpers; `parseKeys` (0.11.0) splits one terminal read into its keys in order, and `parseKey` returns the first of them |

**What a plugin supplies.** `AccountMenuOptions` is `{ title, store, terminal?, login?, newAccountId?, protect?, extraLocks?, pollQuota?, doctor?, custody?, status?, extraActions?, disableReason?, now? }` (`now`, 0.13.0: the clock quota resets and reading ages are measured from, default `Date.now`). `login` is `MenuLogin { begin({headless, signal?}) → {url, instructions, completion: Promise<LoginAccount>}, openBrowser?(url) }`, where `LoginAccount` is `{ credential, identity?, label?, id? }`: the provider's browser and device-code flows, its URLs and token parsing all stay in the plugin. `protect` is the store's `remove` predicate and is passed to every removal the menu makes, delete-all included. `pollQuota(row)` returns an observation for the store's quota codec (a `/quota` `QuotaObservation` when the store was opened with `quotaCodec`). `doctor` is the plugin's checks; each repair is the plugin's own write. `custody()` says whether accounts come from a vault. Around the menu, the plugin builds its OAuth method's `authorize` with `menuAuthorize`, supplying `hasCredential` (see the rule below), `openMenu` (usually `runAccountMenu`) and its normal `login`.

**What it gets.** A full-screen menu drawn with first-party code (ported from openai-auth's `auth/ui/{ansi,select,confirm}.ts`, no prompt library): arrow keys, Enter, Escape (a lone Escape byte after 50 ms, so a split arrow sequence is not read as cancel) and Ctrl-C. Since 0.11.0, several keys arriving in one terminal read (a fast typist, a paste, a scripted terminal) are each handled in order, and an escape sequence cut off at the end of a read is ignored rather than read as a key. `KeyAction` gained `'left'`, `'right'` and `'char'` (any printable character), so code that narrows it exhaustively must handle them; raw mode and the cursor are restored on every exit. The heading shows the plugin's status lines and up to eight account lines. Local mode lists Add account and Re-authenticate (only with a `login`), Remove account, Enable or disable account, Check quotas, Auth doctor (only with checks), the plugin's extra actions, then Delete all accounts in red. Custody mode lists List accounts, Enable or disable account, Check quotas, the doctor and the extras: nothing that adds, signs in or removes, since those happen in the vault. Check quotas and the doctor stay under custody: neither changes which accounts exist or what they sign in with, so neither competes with the vault, and both still help an operator see why an account is not being used.

**Decisions.**

- *Single shot.* The menu runs one action and returns, as openai-auth's does; the operator reruns `opencode auth login` for another.
- *The failed callback.* OpenCode v1's `AuthOAuthResult` has no top-level "done, store nothing": every result ends in a callback whose success the host files as the provider's credential. After any menu action the plugin returns `menuCompletedResult()`, whose callback fails, so the host stores nothing and the operator sees `Failed to authorize` (openai-auth's capture `docs/baselines/opencode-auth-menu.v1.18.30.txt`, OpenCode 1.18.30). The library declares its own types matching the host's result shape, so it does not import `@opencode-ai/plugin`.
- *When the menu opens.* `menuAuthorize` never calls `hasCredential` on the TUI path (no `inputs`), so the TUI signs in as before. On the CLI path, the plugin's `hasCredential` must answer "a real credential exists" (the host's slot or a stored credential, `poolHasCredential` for the second half), never "the roster is non-empty": the signed-in account is usually the only one and may not be a roster row, and a roster check hid the menu from the operator adding their first extra account.
- *No TTY.* `runMenu` prints the title, status and actions as a plain list, says nothing was changed, and returns `not-interactive` without reading a key. `confirm` answers no without a TTY, so nothing destructive runs unconfirmed. openai-auth's selector threw instead; antigravity-auth's CLI fell back to a readline prompt.
- *Destructive actions.* A `destructive` action is drawn red and runs only after an explicit yes ("No" is listed first). Remove confirms by account name after the account is picked. Delete all removes row by row through `store.remove` with the plugin's `protect`, reporting what was deleted and what was kept and why; a protected id stays with its files untouched.
- *Re-authenticate.* Replaces the chosen row's credential through `store.replace`, keeping the row's identity when the login reports none, and refuses (writing nothing) when the login reports a different identity from the row's: replacing would silently turn the row into another account.
- *Check quotas.* Polls each valid row with a credential once, in roster order, records each observation through `store.recordQuota` with the row's epoch and identity (so a reading cannot land on a credential replaced meanwhile), then prints every row's windows from the stored map through `projectQuota` and `quotaTextParts`, one line per window in the shared wording (`5h 58% left, resets 2h`; was `primary: 58% left, resets <ISO time>` before 0.13.0). A failed poll is printed beside the row; the others still run.
- *Doctor.* Checks only read; findings are printed, then each available repair is asked about in turn and only the ones answered yes are applied. A check that throws becomes a `doctor-check-failed` finding instead of hiding the rest. openai-auth's separate Auth doctor and Apply repairs entries become this one entry.
- *Single-item lists are shown.* openai-auth's selector returned a one-item list's value without drawing it; this one draws it, so a menu or account picker with one entry still asks.
- *Errors.* An action that throws is printed (`<label> failed: <message>`) and reported as `failed`; the menu never throws past the plugin's `authorize`, which still owes the host its result.

**Differences from each plugin's current behaviour.**

- *openai-auth* (`packages/opencode/src/auth/{methods,doctor}.ts`, `auth/ui/*`): its six entries (Add account, Auth current, Check quotas, Auth doctor, Apply repairs, Delete all accounts) become the list above. Auth current (writing OpenCode's main slot) has no library action: the slot becomes a placeholder under the agreed design; a plugin that still needs it passes it in `extraActions`. Its legacy (non-pool) branches, its three repairs (copy the stored main credential back into the host slot, drop state-file ids missing from the roster, clear an armed refresh backoff) and its usage-endpoint quota poll stay in the plugin, passed in as doctor checks and `pollQuota`. Its delete-all keeps `main` by name; with the library, `main` stays because the plugin's `protect` names it. Its quota check printed `quota refreshed`; the library prints each window.
- *antigravity-auth* (`packages/opencode/src/plugin/ui/auth-menu.ts`, `cli.ts`): its account rows with a per-account detail menu, Switch to this account, Verify account(s), Restore fingerprint, Configure models and Repair auth are provider extras for `extraActions`; its readline non-TTY fallback is replaced by the plain list; its quota bars and badges are not reproduced (the library prints remaining percent and reset per window).
- *anthropic-auth*: has no auth-login menu; its `authorize('max'\|'console')` methods keep their flows and may adopt `menuAuthorize` to gain one.

**Tests not carried.** From openai-auth `packages/opencode/src/tests/auth-menu.test.ts`: `keeps the three auth entries and their rendered login results byte-identical`, `renders exactly the six approved actions`, `Auth current changes only the OpenCode main credential`, `Check quotas bypasses an armed backoff and performs one fetch per account`, `Check quotas serves a custody fallback through the injected vault resolver`, `Auth doctor leaves both store files byte-unchanged` and `Apply repairs performs only the three declared mutations` test openai-auth's own entries, host slot and repairs, so they remain in openai-auth; `the recorded auth-login capture still says every action reports a failed login` reads a capture file kept in openai-auth and stays there. All of `auth-doctor.test.ts` tests openai-auth's own doctor checks and remains in openai-auth. antigravity-auth's `auth-menu.test.ts` and `auth-menu.actions.test.ts` test its formatters and detail menu, which stay in that plugin.
### ./commands

One slash command per plugin (`/openai`, `/claude`, `/antigravity`) opening one menu, drawn by OpenCode's TUI from a payload sent over the loopback RPC and by Pi with its extension UI. The per-feature commands (`/openai-account`, `/openai-quota`, `/openai-routing`, `/openai-killswitch`, `/openai-cachekeep`, `/openai-dump`, `/openai-logging`, `/openai-reset`; `/claude-account`, `/claude-quota`, `/claude-routing`, `/claude-killswitch`, `/claude-cache`, `/claude-cachekeep`, `/claude-dump`, `/claude-logging`, `/claude-fast`, `/claude-prime`, `/claude-start`; `/antigravity-account`, `/antigravity-quota`, `/antigravity-routing`, `/antigravity-killswitch`, `/antigravity-dump`, `/antigravity-logging`, `/gemini-dump`) are removed at adoption, not kept as aliases; what they did becomes a section or an action of the one menu.

Runtime exports: `createCommandMenu(options)`, `runPiCommandMenu(menu, ui, {sessionId?}?)`, `parseApplyRequest(value)`, `SECTION_SLOTS`, `DEFAULT_IRREVERSIBLE_CONFIRMATION`, `MENU_DISABLED_REASON`, `CommandError`, `projectFailure(error)`, `ACTION_FAILED`, `createTextRedactor(redaction?)`. Type exports: the menu model (`CommandMenuModel`, `MenuSection`, `MenuItem`, `MenuAction`, `MenuKnob`, `MenuChoice`, `MenuConfirmation`, `MenuAccount`, `KnobValue`, `KnobValues`, `SectionSlot`), the wire types (`CommandDialogPayload`, `CommandApplyRequest`, `CommandApplyResult`), the definitions a plugin writes (`PluginSection`, `PluginExtraSection`, `SectionContent`, `ItemDefinition`, `ActionDefinition`, `ActionInput`, `ActionOutcome`), the per-section options (`AccountsSectionOptions`, `QuotaSectionOptions`, `RoutingSectionOptions`, `LimitsSectionOptions`, `LoginOutcome`, `VaultRoutingOrder`), `CommandMenu`, `CommandMenuOptions`, `CommandInvocation`, `NotifyKind`, `PiMenuUi`, `PiMenuOptions`, `SeamLogger`, `ProjectedFailure`, `TextRedactor`.

**Model.** Sections, in one fixed order everywhere: Accounts, Quota, Routing, Limits (built in), then Cache and Diagnostics (plugin slots, shown only when supplied), then provider extras in the order given. A section has read-only `lines`, `items` and section-level `actions`; an item has a `label`, an optional `detail`, an optional `group` and `status` (0.13.0), the projected `account` (built-in sections only) and `actions`. An action has an `id`, a `label`, an optional `description` and `group` (0.13.0), typed inputs (`choice`, `toggle`, `number`, `text`; `number` and `text` may be left empty, which the action receives as `null`) and an optional confirmation `{message, irreversible}`. An irreversible action always carries one: the `ActionDefinition` type requires `confirm` with `irreversible: true`, and a definition that names none (plain JS) gets `DEFAULT_IRREVERSIBLE_CONFIRMATION`. `apply` refuses an action that carries a confirmation unless the request says `confirmed: true` (`{ok:false, needsConfirmation:true}`), so both renderers confirm before applying; Pi confirms with `ui.confirm`.

**Rendering contract (0.13.0).** Every renderer (the plugins' OpenCode dialogs, `runPiCommandMenu`) draws a section the same way:

- Every option a renderer shows can be selected and does something: an item with at least one action, or a section-level action. Text that does nothing is never an option; it is a group header or a line.
- `lines` are read-only text. On OpenCode they are drawn as header text (a `category`) above the first group; on Pi they are part of the select title. A line is a short summary (at most about 32 characters, real plurals, no `(s)`, no trailing period), a problem message, or a note about a row that cannot be acted on (Quota's `acct-b (disabled): 5h 1% left`).
- The options are the items, then the section-level actions. When an option's `group` differs from the previous one's, a header naming the group is drawn first; a header is never selectable. On OpenCode 1 a header is the `TuiDialogSelectOption` `category`.
- `disabled` is not used: OpenCode's `DialogSelect` drops `disabled` options from the list altogether (`packages/tui/src/ui/dialog-select.tsx`, `props.options.filter((x) => x.disabled !== true)`), so a disabled row would vanish rather than show as text. The built-in sections never emit an item without actions; a plugin section should not either, and a renderer that meets one writes it as header text (OpenCode) or title text (Pi), never as an option.
- `status` is a short value drawn right-aligned beside the label (OpenCode `footer`); an item's `detail` and an action's `description` are the secondary text (OpenCode `description`).
- Pi's `select` cannot put text between options, so `runPiCommandMenu` writes the lines, then each group header with its action-less rows (one line each, `label · status`), into the select title; the options are only the rows that do something, labelled `label · status`, and a closing `Back`. The header of a group whose rows are all selectable is therefore not shown on Pi, which is why Limits also keeps its `Killswitch off` line.

**What a plugin supplies.** `createCommandMenu({command, title, store?, replace?, extraLocks?, settings?, accounts?, quota?, routing?, limits?, cache?, diagnostics?, extras?, logger?, redaction?, now?})`:

- `store`: its `PoolStore`; `extraLocks`: its legacy locks, passed to every store write the menu makes. Required unless `replace` supplies all four store sections.
- `settings` (since 0.45.0, optional): a `BuiltinSettingsPort` `{ read(): Promise<PoolSettings>, update(mutator: SettingsMutator): Promise<void> }`. The Routing and Limits sections then read and write their settings (`routing.mode`, `routing.maxSameAccountWait`, `killswitch.enabled`, `killswitch.accounts`) through it instead of `store.readSettings` and `store.updateSettings`. The view stays in the store's settings shape, so a plugin that moved to `./settings` translates it to and from its own settings in the port, with the host context its edits need. A refusal the port throws shows as the action's failure. Omitted: the store's own settings, as before.
- `replace` (since 0.11.6): `{accounts?, quota?, routing?, limits?}`, each a `PluginSection` that takes the built-in section's place, keeping its slot id, slot and the fixed order. For a plugin whose accounts are not pool rows (a single host login, or rows it must not expose by id): it builds its own items, with ids of its choosing, and actions. Slots not replaced are still built from `store`. `createCommandMenu` throws when a built-in slot has no store, or when a replaced slot also gets its built-in options. Type export: `StoreSectionSlot`.
- `accounts.login {label?, knobs?, run(values, invocation) → LoginOutcome}`: `{status:'ready', account}` adds now; `{status:'pending', message, completion}` shows `message` (the login URL or device code) and adds the account when `completion` resolves, reporting through the invocation that asked; `{status:'cancelled', message?}`. Without it, Accounts has no add action. `accounts.protect` is passed to `store.remove` (the plugin's reserved ids and pending-operation records). `accounts.describeIdentity(row)` chooses what is shown as the identity (defaults to the recorded identity).
- `quota.check(ids, invocation)`: the plugin's "check now" poll; without it the menu calls `store.requestReading` for each id and awaits `store.pullsSettled()`. `quota.scope` picks the projection scope (default `all`).
- `routing.orderedVariants`: further `routing.mode` values offered between `ordered` and `sticky-balanced` (openai-auth: `main-first`, `fallback-first`); `routing.formerMainId` for the "tried in order" line.
- `routing.sameAccountWait: true` (opt-in): adds "Longest wait on the same account" to the Routing section, with exactly "Don't wait", "15 minutes" and "Until the cache expires". The current choice is selected; absent or invalid settings read as `15`. It persists `routing.maxSameAccountWait` as number `0`, number `15` or string `'max'` through `store.updateSettings` with the plugin's `extraLocks`, and round-trips through the Pi renderer. Omitting the option leaves the menu unchanged. Showing the row alone does not enable holds: the adapter must supply the setting to the selected [limits axes](#limits).
- `routing.vaultOrder` (0.25.0): `() → VaultRoutingOrder | undefined` (sync or async), called on every build. While the plugin routes through vault accounts it returns `{ rows, reorder(ids, options?) }`: `rows` is every vault roster row in row order as `{ id, label }` (`id` the route id, `label` the name the plugin's menu shows for that account), and `reorder` takes route ids and sets a new order. Route ids (`vault:chatgpt:openai~ffdbede18a`) are long and opaque, so the section works in labels where it can and accepts route ids where it must: it shows `Vault account order: work, personal, …` instead of `Roster order:`, and its "Set order" input (`Vault accounts, first to last, separated by commas`) starts with the labels in order. Entries are separated by commas or line breaks, not spaces, since a label may contain spaces; each entry may be a label or a route id, and must name exactly one row (an exact match of either). The menu maps the entries to route ids before calling `reorder` and passes the shown route id order as `options.expectedOrder`; the pool roster is not touched. An account's input default is its route id instead of its label when the label would not name it alone (two accounts share the label, or the label contains a comma or line break), so the default always applies as is. Invalid orders write nothing and use the code `vault-invalid-order`; each quotes only the entry the user typed: `"<entry>" is not a vault account.` (matches no row), `"<entry>" matches more than one vault account; enter those accounts by route id.` (two accounts share that label), `"<entry>" names an account already in the order.` (the same account twice, by label or id). A left-out account is refused by the roster, `the order leaves out N roster route ids`, which counts without naming. A writer's `conflict` outcome refreshes the menu with the code `changed`. Other exceptions show a generic `action-failed` unless they are a `CommandError` or a pool operation error. A changed order reads `Order set to <labels>.`; an order already in place reads `The order is unchanged.` and writes nothing. In local mode it returns undefined and the section shows and sets the pool roster as before. Wiring: a plugin with a `ClaustrumConsumer` returns `{ rows: consumer.snapshot()?.rows.map((row) => ({ id: row.routeId, label: row.label })) ?? [], reorder: (ids, options) => consumer.reorder(ids, options) }` when `isCustodyActive()` holds. `VaultRosterRow.label` is the `mapAccount` label, defaulting to the trailing segment of `oauth:<provider>:<label>`, then the email, then the credential id; a plugin whose menu names vault accounts by email passes `row.email ?? row.label` instead. A plugin that keeps its own roster with `ClaustrumScopedCustody` builds the rows from `readVaultRoster(rosterPath)` the same way, calls `reorderVaultRoster(rosterPath, ids, options)` and then updates its own in-memory roster. Without `vaultOrder`, "Set order" in vault mode still orders the pool roster, which routing does not use there. Type export: `VaultRoutingOrder`.
- `limits.labels`: the window labels floors can be set for (defaults to the labels in the pool's quota readings, else `primary`).
- `cache`, `diagnostics`: `{title, build(invocation) → SectionContent}`; `extras`: the same with an `id` (not one of the fixed ids). A section whose `build` throws shows "This section could not be loaded." and the rest of the menu still opens.
- `logger`: receives the seam's warnings and failed actions (defaults to the library logger's `commands` channel).
- `redaction`: the logger's `RedactionOptions`; its `extraValuePatterns` name the provider's key shapes (an arbitrary key format is not recognisable otherwise). Every string leaving the menu goes through them.
- To show a failure's own words, an action throws `new CommandError(code, message)` (`code` lowercase letters, digits and dashes) or returns `{ok: false, text, code?}`; the text is still redacted.
- To show a public handle that looks like a secret (a vault enrollment request id the user must type into `ck auth enroll approve --request-id <id>`), an action returns `{ok, text, publicValues: [id]}`, and a section's content may carry `publicValues` for every string the section shows. A listed value is spared only by the 32-or-more-hex-digit rule, and only when it is one whole hex run: a value of exactly 64 hex digits (the request-secret shape) or one any other rule masks on its own (bearer, `sk-`, JWT, `ckh_`, secret-named field, the plugin's `extraValuePatterns`) stays masked, and every other rule still applies to it in the text. The list is never projected into a payload or logged; without it the redacted text is unchanged.

**What it gets.** Since 0.13.0 the built-in sections use groups. Accounts: summary `3 accounts, 2 enabled`; the roster in order under `Accounts`, each with `enabled`, `disabled` or `invalid` as its status and type, identity and disabled reason as its detail (the quota summary moved to Quota); then `Actions` with add (through the plugin's login), remove (irreversible, `store.remove` with `protect`), enable, disable (reason `MENU_DISABLED_REASON`), and move to a position (`store.reorder`). Quota: no summary line (the `Scope:` line is gone; a scoped menu's header reads `Accounts · <scope>`); each account under `Accounts`, with `formatQuota`'s compact form as its status and its full form as its detail (the per-window `facts` with `% used` are gone), each with a "Check this account" action that polls just that account (through `quota.check([id])`, or `store.requestReading(id)` and `pullsSettled()`); then `Actions` with "Check now", which checks every candidate account (its former account-choice input is gone: the per-row action replaces it). An account that is not a candidate (disabled, invalid, without a credential) cannot be checked, so it is not a row: it is a line, `<name> (<reason>): <compact quota>`. Routing: summary `Mode: <mode>` and the roster order as lines; under `Actions`, the mode as a choice over `ordered`, the plugin's variants and `sticky-balanced`, written to `routing.mode`; and the roster order as an editable list (`store.reorder`). Limits: summary `Killswitch off` (or `on`); the accounts under `Floors · killswitch off`, each with its floors as status (`5h ≥10%`, or `no floors`); then `Actions` with the killswitch on/off (`killswitch.enabled`), whose description explains it. Floors are the minimum % left per window label, shown under the window's name (`Minimum % left for 5h`), under `killswitch.accounts.<id>.<label>` (an empty input clears a floor; an account left with no floors loses its entry). Every settings write goes through `store.updateSettings` with the plugin's `extraLocks`.

**Migration for plugin sidebars and dialogs (0.13.0).** A plugin's own quota text (openai-auth's `QuotaRow` and `formatResetIn` in `packages/opencode/src/tui.tsx`, its Pi `commands.ts` window details, and each plugin's sidebar rows) should call `formatQuota(projectQuota(row.quota, scope), { now, form: 'compact' })` for a row or `quotaTextParts` for one line per window, instead of formatting windows itself, so a sidebar reads exactly like the dialog. A plugin's own sections and summaries follow the rendering contract above: a short summary line (`3 accounts can route`, `2 set aside`), never an explanation drawn as a row; explanations go in an action's `description`. A drawer maps a section to `TuiDialogSelectOption`s by emitting each row with `category: row.group`, `footer: row.status`, `description: row.detail ?? action.description` and draws `lines` as header text above the first group; it never sets `disabled`, which would hide the option.

**Wiring.** OpenCode: on the slash command, `menu.open({sessionId, notify})` and send the `CommandDialogPayload` to the TUI; on the TUI's apply RPC, `parseApplyRequest(body)` and `menu.apply(request, {sessionId: request.sessionId, notify})`, and send back the `CommandApplyResult` (its `menu` is the refreshed model, so the drawer redraws from it). The drawer is plugin code; the payload carries everything a generic drawer needs (titles, lines, items, typed inputs with current values, confirmations), so it no longer needs per-command dialogs. Pi: `runPiCommandMenu(menu, ctx.ui, {sessionId})` from the command handler.

**The seam.** `open` and `apply` are the only producers of payloads, and both go through one function: every part is projected field by field (an account is `{id, label, enabled, type, identity}` and nothing else), then the whole payload is scrubbed of credential-shaped property names (case, `-` and `_` ignored: names ending in `token`, `key` or `secret`, and `access`, `refresh`, `apiKey`, `password`, `authHeader`, `credential`, `credentials`), and each drop is warned with the field paths, never the values. The section and action bodies stay in the process. A plugin's `facts` (free name/value display pairs on a section or item) are the one place plugin data passes through unprojected, so they are where the scrub matters.

Projecting declared fields does not make their values safe, so every string value in the payload (labels, lines, facts, knob defaults, result text) then passes through the logger's redactor (bearer tokens, `sk-` keys, JWTs, vault host tokens) plus two seam patterns (a value assigned to a secret-named field such as `client_secret=` or `"requestSecret":`, and a run of 32 or more hex digits, the shape of a minted enrollment request secret, unless the outcome or section names that exact run in `publicValues`) and the plugin's `redaction.extraValuePatterns`; each masked value is warned by path (`secret-shaped text masked in a command payload`). A `masked` text knob's current value is never sent (the action still receives it when the input is left alone). Notifications sent through the invocation, including a late login's, go through the same redactor.

**Failures (library decision).** A failed apply carries a stable `code` beside its `text`. The menu's own: `unavailable`, `needs-confirmation`, `invalid-input`; an `ActionOutcome` with `ok: false` is `refused` unless it names a code. An action that throws never shows its exception text, which can quote a request, a response or a credential: a `CommandError` shows its code and message; a store `PoolOperationError` is `pool-<kind>` with the store's own message for kinds whose message the store composes from ids and the plugin's `protect` reason (`unknown-row`, `row-protected`, `invalid-order` and the like), else a generic line; anything else is `action-failed`, `That action failed.`. The raw text goes, redacted, only to `logger` (`command menu action failed`, with the code). When a pending login's `completion` rejects after the apply has returned, the invocation is notified `Adding the account failed: <projected message>`.

**Per-invocation context.** `open` and `apply` copy the `{sessionId, notify}` they are given before their first await, and work an invocation leaves running (a pending login) reports through that copy. A host can therefore reuse one context object across sessions without one session's feedback reaching another; the menu keeps no state between invocations.

Differences from each plugin's current behaviour:

- openai-auth: one dialog instead of eight; `/openai-reset` becomes a provider extra, `/openai-cachekeep` the Cache section, `/openai-dump` and `/openai-logging` the Diagnostics section, all supplied by the plugin. The payload is the generic model, not `{command, text, knobs}`, so `command-dialogs.tsx` is replaced by one generic drawer. `routing.mode` gains `ordered` (written explicitly when chosen; openai-auth's legacy readers do not know the value and route `main-first` for it, as they do for an absent mode; see the `routing.mode default` limit below). The killswitch's `main` thresholds have no menu entry: the main account is a pool row like any other under `killswitch.accounts`. `buildDialogPayload`'s scrub is kept and widened from `*token` to `*token`, `*key` and `*secret`.
- anthropic-auth: the same sections replace eleven OpenCode commands and nine Pi commands; `/claude-cache`, `/claude-fast`, `/claude-prime` and `/claude-start` become Cache or provider-extra entries. On Pi the menu is now interactive (`select`, `confirm`, `input`) where the commands took arguments and answered with `notify`.
- antigravity-auth: the same sections replace its seven OpenCode commands; `/gemini-dump` is not kept. Its Pi package registers no command today; adopting gives it the one command.
### ./claustrum

(0.9.5) Setup writes accept group-writable ancestors without a sticky bit only when owned by the process's effective user and group and local `/etc/passwd` and `/etc/group` records show that the user exists, the group exists, no other named group member belongs to it and no other user has it as their primary group (files read lazily once per check, unreadable or malformed records refuse); world-writable ancestors still require the sticky bit, while request reads reject symlinks and require regular files owned by the effective user with owner-only permissions, without ancestor or account-file I/O.

(0.9.5) The approved token is written by `@cortexkit/claustrum-client`'s own writer, which applies the same private-group rule from 0.6.1 (0.6.2 also decodes inventory rows from vault daemons that predate `provider_ids`), so the client floor is `>=0.6.2`: with an older client, Connect on a default Ubuntu or Fedora account (umask 0002, `~/.config` mode 0775) stops after the pending request, at the token write. That writer reads the real `/etc/passwd` and `/etc/group`, so the end-to-end Connect test runs only where the user's real group is private and is declared skipped elsewhere (macOS, CI runners in shared groups).

The `/claustrum` subpath lets a plugin enroll with a credential vault and use the vault's scoped credentials for account discovery and authorization. It was adapted from anthropic-auth's enrollment, scoped-client, roster and runtime modules and their tests; openai-auth's handle-based custody was not carried over. It needs the optional peers `@cortexkit/claustrum-client` (>= 0.6.2) and `@cortexkit/subc-client` (`^0.16.0 || ^0.22.0`) together: both are imported statically when `/claustrum` or `/setup` loads. claustrum-client 0.6.2 through 0.10 depend on subc-client 0.16.x and 0.11 onward on 0.22.x, so installing it brings the matching line. A plugin that moves to claustrum-client 0.12 (for the vault watch below) must move its own `@cortexkit/subc-client` to 0.22 in the same change, so its bundle keeps one shared external copy. common-auth uses only `SubcClient.connect`, `routeOpen`, `request`, `subscribe` and `close` and the `SocketClosedError`, `SocketTimeoutError` and `SubcCallError` classes, which have the same shape in both lines. The floor job (`check:claustrum-floor`) runs claustrum-client 0.6.2 with subc-client 0.16.1, checks that exactly one subc-client copy loads, and runs the full Claustrum suite there, which covers the polling fallback of a client without `watchScoped`. A plugin that bundles common-auth declares both as externals, never inlined, so the vault client and the insula transport share one subc-client; a lazy import would only move a missing peer to first use and make the bundler emit a separate chunk. A consumer that never imports `/claustrum` or `/setup` needs neither; CI runs the full Claustrum test suite and typechecks the source against 0.9.0. On macOS and Linux, 0.6.2 and later behave the same here. On Windows, enrollment works end to end only with 0.9.0 or later: from 0.9.0 the client writes the enrollment token owner-only (through `@cortexkit/store`, on the same contract common-auth's reader verifies). With an older client on Windows, common-auth refuses the token it reads, so Connect fails closed rather than trusting a token other users could read. A plugin that supports Windows enrollment should require claustrum-client 0.9.0 itself. Importing `/claustrum` without that peer fails, while every other subpath is unaffected. The plugin supplies the vault connection file, token and roster paths, clock and logger; the library reads no environment variables or host paths.

**What the plugin supplies.**

| parameter | where | meaning |
| --- | --- | --- |
| provider | `custodyPlaceholder(provider)`, `assertHostSlotMatchesMode({provider})` | names the host slot's placeholder (`claustrum-tombstone:v1:<provider>`) |
| refresh adapter, category | `family: { refreshAdapter, category, apiKeys? }` | an OAuth row is the plugin's when its `refresh_adapter` equals `refreshAdapter` (classify), its `categories` include `category` (authorize) and its operations include `read`; static API keys have no refresh adapter and are admitted only with `apiKeys: true`, by type and category, and only when they carry no adapter |
| two enrollment names | `enrollmentName(plugin, 'opencode')`, `enrollmentName(plugin, 'pi')` | `<plugin>-opencode` and `<plugin>-pi`, one per host so the operator can revoke one host alone |
| enrollment paths | `hostEnrollmentPaths({ stateDir, host, override?, cwd? })` | `<stateDir>/<host>-enrollment.json` (token, 0600) beside `<host>-enrollment-state.json` (ceremony state, 0600), in a 0700 directory; a plugin-resolved override replaces the token path, relative overrides need `cwd` |
| how a vault row maps to an account | `mapAccount(credential) → { label? }` | the pool label; default is the trailing segment of `oauth:<provider>:<label>`, then the email, then the credential id |
| identity parser | `parseIdentity(accessToken) → identity \| undefined` | used only when the vault serves no `account_id`, to check the served token belongs to the roster's account; the receipt records it as `parsed`, never as asserted |
| assertion policy | `requireAssertion?: boolean` (consumer and custody) | set when the token itself cannot tell which account it belongs to (anthropic-auth's opaque tokens): a receipt is issued only when the served reply itself names the requested credential id and the roster's known account; a row without a known account is refused (`identity-unasserted`). openai-auth leaves it unset and keeps today's behaviour |
| primary record (optional) | `resolveVaultPrimary({ primaryCredentialId, routeId, … })` | only for a plugin that keeps a host-owned main: the vault record that holds the role and the logical route; the library has no main of its own |
| custody mode | `isCustodyActive()` | read before every discovery, commit and dispatch; false closes the connection and refuses dispatch |
| local ids | `reservedRouteIds()` | ids a vault route must never take |
| connection | `connect()`, typically `connectClaustrumScopedClient({ connectionFile, identity \| projectRoot+storagePath })` | the request-path client that lists and fetches this consumer's vault credentials; `connectClaustrumEnrollmentClient` is the separate setup-only enrollment connection |

**What it gets.**

`ClaustrumScopedAttempt.rowFacts?: { readonly providerIds?: readonly string[]; readonly authMethod?: string }` is what the vault's list said about this credential when the receipt was served, for the `signIn` of a billing report. It comes from the newest list this process held in memory when it asked for the receipt, and only if that row describes the served record: the same version, or an older one with the same account and person. It is absent before the first list (also when the roster was read from disk), after the enrollment token changed until the next list, when the list has no single row for the credential, and when another sign-in has taken the credential's id. An empty provider list is left out, because the vault client also returns one when the vault sent none. A kept receipt repeats the facts it was first served with. It is not secret, is visible in JSON and object spreads of the receipt, and is never written to the roster file.

`ClaustrumScopedAttempt.projectId?: string` is the non-secret Google Cloud project id served by the vault's `get_scoped` for that attempt, never taken from `list_scoped`, the roster or a token parse; it is absent when not served, visible in JSON and object spreads, and a vault project change takes effect on the next send without changing refresh or reporting decisions.

| export | parameters | returns | errors |
| --- | --- | --- | --- |
| `ClaustrumEnrollmentManager({ client, paths, proposedName, now?, mintSecret?, writeTokenFile? })` | setup only | `reconcile()`, `status()`, `resetTerminal()` returning `ClaustrumEnrollmentStatus` (`idle`, `pending {requestId?, retryCode?}`, `approved {tokenGeneration, approvedName?}`, `denied`, `blocked {code}`, `busy`) | `ClaustrumConsumerError` kinds `unsafe-file`, `invalid-state`, `invalid-token`, `wrong-consumer`; any non-producer transport error is rethrown |
| `classifyEnrollmentError(error)` | an enrollment call's error | `{ code, disposition: 'terminal' \| 'retry' }`, or undefined for a non-producer error | — |
| `readClaustrumEnrollmentStatus(paths, proposedName)`, `readClaustrumEnrollmentToken(tokenPath)`, `resetClaustrumEnrollmentState(paths, proposedName)` | — | status without the token; the token for one operation; `reset \| idle \| refused-pending \| refused-approved \| busy` | `not-enrolled` (no token), `unsafe-file` |
| `enrollmentAuthority(paths, proposedName)` | read-only, no ceremony lock | `vault \| local \| unreadable` | `unreadable` for invalid or another consumer's enrollment; approved enrollment stays `vault` when its token is missing or corrupt |
| `disconnectClaustrumEnrollment(paths, proposedName)` (0.13.0) | under the `ceremony` lock; never contacts the vault | `disconnected \| idle \| busy` | `wrong-consumer` (both files kept), `unsafe-file` for a state file that fails the safety checks (both files kept); a malformed state is removed, not refused |
| `ClaustrumConsumer(options)` | `{ rosterPath, tokenPath, family, connect, isCustodyActive?, reservedRouteIds?, routePrefix = 'vault:', mapAccount?, groupByPerson?, parseIdentity?, requireAssertion?, onRoster?, onError?, onTransportLost?, onReachable?, pollIntervalMs = 5000, setTimeoutImpl?, clearTimeoutImpl?, now?, logger?, insula? }` | `refresh()`, `start()`, `snapshot()`, `grantReach()` (0.19.0), `watchState()` (0.21.0), `routingRows()`, `authorize(routeId, signal?)`, `send(routeId, dispatch, { site, signal?, reporterSource? })`, `reportFailure(attempt, status, source)`, `decline(routeId)`, `accept(routeId)`, `reorder(routeIds, { expectedOrder? }?)` (0.25.0; `expectedOrder` 0.60.6, returns outcome `conflict` without writing when the on-disk order differs), `recordQuota(routeId, observation, receipt)`, `refreshInsulaQuota()`, `cachedInsulaQuotaForRoute(routeId)`, `cachedInsulaQuota(receipt)`, `close()`; `onTransportLost(info)` and `onReachable()` observe the custody transitions below. `ClaustrumDiscoveryHub` delivers them to each consumer registered through `member()` until that consumer closes. | kinds `closed`, `not-active`, `route-declined`, `route-unavailable`, `not-enrolled`, `invalid-token`, `unavailable`, `identity-changed`, `identity-unasserted`, `insufficient-validity`, `invalid-material`, `no-receipt`, `roster-busy`, `invalid-order` (from `reorder`); the vault's own refusals arrive as the client's `ClaustrumCredentialError` |
| `ClaustrumScopedCustody({ client, family, tokenPath \| readToken, parseIdentity?, requireAssertion?, onTransportLost?, onReachable?, now?, logger? })` | scoped vault access for a consumer | `discover()` → `{ view, credentials, skipped, grantReach? }` (`skipped`: `{ credentialId?, reason }` with a fixed `SkippedVaultReason`); `authorize(identity)` → receipt `{ credentialId, credentialType, accountIdentity?, accountIdentitySource, expectedAccountIdentity?, assertedCredentialId?, assertedAccountIdentity?, projectId?, recordVersion, expiresAtMs, accessToken }`; `reportFailure(receipt, status, source)`; `replaceClient(next: ClaustrumScopedClient): void` replaces the connection to the same vault, preserving receipts and their original enrollment tokens while subsequent calls (including old fresh-receipt 401 reports and queued usage) use `next`; open watches restart with their existing handles, and the caller closes the old client; same-client replacement is a no-op and closed custody refuses it; `watchRoster({ onView, view?, onMode?, onRefused?, onError? })` (0.21.1) → `{ mode, close() }`. `onTransportLost({ reason? })` fires once when custody records an outage, even with no kept receipt; the optional `reason` is `ClaustrumUnreachableError['reason']`. `onReachable()` fires once when a vault answer clears it, including an answer to a background probe. Callback throws and rejections are logged at warn and do not affect authorization. | as above |
| `projectVaultRoster`, `refreshVaultRoster`, `readVaultRoster`, `mutateVaultRoster`, `declineVaultRoute`, `acceptVaultRoute`, `recordVaultQuota(path, { routeId, observation, …receipt })`, `vaultRoutingRows` | the roster file | the projection (`{ view, complete, rejected?, rows, declined }`) and its `/routing` rows | `invalid-state`, `route-unavailable`, `roster-busy` |
| `vaultRouteId(credentialId, accountIdentity?, routePrefix = 'vault:')` | — | the route id a new row of this credential and account gets: `<prefix><credentialId>`, plus `~` and the first 10 hex digits of the account's SHA-256 when it is known. Only for looking up what was saved under an earlier route id: a row may carry another id (kept from before, or with a `~2` suffix), so never find a row with it | — |
| `reorderVaultRoster(path, routeIds, { signal?, expectedOrder? }?)` (0.25.0) | the roster file, the full new order of its route ids, and optionally the expected current order | `{ ids, outcome: 'reordered' \| 'unchanged' \| 'conflict' }` | `invalid-order` (nothing written), `invalid-state` |
| `resolveVaultPrimary({ inventory, complete?, previous?, expectedAccountIdentity?, primaryCredentialId, routeId })` | the plugin's filtered inventory and last verified main | `{ status: 'ready', binding, replaced? }`, `{ status: 'absent' }` or `{ status: 'unavailable', reason, lastVerified? }`; `binding` is `{ routeId, credentialId, accountIdentity, view }` | — |
| `isDeclined`, `declineAccount`, `acceptAccount(entries, credentialIds, accountIdentity?)` | the interlock entries | — | — |
| `assertHostSlotMatchesMode({ mode: 'custody' \| 'local', auth, provider })`, `classifyHostSlot`, `custodyPlaceholder`, `isCustodyPlaceholder`, `assertNotCustodyPlaceholder` | the host slot's stored auth | `'placeholder' \| 'login' \| 'empty'` | `host-slot-login`, `host-slot-placeholder`, `placeholder-refresh` |
| `decideScopedRetryAfter401(site, served, current, logger?)`, `isScopedCredentialRotation(served, current)` | two receipts | whether a 401 may be retried once | — |

**Pool integration.** A vault credential becomes a `RoutingRow { id: routeId, kind: 'oauth' \| 'api-key', quota? }` through `routingRows()`; the plugin concatenates them with its local rows (from `/store`) and passes the lot to `admit`, `routeOrdered` or `routeSticky` unchanged. Only enabled rows in state `active` route; declined or cold rows stay in `snapshot()` for the menu. Quota for a vault row lives in the roster file and is merged with `/quota`'s `mergeQuotaObservation` by `recordQuota`, which requires the receipt the reading was taken with. The fence is mandatory and exact: the receipt's credential must still be the row's representative or alias, and its account must equal the row's (a known account on one side never matches an absent one; the only absent-absent match is a row that has never had a known account and a receipt that names none either). Since 0.4.1 a receipt issued for a row that has never had a known account (no `expectedAccountIdentity`) whose `asserted` or `parsed` identity names an account binds that account to the row in the same write as the reading (the row is marked `unclaimed`, since the vault's list has not named it): the reading is that account's, and keeping it without the account let a later list naming a different account inherit it as a first identity learning. A later list naming another account is then a known replacement (new route, no quota); one naming the same account keeps the route and quota. Library decision: bind rather than refuse the reading, so a vault that never names accounts still keeps readings for a credential whose served reply or token proves which account it logs into. A row with more than one credential is never bound this way (one credential's account says nothing about the others) and the reading is refused. Once bound, `authorize` expects that account for the row, so a served token proving another account is `identity-changed`. While the row is `unclaimed` only an `asserted` or `parsed` identity is accepted, never the roster's own expectation. An observation for a replaced account is dropped, and the authorizing account is never inferred by reading the roster after the request. An admission refusal's `requestPull(id)` for a vault id is the plugin's cue to fetch a reading through `send(id, …, { site: 'quota' })`. Nothing in `/store`, `/routing` or `/quota` changed: the store never holds a vault row, and a vault row never holds a token, so there is no local refresh. The roster file (`rosterPath`) is the plugin's, separate from the store's files, secret-free, written 0600 through `writeJsonAtomic` under a `withLock` write lock.
**Vault routing order (0.25.0).** With routing `ordered`, the order vault accounts are tried in is the roster file's row order: `vaultRoutingRows` returns rows in file order, and discovery keeps each account at its position and appends new accounts sorted by credential id. The vault has no order of its own; the order is this host's routing preference, kept in its roster. `reorderVaultRoster(path, routeIds)` sets it, with the shape of the pool store's `reorder`: `routeIds` is the full new order and must name every roster route id exactly once (including declined and inactive rows, which keep their place but do not route). An unknown, missing or repeated id, or a list that is not all strings, refuses with `ClaustrumConsumerError` kind `invalid-order` and writes nothing; the message quotes only ids the caller gave (`route id X is not in the roster`, `route id X appears more than once`) and counts the ones it left out (`the order leaves out N roster route ids`). It runs under the roster's write lock through `mutateVaultRoster`, so a quota reading, decline or discovery committed meanwhile is kept, and only positions change: every row's fields and the rest of the file are written back as they were. The current order writes nothing (`outcome: 'unchanged'`); with no roster file only the empty order is accepted. It never contacts the vault. `ClaustrumConsumer.reorder(routeIds)` calls it and re-reads the roster into memory, so the next `routingRows()` in the same process uses the new order without waiting for a discovery; a plugin that calls `reorderVaultRoster` directly while also holding a consumer for the same roster sees the order in `routingRows()` only after the consumer's next refresh. `invalid-order` is a new `ClaustrumConsumerFailureKind`, so an exhaustive switch over the kinds needs a case for it.

When applying an order from a menu, pass its displayed route id sequence (including declined and inactive rows) as `expectedOrder`. The writer compares it with a fresh read under the roster's write lock. If the sequences differ, it returns `{ ids, outcome: 'conflict' }`, where `ids` is the order read from disk, and writes nothing. Refresh the menu before asking the user to try again. Omitting `expectedOrder` leaves the previous behavior unchanged. `ClaustrumConsumer.reorder(routeIds, options?)` accepts the same options and refreshes its snapshot even on a conflict.

**Grant reach (0.19.0).** `grantReach()` explains a roster the vault serves no account into. It returns `VaultGrantReach { grants, tuples }` from this consumer's latest discovery, where `grants` counts the enrollment's non-deposit grants and each `VaultGrantTuple` is `{ selectorKind, selector, operation }` (for example `{ selectorKind: 'category', selector: 'openai-native', operation: 'read' }`). Three cases matter when `snapshot()` has no rows: `undefined` is **unknown**, never zero: the vault (or the installed claustrum-client, below 0.10.0) does not send the fields, nothing has been discovered yet, or the roster in memory is a different view than the one this instance discovered (a peer process held the discovery lease); say nothing about grants. `grants === 0` is **no grant**: the remedy is `ck auth grant …`. `grants > 0` is **a grant that reaches nothing**, usually logins without the category: the remedy is on the credential side (`ck auth reclassify --from-registry`, or `ck auth set-category`), and `tuples` names the selector that matched nothing. Each discovery replaces the value, including with unknown. It is in memory only: the roster file never stores it, so older readers are unaffected. Plugins read it here and never call `listScoped` themselves; malformed fields are refused by claustrum-client's own decoder, and a reply carrying only one of the two fields reads as unknown. The peer floor stays `>=0.6.2`: an older client leaves it undefined.

**Change watches (0.21.0).** Before 0.21.0, `start()` listed the vault (`list_scoped`) on every tick, every `pollIntervalMs` (5 s by default, so 12 lists a minute), and read insula's `usage.get` once a minute. Both modules now push change notices over the route the plugin already holds, so an idle consumer in vault mode lists the vault once every five minutes and reads insula only when insula announces a change. Measured over ten virtual minutes against the test daemon, that is 0.2 lists and 0 usage reads a minute, against 12 and 1 before. Nothing on the request path changes: `authorize` and `send` behave as before.

- *Vault.* After its first discovery, `start()` opens one `watchScoped` (claustrum-client 0.12.0; detected at run time, so an older client keeps polling). The vault sends notice seq 1 at once and another whenever this consumer's visible account list changes; each carries the same `view` digest `list_scoped` returns. The consumer runs its normal discovery only when the notice's view differs from the last discovered roster's view, when a notice shows a sequence gap or a new epoch, or on the first notice of a re-subscribed watch. That discovery is the same `refresh()` a poll runs, so the roster commit, `onRoster` and the kept-receipt reconciliation through `custody.retain` all happen as before. Notices that arrive during a discovery share it: one in flight and at most one queued. While the watch is open, a tick still lists the roster every five minutes as a safety net (the watch keeps no history). It also still checks `isCustodyActive` on every tick, so leaving vault mode closes the watch and the connection as quickly as before. Since 0.21.1 the consumer opens this watch through `ClaustrumScopedCustody.watchRoster`, the entry point below for hosts without a consumer, so both follow the same rules.
- *Insula.* The consumer also holds one `usage.watch` per daemon and enrollment token. Every consumer on the same `InsulaQuotaSource` shares it, since insula admits 64 watches per process. insula knows the request by its method: subc-client does not send the `SUBSCRIPTION` flag yet, and insula does not require it. Seq 1 (which names no account) reads `usage.get`. Each later notice that names this consumer's insula provider reads it again, and a sequence gap or a new epoch reads it whatever provider the notice names. One read is in flight and at most one queued, however many notices arrive. While the watch is open the minute poll reads nothing. The four-minute freshness gate in `current()` is unchanged, so an account insula stays quiet about goes back to the plugin's own provider poll. The transport holds the watch on its own connection, and `usage.get` keeps its short-lived one. A custom transport opts in by adding `watchUsage(onNotice)`; without it the source polls as before.
- *When a watch cannot run, polling continues exactly as before.* An accepted watch always sends seq 1 at once, so a watch that closes before any notice was not accepted. It is read once to learn why (the client's own `list_scoped` confirmation for the vault, one `usage.get` for insula) and is not re-subscribed in a loop. `unknown_method` (a vault or insula from before watches), insula's `usage_watch_limit` and any other refusal insula answered (such as `invalid_request`) leave polling at today's pace until the source is released. A vault refusal is handled as the same refusal from `list_scoped` is: a revoked enrollment ends the watch with `not_found` (up to claustrum-client 0.27 only its re-subscription is refused), kept receipts are dropped and `onError` is called, and each later poll meets the same refusal, as before. A refusal of class `transient` passes by itself, for example while the vault is locked. It drops no receipt, from a watch or from `list_scoped`, and a watch that ended with it is re-subscribed after the same growing pause as a closed one, without `onError`. A close the module did not explain (the vault draining, a lost connection, a timeout) keeps polling and tries one new watch five minutes later. A watch that closes after notices (a module restart or shutdown) is re-subscribed once, after a 1 s backoff that doubles for each further close in a row up to five minutes, and the new watch's seq 1 reads again.
- *State for logs.* `watchState()` returns `{ vault, insula? }`, each `watching` (a watch is open and polling is reduced as above), `polling` (no watch yet, or re-subscribing) or `fallback` (the module or client cannot watch, or refused it; polling at the usual pace). It carries no secrets. A host in local mode opens no watch and sends no vault or insula request.

**Vault watch without a `ClaustrumConsumer` (0.21.1).** A plugin whose vault mode runs `ClaustrumScopedCustody` with its own roster and its own `list_scoped` timer takes the same vault watch from custody: `custody.watchRoster(options)` returns `{ mode, close() }`. Do not call the client's `watchScoped` directly, and do not wrap a stub `ClaustrumConsumer` around the custody. The rules are the consumer's, listed above, because the consumer uses this same entry point:

- `onView(view)` asks the host to run its own discovery: `custody.discover()`, then its roster commit. It is called with the newest notice's view when that view differs from the last discovered one, when a notice shows a sequence gap or a new epoch, and on the first notice of a watch re-opened after a close. The seq 1 notice of the first watch carries the view the host's start-up discovery already read, so it calls nothing. One call runs at a time; any number of notices during it earn at most one more call, which runs only if the view still differs. A rejected call goes to `onError`.
- `view()` (optional) returns the view of the roster the host last committed. Without it, custody uses the view of its last successful `discover()`; outage probes do not count, since they commit no roster. Pass it when the host can commit a roster it did not list itself (a peer process held the discovery lease) or can fail after listing, so a failed commit is listed again on the next notice.
- `onMode(mode)` reports each mode change, and `mode` reads the current one. A watch starts in `polling` (opening, or re-opening after a close) and reports `watching` once the vault accepts it. `fallback` means it cannot run: a claustrum-client without `watchScoped` (the peer floor stays `>=0.6.2`, so it is detected at run time and nothing is opened), a vault that answers `unknown_method`, a refusal, or a watch that closed before its first notice. A watch that closed before any notice was read once by the client, is not re-opened in a loop, and is tried again after `WATCH_RETRY_MS` (five minutes). A watch that closed after notices is re-opened after `RESUBSCRIBE_BACKOFF_MS` (1 s), doubling per close in a row up to five minutes.
- A refusal (a revoked enrollment answers `not_found`) is applied by custody as a refused discovery is: every kept receipt is dropped (`listFailed`). A refusal of class `transient` is the exception (0.84.1): the receipts stay, `onRefused` isn't called, and the watch is re-opened after the growing pause. When the client gives up on a watch because the vault sent something unreadable (`closed` rejects with `ScopedWatchError`), custody reports it to `onError`, falls back to polling for `WATCH_RETRY_MS`, and touches neither the receipts nor the outage: the vault did answer, and the next poll judges. `onRefused(error)` then lets the host handle it as it handles the same refusal from its discovery. A lost transport starts custody's outage (`transportLost()`), exactly as an unreachable `get_scoped` or `list_scoped` does, and the first notice of a watch ends it (`reachable()`). The client reconnects only for a call of its own, so after a lost connection the re-opened watch usually waits for the host's own next list.
- `close()` on the watch, or `custody.close()`, stops it and its timers; all its timers are unreferenced. `watchRoster` on a closed custody throws `closed`.

The host's job is its timer. Keep the existing list timer at its usual pace (2 s on OpenCode 1, 60 s on OpenCode 2, a few seconds on Pi) whenever `mode` is not `watching`. While it is `watching`, list only every `SAFETY_POLL_MS` (five minutes): the watch keeps no history, so this safety list catches a shed notice or a silently dead stream. Open the watch only in vault mode and close it on leaving vault mode or on dispose.

```ts
import {
  ClaustrumScopedCustody,
  SAFETY_POLL_MS,
} from '@cortexkit/common-auth/claustrum'

const custody = new ClaustrumScopedCustody({ client, family, tokenPath })
let lastList = 0
// The host's own discovery: list through custody, then commit its roster.
const discover = async () => {
  lastList = Date.now()
  await commitRoster(await custody.discover())
}
await discover()

const watch = custody.watchRoster({
  onView: () => discover(),
  onRefused: (error) => reportVaultRefusal(error),
  onError: (error) => log.warn('vault watch', error),
  onMode: (mode) => log.debug('vault watch', { mode }),
})

// The existing timer keeps its pace (POLL_MS) and lists every tick unless
// the watch is open; then it lists only every five minutes.
const timer = setInterval(() => {
  const due = watch.mode === 'watching' ? SAFETY_POLL_MS : 0
  if (Date.now() - lastList >= due) void discover().catch(reportError)
}, POLL_MS)
timer.unref()

// On dispose or leaving vault mode:
clearInterval(timer)
watch.close() // custody.close() also stops it
```

**Detached roster quota publication.** `recordVaultQuota(path, input)`,
`recordVaultAccountQuota(path, input)`, `consumer.recordQuota(routeId, observation, receipt)`
and `consumer.recordAccountQuota(routeId, accountIdentity, observation, personId?)` return
`Promise<boolean>` and **resolve after a lock-free fence check and enqueue, never
on a file write**. The fence reads the current roster file and overlays this
process's unwritten readings: `false` means the reading was refused and dropped;
`true` means it passed and is queued. The write reads the file again under the
lock so a replacement after enqueue can still prevent publication.
With `groupByPerson`, a receipt's `personId` is part of the fence: when another
person of the same workspace has taken over the credential, a late reading of the
earlier person is refused. A person unknown on either side refuses nothing.
A background reading has no receipt, so its caller names the person: pass the
usage entry's own `personId` as `recordAccountQuota`'s last argument (or as
`personId` in `recordVaultAccountQuota`'s input), and the same rule applies.
`normalize` receives the entry, so keep its `personId` on the reading it returns.
Do not take it from the roster row, which may already name the successor. A caller
that passes none is checked against the account only. The consumer ignores the
argument without `groupByPerson`.
Do not use the acknowledgement as a durable receipt or fail a request over quota
bookkeeping. Every consumer sharing the resolved roster path updates its in-memory
quota immediately, including routing/admission; once a roster read observes a
peer's removal, overlaying pending observations does not revive that account.

There is one mailbox per resolved roster path per process, one pending entry per
known account identity (or per route while its identity is unknown), and at most
one flush/lock waiter. Fields coalesce by their own freshness
rules: checkedAt per window/budget, and each counter/credits record's own checkedAt.
Receipt provenance stays attached to fields so an invalid newer credential cannot
erase a valid pending reading. A flush publishes all accounts in one mutation.
Lock failures retain the mailbox and retry with jittered backoff, with one warning
per uninterrupted failure run, not one warning per observation. The roster write
lock renews its existing 10-second lease; its 5-second acquisition budget is unchanged.

On unload, `close(): void` starts a detached bounded drain; hosts with an awaitable
dispose hook should use **`await consumer.dispose()`**. Only the last consumer of
a shared file drains/stops its writer. Custody-only hosts should call
**`await drainVaultQuota(path)`** from `/claustrum` during disposal. Its default
one-second shutdown budget can lose pending observations quietly; ordinary
publication never drops them on lock contention. Do not drain on request paths.
Discovery refreshes still retry on their next poll: after a write-lock timeout,
the discovered inventory is retained and reused only if the roster still has the
view that was current when discovery began, or already has the discovered inventory's
view. The discovery lease is reacquired and checked again at rename.

Repository caller inventory (other plugins adopt this API outside this repository):

| Caller | What it awaits |
| --- | --- |
| `ClaustrumConsumer.recordQuota` (`src/claustrum/consumer.ts`) | Returns `recordVaultQuota`'s answer: one lock-free roster read for the fence, no lock and no write awaited. |
| `ClaustrumConsumer.recordAccountQuota` (same file) | Returns `recordVaultAccountQuota`'s answer: one lock-free roster read for the fence, no lock and no write awaited. |
| `test/claustrum/roster.test.ts`'s `publishQuota` helper | Awaits enqueue, then explicitly drains before checking durable bytes, including unchanged bytes for refused receipts. |
| `test/claustrum/roster-quota.test.ts` | Awaits enqueue; drains explicitly for merge/fence/shutdown assertions. Its four-process producers remain concurrent. |
| `test/fixtures/roster-quota-process.ts` | Submits without awaiting individual readings, joins acknowledgements afterwards, then drains once at shutdown. |
| `test/claustrum/consumer.test.ts` | Awaits consumer enqueue acknowledgements; immediate-memory checks also run before awaiting one acknowledgement, and dispose checks durable publication. |
| `test/claustrum/insula.test.ts` | Awaits consumer/direct enqueue acknowledgements; persisted counter/fence checks explicitly drain, while cache/routing checks observe memory immediately. |
| `test/windows/claustrum-vault.mjs` | Awaits the consumer enqueue promise through its test-lifetime operation helper, then explicitly drains before checking persisted quota. |

**Opt-in local pool quota publication (next minor).** The separate `/store`
API now offers a detached quota mailbox for local accounts, with any pool codec:

```ts
const store = openPoolStore({
  provider, configPath, statePath,
  quota: quotaCodec, // or the plugin's own codec, such as nativeQuotaCodec
  coalesceQuota: true,
  quotaDrainTimeoutMs: 1_000, // optional shutdown budget
})
await store.recordQuota(id, { credentialEpoch, identity }, observation)
// At plugin unload, not after each request:
await store.dispose() // or await store.close()
```

Without `coalesceQuota: true`, `recordQuota` still awaits its locked write exactly
as before. The existing `Promise<void>` signature is unchanged: current-row
refusals still reject with the same `PoolOperationError` before enqueue,
including stale epoch/identity, reserved, unbound, missing and invalid rows.
Success means accepted into memory, **not a durable receipt**. Stop plugin
producers before disposal; new opted-in quota calls after close reject. Provider
pulls already in flight are not joined by disposal; use `pullsSettled()`
separately if the host needs that join.

**Codec contract.** The mailbox never looks inside an observation. Opting in asks
nothing more of the codec than the immediate writer does: `merge(stored,
observation)` returns the new stored map (`stored` is `undefined` for a row with
no map yet) and `validate` accepts it. Each accepted observation is queued whole,
per row, and applied at flush in arrival order through the codec's `merge`:
`merge(merge(stored, first), second)`, and so on. `read()` and `load()` show the
same fold over what is stored now. So the codec alone decides which fields a
newer or older reading replaces, and keeps any fields the library has no name
for (provider metadata, money, source and identity). It must also be safe to
merge an observation into a map that another process changed after the reading
was accepted: `recordQuota` refuses a reading the codec refuses against what
`read()` shows at that moment, but a reading the codec refuses later, at flush,
is dropped alone with the warning `pool quota publication dropped; the quota
codec refused it` (once per binding) while the rest of the batch lands. With
`quotaCodec`, `mergeQuotaObservation` keeps its per-key times: pending windows,
coverage, spend budget, counters and credits keep their own timestamps, partial
headers cannot erase poll-only fields, a header merges into a poll in either
arrival order, and late older polls lose to newer observations both in memory
and against disk. Equal times use the last enqueue.

Each opted-in store handle owns one mailbox and at most one flush/lock waiter,
batching accounts in a single config transaction. Use one long-lived handle per
local pool. Its `read()` and `load()` overlay pending quota immediately, including
clearing `needsFirstReading`. Other handles/processes see only committed quota.
Every queued reading keeps its row, credential epoch and identity binding;
different bindings never coalesce. The locked flush checks the current row again
and drops a stale binding with one stable warning, `pool quota publication
dropped; account binding changed`, rather than attaching it to a replacement.

Each row queues at most 128 readings. Hosts record
one about every 100 ms at most, so for them a full queue means another writer
has held the store locks for many seconds. Reaching the cap starts a flush at once
instead of waiting for the coalescing timer or a retry backoff. A further
reading for that row is never dropped and never displaces an older one: its
`recordQuota` waits for room for up to the store's own lock budget (the longest
`timeoutMs` of the store locks), then rejects with a retryable
`lock-contention` `PoolOperationError`, just as the immediate writer would after
the same wait. A reading still waiting when `close()` finishes its drain is
refused then as closed.

Lock attempts are capped at 100 ms for the detached writer only. Failed attempts
keep every queued reading and retry with jittered exponential backoff, warning
once per uninterrupted failure run. `close()` and `dispose()` are idempotent
promises for a bounded drain (default one second). A timed-out drain logs the
remaining account and reading counts with `pool quota drain timed out; pending
readings left` and stops retries; shutdown can lose those pending readings. They
are no-ops for the immediate writer. The existing atomic config writer and its
Windows private file handling are unchanged.

**Optional insula background quota.** Supply `insula: { provider: 'codex' | 'claude' | 'antigravity', normalize(entry, context) }` to `ClaustrumConsumer<Q>`; `Q` is the plugin's snapshot type (defaults to `/quota`'s `QuotaObservation`). `context` exposes `fetchedAt` as epoch milliseconds and `source`, and the entry retains the original timestamp and open usage fields. A normalizer returns `Q`, or `undefined` to keep the plugin's own poll. `connectClaustrumScopedClient` supplies an optional `insula` transport without changing its scoped methods; custom scoped clients can supply `insula: { connectionFile, getUsage(), watchUsage? }`. The transport imports the `@cortexkit/subc-client` peer statically: claustrum-client already loads it with `/claustrum`, and a dynamic import would make a plugin's bundler emit a separate chunk that a running host can lose on rebuild. The transport opens the literal management surface `insula` on the same daemon connection file and bind identity, and reads the full `usage.get` envelope. The quota read uses a short-lived, separately owned socket; the scoped credential connection is untouched. It does not resolve a catalog claimant by capability and needs no grant beyond the enrolled principal.

The source is process-local and refcounted by **resolved daemon connection file plus enrollment token path**, not project or provider. Consumers with the same pair share all entries and one attempt per minute, including concurrent ticks and failed attempts; different pairs never share. `close()` releases the consumer's reference, while the minute budget survives project unload/reload. No polling timer is added: `start()` drives it on the existing metadata tick, or a plugin's own background loop can explicitly `await consumer.refreshInsulaQuota()` once before visiting accounts. Neither `authorize` nor `send` calls insula. Local/standalone mode and a missing or unreadable enrollment token never call it.

For background polling, after the tick's `refreshInsulaQuota()`, use **`await consumer.pollInsulaQuotaForRoute(routeId, fallback)` (0.22.0)**, where `fallback` is the existing due-account provider poll. It returns the normalized current reading without calling `fallback`, calls `fallback` only for `stale`, `absent`, `credential` or `unreachable`, and returns `undefined` without polling on `cold` or `upstream-failed`, even when a dated reading is attached. The wrapper deliberately does not return non-current data as a successful observation; use `lookupInsulaQuotaForRoute` to display it with its miss reason. It logs `skipped insula provider poll` once per route/account reason transition, with only `{ reason: 'cold' | 'upstream-failed' }`, never an identity, email or route id. A successful lookup or an allowed fallback resets the once-per-transition logging state. The wrapper does not schedule polls or persist readings: enqueue an insula observation with `await consumer.recordAccountQuota(routeId, row.accountIdentity, observation, personId)` (`personId` is the insula entry's own, needed only with `groupByPerson`), which updates memory immediately and publishes detached, only while the route is still bound to that known account (it never binds one) and names no other person. In-band `recordQuota` updates use the same shared mailbox and retain their receipt fence.

**`consumer.lookupInsulaQuotaForRoute(routeId): Promise<InsulaQuotaResult<Q>>`** exposes `{ reading: Q } | { miss: InsulaQuotaMiss, reading?: Q }` for callers needing a dated stale display. Both new methods re-read the persisted roster and use its known `accountIdentity`; they never authorize or call `get_scoped` just to ask the cache. An unbound row cannot match, and a known replacement committed by another consumer invalidates the old route even before this instance's next metadata refresh. A normalizer refusing an echo or unsupported reading is `unreachable` for fallback purposes. **`cachedInsulaQuotaForRoute` remains unchanged** (`Q | undefined`, all misses return `undefined`); existing callers must switch to the wrapper to suppress duplicate polls. The row's identity comes from `list_scoped.account_id` (the same vault identity as `get_scoped.account_id`), or from an asserted/parsed served receipt bound by `recordQuota`; identity omissions retain that last known binding. For an insula provider, **`parseIdentity` must return the same provider identity insula keys on for a vault record without `account_id`**; for Codex, that is the token's **ChatGPT account id**, not an email or display label.

For unknown-quota admission with a served receipt, use `await consumer.cachedInsulaQuota(receipt)`, then the existing one-shot provider poll on a miss. This method still joins only the receipt's **`assertedAccountIdentity`**, the unmodified `get_scoped.account_id`; parsed/expected receipt identity cannot substitute. Both lookups read the insula cache only: never call `refreshInsulaQuota` on the request path. The account join is exact: `entry.provider` equals the configured insula provider and `entry.account.trim()` equals the chosen provider account identity. Neither method joins on email, label or `accountInfo`. An entry is current only with `usage`, no `stale` or `errorClass` field, and a parseable `fetchedAt` less than four minutes old and no more than 30 seconds ahead of the injected clock. Insula runs on the same machine, so discarding timestamps farther ahead prevents bad data from becoming the newest stored reading and blocking a valid one. Error text is never inspected. Missing accounts fall back individually, even in a partial response. `completeProviders` alone signals completeness; this source never prunes vault accounts, and neither `pending`, array count nor stability implies completeness.

All route refusals (`unknown_module`, `module_removed`, `module_warming`, `target_unavailable`, `module_reloading`, `capability_denied` and future codes), module errors and malformed envelopes or a hung call mean the optional source is absent for that tick, clearing its cached entries so even a previously young reading cannot suppress fallback. The transport makes one `route.open` and one `usage.get`, with no managed retry or waiting for a warming module. A three-second whole-call deadline bounds connection setup, route opening and the read; its timer is unreferenced so a pending optional call cannot keep an otherwise idle host process alive. The separately owned socket is closed on success, refusal and expiry (including a connection that resolves late). Provider polling, response headers and WebSocket quota handling otherwise stay unchanged.

**Without a `ClaustrumConsumer`.** A plugin whose vault mode runs on `ClaustrumScopedCustody` and its own roster reads insula through the same source directly (since 0.19.1). `acquireInsulaQuotaSource(transport, tokenPath)` takes the `insula` transport of its custody connection (`connectClaustrumScopedClient(...).insula`) and its real enrollment token path, and returns `{ source, release }`. Sources share the key and minute budget described above; call `release()` once on dispose. Use it only while the host is in vault mode, read freshly at the start of each background tick, and skip the tick otherwise. On the tick, `await source.refresh(now)` once, then call `source.current(provider, accountId, now)` for each vault account, where `accountId` is that row's vault `account_id`. `current` applies the same exact join and freshness gate (no `stale` or `errorClass`, `usage` present, `fetchedAt` less than four minutes old and no more than 30 seconds ahead) and returns `{ entry, context }` or `undefined`. A hit means normalize it under the obligations below and skip that account's own poll. A miss means run the plugin's poll for that account immediately. On the request path call only `current`, never `refresh`. Since 0.21.0 such a plugin can also hold the insula watch described above with `const stop = source.watch({ provider })` while it is in vault mode, and call `stop()` when it leaves vault mode or disposes. `refresh(now)` then reads nothing while the watch is open, and `source.watchMode()` reports `watching`, `polling` or `fallback`. Do not wrap a stub `ClaustrumConsumer` around a custody connection to reach insula: a live consumer runs discovery and roster work of its own.

**Classified background misses (0.22.0).** Direct-source hosts such as anthropic-auth should replace their background `current()` call with **`source.lookup(provider, accountId, now): InsulaQuotaLookup`**. `current()` still returns `undefined` on a miss and is safe for request-time use. `lookup` returns `{ reading: { entry, context } }` on a current hit, or `{ miss, reading? }`; `stale` and kept-usage `upstream-failed` misses retain their parseable, usage-bearing reading so it can be displayed with its original date, not merged as fresh. `lookupInsulaQuotaForRoute` preserves this reading when the normalizer accepts it. `/claustrum` exports `InsulaQuotaMiss`, `InsulaQuotaReading`, `InsulaQuotaLookup`, and the normalized `InsulaQuotaResult<Q>`.

| Miss | Wire mapping and background action |
| --- | --- |
| `cold` | Successful `result` snapshot, no matching entry and provider absent from `completeProviders`: wait, no own poll. Neither `pending` nor entry counts establish completeness. |
| `stale` | Matching usage-bearing entry has `stale.class: 'local_source_unavailable'`, or has no `stale` field and its `fetchedAt` is at least the existing four minutes old: own poll allowed; retain the dated reading. Age alone is not a failure signal. |
| `upstream-failed` | Matching entry (or unlabelled provider error) has `errorClass: 'upstream_failed'`, or matching kept usage has a `stale` field whose `class` is anything other than `'local_source_unavailable'`: no own poll, at any age. For kept usage, retain the dated reading. Another labelled account's error never supplies this verdict. |
| `absent` | Successful snapshot names the provider in `completeProviders` but has no entry for this account: own poll allowed. Insula does not cover the account; this says nothing about credential health and does not remove a vault account. |
| `credential` | `errorClass` is `credential_absent`, `credential_unusable` or `credential_rejected`: own poll allowed. This does not remove a vault account. |
| `unreachable` | No successful snapshot, route refusal, module error, malformed answer/reading (including usage dated more than 30 seconds ahead), three-second deadline, unknown/other error class, or expired cold wait: own poll allowed; no dated reading is retained. |

Insula's consumer contract §4.3 defines `stale` as `{ since, class? }`, present only while usage is kept through a transient failure; `since` is the RFC3339 time the failure run began, not a new reading time. `stale` and `errorClass` are never set together. `stale.class: 'upstream_failed'` covers 429, 5xx, network errors and deadlines. An absent class means the cause was unstated and is treated the same way, as are unknown future classes and non-object JSON `stale` values. Only the explicit local-source class permits provider fallback. Existing `errorClass` classification remains unchanged.

Field authority: insula's [`docs/consumer-contract.md`](../../insula/docs/consumer-contract.md), lines **70–98** (`result` snapshots and in-band failures), **253–286** (`fetchedAt` is producer reading time; failures do not advance it), **422–467** (open `errorClass` vocabulary, `upstream_failed` includes 429/5xx/network; never branch on error prose), and **1214–1243** (`completeProviders` is a sibling of `result`, unknown is not empty, cold starts name nobody). The cold wait is **120,000 ms per provider from its first cold lookup**, shared across accounts/projects using the source, not restarted on each poll. This is a consumer fallback bound of two 60-second refetch intervals from contract **331–336**, not a claim of sweep completion: the contract deliberately does not guarantee a global sweep duration and warns against inferring completeness from elapsed time (**177–182**). A later successful snapshot naming the provider in `completeProviders` resets the bound, even if no lookup occurs while it is complete.

**openai-auth adoption:** its `packages/core/src/vault.ts` background `#pollQuota` currently calls `refreshInsulaQuota`, tries the cache, then falls through to `consumer.send` and `whamUsageFn` on every miss. Switch that background branch to `pollInsulaQuotaForRoute(routeId, fallback)`, moving the existing vault-authorized Wham poll into `fallback`; keep account-bound `recordAccountQuota` for usable insula results and the existing receipt-bound writes for Wham. Treat the wrapper's skipped `undefined` as deferred, not as permission to fall through a second time. Preserve per-route single-flight and the `requestReading`/`pollQuota(routeId, false)` request-time path. Update the dependency from 0.21.x to 0.22.0 and tests/log reasons that currently collapse misses into `no-insula-reading`; no plugin files are changed here.

**Normalizer obligations:** set **every window's reading time to `context.fetchedAt`**, never the tick time (for `/quota`, set `QuotaObservation.checkedAt`). The plugin's existing newest-per-window merge then protects newer in-band readings. Walk the supported slots and `extraRateWindows`; do not invent absent windows or identify accounts using their display metadata. Codex must use **`rawUsedPercent ?? usedPercent`** per window, because insula's effective percentage can relax a limit using saved resets while the auth plugin needs the provider's unrelaxed usage. Antigravity must refuse its own echo: accept only when **`source === 'vault'` or `context.fetchedAt` is newer than the plugin's last reading**. That policy belongs in antigravity's normalizer, not this library. Returning `undefined` for an echo, an unsupported shape or an unusable window leaves the existing poll in charge.
**Token acquisition (0.20.0; connection outage state).** While reachable, ordinary physical sends call `get_scoped` first, without single-flight, and each `dispatch` gets its own receipt. After a validated read, custody keeps one last-known-good receipt per vault credential/account binding **in this process's memory only**. The first unreachable vault call (`get_scoped`, `list_scoped`, or a watch losing its transport) starts an outage for that custody instance/connection. During the outage, authorization re-reads enrollment authority and immediately issues a usable kept receipt **without waiting for any vault call or reconnect**, using that token or API key, its original record version, identity, expiry and served metadata (including `projectId`). This also applies during a foreground recovery attempt or the 30-second cooldown after a failed unreachable attempt. OAuth fallback needs **more than 60 seconds** until expiry; an API key without expiry remains usable. Nothing is written to disk or shared between processes, and a process that never received a token cannot serve while the vault is unreachable. Exclusive vault mode never uses local accounts. Metadata remains coalesced; failed discovery leaves the existing roster and routing in place.

**Transient refresh failures.** A vault answer with class `transient` and code
`refresh_failed` is not an outage. If custody holds a usable kept receipt, it
first reads the vault's listing once to check that the record is still the same,
unless a listing already answered after this send's vault read began. Concurrent
sends share that listing. It commits no roster and does not replace the host's
own discovery. The outcome decides what happens to the receipt:

- *Same or older record version, with no known change of login:* the receipt
  can serve (`fromKeptReceipt: true`).
- *Newer record version:* for OAuth, the receipt can still serve if both
  incarnations are known and equal and the listed account matches the receipt.
  Otherwise authorization retries as if there were no kept receipt.
- *Different known OAuth incarnation:* the receipt does not serve, even if the
  listed version is not newer.
- *Credential no longer listed, listed for another account, or not active:* the
  receipt is dropped and authorization throws the refresh error. An account
  that `sameAccount` accepts as another spelling is not another account.
- *Row that could not be read, failed listing, or no answer within 2 seconds:*
  the receipt serves. The wait counts inside the 10-second budget below. Only a
  definite refusal, such as a revoked enrollment, drops every kept receipt, as a
  refused discovery does.

Without a receipt that may serve, authorization retries with 250 ms, 500 ms, then 1-second backoffs, within the original
10-second receipt budget. Callers with the same credential, enrollment token
and expected account/type share a running retry. Cancelling one caller does not
cancel the others; when no callers are left the retry stops. A different vault
answer ends the retry and follows the usual handling. If the budget runs out,
authorization throws the last refresh error unchanged.

**Logins that another vault holds.** A vault can have only a reference to a
login. While the vault that holds the login is off or receives it, the answer
has class `transient` and code `home_unreachable`, `home_unavailable` or
`credential_moving`. Custody handles these codes like `refresh_failed`, with one
difference: a call with `refreshRetry: false` is also refused on the first
answer, but the kept receipt stays for the next send.

**OAuth logins moving between vaults.** The first read still asks for five
minutes of validity. After a transient `credential_moving` refusal, custody asks
once more without a minimum, using the same cancellation signal and deadline.
It accepts a fully validated reply with at least 60 seconds left. A refused
or invalid second answer leaves the first refusal in place; cancellation and
transport failures follow their usual paths.

**Changed enrollments and replaced records.** A kept receipt is valid only for
the enrollment token that read it. When custody next reads a different token, it
drops every receipt of the earlier enrollment, before any of them can serve.
Every listing also compares record versions. For an API key, a newer listed
version means another key, so the receipt is dropped at once. For OAuth, the
incarnation from the last list before the read under the same enrollment stays
in memory only. An unchanged known incarnation and matching listed account let
custody recognize a version increase as a renewal. A different known incarnation
or a newer version without that evidence marks the receipt superseded. It can
still serve while the vault is unreachable, within its usual limits, but never
after `refresh_failed`. No later list clears that mark; a successful read can
replace the receipt. During an outage, custody cannot know about a replacement
that no listing has shown yet: the listing's `view` leaves out record versions,
so a version change alone sends no watch notice. Custody learns of it from the
next vault read or listing (every five minutes while a watch is open, every
`pollIntervalMs`, 5 s by default, without one).

For **keep-warm, quota polling and priming**, pass `refreshRetry: false` to
`consumer.authorize(routeId, signal, { refreshRetry: false })` or
`consumer.send(routeId, dispatch, { site, signal, refreshRetry: false })`.
Direct custody hosts can pass the same option after `routeId` in
`custody.authorize(identity, signal, routeId, { refreshRetry: false })`.
These calls refuse `refresh_failed` on the first answer and discard the kept
receipt; the option does not change transport outage handling. Foreground sends
should leave the option unset and do not need a plugin-side refresh loop.

**Bounded authorization during an outage.** Each fresh `get_scoped` waits at most **10 seconds** (`VAULT_RECEIPT_WAIT_MS`), including the first read before any outage is known. A timeout can record an outage; the RPC may still finish, but a late answer only restores reachability. Its receipt is never served or kept. During a recorded outage, custody admits at most **one foreground attempt** for accounts without a usable kept receipt, across all credentials. In the first **60 seconds** of the outage (`VAULT_YOUNG_OUTAGE_MS`), that attempt can retry with 250 ms, 500 ms, then 1-second backoffs, spending at most 10 seconds in total. After the young-outage window, an attempt is one fresh read with the same 10-second limit. A failed unreachable attempt starts a **30-second rest** (`VAULT_OUTAGE_REST_MS`); while the attempt or rest is active, other requests without a usable kept receipt fail immediately. Any vault answer, including a refusal or an answer from a background probe, watch, discovery or late RPC, ends the outage and rest. A timeout or unreachable failure from any vault call custody uses to track reachability, including a 401 report, cannot start or reopen an outage if that call began before the vault last answered. Unreachable operations fail with `ClaustrumUnreachableError`; answered vault refusals retain their `ClaustrumCredentialError`. Enrollment/token failures do not start an outage. Listing, discovery and dedicated quota-source APIs gain no retry wait, while background callers that explicitly use `authorize`/`send` inherit the authorization bound. Caller cancellation ends its wait and releases its attempt slot; custody close/dispose also ends pending authorization waits and clears their unreferenced timers.

`VAULT_FAILURE_CLASSES` is the exported, frozen code classification table; `classifyVaultFailure(error)` also recognizes socket and connection errors from the vault client's transport (`subc`). Only reviewed connection/timeout/route-unavailable codes permit transport fallback. A transient action by itself does not permit reuse. All unknown codes, malformed replies, account refusals and adapter shutdowns fail closed and discard the kept receipt. For injected adapters whose connect fails before `getScoped`, throw **`new ClaustrumUnreachableError()` only for an unreachable transport**; never wrap shutdown, cancellation, validation errors or vault refusals. This marker preserves `ClaustrumConsumerError.kind === 'unavailable'`: no new error kind needs handling. A fallback receipt adds optional `fromKeptReceipt: true`, not a new error. Custody-only hosts must call `retain(currentRosterRows)` after roster updates, `forget(credentialId)` on removal/decline/rebinding, and `close()` when enrollment authority is no longer `vault`. The consumer does this automatically, including observing peer roster changes before dispatch.

Except for the transient refresh fallback above, an answered refusal, identity contradiction, missing enrollment, roster removal/rebinding/disable/decline, or disconnect immediately discards the affected receipt (discovery refusals and missing enrollment files clear all custody receipts). A **401 using a kept receipt** discards it, performs **no retry and no vault report**, and logs that it was not reported. That account needs a successful fresh vault read before it can send again. Direct custody hosts must still call `reportFailure` on that 401; the shared rotation predicate also refuses retries of kept receipts. `keptReceiptState()` on consumer or custody returns a frozen `{ active, since }` summary, with no identity or bearer material. An outage logs one warning and recovery logs one info line, both containing only a fixed reason class, never a route, account identity or token. During an outage, kept sends kick a non-blocking `list_scoped` probe, at most once per second and with at most one probe in flight across sends and timers; the send never waits for discovery. A failed send-triggered probe does not increase the backoff or delay the next send-triggered probe beyond that one-second limit. The idle recovery path still starts after 2 seconds, doubles its delay on failure up to 30 seconds, and uses an unreferenced timer that `close()` cancels. `close()` also prevents new probes and ignores late probe answers. Listing is supported even without watches and does not fetch bearer material; watch recovery would still require a confirming list. A successful probe or any other successful vault call (including watch acceptance) ends the outage; an answered probe refusal also ends it and applies the existing discovery drop rules. The next authorization fetches a fresh receipt/version from the vault. Recovery resets the probe delay to 2 seconds. Loggers may implement optional `info`; otherwise recovery uses the default info logger.

**Outage callbacks.** `onTransportLost` fires once per outage recorded by custody, and `onReachable` fires only when a vault answer clears that outage. Use optional `onFirstAnswer` for logging when the plugin warned that the vault could not be reached before custody existed, such as when a hosted accessor was missing. It fires once per custody on the first vault answer, even if custody did not record an outage or rejects a returned receipt (for example, because it lacks an identity assertion). An answered refusal counts; a local refusal before a vault RPC does not. A shared hub notifies its open members on that one first answer; members that join later do not get a replay.

Fresh OAuth reads still demand `minTtlMs` 300 000 and refuse a served token with less validity; API keys have no TTL demand and may have no expiry. A 401 on a freshly fetched receipt is retried once only when another fresh `get_scoped` serves a new record version of the same credential and account; final 401 reports retain the exact failing version and enrollment authorization. 429, 402 and 5xx are never reported. After a reported 401 the consumer refreshes the roster in the background so cold accounts leave routing before the next poll.

**Enrollment.** Propose and poll run only in `ClaustrumEnrollmentManager.reconcile()`, which setup calls; `ClaustrumConsumer` never enrolls, and a missing token fails a send with `not-enrolled`. The request secret is written (0600, under the `ceremony` lock beside the state file) before the propose call, so a restart between propose and poll resumes the poll, and a crash before the request id is saved re-proposes with the same secret (the vault returns the same request id). The token is written before the pending state (and its secret) is replaced. Terminal codes `invalid_params`, `pending_exists`, `not_found`, `already_consumed`, `superseded`, `stale_generation` block the ceremony and scrub the secret whatever action the client reports; `pending_queue_full` is always retried; other codes follow the client's action. The token and state directory is created 0700 and an existing one with group or other bits is tightened to 0700; files must be owner-only regular files (no symlinks) under no group- or world-writable non-sticky ancestor.

**Exclusive vault mode.** Each unit of work—requests, background ticks, menu renders and sidebar writes—checks `enrollmentAuthority(paths, proposedName)` when it starts. An approved enrollment selects vault accounts exclusively; local accounts are neither used nor touched. Disconnect is the reverse transition and selects local accounts. Work already in flight when the mode changes may finish, and a local refresh that completes after the switch still persists its successor because the previous refresh token has been spent. Consumers observe the switch within their enrollment-file poll interval. An unreadable enrollment refuses with a fixed message rather than choosing either account source.

**Disconnect (0.13.0).** `disconnectClaustrumEnrollment(paths, proposedName)` is the disconnect for every plugin; none deletes the enrollment files itself. Removing the token alone is not a disconnect: an approved state without a token is still vault mode and refuses, by design. Under the same `ceremony` lock `reconcile()` and `resetClaustrumEnrollmentState` take (held elsewhere: `busy`, nothing deleted), it refuses state that names another consumer (`wrong-consumer`, both files unchanged), then removes the token and then the state, and `enrollmentAuthority` reports `local`. A crash between the two deletions leaves an approved state without a token, which is still vault mode (refusing, never falling back), and calling it again finishes. It returns `idle` when neither file exists, removes nothing else in the directory, and removes the token without parsing it, so a corrupt token does not block it. A malformed state file (bad JSON or wrong shape, which makes `enrollmentAuthority` report `unreadable`) is removed too: the path is per host, so the file is this host's, and disconnect is the remedy the plugin names for `unreadable`. A state file that fails the safety checks (symlink, wrong owner, not owner-only) refuses with `unsafe-file` and both files stay, because it is not provably this host's. It never contacts the vault: the enrollment stays approved there until the operator revokes it, and a later Connect starts a new ceremony. A pending request is abandoned the same way. `resetClaustrumEnrollmentState` still clears only terminal state and still refuses while a token exists. Replaces openai-auth's unlocked removal of both files.

**Discovery and the view cursor.** `list_scoped` returns `view`, a digest over this consumer's visible credentials, grants, state and identity, not over `record_version`. `onRoster` fires once per view change (the first roster included); a token refresh never fires it. An absent `account_id` is no claim, not a failure. A record the consumer cannot use (empty id, duplicate id, blank identity, empty state) is skipped with a `logger.warn('skipped malformed vault record', { credentialId, reason })` (a safe id, omitted when the id itself was unusable, and one of four fixed reasons) and the rest of the list is used. Such a reply is incomplete: the roster records `complete: false` and `rejected` (the same id and reason pairs), and no previous member the reply does not account for is removed. A member is unaccounted for when its record was rejected, or when any rejected record has no usable id (it could be any of them). An unaccounted member of a live account stays one of its aliases; an account with no member listed stays as its last good projection marked `stale`. A credential the same reply lists under a live account is taken out of every stale row (the next remaining member becomes the stale row's credential), so one credential is never authorized or quota-recorded under two account bindings; a stale row left with no member is dropped rather than kept as unavailable (the primary hook reads the inventory, not stale rows, so it is unaffected). Several records logged into the same provider account collapse into one row (active first, then the existing binding, then by id), listing the rest as `aliases`. No record plays the part of a primary login: the record named `oauth:<provider>` is an ordinary pool account. The discovery lease (`claustrum-roster`, 30 s, renewed) covers the list call and the commit; a run that lost it is refused at commit, a peer holding it means the last committed roster is served, and a failed list or custody switching off mid-run writes nothing.

**Route ids.** `<routePrefix><credentialId>` plus `~<10 hex of sha256(identity)>` when the account is known; a reserved local id gets a numeric suffix. A route keeps its id and quota while its credential keeps the same account (an identity learned for the first time counts as the same account); a credential that now logs into a different known account gets a new id and no quota. A record listed without an identity keeps the last account it was known to log into (as representative or alias), and the row is marked `unclaimed`: the omission is neither proof of continuity nor of replacement. When the account comes back the route continues; when a different known account appears, it is a replacement and inherits no route id, quota or decline. A record that claims the account is preferred as representative over one only remembered as belonging to it.

**Receipt identity.** A receipt's `accountIdentity` is what it is bound to: the vault's assertion, else the plugin's parse of the token, else the roster's expectation, and `accountIdentitySource` says which (`asserted`, `parsed`, `expected`, `none`). `assertedCredentialId` and `assertedAccountIdentity` hold only what the served reply itself said and are never filled from the roster or a parse; `expectedAccountIdentity` is the roster's account at request time. With `requireAssertion` a receipt is refused (`identity-unasserted`) unless the reply asserts the credential id and the expected account and the roster's account is known; a different asserted account is `identity-changed`. Receipt validation (safe-integer record version, serving margin), the fresh `get_scoped` per physical attempt, the one bounded 401 replay on a different version of the same credential and account, and reporting against the failing send's own receipt are unchanged by this.

**Seats of one workspace (per-person grouping).** Several people can sign in to one provider account: the seats of a ChatGPT Business workspace all share one `accountIdentity` (the workspace), so by default they collapse into one row and the second seat is never used. claustrum-client 0.27.2 decodes the vault's optional `personId` beside the account, and the consumer passes it through on `VaultCredential.personId`, on `VaultRowFacts.personId` (what a classifying family sees) and on receipts as `assertedPersonId` (the served reply's own claim, never filled from the roster). Absent means the vault does not know the person yet (it learns it the next time it reads that sign-in's token, and rows served from another computer's vault never carry it); it never means "the same person".

Set `groupByPerson: true` on `ClaustrumConsumer` (or on `ClaustrumDiscoveryHub`, for every member) to treat each person as their own account. Within one account: when no sign-in names a person, it groups exactly as without the option; when exactly one person is named, sign-ins naming none join that person's row, as before, and the row carries `personId`; when two or more distinct people are named, each person gets their own row (its own route id, quota and position) carrying `personId`, and a sign-in naming no person could be any of them, so it joins no row, never routes, and is listed (sorted credential ids) in the roster file's `heldUntilPersonKnown`. A plugin can show those as waiting for the vault to identify the sign-in; once the vault names the person, the next projection adds it to that person's row. A person's row keeps the previous row of the same person, else the account's row from before it split (the seat whose credential served it first), and never another person's row. A decline made on a person's row records that `personId` and covers only that seat; a decline without a person (written earlier, or for a row with no known person) still covers the whole account, and a row whose person is not known is matched by every decline of its account. Insula readings match the route's person (below). Pass the same `groupByPerson` to `resolveVaultPrimary`: when main's record is not active, its fallback then stays inside main's own person's seat, never another person's credential and never a sign-in held for having no person. The served-identity checks (fresh authorization, the 401 retry, `sameAccount`, `requireAssertion`) still compare the account, not the person. Without the option nothing changes: grouping keys, checks, the roster projection and every file written are byte for byte what they were, even when the vault sends `personId` (anthropic-auth's Claude rows already do). On the hub the option enters the roster key only when true, so turning it on moves members to a new roster directory. An older common-auth reading a file written with the option keeps a row's `personId` (it ignores it), drops `heldUntilPersonKnown`, and reads a person decline as covering the whole account, which declines more, never less.

**Usage Limits readings per person.** Usage Limits adds an optional `personId` to its entries: while any sign-in of a workspace has no person it sends one merged entry without `personId` (the whole workspace), and splits into per-person entries only once every sign-in has one. With `groupByPerson`, `lookupInsulaQuotaForRoute`, `cachedInsulaQuotaForRoute` and `cachedInsulaQuota` match on the route's (or receipt's asserted) person: the entry naming that person, else the account's entry without a person, never an entry naming a different person; a route whose person is not known takes only an entry without a person. `InsulaQuotaSource.lookup` and `current` take the same rule through an optional `InsulaPersonMatch` argument. Without the option an account takes its first entry, as before. common-auth never asks Usage Limits to spend a saved limit reset (`usage.use_saved_reset`), so it has no `person_id` to send there and no `person_required` refusal to handle.

**Primary hook.** The library has no main. A plugin that keeps a host-owned main calls `resolveVaultPrimary` with its filtered inventory, whether it is complete, the previous verified binding, the request's expected account (on the request path) and the record id that holds the role. Main follows the account that record claims; another credential of that same account may serve it when the record is not active, and no credential of another account is ever promoted. A complete inventory without the record is `absent` (`authorize('main')` should fail; ordinary fallback routing is unaffected but must not be renamed main). A rejected primary record (`malformed`), a record without an identity claim (`unclaimed`), or a reply with a rejected record of unknown id or `complete: false` (`incomplete`) is `unavailable`, never absent, and hands back the last verified binding untouched; continuing to serve it still needs a fresh receipt that matches it (`requireAssertion`). A known different account is `ready` with `replaced` set to the previous binding: the plugin drops quota, profile, backoff and cache affinity owned by that account and fences outstanding observations, while the logical route and the host slot or device identity stay. A request whose expected account is no longer main's is `unavailable` (`identity-changed`).

**Declined-account interlock.** The consumer keeps declines in the roster file, keyed by account (or credential id while the account is unknown), never by record version. A decline follows the provider account: an entry made while the account was known matches every credential id and alias that logs into that account, so relabelling, a new alias, or removal and return keep it declined. A credential id that now logs into a different known account does not match; that account has its own policy, and the declined account's entry is kept (entries are never pruned). While the account is unknown on either side the entry matches by credential id. `accept` lifts every entry that declines the accepted route's account and credential ids, and leaves a different account's entries alone.

**Host slot.** In custody mode the host slot holds `custodyPlaceholder(provider)` (an OAuth-shaped value with an empty access token). `assertHostSlotMatchesMode` fails closed on a real login in the slot under custody (anthropic-auth's behaviour, and the answer to openai-auth #173: serving either the host login or the vault would silently pick one of two accounts the user may not mean, so the plugin refuses until the user leaves custody or removes the login) and refuses the placeholder in local mode; `assertNotCustodyPlaceholder` guards a local refresh.

**Differences from each plugin today.**

- anthropic-auth: no main and no `oauth:anthropic` convention in the library; the plugin keeps its main through `resolveVaultPrimary` with `primaryCredentialId: 'oauth:anthropic'` and `requireAssertion: true`; the roster lives in its own file instead of anthropic's account config, so `disabledAccountIdentities` becomes the account-keyed interlock (same account-level semantics) and a declined account no longer lifts when a local row is re-enabled; a row with no identity is accepted (anthropic refused the whole inventory), but under `requireAssertion` it is not served; a malformed record is skipped instead of refusing the list, and the reply is then marked incomplete and removes nothing; `fetchQuota`/`fetchProfile` become the plugin's `dispatch` closures through `send`; the provider-specific `ScopedRetrySite` union becomes a string; logging goes through an injected logger; host enrollment paths come from a plugin-supplied state directory instead of `XDG_STATE_HOME` and `*_ANTHROPIC_AUTH_CLAUSTRUM_ENROLLMENT_FILE`; poll `pending_queue_full` with action `gone` now retries; the enrollment directory is tightened to 0700.
- openai-auth: replaces handle-based custody entirely (handle files, `credential.get` by handle, its cache); vault accounts join the flat pool as routing rows. It leaves `requireAssertion` unset, so a vault reply without an account still serves (its JWT parse is recorded as `parsed`). `recordQuota` now requires the receipt: a caller that kept only `{ accountIdentity }` (the Pi runtime's token association) must keep the receipt, or at least its `credentialId`, `accountIdentity`, `expectedAccountIdentity` and `accountIdentitySource`, plus `personId` for per-person grouping. `pruneDeclined` is gone (no caller there).
- antigravity-auth: has no custody today; adopting is additive.

**Tests carried.** From anthropic-auth `packages/core/src/tests/`: every `claustrum-enrollment.test.ts` and `claustrum-scoped.test.ts` title, except `missing identity refuses the inventory instead of appearing as account removal` (contract change: replaced by `an absent identity is no claim, and a malformed record is skipped instead of refusing the inventory`); the `refuses invalid or changed serving identity` table lost its `{ accountId: undefined }` row for the same reason. From `claustrum-scoped-runtime.test.ts`, every title except `custodian-verified metadata keeps device identity stable without token input` (Claude Code device identity stays in anthropic-auth), `a peer replacing primary cannot leave an old still-valid alias authorized as main` (replaced by `a peer replacing an account cannot leave its old route authorized`) and `profile hydration uses a new scoped receipt and binds metadata to its provider identity` (replaced by `each send gets a new scoped receipt bound to its provider identity`). From `claustrum-scoped-roster.test.ts`: `identity replacement does not inherit quota, profile or route identity`, `fresh config mutation during discovery is preserved at commit`, `a delayed discovery that lost its lease cannot overwrite a successor inventory`, `discovery failure and switching to local during discovery never delete accounts`, `a replacement cannot reuse an unrelated pre-existing route id`; the rest test anthropic's account-config persistence and stay there, replaced here by the roster-file tests listed in sources.md. The mock daemon is anthropic-auth's `packages/e2e-tests/src/mock-claustrum.ts`, extended with enrollment, inventory overrides and a report hook; its scenarios run the real client over a socket in `test/claustrum/e2e.test.ts`.

**Declared limits.**

1. **Wire-malformed rows.** With claustrum-client 0.24 or newer, an undecodable row with a usable id is not a departure: the account is retained while healthy rows and confirmed departures still update the roster. A healthy sibling credential can take over the same account's route and quota; otherwise the last good row stays intact, and so does the access token the vault last served for that account, which the consumer keeps in memory to serve during a vault outage. If any undecodable row has no usable id, discovery fails without changing the last committed roster or dropping those receipts, but the reply still counts as a vault answer. Older clients still fail the whole list on a wire-malformed row, and every client still fails on a malformed envelope.
2. **Roster freshness and `onRoster`.** `readVaultRoster` rechecks file identity on every call. On Linux and macOS, `authorize` can reuse a roster for up to one second before rechecking it. A decline committed by this process applies to dispatch on the next read; a decline from another process can take up to one second to apply. `snapshot()` picks it up on a subsequent poll, but it does not fire `onRoster`, which follows the vault's view only. Windows still performs a full private-file read every time. Enrollment status and token checks still run on every request.

### ./opencode2

Multi-account auth on OpenCode 2 (`@opencode/*` GA, built against `@opencode/plugin` 2.0.21, an optional peer) through the host's own provider drivers and session hooks. The host keeps the transport: its HTTP client, its WebSocket and its own `previous_response_id` chaining. Nothing here opens a connection. The recipe was measured against a mock and against the real backend, where prompt caching was kept.

Runtime exports: `installOpenCode2Auth(ctx, adapter, options?)`, `registerOpenCode2AuthMethods(ctx, options)`, `placeholderCredential`, `placeholderSecret`, `isPlaceholderCredential`, `PLACEHOLDER_PREFIX`, `PLACEHOLDER_LIFETIME_MS`, `PLACEHOLDER_METADATA_KEY`, `VAULT_ACTIVATION_INSTRUCTIONS`, `AccountLimitError`, `AccountUnavailableError` (0.85.0), `OpenCode2AuthError`, `applyHeaderEdits`, `watchServerSentEvents`, `DEFAULT_MAX_RECORDS` (512), `MAX_RETRY_HOLD_MS` (3,621,000), `MAX_TERMINAL_HOLD_MS` (691,200,000), `ATTEMPT_HEADER` (`x-common-auth-attempt`). Type exports: `OpenCode2AuthAdapter`, `Attempt`, `AttemptOutcome`, `AttemptEndReason`, `AccountHeadersResult`, `ResponseAccount`, `OpenCode2HookContext`, `OpenCode2AuthInstallation`, `OpenCode2AuthEvents`, `OpenCode2AuthEventName`, `InstallOpenCode2AuthOptions`, `OpenCode2AuthLogger`, `ChooseAccountInput`, `ChooseAccountResult`, `RetryHold`, `RetryWake`, `RetryDisposition`, `RetryWaitThenReselect`, `AccountRequest`, `RequestScope`, `RequestKind`, `HeaderEdits`, `LimitSignal`, `EventVerdict`, `HostError`, `Transport`, `RetryReason`, `SelectingHook`, `OpenCode2AuthFailureKind`, `PoolAuthorization`, `PoolLoginMethod`, `RegisterOpenCode2AuthMethodsOptions`, `VaultActivationMethod`, `LoginContext`, `FormAnswer`, `ServerSentEvent`.

The local 429 API also exports the `RequestRateLimit` result type,
`formatLocalRateLimitMessage(resetAt, now)`, and its generic fallback text,
`LOCAL_RATE_LIMIT_MESSAGE`.

If installation fails, `installOpenCode2Auth` attempts to dispose every hook it already registered and rejects with the original installation error, even if a hook's disposal also fails.

**What a plugin supplies** (`OpenCode2AuthAdapter<Q, A>`, `Q` being the plugin's own quota reading and `A` its per-attempt value; the library never looks inside either):

| member | role |
| --- | --- |
| `providerID` | every hook is registered with `{providerID}`; other providers never reach the adapter |
| `chooseAccount({providerID, modelID, sessionID, agent, kind, previousAccountId?, rerouteFrom?, pinnedAccountId?, phase, choiceId, hostAttempt?, excluded?, wake?})` | commits the account for one attempt; `phase` is `'retry'` for the retry hook's advance choice (which may hold), `'request'` for every other call. The plugin admits and routes its `/store` pool rows with `/routing` here. Every returned account, including the refused account, is kept for the next attempt of that session and kind, which does not choose again except for a targeted hold's wake re-check. Another account reroutes at once; the refused account keeps the host's decision and wait. An explicit `{ hold: { delayMs } }` in phase `retry` instead commits the refused account with the adapter's wait (see below). `undefined` commits nothing to routing state (see below); on a request it refuses with kind `no-account`. After undefined or a throw in the retry hook, the host decides and the next attempt chooses with `previousAccountId` and no `rerouteFrom`. Calls are ordered within one session and kind only: while the retry-phase call of one kind waits, another kind of the same session can choose, recover and release, so key what a call reserves by session and kind |
| `dropChoice?({…chooseAccountInput, accountId})` | releases an unused kept choice exactly once with the full original choose input (including `phase`, `previousAccountId` and `rerouteFrom`) plus the returned account. Since 0.85.1 each `chooseAccount` call has its own `choiceId`, and `dropChoice` gets that of the choice it releases: a title and the main task of one session can have open choices at the same time, and a hold counts as one, too. Called for a final no-retry decision, an invalid hold delay, a non-shutdown execution terminal for an unpinned retry, a model or agent change, `forgetSession`, `session.deleted` or record eviction by `maxRecords`; never for a used choice or during disposal. Awaited before any later `chooseAccount` for the same session and kind, not for other kinds; errors are logged and swallowed |
| `accountHeaders({…scope, accountId})` | the credential and per-account headers as `HeaderEdits` (a string sets every spelling of the name, `null` removes it), or `{headers, attempt}` where `attempt` is the plugin's per-attempt value (a served credential receipt, say); called once per attempt, applied in `model.request`, `http.request` and `experimental.ws.handshake` |
| `rewriteRequest?`, `rewriteResponse?`, `rewriteHandshakeURL?` | optional URL/body rewrite before the account headers, body-stream/status rewrite after detection, WebSocket URL rewrite; each also gets `attempt` |
| `responseRetry?({…scope, accountId, request, response, attempt})` | optional retry policy immediately after `rewriteResponse`, with the final rewritten or unchanged response; returns `'leave'`, `'veto'` or `undefined`, synchronously or asynchronously, without changing `rewriteResponse`'s `Response \| undefined` result |
| `answeredBy?({request, response, attempt})` | optional, for an adapter whose own sender may move a request to another account after `rewriteRequest` (a bridge that retries a 401/403 on the next account): runs first in `http.response` and returns `{accountId, data?}` for the account that actually answered, or `undefined`; see "Adapter-internal account change" below |
| `rewriteWebSocketFrame?({…scope, attempt, frame})` | optional rewrite of every outgoing WebSocket frame of the provider, from `experimental.ws.send`; returns the frame to send or `undefined`. It must be a deterministic function of the frame, stable per session; it may add `input` items or settings fields but must never alter, drop or reorder the items the host put in `input`, nor touch `previous_response_id` (see below); `attempt` is `undefined` for a frame no attempt can be tied to, and the rewrite still runs |
| `quotaFromHeaders?(headers, status, attempt)` | quota in HTTP response headers |
| `limitFromResponse?({status, headers, body(), attempt})` | an account-level refusal from an HTTP response before streaming; `body()` reads a copy |
| `inspectEvent?({transport, data, event?, attempt})` | one SSE event's `data` or one WebSocket frame → `{outputStarted?, quota?, limit?, done?, error?}`; `done` (last event of the response) or `error` (the response failed) ends the attempt |
| `limitFromError?(error, attempt)` | a refusal recognised only from the error the retry hook receives |
| `onAttemptEnd?(attempt, {status?, outputStarted, limit?, error?})` | called once per attempt when it ends (rules below); `error.reason` is `failed`, `cancelled` or `abandoned`, absent when the response completed whatever its status. The retry hook waits for it to settle |

Options: `gateOnPlaceholder` (opt-in request ownership, below), `hostCredentials` (values that must never reach the wire on owned requests; default `[placeholderSecret(providerID)]`), `maxRecords`, `logger` (`{warn}`), `hostRetryLimit` (default 10) and `enforceRequestExclusion` (default false).

**Shared-limit channels (additive).** Plugins map `./limits` decisions onto the
chooser and response/event seams; the installer does not select a preset or
parse provider policy. Existing account-id, untargeted `RetryHold` and
`undefined` results retain their meaning.

- `ChooseAccountInput.hostAttempt` is the host's next-attempt label in phase
  `'retry'` and the consumed retry's label on a wake call; ordinary request calls
  omit it. The first retry is labelled 2. `hostRetryLimit` is the number of host
  retries, so the adapter uses `hostRetryLimit + 2 - hostAttempt` as remaining
  retries, including the retry being decided. The installer also enforces the
  budget: with fewer than one remaining, a hold, wait/reselect or reroute releases
  its choice and leaves the host's decision. **Since 0.54.0**, plugins get two more
  hold opportunities on the default ten-retry schedule: all labels 2 through 11
  may hold, while label 12 is outside the schedule and is refused.
- `RetryHold.hold` additionally accepts `target`, `checkpoint` and
  `kind: 'hold' | 'terminal'`. A queued hold with a target always releases its
  reserved choice and calls `chooseAccount` in phase `'request'` with
  `previousAccountId`, `wake: { target, checkpoint?, kind? }` and `hostAttempt`
  before fetching account headers, whether the target is future, equal to now
  or already past. The plugin performs the [wake re-check](#limits), then
  returns the held account, another account or a refusal. Terminal waits omit
  the prompt-cache bound; a hold without a target keeps the legacy queued path.
- `RetryDisposition` is `{ hostRetry: 'leave' | 'veto' }`: it reserves no account.
  A veto is sticky for the attributed attempt. `inspectEvent` can carry
  `hostRetry`, and `responseRetry` can return `'veto'` after `rewriteResponse`
  to forbid host replay of a formatted refusal even without a recognised limit.
  It receives the final response on the same attempt; `'leave'` or `undefined`
  keeps the existing retry policy, including any earlier veto. `rewriteResponse`
  still returns only `Response` or `undefined`, synchronously or asynchronously.
  Ownership, mixed-session and ambiguous-attribution fences still run first; a veto never
  grants control over another caller's request.
- `RetryWaitThenReselect` is `{ waitThenReselect: { delayMs, kind? } }`. It reserves no
  account or routing pin, asks the host for one bounded delayed retry, then
  chooses afresh in phase `request`. It requires retry phase after an account
  limit or local 429, no output and sufficient host budget. Only after a local
  429 does `kind: 'terminal'` allow a full reset wait up to `MAX_TERMINAL_HOLD_MS`.
  After a provider refusal, `kind` has no effect and `MAX_RETRY_HOLD_MS` still applies.
- In phase `request`, `{ rateLimited: { retryAfterMs, reason, resetAt? } }` answers with a
  local 429 when no account can serve. `retryAfterMs` must be finite and positive.
  The installer clamps the reply's retry headers to 1 second–15 minutes and
  writes its own message, with no account details. Pass the earliest reset
  among eligible accounts as epoch milliseconds in `resetAt`: the reply shows
  it rounded up to the next UTC minute if it is finite, in the future and at most
  `MAX_TERMINAL_HOLD_MS` away, or uses the generic message otherwise. The
  installer logs the machine-readable reason without
  calling account quota, limit or usage hooks. This works only for HTTP on
  OpenCode 2.4.4 or newer, where the request draft has its own `response` property.
  Older hosts and WebSocket fail with `no-account`, as does Thalamus, where
  routing owns the wait. Other non-string request results still act as `undefined`.
- After a local 429, the retry choice receives `localLimit: { retryAfterMs, reason, resetAt? }`
  instead of `previousAccountId` or `rerouteFrom`. An eligible account retries
  at once with its own headers; `hold` does nothing because there is no account
  to hold. `undefined`, a throw, or `{ hostRetry: 'leave' }` keeps the host's decision;
  `{ hostRetry: 'veto' }` stops the retry. Ownership, output and retry budget
  rules still apply.
- `ChooseAccountInput.excluded` is a readonly snapshot of account ids refused
  by earlier reroutes of the logical request, supplied in both phases. Only a
  reroute adds the refused account: a hold or wake does not. Enforcement is
  opt-in; with `enforceRequestExclusion: true`, a choice naming an excluded
  account warns and becomes no choice (host decides in retry phase,
  `no-account` in request phase). With enforcement off, legacy choices are
  honoured, but retrying a local 429 still rejects an excluded account.

**Request-token limitation.** OpenCode exposes no logical request/turn id. The
installer gives a pending retry's token to the first later attempt of the same
session and kind. Concurrent binding warns and retains exclusions, but a new
concurrent request can inherit them; if an unrelated attempt consumes the
pending retry first, the actual retry starts a fresh token and loses them.
Attempt end alone does not retire the token: an error-status response can end
before retry, and a plain `done` after an earlier recorded limit is not success.
Retirement occurs on logical success without any limit/error, a final no-retry
decision/veto, a fresh token after an un-retried terminal failure, cancellation,
forgetting/session deletion, or idle cleanup of its queued retry. These channels
do not promise a host retry after the host's own budget or ownership fences
have ended it.

**Request ownership (opt-in since 0.11.8).** Auth plugins must enable `gateOnPlaceholder: {credential(headers: Headers): string | undefined}` to act only when the user chose their own login method. OpenCode 2.0.22 does not expose the selected connection or method on request hooks: `model.request` runs before auth, while the transport hooks see the prepared credential for that request. The extractor must read that credential from the supplied headers, not reread `connection.active()` or other global login state. The installer compares the extracted secret byte for byte with `placeholderSecret(adapter.providerID)`: no prefix match, placeholder parsing, metadata test or provider-wide takeover. After a successful plugin login, `registerOpenCode2AuthMethods` waits for the plugin's `onLogin` callback to save the real account in its pool, then returns only the placeholder to the host. The placeholder is a synthetic marker, not a provider-issued credential, so it cannot authenticate an upstream request.

**Login method ownership.** Register the plugin's OAuth methods under method IDs it owns; do not replace an existing host login such as a built-in ChatGPT method. After a user signs in through the plugin's method, the plugin stores the real account in its pool and returns OpenCode a placeholder: a synthetic, non-provider credential that keeps the login method connected in the host. Refresh renews only a placeholder belonging to that integration and refuses every other credential, so an existing host login stays stored as-is. To import an existing login, read it through `ctx.integration.connection` instead of claiming its method ID or relying on refresh to convert it.

For an OpenAI bearer header:

```ts
await installOpenCode2Auth(ctx, adapter, {
  gateOnPlaceholder: {
    credential(headers) {
      const value = headers.get('authorization')
      return value?.startsWith('Bearer ') ? value.slice(7) : undefined
    },
  },
})
```

For an Anthropic `x-api-key`, return `headers.get('x-api-key') ?? undefined`; if the driver instead uses Authorization, extract that prepared secret with the same literal bearer-scheme check. An adapter supporting both must choose the header its driver uses for that request, rather than treating an unrelated header as authorization. Scheme removal is the extractor's responsibility; the installer neither parses nor partially matches the secret.

With this option, `model.request` makes no changes and chooses no account. Each owned HTTP send or WebSocket handshake chooses its own attempt at the transport hook, so even concurrent HTTP attempts of the same session and kind need no correlation header. No internal mark is exposed to intervening plugins. The legacy path without the option still sets `ATTEMPT_HEADER` in `model.request`; intervening plugins can see that internal mark, and the transport hook strips it before dispatch.

A different credential (API key, host OAuth bearer, absent value, or placeholder with extra bytes) passes through with the same URL, headers, body and request object; this transport creates no attempt, adapter callback, event, response rewrite or attribution. It still contributes foreign transport history that can affect later retries in a mixed session. With `refuseMisplaced`, a header containing the placeholder with extra bytes is instead a placement refusal. Ownership is checked anew on every transport call, so switching logins takes effect on the next request. A non-owned handshake also disables outgoing frame rewrites and incoming frame attribution for that session and kind, even if an older owned attempt remains held. Owned sockets still rewrite every frame, including after the previous attempt ended: the host builds incremental turns using `previous_response_id` from its own unmodified history, so the adapter must apply the same deterministic edits at every frame boundary (see the WebSocket rewrite policy below). Forgetting a session clears socket and latest-transport ownership, but retains foreign ownership history for delayed retries under a reused session id; only disposing clears all ownership history.

Owned-only transforms reuse the existing adapter seams: put HTTP endpoint and body rewrites (including removing OpenAI `max_output_tokens`) in `rewriteRequest`, WebSocket endpoint changes in `rewriteHandshakeURL`, session/account headers such as `session-id` in `accountHeaders`, and WebSocket body edits in `rewriteWebSocketFrame`. Do not make provider-wide edits in separate `model.request` hooks. All these seams now run only for owned traffic when gated. Account refusal fails locally at the transport hook before dispatch, and the wire guard still refuses any placeholder left after account headers are applied. On gated requests the placeholder is always forbidden, even if `hostCredentials` is customized. Without the option, account choice, headers, rewrites, attribution and retry behavior are unchanged from 0.11.7.

**Placement refusal (opt-in).** `gateOnPlaceholder.refuseMisplaced?: (header: string) => string` counts every header containing the provider's exact placeholder before account selection. If any carrier exists, exactly one must carry it and `credential(headers)` must return that secret; otherwise `OpenCode2AuthError` with kind `placement-refused` and the callback's message stops HTTP or WebSocket before `chooseAccount` or `accountHeaders`. With this option only, `rewriteHandshakeURL` runs before account headers are applied to the handshake draft, so an origin refusal cannot leave a served secret in it. Without the option, including openai-auth, anthropic-auth and antigravity-auth's existing installations, placement and handshake success/failure order are unchanged.

**Mixed-ownership compatibility change.** The retry taint intentionally changes every `gateOnPlaceholder` installation, including openai-auth and anthropic-auth, not just claustrum-auth. Owned-only sessions still reroute as before. Login switches, title/compaction calls with another credential, per-request user keys and opt-in placement refusals all taint a session, even without overlapping calls. In particular an opencode-go session mixing OpenAI-shaped owned models with Anthropic-/Google-shaped refused models loses account failover. The host retains its backoff and give-up decisions for account failover and holds for that session's remaining lifetime. `session.deleted` and exported `forgetSession` do not clear foreign history: an already-sent foreign call can retry after the id is reused. A reused mixed id remains mixed until `dispose()` (normally process exit); a new session id is clean. Memory is two flags per session that saw foreign traffic, plus live owned-only sessions. The host's terminal execution events do not reset taint: no real-host proof yet establishes that every model request belongs to an execution period and that its terminal event arrives before the next period's transport hooks. A failure before any transport hook is outside this taint. Treating an opt-in placement refusal as neither owned nor foreign would need proof that the real host preserves the installer's error identity in retry, which is not yet established.

**Same-account recovery (opt-in).** The optional `retrySameAccount` adapter callback is exempt from the taint: with an attributable attempt, no output and the latest transport owned, it may request an immediate retry even in a mixed session. The callback receives the known route (`SameAccountRetryInput` extends `AccountRequest`), host error, retry count, optional already-recorded `limit`, and `continuation: 'interrupted-read'` when it is gating a continuation after output rather than a retry (a continuation needs unmixed ownership; see Interrupted HTTP output below), and returns `{accountId}` (`SameAccountRetryResult`) or `undefined`; another account ID is ignored. The adapter must keep the same credentialId and accountIdentity, using only a newer vault record version, a different local access token for the same subject, or another path to the same provider with the same credential (relay to direct, for example). Credential material is opaque to the installer; it checks the account ID and pins the next matching request to that account without calling `chooseAccount`, while obtaining fresh `accountHeaders`. Use `input.limit.reason` to consume the credential prepared once by a response/frame trigger; without a limit, the callback can handle `input.error` itself. `limitFromError` is not run ahead of the callback in a mixed session. Recovery runs at most once per attempt and never on its own follow-up attempt, preventing chains; only the continuation of an interrupted read can repeat (see below). This recovery neither reroutes nor applies a hold, and does not commit a choice requiring `dropChoice`. Instead `dropSameAccountRetry(input)` releases unused returned recovery state on rejection, session revocation, idle cancellation, route changes, forgetting/deletion or eviction, with the original input and returned account ID, and is awaited before a later selection of the same session and kind; calls for other kinds may overlap. A declining or throwing callback cleans its own uncommitted state. Adapters without the callback keep the existing behavior.

**An account that can't serve until a person acts (0.85.0).** When the credential store refuses one login for good, `accountHeaders` throws `AccountUnavailableError` with the text for the person. Nothing was sent and no limit was met, so no hold or limit follows. The installer releases the choice (`dropChoice`, or `dropSameAccountRetry` for a recovery on the same account), adds the account to `excluded` for the rest of this logical request, including the host's retries of it, and calls `chooseAccount` again in phase `request` with the same signal. `unavailableAccountId` names the account on that call and only there. The other fields are as in the choice before, without `wake` and `hostAttempt`. This covers every attempt that asks for headers: a fresh choice, one kept for a retry, and a retry on the same account before output. An excluded account that is named again is released, whether or not `enforceRequestExclusion` is set. The request fails with the adapter's own error when no other account is named, when the request continues a reply already shown (`pinnedAccountId`), and in mixed sessions. A local rate limit as the answer works as on a first choice. Don't throw it for a refusal that passes by itself: moving a chat rewrites its prompt cache.

**Interrupted HTTP output.** After output, the installer preserves the host's continuation decision and delay only when the attributed attempt lost its read (its HTTP body reader actually rejected, or its WebSocket response gave output and no terminal frame), the host reports a transport error, `retrySameAccount` approves the same usable identity, no limit/payment signal or adapter veto exists, ownership is unmixed, and `hostRetryLimit` has room. The next request reuses that account without `chooseAccount`; a pending continuation whose model/agent changes or whose session becomes mixed fails at dispatch instead of choosing afresh. The pin outlasts the continuation's own attempt: if that ends before output, including when the host cancels the body at its own read timeout or the body closes empty, a host retry stays on the account or is refused (it still asks `chooseAccount`, with `pinnedAccountId` naming that account, and any other answer is released and ends the turn). One case lifts the pin: the continuation itself meets a limit that the adapter marks `exhausted` (`LimitSignal.exhausted`, only for a limit the provider confirmed until a reset) before it shows output. Then `chooseAccount` is asked without `pinnedAccountId` and another account may go on with the reply, which the host continues in a new assistant message. The same happens when `accountHeaders`, or `retrySameAccount` for a reply already shown, throws `AccountLimitError` with an `exhausted` limit, for an adapter that knows before the send that the account is used up: `chooseAccount` is asked at once, also for a request that continues nothing, and the request fails with that error only when no other account comes back. If starting a continuation fails because `accountHeaders` or `chooseAccount` threw anything else, the retry hook ends the turn, so the reply can't move. A completed reply, user interrupt, session deletion or vetoed retry leaves the next prompt free to choose. The trace reason is `continue-same-account`. Outside mixed sessions, a missing/declining callback, changed identity, or any other after-output failure still refuses with `output-started`. Sessions with both owned and foreign transports retain the existing host-decides behavior even after output; the plugin neither vetoes the host's retry nor sets up this continuation there. Same-account recovery is attempted at most once per attempt. The follow-up request of a recovery before output is not recovered again. The follow-up request of a continuation can continue again only when it also streamed output and then lost its read before a terminal event (`done`); `hostRetryLimit` bounds the chain. This exception is available to every installation with that callback; no new option is required.

The coverage is deliberately narrower than the host's: clean-but-incomplete streams still refuse, and so does an HTTP body that the host cancels at its own read timeout. An unfinished WebSocket response continues: the host only sends before it reads, so its transport error after output without a terminal frame means a lost read. Published `@opencode/core` 2.2.3 `dist/chunks/usage-limits-egzae5dw.js:206-211` and 2.2.5 `dist/chunks/location-dtwq3btp.js:206-211` classify `Transport.operation === 'read'` and `InvalidProviderOutput.classification === 'incomplete-stream'`, but the retry hook receives neither field. They are dropped in 2.2.3 `dist/chunks/usage-limits-m027q5yz.js:61-66,123-132` and 2.2.5 `dist/chunks/location-5410tw2w.js:61-66,123-132`; the serialized error is passed to the hook in 2.2.3 `dist/chunks/usage-limits-vsqvcqta.js:27-35`. The installer does not infer either field from error wording. In both hosts `Continue` records a synthetic continuation instruction and allocates a new assistant message rather than replaying the original request (2.2.3 `dist/chunks/usage-limits-693ajvae.js:269-312,344-352`; 2.2.5 `dist/chunks/location-pn0wtb08.js:269-312,344-352`).

**What it gets.** `installOpenCode2Auth` registers `model.request`, `http.request`, `http.response`, `experimental.ws.handshake`, `experimental.ws.receive` and `retry`, holds every attempt still needed for attribution (`maxRecords` of them at most, oldest abandoned and dropped first, cleared on the host's `session.deleted` event or `forgetSession`), and returns `{on, accountFor, forgetSession, size, dispose}`; `accountFor(sessionID, kind)` names the account of the newest attempt of that session and kind (each attempt's own account is on its handle), `size` counts held attempts. Every event that belongs to an attempt carries it as `handle` (`retry` already uses `attempt` for the host's retry count). Events: `select` (with the hook that picked), `quota` (attributed through the record, since neither headers nor frames name the account), `limit` (`via: http | ws | error`, with `outputStarted`), `retry` (`reason: reroute | hold | same-account | continue-same-account | output-started | no-account | host-decides-last-account | host-decides`, host and final decisions; `host-decides-last-account` is a limit before output with no other account to reroute to, `host-decides` no recognised limit). Listener errors are logged and swallowed. The retry hook awaits every `limit` listener before asking for the retry, so a plugin that records the rate-limit mark there has it in place when `chooseAccount` runs again.

**Attempts (library decision).** An attempt is one physical send: `{attemptId, providerID, modelID, sessionID, agent, kind, accountId, transport, data, reboundFrom?}`, created when the account is chosen, in `model.request`, or in `http.request`/`experimental.ws.handshake` when no attempt is waiting for that send (the host skipped `model.request`, or a second send of an attempt that already went out). `transport` is `undefined` until a transport hook has carried the attempt. `data` is what `accountHeaders` returned as `attempt`. Several attempts of one session and kind can be open at once (two concurrent `generate` calls of one session, say), each on its own account. The attempt is handed back on everything that belongs to it, and attribution follows fixed rules, so an event that cannot be tied to an attempt reaches no adapter callback and no listener rather than a wrong one:

- a send belongs to the attempt `model.request` started for it. The hooks name only the session and kind, so `model.request` marks its headers with the attempt (`ATTEMPT_HEADER: attemptId`); the host builds both the HTTP request and the WebSocket handshake from the headers `model.request` leaves (checked on 2.0.22 by the placement contract), so `http.request` and `experimental.ws.handshake` find their attempt by that mark and remove it before anything else sees the request (`rewriteRequest` included): it never reaches the wire, and the WebSocket, which the host keys on the handshake headers after the hook, is still reused. A send without a mark (a host or plugin that dropped it) goes to the newest attempt of its session and kind if that one has not gone out yet, as before marks existed, with one `warn` when several attempts were waiting; a mark naming an attempt of another session or kind is ignored;
- an HTTP response belongs to the attempt whose `http.request` produced its request object, and its body events to the same attempt. A response on any other request object is dropped (one `warn` per installation): the host hands `http.response` the very object the `http.request` hooks left, so another object means a later plugin's hook replaced it, and nothing proves which send it answers. Recency cannot: an earlier attempt's send may still be in flight, and its late response (or an older credential version's 401) would land on the newer attempt. The mark cannot do it either, since it is gone from the request by then. If another plugin must replace the request, its `http.request` hook has to run before this installer's, which then registers the object it builds from that replacement;
- a WebSocket frame names no attempt, so attribution there stays serial per session and kind: a frame belongs to the newest open attempt of its session and kind that went out over WebSocket (its handshake ran). An open WebSocket attempt is abandoned as soon as a newer attempt of its session and kind begins (`model.request`) or goes out over WebSocket (its handshake), because the host runs one exchange at a time on a session's socket and nothing in a frame could tell two exchanges apart; a frame after a newer `model.request` but before its handshake goes nowhere. Two WebSocket exchanges of one session and kind overlapping on the wire therefore cannot both be attributed: the earlier one stops receiving frames at the later one's handshake, and any late frame of it would be read as the later one's;
- the retry hook names the session, agent and model, but not the kind, so it judges the attempt chosen as described under the retry policy, and hands that attempt, and no other, to `limitFromError` and the `retry` event.

An attempt ends once: an HTTP body read to the end, errored (`failed`) or cancelled by the host (`cancelled`, with `outputStarted` as observed); an HTTP response with an error status or no body, at once, with its status, so the end does not depend on whether the host reads an error body (the host does read it); an event verdict with `done` or `error`; a transport hook (or `answeredBy`) that throws (`failed`); or `abandoned`, when it can no longer be observed: it was on WebSocket, or the retry hook had already judged it, when a newer attempt of its session and kind began; another attempt of its session and kind went out over WebSocket; its session was forgotten; it was dropped for space; or the installation was disposed. A newer attempt does not abandon an HTTP attempt still waiting for its response, nor one chosen in `model.request` and not yet sent: either may still be answered, and its response names it. The host has no hook for a WebSocket closing or a turn being cancelled on WebSocket, so such an attempt ends `abandoned` at the next of those points; a plugin should flag `done` on the provider's terminal events so a WebSocket attempt ends when its response does.

**Adapter-internal account change (library decision).** An adapter whose own sender can move a request to another account (a bridge behind `rewriteRequest` that answers a 401 or 403 from the chosen account by retrying on the next one) supplies `answeredBy`. It runs first in `http.response`, before quota, refusal, output and end detection, and returns the account that actually answered (`{accountId, data?}`, read from whatever the sender reports, a response header say) or `undefined`. A different account rebinds the attempt: `accountId` becomes the answering account, `reboundFrom` the chosen one, and `data` is replaced when the answer carries the key. The response's quota, refusal, stream events, end and any retry reroute are then attributed to the answering account, once; the chosen account gets nothing from this response, and what the sender saw from it before moving on (the 401 itself) never reaches the installer, so the adapter accounts for it where it saw it. If `answeredBy` throws, the attempt ends `failed` and the response hook fails: the installer cannot know whose response it is, so it attributes it to no one. Rebinding was chosen over letting the adapter mark a response as already accounted for: a bypass would leave the response's quota, refusal, output detection and the retry reroute to every adapter to rebuild, while a rebind keeps that machinery and only corrects whose account it describes. A rebind applies to HTTP responses only; a WebSocket exchange has no response object to report it on.

**Cancellation and disposal.** Every adapter hook receives a `signal` (in a trailing context argument for positional hooks). It aborts when the installation is disposed, or when the HTTP request signal aborts if the hook has one. Pass this signal into credential and routing waits so they can stop promptly. The installer has no separate API for cancelling an attempt. What each path reports through `onAttemptEnd(attempt, outcome, context)` and what it leaves behind:

- the host cancels an HTTP response body (the user stops the turn while it streams): `error: {reason: 'cancelled', message?}`, the message being the host's cancel reason when it gave one, with `status`, `outputStarted` and `limit` as observed;
- the host aborts an HTTP send before any response, or a WebSocket closes or is cancelled mid-response: no hook tells the installer, so nothing is reported then. A WebSocket attempt ends `abandoned` with `a newer attempt of its session and kind began` (or `… went out over WebSocket`) at the next attempt of its session and kind. An HTTP attempt stays open until the retry hook judges it and the next attempt of its session and kind abandons it, or until one of the points below; a newer attempt alone does not end it, since it might still be answered;
- `forgetSession(sessionID)`, or the host's `session.deleted`: every held attempt of the session ends `abandoned` with `its session was forgotten`, and the session's pending retry information (the next attempt's `previousAccountId` and `rerouteFrom`) is dropped;
- the record bound: the oldest held attempt ends `abandoned` with `dropped to keep the record bound`;
- `dispose()`: stops admitting adapter work and aborts the installer signal. The only new adapter call is `onAttemptEnd`, once per open attempt with `abandoned`, `the installation was disposed`, and an already-aborted signal. Disposal clears pending retry information and listeners, waits up to two seconds for in-flight adapter work and attempt cleanup, then removes the hooks. OpenCode waits for disposal before loading the replacement; the grace leaves room in the five seconds plugins budget per disposal step. The installer discards results that arrive after disposal starts. Plugins must release any reserved choices or recoveries in their own dispose: the installer does not call `dropChoice` or `dropSameAccountRetry` during disposal.

The installer does not abort the host's request. Before disposal, an abandoned attempt's response is attributed as usual without reporting its end twice. Once disposal starts, an owned `http.response` handled by the retired installer becomes a fixed plain-text 503 with `Retry-After: 0`; the discarded provider body is cancelled without waiting, and no raw response or provider detail reaches the host. Foreign responses pass unchanged, and outgoing frames on owned WebSockets are refused with `no-account`. A response already handed to the host can keep streaming without further adapter callbacks or listeners.

Per-attempt values belong in `data`, not in headers: the host keys a session's WebSocket on its handshake headers, so a header that changes per attempt opens a new socket every turn and loses incremental continuation. With a per-attempt handshake header on 2.0.21, the second turn used a new socket with no `previous_response_id` and the full input. The attempt mark does not count: the host keys the socket on the headers the handshake hook leaves, and the installer removes the mark there (verified on 2.0.22).

**WebSocket frame rewrite (library decision).** The host chains turns by diffing its own request as it was before `experimental.ws.send` ran, so a rewrite applied uniformly to every frame keeps `previous_response_id` continuation incremental; a rewrite that alters, drops or reorders the host's `input` items, changes `previous_response_id`, or is applied to some frames and not others, leaves the server's view out of step. Items the rewrite adds become part of the server's history, which the host never re-reads on an incremental turn, so adding (for example a settings update just before a new user message) keeps the follow-up turn incremental. The hook therefore rewrites every frame of the provider, attributed or not.

That guarantee is narrower than history equivalence. "Add-only" keeps the host's order and its continuation; it does not make a history replayed in full after a reconnect equal the history accumulated incrementally. Incrementally, each frame carries only the new items, so a deterministic insertion made in every frame lands at every network boundary of the accumulated history; a full replay is one frame, and the same rewrite inserts the item once. The server-side histories, and their cache prefixes, then differ after every reconnect. A rewrite that only adds or changes settings fields is unaffected. An adapter that inserts `input` items must prove, for its own insertion, that the accumulated incremental history equals the rewritten full replay (including across tool loops), or accept the divergence and name its cost (a cache miss and a different prompt after each reconnect). The placement contract's frame-rewrite scenario checks continuation on a reused socket, not this equivalence.

**Retry policy (library decision).** With `gateOnPlaceholder`, the retry hook does nothing unless the session's **latest transport** (HTTP or WebSocket) was owned, leaving the host's decision untouched after a switch to an API key. OpenCode 2's retry draft carries no request, kind, credential or socket identity. The installer therefore keeps a conservative session taint: once both an owned and a foreign transport of this provider have appeared, in either order, retry emits `host-decides` and neither selects an account nor reads a limit from the retry error. This includes owned attempts still selecting or already ended. When the latest transport was foreign, the retry hook returns without emitting a `retry` event. Mixed ownership is checked again before error attribution and immediately before publishing a decision after account selection; a reserved retry choice is released and no pending retry is stored if foreign traffic arrived during the wait. Limits already attributed before foreign traffic appeared remain noted. An HTTP response whose request object matches the one produced by this installer's `http.request` hook still has its limits attributed to that attempt. When that latest transport was owned and the session has never mixed credentials, the existing attempt-selection heuristic below applies. The retry hook carries no request kind, no output flag and nothing naming the call it retries, so the installer's retained attempt records supply each call's kind, observed output status and account. Only attempts of the session with the retry draft's agent and model are candidates, because OpenCode gives the hook the same agent and model as the request's other hooks. The host runs the hook only for primary requests and compactions (checked in the source of 2.2.7 and 2.6.7: a failed title is dropped, and generated text is retried without plugins), so titles and generated text are candidates only when no primary or compaction attempt with that agent and model is held. An attempt that another running retry hook call is still deciding about is no candidate. When none is left, the hook changes nothing and emits no event, as without any attempt. Of the candidates it judges the newest refused attempt not yet rerouted; else, among those whose kind is `primary` (all of them when none have that kind), the only one, or the newest that failed (error status, failed, cancelled or abandoned, or no account) and was not yet judged, or the only one still open, or the newest. With two or more open and none of these to tell them apart it judges none: it keeps the host's decision, emits `retry` with `reason: host-decides` and no account or handle, and leaves every attempt as it was, since deciding for one could reroute or end the other. When it asks the host to retry, the next attempt of the judged attempt's session and kind (the host's retry runs `model.request` again) gets that attempt's account as `previousAccountId`, and `rerouteFrom` when it rerouted; no other attempt of the session sees either. Before output, a recognised limit makes the hook call `chooseAccount` itself with `phase: 'retry'`, `previousAccountId` and `rerouteFrom` naming the refused account. Every account id it returns commits the next attempt's account. Another account returns `{retry: true, delay: 0}` whatever the host decided, including errors it deems final (`usage_limit_reached`), with `reason: reroute`. The refused account keeps the host's decision and wait (`retry-after` or backoff), with `reason: host-decides-last-account`. In either case, the next attempt of that session and kind uses the kept account without calling `chooseAccount` again. An account that becomes unavailable in that gap still serves the retry: its refusal is judged by the retry hook like any other, never turned into a `no-account` refusal. An undefined answer or a throw (logged with `warn`) keeps nothing: the host decides, reason `host-decides-last-account`, and a retry after its wait calls `chooseAccount` once with `phase: 'request'`, `previousAccountId` and no `rerouteFrom`. A kept choice that will not be used is released through `dropChoice` before any later choice for that session and kind: the installer's computed decision is no retry, the host retries with another model or agent (which chooses afresh), the session is forgotten/deleted, or its record is evicted. The incoming host veto is not final until the installer has considered rerouting; the hook API exposes no post-pipeline callback for overrides by later plugins. Outside mixed sessions, after output the hook permits only the guarded same-account continuation described above; other after-output failures return `{retry: false}`. Mixed sessions leave the host's retry decision untouched even after output. A request refused for having no account returns `{retry: false}`; anything else keeps the host's decision.

An undefined answer commits nothing to routing state: no consumed retry entry, no queued choice, and no session pin created, moved or deleted. Maintenance any request may do is allowed: refreshing a credential to check that an account is usable, and recording quota readings, since both are idempotent and the next call would do them anyway.

**Same-account hold (opt-in).** `ChooseAccountResult` adds `RetryHold`, shaped as `{ hold: { delayMs: number } }`, beside the existing account ID or `undefined`. An explicitly typed adapter opts in as `OpenCode2AuthAdapter<Q, A, ChooseAccountResult>`; the third type parameter defaults to `string | undefined`, preserving the return type seen by existing adapters' direct callers. Inline adapters passed to `installOpenCode2Auth` accept the full result without an extra annotation. Code that captures the installer's adapter parameter into a variable typed as the default `OpenCode2AuthAdapter` (including installer mocks) must widen that variable to `OpenCode2AuthAdapter<Q, A, ChooseAccountResult>`: the installer can receive hold-capable choices even when the capturing code does not use them. The object cannot be confused with an account ID and needs no duplicate account identity: it always refers to `rerouteFrom.accountId`. An adapter returning a hold commits a queued choice for that account without moving its routing pin. The installer returns `{retry: true, delay: delayMs}` with retry reason `hold`; a hold without `target` keeps the legacy path, reusing that choice without calling `chooseAccount` again, subject to the existing model and agent checks. A hold with `target` instead takes the targeted wake path described under Shared-limit channels. A hold returned in phase `request` selects no account and is treated as `undefined`.

The delay is the adapter's own Retry-After, including its per-session jitter. For cache-bound holds (`kind: 'hold'` or omitted), finite, non-negative values at or below `MAX_RETRY_HOLD_MS`, **3,621,000 ms** (one hour plus the maximum 21-second jitter), are rounded up to integer milliseconds. Larger, negative, NaN or infinite delays release the queued choice and keep the host's decision; they are not shortened into a premature retry. Each accepted hold is one `{retry: true, delay}` decision consuming one host retry, never a segmented chain or an in-hook sleep. `LimitSignal.retryAfterMs` remains informational: neither an ID nor `undefined` implicitly asks for a hold or replaces the host's wait.

**Since 0.54.0**, terminal holds (`kind: 'terminal'`) may last up to `MAX_TERMINAL_HOLD_MS`, **8 days (691,200,000 ms)**, allowing a seven-day quota reset plus margin without relying on the prompt cache. Plugins should use terminal holds only for an explicit user opt-in to wait for reset. The same finite, non-negative validation, rounding, choice release on refusal and host retry budget apply; targeted wakes still revalidate the account, credential and identity before dispatch.

A hold overrides the host's `{retry: false}` **only for a recognised account-level limit before output in an untainted session**. Recognition remains the adapter's responsibility through `limitFromResponse`, `inspectEvent` or `limitFromError`; the installer does not guess from an arbitrary error message or HTTP status. This lets a recoverable usage-window refusal (`usage_limit_reached`) wait even when the host misclassifies it as final. Without such a limit the adapter is not asked for a retry choice and the host's false stands. An attempt with no account is refused rather than retried. Limits still cannot continue after output; only the lost-read exception described above can. When a session has both owned and foreign transports, account failover and holds remain under the host's control without consulting the adapter. An `undefined` result from `chooseAccount` in the retry phase commits no next account and leaves the host in charge.

Unused holds use the normal `dropChoice` lifecycle with the original retry input and the refused `accountId`: model/agent mismatch, record eviction, or forgetting/deletion releases the choice exactly once. The installer listens for `session.execution.succeeded`, `session.execution.failed`, and `session.execution.interrupted`; interruptions with reason `shutdown` release nothing. Retry cleanup is serialized with the choice work of each request kind of that session, considers only retries queued before the installer observed the event, and never revokes in-flight selections. An interrupt with reason `user` releases even post-output retries and clears the session's WebSocket-to-HTTP fallback guards so the next message gets a fresh account choice. A retry hook still running at that interrupt queues nothing: it records the limits it learned, releases any recovery or choice it had obtained exactly once, and returns `{ retry: false }` without a retry event. OpenCode doesn't identify the run that ended, so a very late user interrupt can let a newer reply switch accounts, or lose its retry, if that reply has already failed and reached its own retry hook before the installer sees the interrupt. Other terminals release only unpinned retries and keep fallback guards. Account records, and the record that a session has used both owned and foreign transports, are not cleared. With no event subscription, an embedder must call `forgetSession` on cancellation. The installer never sleeps or starts a private retry loop: the host owns the wait and cancellation.

A terminal event names only the session, not the run that ended. So if one run's terminal reaches the installer after the next run has already queued a pre-output hold, cleanup releases that newer hold too. Keeping holds across terminals instead would let a hold from a stopped run steer the next prompt. Losing a newer hold only means a fresh account choice before any output, never a shown reply moving accounts.

If a pinned WebSocket continuation fails without a reply frame, the next owned request of that session and kind stays on the same account or is refused. An HTTP fallback and its host-approved retry after a transport failure before response headers stay on that account. The guard clears on the first WebSocket receive frame if HTTP has not taken over, or on the response to the HTTP attempt that did. It also clears if the installer refuses the guarded request before sending it: a later prompt can choose freely, but a retry still carrying the same logical request cannot switch accounts. A user interrupt clears the guard and prevents a handshake already selecting credentials from restoring it. Forgetting or deleting the session, or disposing of the installation, also clears the guard.

**OpenCode 2.0.32 bound.** At tag `v2.0.32`, `packages/core/src/session/runner/retry.ts:31-38` caps provider-requested Retry-After at 15 minutes **before** invoking hooks. That cap does not apply to plugin hook results: lines 88-90 accept any finite, non-negative hook delay and round it up to integer milliseconds. Thus the host does not truncate a 920,000 ms hold; the installer's independent `MAX_RETRY_HOLD_MS` and `MAX_TERMINAL_HOLD_MS` bounds limit adapter input on Windows, Linux and macOS. The real-host placement suite (pinned separately to 2.0.22) also exercises a short same-account hold after a usage-limit veto.

**Host credential (library decision).** The plugin's pool is the authority; the host holds only a placeholder OAuth credential, `{access: refresh: 'common-auth-placeholder.<integrationID>', expires: now + 1 year, metadata: {commonAuthPlaceholder: true}}`, so the provider stays catalogued. `registerOpenCode2AuthMethods(ctx, {integrationID, methods: [{method, authorize(answer)}], onLogin(result, {integrationID, methodID}), label?, now?})` registers each method through `ctx.integration.transform(editor => editor.method.update(...))`. A method's `authorize` returns the host's `{url, instructions, expiresAt?, mode: 'auto' | 'code', callback}` except that `callback` resolves to the plugin's own login result; the helper awaits `onLogin` (the pool write) and only then hands the host a placeholder, so a failed pool write fails the host login and stores nothing there. Host-driven `refresh` returns a fresh placeholder and never calls the plugin. A real credential stored earlier under one of these method IDs is replaced by a placeholder at its first refresh; a plugin that wants to import such a login reads it through `ctx.integration.connection` first. The installer refuses (`host-credential-on-wire`) any HTTP request or handshake that still carries a placeholder after the account headers are applied.

**Vault activation method (0.13.0).** With `gateOnPlaceholder`, the plugin acts only on requests whose prepared credential is its placeholder, and a pool login method is the only other way to get one into the host, at the cost of a local account. A host in vault mode (`enrollmentAuthority(paths, name) === 'vault'`) must use and touch nothing local, so `registerOpenCode2AuthMethods` takes `vault?: {method, activate(context), instructions?}` (`VaultActivationMethod`; `context` is the `LoginContext` `{integrationID, methodID}` that `onLogin` also gets). The method is registered beside the pool methods under its own ID, and choosing it in the host's login picker calls `activate` and hands the host the same `placeholderCredential` under the vault method's ID. It never calls `onLogin`, so nothing is written to the pool. When `activate` throws, the host login fails with the error's message and the host stores nothing. Host-driven `refresh` renews only a placeholder of this integration stored under the vault method's ID, without calling `activate`, and refuses anything else (`This login method refreshes only its vault placeholder; choose the plugin's vault login method again.`).

OpenCode 2.0.22 has no login method that needs no user step (OAuth expects a page, a key method a typed secret, a command method a program), so the vault method is an OAuth method whose `authorize` returns `{url: '', instructions, mode: 'auto', callback}`, `callback` resolving once `activate` has. The host accepts it as is: `Attempt.url` is a plain `Schema.String` (`@opencode/schema` 2.0.22 `dist/integration.js:58-65`), and the server runs an automatic callback as soon as the attempt starts and stores its result. `opencode auth login` prints the instructions, tries to open the URL only on a terminal through an opener that refuses anything but http(s) and ignores that refusal, then polls the attempt until it completes; a failed attempt ends the command with the plugin's message. The TUI login dialog draws the link and the instructions only for a non-empty URL (an empty one shows just "Waiting for authorization…"), opens a browser only when the user presses `o` (the same opener, which refuses an empty URL), and polls the attempt the same way. The CLI path, success and refusal, runs in the placement contract; the TUI path was read from the 2.0.22 bundle and not driven.

*Vault-only host recipe.* A plugin that supports vault mode registers its vault method next to its pool methods and refuses in `activate` unless the host is in vault mode, with a fixed message that carries no credential:

```ts
await registerOpenCode2AuthMethods(ctx, {
  integrationID: 'openai',
  methods: [codexLogin], // the pool methods, unchanged
  onLogin: writeToPool,
  vault: {
    method: { id: 'openai-vault', type: 'oauth', label: 'Use vault accounts' },
    async activate() {
      if ((await enrollmentAuthority(paths, hostName)) !== 'vault')
        throw new Error('This host is not in vault mode; sign in with a local account instead.')
    },
  },
})
```

It installs the request hooks with `gateOnPlaceholder` and serves owned requests from vault accounts only. In vault mode the user signs in with the vault method once; requests carrying the resulting placeholder are then the plugin's, and its pool stays untouched. The pool methods stay registered, and refusing them in vault mode is up to the plugin's own login code. A placeholder stored by the vault method keeps renewing after the host leaves vault mode; the plugin decides what to do with the owned requests then (normally refuse with no account).

**Recipe weaknesses that remain, and what a plugin does about them.**

- *WebSocket depends on `experimental.*` hooks* (`ws.handshake` for the identity, `ws.receive` for quota, output and refusals). The `opencode2-placement` CI job fails when any of them stops firing. The job runs the host version pinned in the test (`OPENCODE_CLI_VERSION`, 2.0.22); bump that pin to adopt a new host release only once the job passes on it, and treat a red job as a release blocker. The loopback proxy is the fallback if the hooks go away.
- *A refused WebSocket handshake switches the session to HTTP for good* (host source, untested). The ungated installer never throws in the handshake in normal flow: `no-account` is raised in `model.request`, before a transport is chosen. With `gateOnPlaceholder`, no account can be chosen until the prepared credential is available, so a refused owned handshake fails locally there and may trigger this host fallback. An adapter must still refuse locally when no account can serve; it must never send the placeholder to avoid the fallback. This fallback warning is based on host-source behavior, not a placement-test assertion.
- *Some WebSocket recoveries bypass the retry hook* (`previous_response_not_found`, `websocket_connection_limit_reached` go to a full resend). With ownership gating, these recoveries are checked and selected at the transport hook; without it they still run `model.request`, so the account choice applies; they just cannot be rerouted on a limit. Nothing to do beyond keeping `chooseAccount` honest about limits recorded from `limit` events.
- *The retry hook has no kind, headers or output flag, and stops being called after 10 retries in one step.* The installer tracks refusal and output itself; a pool with more than ten refusing accounts cannot be walked within one step. Concurrent requests of the same kind in one session each get their own attempt, account and response attribution, and the retry hook judges the one that failed; when two are still open and the failing one left no trace (a dropped connection on both, say), it cannot tell which the host means and keeps the host's decision. `accountFor` names only the newest. On WebSocket, attribution stays serial per session and kind (above).
- *Every account switch on WebSocket costs a new socket and a full, non-incremental request* (measured; caching recovers on the next turn). A plugin should keep a session on one account (sticky routing) and switch only on limits.

**Differences from each plugin's current behaviour.** All three plugins own their request path on OpenCode 1 (a loader `fetch`); here the host owns it and the plugin only edits headers, URL and body at fixed points. openai-auth: credentials and `chatgpt-account-id` go in `accountHeaders`, quota comes from the `x-codex-*` headers and `codex.rate_limits` frames through `quotaFromHeaders`/`inspectEvent`, and its in-fetch 429 failover becomes the retry-hook reroute; the host's main login slot holds a placeholder instead of the main account. For openai-auth's one attempt at a time, the wire, the account choice, quota attribution and retry decisions are unchanged by concurrent attempts; what changed is that `model.request` leaves the attempt mark among its headers for the hooks after it, and that an HTTP attempt aborted before any response, which the retry hook never judged, now stays open (ending at session deletion, the record bound or dispose) instead of ending `abandoned` at the next attempt of its session and kind. openai-auth reads only `status` 401 in `onAttemptEnd`, so neither changes what it does. anthropic-auth: its URL/body rewrite and its response-stream rewrite move into `rewriteRequest`/`rewriteResponse`, and a header the host adds that must not go out (an API-key header, say) is a `null` header edit; it is HTTP only, so none of the WebSocket weaknesses apply. antigravity-auth: its endpoint and body rewrite go in `rewriteRequest`; a sender of its own that moves a request to another account reports the account that answered through `answeredBy`; whether OpenCode 2 routes its models through a driver these hooks reach is not established here.

**Placement contract.** `test/opencode2/e2e/placement.e2e.test.ts` installs `@opencode/cli` 2.0.22 with npm into a scratch directory, bundles a test plugin built on this subpath, and runs the real host in server mode with isolated `HOME`/`XDG_*` against a loopback mock with two accounts, the host credential set to the placeholder. It asserts the bearer per account on HTTP and WebSocket, a switch mid-session, quota attributed to the right account, a reroute before output (WebSocket rate limit, HTTP usage limit the host would not retry), no retry after output (both transports), an HTTP 401 ending the attempt whose receipt went out on that request with its status and value, a frame rewrite that reaches every frame while the follow-up turn stays incremental on the reused socket, every choice made in `model.request`, that every HTTP request and every handshake reached the transport hooks carrying the attempt mark of an attempt `model.request` started for the same request kind (`primary` agent loop or auxiliary `title`), that the mark never reaches the wire, and that the placeholder never reaches the wire. The pin moved from 2.0.21 to 2.0.22 with no change to the scenarios; every one of them passes on 2.0.22. A separate gated case supplies a non-placeholder API key through provider settings non-interactively and proves the real host sends it unchanged, with no account selection, receipt, attempt mark, feedback, retry or end events. The existing account-placement scenarios remain ungated to pin compatibility. Two gated vault cases leave the provider with no configured key, register the test plugin's vault method alone, and sign in with it through `opencode auth login <provider> --server … --method <vault method>` without a terminal: on success the command reports the connection, the plugin's activation ran once and its pool login never, `GET /api/credential` lists only the placeholder (active, under the vault method's ID), and the next turn's requests are owned and carry the vault account; when activation refuses, the command fails with the plugin's message and the host lists no credential for the provider. It runs only with `COMMON_AUTH_OPENCODE2_E2E=1` (`COMMON_AUTH_OPENCODE2_E2E_CLI_DIR` reuses an existing pinned install), in the `opencode2-placement` CI job; its provenance rows are in `test/opencode2/e2e/sources.md`.
## Externals and staying entry wrapper

The verified fixture's surviving **npm package names** are `jsonc-parser` in both variants and `solid-js` in raw. The raw solid-js/store specifier belongs to the solid-js package; neither node built-ins nor encoded runtime IDs are installable dependencies. For a real plugin tree, convert every surviving bare subpath to its owning package and declare it explicitly. The default runtime set also uses `@opentui/core` and `@opentui/solid`; when those survive in raw, the plugin declares those packages, not their testing/components/jsx subpaths. Keep Solid pinned to 1.9.12 to match the host runtime. Library optional peers are not an assurance that npm supplies these to a bundled consumer.

When adopting into openai-auth, its package build invokes buildTui with `inline: ['@cortexkit/common-auth']` and builds raw/runtime separately. The staying `packages/opencode/src/tui/entry.mjs` imports loadTui **relatively from a returned selector copy**, not from a bare library specifier. It constructs caller-relative absolute file URLs for raw/runtime entries (for example new URL(relativeEntry, import.meta.url).href). Retain/publish that selector path and its closure; result.selector identifies its actual emitted filename. The host wrapper and emitted imports must resolve within the packed plugin with the library absent. Do not duplicate the selector or hard-code a hand-kept export list.

## Tests moving and adoption checks

The unchanged library titles and behaviour mappings live in sources.md. Openai moved groups are the 12 lock machinery tests, logger levels/safety/redaction, 18 port-file tests, 11 standalone-server tests, 3 client tests, six notification tests, and generic sidebar/preferences file machinery. Sidebar policy and host path tests, preferences schema/ordering policy, RPC integration and rpc-dir tests stay. Anthropic registry tests and baseline/polling watcher coverage are borrowed, not subtracted from openai counts; antigravity mechanisms are pinned by new library tests.

The adoption task records every openai test actually removed and every test added, preserves titles for moved tests, runs the plugin's full build/typecheck/lint/test gate and a one-time old-TUI/new-loader and new-TUI/old-loader compatibility check, and tests each packed consuming package in a clean project outside the repository. It verifies no installed common-auth remains, evaluates every non-host-only export, checks the host-only wrapper's relative specifiers, and drives the wrapper against harmless fixture entries. A workspace/file install failure is a stop, not an excuse to weaken the check. This campaign does not perform these adoption checks.

Quota and routing moved openai-auth titles (5809e38): every `sticky-routing.test.ts` title except one, two credit-budget titles from `sidebar-state.test.ts` plus its credit-budget fail-open `test.each` and three credit-budget admission titles from `integration.test.ts`, all as library-level tests in `test/routing/`. Not carried: `prefers the primary window, then snapshot, then cache entry timestamp` (the projection has no primary/snapshot split; replaced by `prefers the projection time, then the cache entry timestamp`) and `the credit reset competes with window resets for the earliest` (the library has no earliest-reset helper; each refusal carries its own gate's reset). Carried with changed assertions: exhausted `decideStickyBreak` decisions assert `window: { scope, label }` where openai-auth asserted `windowKey`, and `admission quota retains an exhausted-looking fallback after its reset passes` now asserts the credit-budget axis, because a window reading at 100% with a passed reset is refused at gate 4 in the library. The integration titles' request-path fixtures (sidebar file, fetch mocks) stay in openai-auth; the rest of `integration.test.ts` stays.

The `/store` tests (`test/store/`) are new library tests, not moved plugin tests; when openai-auth replaces its account-store writers with this subpath, it does so only after its own crash-and-race harness drives the same seams (`onStep`, `hold`, `onLockEvent`, `onLockStep`, injected `now`).

Since 0.2.4 a migrated openai-auth install needs no roster writer of its own: `/openai-account` reorder is `reorder(ids)`, and the auth menu's "delete all" is a loop over `remove(id, {protect})` for each roster id, passing the plugin's own `protect` (the predicate the plugin already applies to a single removal: it refuses an id the plugin reserves, such as its main row, or one its own pending-operation record still names) so such an id is refused (`row-protected`) and stays while the others go. Both pass the plugin's legacy locks as `extraLocks`. There is no bulk delete: each removal is its own locked operation, so a failure part-way leaves the rows not yet reached, each whole.

## D7 compatibility limits

1. **Unlocked old writers:** exclusion holds only among cooperating live-lease holders. In openai-auth baseline e6837be, setSidebarState directly queues doWriteSidebarState without a lock, while only its merged-write path takes sidebar-write. The moved merge-recheck loop is best-effort mitigation, not exclusion against that old path.
2. **Cross-plugin preferences protocol:** antigravity-auth baseline 44eb8fa uses the same preferences lock path, newline-free payload, and marker owner.json with ownerId/pid/createdAt. Live expiresAt detection interoperates, including newline-free payload with backdated mtime, but stale eviction protocols do not. Do not claim full stale-lock compatibility.
3. **Check-to-rename expiry:** assertOwned and rename are separate operations. A holder stalled after a passing check beyond lease expiry can overwrite a successor. Commit-time fencing would be required to close this window and is outside this campaign.

Observed check-to-rename expiry demonstration: the internal acquireRefreshFileLock uses clock 100, ttlMs 1000 and renew false. A stages its file, passes assertOwned in beforeRename, advances clock to 1101, lets B acquire/write/release, then resumes its own rename. The test is `a lease expiring after the pre-rename fence can overwrite a successor`.

```text
bytes after B's write: "{\n  \"writer\": \"B\"\n}\n"
bytes after A resumes: "{\n  \"writer\": \"A\"\n}\n"
```

1. **Crash windows, per operation (since 0.3.1).** A reader after a crash at any write step sees each row either entirely as before the operation, entirely as after it, as a same-account rotation whose identity is not yet recorded, or not routable (`candidate: false`) until a later write completes it; never a credential beside another account's identity or endpoint. The `before-*` steps run before the rename, so a crash there leaves that file as it was. Rule: the state file is written first and its stamp is checked against the config (see *Credential stamps and torn rows*). Each row is pinned by `test/store/torn.test.ts` (a fresh reader, a quota reading for the row as read, a pull fired by a fresh load, and the next write) and listed in sources.md.

   | operation | writes, in order | crash after the first write (`after-<first>-write`, `before-<second>-write`) | repair |
   | --- | --- | --- | --- |
   | `add` (new row) | state (credential, stamp at epoch 1; any leftover entry for the id dropped), config (roster row, entry) | a state entry no roster row names: no reader loads it, the pool is as before | a re-run `add` adds the row (`added`); `remove` of the id drops the entry (`completed`) |
   | `add` (roster row without credential, left by another writer or by 0.3.0) | state, then config (entry) only if the row had none | the row with its credential at epoch 1: whole | none needed |
   | `add` (fingerprint already held), `rotate` with nothing to record, a refresh learning nothing | state only | — | — |
   | `replace` | state (new credential, stamp at the new epoch with the binding), config (epoch, identity, endpoint, quota dropped, duplicates disabled) | torn: shown completed, never a candidate; `recordQuota` refuses it; in-flight work for the old epoch fails attribution | the next row write (any of `add`, `replace`, `rotate`, `disable`, `enable`, `remove`, `recordIdentity`, refresh, a pull capture) writes the config from the stamp; `load()` fires the pull of an enabled OAuth row; a re-run `replace` completes it, then bumps again |
   | `rotate` learning the first identity, or materialising an entry; a refresh learning the first identity; `recordIdentity` on a bound row without an identity (since 0.4.4) | state (rotated credential, or for `recordIdentity` the unchanged credential, stamped at the row's epoch with the identity being learnt in its binding), config (identity, entry) | since 0.4.4, when an identity is learnt: shown with the stamped identity, `torn`, never a candidate; without one (a rotate materialising an entry): the rotated credential, whole | the next row write (or the pull `load()` fires) records the stamped identity; before 0.4.4 the row loaded whole without the identity and the next refresh or `recordIdentity` recorded it |
   | `remove` | config (roster row and entry dropped), state (credential dropped) | the row is gone for every reader; a state entry no roster row names is left | a re-run `remove` drops it (`completed`); an `add` of the id drops it |
   | `disable`, `enable`, `recordIdentity` (on a row already holding the identity, or whose stamp is not bound), `reorder`, `updateSettings`, `initialize`, `recordQuota`, a pull's entry materialisation | config only | — (one atomic rename) | — |

   Before 0.3.1, `replace` wrote the config first and a crash between its writes loaded as a candidate holding the new identity or endpoint beside the old credential, at the new epoch, accepting quota for the new account; an `add` crash left a credential-less row that accepted a quota reading.
2. **Older writers and torn rows.** A stamp only says something beside the credential it was written with. An older writer (0.3.0, or a plugin's legacy store) that refreshes a torn row's token in place keeps the stamp but changes the credential, and one that rebuilds state entries drops the stamp; either way the row then loads as before 0.3.1, the new credential beside the config's old identity or endpoint. A 0.3.0 `replace` sharing the files can still leave its own config-first intermediate, which loads as it did. The guarantee holds while every writer of the files is 0.3.1 or later.
1. **Crash windows, per operation.** `add` writes config then state: a crash between leaves a row with no credential (never a candidate) that a re-run `add` with the same id completes at epoch 1. `replace` writes config then state: a crash between leaves the bumped epoch beside the prior credential; in-flight work for the prior epoch fails attribution, and a re-run `replace` completes it and bumps again. `rotate` writes state then config (only when it has an identity or entry to write): a crash between leaves the rotated credential with the old identity or entry, and the next refresh or `recordIdentity` completes it; with nothing to write to the config, a crash after the state write is completion. `reorder` makes one config write: a crash leaves the whole old order or the whole new one.
2. **Durable replace intermediate.** Work issued after a crash between `replace`'s writes captures the bumped epoch with the credential `replace` meant to retire, so its reading is attributed and applies; the re-run `replace` and the next reading supersede it.
3. **Foreign writers.** A writer outside the library can replace a credential in place (id, epoch and identity unchanged), or remove a row and re-add its id; a pull in flight across either applies to the successor until the next reading supersedes it. (Since 0.8.0 a removal or re-add made through the store, by any process, does not: see *What an attribution proves, and a reused id*.) A foreign write that bumps the epoch while a refresh is in the provider call makes the refresh fail attribution and discard its rotation.
4. **Id reuse.** When a library write drops the entry of an id absent from the roster, `add` of that id is refused (`id-removed`) for the rest of the process; a fresh process accepts it.
5. **Mixed versions.** An older writer that rewrites the config keeps `commonAuthPool` as an unknown top-level key and the recorded identity in `accountId`, so every row keeps its credential. An older writer's config rewrite drops a row's credential only if the roster row lost `type` or an api row's `baseURL`; the store always writes both. `authHeader` lives in the config only; one written to the state file does not survive an older roster write. The older writers' unbidden top-level keys (`main`, `claustrum.rowHistory`) survive library writes.

The supplied reference copy can be deleted after this library extraction: no inventory requires it to exist. Keep these committed documents for provenance and adoption scope.

Quota and routing limits (declared, each pinned by a test named in sources.md):

- **routing.mode default:** an absent or unrecognised `routing.mode` routes `ordered` in roster order; legacy readers of the same config default to `main-first`. Mixed-version pools therefore route differently until the mode is set explicitly.
- **Unknown stored window length:** a limit stored without `windowMinutes` sorts last and carries no length; openai-auth assigned 300/10 080 minutes by slot.
- **Third window:** no longer a limit; the sticky primitives weigh and classify every reading (see *Sticky-balanced* under ./routing).

**Store refresh identity continuity (0.9.0).** This adds a member to the refresh result union, so a caller that narrows the result (`status === 'rotated'`, else read `reason`) stops compiling until it handles `identity-contradicted`; that is why this release is a minor version and not 0.8.1. A provider returning a different identity for a row with a known identity produces `{status: 'identity-contradicted', rowId, expectedIdentity, returnedIdentity, credential}` rather than an ordinary rotation. The single-use successor is persisted on that same row, without relabelling it or merging it into a row for the returned identity; its stamp remains bound to the config's original identity, and the row loads bound-but-disabled, never a routing candidate. The disabled reason is `identity-contradicted: ` followed by JSON containing only `expectedIdentity` and `returnedIdentity` (no credentials). The disable transition is stamped in the same state write as the successor, followed by the config write under the existing transaction and row lock; once the successor is durable, every crash point loads it rotated+disabled, never rotated+enabled, and the next store write completes any interrupted config disable forward. A crash after provider exchange but before the first state rename still loses the in-memory successor and loads the old enabled row, exactly as an ordinary refresh does today; no local recovery marker can recover a token that never reached disk. This pre-existing exchange-before-persistence window is explicitly covered by the crash tests, not claimed to be solved. Plugins must handle this distinct outcome and must not propagate its credential as the old account: `onPersisted` is deliberately not called. Ordinary enable refuses with the distinct `identity-contradicted` failure kind; a routine disable also preserves this quarantine reason. Resolution requires the provider adapter to validate a replacement credential's identity, then call the existing replace path with that explicit identity. Replacement clears the quarantine (including interrupted-replace forward recovery) but leaves the row disabled until a separate enable; replacement without an identity does not resolve quarantine. The library cannot perform provider identity validation itself. Matching identities, unknown-to-known learning and absent provider identities retain existing rotation behaviour; unlike the earlier refresh behaviour, a known-to-different identity no longer silently serves the returned account as the old one.

### Store lock contention observations (0.10.0)

`onLockEvent` now receives `{type: 'contended', name, path}` after a real file-lock attempt finds a live owner, before the store retry delay. Each refused attempt emits an event; this is not a queue-entry notification or a promise that the next attempt will fail. Stale-lock takeover and successful attempts do not emit it. Eviction-marker contention alone does not emit it either. Lock names and paths use the same values as `acquired` and `released`. Delivery is synchronous, never awaited, and synchronous callback exceptions are ignored for all three events. Returned promises and thenables are not awaited; their rejections are absorbed and ignored, rather than surfacing as unhandled rejections. Asynchronous work an observer starts without returning it remains the observer's responsibility. Lease timing, polling, jitter and lock ordering are unchanged.

This is an additive runtime event but widens `LockEvent.type`: a consumer's exhaustive switch with a `never` assertion can fail typechecking until it handles `contended`. Consumers that treated every non-`acquired` event as a release must instead check `released` explicitly; acquisition/release ordering logs should filter out `contended`. Plugins need not supply a callback. Tests can use the refusal as a causal exclusion observation while the owner is still parked, rather than treating an elapsed window as evidence of exclusion. No tag or publication accompanies this addition.

### Renewal timer lifecycle observations (0.10.0)

The `/fs` primitive accepts the optional `onRenewalTimer?: (event: 'scheduled' | 'cancelled') => void` observer. Scheduling notifies after arming and unreferencing each one-shot renewal timer; cancellation notifies after clearing a still-pending timer on detected loss or release. Delivery is synchronous, never awaited, and isolates synchronous throws and returned promise/thenable rejections exactly like `onContended`; unrelated asynchronous work remains the observer's responsibility. This option is fs-primitive only: the store does not forward it. The `onStep` union and its existing awaited semantics are unchanged, as is the store's `onLockStep` control-barrier forwarding. The timer callback drops its handle when it fires, so a fired timer is never reported or cleared as a pending one; no lease interval, retry or release/join ordering changes.

A cancellation notification identifies a cleared pending timer, not completion of an in-flight renewal and not resolution of `whenLost()` after normal release. Scheduling alone cannot guarantee the timer remains pending later; use cancellation and actual timer-call evidence when testing cancellation.

### Awaited stale-lock removal barrier (0.10.0)

`./fs` acquisition's optional `onStep` now includes `stale-lock-observed`, awaited after the first liveness check and before marker mkdir, and `stale-lock-removed`, awaited after stale removal and the post-removal marker check, before exclusive recreation. Plugins need not supply this callback; without it acquisition behavior is unchanged. A callback may pause acquisition but does not reserve the pathname. Both are new members of the awaited `onStep` union, control barriers like the existing steps, not fire-and-forget observers: an exhaustive switch over `onStep` steps fails typechecking until it handles them, and an observer must ignore steps it does not recognise rather than read them as completion. A rejected `stale-lock-observed` callback ends the acquisition before the eviction marker is taken; a rejected `stale-lock-removed` callback ends it after the stale file is removed and before recreation, with the marker released. The deterministic acquisition tests verify refusal of a fresh occupied marker and preservation of a replacement lock owner during the second liveness check, exclusive-recreation failure and delayed retry. The existing 512-round contention smoke count is unchanged.
