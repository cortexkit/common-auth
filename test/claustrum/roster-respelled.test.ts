// A vault can start to spell an existing login's account differently: a person
// id that gains its organization. `sameAccount` lets the roster keep the
// account's row and its decline through that change, in either direction.
import { expect, test } from 'bun:test'
import {
  acceptAccount,
  type DeclinedAccount,
  declineAccount,
  isDeclined,
  type ProjectionOptions,
  projectVaultRoster,
  type VaultCredential,
  type VaultInventory,
  type VaultRosterFile,
  vaultRouteId,
} from '../../src/claustrum/index.ts'
import type { QuotaMap } from '../../src/quota/index.ts'
import exactProjections from './fixtures/projection-exact.json'
import { projectScenarios } from './fixtures/projection-scenarios.ts'

const SHORT = 'person-1'
const ORG_1 = 'person-1:org-1'
const ORG_2 = 'person-1:org-2'
const QUOTA = { fiveHour: { usedPercent: 40 } } as unknown as QuotaMap

/** One person; an id without an organization matches any of the person's. */
const sameAccount = (recorded: string, listed: string) => {
  if (recorded === listed) throw new Error('called for equal identities')
  const [person, organization] = recorded.split(':')
  const [otherPerson, otherOrganization] = listed.split(':')
  return person === otherPerson && (!organization || !otherOrganization)
}

const id = (name: string) => `oauth:test:${name}`
const login = (
  name: string,
  accountIdentity?: string,
  personId?: string,
): VaultCredential => ({
  credentialId: id(name),
  credentialType: 'oauth',
  state: 'active',
  ...(accountIdentity !== undefined && { accountIdentity }),
  ...(personId !== undefined && { personId }),
})
const list = (
  credentials: readonly VaultCredential[],
  rejected: readonly string[] = [],
): VaultInventory => ({
  view: 'v',
  credentials,
  skipped: rejected.map((name) => ({
    credentialId: id(name),
    reason: 'empty state',
  })),
})
const project = (
  previous: VaultRosterFile | undefined,
  credentials: readonly VaultCredential[],
  options: ProjectionOptions & { rejected?: readonly string[] } = {},
) => {
  const { rejected, ...projection } = options
  return projectVaultRoster(previous, list(credentials, rejected), {
    now: 2,
    sameAccount,
    ...projection,
  })
}
/** A first roster at time 1 whose rows all have a quota. */
const before = (
  credentials: readonly VaultCredential[],
  options: ProjectionOptions = {},
): VaultRosterFile => {
  const roster = projectVaultRoster(undefined, list(credentials), {
    now: 1,
    ...options,
  })
  return {
    ...roster,
    rows: roster.rows.map((row) => ({ ...row, quota: QUOTA })),
  }
}
const rowOf = (roster: VaultRosterFile, name: string) => {
  const row = roster.rows.find(
    (entry) =>
      entry.credentialId === id(name) || entry.aliases?.includes(id(name)),
  )
  if (!row) throw new Error(`no row holds ${name}`)
  return row
}
const enabled = (roster: VaultRosterFile, ...names: string[]) =>
  names.map((name) => rowOf(roster, name).enabled)
/** What `declineVaultRoute` and `acceptVaultRoute` write for a row. */
const switchOff = (roster: VaultRosterFile, name: string): VaultRosterFile => {
  const row = rowOf(roster, name)
  return {
    ...roster,
    declined: declineAccount(
      roster.declined,
      row.credentialId,
      row.accountIdentity,
      row.personId,
    ),
    rows: roster.rows.map((entry) =>
      entry === row ? { ...entry, enabled: false } : entry,
    ),
  }
}
const switchOn = (roster: VaultRosterFile, name: string): VaultRosterFile => {
  const row = rowOf(roster, name)
  return {
    ...roster,
    declined: acceptAccount(
      roster.declined,
      [row.credentialId, ...(row.aliases ?? [])],
      row.accountIdentity,
      row.personId,
    ),
    rows: roster.rows.map((entry) =>
      entry === row ? { ...entry, enabled: true } : entry,
    ),
  }
}
const declined = (name: string, accountIdentity: string): DeclinedAccount => ({
  credentialId: id(name),
  accountIdentity,
})

