import { expect, spyOn } from 'bun:test'
import { join } from 'node:path'
import {
  ClaustrumConsumer,
  type ClaustrumScopedClient,
  ClaustrumScopedCustody,
  drainVaultQuota,
  projectVaultRoster,
  readVaultRoster,
  recordVaultQuota,
  refreshVaultRoster,
  reorderVaultRoster,
  type VaultCredential,
} from '../../src/claustrum/index.ts'
import type {
  ScopedWatchEnd,
  ScopedWatchNoticeShape,
} from '../../src/claustrum/watch.ts'
import { writeJsonAtomic } from '../../src/fs/atomic-write.ts'
import {
  acquireRefreshFileLock,
  LockContentionError,
} from '../../src/fs/index.ts'
import * as privateFiles from '../../src/fs/private-files.ts'
import { mergeQuotaObservation } from '../../src/quota/index.ts'
import {
  resetFileReadCacheClock,
  useFileReadCacheClock,
} from '../fixtures/file-read-cache-clock.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.ts'
import {
  captureLogger,
  cleanupDirs,
  deferred,
  fakeTimers,
  family,
  inventoryRow,
  tempDir,
  unknownGrants,
  until,
  writeToken,
} from './helpers.ts'

const hooks = lifetimeHooks()
const { afterEach, test } = hooks
afterEach(cleanupDirs)
afterEach(resetFileReadCacheClock)

test('A: merging a newly named credential keeps the known account route, order and usage', () => {
  const cases = [
    { order: 'X before Y', x: 'oauth:test:a', y: 'oauth:test:z' },
    { order: 'Y before X', x: 'oauth:test:z', y: 'oauth:test:a' },
  ]
  const anchor: VaultCredential = {
    credentialId: 'oauth:test:m',
    credentialType: 'oauth',
    accountIdentity: 'anchor',
    state: 'active',
  }
  const projections = cases.map(({ order, x, y }) => {
    const unknown = { ...anchor, credentialId: x, accountIdentity: undefined }
    const known = { ...anchor, credentialId: y, accountIdentity: 'B' }
    const credentials =
      order === 'X before Y'
        ? [unknown, anchor, known]
        : [known, anchor, unknown]
    const first = projectVaultRoster(undefined, {
      view: 'initial',
      credentials,
      skipped: [],
    })
    expect(first.rows.map((row) => row.credentialId)).toEqual(
      credentials.map((credential) => credential.credentialId),
    )
    const previous = {
      ...first,
      rows: first.rows.map((row) =>
        row.credentialId === anchor.credentialId
          ? row
          : {
              ...row,
              quota: mergeQuotaObservation(undefined, {
                checkedAt: 100,
                readings: [
                  {
                    label: 'session',
                    usedPercent: row.credentialId === x ? 17 : 73,
                  },
                ],
              }),
            },
      ),
    }
    const merged = projectVaultRoster(previous, {
      view: 'named',
      credentials: credentials.map((entry) =>
        entry.credentialId === x ? { ...entry, accountIdentity: 'B' } : entry,
      ),
      skipped: [],
    })
    const oldKnown = previous.rows.find((row) => row.credentialId === y)!
    const mergedKnown = merged.rows.filter((row) => row.accountIdentity === 'B')
    const limit = mergedKnown[0]?.quota?.limits[0]
    return {
      actual: {
        order,
        accounts: merged.rows.map((row) => row.accountIdentity),
        routes: mergedKnown.map((row) => row.routeId),
        usedPercent: limit?.kind === 'reading' ? limit.usedPercent : undefined,
      },
      expected: {
        order,
        accounts: order === 'X before Y' ? ['anchor', 'B'] : ['B', 'anchor'],
        routes: [oldKnown.routeId],
        usedPercent: 73,
      },
    }
  })
  expect(projections.map(({ actual }) => actual)).toEqual(
    projections.map(({ expected }) => expected),
  )
})

const POLL_MS = 5_000
const credentialId = 'oauth:test:first'

