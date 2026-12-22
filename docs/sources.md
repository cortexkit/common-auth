# Behaviour provenance

This table records the behaviour preserved when extracting shared machinery from the openai-auth, anthropic-auth and antigravity-auth plugins. A reference/ origin identifies a historical file in a supplied plugin snapshot, not a runtime dependency. new (neither copy) identifies library-specific behaviour rather than copied machinery. Test cells are unchanged bun:test titles; multiple behaviours may share a test. The common redaction set covers credentials independently of plugin identity; moved identity-redaction tests explicitly pass extraSecretKeys for chatgptaccountid, email, orgname and organizationname. Their failures do not imply those identity keys belong in the common set.

The quota and routing rows carry openai-auth titles from packages/opencode/src/tests/sticky-routing.test.ts, sidebar-state.test.ts and integration.test.ts at openai-auth 5809e38, rewritten as library-level tests over the quota projection (the integration titles went through the plugin request path; their equivalents call admission directly). Titles not carried, and carried titles whose assertions changed with the keyed quota model, are listed under the ./quota and ./routing adoption inputs in adoption-inventory.md.

The store rows (the `/store` account pool) are written fresh: no plugin had a shared account pool, so there are no plugin test titles to carry and their titles are new and their origin names the reference source a behaviour comes from, or new (neither copy). Their downgrade, mixed-version, lock and stamp rows run through a vendored copy of openai-auth's legacy store, `test/fixtures/legacy-openai-auth/accounts.ts`, taken from openai-auth `main` at commit 5809e38c335481199221b97c5af9a839693b274b (`packages/core/src/accounts.ts`; its last change to that file is 76c91238). Its entry points are `saveAccounts`, `mutateAccounts`, `withAccountStoreTransaction`, `saveAccountState`, `loadAccounts`, `migrateIfNeeded` and `isAccountStore`. Every private helper they reach (the storage, config and state normalisers and mergers, the account and quota normalisers, the roster-preservation and runtime-state helpers, `applyNewerTokenState`, `trustedRefreshStamp`, the save lock and its jitter, the JSON reader) is copied verbatim as contiguous line ranges of that file, each marked with its source range, so the copy is checkable as a diff against the commit. Only the import block is rewritten: the lock and atomic-write primitives come from this repository's `src/fs`, and `test/fixtures/legacy-openai-auth/stubs.ts` stands in for the custody symbols (`ClaustrumMode`, `CustodyTransitionState`, `custodyTombstoneKey`, `CUSTODY_OWNING_PROVIDER`, copied), the paths and provider types (copied), the logger (`createLogger`, stubbed silent) and the OAuth claim reader (`extractAccountId`, stubbed to return nothing). A trailing `export { isAccountStore }` exposes the private discriminator without editing it. The save-lock helper and the `mutateAccounts`/`saveAccountState` entry points also accept an optional test-only contention observer forwarded to the shared lock primitive; this observes real live-owner refusals without changing retries or writes.

