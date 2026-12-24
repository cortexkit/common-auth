import { expect } from 'bun:test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  acquireInsulaQuotaSource,
  ClaustrumConsumer,
  connectClaustrumScopedClient,
  drainVaultQuota,
  type InsulaPersonMatch,
  type InsulaQuotaSource,
  type InsulaUsageEntry,
  mutateVaultRoster,
  readVaultRoster,
} from '../../src/claustrum/index.ts'
import type { QuotaObservation } from '../../src/quota/index.ts'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import {
  cleanupDirs,
  clientDecodesPersonId,
  family,
  tempDir,
  writeToken,
} from './helpers.ts'
import { type MockDaemon, startMockDaemon } from './mock-daemon.ts'

const { afterEach, test } = lifetimeHooks()
const closers: Array<() => unknown> = []
afterEach(async () => {
  for (const close of closers.splice(0)) await close()
  await cleanupDirs()
})

// Usage Limits' constructed `usage.get` replies for two ChatGPT Business
// seats of one workspace, as shared by its maintainers (v1.1).
const root = new URL('./fixtures/insula-person-id-v1/', import.meta.url)
const sample = async (name: string) =>
  JSON.parse(await readFile(new URL(name, root), 'utf8')) as {
    completeProviders: string[]
    result: InsulaUsageEntry[]
  }
const twoSeats = await sample('usage-get-two-seats.reply.json')
const personUnknown = await sample('usage-get-person-unknown.reply.json')

const WORKSPACE = '00000000-0000-4000-8000-00000000a001'
const PERSON_A = 'user-0000000000000000000000a1'
const PERSON_B = 'user-0000000000000000000000b2'
const PERSON_C = 'user-0000000000000000000000c3'
const NOW = Date.parse('2026-12-18T15:01:00Z')

test('Usage Limits person samples match SHA256SUMS', async () => {
  const sha256 = (bytes: Uint8Array) =>
    createHash('sha256').update(bytes).digest('hex')
  const manifest = await readFile(new URL('SHA256SUMS', root))
  expect(sha256(manifest)).toBe(
    '9ffd39ca3eabc5eeb560491c894c8a9a6202693bbb50141564e25bb3d8d9b932',
  )
  for (const line of manifest.toString('utf8').trimEnd().split('\n')) {
    const [digest, name] = line.split('  ')
    expect(sha256(await readFile(new URL(name!, root)))).toBe(digest!)
  }
})

let sources = 0
async function sourceFor(reply: unknown): Promise<InsulaQuotaSource> {
  const id = `${process.pid}-${++sources}`
  const acquired = acquireInsulaQuotaSource(
    {
      connectionFile: join('/nonexistent', `insula-${id}.json`),
      getUsage: async () => reply,
    },
    join('/nonexistent', `token-${id}`),
  )
  closers.push(() => acquired.release())
  await acquired.source.refresh(NOW)
  return acquired.source
}

/** The person an entry read by `lookup` and `current` names, or a miss. */
function matched(source: InsulaQuotaSource, person?: InsulaPersonMatch) {
  const lookup = source.lookup('codex', WORKSPACE, NOW, person)
  const current = source.current('codex', WORKSPACE, NOW, person)
  expect(current?.entry).toBe(lookup.miss ? undefined : lookup.reading.entry)
  if (lookup.miss) return lookup.miss
  return lookup.reading.entry.personId ?? 'whole workspace'
}

test('insula: per-person matching takes the route person entry and never another person', async () => {
  const source = await sourceFor(twoSeats)
  expect(matched(source, { personId: PERSON_A })).toBe(PERSON_A)
  expect(matched(source, { personId: PERSON_B })).toBe(PERSON_B)
  // Someone else's allowance is never borrowed, even in a known workspace.
  expect(matched(source, { personId: 'user-someone-else' })).toBe('absent')
  // A route whose person is not known takes only a merged entry.
  expect(matched(source, {})).toBe('absent')
})

test('insula: while the workspace has a sign-in with no person, every route reads the merged entry', async () => {
  const source = await sourceFor(personUnknown)
  expect(matched(source, { personId: PERSON_A })).toBe('whole workspace')
  expect(matched(source, { personId: PERSON_B })).toBe('whole workspace')
  expect(matched(source, {})).toBe('whole workspace')
})

test('insula: a person entry is preferred to a merged entry listed before it', async () => {
  const [entryB] = twoSeats.result.filter(
    (entry) => entry.personId === PERSON_B,
  )
  const source = await sourceFor({
    completeProviders: ['codex'],
    result: [...personUnknown.result, entryB],
  })
  expect(matched(source, { personId: PERSON_B })).toBe(PERSON_B)
  expect(matched(source, { personId: PERSON_A })).toBe('whole workspace')
})

