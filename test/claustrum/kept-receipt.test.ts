import { expect } from 'bun:test'
import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SubcClient } from '@cortexkit/subc-client'
import {
  ClaustrumConsumer,
  type ClaustrumConsumerOptions,
  type ClaustrumScopedAttempt,
  type ClaustrumScopedClient,
  ClaustrumScopedCustody,
  ClaustrumUnreachableError,
  connectClaustrumScopedClient,
  declineVaultRoute,
  mutateVaultRoster,
  readVaultRoster,
} from '../../src/claustrum/index.ts'
import { drainVaultQuota } from '../../src/claustrum/quota-writer.js'
import {
  resetFileReadCacheClock,
  useFileReadCacheClock,
} from '../fixtures/file-read-cache-clock.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import {
  captureLogger,
  cleanupDirs,
  exhaustReceiptWait,
  fakeTimers,
  family,
  tempDir,
  writeToken,
} from './helpers.ts'
import {
  type MockCredential,
  type MockDaemon,
  startMockDaemon,
} from './mock-daemon.ts'

const hooks = lifetimeHooks()
const { afterEach, test } = hooks
const daemons: MockDaemon[] = []
afterEach(async () => {
  resetFileReadCacheClock()
  await Promise.all(daemons.splice(0).map((daemon) => daemon.stop()))
  await cleanupDirs()
})

const ID = 'oauth:test:work'
const SECRET = 'unique-kept-bearer-do-not-persist'
const HOUR = 3_600_000

type ScopedListing = Awaited<ReturnType<ClaustrumScopedClient['listScoped']>>

async function scenario(
  apiKey = false,
  mapListing?: (listing: ScopedListing) => ScopedListing,
) {
  const dir = await tempDir('claustrum-kept-')
  let now = Date.now()
  let active = true
  const record: MockCredential = {
    payload: SECRET,
    account_id: 'private-account-identity',
    project_id: 'served-project',
    record_version: 7,
    expires_at_ms: apiKey ? null : now + HOUR,
    ...(apiKey && { type: 'api_key', refresh_adapter: null }),
  }
  const start = async () => {
    const daemon = await startMockDaemon({
      directory: dir,
      credentials: { [ID]: record },
    })
    daemons.push(daemon)
    return daemon
  }
  const daemon = await start()
  const logs = captureLogger()
  const timers = fakeTimers()
  const options: ClaustrumConsumerOptions = {
    ...timers,
    rosterPath: join(dir, 'vault-roster.json'),
    tokenPath: await writeToken(dir),
    family: { ...family, apiKeys: true },
    connect: async () => {
      const client = await connectClaustrumScopedClient({
        connectionFile: daemon.connectionFile,
        // Reconnect attempts still run against the real socket; only backoff sleeps are virtual.
        connector: (options) =>
          SubcClient.connect({ ...options, sleep: async () => {} }),
        identity: { project_root: dir, harness: 'test', session: 'kept' },
        logger: () => {},
      })
      if (mapListing) {
        const list = client.listScoped.bind(client)
        client.listScoped = async (token) => mapListing(await list(token))
      }
      return client
    },
    logger: logs.logger,
    now: () => now,
    isCustodyActive: () => active,
    pollIntervalMs: 0,
  }
  const consumer = hooks.lifetime.manage(new ClaustrumConsumer(options))
  await consumer.refresh()
  const route = consumer.snapshot()?.rows[0]?.routeId
  if (!route) throw new Error('missing vault route')
  const sends: ClaustrumScopedAttempt[] = []
  const send = () =>
    consumer.send(
      route,
      async (receipt) => {
        sends.push(receipt)
        return new Response('ok')
      },
      { site: 'model' },
    )
  const warm = async () => {
    await send()
    record.refuse = 'unavailable'
    await send()
    expect(sends.at(-1)?.accessToken).toBe(SECRET)
    delete record.refuse
    // A successful listing ends the outage before testing fresh-call fences.
    await consumer.refresh()
  }
  return {
    dir,
    record,
    daemon,
    start,
    logs,
    options,
    consumer,
    route,
    send,
    sends,
    warm,
    afterWait<T>(pending: Promise<T>): Promise<T> {
      // Receipt-drop assertions still require refusal after the bounded wait
      // for an unreachable vault with no kept receipt. Local errors and vault
      // refusals that receive a response must still reject immediately.
      return exhaustReceiptWait(pending, timers, (ms) => {
        now += ms
      })
    },
    advance: (ms: number) => {
      now += ms
    },
    setActive: (value: boolean) => {
      active = value
    },
    now: () => now,
  }
}

