// A plugin host that runs ClaustrumScopedCustody with its own roster, without
// a ClaustrumConsumer, watches the vault through custody.watchRoster.
import { expect } from 'bun:test'
import { ClaustrumCredentialError } from '@cortexkit/claustrum-client'
import { SubcClient } from '@cortexkit/subc-client'
import {
  type ClaustrumRosterWatch,
  type ClaustrumScopedClient,
  ClaustrumScopedCustody,
  ClaustrumUnreachableError,
  connectClaustrumScopedClient,
  RESUBSCRIBE_BACKOFF_MS,
  WATCH_RETRY_MS,
  type WatchMode,
} from '../../src/claustrum/index.ts'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import {
  captureLogger,
  cleanupDirs,
  clientWatches,
  deferred,
  exhaustReceiptWait,
  fakeTimers,
  family,
  tempDir,
  until,
  writeToken,
} from './helpers.ts'
import {
  type MockCredential,
  type MockDaemon,
  type MockWatchMode,
  startMockDaemon,
} from './mock-daemon.ts'

const { afterEach, test } = lifetimeHooks()
const custodies: ClaustrumScopedCustody[] = []
const daemons: MockDaemon[] = []
afterEach(async () => {
  for (const custody of custodies.splice(0)) custody.close()
  await Promise.all(daemons.splice(0).map((daemon) => daemon.stop()))
  await cleanupDirs()
})

const ID = 'oauth:test:work'
const HOUR = 3_600_000
/** The enrollment token writeToken stores by default. */
const TOKEN = '01'.repeat(32)
/** The delay of custody's first outage recovery probe. */
const PROBE_MS = 2_000

function credential(account: string): MockCredential {
  return {
    payload: `token-${account}`,
    account_id: account,
    record_version: 1,
    expires_at_ms: Date.now() + HOUR,
  }
}

async function scenario(
  options: {
    watch?: MockWatchMode
    /** Hide watchScoped, as a claustrum-client before 0.12.0 has none. */
    withoutWatch?: boolean
    now?: () => number
    /**
     * The host's answer to onView. By default it runs its discovery, which
     * lists the vault through custody.
     */
    onView?: (view: string) => unknown
  } = {},
) {
  const dir = await tempDir('claustrum-custody-watch-')
  const record = credential('account-work')
  const daemon = await startMockDaemon({
    directory: dir,
    credentials: { [ID]: record },
  })
  daemon.vaultWatch = options.watch ?? 'accept'
  daemons.push(daemon)
  const connected = await connectClaustrumScopedClient({
    connectionFile: daemon.connectionFile,
    // Reconnect at once after a dropped connection.
    connector: (connect) =>
      SubcClient.connect({ ...connect, sleep: async () => {} }),
    identity: { project_root: dir, harness: 'test', session: 'custody-watch' },
    logger: () => {},
  })
  const client: ClaustrumScopedClient = options.withoutWatch
    ? {
        listScoped: (token) => connected.listScoped(token),
        getScoped: (input) => connected.getScoped(input),
        reportAuthFailureScoped: (input) =>
          connected.reportAuthFailureScoped(input),
        close: () => connected.close(),
      }
    : connected
  const timers = fakeTimers()
  const logs = captureLogger()
  const custody = new ClaustrumScopedCustody({
    client,
    family,
    tokenPath: await writeToken(dir),
    logger: logs.logger,
    ...(options.now && { now: options.now }),
    ...timers,
  })
  custodies.push(custody)
  // The host's own discovery, run once at start-up as it does today.
  const first = await custody.discover()
  const views: string[] = []
  /** The views the host's own discoveries read, in order. */
  const discovered: string[] = []
  const modes: WatchMode[] = []
  const refusals: unknown[] = []
  const errors: unknown[] = []
  let watch: ClaustrumRosterWatch | undefined
  return {
    daemon,
    connected,
    custody,
    timers,
    logs,
    record,
    first,
    views,
    discovered,
    modes,
    refusals,
    errors,
    open: () => {
      watch = custody.watchRoster({
        onView: async (view) => {
          views.push(view)
          if (options.onView) await options.onView(view)
          else discovered.push((await custody.discover()).view)
        },
        onMode: (mode) => modes.push(mode),
        onRefused: (error) => refusals.push(error),
        onError: (error) => errors.push(error),
      })
      return watch
    },
    /** The open vault watch the mock accepted most recently. */
    served: () => {
      const served = daemon.vaultWatches.at(-1)
      if (!served) throw new Error('no vault watch')
      return served
    },
    /**
     * Serve once, then once more from the kept receipt while the vault
     * answers as unreachable, so a kept receipt is in use.
     */
    warmKeptReceipt: async () => {
      const identity = {
        credentialId: ID,
        credentialType: 'oauth' as const,
        accountIdentity: 'account-work',
      }
      await custody.authorize(identity)
      record.refuse = 'unavailable'
      await custody.authorize(identity)
      delete record.refuse
      expect(custody.keptReceiptState().active).toBe(true)
    },
  }
}