for (const [label, from, to] of [
  ['gains its organization', SHORT, ORG_1],
  ['loses its organization again', ORG_1, SHORT],
] as const)
  test(`a login whose identity ${label} keeps route, position, time added and quota`, () => {
    const previous = before([
      login('a', 'other-1'),
      login('b', from),
      login('c', 'other-2'),
    ])
    const next = project(previous, [
      login('a', 'other-1'),
      login('b', to),
      login('c', 'other-2'),
    ])
    expect(next.rows).toEqual(
      previous.rows.map((row) =>
        row.credentialId === id('b') ? { ...row, accountIdentity: to } : row,
      ),
    )
  })

test('a person with two organizations keeps the row only for the login that had it', () => {
  // The row's own credential decides, whichever of the two is listed or
  // sorted first.
  for (const [kept, added] of [
    ['a', 'b'],
    ['b', 'a'],
  ] as const) {
    const previous = before([login(kept, SHORT)])
    const listed = [login(kept, ORG_1), login(added, ORG_2)]
    for (const credentials of [listed, listed.toReversed()]) {
      const next = project(previous, credentials)
      expect(rowOf(next, kept)).toEqual({
        ...previous.rows[0]!,
        accountIdentity: ORG_1,
      })
      expect(rowOf(next, added)).toMatchObject({
        routeId: vaultRouteId(id(added), ORG_2),
        accountIdentity: ORG_2,
        addedAt: 2,
      })
      expect(rowOf(next, added).quota).toBeUndefined()
    }
  }
})

test('the row goes to the group of its own credential before the group of an alias', () => {
  const previous = before([login('a', SHORT), login('b', SHORT)])
  const row = {
    ...previous.rows[0]!,
    credentialId: id('b'),
    aliases: [id('a')],
  }
  const next = project({ ...previous, rows: [row] }, [
    login('a', ORG_1),
    login('b', ORG_2),
  ])
  expect(rowOf(next, 'b').routeId).toBe(row.routeId)
  expect(rowOf(next, 'a').routeId).not.toBe(row.routeId)
  // Only the alias is left: its group still holds a login of the account.
  const alias = project({ ...previous, rows: [row] }, [login('a', ORG_1)])
  expect(rowOf(alias, 'a')).toMatchObject({
    routeId: row.routeId,
    quota: QUOTA,
  })
})

test('a new sign-in under the other spelling keeps the old route without its quota', () => {
  const previous = before([login('old', SHORT)])
  const next = project(previous, [login('new', ORG_1)])
  expect(next.rows).toHaveLength(1)
  expect(next.rows[0]).toMatchObject({
    routeId: previous.rows[0]!.routeId,
    credentialId: id('new'),
    accountIdentity: ORG_1,
    addedAt: 1,
  })
  expect(next.rows[0]?.quota).toBeUndefined()
})

test('a new sign-in does not take over a row whose own login is only unreadable', () => {
  const previous = switchOff(before([login('old', SHORT)]), 'old')
  const next = project(previous, [login('new', ORG_2)], { rejected: ['old'] })
  expect(rowOf(next, 'old')).toMatchObject({
    credentialId: id('old'),
    routeId: previous.rows[0]!.routeId,
    stale: true,
  })
  expect(rowOf(next, 'old').aliases).toBeUndefined()
  expect(rowOf(next, 'new').routeId).toBe(vaultRouteId(id('new'), ORG_2))
  // Which organization was switched off isn't known yet, so both stay off.
  expect(enabled(next, 'old', 'new')).toEqual([false, false])
})

test('new sign-ins that could each continue an old row, or continue two, keep none', () => {
  const one = before([login('old', SHORT)])
  const two = project(one, [login('new-1', ORG_1), login('new-2', ORG_2)])
  expect(two.rows.map((row) => row.addedAt)).toEqual([2, 2])
  expect(two.rows.map((row) => row.routeId)).not.toContain(one.rows[0]!.routeId)

  const orgs = before([login('old-1', ORG_1), login('old-2', ORG_2)])
  const back = project(orgs, [login('new', SHORT)])
  expect(back.rows).toHaveLength(1)
  expect(back.rows[0]?.addedAt).toBe(2)
})

test('a new row never takes the route id that a respelled row was created with', () => {
  const previous = project(before([login('a', SHORT)]), [
    login('a', ORG_1),
    login('b', ORG_1),
  ])
  // Now `a` is signed in under the short spelling again and `b` is not.
  const next = project(
    { ...previous, rows: [{ ...previous.rows[0]!, aliases: [id('b')] }] },
    [login('a', SHORT), login('b', ORG_1)],
  )
  expect(new Set(next.rows.map((row) => row.routeId)).size).toBe(2)
})