test('kept receipt survives a stopped daemon and recovers fresh without changing outage routing', async () => {
  const s = await scenario()
  await s.send()
  const roster = s.consumer.snapshot()
  const routing = s.consumer.routingRows()
  await s.daemon.stop()
  await expect(s.consumer.refresh()).rejects.toBeDefined()
  expect(s.consumer.snapshot()).toEqual(roster)
  expect(s.consumer.routingRows()).toEqual(routing)
  await s.send()
  await s.send()
  expect(
    s.sends.map((r) => [r.accessToken, r.recordVersion, r.projectId]),
  ).toEqual([
    [SECRET, 7, 'served-project'],
    [SECRET, 7, 'served-project'],
    [SECRET, 7, 'served-project'],
  ])
  expect(s.sends[1]).not.toBe(s.sends[0])
  expect(s.consumer.keptReceiptState()).toEqual({
    active: true,
    since: s.now(),
  })
  s.record.payload = 'fresh-token'
  s.record.record_version = 8
  s.record.project_id = 'fresh-project'
  const restarted = await s.start()
  await s.consumer.refresh()
  await s.send()
  expect(restarted.gets).toHaveLength(1)
  expect(s.sends.at(-1)?.accessToken).toBe('fresh-token')
  expect(s.sends.at(-1)?.recordVersion).toBe(8)
  expect(s.sends.at(-1)?.projectId).toBe('fresh-project')
  expect(s.consumer.keptReceiptState()).toEqual({ active: false, since: null })
  expect(s.logs.records.filter((r) => r.level === 'warn')).toEqual([
    {
      level: 'warn',
      message: 'serving kept vault receipt',
      data: { reason: 'unreachable' },
    },
  ])
  expect(s.logs.records.filter((r) => r.level === 'info')).toEqual([
    {
      level: 'info',
      message: 'vault receipt serving resumed',
      data: { reason: 'reachable' },
    },
  ])
})

test('kept receipt through the consumer repeats its row facts and writes none to disk', async () => {
  let facts: object = { providerIds: ['first'], authMethod: 'oauth' }
  const s = await scenario(false, (listing) => ({
    ...listing,
    rows: listing.rows.map((row) => Object.assign({}, row, facts)),
  }))
  const stored = await readFile(s.options.rosterPath, 'utf8')
  await s.send()
  facts = { providerIds: ['second'], authMethod: 'chatgpt' }
  await s.consumer.refresh()
  s.record.refuse = 'unavailable'
  await s.send()
  delete s.record.refuse
  await s.consumer.refresh()
  await s.send()
  expect(s.sends.map((r) => [r.fromKeptReceipt, r.rowFacts])).toEqual([
    [undefined, { providerIds: ['first'], authMethod: 'oauth' }],
    [true, { providerIds: ['first'], authMethod: 'oauth' }],
    [undefined, { providerIds: ['second'], authMethod: 'chatgpt' }],
  ])
  expect(await readFile(s.options.rosterPath, 'utf8')).toBe(stored)
  for (const file of await readdir(s.dir, { withFileTypes: true })) {
    if (!file.isFile()) continue
    expect(await readFile(join(s.dir, file.name), 'utf8')).not.toMatch(
      /providerIds|authMethod|rowFacts/,
    )
  }
})

const refusals = [
  'enrollment_revoked',
  'enrollment_invalid',
  'grant_denied',
  'needs_reauth',
  'not_found',
  'credential_unavailable',
  'declined',
  'disabled',
  'future_unknown_code',
]
for (const code of refusals) {
  test(`kept receipt is dropped after vault refusal ${code}`, async () => {
    const s = await scenario()
    await s.warm()
    s.record.refuse = code
    await expect(s.send()).rejects.toMatchObject({ code })
    s.record.refuse = 'unavailable'
    await expect(s.afterWait(s.send())).rejects.toBeInstanceOf(
      ClaustrumUnreachableError,
    )
    expect(s.consumer.keptReceiptState()).toEqual({
      active: false,
      since: null,
    })
  })
}