async function standalone() {
  const dir = await tempDir('vault-roster-regressions-')
  const rosterPath = join(dir, 'roster.json')
  const timers = fakeTimers()
  const { logger, records } = captureLogger()
  const discoveries: Array<ReturnType<ClaustrumConsumer['refresh']>> = []
  let now = 10_000
  let view = 'initial'
  let lists = 0
  let notify: ((notice: ScopedWatchNoticeShape) => void) | undefined
  const ended = deferred<ScopedWatchEnd>()
  const rows = [
    inventoryRow({ id: credentialId, accountId: 'A' }),
    inventoryRow({ id: 'oauth:test:second', accountId: 'B' }),
  ]
  const client: ClaustrumScopedClient = {
    listScoped: async () => {
      lists++
      return { view, rows, ...unknownGrants }
    },
    getScoped: async () => {
      throw new Error('unexpected credential read')
    },
    reportAuthFailureScoped: async () => {},
    close: () => {},
    watchScoped: (onNotice) => {
      notify = onNotice
      return {
        closed: ended.promise,
        stop: () => ended.resolve({ kind: 'stopped' }),
      }
    },
  }
  const consumer = new ClaustrumConsumer({
    rosterPath,
    tokenPath: await writeToken(dir),
    family,
    connect: async () => client,
    onDiscovery: (pending) => {
      discoveries.push(pending)
    },
    pollIntervalMs: POLL_MS,
    now: () => now,
    logger,
    ...timers,
  })
  hooks.lifetime.finish(() => consumer.dispose())
  const notice = (seq: number) => {
    if (!notify) throw new Error('watch has not opened')
    notify({ kind: 'changed', view, epoch: 'test', seq })
  }
  return {
    consumer,
    client,
    rosterPath,
    timers,
    discoveries,
    listCount: () => lists,
    changeView: (next: string) => {
      view = next
    },
    notice,
    startWatching: async () => {
      consumer.start()
      await until(
        () => !!notify && timers.pending().includes(POLL_MS),
        'watch and poll timer',
      )
      notice(1)
      expect(records).toContainEqual({
        level: 'debug',
        message: 'claustrum vault watch',
        data: { mode: 'watching', reason: 'accepted' },
      })
    },
    pollOnce: async () => {
      now += POLL_MS
      timers.fire(POLL_MS)
      await until(() => timers.pending().includes(POLL_MS), 'next poll timer')
    },
  }
}

test('C: a watched standalone poll installs a reorder written to the roster file', async () => {
  useFileReadCacheClock()
  const s = await standalone()
  await s.startWatching()
  const before = s.consumer.snapshot()!
  expect(before.rows.map((row) => row.accountIdentity)).toEqual(['A', 'B'])
  const initialOrder = before.rows.map((row) => row.routeId)
  await s.pollOnce()
  await Bun.write(
    s.rosterPath,
    JSON.stringify({ ...before, rows: before.rows.toReversed() }),
  )

  await s.pollOnce()

  expect(s.consumer.snapshot()?.rows.map((row) => row.accountIdentity)).toEqual(
    ['B', 'A'],
  )

  await reorderVaultRoster(s.rosterPath, initialOrder)
  await s.pollOnce()

  expect(s.consumer.snapshot()?.rows.map((row) => row.accountIdentity)).toEqual(
    ['A', 'B'],
  )
  expect(s.listCount()).toBe(1)
})

test('discovery refuses a peer-replaced roster with no view while the lease is busy', async () => {
  useFileReadCacheClock()
  const path = join(await tempDir(), 'roster.json')
  const body = { version: 1, rows: [], declined: [] }
  await writeJsonAtomic(path, { ...body, view: 'initial' })
  expect((await readVaultRoster(path))?.view).toBe('initial')
  const lease = await acquireRefreshFileLock({
    name: 'claustrum-roster',
    ttlMs: 30_000,
    path,
  })
  if (!lease) throw new Error('could not hold discovery lease')
  try {
    await Bun.write(path, JSON.stringify(body))
    await expect(
      refreshVaultRoster({
        path,
        custody: {
          discover: async () => {
            throw new Error('a peer holds the discovery lease')
          },
        },
      }),
    ).rejects.toMatchObject({ kind: 'roster-busy' })
  } finally {
    await lease.release()
  }
})

test('unchanged watched polls skip full roster reads and clones after the first tick', async () => {
  const s = await standalone()
  await s.startWatching()
  const reads = spyOn(privateFiles, 'readPrivateText')
  const clones = spyOn(globalThis, 'structuredClone')
  try {
    const counts = []
    for (let tick = 0; tick < 3; tick++) {
      reads.mockClear()
      clones.mockClear()
      await s.pollOnce()
      counts.push({
        reads: reads.mock.calls.filter(([path]) => path === s.rosterPath)
          .length,
        clones: clones.mock.calls.filter(
          ([value]) =>
            value &&
            typeof value === 'object' &&
            'rows' in value &&
            'declined' in value,
        ).length,
      })
    }
    expect(s.listCount()).toBe(1)
    expect(counts[0]?.reads).toBeLessThanOrEqual(1)
    expect(counts[0]?.clones).toBeLessThanOrEqual(1)
    const unchanged = { reads: process.platform === 'win32' ? 1 : 0, clones: 0 }
    expect(counts.slice(1)).toEqual([unchanged, unchanged])
  } finally {
    clones.mockRestore()
    reads.mockRestore()
  }
})