The opencode2 rows (the `/opencode2` hooks on OpenCode 2's own drivers) are new: no plugin ran on OpenCode 2. The hook recipe they pin was measured against a mock and against the real backend. Their unit tests drive the hooks through a fake plugin context (`test/opencode2/fake-host.ts`). The placement contract tests in `test/opencode2/e2e/placement.e2e.test.ts` run the real `@opencode/cli` and need the network to install it, so they are skipped unless `COMMON_AUTH_OPENCODE2_E2E=1`. `scripts/check-sources.mjs` fails on any row whose test did not pass in the JUnit artifact, and a skipped test does not count as passed, so their rows live in `test/opencode2/e2e/sources.md`, which the `opencode2-placement` CI job checks against that job's own JUnit artifact.

| component | behaviour | origin | test |
| --- | --- | --- | --- |
| store | Staged refuse and duplicate prerequisites | new (neither copy) | staged replacement refuse preserves holder and duplicate requires both staging fields |
| store | Preparing a reserved account requires explicit refuse or stage-duplicate mode so an old account cannot be rotated accidentally | new (neither copy) | staged replacement stage with rotate refuses before locks and preserves holder |
| store | State-only replay retains stored epoch | new (neither copy) | staged replacement orphan replay preserves genuine epoch and stored state |
| store | Foreign orphan reservation | new (neither copy) | staged replacement foreign orphan different reservation refuses unchanged |
| store | Missing orphan reservation | new (neither copy) | staged replacement foreign orphan missing reservation refuses unchanged |
| store | Full provider metadata replay fence | new (neither copy) | staged replacement exact replay rejects changed provider metadata |
| store | Label replay fence | new (neither copy) | staged replacement exact replay rejects changed label |
| store | Exact identity absence replay fence | new (neither copy) | staged replacement exact replay rejects changed identity absence |
| store | Access token replay fence | new (neither copy) | staged replacement exact replay rejects changed access token |
| store | Expiry replay fence | new (neither copy) | staged replacement exact replay rejects changed expiry |
| store | API endpoint replay fence | new (neither copy) | staged replacement exact replay rejects changed endpoint |
| store | Enabled complete replay refusal | new (neither copy) | staged replacement exact replay rejects changed enabled shape |
| store | Exact disabled reason replay fence | new (neither copy) | staged replacement exact replay rejects changed disabled reason |
| store | Strict staged record parsing | new (neither copy) | staged replacement stamp parser rejects malformed reservation records |
| store | Add protect sees locked successor management | new (neither copy) | staged replacement protect add observes successor management under locks |
| store | Enable protect sees locked successor management | new (neither copy) | staged replacement protect enable observes successor management under locks |
| store | Disable protect sees locked successor management | new (neither copy) | staged replacement protect disable observes successor management under locks |
| store | Reserved enable fence | new (neither copy) | staged replacement reserved enable refuses unchanged |
| store | Reserved disable fence | new (neither copy) | staged replacement reserved disable refuses unchanged |
| store | Reserved refresh fence | new (neither copy) | staged replacement reserved refresh refuses unchanged |
| store | Reserved replace fence | new (neither copy) | staged replacement reserved replace refuses unchanged |
| store | Reserved rotate fence | new (neither copy) | staged replacement reserved rotate refuses unchanged |
| store | Reserved identity fence | new (neither copy) | staged replacement reserved recordIdentity refuses unchanged |
| store | Reserved quota fence | new (neither copy) | staged replacement reserved recordQuota refuses unchanged |
| store | Reserved provider state fence | new (neither copy) | staged replacement reserved updateProviderState refuses unchanged |
| store | Reserved ordinary add fence | new (neither copy) | staged replacement reserved add refuses unchanged |
| store | Reserved candidacy and pull exclusion | new (neither copy) | staged replacement enabled shaped reserved rows never route or pull |
| store | Staged removal fence expires at publication | new (neither copy) | staged replacement remove fence deletes reserved rows but never published rows |
| store | After protect accepts, a disable naming the replacement epoch and identity completes a replacement interrupted after its stamped state write | new (neither copy) | staged replacement attributed toggle still completes a proved torn replacement |
| store | Publication attribution validation | new (neither copy) | staged replacement publication rejects attribution unchanged |
| store | Publication fingerprint validation | new (neither copy) | staged replacement publication rejects fingerprint unchanged |
| store | Publication missing config reservation | new (neither copy) | staged replacement publication rejects missing reservation unchanged |
| store | Publication differing config reservation | new (neither copy) | staged replacement publication rejects different reservation unchanged |
| store | Publication stamp reservation validation | new (neither copy) | staged replacement publication rejects stamp reservation unchanged |
| store | Complete survivor order validation | new (neither copy) | staged replacement publication rejects order unchanged |
| store | Final enabled identity collision | new (neither copy) | staged replacement publication rejects enabled identity unchanged |
| store | Same secret cannot claim another identity | new (neither copy) | staged replacement publication rejects secret identity unchanged |
| store | Publication protect veto | new (neither copy) | staged replacement publication rejects protect unchanged |
| store | Required removed fingerprint | new (neither copy) | staged replacement publication rejects required fingerprint unchanged |
| store | Disabled final reason required | new (neither copy) | staged replacement publication rejects disabled reason required unchanged |
| store | Enabled final reason forbidden | new (neither copy) | staged replacement publication rejects enabled reason forbidden unchanged |
| store | Removed row cannot be reserved | new (neither copy) | staged replacement publication rejects removed reserved unchanged |
| store | Removed row must be bound | new (neither copy) | staged replacement publication rejects removed unbound unchanged |
| store | Removed row cannot be torn | new (neither copy) | staged replacement publication rejects removed torn unchanged |
| store | Disabled finalization and later enable | new (neither copy) | staged replacement disabled finalization releases reservation and later attributed enable works |
| store | Deduplicated identity lock and outside row preservation | new (neither copy) | staged replacement deduplicates same wire lock and leaves outside rows untouched |
| store | Middle lock wait sees refresh spending old secret | new (neither copy) | staged replacement waits behind middle row refresh and checks post refresh fingerprint |
| store | Key change bounded retry | new (neither copy) | staged replacement changed row keys retry once then refuse without publication |
| store | Before rename observer rejection | new (neither copy) | staged replacement before publication rename observer leaves old pool usable |
| store | Before rename lease loss | new (neither copy) | staged replacement before publication rename lease leaves old pool usable |
| store | Removed-id memory advances only after rename | new (neither copy) | staged replacement removal refused before rename does not retire id in memory |
| store | Forward cleanup never revalidates committed plan | new (neither copy) | staged replacement after publication rename resumes only receipt cleanup |
| store | Operation id digest fence | new (neither copy) | staged replacement reused operation id refuses a different plan digest |
| store | An already committed roster change finishes cleanup from its saved plan hash, even when a newly opened store demands token fingerprints from new plans | new (neither copy) | staged replacement receipt replay never revalidates a committed plan |
| store | Opt-in durable config writes fsync file and directory | new (neither copy) | staged replacement durable publication and receipt sync file and directory only |
| store | A failed directory sync after rename leaves a committed receipt and remembers the removed ids | new (neither copy) | staged replacement directory sync failure still records the irreversible rename |
| store | Permanent committed and cleaned receipt retention | new (neither copy) | staged replacement keeps every committed and cleaned receipt permanently |
| store | Child process crash before staged config completion | new (neither copy) | staged replacement child crash after add state resumes exact replay at genuine epoch |
| store | Child process crash after roster decision and attributed orphan cleanup | new (neither copy) | staged replacement child crash after publication resumes with attributed orphan removal |
| tooling | Source checker excludes skipped, failed and errored synthetic cases | new (neither copy) | source checker excludes skipped, failed and errored synthetic cases |
| tooling | Source checker decodes XML titles and strips describe prefixes | new (neither copy) | source checker decodes XML titles and strips describe prefixes |
| tooling | Source checker rejects empty tables and unmatched cells | new (neither copy) | source checker rejects empty tables and unmatched cells |
| tooling | Source checker matches exactly two cells from the real four-test JUnit fixture | new (neither copy) | source checker matches exactly two cells from the real four-test JUnit fixture |
| tooling | Installed range checker enumerates root and workspace globs and rejects drift | reference/openai-auth/scripts/check-installed-ranges.mjs | installed range checker enumerates root and workspace globs and rejects drift |
| tooling | Local dependency checker fails as unchecked on an empty scan | new (neither copy) | local dependency checker fails as unchecked when it finds no package.json |
| tooling | Local dependency checker rejects outside file dependencies | new (neither copy) | local dependency checker rejects an outside file dependency |
| tooling | Local dependency checker allows in-repo file and workspace dependencies | new (neither copy) | local dependency checker allows in-repo file and workspace dependencies |
| tooling | Local dependency checker rejects outside bun.lock dependencies using workspace-relative specs; package resolutions are skipped because they omit the original spec | new (neither copy) | local dependency checker rejects an outside bun.lock dependency |
| fs | Classifies ENOENT EINVAL and ENOTDIR as lost marker races | reference/openai-auth/packages/core/src/refresh-file-lock.ts | classifies ENOENT EINVAL and ENOTDIR as lost marker races |
| fs | Acquisition writes private newline-terminated owner bytes | reference/openai-auth/packages/core/src/refresh-file-lock.ts | acquisition writes private newline-terminated owner bytes |
| fs | Eviction marker has a private distinct evicter identity | reference/openai-auth/packages/core/src/refresh-file-lock.ts | eviction marker has a private distinct evicter identity |
| fs | Reads expired legacy owner.json despite a fresh directory mtime | reference/openai-auth/packages/core/src/refresh-file-lock.ts | reads expired legacy owner.json despite a fresh directory mtime |
| fs | Observable persisted identity, renewal takeover, sticky loss and stopped renewal | new (neither copy) | observes takeover on the next renewal and stops renewing |
| fs | Assertion takeover details and successor-safe repeated release | new (neither copy) | assertOwned observes takeover with ownership details without renewal |
| fs | Assertion loss cancels scheduled renewal; fresh child captures real timer arms/clears and lifecycle notifications, including observer failure isolation and unchanged step-barrier values | new (neither copy) | assertion loss cancels a pending renewal timer |
| fs | Assertion loss fences paused renewal writes | new (neither copy) | assertion loss fences an already in-flight renewal |
| fs | Unreadable ownership is observable on assertion | new (neither copy) | assertOwned observes unreadable ownership |
| fs | Owner release is not lease loss | new (neither copy) | owner release is idempotent and leaves the loss promise pending |
| fs | Terminal renewal read failure signals loss | new (neither copy) | observes terminal renewal failure when the owner file becomes unreadable |
| fs | Renewal errors reverify live ownership before retrying | new (neither copy) | renewal errors stop immediately when ownership cannot remain live |
| fs | Expired renewal signals loss | new (neither copy) | observes expiry when renewal cannot extend an expired lease |
| fs | Creates a missing parent directory before acquiring the lock | reference/openai-auth/packages/core/src/refresh-file-lock.ts | creates a missing parent directory before acquiring the lock |
| fs | Allows only one contender when the parent directory is missing | reference/openai-auth/packages/core/src/refresh-file-lock.ts | allows only one contender when the parent directory is missing |
| fs | Does not let a stalled renewal overwrite a successor that stole its marker | reference/openai-auth/packages/core/src/refresh-file-lock.ts | does not let a stalled renewal overwrite a successor that stole its marker |
| fs | Does not let a stalled release remove a successor that stole its marker | reference/openai-auth/packages/core/src/refresh-file-lock.ts | does not let a stalled release remove a successor that stole its marker |
| fs | Waits for an in-flight renewal before release can remove the lock | reference/openai-auth/packages/core/src/refresh-file-lock.ts | waits for an in-flight renewal before release can remove the lock |
| fs | Rechecks ownership after the injected pre-write test hook before renewal writes | reference/openai-auth/packages/core/src/refresh-file-lock.ts | re-checks ownership after the renewal write seam before writing |
| fs | Relinquishes the lock when its marker is stolen after the final renewal check | reference/openai-auth/packages/core/src/refresh-file-lock.ts | relinquishes the lock when its marker is stolen after the final renewal check |
| fs | Preserves a successor record during post-write relinquish | reference/openai-auth/packages/core/src/refresh-file-lock.ts | preserves a successor record during post-write relinquish |
| fs | Reschedules after marker contention and advances the lease | reference/openai-auth/packages/core/src/refresh-file-lock.ts | reschedules after marker contention and advances the lease |
| fs | Reschedules after a renewal marker failure throws | reference/openai-auth/packages/core/src/refresh-file-lock.ts | reschedules after a renewal marker failure throws |
| fs | Retries release after recovering a stale marker | reference/openai-auth/packages/core/src/refresh-file-lock.ts | retries release after recovering a stale marker |
| fs | Elects one owner across 512 plain stale-lock contentions | reference/openai-auth/packages/core/src/refresh-file-lock.ts | elects one owner across 512 plain stale-lock contentions |
| fs | Lock paths and frozen writer constants preserve writer defaults | new (neither copy) | lock paths and frozen writer constants preserve writer defaults |
| fs | Contention waits and reports lock identity | new (neither copy) | contention waits and reports lock identity |
| fs | Newline-free live payload beats backdated mtime | new (neither copy) | newline-free live payload beats backdated mtime |
| fs | WithLock releases and stops renewal after fulfilment | new (neither copy) | withLock releases and stops renewal after fulfilment |
| fs | WithLock releases and stops renewal after rejection | new (neither copy) | withLock releases and stops renewal after rejection |
| fs | WithLock defaults to no renewal | new (neither copy) | withLock defaults to no renewal |
| fs | AssertOwned rejects foreign ownership | new (neither copy) | assertOwned rejects foreign ownership |
| fs | AssertOwned rejects expired ownership | new (neither copy) | assertOwned rejects expired ownership |
| fs | AssertOwned rejects unreadable ownership | new (neither copy) | assertOwned rejects unreadable ownership |
| fs | Atomic writer supports compact serialization | new (neither copy) | atomic writer supports compact serialization |
| fs | BeforeRename runs after staging and before commit | new (neither copy) | beforeRename runs after staging and before commit |
| fs | Renewal stages private owner bytes and atomically renames while assertOwned remains valid | reference/antigravity-auth/packages/core/src/file-lock.ts | renewal stages private owner bytes and atomically renames while assertOwned remains valid |
| fs | Atomic writer defaults to pretty JSON with newline and private mode | reference/openai-auth/packages/core/src/atomic-write.ts | atomic writer defaults to pretty JSON with newline and private mode |
| fs | Atomic writer cleans staging after write failure | reference/antigravity-auth/packages/core/src/atomic-write.ts | atomic writer cleans staging after write failure |
| fs | Atomic writer cleans staging after rename failure | reference/antigravity-auth/packages/core/src/atomic-write.ts | atomic writer cleans staging after rename failure |
| fs | Atomic writer stages each write under a fresh random name, never a fixed or pid-based one | new (neither copy) | atomic writer stages each write under a fresh unpredictable name |
| logger | Scrubs embedded eyJabc in place, preserving surrounding message text | reference/openai-auth/packages/core/src/logger.ts | scrubs embedded eyJabc in place while preserving surrounding message text |
| logger | Case-insensitive full-key redaction plus normalized apikey substring and secret/password/token suffix rules, preserving token counts | reference/openai-auth/packages/core/src/logger.ts | redacts the full case-insensitive key set and normalized secret key families |
| logger | Base leaves plugin identity keys visible; extraSecretKeys receives normalized keys and opts in to redaction | new (neither copy) | base redaction leaves plugin identity keys visible and extras receive normalized keys |
| logger | Tool schemas receive string scrubbing only, preserving secret-shaped property names | reference/openai-auth/packages/core/src/logger.ts | tool schemas scrub strings without redacting schema property names |
| logger | extraValuePatterns scrub matches in place without sharing caller regexp state | new (neither copy) | extra value patterns scrub every match in place without mutable regexp state |
| logger | Capture receives already-scrubbed message and payload | reference/anthropic-auth/packages/core/src/logger.ts | capture sink receives only scrubbed messages and payloads |
| logger | Rotates at 5 MiB, retains three generations and applies 0o600 to active and rotated files | reference/openai-auth/packages/core/src/logger.ts | rotates at 5 MiB keeping three private generations |
| logger | Flushes after fifty lines or the 500 ms deadline | reference/openai-auth/packages/core/src/logger.ts | buffers until fifty lines or the 500 ms flush deadline |
| logger | Resolves path and level providers dynamically, respecting the operator override | reference/openai-auth/packages/core/src/logger.ts | resolves host path and level providers at runtime with operator override |
| logger | Host-installed exit handler drains buffered lines synchronously | reference/openai-auth/packages/opencode/src/logger.ts | host-installed exit handler synchronously flushes buffered logs |
| logger | Redacts stable-ID variants while preserving internal accountId; the test passes extraSecretKeys covering chatgptaccountid, email, orgname, organizationname; not a common-set failure | reference/openai-auth/packages/core/src/logger.ts | redacts only the ChatGPT stable id, not the internal accountId key |
| logger | Redacts served identity; the test passes extraSecretKeys covering chatgptaccountid, email, orgname, organizationname; not a common-set failure | reference/openai-auth/packages/core/src/logger.ts | redacts served identity email and organization values from emitted log lines |
| logger | Redacts every credential shape while preserving internal accountId; the test passes extraSecretKeys covering chatgptaccountid, email, orgname, organizationname; not a common-set failure | reference/openai-auth/packages/core/src/logger.ts | writes no credential value when a command logs every secret shape at once |
| logger | Two instances in one process write their own files at their own levels | new (neither copy) | two logger instances in one process keep their own files and levels |
| logger | Two instances keep their own redaction and capture sink | new (neither copy) | instances keep their own redaction and capture sink |
| logger | initLogger and setLogLevel on the module logger do not reach an instance | new (neither copy) | initLogger and setLogLevel on the module logger leave an instance alone |
| logger | An instance's runtime level applies to it alone and survives configure | new (neither copy) | an instance runtime level overrides only its own floor and survives reconfiguring |
| logger | initLogger returns the module default logger as an instance | new (neither copy) | initLogger returns the module default logger as an instance |
| logger | A sink-only instance delivers every scrubbed record at its level | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) logger.sink-only-instance-delivers; antigravity-auth packages/core/src/logger.ts | a sink-only logger instance delivers every scrubbed record |
| logger | A sink-only instance prints nothing and creates no file | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) logger.sink-only-instance-delivers | a sink-only logger instance prints nothing and creates no file |
| logger | Options need a file, a capture sink, or both | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) types.logger-sink-only-options-compile | a logger without a file or a capture sink does not type-check |
| logger | A type picked from the file options keeps `file` required | openai-auth packages/core/src/logger.ts InitLoggerOptions (Pick of file and level), broken by the 0.8.0 union | a type picked from the file options still requires the file |
| claustrum | Caller can publish a runtime-only sibling file after asserting ownership without changing the roster | new (neither copy) | publishes a runtime-only sibling file after asserting roster lock ownership |
| claustrum | A competing roster mutation enters only after the current callback returns | new (neither copy) | serializes competing roster mutations until the first callback returns |
| claustrum | beforePublish runs with the roster staged, just before the rename | new (neither copy) | beforePublish runs after the roster is staged, immediately before the rename |
| claustrum | A rejecting beforePublish publishes nothing and removes the staged file | new (neither copy) | a rejecting beforePublish leaves the roster unchanged and removes the staged file |
| claustrum | Roster lock lost while staging prevents publication | new (neither copy) | losing the roster lock while staging prevents publication |
| claustrum | Lost ownership rejects before caller rename and leaves roster unchanged | new (neither copy) | lost roster ownership rejects and skips a caller rename and roster write |
| claustrum | The library's own roster write rechecks ownership before persisting next | new (neither copy) | the roster pre-write ownership check rejects a lost lease without writing |
| claustrum | Existing one-argument roster callbacks remain supported | new (neither copy) | one-argument roster mutation callbacks remain supported |
| sidebar-file | Tolerant reads hand parsed JSON to the supplied normalizer | reference/openai-auth/packages/opencode/src/sidebar-state.ts | tolerant reads hand parsed JSON to the supplied normalizer |
| sidebar-file | Writes state atomically and cleans up temp files | reference/openai-auth/packages/opencode/src/sidebar-state.ts | writes state atomically and cleans up temp files |
| sidebar-file | Five concurrent writes are serialized; the final queued state wins | reference/openai-auth/packages/opencode/src/sidebar-state.ts | 5 concurrent writes with different lastUpdated values — last-chained state wins |
| sidebar-file | Rejects the failed operation but keeps the write queue usable | reference/openai-auth/packages/opencode/src/sidebar-state.ts | rejects the failed operation but keeps the write queue usable |
| sidebar-file | Merge rechecks new bytes and never writes the first result | reference/openai-auth/packages/opencode/src/sidebar-state.ts | merge rechecks new bytes and never writes the first result |
| sidebar-file | Merge retries three times then performs one final merge and write | reference/openai-auth/packages/opencode/src/sidebar-state.ts | merge retries three times then performs one final merge and write |
| sidebar-file | Supplied parent is hardened from 0755 to 0700 | new (neither copy) | supplied parent is hardened from 0755 to 0700 |
| sidebar-file | EPERM chmod warns once and still resolves the queued write | new (neither copy) | EPERM chmod warns once and still resolves the queued write |
| sidebar-file | Lost ownership before commit rejects the queue and leaves target and staging unchanged | new (neither copy) | lost ownership before commit rejects the queue and leaves target and staging unchanged |
| sidebar-file | Sidebar lock TTL is observed before commit | new (neither copy) | sidebar lock TTL is observed before commit |
| sidebar-file | Sidebar lock renews with unchanged owner and private mode | new (neither copy) | sidebar lock renews with unchanged owner and private mode |
| sidebar-file | Sidebar contention override rejects and queue recovers | new (neither copy) | sidebar contention override rejects and queue recovers |
| sidebar-file | Sidebar default contention waits 15000 ms | new (neither copy) | sidebar default contention waits 15000 ms |
| sidebar-file | A write reports written when the lock held through the rename and skipped when the merge declined | new (neither copy) | reports a write that kept its lock as written and a declined merge as skipped |
| sidebar-file | A lock lost during the rename runs the repair once under a new lock on the successor's state | anthropic-auth packages/opencode/src/sidebar-state.ts:726-767 (77e4c900), packages/opencode/src/tests/sidebar-state.test.ts | repairs an authoritative write after losing ownership post-rename |
| sidebar-file | Without a repair a lock lost during the rename is reported and the write still resolves | new (neither copy) | without a repair a write that lost its lock at the rename is reported and left |
| sidebar-file | A repair returning undefined leaves the successor's state | new (neither copy) | a repair that returns undefined leaves the successor state |
| sidebar-file | A per-write repair overrides the file's repair | new (neither copy) | a per-write repair overrides the file repair |
| sidebar-file | A repair that loses its lock again is reported and not repeated | anthropic-auth packages/opencode/src/sidebar-state.ts:751-758 (77e4c900) | a repair that loses its lock again is not repaired a second time |
| sidebar-file | A repair that cannot retake the lock is reported, not rejected | anthropic-auth packages/opencode/src/sidebar-state.ts:690-698 (77e4c900) | a repair that cannot retake the lock is skipped without rejecting |
| sidebar-file | lockName names the lock a write takes; the default stays sidebar-write | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) sidebar.lock-identity, types.sidebar-lock-name-option-compiles | a writer takes the lock named by lockName and only that one |
| sidebar-file | A held lock of the configured name excludes the writer and keeps the file | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) sidebar.held-legacy-lock-excludes-writer | a held lock of the configured name excludes the writer and keeps the file |
| sidebar-file | The before-rename fence follows the configured lock name | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) sidebar.before-rename-fence-follows-configured-name | the before-rename fence follows the configured lock name |
| tui-prefs | Missing file returns empty object | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | missing file returns empty object |
| tui-prefs | Parses JSONC with comments and trailing commas | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | parses JSONC with comments and trailing commas |
| tui-prefs | Malformed file returns empty object | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | malformed file returns empty object |
| tui-prefs | Unterminated object returns empty object | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | unterminated object returns empty object |
| tui-prefs | Trailing garbage after object returns empty object | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | trailing garbage after object returns empty object |
| tui-prefs | Non-object root returns empty object | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | non-object root returns empty object |
| tui-prefs | Creates file with template on first write | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | creates file with template on first write |
| tui-prefs | Preserves comments and unrelated keys on update | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | preserves comments and unrelated keys on update |
| tui-prefs | Writes nested paths | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | writes nested paths |
| tui-prefs | Rapid sequential updates land the final value | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | rapid sequential updates land the final value |
| tui-prefs | No temp files are left behind | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | no temp files are left behind |
| tui-prefs | Fires after the file changes | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | fires after the file changes |
| tui-prefs | Observes a change after watcher return; test waits 25 ms, and the slice reported that an immediate asynchronous baseline regression was not caught | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | observes a change made immediately after the watcher returns |
| tui-prefs | Polls when directory watcher construction fails | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | polls when directory watcher construction fails |
| tui-prefs | Debounces bursts into few callbacks | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | debounces bursts into few callbacks |
| tui-prefs | Missing directory returns a no-op disposer | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | missing directory returns a no-op disposer |
| tui-prefs | Dispose stops callbacks | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | dispose stops callbacks |
| tui-prefs | Ignores sibling files that share the preferences name as a prefix | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | ignores sibling files that share the preferences name as a prefix |
| tui-prefs | Does not fire when the file is rewritten with identical content | reference/anthropic-auth/packages/opencode/src/tui-preferences.ts | does not fire when the file is rewritten with identical content |
| tui-prefs | Reader delegates plugin schema and defaults to the caller | new (neither copy) | reader delegates plugin schema and defaults to the caller |
| tui-prefs | Independent writers preserve both plugin updates under the shared lock | new (neither copy) | independent writers preserve both plugin updates under the shared lock |
| tui-prefs | Creates a caller supplied missing parent directory | new (neither copy) | creates a caller supplied missing parent directory |
| tui-prefs | Preferences contention waits 2000 ms, rejects, and the same queue recovers | new (neither copy) | preferences contention waits 2000 ms, rejects, and the same queue recovers |
| tui-prefs | Preferences TTL is 10000 ms in the staged write lease | new (neither copy) | preferences TTL is 10000 ms in the staged write lease |
| tui-prefs | Preferences renews its lease while a staged write is held | new (neither copy) | preferences renews its lease while a staged write is held |
| tui-prefs | Preferences ownership loss after staging rejects without committing or leaking a temp file | new (neither copy) | preferences ownership loss after staging rejects without committing or leaking a temp file |
| tui-build | Walk static imports, re-exports and literal dynamic imports without treating comments or ordinary strings as edges | new (neither copy) | walker parses static, re-export and literal dynamic imports while ignoring comments |
| tui-build | Ignore regex bodies and walk imports inside template expressions | new (neither copy) | walker distinguishes regex bodies and traverses template expressions |
| tui-build | Reject non-literal dynamic imports with file and specifier context | new (neither copy) | walker rejects non-literal dynamic imports and missing inline export targets with context |
| tui-build | Reject missing or unmapped inline export targets with subpath and resolved-target context | new (neither copy) | walker rejects non-literal dynamic imports and missing inline export targets with context |
| tui-build | Emit exactly the reachable closure, shared copies and selector; map every emitted file to an existing absolute source; preserve the earlier variant destination | new (neither copy) | linking emits the exact closure and compiles runtime JSX through the encoded Solid runtime |
| tui-build | Resolve inline subpaths directly through package exports and preserve named and default exports | new (neither copy) | linking emits the exact closure and compiles runtime JSX through the encoded Solid runtime |
| tui-build | Copy shared fs sources once and preserve LockContentionError identity across entry and sidebar consumers | new (neither copy) | inlined fs and sidebar consumers share one LockContentionError identity |
| tui-build | Never invoke the injected Solid-transform loader during a raw build | new (neither copy) | linking emits the exact closure and compiles runtime JSX through the encoded Solid runtime |
| tui-build | Compile runtime JSX through the encoded OpenTUI Solid runtime and load its transform once | reference/openai-auth/packages/opencode/scripts/build-tui.ts | linking emits the exact closure and compiles runtime JSX through the encoded Solid runtime |
| tui-build | Rewrite runtime-set imports in entry-closure and shared .ts files while retaining raw solid-js/store imports | new (neither copy) | linking emits the exact closure and compiles runtime JSX through the encoded Solid runtime |
| tui-build | Report the literal surviving external sets, excluding node: and encoded runtime ids | new (neither copy) | linking emits the exact closure and compiles runtime JSX through the encoded Solid runtime |
| tui-build | Resolve jsonc-parser from repo-scratch destinations and import an emitted non-TSX entry-reachable module and copied selector under bare Bun | new (neither copy) | linking emits the exact closure and compiles runtime JSX through the encoded Solid runtime |
| tui-build | Compare all emitted destination files with npm's actual publish list, respecting package.json files restrictions | new (neither copy) | publish-list compares the entire emitted destination including shared copies and selector |
| tui-build | Packed selector probes the exact encoded id, selects raw only for missing-registry errors, rethrows other errors without importing either entry, and returns default | reference/openai-auth/packages/opencode/src/tui/entry.mjs | packed tui selector probes the exact id and imports only the selected absolute entry |
| tui-build | Default selector importer loads caller-supplied absolute file URLs outside the library directory | new (neither copy) | default importer loads caller file URLs outside the library directory |
| tui-build | Reject relative entries before importing and name the offending option | new (neither copy) | selector rejects relative entries naming the offending option before importing |
| tui-build | One source graph built from two checkout directories, raw and runtime, emits byte-identical trees: same file names and bytes, including the shared copies of an outside dependency and an inlined package, with no absolute path in any output | antigravity-auth .cortexkit/prefrontal/evidence/common-auth-0.8.0-design-probes (two-root build probe) | builds of one source graph from two checkout directories emit byte-identical trees |
| tui-build | Two shared files at different paths with byte-identical contents emit two distinct shared files, each imported separately by the entry, each keeping its own module state | new (neither copy) | two shared files with identical contents stay two modules with their own state |
| tui-build | An entry given through a symlinked path emits the same names as the real path, so its siblings are not mistaken for outside files | new (neither copy) | a shared file gets the same name whether the entry is given through a symlink or not |
| logger | The redactor renders an Error as name, message and stack instead of an empty object | antigravity-auth .cortexkit/prefrontal/evidence/common-auth-0.8.0-design-probes (sink-only logger probe) | the redactor renders an Error as its name, message and stack instead of an empty object |
| logger | A logged Error keeps name, message and stack in the file and the capture sink | antigravity-auth .cortexkit/prefrontal/evidence/common-auth-0.8.0-design-probes (sink-only logger probe) | a logged Error keeps its name, message and stack in the file and the capture sink |
| logger | A logged Error subclass keeps an own code and an inherited status, and its secret-shaped keys are redacted | new (neither copy) | a logged Error subclass keeps code and status and redacts its secret-shaped keys |
| logger | A code defined on the error's prototype (DOMException) is rendered | new (neither copy) | a logged error keeps a code its class defines on the prototype |
| logger | An Error from another realm is recognised and rendered | new (neither copy) | an Error created in another realm renders like a local one |
| logger | An enumerable cause is rendered once, not once per listing | new (neither copy) | an enumerable cause on an error is rendered once |
| logger | A cause chain, nested inside arrays and objects, renders each cause the same way, including a non-Error cause | new (neither copy) | a logged cause chain renders every cause the same way |
| logger | A cyclic cause chain, including a self-cause, ends in [Circular] | new (neither copy) | a logged cyclic cause chain terminates with a circular marker |
| logger | A cause chain is followed eight errors deep and then marked [Truncated] | new (neither copy) | a logged cause chain is cut off after eight errors |
| logger | A token inside an error message and stack is redacted in both destinations | new (neither copy) | a token inside a logged error message and stack is redacted |
| logger | Configured level and private log permissions | reference/openai-auth/packages/core/src/logger.ts | suppresses debug when level=info, includes warn |
| logger | Cycles preserve other fields | reference/openai-auth/packages/core/src/logger.ts | circular payload preserves non-circular fields and marks [Circular] |
| logger | Shared references are not cycles | reference/openai-auth/packages/core/src/logger.ts | diamond shared ref (no cycle) serializes fully without [Circular] |
| logger | Serialization failure does not throw | reference/openai-auth/packages/core/src/logger.ts | degrade-catch net still catches non-cycle throws (BigInt) and emits [unserializable] |
| logger | Compound credential keys are redacted | reference/openai-auth/packages/core/src/logger.ts | redacts compound secret keys (accessToken, apiKey, clientSecret, bearerToken, refreshToken) |
| logger | Safe camel-case fields remain visible | reference/openai-auth/packages/core/src/logger.ts | keeps non-secret camelCase keys (sessionKey, cacheKey, lastAccessAt) |
| logger | Token counts remain visible | reference/openai-auth/packages/core/src/logger.ts | keeps token COUNT keys (input_tokens, cached_tokens, output_tokens) unredacted |
| logger | No output before host initialization | reference/openai-auth/packages/core/src/logger.ts | writes nothing at all before a host calls initLogger |
| logger | Common credential fields are redacted | reference/openai-auth/packages/core/src/logger.ts | redacts simple secret keys (authorization, x-api-key, cookie, refresh, token) |
| logger | Scrubs structured tokens and keys | reference/openai-auth/packages/core/src/logger.ts | masks token-shaped values and secret keys in structured data |
| logger | Long manifest handles are scrubbed, short diagnostics preserved | reference/openai-auth/packages/core/src/logger.ts | redacts manifest handles embedded in messages without masking short ckh tokens |
| rpc | Writes and discovers live entry | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | writePortFile then discover returns the entry for a live pid |
| rpc | Ignores dead processes | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | discover ignores dead pids |
| rpc | Newest startedAt wins | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | discover picks the newest startedAt among live entries |
| rpc | Expected live PID wins over newer entry | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | discover returns live entry matching the expected pid instead of newer live entry |
| rpc | Missing expected PID falls back to newest | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | discover falls back to newest live entry when expected pid matches none |
| rpc | No expected PID selects newest | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | discover still picks newest live entry when expected pid is undefined |
| rpc | Dead expected PID is never selected | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | discover never returns a dead pid even when it matches expected pid |
| rpc | Preserves PID for discovery matching | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | writePortFile keeps the liveness pid available for matching |
| rpc | Sweep preserves usable live entries | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | sweepRpcState removes a dead port file but leaves a live one untouched |
| rpc | Sweep removes unusable entries even with live PID | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | sweepRpcState removes a port file that has a pid but no port |
| rpc | Sweep removes empty directories except active directory | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | sweepRpcState removes an emptied project dir but never its active dir |
| rpc | Sweep supports legacy directory names | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | sweepRpcState collects dead legacy state but preserves live legacy state |
| rpc | Sweep removes corrupt port records | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | sweepRpcState removes a corrupt port file |
| rpc | Corrupt sibling does not endanger live record | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | sweepRpcState leaves a valid live port file in a directory with a corrupt file |
| rpc | Corrupt-record unlink failure is tolerated | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | sweepRpcState ignores an unlink failure for a corrupt port file |
| rpc | Up to five attempts, 25 ms apart, recover concurrent directory removal on ENOENT | reference/openai-auth/packages/opencode/src/rpc/port-file.ts (retry budget extended locally) | writePortFile succeeds after four ENOENT failures |
| rpc | Persistent ENOENT stops after five attempts | reference/openai-auth/packages/opencode/src/rpc/port-file.ts (retry budget extended locally) | writePortFile does not retry forever on a persistent ENOENT |
| rpc | Sweep continues through siblings | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | sweepRpcState removes unusable entries and continues through sibling directories |
| rpc | Numeric startedAt is written and used; non-numeric values sort last rather than being rejected | new (neither copy) | numeric startedAt is written; non-numeric startedAt sorts last without rejection |
| rpc | Discovery unlinks dead usable records only | reference/openai-auth/packages/opencode/src/rpc/port-file.ts | discovery unlinks usable dead entries, ignores missing finite ports and preserves usable live entries |
| rpc | Directory prefix is escaped and legacy unprefixed names match | new (neither copy) | managed directory predicate treats prefixes literally and preserves unprefixed legacy names |
| rpc | Session reaches apply unchanged; health open and RPC authenticated | reference/openai-auth/packages/opencode/src/rpc/rpc-server.ts | apply callback receives sessionId unchanged; health is open and pending-notifications drains |
| rpc | Sessionless drain returns every notice without pruning | reference/openai-auth/packages/opencode/src/rpc/notifications.ts | a session-less notification drain delivers every notice but cannot prune another session |
| rpc | Stale server stop preserves successor; own matching record is removed | reference/openai-auth/packages/opencode/src/rpc/rpc-server.ts | stopping a stale server leaves its successor port file and health endpoint live |
| rpc | Body limit is one MiB; since 0.8.0 an oversized body is answered 413 instead of a dropped connection | reference/openai-auth/packages/opencode/src/rpc/rpc-server.ts; 413 from antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) server.oversized-body-413 | rejects body exceeding 1 MB byte limit |
| rpc | Body limit counts bytes; answered 413 since 0.8.0 | reference/openai-auth/packages/opencode/src/rpc/rpc-server.ts | rejects multibyte body where byte length exceeds limit but string length does not |
| rpc | Stalled socket is reclaimed | reference/openai-auth/packages/opencode/src/rpc/rpc-server.ts | destroys a socket that stalls part-way through sending a request |
| rpc | Failed sweep does not block startup | reference/openai-auth/packages/opencode/src/rpc/rpc-server.ts | starts when the state sweep fails |
| rpc | Startup sweeps other projects at most once per 60 s per process; own-folder cleanup is unchanged | reference/openai-auth/packages/opencode/src/rpc/rpc-server.ts (sweep cadence bounded locally) | startup sweeps other folders only once per minute but always cleans its own |
| rpc | secureDir true hardens RPC directory to 0700 | reference/openai-auth/packages/opencode/src/rpc/rpc-server.ts | creates a managed RPC directory with 0700 permissions |
| rpc | secureDir false preserves existing override permissions | reference/openai-auth/packages/opencode/src/rpc/rpc-server.ts | does not chmod a foreign RPC override directory |
| rpc | Slow apply survives the default inactivity period | reference/openai-auth/packages/opencode/src/rpc/rpc-server.ts | default timeout lets a slow apply handler respond before the socket is destroyed |
| rpc | Sessionless HTTP delivers both scopes, filters acknowledged IDs and prunes nothing | new (neither copy) | sessionless HTTP oracle retains every notice, filters acknowledged IDs and warns once |
| rpc | Two sessionless HTTP calls warn exactly once through logger capture | new (neither copy) | sessionless HTTP oracle retains every notice, filters acknowledged IDs and warns once |
| rpc | Stop independently checks token identity | new (neither copy) | stop port-file identity fence: different token |
| rpc | Stop independently checks port identity | new (neither copy) | stop port-file identity fence: different port |
| rpc | Registered servers isolate queue scope | new (neither copy) | two servers isolate notification queue scope |
| rpc | Client preserves wire session | reference/openai-auth/packages/opencode/src/rpc/rpc-client.ts | RPC client preserves sessionId through the server apply callback |
| rpc | Default client timeout is two seconds | reference/openai-auth/packages/opencode/src/rpc/rpc-client.ts | keeps the default call timeout at two seconds |
| rpc | Per-call timeout overrides default | reference/openai-auth/packages/opencode/src/rpc/rpc-client.ts | apply honors a per-call timeout override |
| rpc | Per-call timeout on pending, as on apply | antigravity-auth pendingNotifications(..., {timeoutMs}) facade | pending honors a per-call timeout override |
| rpc | Socket inactivity 90 s and request receipt 2 s are independent | reference/openai-auth/packages/opencode/src/rpc/rpc-server.ts | server wires 90 second inactivity and separate 2 second receipt defaults |
| rpc | Ordered one-time wire delivery | reference/openai-auth/packages/opencode/src/rpc/notifications.ts | push then drain returns the item once, ordered |
| rpc | Wire session receives own and global notices | reference/openai-auth/packages/opencode/src/rpc/notifications.ts | session scoping: a session only drains its own + global |
| rpc | Recent scoped drain indicates connection | reference/openai-auth/packages/opencode/src/rpc/notifications.ts | isTuiConnected reflects a recent drain within the window |
| rpc | Scoped drain does not connect an unscoped probe | reference/openai-auth/packages/opencode/src/rpc/notifications.ts | a drain for one session does not make an unscoped probe connected |
| rpc | Queue cap evicts oldest beyond 100 | reference/openai-auth/packages/opencode/src/rpc/notifications.ts | queue cap evicts oldest beyond 100 |
| rpc | Global notices survive one session acknowledgement | reference/openai-auth/packages/opencode/src/rpc/notifications.ts | a global notification reaches every session and is not pruned by one ack |
| rpc | A strict scope refuses a push or drain without a non-empty session | anthropic-auth packages/opencode/src/rpc (native drain rejects a missing session) | a strict scope refuses a push or drain with an absent or empty session |
| rpc | A strict drain returns only its own session's notices and is a separate queue from the lenient scope | new (neither copy) | in one process, a strict drain returns only its own session, never another or a lenient push |
| rpc | Strict servers refuse a session-less drain with 400 before the queue and keep sessions apart | new (neither copy) | across two strict servers, each session drains only its own notifications and a session-less drain is refused before reaching the queue |
| rpc | A handler failure answers 500 with a fixed code; the text goes to the log | new (neither copy) | a handler failure answers 500 with a fixed code, not the exception text |
| rpc | A broadcast-only sessionless drain returns broadcasts only; session drains keep broadcasts plus their own | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) notifications.sessionless-drain-broadcast-only; antigravity-auth packages/opencode/src/rpc/notifications.ts | a broadcast-only sessionless drain returns broadcasts and never targeted notifications |
| rpc | A broadcast-only sessionless ack drops the acknowledged broadcasts and keeps targeted notifications (antigravity-auth's behaviour) | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) notifications.session-delivery-and-cursor; antigravity-auth packages/opencode/src/rpc/notifications.ts | a broadcast-only sessionless ack drops acknowledged broadcasts and keeps targeted ones |
| rpc | The default scope keeps its sessionless drain, ack and liveness unchanged | reference/openai-auth/packages/opencode/src/rpc/notifications.ts | the default sessionless drain still returns every notification and an ack keeps them all |
| rpc | Broadcast-only any-drain liveness is live at +2999 ms and dead at +3000 ms, for the session and the sessionless probe | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) notifications.any-drain-liveness-live-clock, notifications.liveness-window-boundary | in broadcast-only mode any drain makes the sessionless liveness probe live for 3000 ms |
| rpc | A broadcast-only sessionless drain refreshes the sessionless liveness | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) notifications.sessionless-drain-refreshes-liveness | in broadcast-only mode a sessionless drain refreshes the sessionless liveness probe |
| rpc | A port file whose body PID differs from its filename PID is unusable | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) discovery.filename-pid-mismatch-rejected; antigravity-auth packages/opencode/src/rpc/port-file.ts | discovery rejects a port file whose body pid differs from its filename pid |
| rpc | A port that is not an integer in 1..65535 is unusable | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) discovery.port-above-65535-rejected, port-zero-rejected, non-integer-port-rejected, string-port-rejected | discovery rejects a port that is not an integer in 1..65535 |
| rpc | A missing or empty token is unusable | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) discovery.missing-token-rejected, empty-token-rejected | discovery rejects a missing or empty token |
| rpc | A well-formed live entry stays usable, requested or not | new (neither copy) | discovery still accepts a well-formed live entry |
| rpc | Discovery and sweep never probe a PID that is not a positive safe integer | new (neither copy); left unmeasured on purpose by the antigravity-auth vector report | discovery and sweep never probe a pid that is not a positive safe integer |
| rpc | exactPid discovery returns null for an absent expected PID or no expected PID; the default still falls back | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) discovery.requested-pid-absent-returns-null | exactPid discovery returns null when the expected pid has no entry |
| rpc | exactPid discovery returns the expected PID's entry over a newer one | antigravity-auth packages/opencode/src/rpc/port-file.ts | exactPid discovery returns the expected pid entry over a newer one |
| rpc | An exactPid client never sends a request to another server, on every call | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) client.requested-pid-absent-sends-nothing | an exactPid client bound to an absent pid never sends a request to another server |
| rpc | onSelected counts as reported only after it returns; a throwing observer runs again | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) client.requested-pid-absent-sends-nothing | a throwing onSelected observer is not counted as reported and runs again on the next call |
| rpc | onSelected that returns is reported once | reference/openai-auth/packages/opencode/src/rpc/rpc-client.ts | onSelected that returns normally is reported once |
| rpc | Loopback RPC client bypasses HTTP proxy environment variables | new (neither copy) | loopback RPC client bypasses HTTP_PROXY, http_proxy and HTTPS_PROXY |
| rpc | Loopback RPC client under Node bypasses HTTP_PROXY with NODE_USE_ENV_PROXY | new (neither copy) | loopback RPC client under Node with NODE_USE_ENV_PROXY bypasses HTTP_PROXY |
| rpc | A failed port-file write removes its temp file | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) port-file.failed-write-removes-temp | a failed port-file write removes its temp file |
| rpc | A failed port-file write at start closes the listener and leaves no temp file | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) server.failed-port-write-start-removes-temp | a server whose port-file write fails closes its listener and leaves no temp file |
| rpc | A body that is not JSON answers 400 | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) server.malformed-json-400 | a request body that is not JSON answers 400 |
| rpc | A declared body over the cap answers 413, the server closes the refused socket, and a same-client follow-up succeeds | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) server.oversized-body-413 | a request body over the 1 MiB cap answers 413 |
| rpc | A chunked body that grows past the cap answers complete 413 JSON | new (neither copy) | a chunked request body that grows past the cap answers 413 |
| rpc | Streamed overflow preserves the socket until the held final upload chunk is sent | new (neither copy) | streamed overflow keeps the socket open until the client finishes sending |
| rpc | A paused declared-length uploader receives complete 413 JSON | new (neither copy) | a slow declared oversized upload receives complete 413 JSON |
| rpc | RpcRequestError thrown by apply answers its 4xx status and message | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) server.invalid-apply-payload-400 | an apply handler throwing RpcRequestError answers its status and message |
| rpc | Any other error, even one carrying a status field, still answers 500 | new (neither copy) | a handler error that only carries a status field still answers 500 |
| rpc | RpcRequestError accepts only a 4xx status | new (neither copy) | RpcRequestError accepts only a 4xx status |
| rpc | Routing uses the pathname, so a query string reaches the method | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) server.query-string-routes-by-pathname | routing uses the URL pathname, so a query string still reaches the method |
| rpc | applyDeadlineMs answers a still-running handler 504 at about the deadline | antigravity-auth research/common-auth-plumbing-vectors (d55bca8e2e04) server.slow-apply-gets-504-at-handler-deadline | with applyDeadlineMs a handler still running at the deadline answers 504 at about the deadline |
| rpc | A handler that beats applyDeadlineMs answers normally | new (neither copy) | a handler that finishes before applyDeadlineMs answers normally |
| rpc | Same-directory replacement serialized | reference/anthropic-auth/packages/opencode/src/rpc/server-registry.ts | serializes same-directory replacement and fences predecessor release |
| rpc | Stale registry release is identity-fenced | reference/anthropic-auth/packages/opencode/src/rpc/server-registry.ts | serializes same-directory replacement and fences predecessor release |
| rpc | Different directories are independent | reference/anthropic-auth/packages/opencode/src/rpc/server-registry.ts | does not serialize different project directories |
| rpc | Stop removes its own matching port and token record | new (neither copy) | stop port-file identity fence: matching identity |
| rpc | Root, prefix and registration each isolate queue scope | new (neither copy) | queue scope includes root, prefix and registration independently |
| quota | An older covering observation keeps a reading and an equal one tombstones it | new (neither copy) | an older covering observation keeps a reading and an equal one tombstones it |
| quota | A newer covering observation moves the tombstone and only a reading not older replaces it | new (neither copy) | a newer covering observation moves the tombstone and only a reading not older replaces it |
| quota | Coverage of one pair never touches another pair | new (neither copy) | coverage of one pair never touches another pair |
| quota | An omission older than a reading never deletes it | new (neither copy) | an omission older than a reading never deletes it |
| quota | A header-shaped partial observation leaves the family limit and the budget intact | reference/openai-auth/packages/opencode/src/sidebar-state.ts | a header-shaped partial observation leaves the family limit and the budget intact |
| quota | An older budget clear does not erase a newer budget reading | reference/openai-auth/packages/opencode/src/sidebar-state.ts | an older budget clear does not erase a newer budget reading |
| quota | An older budget reading does not undo a newer clear | reference/openai-auth/packages/opencode/src/sidebar-state.ts | an older budget reading does not undo a newer clear |
| quota | An equal-time budget observation applies | reference/openai-auth/packages/opencode/src/sidebar-state.ts | an equal-time budget observation applies |
| quota | A cleared budget clears only the budget | reference/openai-auth/packages/opencode/src/sidebar-state.ts | a cleared budget clears only the budget |
| quota | Covered absence records an unlimited key until a reading not older replaces it | new (neither copy) | covered absence records an unlimited key until a reading not older replaces it |
| quota | On equal checkedAt the observation applied last wins | reference/openai-auth/packages/opencode/src/sidebar-state.ts | on equal checkedAt the observation applied last wins |
| quota | Merge keeps reading metadata and preserves unknown top-level map keys | new (neither copy) | merge keeps reading metadata and preserves unknown top-level map keys |
| quota | Merge refuses a malformed stored map or observation without modifying its input | new (neither copy) | merge refuses a malformed stored map or observation without modifying its input |
| quota | Observation validation accepts the documented shape and rejects malformed parts | new (neither copy) | observation validation accepts the documented shape and rejects malformed parts |
| quota | A family request sees only its own family and all-models keys | new (neither copy) | a family request sees only its own family and all-models keys |
| quota | A family reading shadows the all-models entry per label, one entry per label | new (neither copy) | a family reading shadows the all-models entry per label, one entry per label |
| quota | A family limit under its own label is projected beside the general limit of the same length | new (neither copy) | a family limit under its own label is projected beside the general limit of the same length |
| quota | A family tombstone or absence record does not hide an all-models entry | new (neither copy) | a family tombstone or absence record does not hide an all-models entry |
| quota | Limits are ordered longest stored length first with unknown lengths last | new (neither copy) | limits are ordered longest stored length first with unknown lengths last |
| quota | Each limit carries its stored length and an unknown length stays unknown | new (neither copy) | each limit carries its stored length and an unknown length stays unknown |
| quota | Mixed checkedAt projects the minimum reading time | new (neither copy) | mixed checkedAt projects the minimum reading time |
| quota | A reading projects its remaining percent; evidence carries no figures | new (neither copy) | a reading projects its remaining percent; evidence carries no figures |
| quota | A cleared budget projects no budget and a budget reading projects its signal | reference/openai-auth/packages/opencode/src/sidebar-state.ts | a cleared budget projects no budget and a budget reading projects its signal |
| quota | A quota map with every entry kind and a budget validates after a reload | new (neither copy) | a quota map with every entry kind and a budget validates after a reload |
| quota | Validation rejects a duplicated key, a malformed entry and a malformed budget | new (neither copy) | validation rejects a duplicated key, a malformed entry and a malformed budget |
| quota | The quota codec exposes validation and merge for the store | new (neither copy) | the quota codec exposes validation and merge for the store |
| routing | Admission quota skips a fallback whose credit budget is spent | reference/openai-auth/packages/opencode/src/sidebar-state.ts | admission quota skips a fallback whose credit budget is spent |
| routing | Admission quota preserves the last fallback when every credit budget is spent | reference/openai-auth/packages/opencode/src/index.ts | admission quota preserves the last fallback when every credit budget is spent |
| routing | Admission quota retains an exhausted-looking fallback after its reset passes | reference/openai-auth/packages/opencode/src/sidebar-state.ts | admission quota retains an exhausted-looking fallback after its reset passes |
| routing | A reached credit budget with a future reset exhausts the account | reference/openai-auth/packages/opencode/src/sidebar-state.ts | a reached credit budget with a future reset exhausts the account |
| routing | A healthy credit budget does not exhaust the account | reference/openai-auth/packages/opencode/src/sidebar-state.ts | a healthy credit budget does not exhaust the account |
| routing | Fails open on a reached credit budget with missing reset | reference/openai-auth/packages/opencode/src/sidebar-state.ts | fails open on a reached credit budget with missing reset |
| routing | Fails open on a reached credit budget with malformed reset | reference/openai-auth/packages/opencode/src/sidebar-state.ts | fails open on a reached credit budget with malformed reset |
| routing | Fails open on a reached credit budget with reset already past | reference/openai-auth/packages/opencode/src/sidebar-state.ts | fails open on a reached credit budget with reset already past |
| routing | A spent budget plus a live exhausted limit stays refused as the last one standing | new (neither copy) | a spent budget plus a live exhausted limit stays refused as the last one standing |
| routing | A spent budget whose only alternative has unknown quota is admitted as the last path | new (neither copy) | a spent budget whose only alternative has unknown quota is admitted as the last path |
| routing | An api-key row is a surviving path, so a spent budget beside it is refused | new (neither copy) | an api-key row is a surviving path, so a spent budget beside it is refused |
| routing | Gate 1: an api-key row is admitted without quota | new (neither copy) | gate 1: an api-key row is admitted without quota |
| routing | Gate 2: an OAuth row with no evidence for the scope needs a first reading and requests a pull | new (neither copy) | gate 2: an OAuth row with no evidence for the scope needs a first reading and requests a pull |
| routing | Gate 2: a no-reading sole OAuth candidate stays refused with its pull requested | new (neither copy) | gate 2: a no-reading sole OAuth candidate stays refused with its pull requested |
| routing | Gate 2: a family-only map refuses an all-scope request as needing a first reading | new (neither copy) | gate 2: a family-only map refuses an all-scope request as needing a first reading |
| routing | Gate 3: a missing required label is unknown for that window and the required-label input decides it | new (neither copy) | gate 3: a missing required label is unknown for that window and the required-label input decides it |
| routing | An all-models primary reading admits a family request | new (neither copy) | an all-models primary reading admits a family request |
| routing | Gate 4: an exhausted reading with a passed reset is refused unknown with a pull | new (neither copy) | gate 4: an exhausted reading with a passed reset is refused unknown with a pull |
| routing | Gate 4: an exhausted reading with a missing reset is refused unknown with a pull | new (neither copy) | gate 4: an exhausted reading with a missing reset is refused unknown with a pull |
| routing | Gate 4: an exhausted reading with an unparsable reset is refused unknown with a pull | new (neither copy) | gate 4: an exhausted reading with an unparsable reset is refused unknown with a pull |
| routing | Gate 4 leaves a reading below 100% admitted whatever its reset says | new (neither copy) | gate 4 leaves a reading below 100% admitted whatever its reset says |
| routing | Gate 5 refuses a full window with usable credits without a pull | new (neither copy) | gate 5 refuses a full window with usable credits without a pull |
| routing | Gate 5 refuses a full window with unlimited credits without a pull | new (neither copy) | gate 5 refuses a full window with unlimited credits without a pull |
| routing | Gate 5 refuses a full window with a workspace cap without a pull | new (neither copy) | gate 5 refuses a full window with a workspace cap without a pull |
| routing | A third window reaches admission and alone drives a refusal | new (neither copy) | a third window reaches admission and alone drives a refusal |
| routing | An exhausted general week refuses a family request whose own week is healthy | new (neither copy) | an exhausted general week refuses a family request whose own week is healthy |
| routing | An exhausted family week refuses the family request and leaves the general request admitted | new (neither copy) | an exhausted family week refuses the family request and leaves the general request admitted |
| routing | A reading older than the staleness threshold is admitted | new (neither copy) | a reading older than the staleness threshold is admitted |
| routing | A map holding only a tombstone or absence record for the requested pairs is admitted | new (neither copy) | a map holding only a tombstone or absence record for the requested pairs is admitted |
| routing | Covered absence admits as known-unlimited | new (neither copy) | covered absence admits as known-unlimited |
| routing | Gates apply in precedence order | new (neither copy) | gates apply in precedence order |
| routing | A rate-limit mark or refresh backoff excludes the row before the gates until it expires | new (neither copy) | a rate-limit mark or refresh backoff excludes the row before the gates until it expires |
| routing | The pull request is synchronous and never awaited | new (neither copy) | the pull request is synchronous and never awaited |
| routing | Fallback-first places the former main row last | reference/anthropic-auth/packages/core/src/routing.ts | fallback-first places the former main row last |
| routing | Main-first places the former main row first | reference/anthropic-auth/packages/core/src/routing.ts | main-first places the former main row first |
| routing | FormerMainId names the row the aliases move | new (neither copy) | formerMainId names the row the aliases move |
| routing | An absent or unrecognised mode resolves to ordered in roster order | new (neither copy) | an absent or unrecognised mode resolves to ordered in roster order |
| routing | Resolving a persisted routing mode leaves the persisted value unchanged | new (neither copy) | resolving a persisted routing mode leaves the persisted value unchanged |
| routing | Ordered honours roster order with reactive retry on the configured statuses | new (neither copy) | ordered honours roster order with reactive retry on the configured statuses |
| routing | Ordered stops on a status outside the configured retry set | new (neither copy) | ordered stops on a status outside the configured retry set |
| routing | Ordered applies the placement to admitted rows | new (neither copy) | ordered applies the placement to admitted rows |
| routing | Ordered admits a full window without credits and detours until its mark expires | new (neither copy) | ordered admits a full window without credits and detours until its mark expires |
| routing | Ordered dispatches the api-key row in a mixed pool | new (neither copy) | ordered dispatches the api-key row in a mixed pool |
| routing | A fresh healthy reading is dispatched end-to-end in ordered mode | new (neither copy) | a fresh healthy reading is dispatched end-to-end in ordered mode |
| routing | Ordered excludes a backed-off row until its retry time | new (neither copy) | ordered excludes a backed-off row until its retry time |
| routing | Ordered drops a killswitch-killed row | new (neither copy) | ordered drops a killswitch-killed row |
| routing | Keeps spendable capacity when the reset is unknown | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | keeps spendable capacity when the reset is unknown |
| routing | Uses the minimum reset duration for near resets | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | uses the minimum reset duration for near resets |
| routing | Keeps spendable capacity when the reset timestamp is past | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | keeps spendable capacity when the reset timestamp is past |
| routing | Keeps spendable capacity when the reset timestamp is invalid | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | keeps spendable capacity when the reset timestamp is invalid |
| routing | Returns zero at the reserve threshold | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | returns zero at the reserve threshold |
| routing | Prefers the projection time, then the cache entry timestamp | new (neither copy) | prefers the projection time, then the cache entry timestamp |
| routing | Migrates permanent authorization failures before quota ignorance | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | migrates permanent authorization failures before quota ignorance |
| routing | Migrates forbidden responses permanently | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | migrates forbidden responses permanently |
| routing | Retains an account with no quota snapshot | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | retains an account with no quota snapshot |
| routing | Retains an account with a stale snapshot | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | retains an account with a stale snapshot |
| routing | Retains an account with a malformed snapshot timestamp | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | retains an account with a malformed snapshot timestamp |
| routing | Migrates an exhausted fresh window with diagnostic reset metadata | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | migrates an exhausted fresh window with diagnostic reset metadata |
| routing | Treats a rate limit with healthy quota as transient | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | treats a rate limit with healthy quota as transient |
| routing | Treats a rate limit with no present fresh quota windows as transient | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | treats a rate limit with no present fresh quota windows as transient |
| routing | Treats server failures as transient | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | treats server failures as transient |
| routing | Treats indeterminate transport failures as transient | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | treats indeterminate transport failures as transient |
| routing | Retains a healthy account for non-routing client failures | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | retains a healthy account for non-routing client failures |
| routing | Does not migrate malformed exhausted-looking percentages | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | does not migrate malformed exhausted-looking percentages |
| routing | Does not migrate non-finite exhausted-looking percentages | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | does not migrate non-finite exhausted-looking percentages |
| routing | Skips healthy windows when a longer window is exhausted | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | skips healthy windows when a longer window is exhausted |
| routing | Reports the longest exhausted window when every window is exhausted | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | reports the longest exhausted window when every window is exhausted |
| routing | Names the exhausted limit by its label rather than the slot it occupies | new (neither copy) | names the exhausted limit by its label rather than the slot it occupies |
| routing | A spent third window drives the break decision | new (neither copy) | a spent third window drives the break decision |
| routing | The default status rule is permanent for 401 and 403, transient for no response, 429 and 5xx, else healthy | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | the default status rule is permanent for 401 and 403, transient for no response, 429 and 5xx, else healthy |
| routing | An adapter status classifier keeps a policy 403 on its row | new (neither copy) | an adapter status classifier keeps a policy 403 on its row |
| routing | A 403 the adapter classifies as not permanent still migrates off a spent window | new (neither copy) | a 403 the adapter classifies as not permanent still migrates off a spent window |
| routing | An adapter status classifier can make another status permanent before quota is consulted | new (neither copy) | an adapter status classifier can make another status permanent before quota is consulted |
| routing | Omits non-string reset metadata from exhausted decisions | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | omits non-string reset metadata from exhausted decisions |
| routing | Never returns a hold action | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | never returns a hold action |
| routing | Migrates a fresh below-floor account when killswitchPasses is false | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | migrates a fresh below-floor account when killswitchPasses is false |
| routing | Keeps a stale snapshot when killswitchPasses is false (stale wins) | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | keeps a stale snapshot when killswitchPasses is false (stale wins) |
| routing | Keeps a no-quota account when killswitchPasses is false (unknown wins) | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | keeps a no-quota account when killswitchPasses is false (unknown wins) |
| routing | Migrates before exhaustion when the killswitch and exhaustion both apply | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | migrates before exhaustion when the killswitch and exhaustion both apply |
| routing | KillswitchPasses true is a no-op on the healthy path | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | killswitchPasses true is a no-op on the healthy path |
| routing | KillswitchPasses undefined is a no-op (killswitch disabled / not opted in) | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | killswitchPasses undefined is a no-op (killswitch disabled / not opted in) |
| routing | Tombstones and absence records never read exhausted | new (neither copy) | tombstones and absence records never read exhausted |
| routing | Migrates a pin on an account with a reached credit budget | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | migrates a pin on an account with a reached credit budget |
| routing | Retains a pin on a stale credit reading | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | retains a pin on a stale credit reading |
| routing | Retains a pin on a reached credit budget with a malformed reset | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | retains a pin on a reached credit budget with a malformed reset |
| routing | Retains a pin on a reached credit budget with a missing reset | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | retains a pin on a reached credit budget with a missing reset |
| routing | Retains a pin on a reached credit budget with a lapsed reset | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | retains a pin on a reached credit budget with a lapsed reset |
| routing | A full window without prepaid billing does not break a sticky pin | new (neither copy) | a full window without prepaid billing does not break a sticky pin |
| routing | Trusts the reached boolean over a spent-looking percentage | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | trusts the reached boolean over a spent-looking percentage |
| routing | Admission and migration agree on a spent credit budget | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | admission and migration agree on a spent credit budget |
| routing | Excludes candidates with missing quota | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | excludes candidates with missing quota |
| routing | Excludes candidates with stale quota snapshots | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | excludes candidates with stale quota snapshots |
| routing | Uses the tightest present quota window as the account weight | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | uses the tightest present quota window as the account weight |
| routing | Selects the lower projected pressure | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | selects the lower projected pressure |
| routing | Changes the next pick when pending bytes change | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | changes the next pick when pending bytes change |
| routing | Resolves equal scores by configured order then account id | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | resolves equal scores by configured order then account id |
| routing | Never selects zero capacity over positive capacity | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | never selects zero capacity over positive capacity |
| routing | Falls back to configured order when every snapshot is stale | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | falls back to configured order when every snapshot is stale |
| routing | Notifies the caller when no weighted candidate survives | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | notifies the caller when no weighted candidate survives |
| routing | Prefers a positive optional reset-credit count in empty-set fallback | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | prefers a positive optional reset-credit count in empty-set fallback |
| routing | Rejects an empty input candidate list | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | rejects an empty input candidate list |
| routing | Excludes a killswitch-killed candidate from weighted placement | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | excludes a killswitch-killed candidate from weighted placement |
| routing | Excludes a killswitch-killed candidate from mode-fallback fail-open | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | excludes a killswitch-killed candidate from mode-fallback fail-open |
| routing | KillswitchPasses true is a no-op on placement | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | killswitchPasses true is a no-op on placement |
| routing | KillswitchPasses undefined is a no-op on placement (killswitch disabled) | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | killswitchPasses undefined is a no-op on placement (killswitch disabled) |
| routing | Tombstones and absence records add no weight | new (neither copy) | tombstones and absence records add no weight |
| routing | A nearly spent short window outweighs two healthy weekly windows | new (neither copy) | a nearly spent short window outweighs two healthy weekly windows |
| routing | Selection judges freshness by the minimum checkedAt of the projection | new (neither copy) | selection judges freshness by the minimum checkedAt of the projection |
| routing | Deprioritises a nearly-spent credit budget in cold placement | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | deprioritises a nearly-spent credit budget in cold placement |
| routing | Ignores a malformed credit reading instead of excluding the account | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | ignores a malformed credit reading instead of excluding the account |
| routing | Routes a candidate with no spend control by its rate-limit windows alone | reference/openai-auth/packages/opencode/src/core/sticky-routing.ts | routes a candidate with no spend control by its rate-limit windows alone |
| routing | Admission is not weighting: 95% used under a 10% reserve is admitted at zero weight via mode-fallback | new (neither copy) | admission is not weighting: 95% used under a 10% reserve is admitted at zero weight via mode-fallback |
| routing | 50% used is admitted and weighted ahead of a zero-weight row | new (neither copy) | 50% used is admitted and weighted ahead of a zero-weight row |
| routing | An all-unknown OAuth pool refuses every candidate while mode-fallback keeps returning one and ends as no admissible account | new (neither copy) | an all-unknown OAuth pool refuses every candidate while mode-fallback keeps returning one and ends as no admissible account |
| routing | A refusal re-runs selection with the id excluded and the pin retained | new (neither copy) | a refusal re-runs selection with the id excluded and the pin retained |
| routing | A pin whose quota turns unknown is refused but not deleted | new (neither copy) | a pin whose quota turns unknown is refused but not deleted |
| routing | A mixed pool dispatches the api-key row | new (neither copy) | a mixed pool dispatches the api-key row |
| routing | An exhausted row returned by mode-fallback is refused exhausted | new (neither copy) | an exhausted row returned by mode-fallback is refused exhausted |
| routing | A fresh healthy reading is dispatched end-to-end in sticky-balanced mode | new (neither copy) | a fresh healthy reading is dispatched end-to-end in sticky-balanced mode |
| routing | A supplied cross-process pending-bytes map changes the choice relative to the in-memory pins | new (neither copy) | a supplied cross-process pending-bytes map changes the choice relative to the in-memory pins |
| routing | Sticky-balanced excludes a rate-limited row entirely and readmits it after the mark expires | new (neither copy) | sticky-balanced excludes a rate-limited row entirely and readmits it after the mark expires |
| routing | Sticky-balanced excludes a backed-off row until its retry time | new (neither copy) | sticky-balanced excludes a backed-off row until its retry time |
| routing | Sticky-balanced leaves an unmarked row's order and weight unchanged by another row's mark | new (neither copy) | sticky-balanced leaves an unmarked row's order and weight unchanged by another row's mark |
| routing | A killed pinned row is routed around and its pin retained | new (neither copy) | a killed pinned row is routed around and its pin retained |
| routing | Per-row reserves, as a map or a function, change placement per row and replace the shared reserve for the rows they cover | new (neither copy) | per-row reserves change placement per row, as a map or a function, over the shared reserve |
| routing | The move policy reassigns a pin whose row is refused as exhausted or budget-spent | new (neither copy) | the move policy moves a pin whose row is refused as exhausted or budget-spent |
| routing | The move policy reassigns a pin whose row the killswitch kills | new (neither copy) | the move policy moves a pin whose row the killswitch kills |
| routing | The move policy keeps a pin refused for unknown quota while serving elsewhere | new (neither copy) | the move policy keeps a pin whose row is refused for unknown quota, serving elsewhere |
| routing | The move policy retains the pin when nothing else is admissible | new (neither copy) | the move policy retains the pin when nothing else is admissible |
| routing | The default refused-pin policy keeps a pin whose row is exhausted, budget-spent or killed | new (neither copy) | the default policy keeps a pin whose row is exhausted, budget-spent or killed |
| routing | A pin on a valid row with an unknown identity survives | reference/openai-auth/packages/opencode/src/sidebar-state.ts | a pin on a valid row with an unknown identity survives |
| routing | A pin whose known identities differ is invalidated | reference/openai-auth/packages/opencode/src/sidebar-state.ts | a pin whose known identities differ is invalidated |
| routing | A pin whose row left the valid set is invalidated | reference/openai-auth/packages/opencode/src/sidebar-state.ts | a pin whose row left the valid set is invalidated |
| routing | An invalidated pin is replaced by a new assignment or cleared | new (neither copy) | an invalidated pin is replaced by a new assignment or cleared |
| routing | Pending bytes count only other sessions pinned on the current projection time | reference/openai-auth/packages/opencode/src/sidebar-state.ts | pending bytes count only other sessions pinned on the current projection time |
| store | A missing config loads as an empty pool | new (neither copy) | a missing config loads as an empty pool |
| store | A config without accounts is an empty roster and the first add writes the legacy shape beside the pool key | reference/openai-auth/packages/core/src/accounts.ts | a config without accounts is an empty roster and the first add writes the legacy shape beside the pool key |
| store | A legacy roster without the pool key is pending migration and every write refuses with both files unchanged | new (neither copy) | a legacy roster without the pool key is pending migration and every write refuses with both files unchanged |
| store | Malformed JSON, a non-object root and a newer schemaVersion in the config are load errors that refuse every write | new (neither copy) | malformed JSON, a non-object root and a newer schemaVersion in the config are load errors that refuse every write |
| store | A malformed or non-object state file beside a valid config is a load error that refuses every write | new (neither copy) | a malformed or non-object state file beside a valid config is a load error that refuses every write |
| store | A missing state file leaves a two-row roster loading without credentials and the first write creates it | new (neither copy) | a missing state file leaves a two-row roster loading without credentials and the first write creates it |
| store | A roster entry the legacy normaliser rejects survives a sibling write verbatim and is never a candidate | reference/openai-auth/packages/core/src/accounts.ts | a roster entry the legacy normaliser rejects survives a sibling write verbatim and is never a candidate |
| store | A malformed per-row entry survives a sibling write verbatim and is never a candidate | new (neither copy) | a malformed per-row entry survives a sibling write verbatim and is never a candidate |
| store | Load at the current schema version writes neither file | new (neither copy) | load at the current schema version writes neither file |
| store | Add, reload and a second add succeed with no host-slot or custody adapter | new (neither copy) | add, reload and a second add succeed with no host-slot or custody adapter |
| store | The unlocked legacy config read never observes a partial file during library writes | reference/openai-auth/packages/core/src/accounts.ts | the unlocked legacy config read never observes a partial file during library writes |
| store | Ids are kept verbatim and ids the legacy reader would rename are refused | reference/openai-auth/packages/core/src/accounts.ts | ids are kept verbatim and ids the legacy reader would rename are refused |
| store | Library writes preserve unknown pool keys and unknown per-row entry keys | new (neither copy) | library writes preserve unknown pool keys and unknown per-row entry keys |
| store | The row and provider-wide locks across a paused provider call renew while a contender fails | new (neither copy) | the row and provider-wide locks across a paused provider call renew while a contender fails |
| store | The store-lock list across one read-modify-write renews while a contender fails | new (neither copy) | the store-lock list across one read-modify-write renews while a contender fails |
| store | The row and provider-wide locks across a paused provider call expire so a contender acquires when renewal is off | new (neither copy) | the row and provider-wide locks across a paused provider call expire so a contender acquires when renewal is off |
| store | The store-lock list across one read-modify-write expires so a contender acquires when renewal is off | new (neither copy) | the store-lock list across one read-modify-write expires so a contender acquires when renewal is off |
| store | A refresh takes row, provider-wide and extra locks in order, never holds the store locks across the provider call, and releases in reverse after the hook | new (neither copy) | a refresh takes row, provider-wide and extra locks in order, never holds the store locks across the provider call, and releases in reverse after the hook |
| store | A row with no recorded identity takes its row lock under its local id | new (neither copy) | a row with no recorded identity takes its row lock under its local id |
| store | A provider failure reaches the failure hook before the outer locks release and fires no after-persist hook | new (neither copy) | a provider failure reaches the failure hook before the outer locks release and fires no after-persist hook |
| store | An extra lock held by a legacy holder makes the refresh wait and a rotation by that holder is the credential refreshed | reference/openai-auth/packages/core/src/accounts.ts | an extra lock held by a legacy holder makes the refresh wait and a rotation by that holder is the credential refreshed |
| store | An outer lease lost during a paused provider call fails the refresh without overwriting a successor rotation | new (neither copy) | an outer lease lost during a paused provider call fails the refresh without overwriting a successor rotation |
| store | An awaited refuse predicate refuses at each of its three sites and leaves the stored credential untouched | new (neither copy) | an awaited refuse predicate refuses at each of its three sites and leaves the stored credential untouched |
| store | The refuse predicate sees the stored refresh token | new (neither copy) | the refuse predicate sees the stored refresh token |
| store | A throwing after-persist hook returns the post-commit hook error with the committed credential and no failure hook | new (neither copy) | a throwing after-persist hook returns the post-commit hook error with the committed credential and no failure hook |
| store | Two rows with different known identities never overlap their provider calls | new (neither copy) | two rows with different known identities never overlap their provider calls |
| store | A row whose identity is recorded while it waits retries once under the identity key | new (neither copy) | a row whose identity is recorded while it waits retries once under the identity key |
| store | A row whose identity changes twice while its lock is taken aborts retryably | new (neither copy) | a row whose identity changes twice while its lock is taken aborts retryably |
| store | Adding an unknown-identity row waits for a running refresh while an api-key add does not | new (neither copy) | adding an unknown-identity row waits for a running refresh while an api-key add does not |
| store | A refresh records the identity it returns, the next refresh keys by it, and the quota recorded under the local id stays attached | new (neither copy) | a refresh records the identity it returns, the next refresh keys by it, and the quota recorded under the local id stays attached |
| store | Two unknown-identity rows with different fingerprints never merge or share a reading | new (neither copy) | two unknown-identity rows with different fingerprints never merge or share a reading |
| store | A refresh write-back revealing a duplicate disables the later row without deleting it | new (neither copy) | a refresh write-back revealing a duplicate disables the later row without deleting it |
| store | A replace started in another process waits for a paused refresh, which persists first | new (neither copy) | a replace started in another process waits for a paused refresh, which persists first |
| store | Add of an existing fingerprint rotates that row and returns its id without an epoch bump | new (neither copy) | add of an existing fingerprint rotates that row and returns its id without an epoch bump |
| store | Add with a different identity appends at the end | new (neither copy) | add with a different identity appends at the end |
| store | Add carrying an enabled row identity with a different fingerprint appends the row disabled with its credential on disk | new (neither copy) | add carrying an enabled row identity with a different fingerprint appends the row disabled with its credential on disk |
| store | Recording an identity another enabled row holds disables the later row in roster order without deleting it | new (neither copy) | recording an identity another enabled row holds disables the later row in roster order without deleting it |
| store | Replace does not dedupe, so two enabled rows may hold one credential until the next identity reading | new (neither copy) | replace does not dedupe, so two enabled rows may hold one credential until the next identity reading |
| store | Add refuses an id that already holds a credential | new (neither copy) | add refuses an id that already holds a credential |
| store | Replace bumps the epoch, records or clears identity and clears the quota map | new (neither copy) | replace bumps the epoch, records or clears identity and clears the quota map |
| store | An api-key row keeps its baseURL and header in the config and its key in the state | reference/openai-auth/packages/core/src/accounts.ts | an api-key row keeps its baseURL and header in the config and its key in the state |
| store | Ownership lost before the first write of add, replace and rotate refuses retryably with both files unchanged | new (neither copy) | ownership lost before the first write of add, replace and rotate refuses retryably with both files unchanged |
| store | Ownership lost before the second (config) write of add is a partial commit that leaves only a state entry no reader loads | new (neither copy) | ownership lost before the second write of add is a partial commit that leaves only a state entry no reader loads |
| store | Ownership lost before the config write of rotate reports after-first-write with the rotated credential | new (neither copy) | ownership lost before the config write of rotate reports after-first-write with the rotated credential |
| store | Ownership lost before the config write of replace reports after-first-write with the committed credential and a torn row | new (neither copy) | ownership lost before the config write of replace reports after-first-write with the committed credential and leaves the row torn |
| store | A failed disable and a failed record identity reach their failure hook before the first write | new (neither copy) | a failed disable and a failed record identity reach their failure hook before the first write |
| store | A failure hook that throws leaves the partial-commit failure intact and every lock released | new (neither copy) | a failure hook that throws leaves the partial-commit failure intact and every lock released |
| store | A legacy save lock holder at the config path makes a library write wait and then succeed | reference/openai-auth/packages/core/src/accounts.ts | a legacy save lock holder at the config path makes a library write wait and then succeed |
| store | A legacy save lock holder at the state path makes a library write fail with lock contention after its timeout | reference/openai-auth/packages/core/src/accounts.ts | a legacy save lock holder at the state path makes a library write fail with lock contention after its timeout |
| store | A legacy config writer waits for the library store locks and neither write is lost | reference/openai-auth/packages/core/src/accounts.ts | a legacy config writer waits for the library store locks and neither write is lost |
| store | A legacy state writer waits for the library store locks and neither write is lost | reference/openai-auth/packages/core/src/accounts.ts | a legacy state writer waits for the library store locks and neither write is lost |
| store | Two stores in one process adding concurrently lose no write | new (neither copy) | two stores in one process adding concurrently lose no write |
| store | A deliberately short renewing lease exposes event-loop starvation as an operation failure, not an unreached crash point | new (neither copy) | a deliberately short renewing child lease lapses during an event-loop stall and fails rather than missing the crash step |
| store | Crash children use production renewing leases; the parent expires only their abandoned records after confirmed exit | new (neither copy) | a crash child uses production leases and renewal, and only the exited child has its records expired |
| store | Strict matching API replay recovers a crash orphan | anthropic-auth .cortexkit/prefrontal/reports/migration-api-orphan-producer-decision-20261007.md (producer validation of crash orphan) | matching API replay recovers a bound readable row after a real crash |
| store | Strict matching OAuth replay recovers a crash orphan | new (neither copy) | matching OAuth replay recovers a bound readable row after a real crash |
| store | Strict API recovery retains an omitted stamped identity | new (neither copy) | API recovery preserves the stamped identity when replay omits identity |
| store | Strict OAuth recovery retains an omitted stamped identity | new (neither copy) | OAuth recovery preserves the stamped identity when replay omits identity |
| store | Strict API orphan replay refuses a different identity byte for byte | new (neither copy) | API replay refuses a different identity without changing bytes |
| store | Strict OAuth orphan replay refuses a different identity byte for byte | new (neither copy) | OAuth replay refuses a different identity without changing bytes |
| store | API recovery crash before config leaves the original orphan | new (neither copy) | API recovery crash at before-config-write leaves only the orphan or completed row |
| store | API recovery crash after config leaves a bound row | new (neither copy) | API recovery crash at after-config-write leaves only the orphan or completed row |
| store | OAuth recovery crash before config leaves the original orphan | new (neither copy) | OAuth recovery crash at before-config-write leaves only the orphan or completed row |
| store | OAuth recovery crash after config leaves a bound row | new (neither copy) | OAuth recovery crash at after-config-write leaves only the orphan or completed row |
| store | Strict API orphan replay compares its full endpoint | anthropic-auth .cortexkit/prefrontal/reports/migration-api-orphan-producer-decision-20261007.md (producer validation of crash orphan) | API replay refuses a different endpoint without changing bytes |
| store | Strict API orphan replay compares its effective header | anthropic-auth .cortexkit/prefrontal/reports/migration-api-orphan-producer-decision-20261007.md (producer validation of crash orphan) | API replay refuses a different header without changing bytes |
| store | Strict API orphan replay compares its key | new (neither copy) | API replay refuses a different key without changing bytes |
| store | Strict OAuth orphan replay compares its refresh token | new (neither copy) | OAuth replay refuses different refresh material without changing bytes |
| store | Strict OAuth orphan replay compares its access token | new (neither copy) | OAuth replay refuses different access material without changing bytes |
| store | Strict OAuth orphan replay compares its expiry | new (neither copy) | OAuth replay refuses different expires material without changing bytes |
| store | A malformed API orphan stamp refuses byte for byte | new (neither copy) | API orphan with malformed stamp refuses without changing bytes |
| store | A missing API orphan stamp refuses byte for byte | new (neither copy) | API orphan with missing stamp refuses without changing bytes |
| store | A legacy API orphan stamp refuses byte for byte | new (neither copy) | API orphan with legacy stamp refuses without changing bytes |
| store | An API orphan stamp at the wrong epoch refuses byte for byte | new (neither copy) | API orphan with wrong epoch refuses without changing bytes |
| store | An incomplete API orphan descriptor refuses byte for byte | new (neither copy) | API orphan with incomplete endpoint binding refuses without changing bytes |
| store | Strict recovery verifies the on-disk API key against its stamp | new (neither copy) | API orphan with changed on-disk key refuses without changing bytes |
| store | Strict recovery verifies the stamped endpoint against the dispatch digest | new (neither copy) | API orphan with changed stamped endpoint refuses without changing bytes |
| store | Strict recovery verifies the on-disk OAuth access token against its stamp | new (neither copy) | OAuth orphan with changed on-disk access refuses without changing bytes |
| store | Orphan refusal precedes any unrelated torn-row repair | new (neither copy) | refusal does not repair an unrelated torn row before validating the orphan |
| store | Orphan refusal precedes secret deduplication | new (neither copy) | refusal precedes deduplication onto another row holding the incoming secret |
| store | Orphan recovery respects prior id retirement | new (neither copy) | matching recovery keeps the epoch stamped after prior id retirement |
| store | Orphan recovery uses ordinary endpoint trimming and header defaults | new (neither copy) | matching API recovery accepts trimmed endpoints and the default bearer header |
| store | OAuth recovery retains the original state and coverage | new (neither copy) | matching OAuth recovery retains the state and provider-state binding byte for byte |
| store | OAuth replay compares supplied credential-bound provider state | new (neither copy) | OAuth replay refuses a different bound provider state without changing bytes |
| store | OAuth recovery verifies on-disk credential-bound provider state | new (neither copy) | OAuth orphan with changed bound provider state refuses without changing bytes |
| store | Public remove discards a refused orphan under row, extra and store locks | new (neither copy) | remove discards a refused state-only orphan so new material can be added |
| store | Non-strict API orphan replay keeps its prior overwrite behavior | new (neither copy) | non-strict replay still overwrites a conflicting orphan as before |
| store | Non-strict OAuth orphan replay keeps its prior overwrite behavior | new (neither copy) | non-strict OAuth replay still overwrites malformed orphan material as before |
| store | A crash after the state write of add leaves only a state entry no reader loads and a re-run add adds the row at epoch 1 | new (neither copy) | a crash after the state write of add leaves only a state entry no reader loads and a re-run add adds the row at epoch 1 |
| store | A crash after the state write of replace leaves a torn row and a survivor pull for the prior epoch fails attribution | new (neither copy) | a crash after the state write of replace leaves a torn row and a survivor pull for the prior epoch fails attribution |
| store | A crash after the state write of rotate leaves the rotated credential and the next refresh completes the identity write-back | new (neither copy) | a crash after the state write of rotate leaves the rotated credential and the next refresh completes the identity write-back |
| store | A crash after the state write of a rotate with nothing to record is indistinguishable from completion | new (neither copy) | a crash after the state write of a rotate with nothing to record is indistinguishable from completion |
| store | A pull paused in a survivor still applies after another process rotated the row and crashed | new (neither copy) | a pull paused in a survivor still applies after another process rotated the row and crashed |
| store | A pull issued after a crash between replace writes completes the row and reads the replacement until a re-run replace supersedes it | new (neither copy) | a pull issued after a crash between replace writes completes the row and reads the replacement until a re-run replace supersedes it |
| store | A refresh paused in a survivor fails attribution when a replace intermediate lands during its provider call | new (neither copy) | a refresh paused in a survivor fails attribution when a replace intermediate lands during its provider call |
| store | A crash at before-config-write of add of an OAuth row leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-config-write of add of an OAuth row shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-config-write of add of an OAuth row leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-config-write of add of an OAuth row shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-state-write of add of an OAuth row leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-state-write of add of an OAuth row shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-state-write of add of an OAuth row leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-state-write of add of an OAuth row shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-config-write of add of an API-key row leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-config-write of add of an API-key row shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-config-write of add of an API-key row leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-config-write of add of an API-key row shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-state-write of add of an API-key row leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-state-write of add of an API-key row shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-state-write of add of an API-key row leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-state-write of add of an API-key row shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-config-write of replace of an OAuth row by another account leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-config-write of replace of an OAuth row by another account shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-config-write of replace of an OAuth row by another account leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-config-write of replace of an OAuth row by another account shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-state-write of replace of an OAuth row by another account leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-state-write of replace of an OAuth row by another account shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-state-write of replace of an OAuth row by another account leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-state-write of replace of an OAuth row by another account shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-config-write of replace of an API-key row by another endpoint leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-config-write of replace of an API-key row by another endpoint shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-config-write of replace of an API-key row by another endpoint leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-config-write of replace of an API-key row by another endpoint shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-state-write of replace of an API-key row by another endpoint leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-state-write of replace of an API-key row by another endpoint shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-state-write of replace of an API-key row by another endpoint leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-state-write of replace of an API-key row by another endpoint shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-config-write of rotate that learns the first identity leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-config-write of rotate that learns the first identity shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-config-write of rotate that learns the first identity leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-config-write of rotate that learns the first identity shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-state-write of rotate that learns the first identity leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-state-write of rotate that learns the first identity shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-state-write of rotate that learns the first identity leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-state-write of rotate that learns the first identity shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-config-write of rotate of the same known account leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-config-write of rotate of the same known account shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-config-write of rotate of the same known account leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-config-write of rotate of the same known account shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-state-write of rotate of the same known account leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-state-write of rotate of the same known account shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-state-write of rotate of the same known account leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-state-write of rotate of the same known account shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-config-write of refresh that learns the first identity leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-config-write of refresh that learns the first identity shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-config-write of refresh that learns the first identity leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-config-write of refresh that learns the first identity shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-state-write of refresh that learns the first identity leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-state-write of refresh that learns the first identity shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-state-write of refresh that learns the first identity leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-state-write of refresh that learns the first identity shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-config-write of recordIdentity of a first identity leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-config-write of recordIdentity of a first identity shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-config-write of recordIdentity of a first identity leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-config-write of recordIdentity of a first identity shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-state-write of recordIdentity of a first identity leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-state-write of recordIdentity of a first identity shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-state-write of recordIdentity of a first identity leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-state-write of recordIdentity of a first identity shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-config-write of disable leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-config-write of disable shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-config-write of disable leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-config-write of disable shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-state-write of disable leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-state-write of disable shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-state-write of disable leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-state-write of disable shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-config-write of enable leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-config-write of enable shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-config-write of enable leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-config-write of enable shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-state-write of enable leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-state-write of enable shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-state-write of enable leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-state-write of enable shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-config-write of remove leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-config-write of remove shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-config-write of remove leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-config-write of remove shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at before-state-write of remove leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at before-state-write of remove shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A crash at after-state-write of remove leaves only whole or non-routable rows for a fresh reader, a fresh pull, a quota reading and the next write | new (neither copy) | a crash at after-state-write of remove shows a fresh reader, a fresh pull and the next write only whole rows |
| store | A quota reading after a crash inside replace is recorded only against a whole row | new (neither copy) | a quota reading after a crash inside replace is recorded only against a whole row |
| store | A refresh after a crash inside replace calls the provider with the credential and identity of one account | new (neither copy) | a refresh after a crash inside replace calls the provider with the credential and identity of one account |
| store | A row torn between the writes of replace is shown completed, is no candidate, and the next write completes its config | new (neither copy) | a row torn between the writes of replace is shown as the replacement, is no candidate, and the next write completes it |
| store | A pull fired by a fresh load completes a torn OAuth row and reads the replacement | new (neither copy) | a pull fired by a fresh load completes a torn OAuth row and reads it for the replacement |
| store | A torn API-key row is no candidate until the next write completes it with the new endpoint | new (neither copy) | a torn API-key row is no candidate until the next write completes it with the new endpoint |
| store | A quota reading for a row holding no credential is refused | new (neither copy) | a quota reading for a row holding no credential is refused |
| store | An add over a state entry left by an interrupted removal keeps nothing of it | new (neither copy) | an add over a state entry left by an interrupted removal keeps nothing of it |
| store | Every credential write stamps the state entry with its credential epoch | new (neither copy) | every credential write stamps the state entry with the credential epoch it belongs to |
| store | A pool written before credential stamps loads every row as before | new (neither copy) | a pool written before credential stamps loads every row as before |
| store | A stamp beside a credential it was not written with is ignored | new (neither copy) | a stamp beside a credential it was not written with is ignored |
| store | A stamped pool loads through the legacy reader; a legacy rewrite dropping the stamps loads as before | new (neither copy) | a stamped pool loads through the legacy reader, and a legacy rewrite that drops the stamps loads as before |
| store | A rotation of the same known account keeps epoch, identity and quota | new (neither copy) | a rotation of the same known account keeps the epoch, identity and quota |
| store | A rotation that learns the first identity records it at the same epoch | new (neither copy) | a rotation that learns the first identity records it at the same epoch |
| store | A rotation carrying another known account is refused (identity-mismatch), files unchanged | new (neither copy) | a rotation carrying another known account is refused and the row is unchanged |
| store | recordIdentity of a first identity applies at the captured credential epoch | new (neither copy) | recordIdentity of a first identity applies at the credential epoch the lookup captured |
| store | A first-identity lookup completing after a replacement is refused (attribution) | new (neither copy) | a first-identity lookup that completes after a replacement is refused |
| store | recordIdentity of another known account is refused (identity-mismatch) | new (neither copy) | recordIdentity of another known account is refused |
| store | recordIdentity without a captured credential epoch is refused before writing | new (neither copy) | recordIdentity without a captured credential epoch is refused before writing |
| store | An API-key rotation to another baseURL is refused (endpoint-mismatch), files unchanged | new (neither copy) | an api-key rotation naming another baseURL is refused before writing and the row keeps its key at its endpoint |
| store | An API-key rotation to another authHeader is refused (endpoint-mismatch) | new (neither copy) | an api-key rotation naming another authHeader is refused before writing |
| store | An API-key rotation leaving out the endpoint keeps the row's | new (neither copy) | an api-key rotation that leaves out baseURL and authHeader keeps the row endpoint |
| store | An API-key rotation naming the row's endpoint refreshes the key | new (neither copy) | an api-key rotation naming the row endpoint refreshes the key |
| store | An API-key rotation naming an invalid baseURL is invalid input | new (neither copy) | an api-key rotation naming an invalid baseURL is refused as invalid input |
| store | A re-add of a held API key at another endpoint is refused (endpoint-mismatch) | new (neither copy) | a re-add of a held api key at another endpoint is refused and adds no row |
| store | A re-add of a held API key without authHeader keeps the row's header | new (neither copy) | a re-add of a held api key leaving out authHeader keeps the row header |
| store | A re-add of a held OAuth credential naming another known account is refused (identity-mismatch) | new (neither copy) | a re-add of a held oauth credential naming another known account is refused |
| store | Completing a credential-less row refuses another endpoint or known account | new (neither copy) | add completing a credential-less row refuses another endpoint or another known account |
| store | A config epoch above the safe integer range makes the row invalid, never a candidate | new (neither copy) | a config epoch above the safe integer range makes the row invalid, and a replace interrupted after its state write never makes it a candidate |
| store | A replace at the largest safe epoch is refused before writing | new (neither copy) | a replace at the largest safe epoch is refused before writing and the row is unchanged |
| store | A stamp epoch above the safe integer range is ignored | new (neither copy) | a credential stamp naming an epoch above the safe integer range is ignored, so no reader completes the row to it |
| store | A captured epoch above the safe integer range is invalid input for recordIdentity and recordQuota | new (neither copy) | identity and quota records refuse a captured epoch above the safe integer range as invalid input before writing |
| store | A roster row left without a credential is completed at epoch 1 by a re-run add | new (neither copy) | a roster row left without a credential is completed at epoch 1 by a re-run add |
| store | Two processes adding rows concurrently lose no write | new (neither copy) | two processes adding rows concurrently lose no write |
| store | Every row operation and refresh called from an after-persist hook rejects immediately and the refresh still completes | new (neither copy) | every row operation and refresh called from an after-persist hook rejects immediately and the refresh still completes |
| store | Every row operation and refresh called from a refresh failure hook rejects immediately | new (neither copy) | every row operation and refresh called from a refresh failure hook rejects immediately |
| store | An after-persist hook rotating a row whose refresh waits for the provider-wide lock rejects at once and both refreshes finish | new (neither copy) | an after-persist hook rotating a row whose refresh waits for the provider-wide lock rejects at once and both refreshes finish |
| store | Reads and quota recording for any row complete normally from inside a hook | new (neither copy) | reads and quota recording for any row complete normally from inside a hook |
| store | A failed replace failure hook calling a same-row rotate and an other-row operation rejects both before any wait | new (neither copy) | a failed replace failure hook calling a same-row rotate and an other-row operation rejects both before any wait |
| store | Work a hook schedules on a timer or a detached promise is rejected while the caller continuation succeeds | new (neither copy) | work a hook schedules on a timer or a detached promise is rejected while the caller continuation succeeds |
| store | After the legacy saveAccounts every row keeps its credential and the pool key is unchanged | reference/openai-auth/packages/core/src/accounts.ts | after the legacy saveAccounts every row keeps its credential and the pool key is unchanged |
| store | After the legacy mutateAccounts every row keeps its credential and the pool key is unchanged | reference/openai-auth/packages/core/src/accounts.ts | after the legacy mutateAccounts every row keeps its credential and the pool key is unchanged |
| store | After the legacy withAccountStoreTransaction every row keeps its credential and the pool key is unchanged | reference/openai-auth/packages/core/src/accounts.ts | after the legacy withAccountStoreTransaction every row keeps its credential and the pool key is unchanged |
| store | After the legacy saveAccountState every row keeps its credential and the pool key is unchanged | reference/openai-auth/packages/core/src/accounts.ts | after the legacy saveAccountState every row keeps its credential and the pool key is unchanged |
| store | A config write omitting type or an api baseURL loses that row credential after one legacy mutateAccounts | reference/openai-auth/packages/core/src/accounts.ts | a config write omitting type or an api baseURL loses that row credential after one legacy mutateAccounts |
| store | A config write omitting addedAt loads the row without addedAt and keeps its credential | reference/openai-auth/packages/core/src/accounts.ts | a config write omitting addedAt loads the row without addedAt and keeps its credential |
| store | A config write omitting an x-api-key row authHeader loads it as authorization-bearer | reference/openai-auth/packages/core/src/accounts.ts | a config write omitting an x-api-key row authHeader loads it as authorization-bearer |
| store | An authHeader kept only in the state file is gone from the state after a legacy roster write | reference/openai-auth/packages/core/src/accounts.ts | an authHeader kept only in the state file is gone from the state after a legacy roster write |
| store | A row removed by the legacy writer loses its pool entry on the next library write and its id is refused for the rest of the process | reference/openai-auth/packages/core/src/accounts.ts | a row removed by the legacy writer loses its pool entry on the next library write and its id is refused for the rest of the process |
| store | A stale snapshot submitted after a rotation loses when the prior stamp is equal to the frozen clock and expiry is equal | reference/openai-auth/packages/core/src/accounts.ts | a stale snapshot submitted after a rotation loses when the prior stamp is equal to the frozen clock and expiry is equal |
| store | A stale snapshot submitted after a rotation loses when the prior stamp is slightly ahead of the clock and expiry is equal | reference/openai-auth/packages/core/src/accounts.ts | a stale snapshot submitted after a rotation loses when the prior stamp is slightly ahead of the clock and expiry is equal |
| store | An untrusted prior stamp is ignored, so the rotation is stamped within the trust bound and wins | reference/openai-auth/packages/core/src/accounts.ts | an untrusted prior stamp is ignored, so the rotation is stamped within the trust bound and wins |
| store | A trusted prior stamp at exactly the trust bound refuses the refresh retryably with no provider call and nothing written | reference/openai-auth/packages/core/src/accounts.ts | a trusted prior stamp at exactly the trust bound refuses the refresh retryably with no provider call and nothing written |
| store | The stamp refusal clears once the injected clock passes the prior stamp | reference/openai-auth/packages/core/src/accounts.ts | the stamp refusal clears once the injected clock passes the prior stamp |
| store | A longer and an equal-or-shorter provider expiry get the same pre-call verdict and are persisted verbatim | reference/openai-auth/packages/core/src/accounts.ts | a longer and an equal-or-shorter provider expiry get the same pre-call verdict and are persisted verbatim |
| store | Load and a reading request return while pulls that never resolve are pending | new (neither copy) | load and a reading request return while pulls that never resolve are pending |
| store | A rejecting pull reaches the store failure hook with phase pull and leaves needs-first-reading set | new (neither copy) | a rejecting pull reaches the store failure hook with phase pull and leaves needs-first-reading set |
| store | The pull hook fires on add of an enabled OAuth row and on replace, never for api-key or disabled rows | new (neither copy) | the pull hook fires on add of an enabled OAuth row and on replace, never for api-key or disabled rows |
| store | Load fires a pull once per process per row and a refresh re-read never fires one | new (neither copy) | load fires a pull once per process per row and a refresh re-read never fires one |
| store | A roster row appended by the legacy writer is a candidate and its first pull creates its entry at epoch 1 before issuing | new (neither copy) | a roster row appended by the legacy writer is a candidate and its first pull creates its entry at epoch 1 before issuing |
| store | A roster row whose entry was stripped is a candidate and its first pull creates its entry at epoch 1 before issuing | new (neither copy) | a roster row whose entry was stripped is a candidate and its first pull creates its entry at epoch 1 before issuing |
| store | A pull paused across a library replace is discarded when the identity is known | new (neither copy) | a pull paused across a library replace is discarded when the identity is known |
| store | A pull paused across a library replace is discarded when the identity is unknown | new (neither copy) | a pull paused across a library replace is discarded when the identity is unknown |
| store | A pull paused across a library rotation of the same account still applies | new (neither copy) | a pull paused across a library rotation of the same account still applies |
| store | A foreign writer removing and re-adding the id before the pull completes lets the pull apply | new (neither copy) | a foreign writer removing and re-adding the id before the pull completes lets the pull apply |
| store | A foreign writer replacing the credential in place leaves epoch and identity unchanged so the pull applies | new (neither copy) | a foreign writer replacing the credential in place leaves epoch and identity unchanged so the pull applies |
| store | A pull issued during a live replace captures the credential and its epoch in one locked read | new (neither copy) | a pull issued during a live replace captures the credential and its epoch in one locked read |
| store | Quota recording refuses a stale epoch with a retryable attribution failure | new (neither copy) | recordQuota refuses a stale epoch with a retryable attribution failure |
| store | The store persists observations through the quota codec and admission reads them back | new (neither copy) | the store persists observations through the quota codec and admission reads them back |
| store | Initialize turns a pending-migration config into an empty pool, dropping only the named keys | new (neither copy) | turns a pending-migration config into an empty pool, dropping only the named keys and leaving the state file alone |
| store | Initialize leaves a ready pool untouched and refuses a load error | new (neither copy) | leaves a ready pool untouched and refuses a load error |
| store | Initialize fails retryably with nothing written when its lease is lost | new (neither copy) | fails retryably with nothing written when its lease is lost before the write |
| store | Row writes take extra locks after the row and provider-wide locks and before the store locks | new (neither copy) | add, replace, rotate and recordIdentity take extra locks after the row and provider-wide locks and before the store locks |
| store | Disable, enable and remove take the row lock, then extra locks, then the store locks | new (neither copy) | disable, enable and remove take the row lock, then extra locks, then the store locks |
| store | Remove deletes the roster row, its pool entry and its state credential and leaves the other rows intact | new (neither copy) | remove deletes the roster row, its pool entry and its state credential and leaves the other rows intact |
| store | The legacy reader loads a pool a row was removed from | reference/openai-auth/packages/core/src/accounts.ts | the legacy reader loads a pool a row was removed from with every other row and credential |
| store | Remove refuses a protected id and one a pending-operation record names, writing nothing | new (neither copy) | remove refuses an id the protect predicate reserves and one a pending-operation record names, with both files unchanged |
| store | Remove and enable refuse an unknown row and a pending-migration pool before writing | new (neither copy) | remove and enable refuse an unknown row and a pending-migration pool before writing |
| store | A crash before the config write of remove leaves the old pool | new (neither copy) | a crash at before-config-write of remove leaves either the old pool or the removed one and a re-run remove finishes it |
| store | A crash after the config write of remove leaves the removed pool and a re-run remove drops the orphaned credential | new (neither copy) | a crash at after-config-write of remove leaves either the old pool or the removed one and a re-run remove finishes it |
| store | A crash before the state write of remove leaves the removed pool and a re-run remove drops the orphaned credential | new (neither copy) | a crash at before-state-write of remove leaves either the old pool or the removed one and a re-run remove finishes it |
| store | A crash after the state write of remove leaves the removed pool | new (neither copy) | a crash at after-state-write of remove leaves either the old pool or the removed one and a re-run remove finishes it |
| store | An attributed remove completes its own interrupted removal | new (neither copy) | an attributed remove completes its own interrupted removal |
| store | An attributed remove refuses an orphan a later interrupted add of the id left, files unchanged | new (neither copy) | an attributed remove refuses a foreign higher-epoch orphan with both files unchanged |
| store | An attributed remove refuses a live row of another epoch or identity, files unchanged | new (neither copy) | an attributed remove refuses a live row of another epoch or identity with both files unchanged |
| store | An attributed remove refuses an unstamped, malformed or foreign-secret orphan, files unchanged | new (neither copy) | an attributed remove refuses an orphan without a bindable stamp with both files unchanged |
| store | A malformed remove attribution is refused before any write | new (neither copy) | an attributed remove refuses a malformed attribution before reading the pool |
| store | A refused attributed remove completes no other torn row | new (neither copy) | an attributed remove completes no other row before refusing |
| store | Remove without attribution still drops any orphan under the id | new (neither copy) | remove without attribution still drops whatever orphan the id holds |
| store | A refresh holding the row lock makes remove wait and writes no credential for the removed row | new (neither copy) | a refresh holding the row lock across its provider call makes remove wait and cannot write a credential for the removed row |
| store | Enable clears enabled false and the disabled reason | new (neither copy) | enable clears enabled false and the disabled reason |
| store | Enable refuses a duplicate identity, writing nothing | new (neither copy) | enable refuses a row whose identity another enabled row holds, with both files unchanged |
| store | Reorder sets the roster order, leaves every row byte-identical, and the legacy reader loads the new order | reference/openai-auth/packages/core/src/accounts.ts | reorder sets the roster order, leaves every row byte-identical, and the legacy reader loads the new order |
| store | Reorder refuses an order that is not a permutation of the roster, writing nothing | new (neither copy) | reorder refuses a missing id, an unknown id, a duplicate id and a non-string id with both files unchanged |
| store | Reorder takes extra locks before the store locks and waits on a held extra lock | new (neither copy) | reorder takes extra locks before the store locks, waits on a held extra lock and completes once it is released |
| store | A crash before the config write of reorder leaves the old order | new (neither copy) | a crash at before-config-write of reorder leaves the whole old order or the whole new one |
| store | A crash after the config write of reorder leaves the new order | new (neither copy) | a crash at after-config-write of reorder leaves the whole old order or the whole new one |