test('kept OAuth receipt is bounded by expiry with a sixty second margin', async () => {
  const s = await scenario()
  await s.warm()
  s.record.refuse = 'unavailable'
  s.advance(HOUR - 60_001)
  await s.send()
  s.advance(1)
  await expect(s.afterWait(s.send())).rejects.toBeInstanceOf(
    ClaustrumUnreachableError,
  )
  s.advance(60_001)
  await expect(s.afterWait(s.send())).rejects.toBeInstanceOf(
    ClaustrumUnreachableError,
  )
  expect(s.consumer.keptReceiptState()).toEqual({ active: false, since: null })
})

test('kept API key without expiry stays usable during an extended outage', async () => {
  const s = await scenario(true)
  await s.warm()
  s.record.refuse = 'unavailable'
  s.advance(24 * HOUR)
  await s.send()
  expect(s.sends.at(-1)?.accessToken).toBe(SECRET)
  expect(s.sends.at(-1)?.expiresAtMs).toBeNull()
})

for (const change of [
  'removed',
  'credential',
  'identity',
  'declined',
  'turned-off',
] as const) {
  test(`kept receipt is dropped when roster is ${change}`, async () => {
    const advance = useFileReadCacheClock()
    const s = await scenario()
    await s.warm()
    const original = await readFile(s.options.rosterPath, 'utf8')
    await mutateVaultRoster(s.options.rosterPath, (roster) => {
      if (!roster) throw new Error('missing roster')
      const row = roster.rows[0]
      if (!row) throw new Error('missing row')
      if (change === 'removed') roster.rows = []
      else if (change === 'credential') row.credentialId = 'replacement'
      else if (change === 'identity') row.accountIdentity = 'replacement'
      else if (change === 'declined') row.enabled = false
      else row.state = 'needs_reauth'
      return { next: roster, result: undefined }
    })
    await expect(s.send()).rejects.toBeDefined()
    // Restoring an earlier roster must not restore the token discarded when the route changed.
    await writeFile(s.options.rosterPath, original)
    advance()
    s.record.refuse = 'unavailable'
    await expect(s.afterWait(s.send())).rejects.toBeInstanceOf(
      ClaustrumUnreachableError,
    )
  })
}

test('kept receipt is dropped by a successful discovery removing the account', async () => {
  const s = await scenario()
  await s.warm()
  delete s.daemon.credentials[ID]
  await s.consumer.refresh()
  s.daemon.credentials[ID] = s.record
  await s.consumer.refresh()
  s.record.refuse = 'unavailable'
  await expect(s.afterWait(s.send())).rejects.toBeInstanceOf(
    ClaustrumUnreachableError,
  )
})

async function partialListing() {
  let diagnostic: string | undefined
  // Model the listScoped result from 0.24 so these tests also run with older
  // clients that cannot produce the diagnostic themselves.
  const s = await scenario(false, (listing) =>
    diagnostic === undefined
      ? listing
      : {
          ...listing,
          view: `${listing.view}-partial`,
          rows: listing.rows.filter((row) => row.id !== ID),
          undecodableRows: [diagnostic],
        },
  )
  return {
    ...s,
    report: (entry: string) => {
      diagnostic = entry
    },
  }
}

test('undecodable vault row with an id keeps the previous route and receipt', async () => {
  const s = await partialListing()
  await s.warm()
  const before = s.consumer.snapshot()?.rows[0]
  s.report(`${ID}: invalid_response`)

  const roster = await s.consumer.refresh()

  expect(roster).toMatchObject({
    complete: false,
    rows: [{ ...before, stale: true }],
  })
  expect(await readVaultRoster(s.options.rosterPath)).toEqual(roster)
  expect(roster).not.toHaveProperty('rejected')
  expect(
    s.logs.records.filter((record) => record.level === 'warn').at(-1),
  ).toEqual({
    level: 'warn',
    message: 'undecodable vault rows',
    data: { count: 1 },
  })
  s.record.refuse = 'unavailable'
  await s.afterWait(s.send())
  expect(s.sends.at(-1)?.accessToken).toBe(SECRET)
})