test('D: a usage flush does not report an account replaced during its enrollment read', async () => {
  const timers = fakeTimers()
  const enrollment = { token: '01'.repeat(32), token_generation: 1 }
  const held = deferred<typeof enrollment>()
  const started = deferred<void>()
  let account = 'A'
  let holdNextRead = false
  const reports: Array<[unknown, unknown]> = []
  const custody = new ClaustrumScopedCustody({
    client: {
      listScoped: async () => ({
        view: account,
        rows: [inventoryRow({ id: credentialId, accountId: account })],
        ...unknownGrants,
      }),
      getScoped: async () => ({
        credentialId,
        accountId: account,
        material: 'test-access',
        recordVersion: account === 'A' ? 1 : 2,
        expiresAtMs: 1_000_000,
      }),
      reportAuthFailureScoped: async () => {},
      reportUsageScoped: async ({ reading }) => {
        reports.push([reading.account, reading.observedAtMs])
      },
      close: () => {},
    },
    family,
    readToken: async () => {
      if (!holdNextRead) return enrollment
      holdNextRead = false
      started.resolve()
      return held.promise
    },
    now: () => 1_000,
    ...timers,
  })
  hooks.lifetime.finish(() => custody.dispose())
  const serve = async (observedAtMs: number) => {
    await custody.authorize({
      credentialId,
      credentialType: 'oauth',
      accountIdentity: account,
    })
    custody.reportUsage({
      credentialId,
      reading: { provider: 'codex', account, observedAtMs },
    })
  }

  await serve(1)
  holdNextRead = true
  timers.fire(1_000)
  try {
    await started.promise
    account = 'B'
    const inventory = await custody.discover()
    custody.retain(projectVaultRoster(undefined, inventory).rows)
    await serve(2)
    expect(reports).toEqual([])
  } finally {
    held.resolve(enrollment)
    await until(() => !custody.usageReportState().inFlight, 'usage flush')
  }
  expect(reports).toEqual([['B', 2]])
})

function usageCustody() {
  const timers = fakeTimers()
  const binding: {
    accountId?: string
    personId?: string
    recordVersion: number
  } = { accountId: 'A', personId: 'person-one', recordVersion: 1 }
  const get = () => ({
    credentialId,
    material: 'test-access',
    expiresAtMs: 1_000_000,
    ...binding,
  })
  const reports: unknown[] = []
  const client: ClaustrumScopedClient = {
    listScoped: async () => ({
      view: binding.accountId ?? 'unknown',
      rows: [inventoryRow({ id: credentialId, accountId: binding.accountId })],
      ...unknownGrants,
    }),
    getScoped: async () => get(),
    reportAuthFailureScoped: async () => {},
    reportUsageScoped: async (input) => {
      reports.push(input)
    },
    close: () => {},
  }
  const enrollmentToken = '01'.repeat(32)
  const custody = new ClaustrumScopedCustody({
    client,
    family,
    readToken: async () => ({ token: enrollmentToken, token_generation: 1 }),
    now: () => 1_000,
    ...timers,
  })
  hooks.lifetime.finish(() => custody.dispose())
  const serve = (accountIdentity = binding.accountId) =>
    custody.authorize({
      credentialId,
      credentialType: 'oauth',
      accountIdentity,
    })
  const reading = { provider: 'codex', account: 'A', observedAtMs: 5 }
  return {
    binding,
    client,
    custody,
    serve,
    get,
    reading,
    reports,
    sent: { credentialId, reading, enrollmentToken },
    async flush() {
      if (timers.pending().includes(1_000)) timers.fire(1_000)
      await custody.dispose()
    },
  }
}