type Scenario = Awaited<ReturnType<typeof scenario>>

const watching = (s: Scenario, watch: ClaustrumRosterWatch) =>
  until(() => watch.mode === 'watching', 'vault watch')

const logged = (s: Scenario, message: string) =>
  s.logs.records.some((record) => record.message === message)

test.if(clientWatches)(
  'a custody watch calls onView for a new view and not for an unchanged one',
  async () => {
    const s = await scenario()
    const watch = s.open()
    await watching(s, watch)
    // Seq 1, sent on acceptance, and this repeat carry the view the start-up
    // discovery already read.
    s.served().notify()
    await Bun.sleep(50)
    expect(s.views).toEqual([])
    expect(s.daemon.lists).toBe(1)
    s.daemon.credentials['oauth:test:home'] = credential('account-home')
    s.served().notify()
    await until(() => s.views.length === 1, 'onView for the new view')
    await until(() => s.discovered.length === 1, 'discovery of the new view')
    expect(s.daemon.lists).toBe(2)
    // onView names the notice's view, which the host's discovery then read.
    expect(s.views[0]).not.toBe(s.first.view)
    expect(s.views).toEqual(s.discovered)
    // The host's discovery read that view, so repeating it calls nothing.
    s.served().notify()
    s.served().notify()
    await Bun.sleep(50)
    expect(s.views).toHaveLength(1)
    expect(s.daemon.lists).toBe(2)
    expect(s.modes).toEqual(['watching'])
    expect(s.daemon.vaultWatchRequests).toBe(1)
    expect(s.errors).toEqual([])
  },
)

test.if(clientWatches)(
  'a burst of notices during onView shares that call',
  async () => {
    const gate = deferred<void>()
    let custody: ClaustrumScopedCustody | undefined
    const s = await scenario({
      onView: async () => {
        await gate.promise
        await custody?.discover()
      },
    })
    custody = s.custody
    const watch = s.open()
    await watching(s, watch)
    s.daemon.credentials['oauth:test:home'] = credential('account-home')
    for (let notice = 0; notice < 10; notice++) s.served().notify()
    await until(() => s.views.length > 0, 'onView')
    await Bun.sleep(30)
    expect(s.views).toHaveLength(1)
    gate.resolve()
    await until(() => s.daemon.lists === 2, 'discovery')
    await Bun.sleep(50)
    // The queued follow-up finds the view already discovered.
    expect(s.views).toHaveLength(1)
    expect(s.daemon.lists).toBe(2)
  },
)

test.if(clientWatches)(
  'a custody watch closed before any notice reads once and does not loop',
  async () => {
    // A vault without room for another watch answers `not_found`, as one that
    // doesn't know the caller does; the client confirms with one list_scoped.
    const s = await scenario({ watch: { refuse: 'not_found' } })
    const watch = s.open()
    await until(() => watch.mode === 'fallback', 'fallback')
    await Bun.sleep(50)
    expect(s.daemon.vaultWatchRequests).toBe(1)
    expect(s.daemon.lists).toBe(2)
    // One new watch is tried only after the long retry wait.
    expect(s.timers.pending()).toEqual([WATCH_RETRY_MS])
    expect(s.modes).toEqual(['fallback'])
    expect(s.views).toEqual([])
    expect(s.refusals).toEqual([])
  },
)