test('undecodable vault row with only an index reports failure without evicting anything', async () => {
  const s = await partialListing()
  await s.warm()
  const before = s.consumer.snapshot()
  s.record.refuse = 'unavailable'
  await s.send()
  expect(s.consumer.keptReceiptState().active).toBe(true)
  s.report('row 0: invalid_response')

  await expect(s.consumer.refresh()).rejects.toMatchObject({
    kind: 'invalid-state',
  })

  expect(s.consumer.keptReceiptState().active).toBe(false)
  expect(s.consumer.snapshot()).toEqual(before)
  expect(await readVaultRoster(s.options.rosterPath)).toEqual(before)
  await s.afterWait(s.send())
  expect(s.sends.at(-1)?.accessToken).toBe(SECRET)
})

test('undecodable vault row with an id does not mask a different departure', async () => {
  const s = await partialListing()
  const departed = 'oauth:test:departed'
  const healthy = 'oauth:test:healthy'
  s.daemon.credentials[departed] = { ...s.record, account_id: 'departed' }
  await s.consumer.refresh()
  expect(s.consumer.snapshot()?.rows.map((row) => row.credentialId)).toContain(
    departed,
  )
  delete s.daemon.credentials[departed]
  s.daemon.credentials[healthy] = { ...s.record, account_id: 'healthy' }
  s.report(`${ID}: invalid_response`)

  const roster = await s.consumer.refresh()

  expect(roster?.rows.map((row) => [row.credentialId, row.stale])).toEqual([
    [ID, true],
    [healthy, undefined],
  ])
})

test('undecodable vault row has a healthy alias that keeps the account route and quota', async () => {
  const s = await partialListing()
  const alias = 'oauth:test:sibling'
  s.daemon.credentials[alias] = { ...s.record, payload: 'sibling-token' }
  await s.send()
  const attempt = s.sends.at(-1)
  if (!attempt) throw new Error('missing served receipt')
  expect(
    await s.consumer.recordQuota(
      s.route,
      {
        checkedAt: s.now(),
        readings: [
          {
            label: '5h',
            usedPercent: 42,
            resetsAt: new Date(s.now() + HOUR).toISOString(),
          },
        ],
      },
      attempt,
    ),
  ).toBe(true)
  await drainVaultQuota(s.options.rosterPath)
  const quota = (await readVaultRoster(s.options.rosterPath))?.rows[0]?.quota
  expect(quota).toBeDefined()
  s.report(`${ID}: invalid_response`)

  const roster = await s.consumer.refresh()

  expect(roster).toMatchObject({
    complete: false,
    rows: [{ routeId: s.route, credentialId: alias, aliases: [ID], quota }],
  })
  expect(roster?.rows[0]).not.toHaveProperty('stale')
  await s.send()
  expect(s.sends.at(-1)?.accessToken).toBe('sibling-token')
})

test('kept receipt is dropped immediately on local decline', async () => {
  const s = await scenario()
  await s.warm()
  await s.consumer.decline(s.route)
  await s.consumer.accept(s.route)
  s.record.refuse = 'unavailable'
  await expect(s.afterWait(s.send())).rejects.toBeInstanceOf(
    ClaustrumUnreachableError,
  )
})

test('kept receipt is dropped on disconnect even without a discovery poll', async () => {
  const s = await scenario()
  await s.warm()
  s.setActive(false)
  await expect(s.send()).rejects.toMatchObject({ kind: 'not-active' })
  s.setActive(true)
  s.record.refuse = 'unavailable'
  const served = s.sends.length
  // Reconnecting after a disconnect cannot bring back the kept receipt.
  await expect(s.afterWait(s.send())).rejects.toBeInstanceOf(
    ClaustrumUnreachableError,
  )
  expect(s.sends.length).toBe(served)
})