for (const [scenario, accountId, personId, passReceipt, shouldDrop] of [
  ['control', 'A', 'person-one', true, false],
  ['account rebound', 'B', 'person-one', true, true],
  ['token refreshed for the same account', 'A', 'person-one', true, false],
  ['person changed in the same workspace', 'A', 'person-two', true, true],
  ['current person unknown', 'A', undefined, true, false],
  ['receipt person unknown', 'A', 'person-two', true, false],
  ['current account unknown', undefined, 'person-one', true, false],
  ['no receipt after rebind', 'B', 'person-one', false, false],
] as const) {
  test(`F: usage from the serving receipt: ${scenario}`, async () => {
    const f = usageCustody()
    if (scenario === 'receipt person unknown') f.binding.personId = undefined
    const receipt = await f.serve()
    if (scenario !== 'control') {
      Object.assign(f.binding, { accountId, personId, recordVersion: 2 })
      if (accountId !== 'A') {
        const inventory = await f.custody.discover()
        f.custody.retain(projectVaultRoster(undefined, inventory).rows)
      }
      await f.serve()
    }
    const input = {
      credentialId,
      reading: f.reading,
      ...(passReceipt && { receipt }),
    }
    f.custody.reportUsage(input)
    await f.flush()
    expect(f.reports).toEqual(shouldDrop ? [] : [f.sent])
    expect(f.custody.usageReportState().dropped).toBe(shouldDrop ? 1 : 0)
  })
}

test('F: usage queued before a different person is served is discarded', async () => {
  const f = usageCustody()
  const receipt = await f.serve()
  const input = { credentialId, reading: f.reading, receipt }
  f.custody.reportUsage(input)
  expect(f.custody.usageReportState().pending).toBe(1)
  f.binding.personId = 'person-two'
  f.binding.recordVersion = 2
  await f.serve()
  expect(f.custody.usageReportState()).toEqual({
    pending: 0,
    inFlight: false,
    dropped: 1,
  })
  await f.flush()
  expect(f.reports).toEqual([])
})

test('F: usage with a known person is checked again after an unknown person is served', async () => {
  const f = usageCustody()
  const receipt = await f.serve()
  Object.assign(f.binding, { personId: undefined, recordVersion: 2 })
  await f.serve()
  const input = { credentialId, reading: f.reading, receipt }
  f.custody.reportUsage(input)
  expect(f.custody.usageReportState().pending).toBe(1)

  Object.assign(f.binding, { personId: 'person-two', recordVersion: 3 })
  await f.serve()
  await f.flush()
  expect(f.reports).toEqual([])
  expect(f.custody.usageReportState().dropped).toBe(1)
})

test('F: usage from a kept receipt is dropped after the vault serves a different person', async () => {
  const f = usageCustody()
  await f.serve()
  f.client.getScoped = async () => {
    throw Object.assign(new Error('offline'), { code: 'ECONNREFUSED' })
  }
  const receipt = await f.serve()
  expect(receipt.fromKeptReceipt).toBe(true)
  f.binding.personId = 'person-two'
  f.binding.recordVersion = 2
  f.client.getScoped = async () => f.get()
  await f.custody.discover()
  expect((await f.serve()).fromKeptReceipt).toBeUndefined()

  const input = { credentialId, reading: f.reading, receipt }
  f.custody.reportUsage(input)
  await f.flush()
  expect(f.reports).toEqual([])
  expect(f.custody.usageReportState().dropped).toBe(1)
})

test('F: usage from an older read that returned after a newer receipt is dropped', async () => {
  const f = usageCustody()
  const started = deferred<void>()
  const held = deferred<ReturnType<typeof f.get>>()
  const olderResult = f.get()
  hooks.lifetime.unpark(() => held.resolve(olderResult))
  f.client.getScoped = () => {
    started.resolve()
    return held.promise
  }
  const olderRead = f.serve()
  await started.promise
  f.binding.personId = 'person-two'
  f.binding.recordVersion = 2
  f.client.getScoped = async () => f.get()
  const current = await f.serve()
  held.resolve(olderResult)
  const receipt = await olderRead
  expect(receipt.recordVersion).toBe(1)
  expect(current.recordVersion).toBe(2)

  const input = { credentialId, reading: f.reading, receipt }
  f.custody.reportUsage({
    ...input,
    reading: { ...input.reading, observedAtMs: 6 },
  })
  f.custody.reportUsage({ ...input, receipt: current })
  await f.flush()
  expect(f.reports).toEqual([f.sent])
  expect(f.custody.usageReportState().dropped).toBe(1)
})