test.if(clientWatches)(
  'a vault answering unknown_method reports fallback with no retry',
  async () => {
    const s = await scenario({ watch: 'unknown_method' })
    s.custody.transportLost()
    expect(s.timers.pending()).toEqual([2_000])
    const watch = s.open()
    await until(() => watch.mode === 'fallback', 'fallback')
    await Bun.sleep(30)
    expect(s.modes).toEqual(['fallback'])
    expect(s.timers.pending()).toEqual([])
    expect(s.daemon.vaultWatchRequests).toBe(1)
  },
)

test('a client without watchScoped reports fallback and opens nothing', async () => {
  const s = await scenario({ withoutWatch: true })
  const watch = s.open()
  expect(watch.mode).toBe('fallback')
  expect(s.modes).toEqual(['fallback'])
  await Bun.sleep(30)
  expect(s.timers.pending()).toEqual([])
  expect(s.daemon.vaultWatchRequests).toBe(0)
})

test.if(clientWatches)(
  'a revocation ends the custody watch as a refused discovery',
  async () => {
    const s = await scenario()
    const watch = s.open()
    await watching(s, watch)
    await s.warmKeptReceipt()
    // The vault revokes the enrollment: the open watch ends with not_found,
    // and from then on list_scoped refuses the same way.
    s.daemon.revoked = true
    s.served().refuse('not_found')
    await until(() => s.refusals.length === 1, 'refusal')
    const [refusal] = s.refusals
    expect(refusal).toBeInstanceOf(ClaustrumCredentialError)
    expect((refusal as ClaustrumCredentialError).code).toBe('not_found')
    expect(s.custody.keptReceiptState()).toEqual({ active: false, since: null })
    expect(watch.mode).toBe('fallback')
    expect(s.daemon.vaultWatchRequests).toBe(1)
    expect(s.views).toEqual([])
  },
)

test.each([
  { code: 'vault_locked', class: 'transient', kept: true },
  { code: 'not_found', class: 'permanent', kept: false },
])('a list refused with $code keeps the receipts: $kept', async (refusal) => {
  // The request's wait is armed for exactly its limit only on a fixed clock.
  const now = Date.now()
  const s = await scenario({ now: () => now })
  await s.warmKeptReceipt()
  s.daemon.listRefusal = refusal
  await expect(s.custody.discover()).rejects.toMatchObject({
    code: refusal.code,
  })
  s.record.refuse = 'unavailable'
  const served = exhaustReceiptWait(
    s.custody.authorize({
      credentialId: ID,
      credentialType: 'oauth',
      accountIdentity: 'account-work',
    }),
    s.timers,
  )
  if (refusal.kept) expect((await served).fromKeptReceipt).toBe(true)
  else await expect(served).rejects.toBeInstanceOf(ClaustrumUnreachableError)
})

test.if(clientWatches)(
  'a refusal that passes by itself keeps the receipts and opens the watch again, waiting longer each time',
  async () => {
    const s = await scenario()
    const watch = s.open()
    await watching(s, watch)
    await s.warmKeptReceipt()
    // Ends the outage that warming needed, with its own timers.
    await s.custody.discover()
    s.daemon.vaultWatch = {
      refuse: 'grant_revocations_pending',
      class: 'transient',
    }
    s.served().refuse('grant_revocations_pending', 'transient')
    // The second refusal comes before any notice, the third pause is longer.
    for (const pause of [1, 2, 4]) {
      const wait = pause * RESUBSCRIBE_BACKOFF_MS
      await until(() => s.timers.pending().includes(wait), `pause ${wait}`)
      expect(watch.mode).toBe('polling')
      if (pause === 4) s.daemon.vaultWatch = 'accept'
      s.timers.fire(wait)
    }
    await until(() => watch.mode === 'watching', 'the watch after the refusals')
    expect(s.daemon.vaultWatchRequests).toBe(4)
    expect(s.refusals).toEqual([])
    // The receipt from before still serves when the vault goes away.
    s.served().drop()
    await until(() => logged(s, 'serving kept vault receipt'), 'outage')
  },
)