test('kept receipt is dropped when enrollment token disappears', async () => {
  const s = await scenario()
  await s.warm()
  await rm(s.options.tokenPath)
  await expect(s.send()).rejects.toBeDefined()
  await writeToken(s.dir)
  s.record.refuse = 'unavailable'
  await expect(s.afterWait(s.send())).rejects.toBeInstanceOf(
    ClaustrumUnreachableError,
  )
})

test('kept receipt is dropped when served identity changes', async () => {
  const s = await scenario()
  await s.warm()
  s.record.served_account_id = 'another-account'
  await expect(s.send()).rejects.toMatchObject({ kind: 'identity-changed' })
  s.record.refuse = 'unavailable'
  await expect(s.afterWait(s.send())).rejects.toBeInstanceOf(
    ClaustrumUnreachableError,
  )
})

test('kept 401 stops the account without retry or report until a fresh vault serve', async () => {
  const s = await scenario()
  await s.warm()
  s.record.refuse = 'unavailable'
  const gets = s.daemon.gets.length
  let dispatches = 0
  const response = await s.consumer.send(
    s.route,
    async () => {
      dispatches++
      return new Response(null, { status: 401 })
    },
    { site: 'model' },
  )
  expect(response.status).toBe(401)
  expect(dispatches).toBe(1)
  expect(s.daemon.gets.length - gets).toBe(1)
  expect(s.daemon.reports).toHaveLength(0)
  expect(s.logs.records).toContainEqual({
    level: 'debug',
    message: 'scoped 401 not reported',
    data: { routeId: s.route, reason: 'kept-receipt' },
  })
  await expect(s.afterWait(s.send())).rejects.toBeInstanceOf(
    ClaustrumUnreachableError,
  )
  delete s.record.refuse
  await s.consumer.refresh()
  await s.send()
  s.record.refuse = 'unavailable'
  await s.send()
})

// While the outage lasts, re-authorizing would only serve the same kept token,
// so the kept-token 401 rule matters when the vault comes back during the send:
// the request is not replayed on a fresh, newer token, and the consumer doesn't
// even ask the vault again for it.
test('a kept-token 401 is not retried even if the vault returns during the send', async () => {
  const s = await scenario()
  await s.warm()
  s.record.refuse = 'unavailable'
  const gets = s.daemon.gets.length
  let dispatches = 0
  const response = await s.consumer.send(
    s.route,
    async (receipt) => {
      dispatches++
      if (receipt.fromKeptReceipt) {
        delete s.record.refuse
        s.record.record_version = 8
        s.record.payload = 'fresh-after-outage'
        await s.consumer.refresh()
      }
      return new Response(null, { status: 401 })
    },
    { site: 'model' },
  )
  expect(response.status).toBe(401)
  expect(dispatches).toBe(1)
  // The one vault read is the send's own attempt, which found it unreachable.
  expect(s.daemon.gets.length - gets).toBe(1)
  expect(s.daemon.reports).toHaveLength(0)
})

// A token the provider rejected must not come back from memory when the vault
// later goes down, whether or not the 401 report reached the vault.
for (const report of ['reported', 'report fails'] as const) {
  test(`a fresh receipt rejected with 401 is not kept for an outage (${report})`, async () => {
    const s = await scenario()
    await s.send()
    if (report === 'report fails')
      s.daemon.onReport = () => {
        void s.daemon.stop()
      }
    const response = await s.consumer
      .send(s.route, async () => new Response(null, { status: 401 }), {
        site: 'model',
      })
      .catch((error: unknown) => error)
    if (report === 'reported') {
      expect((response as Response).status).toBe(401)
      expect(s.daemon.reports).toHaveLength(1)
      s.record.refuse = 'unavailable'
    } else await s.daemon.stop()
    const before = s.sends.length
    await expect(s.afterWait(s.send())).rejects.toBeDefined()
    expect(s.sends.length).toBe(before)
    expect(s.consumer.keptReceiptState().active).toBe(false)
  })
}