test('without a hook every projection is what it was before the hook existed', () => {
  // The fixture was written by the version that only compared exactly.
  expect(projectScenarios(projectVaultRoster)).toEqual(exactProjections)
})

test('a hook that matches nothing, or throws, changes no projection', () => {
  expect(
    projectScenarios(projectVaultRoster, { sameAccount: () => false }),
  ).toEqual(exactProjections)
  expect(
    projectScenarios(projectVaultRoster, {
      sameAccount: () => {
        throw new Error('plugin failure')
      },
    }),
  ).toEqual(exactProjections)
})

test('the hook sees only known, unequal identities, the recorded one first', () => {
  const calls: Array<[string, string]> = []
  const previous = switchOff(
    before([login('a', SHORT), login('b', 'same'), login('c')]),
    'a',
  )
  project(previous, [login('a', ORG_1), login('b', 'same'), login('c')], {
    sameAccount: (recorded, listed) => {
      calls.push([recorded, listed])
      return sameAccount(recorded, listed)
    },
  })
  expect(calls).toContainEqual([SHORT, ORG_1])
  for (const [recorded, listed] of calls) {
    expect([SHORT, 'same']).toContain(recorded)
    expect([ORG_1, 'same']).toContain(listed)
    expect(recorded).not.toBe(listed)
  }
})

test('a switched-off login stays off when its identity changes, in both directions', () => {
  const off = switchOff(before([login('a', SHORT)]), 'a')
  const stamped = project(off, [login('a', ORG_1)])
  expect(enabled(stamped, 'a')).toEqual([false])
  expect(stamped.declined).toEqual([declined('a', ORG_1)])
  // Exact checks elsewhere now find it under the new identity.
  expect(isDeclined(stamped.declined, id('any'), ORG_1)).toBe(true)

  const back = project(stamped, [login('a', SHORT)])
  expect(enabled(back, 'a')).toEqual([false])
  expect(back.declined).toEqual([declined('a', SHORT)])
})

test('a switched-off login stays off when it was missing while its identity changed', () => {
  const off = switchOff(before([login('a', SHORT), login('z', 'other')]), 'a')
  const missing = project(off, [login('z', 'other')])
  expect(missing.rows).toHaveLength(1)
  expect(missing.declined).toEqual(off.declined)
  // Returned under the old credential id, or signed in again under a new one.
  for (const name of ['a', 'b']) {
    const back = project(missing, [login(name, ORG_1), login('z', 'other')])
    expect(enabled(back, name, 'z')).toEqual([false, true])
    expect(back.declined).toEqual([declined(name, ORG_1)])
  }
})

test('a switched-off account stays off when only one of its two logins has changed', () => {
  const off = switchOff(before([login('a', SHORT), login('b', SHORT)]), 'a')
  for (const [changed, unchanged] of [
    ['a', 'b'],
    ['b', 'a'],
  ] as const) {
    const half = project(off, [login(changed, ORG_1), login(unchanged, SHORT)])
    expect(enabled(half, 'a', 'b')).toEqual([false, false])
    expect(half.declined).toEqual([
      declined(unchanged, SHORT),
      declined(changed, ORG_1),
    ])
    const done = project(half, [login('a', ORG_1), login('b', ORG_1)])
    expect(enabled(done, 'a', 'b')).toEqual([false, false])
    expect(isDeclined(done.declined, id('any'), SHORT)).toBe(false)
  }
})

test('a switched-off login does not switch off another organization of its person', () => {
  const off = switchOff(before([login('a', SHORT)]), 'a')
  for (const credentials of [
    [login('a', ORG_1), login('b', ORG_2)],
    [login('b', ORG_2), login('a', ORG_1)],
  ]) {
    const next = project(off, credentials)
    expect(enabled(next, 'a', 'b')).toEqual([false, true])
  }
  // Nor when the other organization is signed in beside the old spelling.
  const beside = project(off, [login('a', SHORT), login('b', ORG_2)])
  expect(enabled(beside, 'a', 'b')).toEqual([false, true])
})

test('switching one organization on leaves the other one off', () => {
  const both = switchOff(
    switchOff(before([login('a', ORG_1), login('b', ORG_2)]), 'a'),
    'b',
  )
  const on = switchOn(both, 'a')
  const next = project(on, [login('a', ORG_1), login('b', ORG_2)])
  expect(enabled(next, 'a', 'b')).toEqual([true, false])
})

