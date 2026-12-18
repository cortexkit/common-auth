import { expect } from 'bun:test'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  acceptVaultRoute,
  declineVaultRoute,
  projectVaultRoster,
  readVaultRoster,
  refreshVaultRoster,
  resolveVaultPrimary,
  type VaultCredential,
  type VaultInventory,
  type VaultRosterFile,
  vaultRoutingRows,
} from '../../src/claustrum/index.ts'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import { cleanupDirs, tempDir } from './helpers.ts'

const { afterEach, test } = lifetimeHooks()
afterEach(cleanupDirs)

// Seats of one ChatGPT Business workspace: one account, a person per seat.
const WORKSPACE = '00000000-0000-4000-8000-00000000a001'
const seat = (
  name: string,
  personId?: string,
  accountIdentity = WORKSPACE,
): VaultCredential => ({
  credentialId: `chatgpt:openai:${name}`,
  credentialType: 'oauth',
  accountIdentity,
  ...(personId !== undefined && { personId }),
  state: 'active',
})
const anonymous = (credential: VaultCredential): VaultCredential => {
  const { personId: _personId, ...rest } = credential
  return rest
}
const seatA = seat('seat-a', 'user-a')
const seatB = seat('seat-b', 'user-b')
const seatC = seat('seat-c')

const NOW = 1_000
const list = (credentials: readonly VaultCredential[]): VaultInventory => ({
  view: 'v',
  credentials,
  skipped: [],
})
const project = (
  previous: VaultRosterFile | undefined,
  credentials: readonly VaultCredential[],
  groupByPerson = true,
) =>
  projectVaultRoster(previous, list(credentials), {
    now: NOW,
    ...(groupByPerson && { groupByPerson }),
  })
const members = (roster: VaultRosterFile) =>
  roster.rows.map((row) => [row.credentialId, ...(row.aliases ?? [])])

test('per person: an account naming no person groups exactly as without the option', () => {
  const credentials = [anonymous(seatA), anonymous(seatB)]
  const roster = project(undefined, credentials)
  expect(roster).toEqual(project(undefined, credentials, false))
  expect(members(roster)).toEqual([
    ['chatgpt:openai:seat-a', 'chatgpt:openai:seat-b'],
  ])
  expect(roster.rows[0]?.personId).toBeUndefined()
  expect(roster.heldUntilPersonKnown).toBeUndefined()
})

test('per person: with one known person, a sign-in naming none joins that person, on the route it would have had', () => {
  const roster = project(undefined, [seatA, seatC])
  const plain = project(undefined, [seatA, seatC], false)
  expect(members(roster)).toEqual([
    ['chatgpt:openai:seat-a', 'chatgpt:openai:seat-c'],
  ])
  expect(roster.rows[0]?.personId).toBe('user-a')
  expect(roster.rows[0]?.routeId).toBe(plain.rows[0]!.routeId)
  expect(roster.heldUntilPersonKnown).toBeUndefined()
  expect(vaultRoutingRows(roster)).toHaveLength(1)
})

test('per person: two known people in one account are two routable rows, where without the option they collapse into one', () => {
  expect(members(project(undefined, [seatA, seatB], false))).toEqual([
    ['chatgpt:openai:seat-a', 'chatgpt:openai:seat-b'],
  ])
  const roster = project(undefined, [seatA, seatB])
  expect(
    roster.rows.map((row) => [
      row.credentialId,
      row.accountIdentity,
      row.personId,
      row.aliases,
    ]),
  ).toEqual([
    ['chatgpt:openai:seat-a', WORKSPACE, 'user-a', undefined],
    ['chatgpt:openai:seat-b', WORKSPACE, 'user-b', undefined],
  ])
  const routes = vaultRoutingRows(roster).map((row) => row.id)
  expect(new Set(routes).size).toBe(2)
  expect(roster.heldUntilPersonKnown).toBeUndefined()
})