test('insula: without per-person matching, an account takes its first entry as before', async () => {
  expect(matched(await sourceFor(twoSeats))).toBe(PERSON_A)
  expect(matched(await sourceFor(personUnknown))).toBe('whole workspace')
})

/** A plugin's own quota shape: the reading, and the person its entry named. */
type SeatReading = QuotaObservation & { personId?: string }

async function seats(groupByPerson: boolean) {
  const dir = await tempDir('person-seats-')
  const seat = (person: string) => ({
    payload: `token-${person}`,
    account_id: WORKSPACE,
    record_version: 1,
    expires_at_ms: NOW + 3_600_000,
    wire: { person_id: person },
    served_person_id: person,
  })
  const daemon: MockDaemon = await startMockDaemon({
    directory: dir,
    credentials: {
      'chatgpt:openai:seat-a': seat(PERSON_A),
      'chatgpt:openai:seat-b': seat(PERSON_B),
    },
    insula: { response: twoSeats },
  })
  closers.push(() => daemon.stop())
  const tokenPath = await writeToken(dir)
  const sameAccount: Array<[string, string]> = []
  const rosterPath = join(dir, 'roster.json')
  const consumer = new ClaustrumConsumer<SeatReading>({
    rosterPath,
    tokenPath,
    family,
    connect: () =>
      connectClaustrumScopedClient({
        connectionFile: daemon.connectionFile,
        identity: { project_root: dir, harness: 'test', session: 'seats' },
      }),
    isCustodyActive: () => true,
    now: () => NOW,
    groupByPerson,
    sameAccount: (expected, served) => {
      sameAccount.push([expected, served])
      return served === `${WORKSPACE}-alias`
    },
    insula: {
      provider: 'codex',
      normalize: (entry, context): SeatReading | undefined => {
        const window = entry.usage?.primary
        return window
          ? {
              checkedAt: context.fetchedAt,
              readings: [{ label: 'session', usedPercent: window.usedPercent }],
              ...(entry.personId !== undefined && {
                personId: entry.personId,
              }),
            }
          : undefined
      },
    },
  })
  closers.push(() => consumer.close())
  const roster = await consumer.refresh()
  await consumer.refreshInsulaQuota()
  const routeOf = (person: string) =>
    roster!.rows.find((row) => row.personId === person)!.routeId
  const used = (quota: QuotaObservation | undefined) =>
    quota?.readings?.[0]?.usedPercent
  /** Store a background reading as a plugin does, naming its entry's person. */
  const record = (routeId: string, reading: SeatReading) => {
    const { personId, ...observation } = reading
    return consumer.recordAccountQuota(
      routeId,
      WORKSPACE,
      observation,
      personId,
    )
  }
  return {
    daemon,
    consumer,
    rosterPath,
    roster,
    routeOf,
    used,
    record,
    sameAccount,
  }
}

test.if(clientDecodesPersonId)(
  'split seats: each route reads its own seat from insula, by route and by receipt',
  async () => {
    const s = await seats(true)
    const routeA = s.routeOf(PERSON_A)
    const routeB = s.routeOf(PERSON_B)
    const lookupA = await s.consumer.lookupInsulaQuotaForRoute(routeA)
    const lookupB = await s.consumer.lookupInsulaQuotaForRoute(routeB)
    expect(s.used(lookupA.reading)).toBe(40)
    expect(s.used(lookupB.reading)).toBe(100)
    expect(s.used(await s.consumer.cachedInsulaQuotaForRoute(routeB))).toBe(100)
    const receipt = await s.consumer.authorize(routeB)
    expect(receipt.assertedPersonId).toBe(PERSON_B)
    expect(s.used(await s.consumer.cachedInsulaQuota(receipt))).toBe(100)
  },
)