The cachekeep and dump rows come from openai-auth `main` at b7ceb56 (`packages/opencode/src/core/cachekeep.ts` and `packages/opencode/src/tests/cachekeep.test.ts`, last changed at 2fb6a71; `packages/opencode/src/dump.ts` and `packages/opencode/src/tests/dump.test.ts`) and anthropic-auth `main` at 77e4c900 (`packages/core/src/cachekeep.ts`, `packages/opencode/src/tests/cachekeep.test.ts`, `packages/core/src/dump.ts`, `packages/core/src/tests/dump.test.ts`). Titles carried from those test files are unchanged; the plugin's request path, credential lookup and provider headers are replaced by a recording adapter, so assertions read the adapter's calls instead of a mocked fetch. Titles that named an OpenAI model are renamed provider-neutrally and their origin cell quotes the original title. In the origin cells below, `openai cachekeep` is openai-auth's cachekeep.ts with its cachekeep.test.ts, `openai dump` is its dump.ts with dump.test.ts, and `anthropic dump` is anthropic-auth's core dump.ts with core dump.test.ts.

| component | behaviour | origin | test |
| --- | --- | --- | --- |
| store | Re-adding a secret never updates a reserved account merely because an earlier account with that secret has an invalid entry | new (neither copy) | staged revision rotating add fences the exact valid holder behind an invalid holder |
| store | Plain rotating add cannot duplicate a reserved state-only orphan | new (neither copy) | staged revision rotate add cannot duplicate a staged orphan under another id |
| store | Refuse-mode add observes a state-only reservation | new (neither copy) | staged revision refuse add cannot duplicate a staged orphan under another id |
| store | Duplicate staging cannot adopt another staged orphan's secret | new (neither copy) | staged revision stage-duplicate add cannot duplicate a staged orphan under another id |
| store | Surviving and finalized accounts cannot give one secret different known identities | new (neither copy) | staged revision publication rejects shared secret across different identities for survivor and finalized |
| store | Two finalized accounts cannot give one secret different known identities | new (neither copy) | staged revision publication rejects shared secret across different identities for two finalized |
| store | Two untouched survivors cannot give one secret different known identities | new (neither copy) | staged revision publication rejects shared secret across different identities for two survivors |
| store | Publication does not commit raw config paired with a surviving projected replacement | new (neither copy) | staged revision publication refuses a surviving torn replace without repair |
| store | Publication does not commit raw config paired with a surviving pending transition | new (neither copy) | staged revision publication refuses a surviving torn transition without repair |
| store | Duplicate surviving ids cannot let an unknown ordered id become a null account | new (neither copy) | staged revision publication rejects duplicate raw roster ids instead of writing null accounts |
| store | Duplicate ids are refused even when both copies would be removed | new (neither copy) | staged revision publication rejects duplicate removed roster ids too |
| store | Quarantine refusal leaves unrelated interrupted writes untouched | new (neither copy) | staged revision enable identity-contradicted refusal does not repair a torn sibling |
| store | Duplicate identity refusal leaves unrelated interrupted writes untouched | new (neither copy) | staged revision enable duplicate-identity refusal does not repair a torn sibling |
| store | Enable mutator refusal precedes repair | new (neither copy) | staged revision enable provider mutator refusal precedes any torn repair |
| store | Disable mutator refusal precedes repair | new (neither copy) | staged revision disable provider mutator refusal precedes any torn repair |
| store | Old operation ids remain fenced after ten more user-driven publications | new (neither copy) | staged revision every publication receipt remains a permanent replay fence |
| store | Reader retries the exact old-config and post-cleanup-state interleaving without taking locks | new (neither copy) | staged revision config read before publication and state read after cleanup retries lock free |
| store | Continued config churn terminates after three lock-free snapshot attempts | new (neither copy) | staged revision snapshot validation refuses after three changing config reads without locks |
| store | Reserved pull capture and quota recording neither poll nor repair nor write | new (neither copy) | staged revision reserved pull capture and quota recording write nothing even beside a torn sibling |
| store | Finalize rechecks full provider metadata against the staging hash | new (neither copy) | staged revision finalize rejects changed full staged providerState material |
| store | Finalize rechecks staging label | new (neither copy) | staged revision finalize rejects changed full staged label material |
| store | Finalize rechecks staging disabled reason | new (neither copy) | staged revision finalize rejects changed full staged disabledReason material |
| store | State file and directory are synced before the roster's config rename | new (neither copy) | staged revision publication syncs staged state before the durable roster decision |
| store | Committed receipt recovery re-syncs config and directory before state cleanup | new (neither copy) | staged revision committed receipt replay resyncs config before any cleanup write |
| store | Durable state cleanup precedes the durable cleaned receipt | new (neither copy) | staged revision cleanup state file and directory are durable before cleaned receipt |
| store | Committed receipts are never compacted or dropped by later cleanup | new (neither copy) | staged revision committed receipts survive every later cleaned publication |
| store | Failed prepublication state sync leaves the old pool unchanged | new (neither copy) | staged revision prepublication-state sync rejection prevents the next irreversible write |
| store | Failed committed config resync leaves cleanup untouched | new (neither copy) | staged revision committed-config sync rejection prevents the next irreversible write |
| store | Failed cleanup state sync cannot advance the cleaned receipt | new (neither copy) | staged revision cleanup-state sync rejection prevents the next irreversible write |
| cachekeep | A capture stores the session, account, idle clock, TTL and byte size | openai cachekeep | stores a target with correct fields |
| cachekeep | A capture expires one TTL after the request | openai cachekeep | sets cacheExpiresAt to now + TTL_MS |
| cachekeep | Retracking a session keeps one target and replays the freshest body | openai cachekeep | replace-on-retrack: freshest body wins |
| cachekeep | Retracking restarts the cache clock | openai cachekeep | replace-on-retrack resets cacheExpiresAt |
| cachekeep | A main session idle past maxIdleWarmMs is pruned | openai cachekeep | prunes targets past maxIdleWarmMs from last real request |
| cachekeep | Sustain is read at runtime and lifts main idle pruning only while on | openai cachekeep | sustain toggles main idle pruning at runtime without recreating the manager |
| cachekeep | Sustain leaves the target-count and byte caps evicting | openai cachekeep | sustain bypasses idle pruning but leaves maxTargets and maxBytes eviction active |
| cachekeep | Sustain leaves the clock window gating warming | openai cachekeep | sustain leaves the configured clock window in control of warming only |
| cachekeep | The target-count cap (default 32) evicts the least recently touched | openai cachekeep | caps Map size at default maxTargets (32) |
| cachekeep | The byte cap (default 8 MiB) refuses an oversized body and evicts by recency | openai cachekeep | caps total bytes at default maxBytes |
| cachekeep | An oversized body is refused without evicting unrelated targets | openai cachekeep | rejects an oversized body without evicting unrelated targets |
| cachekeep | A warm counts as a touch for least-recently-used eviction under sustain | openai cachekeep | sustain leaves least-recently-used eviction active |
| cachekeep | Byte caps count UTF-8 bytes | new (neither copy) | byte caps count UTF-8 bytes, not string length |
| cachekeep | Remove forgets a session, frees its bytes and stops its warms | new (neither copy) | remove forgets a session and frees its bytes |
| cachekeep | A subagent idle past maxSubagentIdleMs is pruned even under sustain | openai cachekeep | subagent target pruned at 31min (past 30min cap) |
| cachekeep | A subagent within its idle cap survives | openai cachekeep | subagent target survives at 29min (within 30min cap) |
| cachekeep | A main session within its idle cap survives past the subagent cap | openai cachekeep | main target survives at 31min (within 1h cap) |
| cachekeep | A main session past its idle cap is pruned | openai cachekeep | main target pruned past 1h |
| cachekeep | A pruned subagent is captured again by its next request | openai cachekeep | re-captures a subagent target after it was pruned |
| cachekeep | Status never carries captured bodies | openai cachekeep | does not expose captured body text |
| cachekeep | Start arms the timer | openai cachekeep | start sets running flag |
| cachekeep | Stop disarms and forgets every target | openai cachekeep | stop clears targets and timer |
| cachekeep | Status reports the idle caps | openai cachekeep | status shows max idle warm time |
| cachekeep | A null window value is no window | openai cachekeep | returns undefined for null storage |
| cachekeep | A missing window block is no window | openai cachekeep | returns undefined when storage has no cachekeep block |
| cachekeep | A same-day window parses | openai cachekeep | returns the parsed window for a valid same-day pair |
| cachekeep | An overnight window parses | openai cachekeep | returns the parsed window for a valid overnight wrap pair |
| cachekeep | Equal start and end hours are no window | openai cachekeep | returns undefined when start and end are equal |
| cachekeep | Hours outside 0-23 are no window | openai cachekeep | returns undefined when hours are out of 0-23 range |
| cachekeep | Fractional or NaN hours are no window | openai cachekeep | returns undefined when hours are non-integer |
| cachekeep | A missing hour is no window | openai cachekeep | returns undefined when either hour is missing |
| cachekeep | No window is never inside | openai cachekeep | returns false for undefined window |
| cachekeep | A same-day window includes its start hour and hours before its end | openai cachekeep | same-day window (9-18): inside hours |
| cachekeep | A same-day window excludes its end hour and hours outside | openai cachekeep | same-day window (9-18): outside hours |
| cachekeep | An overnight window includes hours from its start through midnight to before its end | openai cachekeep | overnight wrap (22-6): inside hours |
| cachekeep | An overnight window excludes the daytime hours | openai cachekeep | overnight wrap (22-6): outside hours |
| cachekeep | Without a window the manager captures and warms at any hour | openai cachekeep | without getWindow: behavior is identical to the pre-window manager (unchanged legacy path) |
| cachekeep | Outside the window a request is captured but not warmed | new (neither copy) | with excluded getWindow: track() captures and tick() does not fire |
| cachekeep | A request made while the window is closed replaces the older capture and warms when it reopens | new (neither copy) | the next warm uses the newer body tracked while the window was closed |
| cachekeep | Inside the window capture and warming proceed | openai cachekeep | with included getWindow: track() captures and tick() fires normally |
| cachekeep | A tick outside the window creates nothing and sends nothing | openai cachekeep | tick() before any capture with excluded window: no targets created, fetch not called |
| cachekeep | Targets captured inside the window survive outside it and warm when it reopens | openai cachekeep | changing getWindow at runtime affects only subsequent track/tick calls (existing targets survive outside-window) |
| cachekeep | The idle cap prunes a target in backoff | openai cachekeep | idle cap prunes targets even when active backoff would otherwise skip pruning |
| cachekeep | The idle cap prunes before a retry after backoff | openai cachekeep | idle cap prunes expired-backoff targets before retrying warm |
| cachekeep | Capture arms the timer and the timer warms a due target | openai cachekeep | track self-arms an unstarted manager and the timer fires a due target |
| cachekeep | Repeated starts keep one timer and the first start time | openai cachekeep | track-driven start is idempotent and does not bump startedAt |
| cachekeep | Running reflects the timer | openai cachekeep | status running reflects the actual timer presence |
| cachekeep | A warm fires only within leadMs of expiry and replays the adapter's body | openai cachekeep | fires prewarm only within LEAD window of cacheExpiresAt |
| cachekeep | A failed send backs the target off (default 10 minutes) | openai cachekeep | backoff suppresses prewarm after failure |
| cachekeep | A backed-off target warms again once its backoff passes, when that is inside its cache lifetime | openai cachekeep | prewarm fires again after backoff expires |
| cachekeep | A failed warm is never retried after its confirmed cache lifetime ends; the target retires, sustain notwithstanding | anthropic-auth packages/core/src/cachekeep.ts (drops targets at confirmed expiry) | a failed warm is never retried after the confirmed cache lifetime ends, even with sustain |
| cachekeep | A retry due exactly at the expiry is not sent | new (neither copy) | a retry due exactly at the cache expiry is not sent |
| cachekeep | A target whose lifetime ended during an earlier warm of the same tick retires before its body is built | new (neither copy) | a target whose lifetime ended during an earlier warm in the same tick is retired without building its body |
| cachekeep | A lifetime that ends while the replay body is built sends nothing | new (neither copy) | a lifetime that ends while the replay body is being built sends nothing |
| cachekeep | Overlapping ticks share one run and never send twice | openai cachekeep; anthropic-auth packages/opencode/src/tests/cachekeep.test.ts "coalesces overlapping scheduler ticks into one prewarm attempt" | does not reenter tick while a previous prewarm is still in flight |
| cachekeep | An unbuildable replay body backs off that target and others still warm | openai cachekeep | sets backoff for malformed captured bodies and continues warming other targets |
| cachekeep | An idle tick leaves the manager armed | openai cachekeep | stays armed across an idle tick and later warms a captured request |
| cachekeep | Pruning on tick leaves the timer armed | openai cachekeep | tick prunes expired targets without disarming cachekeep |
| cachekeep | The per-target idle cap prunes while the manager stays armed | openai cachekeep | per-target idle cap prunes old captures while cachekeep stays enabled |
| cachekeep | A real request after pruning captures and warms again | openai cachekeep | a real request after the idle cap resumes warming |
| cachekeep | A successful warm restarts the cache clock and counts the warm | openai cachekeep | on success: resets cacheExpiresAt and lastWarmedAt |
| cachekeep | A non-2xx response backs off without restarting the cache clock and logs the body | openai cachekeep | backs off on non-2xx responses without resetting expiry |
| cachekeep | Usage read by the adapter is logged on the fired line | openai cachekeep | logs cost from mock usage |
| cachekeep | A usage reader that throws does not fail the warm | new (neither copy) | a usage reader that throws never fails a warm that worked |
| cachekeep | The adapter receives the target's account, plugin data and an abort signal | openai cachekeep | sends cache-relevant captured headers on warm requests |
| cachekeep | The response body is drained, never cancelled | openai cachekeep | prewarm drains the response body without canceling a locked body |
| cachekeep | A backoff function sees the consecutive failure count, which success resets | anthropic-auth packages/core/src/cachekeep.ts (cacheKeepRetryDelayMs) | a backoff function receives the consecutive failure count and success resets it |
| cachekeep | A plugin profile sets a per-target TTL | openai cachekeep "gpt-5.6 body uses 30-min cacheExpiresAt; non-5.6 body keeps 5-min" | profile ttlMs sets a per-target cacheExpiresAt; other bodies keep the default |
| cachekeep | The profile is evaluated once at capture and kept on the target | openai cachekeep "is56 flag is captured at track(): true for 5.6 body, false for 5.5/5.4/5.60" | profile is evaluated once at track() and kept on the target |
| cachekeep | A successful warm restarts the clock with the per-target TTL | openai cachekeep "gpt-5.6 session: post-warm reset uses per-target 30-min TTL (not 5-min)" | post-warm reset uses the per-target TTL |
| cachekeep | A per-target warm cap retires the target after its last warm | openai cachekeep "gpt-5.6 subagent warms exactly twice then is dropped from the map" | a capped subagent warms exactly maxWarms times then is dropped from the map |
| cachekeep | A profile idle bound replaces the subagent default | openai cachekeep "gpt-5.6 subagent is NOT idle-pruned before its 2 warms (cap governs)" | a profile idle bound outlives the subagent default so the warm cap governs |
| cachekeep | A capped target whose warms keep failing is reclaimed when its cache lifetime ends, before its idle bound (the openai test's idle-bound reclaim came after the cache had already expired) | openai cachekeep "gpt-5.6 subagent stuck on persistently failing warms is reclaimed at the long idle bound (no leak)" | a capped subagent stuck on failing warms is reclaimed when its cache lifetime ends, before its profile idle bound |
| cachekeep | Without a profile idle bound a subagent uses maxSubagentIdleMs | openai cachekeep "non-5.6 subagent is still idle-pruned at maxSubagentIdleMs (unchanged)" | a subagent without a profile idle bound is idle-pruned at maxSubagentIdleMs |
| cachekeep | Without a warm cap a target keeps warming | openai cachekeep "gpt-5.6 main target is unchanged (not dropped after 2 warms)" | a main target without a warm cap is not dropped after repeated warms |
| cachekeep | Retracking resets the warm count | openai cachekeep | warmCount resets when track() re-captures the same subagent session |
| cachekeep | A credential failure inside the adapter sends nothing and backs off | openai cachekeep | skips warm and sets backoff if no token resolves |
| cachekeep | Stop aborts the warm in flight and its result mutates nothing | openai cachekeep | stop/dispose aborts in-flight warm and prevents mutating removed targets |
| cachekeep | A session now routed to another account is dropped, not warmed | new (neither copy) | skips the warm and drops the target when the session now routes to another account |
| cachekeep | A matching active account, or none reported, warms the captured account | new (neither copy) | warms when the active account matches or the plugin reports none |
| cachekeep | An active-account lookup that throws backs off without sending | new (neither copy) | backs off when the active account cannot be resolved |
| dump | Writes body, metadata and redacted request files, 0600 in a 0700 directory | openai dump | dumps final HTTP body and redacted request metadata when enabled |
| dump | The first dump after a restart diffs against the dump on disk | openai dump | recovers a diff baseline from disk after a restart |
| dump | The disk baseline is the newest earlier dump of the key | anthropic dump | seeds a direct-request diff from the latest same-session dump after restart |
| dump | A dump with another phase of the same channel is a baseline | anthropic dump | recognizes a tagged prewarm as the latest same-session restart baseline |
| dump | A baseline is never borrowed from another session or channel | openai dump | does not borrow a diff baseline from a different session |
| dump | Sessions sharing a filename segment keep separate baselines | new (neither copy) | sessions whose filename segments collide do not share a baseline |
| dump | The pid in the filename keeps two processes' dumps apart | openai dump (pid in the filename) | dumps from two processes in the same directory never collide |
| dump | Dumpers in one process share the counter, so two of them never collide in one millisecond | new (neither copy) | two dumpers in one process never collide in the same millisecond |
| dump | A body with nothing to redact keeps its original bytes | openai dump | preserves non-secret JSON dump body bytes |
| dump | A plugin-listed header is redacted while the serving account is recorded | openai dump | records the internal serving account without exposing a ChatGPT account id |
| dump | Credential keys and token values are redacted from the body | openai dump | redacts credentials from JSON dump bodies |
| dump | A body that is not JSON still loses token-shaped strings | new (neither copy) | scrubs token-shaped strings from a body that is not JSON |
| dump | Tool schemas keep a parameter named api_key while their strings are scrubbed | openai dump | keeps tool schemas intact while scrubbing credentials inside them |
| dump | The diff is computed on the redacted text | openai dump | diffs the redacted text so offsets index the dumped file |
| dump | Dumps switch on and off at runtime | anthropic dump "request dumps return response handles only when enabled" | setEnabled switches dumps at runtime without recreating the dumper |
| dump | An existing dump directory is tightened to 0700 | openai dump | tightens an existing dump directory to 0700 |
| dump | The plugin summary is computed on the redacted body | new (neither copy) | stores the plugin body summary computed on the redacted body |
| dump | A failed dump returns nothing and logs a warning | openai dump | a failed dump returns nothing and logs instead of throwing |
| dump | A failed dump hands back no dump, so no response artifact can be attached to it | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | failed request dumps return no handle or orphan response artifact |
| dump | The response artifact holds only the given fields, redacted, next to its dump, 0600; a null field is kept | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | response artifacts sanitize message fields and preserve diagnostics presence |
| dump | A later response artifact replaces the earlier one through a staging file | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | response artifacts preserve opening usage while recording terminal usage and reason |
| dump | A response artifact records an incomplete stream | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | response artifacts mark a stream incomplete when no terminal frame arrives |
| dump | A planted symlink at the staging or final response path is replaced, never followed | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | does not follow a pre-planted predictable partial symlink |
| dump | A failed response write returns nothing and logs a warning | new (neither copy) | a failed response write returns nothing and logs instead of throwing |
| dump | Without cleanup a failed dump leaves the files it wrote | new (neither copy) | a failed dump leaves the files it wrote by default |
| dump | With cleanup a failed dump removes every file of its group, partial ones included | new (neither copy) | a failed dump removes every file of its group when cleanup is on |
| dump | Cleanup never removes a file whose exclusive create failed because another writer owns it | new (neither copy) | cleanup leaves a file another writer created at the same name |
| dump | A dump with a maximum-length session and a phase is still recognised by the sweep | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | sweeps tagged dumps with a maximum-length affinity segment |
| dump | The sweep counts and removes response artifacts | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | dump sweep recognizes response artifacts |
| dump | The sweep removes the oldest dumps until under the cap and keeps protected paths | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | dump sweep deletes oldest files until the directory is under its cap |
| dump | The sweep keeps a protected dump even when it is the oldest | new (neither copy) | the sweep keeps a protected dump even when it is the oldest |
| dump | The sweep evicts a dump's files together | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | evicts complete dump artifact groups instead of orphaning request pairs |
| dump | The sweep recognises counters longer than six digits | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | sweeps artifacts whose request counter has grown to seven digits |
| dump | The sweep refuses a symlinked directory | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | refuses a configured symlinked dump directory without deleting target files |
| dump | The sweep leaves files whose names a dumper does not write | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | enforces the cap in a configured custom dump directory |
| dump | A cap of zero, the default, disables the sweep | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | disables dump sweeping when the configured cap is zero |
| dump | The sweep keeps dumps younger than the newness floor | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | preserves files younger than the sweep newness floor |
| dump | The sweep keeps fresh staging files and removes stale ones even under the cap | anthropic-auth packages/core/src/dump.ts (77e4c900), packages/core/src/tests/dump.test.ts | preserves fresh partials and reclaims stale partials even under the cap |
| dump | A capped dumper sweeps after a dump, evicting old groups whole and keeping the new one | anthropic-auth packages/core/src/dump.ts (77e4c900) | a capped dumper evicts the oldest whole dumps after writing a new one |
| dump | An uncapped dumper never sweeps | new (neither copy) | an uncapped dumper never evicts old dumps |
| dump | The automatic sweep runs at most once per interval; sweep() runs now | anthropic-auth packages/core/src/dump.ts (77e4c900) | the automatic sweep runs at most once per interval while sweep runs now |
| auth-menu | Arrow keys move the full-screen selection and every redraw is a new frame | reference/openai-auth/packages/opencode/src/auth/ui/select.ts | renders full-screen and moves the selection with the arrow keys |
| auth-menu | Multiple down and Enter keys in one input chunk are handled in order | new (neither copy) | handles several keys delivered in one input chunk |
| auth-menu | An incomplete escape prefix at a chunk boundary does not become a key | new (neither copy) | an incomplete escape prefix at a chunk boundary is ignored |
| auth-menu | Arrow keys and printable characters in a single chunk preserve key order | new (neither copy) | handles mixed keys delivered in one input chunk |
| auth-menu | Escape cancels the menu, runs nothing and restores raw mode | reference/openai-auth/packages/opencode/src/auth/ui/select.ts | Escape cancels the menu, runs nothing and restores the terminal |
| auth-menu | Without a TTY the menu prints a plain list and runs nothing | new (neither copy) | a non-interactive terminal gets a plain list and nothing runs |
| auth-menu | A declined confirmation keeps a destructive action from running | reference/openai-auth/packages/opencode/src/auth/ui/confirm.ts | a destructive action does not run when its confirmation is declined |
| auth-menu | A destructive action runs after an explicit yes | reference/openai-auth/packages/opencode/src/auth/ui/confirm.ts | a destructive action runs after an explicit yes |
| auth-menu | Confirm answers no without a TTY | new (neither copy) | confirm answers no without an interactive terminal |
| auth-menu | A throwing action is printed and reported, not thrown | new (neither copy) | an action that throws is reported and the menu still completes |
| auth-menu | The menu-completed result is an empty automatic login whose callback fails | reference/openai-auth/packages/opencode/src/auth/methods.ts (completedMenuResult) | the menu-completed result is an empty automatic login whose callback fails |
| auth-menu | The TUI and a first CLI login keep the plugin's normal login | reference/openai-auth/packages/opencode/src/auth/methods.ts (openai-auth b7ceb56 tests/auth-menu.test.ts) | keeps TUI login and first CLI login on the original browser flow |
| auth-menu | The menu opens on a credential, not on a non-empty roster | reference/openai-auth/packages/opencode/src/auth/methods.ts (openai-auth b7ceb56 tests/auth-menu.test.ts) | opens for a signed-in user who has no fallback accounts yet |
| auth-menu | Opening and cancelling the account menu calls no login or poll and writes nothing | reference/openai-auth/packages/opencode/src/auth/methods.ts (openai-auth b7ceb56 tests/auth-menu.test.ts) | opening and cancelling the menu performs no network calls |
| auth-menu | Add account switches to the device-code login when no browser opens, and adds the row | reference/openai-auth/packages/opencode/src/auth/methods.ts (openai-auth b7ceb56 tests/auth-menu.test.ts) | Add account falls back to device flow when the browser opener throws |
| auth-menu | Delete all removes every row through the store except the ids protect keeps, config and state | reference/openai-auth/packages/opencode/src/auth/methods.ts (openai-auth b7ceb56 tests/auth-menu.test.ts) | Delete all removes every non-main raw id and prunes matching state |
| auth-menu | Declining delete all writes nothing | reference/openai-auth/packages/opencode/src/auth/methods.ts (openai-auth b7ceb56 tests/auth-menu.test.ts) | declining Delete all leaves both files byte-unchanged |
| auth-menu | Remove keeps a protected id and removes another only after a yes | new (neither copy) | Remove keeps a protected account and removes another after confirmation |
| auth-menu | Enable or disable toggles the chosen row through the store | new (neither copy) | enable or disable toggles the chosen account through the store |
| auth-menu | Re-authenticate replaces only the chosen row's credential | new (neither copy) | Re-authenticate replaces the chosen account credential |
| auth-menu | Re-authenticate refuses a login as a different identity, writing nothing | new (neither copy) | Re-authenticate refuses a sign-in as a different account |
| auth-menu | Check quotas polls each row once, records through the store and prints windows | reference/openai-auth/packages/opencode/src/auth/methods.ts | Check quotas polls each account once and prints its windows from the store |
| auth-menu | Custody mode hides add, re-authenticate, remove and delete all | new (neither copy) | custody mode lists accounts read-only with enable and disable |
| auth-menu | The doctor applies only the repairs answered yes | reference/openai-auth/packages/opencode/src/auth/doctor.ts | doctor applies only the repairs the operator chose |
| auth-menu | Declining every repair writes nothing | reference/openai-auth/packages/opencode/src/auth/methods.ts (openai-auth b7ceb56 tests/auth-menu.test.ts) | declining Apply repairs leaves both files byte-unchanged |
| auth-menu | A throwing doctor check becomes a finding beside the others | new (neither copy) | a doctor check that throws becomes a finding beside the others |
| store | Settings writes keep every pool-owned key and the state file, and the legacy reader still loads the pool | new (neither copy) | updateSettings writes settings beside the pool, keeping every pool-owned key and the state file unchanged |
| store | A settings result that sets a pool-owned key is refused, writing nothing | new (neither copy) | updateSettings refuses a result that sets a pool-owned key, with both files unchanged |
| store | Settings writes refuse a pending-migration pool and a store call from the mutator | new (neither copy) | updateSettings refuses a pending-migration pool and a store call from inside the mutator, writing nothing |
| store | Settings writes take extra locks before the store locks | new (neither copy) | updateSettings takes extra locks before the store locks |
| store | An account-keyed refresh of an unknown-identity row does not hold off another row's recordIdentity; its commit's dedupe keeps the earlier roster row | new (neither copy) | a row learning the same identity by recordIdentity during the provider call does not wait, and the earlier roster row keeps the account |
| store | An account-keyed refresh whose own commit makes its row the duplicate keeps the consumed rotation on that row, which stays disabled | new (neither copy) | when the in-flight row is later in the roster its own commit disables it, and the rotation the provider consumed stays stored on it |
| store | An add with the same identity during an account-keyed refresh does not wait; commit dedupe keeps the earlier in-flight row | new (neither copy) | an add of a credential for the same identity during the provider call does not wait, and the dedupe at commit follows roster order (x-first) |
| store | An add with the same identity during an account-keyed refresh does not wait; commit dedupe keeps the earlier added row | new (neither copy) | an add of a credential for the same identity during the provider call does not wait, and the dedupe at commit follows roster order (y-first) |
| store | An add with the identity of a row under an account-keyed refresh waits on that row lock | new (neither copy) | an add for the same identity waits on the refreshing row lock and is stored disabled after the rotation commits |
| store | A later row learning the identity of a row under an account-keyed refresh is disabled and cannot refresh | new (neither copy) | a later row learning the identity during the provider call is disabled at once and its refresh refuses |
| store | An earlier row learning the identity disables the in-flight row without losing its rotation; that row's refresh re-keys and waits | new (neither copy) | an earlier row learning the identity disables the in-flight row, whose rotation still commits, and its own refresh re-keys and waits on the in-flight row lock |
| store | Account-keyed provider locks let refreshes of two accounts overlap | new (neither copy) | refreshes of two accounts under their own provider locks are in their provider calls at the same time |
| store | The default provider-wide lock keeps refreshes of two accounts apart | new (neither copy) | refreshes of two accounts under the default provider lock never overlap |
| store | Teardown drains the complete test body before deleting its captured scenario | new (neither copy) | teardown keeps a delayed body and its own scenario alive through its final state read |
| store | A test-runner timeout keeps the test scenario available until its pending refresh settles and the test body finishes its final read outside the store | new (neither copy) | a real runner timeout drains parked store work and final body reads before the successor test without unhandled errors |
| store | A provider lock override named like the row lock waits on itself until its timeout | new (neither copy) | a provider lock override equal to the row lock name waits on the refresh own row lock until its timeout and calls no provider |
| store | Every loaded row reports its credential stamp status; only strict mode makes a non-bound row unbound and no candidate | new (neither copy) | every crafted row loads with its stamp status, and only strict mode makes it unbound |
| store | A stamp binding must agree with the row identity and endpoint; an identity learnt after a binding that named none does not contradict it | new (neither copy) | a replace binding is bound while it names the row identity and endpoint, and mismatched once the config disagrees |
| store | Strict refresh refuses an unbound row before the provider call and before giving it an entry | new (neither copy) | strict refresh refuses every unbound row before the provider call and writes nothing |
| store | A strict pull of an unbound row reports unbound-credential to the pull failure hook without a request | new (neither copy) | strict pull of every unbound row reports unbound-credential with no request and writes nothing |
| store | Strict recordQuota refuses an unbound row | new (neither copy) | strict recordQuota refuses every unbound row and writes nothing |
| store | Strict recordIdentity refuses an unbound row | new (neither copy) | strict recordIdentity refuses every unbound row and writes nothing |
| store | Strict rotate refuses an unbound row, so a rotation never binds it | new (neither copy) | strict rotate refuses every unbound row and writes nothing |
| store | A strict re-add of an unbound row's secret refuses instead of rotating that row | new (neither copy) | strict add of the secret an unbound row holds refuses instead of rotating that row |
| store | Strict mode refuses add, rotate and recordIdentity on a credential-less row; replace still recovers it | new (neither copy) | strict mode keeps a credential-less row out of reach of every path but replace |
| store | Strict mode lets every operation through on a bound row | new (neither copy) | strict mode lets every operation through on a bound row |
| store | A credential swapped in during a strict refresh provider call is refused at commit | new (neither copy) | a credential swapped in during a strict refresh provider call is refused at commit and nothing is written |
| store | A credential swapped in during a strict pull request is refused when the reading is recorded | new (neither copy) | a credential swapped in during a strict pull request is refused when the reading is recorded |
| store | A credential swapped in while a strict rotate waits on the row lock is refused at the locked re-read | new (neither copy) | a credential swapped in while a strict rotate waits on the row lock is refused at the locked re-read |
| store | Strict replace binds fresh material at the next epoch and drops quota and the old identity | new (neither copy) | strict replace of an unbound row binds fresh material at the next epoch and drops what was observed |
| store | After a refused strict re-add, replace binds the row and a re-add then rotates it | new (neither copy) | strict add of an unbound row secret refuses, and replacing the row then binds it |
| store | A strict replace interrupted at each write is whole or torn but bound, and a pull completes it forward | new (neither copy) | a strict replace interrupted at each write is whole or torn, never unbound, and a pull completes it forward |
| store | A row whose stamp is ahead but not a replace's is never completed as torn | new (neither copy) | a strict write never completes an unbound row as if it were torn |
| store | Without requireCredentialStamps a row whose stamp is not bound stays a candidate and every operation accepts it | new (neither copy) | without requireCredentialStamps every unbound row loads and is operated on as before |
| store | Strict mode refuses a row whose OAuth access token alone was swapped beside its stamped refresh token | anthropic-auth .cortexkit/prefrontal/probes/common-auth-strict-043.ts (strict mode must reject an access-only bearer swap) | strict mode must reject an access-only bearer swap |
| store | An added API key's stamp covers its endpoint, so a config-only baseURL change is mismatched | anthropic-auth .cortexkit/prefrontal/probes/common-auth-strict-043.ts (strict mode must reject endpoint-only mutation after initial API add) | strict mode must reject endpoint-only mutation after initial API add |
| store | An ordinary API rotation stamps the row's endpoint, so a later config-only baseURL change is mismatched | anthropic-auth .cortexkit/prefrontal/probes/common-auth-strict-043.ts (ordinary API rotation must preserve endpoint binding) | ordinary API rotation must preserve endpoint binding |
| store | An ordinary OAuth rotation stamps the row's known identity, so a later config-only identity change is mismatched | anthropic-auth .cortexkit/prefrontal/probes/common-auth-strict-043.ts (ordinary OAuth rotation must preserve known identity binding) | ordinary OAuth rotation must preserve known identity binding |
| store | Add, rotate and refresh stamp the row's endpoint, header and known identity; a config-only change of any is mismatched | new (neither copy) | a config-only change of an added, rotated or refreshed row endpoint, header or identity is mismatched |
| store | A stamp without a dispatch digest loads legacy; strict mode refuses it, default mode routes it, a default refresh rebinds it | new (neither copy) | a stamp without a dispatch digest loads legacy: strict refuses it, default mode routes it, and a default refresh rebinds it |
| store | A torn replace whose stamp 0.4.3 wrote (binding, no dispatch digest) is still completed forward by a default-mode store; a strict store leaves it legacy, unbound and unwritten | new (neither copy) | an interrupted replace written by 0.4.3 is still completed forward by a default-mode load, and never by a strict store |
| store | A stamp written by rotate or refresh is never completed as torn, even with the config epoch moved behind it | new (neither copy) | a stamp a rotate or refresh wrote is never completed as torn, even when the config epoch falls behind it |
| store | A learnt identity is bound in the stamp, so a later config change to another account is mismatched and strict recordQuota refuses it | anthropic-auth .cortexkit/prefrontal/probes/common-auth-strict-043.ts (first identity learning must bind the learned identity against later config drift; the probe records the quota, the port expects the strict refusal) | first identity learning must bind the learned identity against later config drift |
| store | A default-mode recordIdentity on a row whose stamp is not bound writes the config only and stamps nothing | new (neither copy) | a default-mode recordIdentity on a row whose stamp is not bound records the identity in the config only and stamps nothing |
| store | A config identity beside a stamp that names none is mismatched | new (neither copy) | a config identity beside a stamp that names none is mismatched |
| store | recordIdentity stamps the identity before the config; a crash at each write point is whole or completed forward, then bound | new (neither copy) | recordIdentity stamps the identity before the config, and a crash at each of its write points is whole or completed forward |
| store | A refresh that learns the identity and crashes before its config write is shown with it, no candidate, and completed by the next write | new (neither copy) | a refresh that learns the identity and crashes before its config write is shown with the identity and completed by the next write |
| store | A strict store does not complete a torn OAuth replace whose access token another writer changed: it loads unbound as on disk, every material-preserving operation refuses with no provider call and no byte written, and no write completes it | anthropic-auth .cortexkit/prefrontal/probes/common-auth-strict-044.ts (strict corrupted-dispatch torn replacement must refuse before any config repair; the probe checks refresh only, the port also pull, recordQuota, recordIdentity, rotate and later writes) | strict corrupted-dispatch torn replacement must refuse before any config repair |
| store | The same for a torn OAuth replace whose expiry another writer changed | new (neither copy) | a strict store neither completes nor operates on a torn OAuth replace whose expiry was changed |
| store | The same for a torn API replace whose key another writer changed (the lineage digest already refused it) | new (neither copy) | a strict store neither completes nor operates on a torn API replace whose key was changed |
| store | The same for a torn API replace whose stamped endpoint another writer changed | new (neither copy) | a strict store neither completes nor operates on a torn API replace whose stamped endpoint was changed |
| store | A strict store still shows an untouched interrupted replace torn and bound and completes it forward, an API key moved to a new endpoint and header included | new (neither copy) | a strict store still completes an untouched interrupted replace forward, OAuth and API to a new endpoint |
| store | Without requireCredentialStamps a torn replace whose access token was changed is still shown completed and completed by the next write | new (neither copy) | without requireCredentialStamps a torn replace whose access token was changed is completed forward as before |
| store | Rows added with provider state keep their own, and a refresh with provider state moves only its row | new (neither copy) | rows added with provider state each load their own, and a refresh of one moves only that row |
| store | A replace with provider state moves only its row | new (neither copy) | a replace of one row moves only that row to the provider state given with it |
| store | A provider-state update fenced on an older credential epoch is refused | new (neither copy) | a provider-state update read at an older credential epoch is refused |
| store | A provider-state update fenced on an identity the row no longer records is refused | new (neither copy) | a provider-state update read for an identity the row no longer records is refused |
| store | A replace stopped at any write point shows each credential only with its own provider state | new (neither copy) | a replace stopped at either write point never pairs a credential with the other credential provider state |
| store | A rotate or refresh stopped at any write point shows each credential only with its own provider state | new (neither copy) | a rotate or refresh stopped at either write point never pairs a credential with the other credential provider state |
| store | A reader interleaved with every write point never pairs a credential with another credential's provider state | new (neither copy) | a reader interleaved with every write point sees each credential only with its own provider state |
| store | Removal clears the provider state and stale writers cannot resurrect it | new (neither copy) | removing a row clears its provider state and a writer that read it before cannot bring it back |
| store | A removal stopped between its writes leaves no loadable provider state and a later add does not inherit it | new (neither copy) | a removal stopped between its writes leaves a provider state no reader loads and no later add inherits |
| store | The codec merge hook decides between the stored and the incoming provider state | new (neither copy) | the codec merge decides between the provider state on disk and the one a write brings |
| store | Replace runs onReplace and stores what it returns | new (neither copy) | replace runs onReplace with the previous provider state and stores what it returns |
| store | A matching replace fence succeeds and advances the epoch | new (neither copy) | an attributed replace with a matching epoch and identity succeeds |
| store | A matching rotate fence succeeds without changing the epoch | new (neither copy) | an attributed rotate with a matching epoch and identity succeeds |
| store | Replace accepts an absent identity only when the row records none | new (neither copy) | an attributed replace with no identity matches only a row with no identity |
| store | Rotate accepts an absent identity only when the row records none | new (neither copy) | an attributed rotate with no identity matches only a row with no identity |
| store | A stale replace fence refuses before the replacement hook or any write and calls onFailure | new (neither copy) | an attributed replace with a stale epoch refuses before hooks and writes nothing |
| store | A stale rotate fence refuses before provider-state merging or any write and calls onFailure | new (neither copy) | an attributed rotate with a stale epoch refuses before hooks and writes nothing |
| store | Replace refuses an absent fence identity against a recorded identity | new (neither copy) | an attributed replace refuses absent against recorded and writes nothing |
| store | Rotate refuses an absent fence identity against a recorded identity | new (neither copy) | an attributed rotate refuses absent against recorded and writes nothing |
| store | Replace refuses a fence identity other than the row's | new (neither copy) | an attributed replace refuses another recorded identity and writes nothing |
| store | Rotate refuses a fence identity other than the row's | new (neither copy) | an attributed rotate refuses another recorded identity and writes nothing |
| store | Replace refuses a recorded fence identity against a row with none | new (neither copy) | an attributed replace refuses recorded against absent and writes nothing |
| store | Rotate refuses a recorded fence identity against a row with none | new (neither copy) | an attributed rotate refuses recorded against absent and writes nothing |
| store | Replace refuses an attribution taken before removal and re-add, even with the same identity | new (neither copy) | an attributed replace refuses an id removed and re-added with the same identity |
| store | Rotate refuses an attribution taken before removal and re-add, even with the same identity | new (neither copy) | an attributed rotate refuses an id removed and re-added with the same identity |
| store | A fenced replace of a removed row stays unknown-row | new (neither copy) | an attributed replace of a removed id stays unknown-row |
| store | A fenced rotate of a removed row stays unknown-row | new (neither copy) | an attributed rotate of a removed id stays unknown-row |
| store | Replace validates the attribution epoch before writing | new (neither copy) | an attributed replace rejects an invalid epoch before writing |
| store | Rotate validates the attribution epoch before writing | new (neither copy) | an attributed rotate rejects an invalid epoch before writing |
| store | Default-mode replace does not complete an interrupted replace on a fence mismatch | new (neither copy) | a fenced replace in default mode leaves an interrupted replace untouched on mismatch |
| store | Default-mode rotate does not complete an interrupted replace on a fence mismatch | new (neither copy) | a fenced rotate in default mode leaves an interrupted replace untouched on mismatch |
| store | Strict-mode replace does not complete an interrupted replace on a fence mismatch | new (neither copy) | a fenced replace in strict mode leaves an interrupted replace untouched on mismatch |
| store | Strict-mode rotate does not complete an interrupted replace on a fence mismatch | new (neither copy) | a fenced rotate in strict mode leaves an interrupted replace untouched on mismatch |
| store | Default-mode replace completes an interrupted replace when fenced on its projected identity and epoch | new (neither copy) | a fenced replace in default mode completes an interrupted replace when attribution matches |
| store | Default-mode rotate completes an interrupted replace when fenced on its projected identity and epoch | new (neither copy) | a fenced rotate in default mode completes an interrupted replace when attribution matches |
| store | Strict-mode replace completes an interrupted replace when fenced on its projected identity and epoch | new (neither copy) | a fenced replace in strict mode completes an interrupted replace when attribution matches |
| store | Strict-mode rotate completes an interrupted replace when fenced on its projected identity and epoch | new (neither copy) | a fenced rotate in strict mode completes an interrupted replace when attribution matches |
| store | Two same-epoch replacements serialize under real locks and only one writes | new (neither copy) | two replacements attributed to the same epoch race under real locks and only one writes |
| store | The replacement hook sees both the previous recorded identity and the incoming identity | new (neither copy) | onReplace receives the previous recorded identity beside the incoming identity |
| store | The replacement hook omits previousIdentity when the row recorded none | new (neither copy) | onReplace omits previousIdentity when the row recorded none |
| store | The replacement hook sees the identity as read under the row lock, not its pre-lock snapshot | new (neither copy) | onReplace sees an identity recorded while replace waited for its row lock |
| store | Replace without onReplace clears the provider state by default | new (neither copy) | replace without onReplace clears the provider state unless one is given with it |
| store | A failing or rejected onReplace leaves the row unchanged | new (neither copy) | an onReplace that throws or returns a rejected value leaves the row as it was |
| store | A 0.5.0 pool without provider state loads and writes byte for byte as before | new (neither copy) | a 0.5.0 pool without provider state loads and writes byte for byte as 0.5.0 did |
| store | Strict stamps refuse provider-state updates on unbound rows, and an unbindable row refuses too | new (neither copy) | strict stamps refuse a provider-state update on an unbound row, and so does a row no stamp can bind it to |
| store | A foreign edit of the credential-bound part is detected, of the rest is not | new (neither copy) | a foreign edit of the credential-bound part hides the provider state, and of the rest does not |
| store | Provider state is shown only beside the credential, epoch and identity it was bound to | new (neither copy) | a provider state is not shown beside a credential, epoch or identity it was not bound to |
| store | An update outside the credential-bound part leaves the stamp unchanged | new (neither copy) | an update of the part not bound to the credential leaves the stamp as it was, and of the bound part rebinds it |
| store | UpdateProviderState mutator semantics: copy, unchanged, clear | new (neither copy) | updateProviderState hands the mutator a copy, writes nothing for an unchanged value and clears on undefined |
| store | Provider state stays bound when the row learns its identity | new (neither copy) | a provider state stays bound when a rotate or recordIdentity records the row identity |
| store | Invalid provider state is refused before any write | new (neither copy) | a provider state that is not JSON, that the codec rejects, or that a store without a codec is given is refused before any write |
| store | A stored provider state the codec rejects is dropped with a reason and the row stays usable | new (neither copy) | a stored provider state the codec rejects is dropped and the row stays usable |
| store | An attributed disable for a replaced credential is refused and writes nothing | new (neither copy) | an attributed disable for a credential the row no longer holds is refused and writes nothing |
| store | A late attributed enable for a replaced credential leaves the successor disabled | reference/antigravity-auth/packages/core/src/account-manager.ts | a late attributed enable for a replaced credential does not switch the new credential back on |
| store | An attributed disable lands its reason and provider state together for every interleaved reader | new (neither copy) | an attributed disable applies its reason and its provider state together |
| store | An attributed disable stopped at any write point shows the row before or after it, and a later enable is not undone | new (neither copy) | an attributed disable stopped at any write point shows the row either before it or after it |
| store | An interrupted transition is shown only while its stamp binds the row | new (neither copy) | a disable stopped between its writes is shown only while its stamp binds the row |
| store | An attributed disable and a concurrent provider-state merge both land | new (neither copy) | an attributed disable and a concurrent merge of the provider state both land |
| store | Strict stamps allow an attributed disable alone on an unbound row and refuse its provider-state change | new (neither copy) | a strict store disables an unbound row on an attribution alone and refuses to write a provider state for it |
| store | A declining provider-state mutator writes nothing and the flag stays | new (neither copy) | a provider-state mutator that declines leaves the row and both files as they were |
| store | An attributed enable lands its provider state with the flag at every write point | new (neither copy) | an attributed enable applies its provider state with the flag, also when stopped between its writes |
| store | A completed interrupted enable keeps one enabled row per identity | new (neither copy) | an enable stopped between its writes keeps one enabled row per identity once completed |
| store | An attributed enable of an enabled row writes only the state file | new (neither copy) | an attributed enable of an enabled row writes its provider state alone |
| store | A provider-state change on disable or enable needs an attribution and a codec | new (neither copy) | a provider-state change on disable or enable needs an attribution and a codec |
| store | A late attributed disable for a removed row's credential is refused after another process re-adds the id with the same identity | new (neither copy) | a late attributed disable for the removed credential is refused and writes nothing (the same identity) |
| store | A late attributed disable for a removed row's credential is refused after another process re-adds the id with no identity | new (neither copy) | a late attributed disable for the removed credential is refused and writes nothing (no identity) |
| store | Late quota, provider-state, identity and enable writes for a removed row's credential are refused after a re-add with the same identity | new (neither copy) | late quota, provider-state, identity and enable writes for the removed credential are refused (the same identity) |
| store | Late quota, provider-state, identity and enable writes for a removed row's credential are refused after a re-add with no identity | new (neither copy) | late quota, provider-state, identity and enable writes for the removed credential are refused (no identity) |
| store | A removal and re-add made entirely by other processes refuses an earlier attribution | new (neither copy) | an attribution held by a process that saw neither the removal nor the re-add is refused |
| store | A re-added id starts past every epoch it held, and the recorded epochs of other ids are kept | new (neither copy) | a re-added id starts past every epoch it held, including those of replaced credentials |
| store | Removing a row without an entry records its epoch 1 | new (neither copy) | a row without an entry that the store removes is not matched by its epoch-1 attribution once re-added |
| store | A re-add continues past the epoch of an entry another writer left behind | new (neither copy) | an id whose roster row another writer removed is re-added past the epoch its leftover entry holds |
| store | The recorded epoch of an id never goes down | new (neither copy) | the recorded epoch of an id never goes down when a later row with that id held a lower one |
| store | An add of an id that held the last safe epoch is refused before writing | new (neither copy) | an add of an id that held the last safe credential epoch is refused and writes nothing |
| store | An attribution survives a refresh and a rotate of the same credential | new (neither copy) | an attribution taken before a refresh and a rotate of the same credential is still accepted |
| commands | All four store sections replaced: no store needed, fixed order kept, actions dispatch | new (neither copy) | a menu with all four slots replaced needs no store and keeps the fixed order |
| commands | A replaced slot takes the built-in's place; other slots still read the store | new (neither copy) | a replaced slot takes the built-in one’s place while the others still read the store |
| commands | A built-in slot without a store is refused at creation | new (neither copy) | a built-in slot without a store is refused when the menu is created |
| commands | A replaced slot refuses its built-in options | new (neither copy) | a replaced slot cannot also take its built-in options |
| commands | Built-in sections project accounts field by field, so no credential reaches a payload | reference/openai-auth/packages/core/src/commands.ts | no built-in section payload carries a credential field even when the store rows carry one |
| commands | A credential-shaped field from a plugin section is scrubbed and its name warned | reference/openai-auth/packages/core/src/commands.ts | a plugin section leaking a credential-shaped field is scrubbed and the dropped names are warned, never the values |
| commands | Apply results pass through the same scrub | reference/openai-auth/packages/core/src/commands.ts | an apply result passes through the same scrub as the dialog payload |
| commands | Sections come in the fixed order | new (neither copy) | sections come in the fixed order whatever order the plugin supplies them in |
| commands | Accounts lists the roster with state as status and type and identity as detail | new (neither copy) | accounts lists the roster in order with enabled state as status and type and identity as detail |
| commands | Add goes through the plugin's login into the store | new (neither copy) | add through a ready login adds the account to the store |
| commands | Remove needs confirmation and honours protect | new (neither copy) | remove deletes the account from the store only once confirmed, and protect refuses an id |
| commands | Disable and enable reach the store | new (neither copy) | disable and enable toggle the account in the store |
| commands | Move and set order go through store.reorder | new (neither copy) | move and set order reorder the roster through store.reorder, and a bad order is refused |
| commands | Quota shows windows and budget; check now goes through the plugin poll | new (neither copy) | quota shows per-account windows and credit budget, and check now goes through the plugin poll |
| commands | Routing mode is written to routing.mode | new (neither copy) | routing mode writes routing.mode beside the pool |
| commands | Killswitch and floors are written under killswitch | new (neither copy) | limits toggles killswitch.enabled and writes per-account floors under killswitch.accounts |
| commands | The Pi renderer walks the same menu through add, reorder and remove | new (neither copy) | the Pi renderer drives add, reorder and remove through the same menu |
| commands | The Pi renderer does not apply a declined irreversible action | new (neither copy) | the Pi renderer does not apply an irreversible action the user declines |
| commands | Irreversible actions always carry and require a confirmation | new (neither copy) | an irreversible action is refused without a confirmation and carries one even when its definition names none |
| commands | Apply requests from the RPC are checked | new (neither copy) | parseApplyRequest keeps a well-formed request and refuses a malformed one |
| commands | A pending login reports to the session that started it | reference/openai-auth/packages/opencode/src/tests/command-session-isolation.test.ts | a second session interleaving inside the add await-window does not steal the add notification |
| commands | Concurrent invocations do not cross results | new (neither copy) | concurrent invocations each get their own apply result |
| commands | A thrown failure shows the generic code and message; its bearer token reaches neither the result nor the log | new (neither copy) | a thrown failure quoting a bearer token shows only the generic code and message |
| commands | A thrown failure quoting an API key of any shape never reaches the result | new (neither copy) | a thrown failure quoting an arbitrary API key never reaches the result |
| commands | A thrown failure quoting an enrollment request secret reaches neither the result nor the log | new (neither copy) | a thrown failure quoting an enrollment request secret never reaches the result |
| commands | A CommandError shows its own code and message, redacted | new (neither copy) | a CommandError shows its own code and message, redacted |
| commands | A store refusal shows the store's message with pool-<kind> as the code | new (neither copy) | a store refusal keeps the store message and names its kind as the code |
| commands | Outcome text is masked, including a plugin-declared key shape | new (neither copy) | an outcome text quoting secrets is masked, using the plugin pattern for its key shape |
| commands | Notifications are redacted before they reach the host | new (neither copy) | a notification sent by an action is redacted before it reaches the host |
| commands | A late login failure is reported by its projected message | new (neither copy) | a late login failure is reported by its projected message, not its exception text |
| commands | A masked knob's default is withheld and an unmasked secret-shaped default is masked | new (neither copy) | a credential-valued knob default is withheld when masked and redacted otherwise |

The claustrum rows carry anthropic-auth titles from `packages/core/src/tests/claustrum-enrollment.test.ts`, `claustrum-scoped.test.ts` and `claustrum-scoped-runtime.test.ts` at anthropic-auth main 77e4c900; the origin column names the anthropic-auth source file each behaviour came from. Rows marked new (neither copy) are the contract changes and additions listed under ./claustrum in adoption-inventory.md, including the end-to-end scenarios, which drive the real `@cortexkit/claustrum-client` over a socket against a mock daemon ported from anthropic-auth's `packages/e2e-tests/src/mock-claustrum.ts`.

| component | behaviour | origin | test |
| --- | --- | --- | --- |
| claustrum | The request secret is on disk before the proposal and only its hash is sent | anthropic-auth/packages/core/src/claustrum-enrollment.ts | persists the raw secret before proposing and hashes the decoded bytes |
| claustrum | A crash before the request id is saved re-proposes with the same secret | anthropic-auth/packages/core/src/claustrum-enrollment.ts | re-proposes with the same persisted secret after a crash before the request id is saved |
| claustrum | Queue saturation stays pending with the secret kept | anthropic-auth/packages/core/src/claustrum-enrollment.ts | keeps the secret and reports retryable queue saturation without inventing a request id |
| claustrum | pending_exists blocks and scrubs the secret | anthropic-auth/packages/core/src/claustrum-enrollment.ts | blocks and scrubs the secret when another live proposal owns the name |
| claustrum | Permanent ceremony refusals block and scrub the secret | anthropic-auth/packages/core/src/claustrum-enrollment.ts | fails terminally and scrubs the secret for permanent ceremony refusals |
| claustrum | Denial scrubs the secret | anthropic-auth/packages/core/src/claustrum-enrollment.ts | removes the request secret when the operator denies enrollment |
| claustrum | Reset clears only terminal ceremony state | anthropic-auth/packages/core/src/claustrum-enrollment.ts | resets only terminal local ceremony state |
| claustrum | The one-shot token is written before pending state is replaced | anthropic-auth/packages/core/src/claustrum-enrollment.ts | writes the one-shot token before replacing pending metadata |
| claustrum | An existing token suppresses every wire call | anthropic-auth/packages/core/src/claustrum-enrollment.ts | an existing token suppresses all wire calls and scrubs interrupted pending state |
| claustrum | A group-readable enrollment file fails closed | anthropic-auth/packages/core/src/claustrum-enrollment.ts | fails closed on an owner-readable enrollment file with group permissions |
| claustrum | The enrollment state is chmodded 0600 before its rename, whatever the umask | new (neither copy) | persists the enrollment state 0600 despite a umask that strips owner write |
| claustrum | A writable ancestor refuses the secret write | anthropic-auth/packages/core/src/claustrum-enrollment.ts | refuses to persist a request secret below an unsafe writable ancestor |
| claustrum | A symlinked state file is refused before any wire call | anthropic-auth/packages/core/src/claustrum-enrollment.ts | refuses a symlinked enrollment state before any wire call |
| claustrum | Concurrent ceremonies send one proposal | anthropic-auth/packages/core/src/claustrum-enrollment.ts | serializes concurrent process instances so only one proposal is sent |
| claustrum | Poll not_found is terminal without re-proposing | anthropic-auth/packages/core/src/claustrum-enrollment.ts | treats poll not_found as permanent without probing through re-proposal |
| claustrum | Permanent poll refusals persist as a visible terminal state | anthropic-auth/packages/core/src/claustrum-enrollment.ts | persists every permanent poll refusal as an operator-visible terminal state |
| claustrum | A terminal code labelled retry on poll still blocks | anthropic-auth/packages/core/src/claustrum-enrollment.ts | blocks a retryable poll refusal whose code is protocol-terminal and stops re-polling |
| claustrum | A terminal code labelled retry on propose still blocks | anthropic-auth/packages/core/src/claustrum-enrollment.ts | blocks a retryable propose refusal whose code is protocol-terminal |
| claustrum | Genuinely retryable poll refusals stay pending | anthropic-auth/packages/core/src/claustrum-enrollment.ts | keeps genuinely retryable poll refusals pending |
| claustrum | Approved metadata without a token is blocked | anthropic-auth/packages/core/src/claustrum-enrollment.ts | blocks approved metadata when the authoritative token file is missing |
| claustrum | Approved status never exposes the token | anthropic-auth/packages/core/src/claustrum-enrollment.ts | reads a persisted approved status without exposing the enrollment token |
| claustrum | Token reads see each atomic replacement | anthropic-auth/packages/core/src/claustrum-enrollment.ts | reads each atomic replacement rather than retaining the previous token |
| claustrum | Token reads refuse symlinks and world-readable files | anthropic-auth/packages/core/src/claustrum-enrollment.ts | refuses symlinks and world-readable token files |
| claustrum | Another host's ceremony cannot be adopted or reset | anthropic-auth/packages/core/src/claustrum-enrollment.ts | a second host cannot adopt or reset another host ceremony on disk |
| claustrum | Token-only status uses the host's own name | anthropic-auth/packages/core/src/claustrum-enrollment.ts | Pi token-only status uses its own consumer name |
| claustrum | A terminal refusal from one process stops another | anthropic-auth/packages/core/src/claustrum-enrollment.ts | a terminal refusal committed by one process stops an older process on its next tick |
| claustrum | Each host gets its own token and state under the plugin state directory | anthropic-auth/packages/core/src/claustrum-enrollment.ts | OpenCode and Pi resolve separate owner-only enrollment paths from the same state root |
| claustrum | Host overrides resolve absolute and relative paths per host | anthropic-auth/packages/core/src/claustrum-enrollment.ts | host-specific overrides resolve absolute and project-relative enrollment paths without crossing hosts |
| claustrum | Enrollment refusals classify as (code, disposition) | new (neither copy) | classifies enrollment refusals as (code, disposition) with the producer code winning |
| claustrum | Token 0600 in a 0700 directory, tightened when looser | new (neither copy) | keeps the token owner-only in an owner-only directory, tightening a group-readable one |
| claustrum | Every dispatch is authorized and the token reread | anthropic-auth/packages/core/src/claustrum-scoped.ts | authorizes every dispatch and rereads the consumer token |
| claustrum | No credential reuse after a refusal | anthropic-auth/packages/core/src/claustrum-scoped.ts | does not reuse a successful credential when the next get refuses |
| claustrum | Invalid or changed served credentials are refused | anthropic-auth/packages/core/src/claustrum-scoped.ts | refuses invalid or changed serving identity {"credentialId":"other"} |
| claustrum | A served identity that differs from the roster's is refused | anthropic-auth/packages/core/src/claustrum-scoped.ts | refuses invalid or changed serving identity {"accountId":"replacement-account"} |
| claustrum | A token inside the serving margin is refused | anthropic-auth/packages/core/src/claustrum-scoped.ts | refuses invalid or changed serving identity {"expiresAtMs":300999} |
| claustrum | The custody placeholder is never served as material | anthropic-auth/packages/core/src/claustrum-scoped.ts | refuses invalid or changed serving identity {"material":"claustrum-tombstone:v1:test"} |
| claustrum | Absent served identity serves; the identity parser checks the token | new (neither copy) | serves when the vault asserts no identity, and checks the plugin parse of the token instead |
| claustrum | Static API keys serve without expiry or TTL demand | new (neither copy) | a static API key is served without an expiry and without a TTL demand |
| claustrum | Only a 401 is reported, with the send-time token and served version | anthropic-auth/packages/core/src/claustrum-scoped.ts | reports only 401 using exact send-time enrollment and served version |
| claustrum | A delivered 401 report is logged without material | anthropic-auth/packages/core/src/claustrum-scoped.ts | logs a delivered 401 report with its served version and no credential material |
| claustrum | An unaccepted report is not logged | anthropic-auth/packages/core/src/claustrum-scoped.ts | does not log a 401 report the vault did not accept |
| claustrum | Copied or foreign receipts cannot be reported | anthropic-auth/packages/core/src/claustrum-scoped.ts | rejects a copied or foreign attempt receipt |
| claustrum | Close fences an in-flight reply | anthropic-auth/packages/core/src/claustrum-scoped.ts | close fences an in-flight credential reply |
| claustrum | An aborted dispatch never reaches the daemon | anthropic-auth/packages/core/src/claustrum-scoped.ts | aborted dispatch never asks the daemon for credentials |
| claustrum | Classify by refresh adapter, authorize by category | anthropic-auth/packages/core/src/claustrum-scoped.ts | filters by native protocol, not model vendor or credential ID spelling |
| claustrum | Route on credential type; static keys only by opt-in | new (neither copy) | admits static API keys by type and category only when the family opts in |
| claustrum | Non-active rows are kept for reconciliation | anthropic-auth/packages/core/src/claustrum-scoped.ts | retains non-active inventory rows for reconciliation, not dispatch |
| claustrum | Absent identity is no claim; a malformed record is skipped and warned | new (neither copy) | an absent identity is no claim, and a malformed record is skipped instead of refusing the inventory |
| claustrum | Overlapping authorizations are not coalesced | anthropic-auth/packages/core/src/claustrum-scoped.ts | does not coalesce overlapping authorizations |
| claustrum | Unknown transport errors are redacted | anthropic-auth/packages/core/src/claustrum-scoped.ts | redacts unknown transport errors containing bearer params |
| claustrum | A malformed token is refused before dispatch | anthropic-auth/packages/core/src/claustrum-scoped.ts | rejects a malformed consumer token before daemon dispatch |
| claustrum | JSON OAuth material is accepted and hidden | anthropic-auth/packages/core/src/claustrum-scoped.ts | accepts JSON OAuth material without exposing it in the receipt projection |
| claustrum | An in-flight get is cancellable | anthropic-auth/packages/core/src/claustrum-scoped.ts | cancels an in-flight scoped get without waiting for its reply |
| claustrum | Record version zero is valid | anthropic-auth/packages/core/src/claustrum-scoped.ts | preserves the producer contract allowing record version zero |
| claustrum | The client decoder still rejects a wire-malformed reply | anthropic-auth/packages/core/src/claustrum-scoped.ts | producer decoder rejects malformed inventory before reconciliation: "" |
| claustrum | Only a new version of the same account replays a 401 | anthropic-auth/packages/core/src/claustrum-scoped.ts | only a changed record version for the same scoped credential and provider identity permits a 401 replay |
| claustrum | Both arms of the 401 retry decision are logged | anthropic-auth/packages/core/src/claustrum-scoped.ts | records both arms of a scoped 401 retry decision without credential material |
| claustrum | Metadata coalesces, dispatch never does | anthropic-auth/packages/core/src/claustrum-scoped-runtime.ts | metadata refresh and connection coalesce, but dispatch authorization never coalesces |
| claustrum | A decline from another process applies before the next poll | anthropic-auth/packages/core/src/claustrum-scoped-runtime.ts | a disabled route is refused even before the next metadata poll |
| claustrum | A failing send reports its exact served version | anthropic-auth/packages/core/src/claustrum-scoped-runtime.ts | quota requests authorize freshly and report the exact served version |
| claustrum | A late connection is closed after shutdown | anthropic-auth/packages/core/src/claustrum-scoped-runtime.ts | a late connector is closed rather than resurrected after shutdown |
| claustrum | Local mode connects to nothing and refuses dispatch | anthropic-auth/packages/core/src/claustrum-scoped-runtime.ts | local mode performs no vault connection and rejects any stale scoped dispatch |
| claustrum | A replaced account's old route is refused | new (neither copy) | a peer replacing an account cannot leave its old route authorized |
| claustrum | Each send gets a fresh receipt bound to its account | new (neither copy) | each send gets a new scoped receipt bound to its provider identity |
| claustrum | A 401 retry on a new record reports that record if it fails too | anthropic-auth/packages/core/src/claustrum-scoped-runtime.ts | profile 401 retries the new record and reports its version if it also fails |
| claustrum | Cancelling a dispatch leaves shared discovery running | anthropic-auth/packages/core/src/claustrum-scoped-runtime.ts | cancelling a dispatch during connection setup does not wait for or cancel shared discovery |
| claustrum | Shutdown rejects waiters and closes a late client | anthropic-auth/packages/core/src/claustrum-scoped-runtime.ts | shutdown rejects connection waiters immediately and closes a late client |
| claustrum | onRoster follows the view cursor | anthropic-auth/packages/core/src/claustrum-scoped-runtime.ts | onRoster fires only when the discovery view changes |
| claustrum | A peer's lease means serving the persisted roster | anthropic-auth/packages/core/src/claustrum-scoped-runtime.ts | two project runtimes sharing storage serve the persisted roster while a peer holds discovery lease |
| claustrum | A 401 recovers only when the same account advances | anthropic-auth/packages/core/src/claustrum-scoped-runtime.ts | quota recovers a 401 only when the same scoped account advances |
| claustrum | Sends never enroll | new (neither copy) | a send never enrolls: without a token it fails before reaching the vault |
| claustrum | Vault rows go through /routing and /quota with local rows | new (neither copy) | vault rows route through /routing admission and /quota projection alongside local rows |
| claustrum | Vault credentials become secret-free routing rows | new (neither copy) | discovery projects vault credentials as secret-free routing rows |
| claustrum | No main record | new (neither copy) | there is no main: a record named exactly after the provider is an ordinary pool account |
| claustrum | A replaced account inherits no route or quota | anthropic-auth/packages/core/src/claustrum-scoped-roster.ts | identity replacement does not inherit quota, profile or route identity |
| claustrum | A later-learned identity keeps the route | new (neither copy) | an identity learned later keeps the route and its quota |
| claustrum | Duplicate logins are one row | anthropic-auth/packages/core/src/claustrum-scoped-roster.ts | duplicate login records never create duplicate quota weight |
| claustrum | A decline during discovery survives the commit | anthropic-auth/packages/core/src/claustrum-scoped-roster.ts | fresh config mutation during discovery is preserved at commit |
| claustrum | A discovery that lost its lease cannot commit | anthropic-auth/packages/core/src/claustrum-scoped-roster.ts | a delayed discovery that lost its lease cannot overwrite a successor inventory |
| claustrum | Failed discovery or leaving custody writes nothing | anthropic-auth/packages/core/src/claustrum-scoped-roster.ts | discovery failure and switching to local during discovery never delete accounts |
| claustrum | Route ids never reuse a reserved or replaced id | anthropic-auth/packages/core/src/claustrum-scoped-roster.ts | a replacement cannot reuse an unrelated pre-existing route id |
| claustrum | Quota for a replaced account is dropped | new (neither copy) | a quota observation taken for a replaced account is dropped |
| claustrum | A malformed record keeps its last good projection | new (neither copy) | a record skipped as malformed keeps its last good projection instead of reading as removed |
| claustrum | A login whose vault identity is respelled keeps its row, quota and decline | new (neither copy) | a login that gains its organization in the vault keeps its route, quota and decline through the consumer |
| claustrum | A person's second organization never takes the row of the login that had it | new (neither copy) | a person with two organizations keeps the row only for the login that had it |
| claustrum | A decline follows a respelled identity in both directions | new (neither copy) | a switched-off login stays off when its identity changes, in both directions |
| claustrum | A roster changed by an exact-only version is repaired once | new (neither copy) | a roster an exact-only version already changed is repaired once |
| claustrum | A projection without the same-account hook is unchanged | new (neither copy) | without a hook every projection is what it was before the hook existed |
| claustrum | A returning declined account stays declined | new (neither copy) | a declined account that leaves the vault and returns is still declined |
| claustrum | Interlock follows the account, credential id while the account is unknown | anthropic-auth/packages/core/src/claustrum-scoped-roster.ts | the declined interlock follows a known account across credential ids, and falls back to the credential id while the account is unknown |
| claustrum | A decline survives a new credential id, an alias, removal and return | anthropic-auth/packages/core/src/claustrum-scoped-roster.ts | a declined account stays declined under a new credential id or alias, and after leaving and returning |
| claustrum | A different account behind a declined credential id has its own policy | anthropic-auth/packages/core/src/claustrum-scoped-roster.ts | a different account behind a declined credential id has its own policy, and the declined account stays declined when it returns |
| claustrum | An identity omission keeps the last known binding (A, unknown, A) | new (neither copy) | a temporary identity omission keeps the last known binding, so the same account returns with its route, aliases and quota |
| claustrum | A known replacement after an omission inherits nothing (A, unknown, B) | new (neither copy) | a known replacement after a temporary identity omission inherits no route, quota or decline |
| claustrum | Incomplete reply: a malformed representative stays a member | new (neither copy) | an incomplete reply keeps an account whose representative record is malformed, with that record still a member |
| claustrum | Incomplete reply: a malformed or duplicated fallback stays stale | new (neither copy) | a malformed or duplicated fallback record keeps its account as stale |
| claustrum | Incomplete reply: an unrecoverable id keeps every unaccounted account, a newcomer is added | new (neither copy) | a record with no recoverable id keeps every unaccounted account and still adds a valid newcomer |
| claustrum | Incomplete reply: a malformed alias stays a member | new (neither copy) | a malformed alias record stays a member of its account |
| claustrum | Only a complete reply removes an account | new (neither copy) | a complete reply that no longer lists an account removes it |
| claustrum | A credential re-listed under another account leaves the stale row | new (neither copy) | a credential an incomplete reply re-lists under another account is never authorized or quota-recorded under its old account |
| claustrum | The quota fence needs the served credential and account | anthropic-auth/packages/core/src/claustrum-scoped.ts | a quota observation must name the served credential and account, and an absent side never matches a known one |
| claustrum | A proven account read into a never-bound row binds it; a later other account inherits nothing | new (neither copy) | a reading with a proven account on a row that has never had one binds that account, so a later list naming another account inherits no quota |
| claustrum | An accountless reading on a never-bound row is kept and binds nothing (absent/absent) | new (neither copy) | a reading with no account on a row that has never had one is kept and binds nothing |
| claustrum | A proven account never binds an accountless row of several credentials | new (neither copy) | a reading with a proven account on an accountless row with several credentials is refused |
| claustrum | Asserted identity is kept apart from expected identity | new (neither copy) | the receipt keeps what the vault asserted apart from what the roster expected |
| claustrum | requireAssertion demands the vault's own credential and account assertion | anthropic-auth/packages/core/src/claustrum-scoped.ts | requireAssertion refuses a receipt unless the vault asserts the credential id and the expected account identity |
| claustrum | The consumer passes requireAssertion to every authorization | new (neither copy) | requireAssertion applies to every authorization the consumer makes |
| claustrum | Primary hook binds main to its record's account, same-account representative | anthropic-auth/packages/core/src/claustrum-scoped-roster.ts | the primary hook binds main to the account its record claims, served by a same-account credential when the record itself is cold |
| claustrum | Primary hook: complete without the record is absent, no promotion | anthropic-auth/packages/core/src/claustrum-scoped-roster.ts | a complete inventory without the primary record means main is absent, and no fallback is promoted |
| claustrum | Primary hook: malformed, unclaimed or incomplete is unavailable | new (neither copy) | a malformed, unclaimed or possibly unlisted primary is unavailable rather than absent, and keeps the last verified binding |
| claustrum | Primary hook reports a known replacement | new (neither copy) | a known replacement of the primary account is reported so account-owned state can be invalidated |
| claustrum | Primary hook refuses a changed expected account | new (neither copy) | the primary hook refuses a request whose expected account is no longer the one main holds |
| claustrum | A host login under custody fails closed | anthropic-auth/packages/core/src/claustrum.ts | a real login landing in the host slot under custody fails closed |
| claustrum | The placeholder in local mode asks for a login | anthropic-auth/packages/core/src/claustrum.ts | the custody placeholder in local mode asks for a login instead of serving |
| claustrum | The placeholder is provider-specific and never a credential | anthropic-auth/packages/core/src/claustrum.ts | the placeholder is provider-specific and never mistaken for a credential |
| claustrum | Cold vault accounts never route (real client) | anthropic-auth/packages/e2e-tests/src/mock-claustrum.ts | a cold vault account is listed but never routed or authorized |
| claustrum | The served project id is non-secret receipt metadata, not roster metadata (real client) | new (neither copy) | a scoped send receipt carries only the vault-served project id |
| claustrum | No served project id means no receipt field, even with roster or token metadata (real client) | new (neither copy) | a scoped send receipt omits projectId when the vault serves none |
| claustrum | Project changes take effect on the next send without discovery or a version bump (real client) | new (neither copy) | successive scoped sends use the project id served for each attempt |
| claustrum | A warm account goes cold after a served 401 (real client) | anthropic-auth/packages/e2e-tests/src/mock-claustrum.ts | a warm account goes cold after a served 401 and leaves routing |
| claustrum | A 401 names its own record (real client) | anthropic-auth/packages/e2e-tests/src/mock-claustrum.ts | a 401 is attributed to the record that served it |
| claustrum | Captured antigravity auth_method and refresh adapter decode as an OAuth route; the opaque 261-byte payload serves with asserted account, project id and record version, including the 401 report (real client 0.6.2) | vault owner list_scoped/get_scoped capture 2026-10-07 (placeholder identities) | the captured antigravity wire credential routes and serves an asserted OAuth receipt |
| claustrum | The captured antigravity row is excluded when its refresh adapter differs from the family's (real client 0.6.2) | vault owner list_scoped capture 2026-10-07 (placeholder identities), negative control | the captured antigravity wire credential with another refresh adapter is not routed |
| claustrum | The captured antigravity row is excluded when its categories lack the family's grant selector (real client 0.6.2) | vault owner list_scoped capture 2026-10-07 (placeholder identities), negative control | the captured antigravity wire credential outside the family category is not routed |
| claustrum | A malformed record is skipped (real client) | new (neither copy) | a malformed vault record is skipped and warned about while the rest of the list is used |
| claustrum | Enrollment resumes the poll after a restart (real client) | new (neither copy) | enrollment resumes after a restart between propose and poll |
| claustrum | Enrollment re-proposes after a lost reply (real client) | new (neither copy) | enrollment re-proposes with the persisted secret after a restart before the request id was saved |
| claustrum | Declined interlock over refreshes (real client) | new (neither copy) | a declined vault account stays declined across refreshes and version bumps until its account changes |
| claustrum | View cursor ignores token refreshes (real client) | new (neither copy) | the view cursor notifies on visible changes and ignores token refreshes |
| claustrum | The first silent `get_scoped` records an outage at the 10-second deadline | new (`test/claustrum/receipt-wait.test.ts`) | the first silent fresh authorize records an outage at ten seconds |
| claustrum | Only one foreground attempt runs during an outage, across different accounts | new (`test/claustrum/receipt-wait.test.ts`) | concurrent cold authorizes during an outage admit only one foreground attempt |
| claustrum | An unreachable foreground attempt triggers a 30-second rest | new (`test/claustrum/receipt-wait.test.ts`) | a failed outage attempt rests thirty seconds before the next attempt |
| claustrum | A successful foreground attempt restores immediate fresh authorization | new (`test/claustrum/receipt-wait.test.ts`) | an outage attempt recovers for the next cold authorize without backoff |
| claustrum | A background probe answer ends the rest early | new (`test/claustrum/receipt-wait.test.ts`) | a background probe answer ends an active outage rest |
| claustrum | A timed-out or unreachable vault call that began before the vault last answered cannot start an outage | new (`test/claustrum/receipt-wait.test.ts`) | a vault answer prevents a pending young-outage retry deadline from reopening the outage |
| claustrum | A late answer restores reachability but leaves no usable receipt | new (`test/claustrum/receipt-wait.test.ts`) | a late fresh answer clears the outage without keeping or serving its receipt |
| claustrum | Usable kept receipts still serve during a foreground attempt and rest | new (`test/claustrum/receipt-wait.test.ts`) | a kept receipt still serves during a failed cold attempt and its rest |
| claustrum | An answered refusal retains its error type and ends the outage | new (`test/claustrum/receipt-wait.test.ts`) | an answered refusal from an outage attempt keeps its original error and ends the outage |
| claustrum | Transport observers receive one outage and recovery notification per transition | new (`test/claustrum/receipt-wait.test.ts`) | custody emits one transition callback per outage and probe recovery |
| claustrum | Callback failures warn without replacing the vault outcome | new (`test/claustrum/receipt-wait.test.ts`) | throwing and rejecting transport callbacks do not affect authorize |
| claustrum | Shared custody notifies open hub members independently | new (`test/claustrum/hub.test.ts`) | a shared custody hub notifies both consumers until one closes |
| opencode2 | Every hook, including experimental.ws.send without an adapter frame rewrite, is scoped to the adapter's provider | new (neither copy) | registers every hook scoped to the adapter provider |
| opencode2 | model.request picks the account per session and request kind and sets its headers, with the attempt mark | new (neither copy) | model.request picks the account per session and kind and sets its headers |
| opencode2 | A later request of the same session can switch account and is told the previous one | new (neither copy) | a later request of the same session switches account and names the previous one |
| opencode2 | http.request writes the account credential over the host credential, keeping the body, and removes the attempt mark | new (neither copy) | http.request writes the account credential over the host credential |
| opencode2 | The WebSocket handshake writes the account credential over the host credential and removes the attempt mark | new (neither copy) | ws handshake writes the account credential over the host credential |
| opencode2 | A transport hook picks the account when model.request did not run, and the select event names the hook | new (neither copy) | a transport hook picks the account when model.request did not run |
| opencode2 | HTTP quota headers are attributed through the session and kind record | new (neither copy) | http quota headers are attributed to the account recorded for the request |
| opencode2 | WebSocket quota frames are attributed through the session and kind record | new (neither copy) | ws quota frames are attributed to the account recorded for the session and kind |
| opencode2 | The HTTP event stream is inspected for quota, output and refusals without being consumed | new (neither copy) | the http event stream is inspected without being consumed |
| opencode2 | A refusal before output is retried at once, after the limit listeners finish, and the next choice is told the refused account | new (neither copy) | retry before output reroutes at once after the limit listeners finish |
| opencode2 | A refusal after output is not retried | new (neither copy) | retry after output vetoes the host retry |
| opencode2 | Errors that are not account limits keep the host's retry decision | new (neither copy) | retry leaves the host decision alone for errors that are not limits |
| opencode2 | A limit recognised only from the retry error still reroutes | new (neither copy) | a limit named only by the retry error still reroutes |
| opencode2 | No available account refuses the request in model.request and vetoes its retry | new (neither copy) | a request with no account is refused and its retry vetoed |
| opencode2 | A request still carrying the host placeholder is refused on HTTP and WebSocket | new (neither copy) | a request still carrying the host placeholder is refused before it leaves |
| opencode2 | Request, response and handshake URL rewrites apply, and detection sees the provider's own events | new (neither copy) | request and response rewrites run around detection |
| opencode2 | An HTTP error response is classified from a copy of its body; the host still reads it | new (neither copy) | an error response is classified from a copy of its body |
| opencode2 | Records are bounded oldest-first and a deleted session's records are dropped | new (neither copy) | records are bounded and a deleted session is forgotten |
| opencode2 | A throwing listener is logged and never reaches the host | new (neither copy) | a throwing listener is logged and never reaches the host |
| opencode2 | Dispose removes every hook and ends the session-deletion listener | new (neither copy) | dispose removes every hook and ends the session listener |
| opencode2 | After dispose begins, a late owned HTTP response becomes a fixed retryable 503 and a foreign one passes unchanged | new (neither copy) | dispose refuses only owned HTTP responses even after hook deregistration |
| opencode2 | The disposal 503 cancels the discarded provider body through the installer's wrapper without waiting | new (neither copy) | dispose cancels a wrapped provider body without waiting for it |
| opencode2 | An attempt's value from accountHeaders reaches its select, quota, limit, response, stream-event, frame, end and retry hand-backs, and never another attempt's, with HTTP and WebSocket sessions interleaved | new (neither copy) | an attempt value reaches every event of its own attempt across interleaved sessions |
| opencode2 | Sequential attempts of one session and kind keep their own values on both transports; the retry hook's error classifier and event get the attempt it judged | new (neither copy) | two sequential attempts in one session keep their own values |
| opencode2 | A cancelled HTTP response body ends its attempt as cancelled, with output as observed | new (neither copy) | cancelling the response ends the attempt with output as observed |
| opencode2 | Frames before a handshake, after the attempt ended or after the next model.request, and responses on an unknown request once the attempt has its response, reach no attempt | new (neither copy) | an event with no attributable attempt reaches no attempt |
| opencode2 | A response handed back on a request object the installer did not produce is dropped, with one warning | new (neither copy) | a response the host hands back on another request object is dropped, even with one attempt outstanding |
| opencode2 | A delayed copied response of an earlier attempt never reaches the newer attempt | new (neither copy) | a delayed copied response of an earlier attempt is not attributed to the newer one |
| opencode2 | A late 401 of an older same-account attempt is reported on that attempt's own handle | new (neither copy) | a late 401 of an older same-account attempt is reported on that attempt, never on the newer credential version |
| opencode2 | An error-status response ends its attempt at once with its status, and the retry hook waits for onAttemptEnd to settle | new (neither copy) | an error response ends its attempt at once and the retry waits for the end callback |
| opencode2 | An open attempt is ended as abandoned, once, by a newer attempt of its session and kind (WebSocket), by forgetting its session and by dispose | new (neither copy) | a newer attempt, a forgotten session or dispose abandons an open attempt once |
| opencode2 | Two in-flight HTTP attempts of one session and kind keep their own account, headers, rewritten body, quota, stream error and end; the retry judges the one that failed, reroutes it and tells only the next attempt | new (neither copy) | two in-flight http attempts of one session and kind keep their own account, body, response, error and retry |
| opencode2 | Sends are tied to their attempt by its mark, not by order; a retry with two open attempts and nothing to tell them apart keeps the host decision and ends neither; a later failure is judged on its own attempt | new (neither copy) | a retry that cannot tell open attempts apart keeps the host decision and touches neither |
| opencode2 | Each WebSocket handshake binds its own attempt by its mark and abandons the earlier WebSocket attempt of its session and kind; frames go to the newest | new (neither copy) | websocket attempts of one session and kind stay serial: each handshake binds its own attempt and ends the one before |
| opencode2 | A send without its mark falls back to the newest waiting attempt, warning once when that is a guess | new (neither copy) | a send without its mark among several waiting attempts goes to the newest, with one warning |
| opencode2 | A mark naming an attempt of another session or kind is ignored | new (neither copy) | a mark naming an attempt of another session or kind is ignored |
| opencode2 | An HTTP attempt the retry hook judged while still open is abandoned by the next attempt of its session and kind | new (neither copy) | an attempt the retry hook judged while open is abandoned by the next attempt |
| opencode2 | answeredBy rebinds the attempt to the account that answered: quota, limit, end, retry reroute and the next choice name that account, once, and never the chosen one | new (neither copy) | a response another account answered is attributed to that account only, once |
| opencode2 | A rebound attempt names the account it moved from and keeps its value when the answer carries none | new (neither copy) | the rebound attempt names the chosen account it moved from |
| opencode2 | A throwing answeredBy ends the attempt as failed and attributes the response to no one | new (neither copy) | a throwing answeredBy ends the attempt as failed and attributes nothing |
| opencode2 | A verdict error and a throwing transport hook end the attempt as failed | new (neither copy) | a failure reported in the stream or by a transport hook ends the attempt as failed |
| opencode2 | A transport hook on an attempt that already went out starts a new attempt | new (neither copy) | a second send without model.request gets its own attempt |
| opencode2 | Bare header edits still work and leave the attempt value undefined; the attempt's transport is set by the transport hook | new (neither copy) | bare header edits leave the attempt value undefined |
| opencode2 | A throwing onAttemptEnd is logged and never reaches the host | new (neither copy) | a throwing end callback is logged and never reaches the host |
| opencode2 | experimental.ws.send is registered and provider-scoped when the adapter rewrites frames | new (neither copy) | the send hook is provider-scoped when the adapter rewrites frames |
| opencode2 | Every outgoing frame of the provider is rewritten, with the live attempt or none; other providers' frames are untouched | new (neither copy) | every outgoing frame is rewritten, with its attempt when one can be tied to it |
| opencode2 | A frame rewrite returning undefined sends the frame unchanged | new (neither copy) | a rewrite returning undefined sends the frame unchanged |
| opencode2 | Forget after account choice fences model.request before accountHeaders, header publication or a send | new (neither copy) | forget after chooseAccount refuses model.request without publishing or preparing auth |
| opencode2 | Forget after headers fences model.request before remembering or publishing an attempt | new (neither copy) | forget after accountHeaders refuses model.request without publishing or preparing auth |
| opencode2 | Dispose after account choice fences model.request before accountHeaders or a send | new (neither copy) | dispose after chooseAccount refuses model.request without publishing or preparing auth |
| opencode2 | Dispose after headers fences model.request before remembering or publishing an attempt | new (neither copy) | dispose after accountHeaders refuses model.request without publishing or preparing auth |
| opencode2 | Forget after account choice fences a fallback HTTP selection before accountHeaders or transport preparation | new (neither copy) | forget after chooseAccount refuses http.request without publishing or preparing auth |
| opencode2 | Forget after headers fences a fallback HTTP selection before remembering or transport preparation | new (neither copy) | forget after accountHeaders refuses http.request without publishing or preparing auth |
| opencode2 | Dispose after account choice fences a fallback HTTP selection before accountHeaders or transport preparation | new (neither copy) | dispose after chooseAccount refuses http.request without publishing or preparing auth |
| opencode2 | Dispose after headers fences a fallback HTTP selection before remembering or transport preparation | new (neither copy) | dispose after accountHeaders refuses http.request without publishing or preparing auth |
| opencode2 | Forget after account choice fences a fallback WebSocket selection before accountHeaders or handshake preparation | new (neither copy) | forget after chooseAccount refuses experimental.ws.handshake without publishing or preparing auth |
| opencode2 | Forget after headers fences a fallback WebSocket selection before remembering or handshake preparation | new (neither copy) | forget after accountHeaders refuses experimental.ws.handshake without publishing or preparing auth |
| opencode2 | Dispose after account choice fences a fallback WebSocket selection before accountHeaders or handshake preparation | new (neither copy) | dispose after chooseAccount refuses experimental.ws.handshake without publishing or preparing auth |
| opencode2 | Dispose after headers fences a fallback WebSocket selection before remembering or handshake preparation | new (neither copy) | dispose after accountHeaders refuses experimental.ws.handshake without publishing or preparing auth |
| opencode2 | A reused session id has an independent selection lifetime and no previous account or retry from revoked work | new (neither copy) | a new selection reusing a forgotten session succeeds while its old selections settle |
| opencode2 | Forget revokes only its own session even while other selections are pending | new (neither copy) | forgetting one session leaves concurrent selections of another session untouched |
| opencode2 | The real in-flight map drops forgotten sessions immediately and releases all tokens after success or adapter failure | new (neither copy) | in-flight tracking drops forgotten sessions immediately and all tokens when selections settle |
| opencode2 | Forget during the model selection handoff refuses locally without publishing auth | new (neither copy) | forget at the selection handoff refuses model.request before publishing auth |
| opencode2 | Forget during the HTTP selection handoff refuses locally without publishing auth | new (neither copy) | forget at the selection handoff refuses http.request before publishing auth |
| opencode2 | Forget during the WebSocket selection handoff refuses locally without publishing auth | new (neither copy) | forget at the selection handoff refuses experimental.ws.handshake before publishing auth |
| opencode2 | Forget during an asynchronous HTTP request rewrite refuses locally without replacing the host request | new (neither copy) | forget during an HTTP rewrite refuses the prepared authenticated request |
| opencode2 | Forget while retry awaits the attempt end prevents a stale retry event or pending retry from reappearing | new (neither copy) | forget while retry awaits attempt end refuses locally without remembering a retry |
| opencode2 | Forget while retry awaits a limit listener prevents a stale retry event or pending retry from reappearing | new (neither copy) | forget while retry awaits limit listener refuses locally without remembering a retry |
| opencode2 | A code login writes into the pool and the host receives only a placeholder | new (neither copy) | a code login writes into the pool and leaves the host a placeholder |
| opencode2 | An automatic login resolves to the placeholder only after the pool write | new (neither copy) | an automatic login resolves to a placeholder only after the pool write |
| opencode2 | A failed pool write fails the host login | new (neither copy) | a failed pool write fails the host login |
| opencode2 | Host refresh renews only this integration's placeholder | new (neither copy) | host refresh renews only this integration's placeholder |
| opencode2 | Host refresh refuses a real OAuth credential with the same method ID | new (neither copy) | host refresh refuses a real OAuth credential with the same method ID |
| opencode2 | Host refresh refuses another integration's placeholder | new (neither copy) | host refresh refuses another integration's placeholder |
| opencode2 | Placeholder credentials are recognised per integration and carry no routable secret | new (neither copy) | placeholder credentials are recognised and carry no routable secret |
| opencode2 | The server-sent event watcher forwards bytes unchanged and reassembles events split across chunks | new (neither copy) | passes the body through unchanged and reports events split across chunks |
| rpc | Split HTTP/1.0 headers and UTF-8 JSON bodies, with and without length | new (neither copy) | raw RPC transport reads split headers and UTF-8 bodies with or without Content-Length |
| rpc | Truncated, reset and stalled responses fail within total deadline without socket leaks | new (neither copy) | raw RPC transport rejects truncated, reset and stalled bodies and closes sockets |
| rpc | Length overruns, Transfer-Encoding, malformed JSON and HTTP errors fail closed | new (neither copy) | raw RPC transport rejects length overruns, transfer encoding, invalid JSON and non-2xx |
| rpc | Header and body byte caps enforced without waiting for EOF | new (neither copy) | raw RPC transport bounds headers and response bodies before EOF |

| store | Quarantine a contradicted refresh identity while preserving the successor | new (neither copy) | a contradicted known identity persists the successor bound but disabled without propagating it |
| store | Preserve ordinary refresh identity controls | new (neither copy) | matching, learnt and absent refresh identities retain ordinary rotation and propagation |
| store | Strict matching dispatch completes a crash-real contradicted-refresh transition | new (neither copy) | unchanged dispatch completes a real-crash contradicted refresh transition |
| store | Strict transition recovery refuses an access-only edit before config repair | new (neither copy) | access-only edit refuses a real-crash transition without repairing file bytes |
| store | Strict transition recovery refuses an expiry-only edit before config repair | new (neither copy) | expires-only edit refuses a real-crash transition without repairing file bytes |
| store | Non-strict transition recovery retains its behavior after an access-only edit | new (neither copy) | non-strict recovery still completes a real-crash transition after an access-only edit |
| store | Non-strict transition recovery retains its behavior after an expiry-only edit | new (neither copy) | non-strict recovery still completes a real-crash transition after an expires-only edit |
| store | Strict transition recovery refuses a missing dispatch digest before config repair | new (neither copy) | missing dispatch refuses a real-crash transition without repairing file bytes |
| store | Contradicted refresh crash before state write | new (neither copy) | a contradicted refresh crash at before-state-write never exposes rotated enabled credentials |
| store | Contradicted refresh crash after state write | new (neither copy) | a contradicted refresh crash at after-state-write never exposes rotated enabled credentials |
| store | Contradicted refresh crash before config write | new (neither copy) | a contradicted refresh crash at before-config-write never exposes rotated enabled credentials |
| store | Contradicted refresh crash after config write | new (neither copy) | a contradicted refresh crash at after-config-write never exposes rotated enabled credentials |
| store | Document the pre-existing exchange-before-persistence crash window | new (neither copy) | ordinary and contradicted exchanges both lose an in-memory successor before the first state rename |
| store | Replacement recovery resolves quarantine without enabling | new (neither copy) | a crashed identity-validated replacement resolves refresh quarantine without enabling the row |

| rpc | Default pending cursor/session validation without draining | new (neither copy) | pending rejects malformed default cursors and sessions without draining |
| rpc | Compatible cursor and session defaults | new (neither copy) | pending defaults preserve absent cursor and empty string session |
| rpc | Plugin pending parser sees raw values and controls 4xx responses | new (neither copy) | pending custom parser sees raw params and controls refusal status |
| rpc | Returns the notification array after the async drain promise fulfills | new (neither copy) | pending async drain returns resolved messages |
| rpc | Async drain rejection is sanitized and logged | new (neither copy) | pending async rejection is sanitized and logged at warn |
| rpc | Mutually exclusive drain options | new (neither copy) | RPC server requires exactly one synchronous or asynchronous drain |
| rpc | Raw non-object JSON reaches custom pending parser before session policy | new (neither copy) | pending custom parser receives non-object bodies before session checks |
| rpc | Stop closes a peer that sent incomplete headers | new (neither copy) | RPC stop closes a peer that sent incomplete headers |
| rpc | Prompt shutdown of partial requests on the running Bun (1.3.14 in CI, 1.4.2 locally) | new (neither copy) | RPC stop closes held partial requests under the running Bun |
| rpc | Prompt shutdown of partial requests on Node 24 | new (neither copy) | RPC stop closes held partial requests under Node 24 |
| rpc | A pending apply's deadline timer does not hold the process open after stop, on the running Bun | antigravity-auth report against 0.9.3: after stop(), a never-settling apply kept the process alive until applyDeadlineMs | a pending apply does not keep the process alive after stop under the running Bun |
| rpc | A pending apply's deadline timer does not hold the process open after stop, on Node 24 | antigravity-auth report against 0.9.3: after stop(), a never-settling apply kept the process alive until applyDeadlineMs | a pending apply does not keep the process alive after stop under Node 24 |

| rpc | Exclusive private staging regression | new (neither copy) | port staging protects old file under Bun |
| rpc | Exclusive private staging regression | new (neither copy) | port staging protects old symlink under Bun |
| rpc | Exclusive private staging regression | new (neither copy) | port staging protects collision file under Bun |
| rpc | Exclusive private staging regression | new (neither copy) | port staging protects collision symlink under Bun |
| rpc | Exclusive private staging regression | new (neither copy) | port staging protects old file under Node 24 |
| rpc | Exclusive private staging regression | new (neither copy) | port staging protects old symlink under Node 24 |
| rpc | Exclusive private staging regression | new (neither copy) | port staging protects collision file under Node 24 |
| rpc | Exclusive private staging regression | new (neither copy) | port staging protects collision symlink under Node 24 |
| fs | Existing stage fails closed | new (neither copy) | atomic writer refuses an existing stage file |
| dump | Existing stage fails closed | new (neither copy) | response dump refuses an existing stage file |
| fs | Existing stage fails closed | new (neither copy) | atomic writer refuses an existing stage symlink |
| dump | Existing stage fails closed | new (neither copy) | response dump refuses an existing stage symlink |
| fs | Descriptor chmod overrides restrictive umask | new (neither copy) | atomic writer restores private mode despite restrictive umask |
| rpc | Descriptor chmod overrides restrictive umask | new (neither copy) | port staging protects restrictive umask under Bun |
| rpc | Descriptor chmod overrides restrictive umask | new (neither copy) | port staging protects restrictive umask under Node 24 |
| rpc | Client-only subpath loads no server modules | new (neither copy) | ./rpc/client loads only client, port-file and private IO modules without the server |
| rpc | Client-only subpath is the same functions as ./rpc | new (neither copy) | ./rpc/client exports the same client functions as ./rpc |
| claustrum | accepts a group-writable ancestor owned by the effective user and private group | new (neither copy) | accepts a group-writable ancestor owned by the effective user and private group |
| claustrum | refuses a group-writable ancestor with another explicit group member | new (neither copy) | refuses a group-writable ancestor with another explicit group member |
| claustrum | refuses a group-writable ancestor with another primary-gid user | new (neither copy) | refuses a group-writable ancestor with another primary-gid user |
| claustrum | refuses a group-writable ancestor when its gid is absent | new (neither copy) | refuses a group-writable ancestor when its gid is absent |
| claustrum | refuses a group-writable ancestor when account files are unreadable | new (neither copy) | refuses a group-writable ancestor when account files are unreadable |
| claustrum | refuses a group-writable ancestor owned by another uid | new (neither copy) | refuses a group-writable ancestor owned by another uid |
| claustrum | refuses a group-writable ancestor with another gid | new (neither copy) | refuses a group-writable ancestor with another gid |
| claustrum | refuses a world-writable ancestor even with a private group | new (neither copy) | refuses a world-writable ancestor even with a private group |
| claustrum | accepts a sticky world-writable ancestor | new (neither copy) | accepts a sticky world-writable ancestor |
| claustrum | refuses a group-writable ancestor when its uid is absent | new (neither copy) | refuses a group-writable ancestor when its uid is absent |
| claustrum | refuses malformed account records rather than assuming a private group | new (neither copy) | refuses malformed account records rather than assuming a private group |
| claustrum | authorizes with an owner-only token below a non-private writable ancestor | new (neither copy) | authorizes with an owner-only token below a non-private writable ancestor |
| claustrum | refuses a foreign-owned token even below a writable ancestor | new (neither copy) | refuses a foreign-owned token even below a writable ancestor |
| claustrum | refuses a group-readable token even below a writable ancestor | new (neither copy) | refuses a group-readable token even below a writable ancestor |
| claustrum | persists a pending Connect secret below a private group-writable ancestor | new (neither copy) | persists a pending Connect secret below a private group-writable ancestor |

Pending provenance (excluded from the passing-test table): `persists an approved Connect token below a private group-writable ancestor` is a new library test marked TODO until the upstream Claustrum client token writer accepts private-group ancestors; its active run currently fails in `writeEnrollmentTokenFile`.

| tests | Consumers and token files remain alive after child Bun times out the copied peer-replacement test, through its final assertions | new (neither copy) | consumer real runner timeout keeps resources alive through the original body and final assertions |
| tests | Enrollment files remain alive after child Bun times out the copied protocol-terminal refusal test, through its final assertions | new (neither copy) | enrollment real runner timeout keeps resources alive through the original body and final assertions |
| tests | The store scenario remains alive after child Bun times out the copied legacy-read-during-writes test, through its final assertions | new (neither copy) | schema real runner timeout keeps resources alive through the original body and final assertions |

| test lifetime | Runner timeout joins cancelled fetch without a second error | new (neither copy) | runner timeout cancels fetch in its own drain without a between-tests rejection |
| test lifetime | Runner timeout joins cancelled JSON consumption without a second error | new (neither copy) | runner timeout cancels json in its own drain without a between-tests rejection |
| test lifetime | Cancellation precedes body joins and resource cleanup | new (neither copy) | lifetime aborts requests before joining bodies and before cleanup |
| test lifetime | Unrelated failures remain visible after teardown starts | new (neither copy) | lifetime preserves an unrelated body rejection during teardown |
| test lifetime | Timer aborts are not teardown cancellation | new (neither copy) | lifetime preserves a timer abort rather than treating it as teardown cancellation |

| tooling | Bun reports the abandoned test body's rejection as an error between tests | new (neither copy) | old runner wiring exposes a body rejection after its hook is abandoned |
| tooling | Late owned rejection records its owner and original stack | new (neither copy) | abandoned body failure is visible by owner name and stack, not between tests |
| tooling | Successor setup cannot run under an abandoned predecessor body | new (neither copy) | successor wait failure names the previous body without allowing successor setup |
| tooling | Normal bodies have no late-outcome diagnostics | new (neither copy) | normal completion records no late body outcome |
| tooling | Unowned late rejection stays visible to the runner | new (neither copy) | unowned late rejection remains an unattributed runner error |
| tooling | Ordinary owned rejection still fails normally | new (neither copy) | ordinary body rejection fails its own test without a late outcome |
| fs | Renewal handle is owned before setup can fail outside finally | new (neither copy) | renewal staging lock is released by its lifetime when setup fails before the body finally |
| tooling | Late successful completion stays attributed to its already-failed test | new (neither copy) | late body completion is recorded by owner while its timeout remains failed |
| tooling | An abort listener added after teardown already cancelled never fires, so its body holds teardown | new (neither copy) | an abort listener added after teardown cancelled never settles its body |
| tooling | The lifetime's cancellation wait settles even when reached after teardown cancelled | new (neither copy) | a cancellation wait reached after teardown cancelled still settles |
| tooling | JSON cancellation cannot pass with a response body that already completed | new (neither copy) | JSON cancellation phase control rejects an immediately completed response body |
| store | Live-owner refusals are observable, but stale takeover and success are not contention | new (neither copy) | contended events distinguish live owners from stale takeovers and successful attempts |
| store | Throwing event observers do not affect lock ownership | new (neither copy) | throwing lock event observers cannot affect contention acquisition or release |
| store | Event observers are delivered without awaiting returned promises | new (neither copy) | lock event observer promises are not awaited |
| store | Built store absorbs contended observer rejection under Bun | new (neither copy) | built store lock absorbs rejected contended observer promises under Bun |
| store | Built store absorbs acquired observer rejection under Bun | new (neither copy) | built store lock absorbs rejected acquired observer promises under Bun |
| store | Built store absorbs released observer rejection under Bun | new (neither copy) | built store lock absorbs rejected released observer promises under Bun |
| fs | Built file lock absorbs contention observer rejection under Bun | new (neither copy) | built fs lock absorbs rejected contended observer promises under Bun |
| store | Built store absorbs contended observer rejection under strict Node 24 | new (neither copy) | built store lock absorbs rejected contended observer promises under Node 24 strict |
| store | Built store absorbs acquired observer rejection under strict Node 24 | new (neither copy) | built store lock absorbs rejected acquired observer promises under Node 24 strict |
| store | Built store absorbs released observer rejection under strict Node 24 | new (neither copy) | built store lock absorbs rejected released observer promises under Node 24 strict |
| fs | Built file lock absorbs contention observer rejection under strict Node 24 | new (neither copy) | built fs lock absorbs rejected contended observer promises under Node 24 strict |
| store | Contention does not erase the ownership recorder's held-lock evidence | new (neither copy) | contended lock events preserve acquired lock evidence until release |

| fs | Deterministic fresh-marker refusal after stale observation | new (neither copy) | ordering 1 refuses a fresh occupied eviction marker after observing the original stale lock |
| fs | Deterministic second liveness check under a displaced marker | new (neither copy) | ordering 2 rechecks liveness under the marker and preserves the replacement owner |
| fs | Deterministic exclusive creation in the stale deletion gap | new (neither copy) | ordering 3 gives the top-of-loop exclusive create the deletion gap and refuses the holder recreate |
| fs | Deterministic live successor refusal after stale-marker retry | new (neither copy) | ordering 4 refuses the newly live lock on retry after its earlier stale observation |

| fs | Preserve successor ownership after recreated contender loses its marker | new (neither copy) | post-fence marker loss preserves the successor after stale lock recreation |
| fs | Remove an owned recreated record after marker loss without leaving an orphan | new (neither copy) | post-fence marker loss removes its own recreated record without an orphan |
| fs | Recreated control-barrier rejection preserves its lease until expiry and propagates the exact error | new (neither copy) | stale lock recreation hook rejection propagates and leaves one unrenewed lease until takeover |

| tui-prefs | Canonical-path subscriptions across bundled copies share native watcher and probe, isolate callbacks and dispose independently | new (neither copy) | bundled subscribers share one native watcher and one probe until last disposal |
| tui-prefs | Unchanged metadata performs no asynchronous file reads across at least three seconds | new (neither copy) | unchanged metadata probes perform zero file reads over three seconds |
| tui-prefs | A failed read after a metadata change is retried, not hidden | new (neither copy) | a failed read after a metadata change is retried by the next probe |
| tui-prefs | A failed first read does not record metadata, so the file is read later | new (neither copy) | an unreadable file made readable again is read by the probe |
| tui-prefs | Safety probe recovers missed native events within the relaxed one-second fallback budget | new (neither copy) | metadata probe recovers a missed native event within 1.5 seconds |
| tui-prefs | Inode change detects an atomic replacement even with equal size and mtime | new (neither copy) | metadata probe detects atomic rename with unchanged size and mtime |
| tui-prefs | Missing preferences are created and recreated while native watching is unavailable | new (neither copy) | metadata probe recovers creation and recreation without a native watcher |
| rpc | Ten stable calls across two clients perform one validated discovery | new (neither copy) | stable pending calls share one validated discovery per selection key |
| rpc | Replaced port-file identity invalidates selection before the next request | new (neither copy) | replaced port file routes the next pending call to the new server |
| rpc | Connect failure drops selection and discovers a replacement within the same call | new (neither copy) | connect failure rediscovery succeeds in the same pending call |
| rpc | Authentication rejection rediscovers a replacement in the same call | new (neither copy) | stale status 401 rediscovery succeeds in the same pending call |
| rpc | Forbidden response rediscovers a replacement in the same call | new (neither copy) | stale status 403 rediscovery succeeds in the same pending call |
| rpc | Stale route response rediscovers a replacement in the same call | new (neither copy) | stale status 404 rediscovery succeeds in the same pending call |
| rpc | Gone response rediscovers a replacement in the same call | new (neither copy) | stale status 410 rediscovery succeeds in the same pending call |
| rpc | A port file replaced during discovery is never cached for the old server | new (neither copy) | a port file replaced during discovery is not cached for the old server |
| rpc | Internal error is not resent to another server | new (neither copy) | status 500 is not resent to another server |
| rpc | Bad gateway is not resent to another server | new (neither copy) | status 502 is not resent to another server |
| rpc | Unavailable is not resent to another server | new (neither copy) | status 503 is not resent to another server |
| rpc | An apply past its deadline is not resent to another server | new (neither copy) | status 504 is not resent to another server |
| rpc | Cached non-strict selection cannot route an exact dead PID to a fallback server | new (neither copy) | cached selections never weaken exactPid refusal for a dead PID |
| fs | Test cleanup skips completed releases without changing deliberate repeated calls | new (neither copy) | lifetime cleanup skips completed releases but preserves explicit repeated release |
| fs | Test cleanup joins in-flight releases and releases unreleased resources after failure | new (neither copy) | lifetime cleanup joins in-flight releases and cleans unreleased locks after failure |
| tooling | Load probing creates no workers by default | new (neither copy) | load probe generates zero workers by default |
| tooling | Explicit load warns with count and kills real idle-substituted worker processes on normal exit | new (neither copy) | explicit load flag warns with worker count and stops the process group on completion |
| tooling | Interrupt kills the load process group | new (neither copy) | load probe stops its process group on SIGINT |
| tooling | Termination kills the load process group | new (neither copy) | load probe stops its process group on SIGTERM |
| tooling | Spawn error kills the load process group | new (neither copy) | load probe stops its process group on error |
| tooling | A SIGKILLed probe leaves no fake test runner running | new (neither copy) | a SIGKILLed probe leaves no fake test runner behind |
| tooling | Publishing performs its artifact build once through the package lifecycle | new (neither copy) | release publish relies on exactly one prepublishOnly build |
| opencode2 | An API key is passed through byte-identical without adapter calls or attempts | new (neither copy) | an API key passes through byte identical with no adapter calls or attempts |
| opencode2 | A host login bearer is passed through byte-identical without adapter calls or attempts | new (neither copy) | a host login bearer passes through byte identical with no adapter calls or attempts |
| opencode2 | The ownership discriminator requires exact placeholder equality | new (neither copy) | ownership requires exact placeholder equality |
| opencode2 | An owned placeholder selects and rewrites at transport, attributes quota, and reroutes a refusal | new (neither copy) | an owned placeholder is served attributed and retried at transport |
| opencode2 | An owned placeholder without an account is refused locally with zero dispatch | new (neither copy) | an owned placeholder with no account is refused locally before dispatch |
| opencode2 | Login switches apply on the next request and non-owned retries leave the host decision untouched | new (neither copy) | switching placeholder to API key and back changes the next request and retry |
| opencode2 | A non-owned socket remains untouched even with an older owned attempt held | new (neither copy) | a non owned socket handshake and frames are untouched and unattributed |
| opencode2 | Concurrent owned sends of the same session and kind have separate response and retry attribution | new (neither copy) | concurrent owned attempts of one session and kind keep their own attribution |
| opencode2 | Omitting the ownership option pins 0.11.7 model selection and wire bytes | new (neither copy) | omitting the option preserves legacy model selection and wire bytes |
| opencode2 | The adapter can extract a prepared Anthropic x-api-key instead of an OpenAI bearer | new (neither copy) | an adapter can gate on the Anthropic API key header |
| opencode2 | Owned placeholders are always refused on HTTP and WebSocket even with a customized forbidden list | new (neither copy) | owned placeholders cannot leave even with a customized wire guard |

## Final store failure and planning controls

| component | behaviour | origin | test |
| --- | --- | --- | --- |
| store | changing config across all three snapshot attempts is a retryable read outcome rather than corrupt-file failure | new (neither copy) | final audit snapshot contention is retryable at read lock key pre-read |
| store | changing config across all three snapshot attempts is a retryable read outcome rather than corrupt-file failure | new (neither copy) | final audit snapshot contention is retryable at replace lock key pre-read |
| store | changing config across all three snapshot attempts is a retryable read outcome rather than corrupt-file failure | new (neither copy) | final audit snapshot contention is retryable at rotate lock key pre-read |
| store | changing config across all three snapshot attempts is a retryable read outcome rather than corrupt-file failure | new (neither copy) | final audit snapshot contention is retryable at enable lock key pre-read |
| store | changing config across all three snapshot attempts is a retryable read outcome rather than corrupt-file failure | new (neither copy) | final audit snapshot contention is retryable at disable lock key pre-read |
| store | changing config across all three snapshot attempts is a retryable read outcome rather than corrupt-file failure | new (neither copy) | final audit snapshot contention is retryable at recordIdentity lock key pre-read |
| store | changing config across all three snapshot attempts is a retryable read outcome rather than corrupt-file failure | new (neither copy) | final audit snapshot contention is retryable at remove lock key pre-read |
| store | changing config across all three snapshot attempts is a retryable read outcome rather than corrupt-file failure | new (neither copy) | final audit snapshot contention is retryable at publishRoster lock key pre-read |
| store | snapshot attempts yield with bounded jitter before retrying without locks | new (neither copy) | final audit snapshot retries wait with bounded jitter without taking locks |
| store | a failed state barrier before the decision is retryable with nothing written | new (neither copy) | final audit pre-decision-state sync failure is a typed retryable publication refusal |
| store | a failed decision temp-file sync is retryable before its rename | new (neither copy) | final audit pre-decision-config sync failure is a typed retryable publication refusal |
| store | post-decision failures require replaying the same plan rather than treating the operation as uncommitted | new (neither copy) | final audit decision-directory sync failure is a typed retryable publication refusal |
| store | post-decision failures require replaying the same plan rather than treating the operation as uncommitted | new (neither copy) | final audit replay-config sync failure is a typed retryable publication refusal |
| store | post-decision failures require replaying the same plan rather than treating the operation as uncommitted | new (neither copy) | final audit cleanup-state sync failure is a typed retryable publication refusal |
| store | post-decision failures require replaying the same plan rather than treating the operation as uncommitted | new (neither copy) | final audit cleaned-config sync failure is a typed retryable publication refusal |
| store | a torn surviving row requires an explicit normal-operation completion before publication | new (neither copy) | final audit surviving torn row requires explicit completion instead of blind retry |
| store | publication retains unnamed and invalid raw roster rows after its ordered valid survivors | new (neither copy) | final audit publication carries unnamed and invalid roster rows verbatim after ordered survivors |
| store | add decides this refusal before repairing any interrupted row | new (neither copy) | final audit add endpoint-mismatch refusal leaves torn siblings and both files unchanged |
| store | add decides this refusal before repairing any interrupted row | new (neither copy) | final audit add merge-rejection refusal leaves torn siblings and both files unchanged |
| store | add decides this refusal before repairing any interrupted row | new (neither copy) | final audit add bound-projection-rejection refusal leaves torn siblings and both files unchanged |
| store | add decides this refusal before repairing any interrupted row | new (neither copy) | final audit add id-exists refusal leaves torn siblings and both files unchanged |
| store | add decides this refusal before repairing any interrupted row | new (neither copy) | final audit add invalid-row refusal leaves torn siblings and both files unchanged |
| store | add decides this refusal before repairing any interrupted row | new (neither copy) | final audit add unbound-credential refusal leaves torn siblings and both files unchanged |
| store | add decides this refusal before repairing any interrupted row | new (neither copy) | final audit add type-mismatch refusal leaves torn siblings and both files unchanged |
| store | add decides this refusal before repairing any interrupted row | new (neither copy) | final audit add identity-mismatch refusal leaves torn siblings and both files unchanged |
| store | add decides this refusal before repairing any interrupted row | new (neither copy) | final audit add epoch-exhausted refusal leaves torn siblings and both files unchanged |
| store | provider-state planning uses the projected replacement epoch rather than the raw old entry epoch | new (neither copy) | final audit fenced enable plans the same account and stamp for a torn target replace |
| store | provider-state planning preserves the genuine credential epoch while completing a pending target transition | new (neither copy) | final audit fenced enable plans the same account and stamp for a torn target transition |
| store | provider-state planning uses the projected replacement epoch rather than the raw old entry epoch | new (neither copy) | final audit fenced disable plans the same account and stamp for a torn target replace |
| store | provider-state planning preserves the genuine credential epoch while completing a pending target transition | new (neither copy) | final audit fenced disable plans the same account and stamp for a torn target transition |
| store | an accepted API re-add checks the new endpoint and genuine replacement epoch before raw config is completed | new (neither copy) | final audit accepted API re-add plans the projected torn endpoint and epoch |

## Pi slot protocol sources

The original is any non-placeholder provider entry in Pi's auth.json. Entering
vault mode discards it; disconnect removes the placeholder rather than restoring
a credential. Stashes left by older versions are deleted without reading their
contents. See [the pi-slot adoption contract](adoption-inventory.md#pi-slot)
for the complete transition and recovery rules.

Pi sources were re-read at [v1.0.0 auth-storage.ts](https://github.com/earendil-works/pi/blob/v1.0.0/packages/coding-agent/src/core/auth-storage.ts): lines 19–25 define the UTF-8/0600 write options (mode applies on creation); 69–114 implement the synchronous lock/read/write path; 116–200 implement the asynchronous `realpath:false`, `retries:0`, `stale:30000`, `onCompromised` lock with bounded ELOCKED retries. `modify`/`delete` serialize the whole provider map using `JSON.stringify(data, null, 2)` (lines 449–480). The installed 1.0.4 `dist/core/auth-storage.js` exposes `AuthStorage.create` and `modify` (lines 263–285, 378–403); its package root exports only `readStoredCredential` from that module. The interop test deep-imports that installed implementation; production never imports Pi internals. `readLatestData` checks file revision (v1.0.0 lines 398–438; installed 1.0.4 lines 330–367).

[Pi v1.0.0 resolve-config-value.ts](https://github.com/earendil-works/pi/blob/v1.0.0/packages/coding-agent/src/core/resolve-config-value.ts#L138-L151), lines 138–151, documents leading `!` commands, `$NAME`/`${NAME}` interpolation and `$$`/`$!` escapes. The tests invoke the installed 1.0.4 `isCommandConfigValue`, `getConfigValueEnvVarNames` and `resolveConfigValue` directly. `api_key` credentials resolve keys rather than following OAuth refresh (auth-storage.ts lines 441–447); they are used as literal placeholders, never as a vault fallback. [ModelRegistry.refresh](https://github.com/earendil-works/pi/blob/v1.0.0/packages/coding-agent/src/core/model-registry.ts#L55-L58) delegates to the runtime; [model-runtime.ts lines 839–880](https://github.com/earendil-works/pi/blob/v1.0.0/packages/coding-agent/src/core/model-runtime.ts#L839-L880) reloads config/models and refreshes provider availability. Extensions must refresh that cache after slot transitions.

The installed **Pi 0.86.1** (`node_modules/pi-coding-agent-086/dist/core/auth-storage.js`, devDependency alias) and **Pi 1.0.4** (`node_modules/@earendil-works/pi-coding-agent/dist/core/auth-storage.js`) were also re-read. In **both versions**, lines 33–55 implement `FileAuthStorageBackend.acquireLockSyncWithRetry`: line 39 calls `lockfile.lockSync(path, { realpath: false })` without stale/update overrides, with ten attempts and 20 ms synchronous delays on ELOCKED. Lines 57–75 implement `withLock`, which acquires through that sync path before reading or writing auth.json (lines 62–66). Lines 76–115 implement `acquireLockAsync`: lines 77 and 85–90 set `stale:30000`, `realpath:false`, `retries:0`, and `onCompromised`. The sync defaults are **10 s stale / 5 s update**, whereas the async options yield **30 s stale / 15 s update**. The interop children repeatedly invoke each version's real `FileAuthStorageBackend.withLock` for more than 12 seconds while the helper holds its lock, including attempts past 11 seconds, and require every attempt to fail with ELOCKED. They do not emulate Pi's acquisition or use only its async login path. Production never imports Pi internals.

The first-party lock was matched against the installed **proper-lockfile 4.1.2** `lib/lockfile.js`: lines 11–18 select `<file>.lock` and resolve the path without realpath; 25–43 acquire by mkdir and probe mtime precision; 46–80 handle EEXIST, stat, ENOENT retry without another stale check, and stale removal followed by exactly one acquisition without a stale check; 84–97 define strict `mtime < Date.now() - stale` and rmdir ignoring ENOENT; 99–183 renew and detect compromise (mtime mismatch, ENOENT, or failed update beyond stale, retry other failures after 1000 ms); 185–200 cancel renewal on compromise; 208–221 set default `stale = 10000` and derive `update = stale / 2` bounded to at least 1000 ms; 288–292 release by cancelling renewal and rmdir. `lib/mtime-precision.js` lines 5–40 probe seconds-versus-milliseconds using ceil-to-second plus 5 ms and cache precision; 44–51 round renewals up for second precision. Published `pi-slot` code imports only Node builtins and common-auth files; proper-lockfile and Pi are dev-only interop oracles. Upstream source: [lockfile.js at v4.1.2](https://github.com/moxystudio/node-proper-lockfile/blob/v4.1.2/lib/lockfile.js), [mtime-precision.js at v4.1.2](https://github.com/moxystudio/node-proper-lockfile/blob/v4.1.2/lib/mtime-precision.js).

The helper retains a 30 s takeover threshold for async Pi writers, renews every 3 s for the shorter sync stale threshold, and treats more than 10 s since the last confirmed renewal as loss of ownership before any renewal or write assertion, even with an unchanged directory.

| component | behaviour | origin | test |
| --- | --- | --- | --- |
| pi-slot | Real sync writer cannot acquire across its 10 s stale boundary; helper write survives | Pi 0.86.1 FileAuthStorageBackend.withLock and proper-lockfile 4.1.2 | real Pi 0.86.1 sync writer stays excluded past 10 seconds |
| pi-slot | Real sync writer cannot acquire across its 10 s stale boundary; helper write survives | Pi 1.0.4 FileAuthStorageBackend.withLock and proper-lockfile 4.1.2 | real Pi 1.0.4 sync writer stays excluded past 10 seconds |
| pi-slot | Expired owner cannot revive an unchanged directory or touch its mtime | first-party expiry guard; Pi 0.86.1 and 1.0.4 sync stale threshold is 10 s | pi slot races expired renewal leaves matching directory untouched |
| pi-slot | Expired owner refuses auth rename without changing either file | first-party expiry guard; Pi 0.86.1 and 1.0.4 sync stale threshold is 10 s | pi slot races expired lease refuses auth rename with matching directory |
| pi-slot | Expired owner refuses legacy stash deletion | first-party expiry guard; Pi 0.86.1 and 1.0.4 sync stale threshold is 10 s | pi slot races expired lease refuses legacy stash deletion |
| pi-slot | Compromised owner refuses legacy stash deletion | first-party lock identity guard | pi slot races compromised lease refuses legacy stash deletion |
| pi-slot | Enter discards the login without writing a stash and is idempotent | new (neither copy); Pi auth-storage protocol above | enter writes the placeholder without a stash file |
| pi-slot | Exit removes the placeholder and preserves other providers' bytes | new (neither copy) | exit clears the placeholder preserving other provider bytes |
| pi-slot | Originally absent slot is removed on exit | new (neither copy) | empty slot enter and exit deletes only the placeholder |
| pi-slot | Exit cannot overwrite a new Pi login; legacy stash is deleted | new (neither copy) | exit preserves a new Pi login and deletes the legacy stash |
| pi-slot | Entry replaces a new Pi login even with a legacy stash | new (neither copy) | enter replaces a new Pi login and deletes the legacy stash |
| pi-slot | No command execution, interpolation or escape interpretation | Pi resolve-config-value above | placeholder refuses all Pi command and interpolation syntax |
| pi-slot | Idempotent entry deletes legacy credentials without rewriting auth | new (neither copy) | enter on the placeholder deletes a legacy stash without rewriting auth |
| pi-slot | Invalid legacy stash contents never prevent cleanup | new (neither copy) | enterVault deletes an unparseable legacy stash without reading it |
| pi-slot | Exit also deletes invalid legacy stashes without reading them | new (neither copy) | exitVault deletes an unparseable legacy stash without reading it |
| pi-slot | Cleanup refuses symlinks rather than following them | new (neither copy) | enterVault refuses a legacy stash symlink without following it |
| pi-slot | Placeholder removal does not require a legacy stash | new (neither copy) | placeholder is cleared even without a legacy stash |
| pi-slot | Invalid and duplicate JSON slots refuse byte-identically | new (neither copy) | malformed and duplicate auth refuse without rewriting |
| pi-slot | Crash after placeholder durability resumes legacy stash deletion | new (neither copy) | crash crash-enter after auth-written converges without restoring credentials |
| pi-slot | Crash after entry cleanup is already converged | new (neither copy) | crash crash-enter after stash-deleted converges without restoring credentials |
| pi-slot | Crash after placeholder removal resumes legacy stash deletion | new (neither copy) | crash crash-exit after auth-written converges without restoring credentials |
| pi-slot | Crash after exit cleanup is already converged | new (neither copy) | crash crash-exit after stash-deleted converges without restoring credentials |
| pi-slot | Helper waits for actual Pi AuthStorage.modify writer | Pi 1.0.4 AuthStorage and proper-lockfile 4.1.2 | waits for real Pi writer and preserves both writes |
| pi-slot | Actual Pi writer waits for helper's first-party lock | Pi 1.0.4 AuthStorage and proper-lockfile 4.1.2 | real Pi writer waits for helper and preserves both writes |
| pi-slot | Stale takeover and bounded fresh-lock refusal | proper-lockfile 4.1.2 protocol above | stale lock uses mkdir takeover and fresh lock times out unchanged |
| pi-slot | Mtime heartbeat, replacement detection, no compromised-lock removal | proper-lockfile 4.1.2 protocol above | holder renews mtime and detects a replaced lock |
| pi-slot | Pi embedding keeps the Windows native dependency external, with no unrelated external runtime imports | new (neither copy) | published import graph permits only node builtins, common auth files and external Windows private-files |

## Windows logger append sink

| component | behaviour | origin | test |
| --- | --- | --- | --- |
| logger | Windows automatic flushes retain one verified append handle and do not read or replace existing log bytes | new (neither copy) | Windows logger steady flushes append without reading or rewriting the log |
| logger | Windows rotation closes append handles and retains verified replace-in-place publication | new (neither copy) | Windows logger rotation retains verified replacement and closes handles |
| logger | Windows logger verification refuses before opening or appending | new (neither copy) | Windows logger refuses before opening an unverified file |
| logger | Windows path changes and IO failures discard handles and require verification before reopening | new (neither copy) | Windows logger reopens after path changes and IO errors without leaking handles |
| fs | Existing safe parents need neither owner-only directory permissions nor repair | new (neither copy) | safe existing parents do not require owner-only permissions or repair |
| fs | In-place secret permission repair refuses a writable parent before invoking the backend | new (neither copy) | in-place securing refuses writable parents before backend repair |
| claustrum | Ubuntu umask 0002 private-group ancestors remain 0775 and pass enrollment ancestry | new (neither copy) | Ubuntu umask 0002 config layout passes enrollment ancestry unchanged |
| store | POSIX writes accept a group-writable foreign-owned ancestor without an ancestry walk | new (neither copy) | POSIX store writes below a group-writable ancestor owned by another uid |