test('per person: a sign-in naming no person beside two known people is held and reported, then joins its person once the vault names one', () => {
  const held = project(undefined, [seatA, seatB, seatC])
  expect(members(held)).toEqual([
    ['chatgpt:openai:seat-a'],
    ['chatgpt:openai:seat-b'],
  ])
  expect(held.heldUntilPersonKnown).toEqual(['chatgpt:openai:seat-c'])
  expect(vaultRoutingRows(held)).toHaveLength(2)

  const known = project(held, [seatA, seatB, seat('seat-c', 'user-b')])
  expect(known.heldUntilPersonKnown).toBeUndefined()
  expect(members(known)).toEqual([
    ['chatgpt:openai:seat-a'],
    ['chatgpt:openai:seat-b', 'chatgpt:openai:seat-c'],
  ])
  // Each seat keeps its route.
  expect(known.rows.map((row) => row.routeId)).toEqual(
    held.rows.map((row) => row.routeId),
  )
})

test('per person: splitting a merged account leaves its route with the seat whose credential served it', () => {
  // seat-a was not active, so seat-b served the merged account and seat-a,
  // although it sorts first, was only an alias.
  const merged = project(undefined, [
    { ...anonymous(seatA), state: 'expired' },
    anonymous(seatB),
  ])
  const [mergedRow] = merged.rows
  expect(mergedRow?.credentialId).toBe('chatgpt:openai:seat-b')
  expect(mergedRow?.aliases).toEqual(['chatgpt:openai:seat-a'])
  const servedBy = {
    ...merged,
    rows: [{ ...mergedRow!, quota: { checkedAt: 1 } as never }],
  }
  const split = project(servedBy, [seatA, seatB])
  const rowA = split.rows.find((row) => row.personId === 'user-a')
  const rowB = split.rows.find((row) => row.personId === 'user-b')
  expect(rowB?.routeId).toBe(mergedRow!.routeId)
  expect(rowB?.quota).toEqual({ checkedAt: 1 } as never)
  expect(rowA?.routeId).not.toBe(mergedRow!.routeId)
  expect(rowA?.quota).toBeUndefined()
})

test('per person: a seat never keeps the row of another person of its account', () => {
  const split = project(undefined, [seatA, seatB])
  const rowA = split.rows.find((row) => row.personId === 'user-a')!
  const rowB = split.rows.find((row) => row.personId === 'user-b')!
  // seat-b's row first, so a match on the account alone would take it.
  const previous = { ...split, rows: [rowB, rowA] }
  const merged = project(previous, [seatA, anonymous(seatB)])
  expect(merged.rows).toHaveLength(1)
  expect(merged.rows[0]?.routeId).toBe(rowA.routeId)
  expect(merged.rows[0]?.personId).toBe('user-a')
  // With seat-a's own row gone, seat-b's row (it holds seat-b, now joined to
  // seat-a's person) is still not seat-a's to keep.
  const onlyB = {
    ...split,
    rows: [{ ...rowB, quota: { checkedAt: 1 } as never }],
  }
  const fresh = project(onlyB, [seatA, anonymous(seatB)])
  expect(fresh.rows).toHaveLength(1)
  expect(fresh.rows[0]?.personId).toBe('user-a')
  expect(fresh.rows[0]?.routeId).not.toBe(rowB.routeId)
  expect(fresh.rows[0]?.quota).toBeUndefined()
})

test('per person: group keys cannot collide across accounts, whatever a person id spells', () => {
  const roster = project(undefined, [
    seat('w-1', 'p:q', 'w'),
    seat('w-2', 'r', 'w'),
    seat('wp-1', 'q', 'w:p'),
    seat('wp-2', 's', 'w:p'),
    seat('x-1', 'identity:w', 'x'),
    seat('x-2', 'credential:chatgpt:openai:w-1', 'x'),
  ])
  expect(
    roster.rows.map((row) => [
      row.credentialId,
      row.accountIdentity,
      row.personId,
    ]),
  ).toEqual([
    ['chatgpt:openai:w-1', 'w', 'p:q'],
    ['chatgpt:openai:w-2', 'w', 'r'],
    ['chatgpt:openai:wp-1', 'w:p', 'q'],
    ['chatgpt:openai:wp-2', 'w:p', 's'],
    ['chatgpt:openai:x-1', 'x', 'identity:w'],
    ['chatgpt:openai:x-2', 'x', 'credential:chatgpt:openai:w-1'],
  ])
  expect(roster.rows.every((row) => row.aliases === undefined)).toBe(true)
})

async function rosterPath() {
  return join(await tempDir('claustrum-person-'), 'vault-roster.json')
}