test('a new sign-in that keeps the old route also keeps its decline', () => {
  const off = switchOff(before([login('old', SHORT)]), 'old')
  const next = project(off, [login('new', ORG_1)])
  expect(enabled(next, 'new')).toEqual([false])
  expect(next.declined).toEqual([declined('new', ORG_1)])
})

test('removing a switched-off login leaves the other organization on, on every later list', () => {
  const off = switchOff(before([login('a', SHORT), login('c', ORG_2)]), 'a')
  let roster = off
  for (let poll = 0; poll < 3; poll++) {
    roster = project(roster, [login('c', ORG_2)])
    expect(enabled(roster, 'c')).toEqual([true])
    expect(roster.declined).toEqual(off.declined)
  }
})

test('two new sign-ins that may each be the switched-off account are off from the first list', () => {
  let roster = switchOff(before([login('old', SHORT)]), 'old')
  for (let poll = 0; poll < 3; poll++) {
    roster = project(roster, [login('b', ORG_1), login('c', ORG_2)])
    expect(enabled(roster, 'b', 'c')).toEqual([false, false])
  }
  roster = project(switchOn(roster, 'b'), [
    login('b', ORG_1),
    login('c', ORG_2),
  ])
  expect(enabled(roster, 'b', 'c')).toEqual([true, false])
})

test('an unreadable member of a switched-off account stays covered without undoing a later switch-on', () => {
  const off = switchOff(before([login('a', SHORT), login('b', SHORT)]), 'a')
  const options = { rejected: ['b'] }
  let roster = project(off, [login('a', ORG_1)], options)
  expect(enabled(roster, 'a')).toEqual([false])
  expect(roster.declined).toEqual([declined('b', SHORT), declined('a', ORG_1)])

  roster = switchOn(roster, 'a')
  for (let poll = 0; poll < 3; poll++) {
    roster = project(roster, [login('a', ORG_1)], options)
    expect(enabled(roster, 'a')).toEqual([true])
    expect(roster.declined).toEqual([declined('b', SHORT)])
  }
  // The unreadable login turns out to be another organization.
  roster = project(roster, [login('a', ORG_1), login('b', ORG_2)])
  expect(enabled(roster, 'a', 'b')).toEqual([true, false])
  expect(roster.declined).toEqual([declined('b', ORG_2)])
})

test('a roster an exact-only version already changed is repaired once', () => {
  // Without the hook the changed login got a new, enabled row and the decline
  // was left behind under the old spelling.
  const off = switchOff(before([login('a', SHORT)]), 'a')
  const old = project(off, [login('a', ORG_1), login('b', ORG_2)], {
    sameAccount: undefined,
  })
  expect(enabled(old, 'a', 'b')).toEqual([true, true])
  expect(old.declined).toEqual([declined('a', SHORT)])

  const credentials = [login('a', ORG_1), login('b', ORG_2)]
  const repaired = project(old, credentials)
  // Only the login the decline names; `b` is a different login of the person.
  expect(enabled(repaired, 'a', 'b')).toEqual([false, true])
  expect(repaired.declined).toEqual([declined('a', ORG_1)])

  let on = switchOn(repaired, 'a')
  for (let poll = 0; poll < 2; poll++) {
    on = project(on, credentials)
    expect(enabled(on, 'a', 'b')).toEqual([true, true])
  }
})

test('other organizations with their own rows keep their state when none holds the declined login', () => {
  const off = switchOff(before([login('old', SHORT)]), 'old')
  const exact = { sameAccount: undefined }
  const credentials = [login('a', ORG_1), login('b', ORG_2)]
  const old = project(off, credentials, exact)
  // The old row is gone from this roster; both organizations have their own.
  expect(old.rows).toHaveLength(2)
  expect(enabled(project(old, credentials), 'a', 'b')).toEqual([true, true])
})

test('a decline with no roster row moves to the identity the first list names', () => {
  const seed = { declined: [declined('a', SHORT)], order: [] }
  const roster = project(undefined, [login('a', ORG_1)], { seed })
  expect(enabled(roster, 'a')).toEqual([false])
  expect(roster.declined).toEqual([declined('a', ORG_1)])
})

const byPerson = { groupByPerson: true }

