import { expect } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  ClaustrumConsumer,
  type ClaustrumConsumerOptions,
  ClaustrumEnrollmentManager,
  type ClaustrumScopedAttempt,
  connectClaustrumEnrollmentClient,
  connectClaustrumScopedClient,
  drainVaultQuota,
  getClaustrumEnrollmentPaths,
  readVaultRoster,
} from '../../src/claustrum/index.ts'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import {
  captureLogger,
  cleanupDirs,
  deferred,
  family,
  tempDir,
  until,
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
const closers: Array<{ close(): void }> = []
afterEach(async () => {
  for (const closer of closers.splice(0)) closer.close()
  await Promise.all(daemons.splice(0).map((daemon) => daemon.stop()))
  await cleanupDirs()
})

const HOUR = 3_600_000

function credential(overrides: Partial<MockCredential> = {}): MockCredential {
  return {
    payload: JSON.stringify({ access_token: 'access-v1' }),
    account_id: 'account-work',
    record_version: 1,
    expires_at_ms: Date.now() + HOUR,
    ...overrides,
  }
}

async function scenario(
  credentials: Record<string, MockCredential>,
  extra: Partial<ClaustrumConsumerOptions> = {},
) {
  const dir = await tempDir('claustrum-e2e-')
  const daemon = await startMockDaemon({ directory: dir, credentials })
  daemons.push(daemon)
  const tokenPath = await writeToken(dir)
  const logs = captureLogger()
  const errors: unknown[] = []
  const options: ClaustrumConsumerOptions = {
    rosterPath: join(dir, 'vault-roster.json'),
    tokenPath,
    family,
    connect: () =>
      connectClaustrumScopedClient({
        connectionFile: daemon.connectionFile,
        identity: { project_root: dir, harness: 'test', session: 'e2e' },
        logger: () => {},
      }),
    pollIntervalMs: 0,
    logger: logs.logger,
    onError: (error) => errors.push(error),
    ...extra,
  }
  const consumer = new ClaustrumConsumer(options)
  closers.push(consumer)
  return { dir, daemon, consumer, options, logs, errors }
}

function routeFor(consumer: ClaustrumConsumer, credentialId: string): string {
  const row = consumer
    .snapshot()
    ?.rows.find((entry) => entry.credentialId === credentialId)
  if (!row) throw new Error(`no route for ${credentialId}`)
  return row.routeId
}

function bearer(token: string) {
  return new Headers({ authorization: `Bearer ${token}` })
}

test('a scoped send receipt carries only the vault-served project id', async () => {
  const s = await scenario({
    'oauth:test:work': credential({
      payload: 'access-v1',
      project_id: 'vault-project',
      wire: { project_id: 'roster-project' },
    }),
  })
  await s.consumer.refresh()
  const response = await s.consumer.send(
    routeFor(s.consumer, 'oauth:test:work'),
    async (attempt) => {
      expect(attempt.projectId).toBe('vault-project')
      expect({ ...attempt }.projectId).toBe('vault-project')
      expect(JSON.parse(JSON.stringify(attempt))).toMatchObject({
        projectId: 'vault-project',
      })
      expect(JSON.stringify(attempt)).not.toContain('access-v1')
      return new Response('ok')
    },
    { site: 'model' },
  )
  expect(response.status).toBe(200)
  expect(s.daemon.gets).toHaveLength(1)
})

test('a scoped send receipt omits projectId when the vault serves none', async () => {
  const s = await scenario({
    'oauth:test:work': credential({
      payload: JSON.stringify({
        access_token: 'access-v1',
        project_id: 'token-project',
      }),
      wire: { project_id: 'roster-project' },
    }),
  })
  await s.consumer.refresh()
  const response = await s.consumer.send(
    routeFor(s.consumer, 'oauth:test:work'),
    async (attempt) => {
      expect(attempt.projectId).toBeUndefined()
      expect(Object.hasOwn(attempt, 'projectId')).toBe(false)
      return new Response('ok')
    },
    { site: 'model' },
  )
  expect(response.status).toBe(200)
  expect(s.daemon.gets).toHaveLength(1)
})

test('successive scoped sends use the project id served for each attempt', async () => {
  const record = credential({ project_id: 'vault-project-first' })
  const s = await scenario({ 'oauth:test:work': record })
  await s.consumer.refresh()
  const work = routeFor(s.consumer, 'oauth:test:work')
  const projects: Array<string | undefined> = []
  const dispatch = async (attempt: ClaustrumScopedAttempt) => {
    projects.push(attempt.projectId)
    return new Response('ok')
  }
  await s.consumer.send(work, dispatch, { site: 'model' })
  record.project_id = 'vault-project-second'
  await s.consumer.send(work, dispatch, { site: 'model' })
  expect(projects).toEqual(['vault-project-first', 'vault-project-second'])
  expect(s.daemon.gets).toHaveLength(2)
  expect(s.daemon.lists).toBe(1)
})

test('a cold vault account is listed but never routed or authorized', async () => {
  const s = await scenario({
    'oauth:test:work': credential(),
    'oauth:test:cold': credential({
      account_id: 'account-cold',
      state: 'needs_reauth',
    }),
  })
  await s.consumer.refresh()
  const cold = routeFor(s.consumer, 'oauth:test:cold')
  const work = routeFor(s.consumer, 'oauth:test:work')
  expect(s.consumer.routingRows().map((row) => row.id)).toEqual([work])
  await expect(s.consumer.authorize(cold)).rejects.toThrow('changed')
  expect(s.daemon.gets.map((get) => get.credential_id)).toEqual([])
  const attempt = await s.consumer.authorize(work)
  expect(attempt.accessToken).toBe('access-v1')
})

test('a warm account goes cold after a served 401 and leaves routing', async () => {
  const s = await scenario({
    'oauth:test:work': credential({ record_version: 7 }),
  })
  s.daemon.onReport = (report) => {
    const target = s.daemon.credentials[report.credential_id ?? '']
    if (target && target.record_version === report.record_version)
      target.state = 'needs_reauth'
  }
  await s.consumer.refresh()
  const work = routeFor(s.consumer, 'oauth:test:work')
  const sent: string[] = []
  const response = await s.consumer.send(
    work,
    async (attempt) => {
      sent.push(attempt.accessToken)
      return new Response(null, { status: 401, headers: bearer('x') })
    },
    { site: 'model' },
  )
  expect(response.status).toBe(401)
  expect(sent).toEqual(['access-v1'])
  expect(s.daemon.reports).toEqual([
    {
      credential_id: 'oauth:test:work',
      enrollment_token: '01'.repeat(32),
      provider_status: 401,
      record_version: 7,
      reporter_source: 'direct',
    },
  ])
  await s.consumer.refresh()
  expect(s.consumer.routingRows()).toEqual([])
  expect(s.consumer.snapshot()?.rows[0]?.state).toBe('needs_reauth')
})

test('cancelling pending 401 reauthorization rejects without reporting or refreshing', async () => {
  const s = await scenario({ 'oauth:test:work': credential() })
  await s.consumer.refresh()
  const controller = new AbortController()
  const cancelled = new Error('caller cancelled')
  const reply = deferred<void>()
  hooks.lifetime.unpark(() => reply.resolve())
  const refresh = s.consumer.refresh.bind(s.consumer)
  let refreshes = 0
  s.consumer.refresh = () => {
    refreshes++
    return refresh()
  }
  let dispatches = 0
  const outcome = s.consumer
    .send(
      routeFor(s.consumer, 'oauth:test:work'),
      async () => {
        dispatches++
        s.daemon.holdGets = reply.promise
        return new Response(null, { status: 401 })
      },
      { site: 'model', signal: controller.signal },
    )
    .then(
      (response) => response,
      (error: unknown) => error,
    )
  try {
    await until(() => s.daemon.gets.length === 2, '401 reauthorization')
    controller.abort(cancelled)
    // The caller must stop waiting even though the daemon has not replied yet.
    expect(await outcome).toBe(cancelled)
    reply.resolve()
    // A fresh request drains the late reply on the same connection.
    await s.consumer.authorize(routeFor(s.consumer, 'oauth:test:work'))
    expect(dispatches).toBe(1)
    expect(s.daemon.reports).toEqual([])
    expect(refreshes).toBe(0)
    expect(s.daemon.lists).toBe(1)
  } finally {
    reply.resolve()
  }
})

test('a non-abort 401 reauthorization failure still reports the served receipt', async () => {
  const record = credential({ record_version: 7 })
  const s = await scenario({ 'oauth:test:work': record })
  await s.consumer.refresh()
  let dispatches = 0
  const response = await s.consumer.send(
    routeFor(s.consumer, 'oauth:test:work'),
    async () => {
      dispatches++
      record.refuse = 'needs_reauth'
      return new Response(null, { status: 401 })
    },
    { site: 'model' },
  )
  expect(response.status).toBe(401)
  expect(dispatches).toBe(1)
  expect(s.daemon.gets).toHaveLength(2)
  expect(s.daemon.reports).toEqual([
    {
      credential_id: 'oauth:test:work',
      enrollment_token: '01'.repeat(32),
      provider_status: 401,
      record_version: 7,
      reporter_source: 'direct',
    },
  ])
})

test('a 401 is attributed to the record that served it', async () => {
  const s = await scenario({
    'oauth:test:a': credential({ account_id: 'account-a', record_version: 3 }),
    'oauth:test:b': credential({
      account_id: 'account-b',
      record_version: 9,
      payload: JSON.stringify({ access_token: 'access-b' }),
    }),
  })
  await s.consumer.refresh()
  const a = routeFor(s.consumer, 'oauth:test:a')
  const b = routeFor(s.consumer, 'oauth:test:b')
  const ok = await s.consumer.send(a, async () => new Response('ok'), {
    site: 'model',
  })
  expect(ok.status).toBe(200)
  // The vault refreshes b between the send and the 401: the report must still
  // name the version that send used, and the retry uses the new one.
  const sent: string[] = []
  const response = await s.consumer.send(
    b,
    async (attempt) => {
      sent.push(`${attempt.accessToken}@${attempt.recordVersion}`)
      const target = s.daemon.credentials['oauth:test:b']
      if (target) {
        target.record_version += 1
        target.payload = JSON.stringify({ access_token: 'access-b2' })
      }
      return new Response(null, { status: 401 })
    },
    { site: 'model', reporterSource: 'relay_status_field' },
  )
  expect(response.status).toBe(401)
  expect(sent).toEqual(['access-b@9', 'access-b2@10'])
  expect(s.daemon.reports).toEqual([
    {
      credential_id: 'oauth:test:b',
      enrollment_token: '01'.repeat(32),
      provider_status: 401,
      record_version: 10,
      reporter_source: 'relay_status_field',
    },
  ])
})

test('a malformed vault record is skipped and warned about while the rest of the list is used', async () => {
  const s = await scenario({
    'oauth:test:work': credential(),
    'oauth:test:blank': credential({ account_id: '   ' }),
  })
  const roster = await s.consumer.refresh()
  expect(roster?.rows.map((row) => row.credentialId)).toEqual([
    'oauth:test:work',
  ])
  expect(
    s.logs.records.filter(
      (record) => record.message === 'skipped malformed vault record',
    ),
  ).toEqual([
    {
      level: 'warn',
      message: 'skipped malformed vault record',
      data: {
        credentialId: 'oauth:test:blank',
        reason: 'blank account identity',
      },
    },
  ])
})

test('enrollment resumes after a restart between propose and poll', async () => {
  const dir = await tempDir('claustrum-e2e-enroll-')
  const daemon = await startMockDaemon({ directory: dir })
  daemons.push(daemon)
  const paths = getClaustrumEnrollmentPaths(
    join(dir, 'state', 'opencode-enrollment.json'),
  )
  const connect = async () => {
    const client = await connectClaustrumEnrollmentClient({
      connectionFile: daemon.connectionFile,
      identity: { project_root: dir, harness: 'test', session: 'setup' },
      logger: () => {},
    })
    closers.push(client)
    return client
  }
  const first = new ClaustrumEnrollmentManager({
    client: await connect(),
    paths,
    proposedName: 'test-auth-opencode',
  })
  const proposed = await first.reconcile()
  expect(proposed).toEqual({
    state: 'pending',
    proposedName: 'test-auth-opencode',
    requestId: 'request-1',
  })
  // The process stops here. A new one, with a new connection, resumes the
  // poll from disk instead of proposing again.
  daemon.approve('request-1', 'cd'.repeat(32), 2)
  const resumed = new ClaustrumEnrollmentManager({
    client: await connect(),
    paths,
    proposedName: 'test-auth-opencode',
  })
  expect(await resumed.reconcile()).toEqual({
    state: 'approved',
    proposedName: 'test-auth-opencode',
    approvedName: 'test-auth-opencode',
    tokenGeneration: 2,
  })
  expect(daemon.proposals).toHaveLength(1)
  expect(JSON.parse(await readFile(paths.tokenPath, 'utf8'))).toEqual({
    token: 'cd'.repeat(32),
    token_generation: 2,
  })
})

test('enrollment re-proposes with the persisted secret after a restart before the request id was saved', async () => {
  const dir = await tempDir('claustrum-e2e-enroll-')
  const daemon = await startMockDaemon({ directory: dir })
  daemons.push(daemon)
  const paths = getClaustrumEnrollmentPaths(
    join(dir, 'state', 'pi-enrollment.json'),
  )
  const client = await connectClaustrumEnrollmentClient({
    connectionFile: daemon.connectionFile,
    identity: { project_root: dir, harness: 'test', session: 'setup' },
    logger: () => {},
  })
  closers.push(client)
  // The vault commits the proposal but the reply is lost with the process.
  const crashing = new ClaustrumEnrollmentManager({
    client: {
      enrollPropose: async (input) => {
        await client.enrollPropose(input)
        throw new Error('process stopped before saving the request id')
      },
      enrollPoll: (input) => client.enrollPoll(input),
    },
    paths,
    proposedName: 'test-auth-pi',
  })
  await expect(crashing.reconcile()).rejects.toThrow('process stopped')
  const resumed = new ClaustrumEnrollmentManager({
    client,
    paths,
    proposedName: 'test-auth-pi',
  })
  expect(await resumed.reconcile()).toMatchObject({
    state: 'pending',
    requestId: 'request-1',
  })
  expect(daemon.proposals).toHaveLength(2)
  expect(daemon.proposals[0]?.hash).toBe(daemon.proposals[1]?.hash)
})

test('a declined vault account stays declined across refreshes and version bumps until its account changes', async () => {
  const s = await scenario({ 'oauth:test:work': credential() })
  await s.consumer.refresh()
  const work = routeFor(s.consumer, 'oauth:test:work')
  await s.consumer.decline(work)
  expect(s.consumer.routingRows()).toEqual([])
  await expect(s.consumer.authorize(work)).rejects.toThrow('disabled')

  const target = s.daemon.credentials['oauth:test:work']
  if (!target) throw new Error('missing fixture credential')
  target.record_version = 2
  await s.consumer.refresh()
  expect(s.consumer.routingRows()).toEqual([])

  // An adapter that stops claiming an identity proves nothing: still declined.
  delete target.account_id
  await s.consumer.refresh()
  expect(s.consumer.routingRows()).toEqual([])

  // Logged into a different known account: the decline no longer applies to
  // this credential, but it stays recorded for the declined account itself,
  // which is still declined if it returns under any credential id.
  target.account_id = 'account-other'
  await s.consumer.refresh()
  expect(s.consumer.routingRows()).toHaveLength(1)
  expect((await readVaultRoster(s.options.rosterPath))?.declined).toEqual([
    { credentialId: 'oauth:test:work', accountIdentity: 'account-work' },
  ])
})

test('a login that gains its organization in the vault keeps its route, quota and decline through the consumer', async () => {
  const s = await scenario(
    {
      'oauth:test:off': credential({ account_id: 'person-off' }),
      'oauth:test:work': credential({ account_id: 'person-1' }),
    },
    {
      sameAccount: (recorded, observed) =>
        recorded.split(':')[0] === observed.split(':')[0],
    },
  )
  await s.consumer.refresh()
  const off = routeFor(s.consumer, 'oauth:test:off')
  const work = routeFor(s.consumer, 'oauth:test:work')
  await s.consumer.decline(off)
  const inFlight = await s.consumer.authorize(work)
  const reading = (usedPercent: number, checkedAt: number) => ({
    checkedAt,
    readings: [{ label: 'primary', usedPercent }],
  })
  const now = Date.now()
  expect(
    await s.consumer.recordQuota(work, reading(40, now - 2_000), inFlight),
  ).toBe(true)
  await drainVaultQuota(s.options.rosterPath)

  for (const [id, account] of [
    ['oauth:test:off', 'person-off:org-1'],
    ['oauth:test:work', 'person-1:org-1'],
  ] as const) {
    const target = s.daemon.credentials[id]
    if (!target) throw new Error('missing fixture credential')
    target.account_id = account
  }
  await s.consumer.refresh()
  expect(routeFor(s.consumer, 'oauth:test:off')).toBe(off)
  expect(routeFor(s.consumer, 'oauth:test:work')).toBe(work)
  expect(s.consumer.routingRows().map((row) => row.id)).toEqual([work])
  await expect(s.consumer.authorize(off)).rejects.toThrow('disabled')
  const stored = await readVaultRoster(s.options.rosterPath)
  expect(stored?.declined).toEqual([
    { credentialId: 'oauth:test:off', accountIdentity: 'person-off:org-1' },
  ])
  expect(stored?.rows.find((row) => row.routeId === work)).toMatchObject({
    accountIdentity: 'person-1:org-1',
    quota: { limits: [{ label: 'primary', usedPercent: 40 }] },
  })

  // The reading of a request sent before the change is dropped; the next
  // request's reading is stored again.
  expect(
    await s.consumer.recordQuota(work, reading(50, now - 1_000), inFlight),
  ).toBe(false)
  const next = await s.consumer.authorize(work)
  expect(next.accountIdentity).toBe('person-1:org-1')
  expect(await s.consumer.recordQuota(work, reading(60, now), next)).toBe(true)
})

test('the view cursor notifies on visible changes and ignores token refreshes', async () => {
  const views: string[] = []
  const s = await scenario(
    { 'oauth:test:work': credential() },
    { onRoster: (roster) => views.push(roster.view ?? '') },
  )
  await s.consumer.refresh()
  await s.consumer.refresh()
  expect(views).toHaveLength(1)
  const target = s.daemon.credentials['oauth:test:work']
  if (!target) throw new Error('missing fixture credential')
  target.record_version = 5
  await s.consumer.refresh()
  expect(views).toHaveLength(1)
  s.daemon.credentials['oauth:test:second'] = credential({
    account_id: 'account-second',
  })
  await s.consumer.refresh()
  expect(views).toHaveLength(2)
  expect(views[1]).not.toBe(views[0])
  expect(s.daemon.lists).toBe(4)
})