test.if(clientWatches)(
  'an unreadable notice is reported and neither an outage nor a refusal',
  async () => {
    const s = await scenario()
    const watch = s.open()
    await watching(s, watch)
    s.served().notify({ view: 1 })
    await until(() => s.errors.length === 1, 'the report')
    expect(s.errors[0]).toMatchObject({ code: 'invalid_notice' })
    expect(watch.mode).toBe('fallback')
    expect(s.refusals).toEqual([])
    expect(logged(s, 'serving kept vault receipt')).toBe(false)
    expect(s.timers.pending()).toEqual([WATCH_RETRY_MS])
  },
)

test.if(clientWatches)(
  'an unreadable list that should explain a refused watch is no outage',
  async () => {
    const s = await scenario({ watch: { refuse: 'not_found' } })
    s.daemon.listRefusal = { code: 'not_found', class: 'unknown to clients' }
    const watch = s.open()
    await until(() => s.errors.length === 1, 'the report')
    expect(s.errors[0]).toMatchObject({ code: 'invalid_response' })
    expect(watch.mode).toBe('fallback')
    expect(s.refusals).toEqual([])
    expect(logged(s, 'serving kept vault receipt')).toBe(false)
    expect(s.timers.pending()).toEqual([WATCH_RETRY_MS])
  },
)

test.if(clientWatches)(
  'a lost watch transport starts the custody outage and its next first notice ends it',
  async () => {
    // onView lists nothing here, so only the watch can end the outage.
    const s = await scenario({ onView: () => {} })
    const watch = s.open()
    await watching(s, watch)
    s.served().drop()
    await until(() => logged(s, 'serving kept vault receipt'), 'outage')
    expect(watch.mode).toBe('polling')
    expect(s.timers.pending().sort((a, b) => a - b)).toEqual([
      RESUBSCRIBE_BACKOFF_MS,
      PROBE_MS,
    ])
    // The client reconnects only for a call of its own; make one outside
    // custody, as the host's fallback poll would, so custody stays in its
    // outage until the watch hears from the vault.
    await s.connected.listScoped(TOKEN).catch(() => {})
    await s.connected.listScoped(TOKEN)
    expect(logged(s, 'vault receipt serving resumed')).toBe(false)
    s.timers.fire(RESUBSCRIBE_BACKOFF_MS)
    await until(() => logged(s, 'vault receipt serving resumed'), 'outage end')
    expect(watch.mode).toBe('watching')
    // Nothing watched the vault between the two watches, so the new watch's
    // first notice asks the host to discover even with the same view.
    await until(() => s.views.length === 1, 'onView on the new watch')
    expect(s.views).toEqual([s.first.view])
    // Recovery cancelled the outage probe.
    expect(s.timers.pending()).toEqual([])
    expect(s.daemon.vaultWatchRequests).toBe(2)
  },
)

test.if(clientWatches)(
  'an outage probe listing a new view does not stand in for the host discovery',
  async () => {
    const s = await scenario()
    const watch = s.open()
    await watching(s, watch)
    s.custody.transportLost()
    s.daemon.credentials['oauth:test:home'] = credential('account-home')
    s.timers.fire(PROBE_MS)
    await until(() => logged(s, 'vault receipt serving resumed'), 'probe')
    expect(s.daemon.lists).toBe(2)
    // The probe listed the new view but committed nothing; the notice for it
    // still asks the host to discover.
    s.served().notify()
    await until(() => s.views.length === 1, 'onView after the probe')
  },
)

test.if(clientWatches)('closing the custody watch stops it', async () => {
  const s = await scenario()
  const watch = s.open()
  await watching(s, watch)
  const served = s.served()
  watch.close()
  await until(() => served.closed, 'watch closed')
  watch.close()
  expect(s.timers.pending()).toEqual([])
  expect(s.daemon.vaultWatchRequests).toBe(1)
})

test.if(clientWatches)(
  'closing the custody stops its watch and cancels its re-subscribe',
  async () => {
    const s = await scenario()
    const watch = s.open()
    await watching(s, watch)
    s.served().end()
    await until(
      () => s.timers.pending().includes(RESUBSCRIBE_BACKOFF_MS),
      'backoff',
    )
    s.custody.close()
    expect(s.timers.pending()).toEqual([])
    expect(() => s.custody.watchRoster({ onView: () => {} })).toThrow(
      'Claustrum scoped custody is closed',
    )
  },
)