test('kept receipt never reaches logs or the state directory and is not shared with a new consumer', async () => {
  const s = await scenario()
  await s.warm()
  s.record.refuse = 'unavailable'
  await s.send()
  const peer = hooks.lifetime.manage(new ClaustrumConsumer(s.options))
  await peer.refresh()
  await expect(
    s.afterWait(
      peer.send(s.route, async () => new Response('wrong'), { site: 'model' }),
    ),
  ).rejects.toBeInstanceOf(ClaustrumUnreachableError)
  expect(JSON.stringify(s.consumer.keptReceiptState())).not.toContain(SECRET)
  expect(JSON.stringify(s.sends)).not.toContain(SECRET)
  const logs = JSON.stringify(s.logs.records)
  expect(logs).not.toContain(SECRET)
  expect(logs).not.toContain(s.record.account_id ?? '')
  for (const entry of await readdir(s.dir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (entry.isFile()) {
      expect(
        await readFile(join(entry.parentPath, entry.name), 'utf8'),
      ).not.toContain(SECRET)
    }
  }
})

test('kept receipt discarded by another process decline cannot return after accept', async () => {
  const s = await scenario()
  await s.warm()
  await declineVaultRoute(s.options.rosterPath, s.route)
  await expect(s.send()).rejects.toMatchObject({ kind: 'route-declined' })
  await s.consumer.accept(s.route)
  s.record.refuse = 'unavailable'
  await expect(s.afterWait(s.send())).rejects.toBeInstanceOf(
    ClaustrumUnreachableError,
  )
})

for (const failure of [
  'marked-connect',
  'native-connect',
  'closed-adapter',
] as const) {
  test(`injected adapter handles ${failure} without confusing shutdown with outage`, async () => {
    const s = await scenario()
    const connected = await s.options.connect?.()
    if (!connected) throw new Error('scenario must inject a connection')
    let connectFailure: Error | undefined
    const connect = async () => {
      if (connectFailure) throw connectFailure
      return connected
    }
    const client: ClaustrumScopedClient = {
      getScoped: async (input) => (await connect()).getScoped(input),
      listScoped: async (token) => (await connect()).listScoped(token),
      reportAuthFailureScoped: async (input) =>
        (await connect()).reportAuthFailureScoped(input),
      close: () => connected.close(),
    }
    const custody = hooks.lifetime.manage(
      new ClaustrumScopedCustody({
        client,
        family,
        tokenPath: s.options.tokenPath,
        now: s.now,
        logger: s.logs.logger,
        setTimeoutImpl: s.options.setTimeoutImpl,
        clearTimeoutImpl: s.options.clearTimeoutImpl,
      }),
    )
    const identity = {
      credentialId: ID,
      credentialType: 'oauth' as const,
      accountIdentity: s.record.account_id,
    }
    await custody.authorize(identity)
    connectFailure =
      failure === 'native-connect'
        ? Object.assign(new Error('connect refused'), { code: 'ECONNREFUSED' })
        : new ClaustrumUnreachableError()
    const kept = await custody.authorize(identity)
    expect(kept.accessToken).toBe(SECRET)
    expect(kept.recordVersion).toBe(7)
    if (failure === 'closed-adapter') {
      class NativeCustodyError extends Error {
        readonly kind = 'closed'
      }
      connectFailure = new NativeCustodyError('adapter closed')
      await expect(custody.discover()).rejects.toMatchObject({
        kind: 'unavailable',
      })
      await expect(custody.authorize(identity)).rejects.toMatchObject({
        kind: 'unavailable',
      })
      connectFailure = new ClaustrumUnreachableError()
      await expect(
        s.afterWait(custody.authorize(identity)),
      ).rejects.toMatchObject({
        kind: 'unavailable',
      })
    }
  })
}

// --- the shared scoped connection is bounded too ---

test('connectClaustrumScopedClient gives up at its limit when the connect never settles', async () => {
  const dir = await tempDir('claustrum-bounded-connect-')
  // A connector that never settles: only the deadline can answer the caller.
  await expect(
    connectClaustrumScopedClient({
      connectionFile: join(dir, 'connection.json'),
      connector: () => new Promise<never>(() => {}),
      connectTimeoutMs: 25,
      logger: () => {},
    }),
  ).rejects.toBeInstanceOf(ClaustrumUnreachableError)
})