test('per person: each seat keeps its own row and never another person’s', () => {
  const previous = before(
    [login('a', SHORT, 'user-a'), login('b', SHORT, 'user-b')],
    byPerson,
  )
  const next = project(
    previous,
    [login('a', ORG_1, 'user-a'), login('b', ORG_1, 'user-b')],
    byPerson,
  )
  expect(next.rows).toEqual(
    previous.rows.map((row) => ({ ...row, accountIdentity: ORG_1 })),
  )

  // The credential of user-a's row now belongs to someone else.
  const alone = before([login('a', SHORT, 'user-a')], byPerson)
  const taken = project(alone, [login('a', ORG_1, 'user-c')], byPerson)
  expect(taken.rows[0]).toMatchObject({ personId: 'user-c', addedAt: 2 })
  expect(taken.rows[0]?.routeId).not.toBe(alone.rows[0]!.routeId)
  // Without per-person grouping the login alone decides.
  expect(project(alone, [login('a', ORG_1, 'user-c')]).rows[0]?.routeId).toBe(
    alone.rows[0]!.routeId,
  )
})

test('per person: a row that names no person goes to the seat of its credential', () => {
  const previous = before([login('a', SHORT), login('b', SHORT)], byPerson)
  const next = project(
    previous,
    [login('b', ORG_1, 'user-b'), login('a', ORG_1, 'user-a')],
    byPerson,
  )
  expect(rowOf(next, 'a').routeId).toBe(previous.rows[0]!.routeId)
  expect(rowOf(next, 'b').addedAt).toBe(2)
})

test('per person: only the switched-off seat stays off, also after its row was missing', () => {
  const seats = [login('a', SHORT, 'user-a'), login('b', SHORT, 'user-b')]
  const stamped = [login('a', ORG_1, 'user-a'), login('b', ORG_1, 'user-b')]
  const off = switchOff(before(seats, byPerson), 'a')
  const next = project(off, stamped, byPerson)
  expect(enabled(next, 'a', 'b')).toEqual([false, true])
  expect(next.declined).toEqual([
    { ...declined('a', ORG_1), personId: 'user-a' },
  ])

  // user-b's row under the old spelling must not hide that user-a's is gone.
  const missing = project(off, [login('b', SHORT, 'user-b')], byPerson)
  const back = project(missing, stamped, byPerson)
  expect(enabled(back, 'a', 'b')).toEqual([false, true])
  const on = project(switchOn(back, 'a'), stamped, byPerson)
  expect(enabled(on, 'a', 'b')).toEqual([true, true])
})

test('per person: a decline follows a login that waits for its person', () => {
  const off = switchOff(before([login('a', SHORT)], byPerson), 'a')
  const next = project(
    off,
    [
      login('a', ORG_1),
      login('b', ORG_1, 'user-b'),
      login('c', ORG_1, 'user-c'),
    ],
    byPerson,
  )
  expect(next.heldUntilPersonKnown).toEqual([id('a')])
  // The decline named no person, so it covers every seat of the account.
  expect(enabled(next, 'b', 'c')).toEqual([false, false])
  expect(isDeclined(next.declined, id('a'), ORG_1, 'user-a')).toBe(true)
})

test('vaultRouteId has the fixed format of a new row’s route id', () => {
  expect(vaultRouteId('oauth:anthropic:example', 'person-1')).toBe(
    'vault:oauth:anthropic:example~57496249fe',
  )
  expect(vaultRouteId('oauth:anthropic:example')).toBe(
    'vault:oauth:anthropic:example',
  )
  expect(vaultRouteId('key', undefined, 'pool-')).toBe('pool-key')
  const [row] = before([login('a', SHORT)]).rows
  expect(row?.routeId).toBe(vaultRouteId(id('a'), SHORT))
})

test('per person: seats that swap credentials keep separate route ids, also without a hook', () => {
  const previous = before([login('a', SHORT, 'user-b')], byPerson)
  const next = project(
    previous,
    [login('a', SHORT, 'user-a'), login('b', SHORT, 'user-b')],
    { ...byPerson, sameAccount: undefined },
  )
  const { routeId } = previous.rows[0]!
  expect(rowOf(next, 'b').routeId).toBe(routeId)
  expect(rowOf(next, 'a').routeId).toBe(`${routeId}~2`)
})

// The vault renames its records one at a time and sends a list after each, so
// every order of the changes is a sequence some process sees. A record may also
// be unreadable just before its own change, and the process may restart between
// two lists and read the roster from its file.
const orders = <T>(items: readonly T[]): T[][] =>
  items.length < 2
    ? [[...items]]
    : items.flatMap((item, index) =>
        orders(items.toSpliced(index, 1)).map((rest) => [item, ...rest]),
      )