test('F: a standalone consumer forwards the receipt that served the reply', async () => {
  const f = await standalone()
  const roster = await f.consumer.refresh()
  const routeId = roster?.rows.find(
    (row) => row.credentialId === credentialId,
  )?.routeId
  if (!routeId) throw new Error('missing usage route')
  let recordVersion = 1
  f.client.getScoped = async () => ({
    credentialId,
    accountId: 'A',
    personId: `person-${recordVersion}`,
    recordVersion,
    material: 'test-access',
    expiresAtMs: 1_000_000,
  })
  const reports: unknown[] = []
  f.client.reportUsageScoped = async ({ reading }) => {
    reports.push(reading.observedAtMs)
  }
  const old = await f.consumer.authorize(routeId)
  recordVersion++
  const current = await f.consumer.authorize(routeId)
  const input = {
    routeId,
    credentialId,
    receipt: old,
    reading: { provider: 'codex', observedAtMs: 2 },
  }
  f.consumer.reportUsage(input)
  f.consumer.reportUsage({
    ...input,
    receipt: current,
    reading: { ...input.reading, observedAtMs: 1 },
  })
  f.timers.fire(1_000)
  await f.consumer.dispose()
  expect(reports).toEqual([1])
})

test('E: a refresh cannot roll usage back after the quota writer commits', async () => {
  const advance = useFileReadCacheClock()
  const s = await standalone()
  const first = await s.consumer.refresh()
  const recordedRow = first?.rows[0]
  if (!recordedRow) throw new Error('missing initial roster row')
  const record = (checkedAt: number, usedPercent: number) =>
    recordVaultQuota(s.rosterPath, {
      routeId: recordedRow.routeId,
      credentialId: recordedRow.credentialId,
      accountIdentity: 'A',
      expectedAccountIdentity: 'A',
      accountIdentitySource: 'asserted',
      observation: { checkedAt, readings: [{ label: 'session', usedPercent }] },
    })
  const usage = (roster: ReturnType<ClaustrumConsumer['snapshot']>) => {
    const limit = roster?.rows[0]?.quota?.limits[0]
    return limit?.kind === 'reading' ? limit.usedPercent : undefined
  }
  expect(await record(100, 15)).toBe(true)
  await drainVaultQuota(s.rosterPath)
  const previous = await readVaultRoster(s.rosterPath)
  expect(usage(previous)).toBe(15)
  await writeJsonAtomic(s.rosterPath, previous)
  advance()

  const lease = await acquireRefreshFileLock({
    path: s.rosterPath,
    name: 'claustrum-roster',
    ttlMs: 30_000,
  })
  if (!lease) throw new Error('could not take peer discovery lease')
  const resume = deferred<void>()
  const readText = privateFiles.readPrivateText
  let captured = false
  const reads = spyOn(privateFiles, 'readPrivateText').mockImplementation(
    async (...args: Parameters<typeof readText>) => {
      const text = await readText(...args)
      if (args[0] === s.rosterPath && !captured) {
        captured = true
        await resume.promise
      }
      return text
    },
  )
  const refresh = s.consumer.refresh()
  try {
    await until(() => captured, 'refresh read captured old roster bytes')
    expect(await record(200, 88)).toBe(true)
    await drainVaultQuota(s.rosterPath)
    expect(usage(await readVaultRoster(s.rosterPath))).toBe(88)
    expect(usage(s.consumer.snapshot())).toBe(88)
  } finally {
    resume.resolve()
    reads.mockRestore()
    await refresh.finally(() => lease.release())
  }
  expect(usage(s.consumer.snapshot())).toBe(88)
})

test('F: a newer watch notice invalidates a list kept after a busy write', async () => {
  const s = await standalone()
  await s.startWatching()
  const lock = await acquireRefreshFileLock({
    path: s.rosterPath,
    name: 'claustrum-roster-write',
    ttlMs: 10_000,
    renew: true,
  })
  if (!lock) throw new Error('could not take roster write lock')
  try {
    s.changeView('busy-list')
    await expect(s.consumer.refresh()).rejects.toBeInstanceOf(
      LockContentionError,
    )
    expect(s.listCount()).toBe(2)
    expect((await readVaultRoster(s.rosterPath))?.view).toBe('initial')
  } finally {
    await lock.release()
  }

  s.changeView('newer-notice')
  s.notice(2)
  await until(() => s.discoveries.length === 3, 'watch-triggered refresh')
  await s.discoveries[2]
  expect({ view: s.consumer.snapshot()?.view, lists: s.listCount() }).toEqual({
    view: 'newer-notice',
    lists: 3,
  })
}, 10_000)