test('per person: declining one seat leaves the other seat of the account routable, and accepting lifts only that seat', async () => {
  const path = await rosterPath()
  const discover = (credentials: readonly VaultCredential[]) =>
    refreshVaultRoster({
      path,
      custody: { discover: async () => list(credentials) },
      projection: { now: NOW, groupByPerson: true },
    })
  const split = await discover([seatA, seatB])
  const rowA = split!.rows.find((row) => row.personId === 'user-a')!
  await declineVaultRoute(path, rowA.routeId)
  const declined = await discover([seatA, seatB])
  expect(declined!.declined).toEqual([
    {
      credentialId: 'chatgpt:openai:seat-a',
      accountIdentity: WORKSPACE,
      personId: 'user-a',
    },
  ])
  expect(declined!.rows.map((row) => [row.personId, row.enabled])).toEqual([
    ['user-a', false],
    ['user-b', true],
  ])
  // The decline follows the person to another credential of that seat.
  const relogged = await discover([seat('seat-a2', 'user-a'), seatB])
  expect(relogged!.rows.map((row) => [row.personId, row.enabled])).toEqual([
    ['user-a', false],
    ['user-b', true],
  ])
  // A seat whose person is not known yet is matched by every decline of its
  // account, so it cannot slip past one.
  const unknown = await discover([anonymous(seatB)])
  expect(unknown!.rows.map((row) => row.enabled)).toEqual([false])

  await discover([seatA, seatB])
  const rowB = (await readVaultRoster(path))!.rows.find(
    (row) => row.personId === 'user-b',
  )!
  // Accepting seat-b leaves seat-a's decline in place.
  await acceptVaultRoute(path, rowB.routeId)
  expect((await readVaultRoster(path))!.declined).toHaveLength(1)
  await acceptVaultRoute(path, rowA.routeId)
  expect((await readVaultRoster(path))!.declined).toEqual([])
})

test('per person: a decline without a person still covers every seat of the account, and without the option a seat decline covers the account as before', () => {
  const split = project(undefined, [seatA, seatB])
  const accountWide = project(
    {
      ...split,
      declined: [
        { credentialId: 'chatgpt:openai:seat-a', accountIdentity: WORKSPACE },
      ],
    },
    [seatA, seatB],
  )
  expect(accountWide.rows.map((row) => row.enabled)).toEqual([false, false])
  const seatOnly = {
    ...split,
    declined: [
      {
        credentialId: 'chatgpt:openai:seat-a',
        accountIdentity: WORKSPACE,
        personId: 'user-a',
      },
    ],
  }
  expect(project(seatOnly, [seatA, seatB]).rows.map((r) => r.enabled)).toEqual([
    false,
    true,
  ])
  expect(
    project(seatOnly, [seatA, seatB], false).rows.map((r) => r.enabled),
  ).toEqual([false])
})

test('per person: the roster file keeps seat persons and held sign-ins, and refuses a malformed one', async () => {
  const path = await rosterPath()
  const roster = await refreshVaultRoster({
    path,
    custody: { discover: async () => list([seatA, seatB, seatC]) },
    projection: { now: NOW, groupByPerson: true },
  })
  expect(roster!.heldUntilPersonKnown).toEqual(['chatgpt:openai:seat-c'])
  expect(await readVaultRoster(path)).toEqual(roster)
  const text = await readFile(path, 'utf8')
  for (const bad of [
    { heldUntilPersonKnown: [1] },
    { rows: [{ ...roster!.rows[0], personId: 7 }] },
    { declined: [{ credentialId: 'x', personId: null }] },
  ]) {
    const other = await rosterPath()
    await writeFile(other, JSON.stringify({ ...JSON.parse(text), ...bad }))
    await expect(readVaultRoster(other)).rejects.toMatchObject({
      kind: 'invalid-state',
    })
  }
})

// Claude sign-ins already carry a person: their account is `<account>:<org>`,
// so each account has one person. Without the option nothing may change.
const claude = (
  name: string,
  accountIdentity: string,
  personId: string,
): VaultCredential => ({
  credentialId: `oauth:anthropic:${name}`,
  credentialType: 'oauth',
  accountIdentity,
  personId,
  state: 'active',
  email: `${name}@example.com`,
  orgName: 'Example Org',
})
const CLAUDE = [
  claude('work', 'acct-1:org-1', 'person-1'),
  claude('work-again', 'acct-1:org-1', 'person-1'),
  claude('team', 'acct-2:org-1', 'person-2'),
  // Two people under one account cannot happen for Claude, but even then
  // nothing splits without the option.
  claude('shared-1', 'acct-3:org-2', 'person-3'),
  claude('shared-2', 'acct-3:org-2', 'person-4'),
]