test.if(clientDecodesPersonId)(
  'split seats: served-identity checks still compare the workspace account, never the person',
  async () => {
    const s = await seats(true)
    expect(s.roster!.rows).toHaveLength(2)
    const routeB = s.routeOf(PERSON_B)
    const seatB = s.daemon.credentials['chatgpt:openai:seat-b']!

    const served = await s.consumer.authorize(routeB)
    expect(served).toMatchObject({
      credentialId: 'chatgpt:openai:seat-b',
      accountIdentity: WORKSPACE,
      accountIdentitySource: 'asserted',
      expectedAccountIdentity: WORKSPACE,
      assertedAccountIdentity: WORKSPACE,
    })

    // The person is passed through, not checked: a reply naming another
    // person of the same workspace is still that route's account.
    seatB.served_person_id = PERSON_A
    const otherPerson = await s.consumer.authorize(routeB)
    expect(otherPerson.accountIdentity).toBe(WORKSPACE)
    expect(otherPerson.assertedPersonId).toBe(PERSON_A)

    // Its quota belongs to that other person, not to this route's seat.
    const reading = (checkedAt: number) => ({
      checkedAt,
      readings: [{ label: 'session', usedPercent: 50 }],
    })
    expect(
      await s.consumer.recordQuota(routeB, reading(NOW), otherPerson),
    ).toBe(false)
    expect(await s.consumer.recordQuota(routeB, reading(NOW - 1), served)).toBe(
      true,
    )

    // sameAccount is asked about the accounts, and keeps the roster spelling.
    seatB.served_account_id = `${WORKSPACE}-alias`
    const alias = await s.consumer.authorize(routeB)
    expect(alias.accountIdentity).toBe(WORKSPACE)
    expect(s.sameAccount).toEqual([[WORKSPACE, `${WORKSPACE}-alias`]])

    seatB.served_account_id = 'another-workspace'
    await expect(s.consumer.authorize(routeB)).rejects.toMatchObject({
      kind: 'identity-changed',
    })
  },
)

test.if(clientDecodesPersonId)(
  'split seats: without the option the seats stay one route that reads insula as before',
  async () => {
    const s = await seats(false)
    expect(s.roster!.rows).toHaveLength(1)
    expect(s.roster!.rows[0]?.personId).toBeUndefined()
    const [row] = s.roster!.rows
    const lookup = await s.consumer.lookupInsulaQuotaForRoute(row!.routeId)
    expect(s.used(lookup.reading)).toBe(40)
  },
)

test.if(clientDecodesPersonId)(
  'split seats: a background reading waiting while its sign-in is replaced never reaches the next person',
  async () => {
    const s = await seats(true)
    const routeB = s.routeOf(PERSON_B)
    const { reading } = await s.consumer.lookupInsulaQuotaForRoute(routeB)
    expect(reading?.personId).toBe(PERSON_B)

    const seatB = s.daemon.credentials['chatgpt:openai:seat-b']!
    seatB.wire = { person_id: PERSON_C }
    seatB.served_person_id = PERSON_C
    await s.consumer.refresh()
    const row = () =>
      s.consumer.snapshot()!.rows.find((entry) => entry.routeId === routeB)
    // The successor signs in with the same credential and account, so it gets
    // the same route id: neither the id nor the account tells the two apart.
    expect(row()).toMatchObject({
      personId: PERSON_C,
      accountIdentity: WORKSPACE,
    })

    expect(await s.record(routeB, reading!)).toBe(false)
    expect(row()?.quota).toBeUndefined()
    // The successor's own reading lands, although it is the older one.
    const own = {
      ...reading!,
      checkedAt: reading!.checkedAt - 1,
      personId: PERSON_C,
    }
    expect(await s.record(routeB, own)).toBe(true)
    await drainVaultQuota(s.rosterPath)
    expect(row()?.quota?.limits[0]).toMatchObject({ checkedAt: own.checkedAt })
  },
)

test.if(clientDecodesPersonId)(
  'split seats: without the option a background reading lands whichever person it names',
  async () => {
    const s = await seats(false)
    const routeId = s.roster!.rows[0]!.routeId
    const { reading } = await s.consumer.lookupInsulaQuotaForRoute(routeId)
    expect(reading?.personId).toBe(PERSON_A)
    const next = (step: number, personId: string) => ({
      ...reading!,
      checkedAt: reading!.checkedAt + step,
      personId,
    })
    expect(await s.record(routeId, next(0, PERSON_A))).toBe(true)
    expect(await s.record(routeId, next(1, PERSON_B))).toBe(true)
    // A file written while the option was on names a person until the next
    // discovery rewrites it. With the option off that person decides nothing.
    await mutateVaultRoster(s.rosterPath, (current) => ({
      next: {
        ...current!,
        rows: current!.rows.map((row) => ({ ...row, personId: PERSON_B })),
      },
      result: undefined,
    }))
    expect(await s.record(routeId, next(2, PERSON_A))).toBe(true)
    await drainVaultQuota(s.rosterPath)
    const stored = (await readVaultRoster(s.rosterPath))!.rows[0]
    expect(stored?.quota?.limits[0]).toMatchObject({
      checkedAt: reading!.checkedAt + 2,
    })
  },
)