const names = ['a', 'b', 'c']

for (const gains of [true, false])
  for (const unreadable of [false, true])
    test(`records that ${gains ? 'gain' : 'lose'} their organization one by one${unreadable ? ', each unreadable first,' : ''} keep the serving login's row and every on/off state`, () => {
      for (const organizations of [
        [ORG_1, ORG_1, ORG_1],
        [ORG_1, ORG_1, ORG_2],
        [ORG_1, ORG_2, ORG_1],
        [ORG_1, ORG_2, ORG_2],
        [ORG_2, ORG_1, 'person-1:org-3'],
      ])
        for (const off of [undefined, ...names])
          for (const order of orders([0, 1, 2])) {
            const label = JSON.stringify({ organizations, off, order })
            const identities = organizations.map((organization) =>
              gains ? SHORT : organization,
            )
            const listed = (skip?: number) =>
              names.flatMap((name, index) =>
                index === skip ? [] : [login(name, identities[index])],
              )
            let roster = before(listed())
            if (off) roster = switchOff(roster, off)
            const wasOn = enabled(roster, ...names)
            const step = (skip?: number) => {
              const previous: VaultRosterFile = JSON.parse(
                JSON.stringify(roster),
              )
              roster = project(previous, listed(skip), {
                rejected: skip === undefined ? [] : [names[skip]!],
              })
              const ids = roster.rows.map((row) => row.routeId)
              expect(new Set(ids).size, label).toBe(ids.length)
              for (const { credentialId, routeId } of previous.rows) {
                const row = rowOf(roster, credentialId.split(':')[2]!)
                // Two accounts can only join in one row, which is one of theirs.
                if (row.credentialId === credentialId)
                  expect(row.routeId, label).toBe(routeId)
                else
                  expect(
                    previous.rows.map((entry) => entry.routeId),
                    label,
                  ).toContain(row.routeId)
              }
              // An account that was on goes off only by joining one that is off.
              for (const [index, on] of enabled(roster, ...names).entries())
                if (gains || !wasOn[index])
                  expect(on, label).toBe(wasOn[index]!)
            }
            for (const changed of order) {
              if (unreadable) step(changed)
              identities[changed] = gains ? organizations[changed]! : SHORT
              step()
            }
          }
    })

test('from every mix of identities, any login that changes keeps its row and its on/off state', () => {
  const spellings = [SHORT, ORG_1, ORG_2]
  const accepted = (from: string, to: string) =>
    from === to || sameAccount(from, to)
  const mixes = spellings.flatMap((a) =>
    spellings.flatMap((b) => spellings.map((c) => [a, b, c])),
  )
  const walk = (roster: VaultRosterFile, now: string[], depth: number) => {
    if (depth === 0) return
    for (const changed of [0, 1, 2])
      for (const to of spellings) {
        const from = now[changed]!
        if (to === from || !accepted(from, to)) continue
        const identities = now.with(changed, to)
        const next = project(
          roster,
          names.map((name, index) => login(name, identities[index])),
        )
        const label = JSON.stringify({ rows: roster.rows, identities })
        expect(new Set(next.rows.map((row) => row.routeId)).size, label).toBe(
          next.rows.length,
        )
        for (const row of next.rows) {
          const members = [row.credentialId, ...(row.aliases ?? [])]
          // The first row whose own login is in this account.
          const continued = roster.rows.find(
            (entry) =>
              members.includes(entry.credentialId) &&
              accepted(entry.accountIdentity!, row.accountIdentity!),
          )
          if (continued) expect(row.routeId, label).toBe(continued.routeId)
          // Off exactly when one of its logins was off.
          expect(row.enabled, label).toBe(
            members.every((id) => rowOf(roster, id.split(':')[2]!).enabled),
          )
        }
        walk(next, identities, depth - 1)
        // The person may change their mind between two lists.
        for (const row of next.rows)
          walk(
            (row.enabled ? switchOff : switchOn)(
              next,
              row.credentialId.split(':')[2]!,
            ),
            identities,
            depth - 1,
          )
      }
  }
  for (const mix of mixes)
    for (const off of [undefined, ...names]) {
      const roster = before(names.map((name, index) => login(name, mix[index])))
      walk(off ? switchOff(roster, off) : roster, mix, 2)
    }
})