test('without per-person grouping, Claude rows that carry a person write the same roster bytes as before', async () => {
  const write = async (credentials: readonly VaultCredential[]) => {
    const path = await rosterPath()
    const discover = (listing: readonly VaultCredential[]) =>
      refreshVaultRoster({
        path,
        custody: { discover: async () => list(listing) },
        projection: { now: NOW },
      })
    await discover(credentials)
    const rowOf = (await readVaultRoster(path))!.rows.find(
      (row) => row.accountIdentity === 'acct-2:org-1',
    )!
    await declineVaultRoute(path, rowOf.routeId)
    await discover(credentials)
    return readFile(path, 'utf8')
  }
  const withPersons = await write(CLAUDE)
  expect(withPersons).toBe(await write(CLAUDE.map(anonymous)))
  expect(withPersons).not.toContain('personId')
  expect(withPersons).not.toContain('person-')
  expect(withPersons).not.toContain('heldUntilPersonKnown')
  expect(JSON.parse(withPersons)).toEqual({
    version: 1,
    view: 'v',
    complete: true,
    rows: [
      {
        routeId: expect.stringMatching(/^vault:oauth:anthropic:shared-1~/),
        credentialId: 'oauth:anthropic:shared-1',
        credentialType: 'oauth',
        accountIdentity: 'acct-3:org-2',
        aliases: ['oauth:anthropic:shared-2'],
        state: 'active',
        label: 'shared-1',
        email: 'shared-1@example.com',
        orgName: 'Example Org',
        enabled: true,
        addedAt: NOW,
      },
      {
        routeId: expect.stringMatching(/^vault:oauth:anthropic:team~/),
        credentialId: 'oauth:anthropic:team',
        credentialType: 'oauth',
        accountIdentity: 'acct-2:org-1',
        state: 'active',
        label: 'team',
        email: 'team@example.com',
        orgName: 'Example Org',
        enabled: false,
        addedAt: NOW,
      },
      {
        routeId: expect.stringMatching(/^vault:oauth:anthropic:work~/),
        credentialId: 'oauth:anthropic:work',
        credentialType: 'oauth',
        accountIdentity: 'acct-1:org-1',
        aliases: ['oauth:anthropic:work-again'],
        state: 'active',
        label: 'work',
        email: 'work@example.com',
        orgName: 'Example Org',
        enabled: true,
        addedAt: NOW,
      },
    ],
    declined: [
      { credentialId: 'oauth:anthropic:team', accountIdentity: 'acct-2:org-1' },
    ],
  })
})

test('per person: a main seat whose record is not active is never served by another seat of its workspace', () => {
  const primary = (
    credentials: readonly VaultCredential[],
    groupByPerson?: boolean,
  ) =>
    resolveVaultPrimary({
      inventory: list(credentials),
      primaryCredentialId: 'chatgpt:openai:seat-a',
      routeId: 'main',
      ...(groupByPerson !== undefined && { groupByPerson }),
    })
  const servedBy = (result: ReturnType<typeof primary>) =>
    result.status === 'ready' ? result.binding.credentialId : result.status
  const inactiveA = { ...seatA, state: 'expired' }
  // seat-b is another person's seat: spending it under seat-a's route would
  // use the wrong allowance, so seat-a keeps its own record.
  expect(servedBy(primary([inactiveA, seatB], true))).toBe(
    'chatgpt:openai:seat-a',
  )
  // A sign-in with no known person beside two known people could be anyone.
  expect(servedBy(primary([inactiveA, seatB, seatC], true))).toBe(
    'chatgpt:openai:seat-a',
  )
  // Another credential of seat-a's own person still may serve it.
  expect(
    servedBy(primary([inactiveA, seatB, seat('seat-a2', 'user-a')], true)),
  ).toBe('chatgpt:openai:seat-a2')
  // With at most one known person the account is one group, as before.
  expect(servedBy(primary([inactiveA, seatC], true))).toBe(
    'chatgpt:openai:seat-c',
  )
  // Without the option the fallback is unchanged.
  expect(servedBy(primary([inactiveA, seatB]))).toBe('chatgpt:openai:seat-b')
})
