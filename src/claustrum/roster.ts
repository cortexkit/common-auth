import { createHash } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { writeJsonAtomicTracked } from '../fs/atomic-write.js'
import { FileReadCache, LOCAL_FILE_RECHECK_MS } from '../fs/file-read-cache.js'
import {
  acquireRefreshFileLock,
  LockContentionError,
  LockOwnershipError,
  lockPathFor,
  PrivateFileError,
  withLock,
} from '../fs/index.js'
import { readPrivateText, windowsPrivateFiles } from '../fs/private-files.js'
import {
  decodeQuotaMap,
  isQuotaObservation,
  mergeQuotaObservation,
  type QuotaMap,
  type QuotaObservation,
} from '../quota/index.js'
import type { RoutingRow } from '../routing/index.js'
import {
  accountIdentityMatches,
  type SameAccount,
} from '../util/account-identity.js'
import type {
  ClaustrumScopedAttempt,
  ClaustrumScopedCustody,
  SkippedVaultReason,
  SkippedVaultRecord,
  VaultCredential,
  VaultCredentialType,
  VaultInventory,
} from './custody.js'
import { ClaustrumConsumerError } from './errors.js'
import {
  acceptAccount,
  type DeclinedAccount,
  declineAccount,
  isDeclined,
} from './interlock.js'
import {
  enqueueVaultQuota,
  hasPendingVaultQuota,
  pendingVaultQuota,
  type VaultQuotaPublication,
} from './quota-writer.js'

export { drainVaultQuota } from './quota-writer.js'

/**
 * One vault account as the pool sees it. It carries no bearer material: the
 * access token is fetched from the vault for every send. Several vault
 * records logged into the same provider account collapse into one row, so
 * duplicate logins never count as extra quota.
 */
export interface VaultRosterRow {
  routeId: string
  credentialId: string
  credentialType: VaultCredentialType
  accountIdentity?: string
  /**
   * The person whose seat this row is, written only under per-person grouping
   * (`ProjectionOptions.groupByPerson`) when the row's members name exactly
   * one person. Several rows can then share one `accountIdentity`.
   */
  personId?: string
  /** Other credential ids logged into the same provider account. */
  aliases?: string[]
  state: string
  label: string
  email?: string
  orgName?: string
  enabled: boolean
  addedAt: number
  quota?: QuotaMap
  /**
   * The vault listed this record in a form this consumer could not use, so the
   * row is the last good projection kept as it was rather than dropped.
   */
  stale?: true
  /**
   * The vault's latest list named no account for `credentialId`, so
   * `accountIdentity` is the last account that credential was known to log
   * into, kept until the vault names one again. It proves neither that the
   * credential still logs into that account nor that it changed accounts.
   */
  unclaimed?: true
}

export interface VaultRosterFile {
  version: 1
  view?: string
  /** Memory only: routing loaded from disk before this process listed. */
  saved?: true
  /**
   * False when the vault's reply carried records this consumer could not use.
   * An incomplete reply never removes an account it may still hold: every
   * previous member it does not account for is kept.
   */
  complete: boolean
  /** The unusable records of an incomplete reply: a safe id and a fixed reason. */
  rejected?: SkippedVaultRecord[]
  /**
   * Per-person grouping only: credential ids, sorted, of sign-ins listed in an
   * account that holds two or more known people while the vault has not yet
   * named their own person. Each could be any of those seats, so it joins no
   * row and never routes; it joins its person's row on the first projection
   * after the vault names that person. A plugin can show these as waiting for
   * the vault to identify the sign-in.
   */
  heldUntilPersonKnown?: string[]
  /** Opaque limits data; roster-only writers preserve even newer schemas. */
  limits?: unknown
  rows: VaultRosterRow[]
  declined: DeclinedAccount[]
}

/** How a vault credential is presented in the pool. */
export type AccountMapper = (credential: VaultCredential) => { label?: string }

export interface ProjectionOptions {
  /** Ids already used by local rows; a vault route never takes one. */
  reservedRouteIds?: ReadonlySet<string>
  /** Prefix for vault route ids, so they read differently from local ids. */
  routePrefix?: string
  mapAccount?: AccountMapper
  now?: number
  /**
   * Preferences carried over from another roster file, used only when there
   * is no previous roster: its declines become this roster's declines, and
   * its account order sorts the rows this inventory produces. No row of the
   * seed is ever projected, so a seed cannot make an account routable.
   */
  seed?: VaultRosterSeed
  /**
   * Split one provider account into one row per person signed in to it (two
   * seats of one ChatGPT Business workspace). Off by default, and then the
   * projection is exactly as without it. See `projectVaultRoster`.
   */
  groupByPerson?: boolean
  /**
   * Whether two unequal account identities name one account, called as
   * `(recorded, listed)`. A vault can start to spell an existing login's
   * identity differently (a person id that gains its organization). With this
   * hook such an account keeps its previous row and its decline; without it
   * only equal identities match and the projection is exactly as before. A
   * hook that throws means the two are different accounts. See
   * `projectVaultRoster`.
   */
  sameAccount?: SameAccount
}

/** The preferences one roster file can pass to a first projection elsewhere. */
export interface VaultRosterSeed {
  readonly declined: readonly DeclinedAccount[]
  /** Accounts in the seed roster's order, matched by account, then by id. */
  readonly order: readonly {
    readonly credentialId: string
    readonly accountIdentity?: string
  }[]
}

/** Declines and account order of `roster`, and nothing else of it. */
export function vaultRosterSeed(roster: VaultRosterFile): VaultRosterSeed {
  return {
    declined: roster.declined.map((entry) => ({ ...entry })),
    order: roster.rows.flatMap((row) =>
      memberIds(row).map((credentialId) => ({
        credentialId,
        ...(row.accountIdentity !== undefined && {
          accountIdentity: row.accountIdentity,
        }),
      })),
    ),
  }
}

/** Where a projected row falls in the seed's order; unknown rows go last. */
function seedIndex(seed: VaultRosterSeed, row: VaultRosterRow): number {
  const ids = memberIds(row)
  const byAccount =
    row.accountIdentity === undefined
      ? -1
      : seed.order.findIndex(
          (entry) => entry.accountIdentity === row.accountIdentity,
        )
  const index =
    byAccount >= 0
      ? byAccount
      : seed.order.findIndex((entry) => ids.includes(entry.credentialId))
  return index >= 0 ? index : Infinity
}

export const DEFAULT_ROUTE_PREFIX = 'vault:'

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

/**
 * The route id `projectVaultRoster` gives a new row of this credential and
 * account. A row may carry another id: one kept from before its identity or
 * credential changed, or one with a suffix because this id was taken. So use
 * it only to look up what was saved under an earlier route id, never to find
 * a row; a row's own `routeId` is the only valid way to address it.
 */
export function vaultRouteId(
  credentialId: string,
  accountIdentity?: string,
  routePrefix: string = DEFAULT_ROUTE_PREFIX,
): string {
  const account =
    accountIdentity === undefined
      ? ''
      : `~${hash(accountIdentity).slice(0, 10)}`
  return `${routePrefix}${credentialId}${account}`
}

function defaultLabel(credential: VaultCredential): string {
  // `oauth:<provider>:<label>` is the vault's conventional spelling; use the
  // trailing label when present and fall back to the account's email.
  const parts = credential.credentialId.split(':')
  const label = parts.length >= 3 ? parts.slice(2).join(':').trim() : undefined
  return label || credential.email || credential.credentialId
}

/** A listed credential with the account it is grouped under. */
interface Member {
  credential: VaultCredential
  /** The claimed account, or for an unclaimed record its last known one. */
  identity?: string
  /** Whether this reply itself claims `identity`. */
  claimed: boolean
}

function groupKey(member: Member): string {
  return member.identity !== undefined
    ? `identity:${member.identity}`
    : `credential:${member.credential.credentialId}`
}

/**
 * The key of one person's group inside an account group. It never takes the
 * `identity:` or `credential:` form, and the JSON array keeps the person id
 * apart from the account key, so no person id can spell another group's key.
 */
function personGroupKey(accountKey: string, personId: string): string {
  return `person:${JSON.stringify([accountKey, personId])}`
}

/**
 * Per-person grouping. An account group whose members name two or more
 * distinct people becomes one group per person; a member that names no person
 * could be any of them, so it is held out of every group. An account group
 * naming exactly one person keeps its members that name none, as before, and
 * records that person. Returns each grouped person by group key, and the held
 * credential ids.
 */
function splitByPerson(groups: Map<string, Member[]>): {
  persons: Map<string, string>
  held: string[]
} {
  const persons = new Map<string, string>()
  const held: string[] = []
  for (const [key, group] of [...groups]) {
    // A record with no account at all has nothing to share with a seat.
    if (group[0]?.identity === undefined) continue
    const people = new Set(
      group.flatMap((member) =>
        member.credential.personId === undefined
          ? []
          : [member.credential.personId],
      ),
    )
    const [only] = people
    if (people.size === 1 && only !== undefined) persons.set(key, only)
    if (people.size < 2) continue
    groups.delete(key)
    for (const member of group) {
      const person = member.credential.personId
      if (person === undefined) {
        held.push(member.credential.credentialId)
        continue
      }
      const personKey = personGroupKey(key, person)
      const personGroup = groups.get(personKey) ?? []
      personGroup.push(member)
      groups.set(personKey, personGroup)
      persons.set(personKey, person)
    }
  }
  return {
    persons,
    held: held.sort((left, right) => left.localeCompare(right)),
  }
}

function memberIds(row: VaultRosterRow): string[] {
  return [row.credentialId, ...(row.aliases ?? [])]
}

/** Credentials projected into one row, sorted by credential id. */
interface Group {
  key: string
  ordered: readonly Member[]
}

/** Whether two known, unequal identities are the same account; never throws. */
type AlsoSame = (recorded: string, listed: string) => boolean

function alsoSame(sameAccount: SameAccount): AlsoSame {
  return (recorded, listed) => {
    if (recorded === listed) return false
    try {
      return accountIdentityMatches(recorded, listed, sameAccount)
    } catch {
      // A failing plugin comparison proves no match.
      return false
    }
  }
}

interface PreviousRowAssignment {
  /** The previous row each group keeps, by group key. */
  assigned: Map<string, VaultRosterRow>
  /** Groups that keep a row although they share no credential with it. */
  newSignIns: Set<string>
}

/**
 * Which previous row each group keeps (its route id and position). Each group
 * lists the rows it may keep, best first; every group's first choice is
 * settled before any group's second, so a group never loses its own row to
 * another group's weaker claim (one listed earlier that only shares an alias
 * with it). Used for per-person grouping, for `sameAccount`, or for both.
 *
 * The order is: once `also` accepts a changed identity, a row whose own
 * credential is in the group; then a row with the group's own identity, then a row whose
 * identity `also` accepts and whose alias is in the group, then a row without an
 * identity. The credential comes before an equal identity because a vault can
 * rename an account's records one by one: the list in between still has the
 * old identity on an alias, and the row belongs to the login that serves it. Last, a group and a row that only
 * `also` connects belong together when each is the other's only candidate and
 * the row's login is really gone: it was replaced, and the vault spells the
 * account differently.
 *
 * Under per-person grouping a group with a person never keeps a row of another
 * person, and `also` never gives a group a row that names a person the group
 * does not.
 */
function assignPreviousRows(
  previousRows: readonly VaultRosterRow[],
  groups: readonly Group[],
  persons: ReadonlyMap<string, string>,
  byPerson: boolean,
  also: AlsoSame | undefined,
  unaccounted: (id: string) => boolean,
): PreviousRowAssignment {
  const never = () => false
  const plans = groups.map(({ key, ordered }) => {
    const identity = ordered[0]?.identity
    const person = persons.get(key)
    const members = new Set(
      ordered.map((entry) => entry.credential.credentialId),
    )
    const hasMember = (row: VaultRosterRow) =>
      memberIds(row).some((id) => members.has(id))
    const anonymous = (row: VaultRosterRow) =>
      row.accountIdentity === undefined && hasMember(row)
    const exact = (row: VaultRosterRow) =>
      identity !== undefined && row.accountIdentity === identity
    const own = (row: VaultRosterRow) => exact(row) && row.personId === person
    const shared = (row: VaultRosterRow) =>
      exact(row) && row.personId === undefined
    const samePerson = (row: VaultRosterRow) =>
      !byPerson || row.personId === undefined || row.personId === person
    const respelled = (row: VaultRosterRow) =>
      also !== undefined &&
      identity !== undefined &&
      row.accountIdentity !== undefined &&
      samePerson(row) &&
      also(row.accountIdentity, identity)
    const exactChoices: Array<(row: VaultRosterRow) => boolean> =
      identity === undefined
        ? []
        : person === undefined
          ? [(row) => exact(row) && hasMember(row), exact]
          : [
              (row) => own(row) && hasMember(row),
              own,
              // The account's row from before it split: the seat whose
              // credential served it keeps it before one that was an alias.
              (row) => shared(row) && members.has(row.credentialId),
              (row) => shared(row) && hasMember(row),
              shared,
            ]
    // Two rows can join in one account when a single record changes. Both then
    // serve a login of this group, and the one listed first stays, whichever
    // of them recorded the other spelling.
    const serving = (row: VaultRosterRow) =>
      members.has(row.credentialId) &&
      (respelled(row) || (exact(row) && samePerson(row)))
    const renamed = previousRows.some(
      (row) => members.has(row.credentialId) && respelled(row),
    )
    // Under per-person grouping the least known group takes an anonymous row
    // first; without it the groups' own order decides.
    const anonymousRank =
      !byPerson || identity === undefined ? 0 : person === undefined ? 1 : 2
    const choices = [
      renamed ? serving : never,
      ...exactChoices,
      ...Array.from({ length: 5 - exactChoices.length }, () => never),
      (row: VaultRosterRow) => hasMember(row) && respelled(row),
      ...Array.from({ length: anonymousRank }, () => never),
      anonymous,
    ]
    return { key, members, choices, respelled }
  })
  const assigned = new Map<string, VaultRosterRow>()
  const kept = new Set<VaultRosterRow>()
  const depth = Math.max(0, ...plans.map((plan) => plan.choices.length))
  for (let level = 0; level < depth; level++)
    for (const { key, choices } of plans) {
      const choice = choices[level]
      if (!choice || assigned.has(key)) continue
      const row = previousRows.find(
        (entry) => !kept.has(entry) && choice(entry),
      )
      if (!row) continue
      assigned.set(key, row)
      kept.add(row)
    }

  const newSignIns = new Set<string>()
  if (!also) return { assigned, newSignIns }
  // Collect every pair before assigning any: an assignment made on the way
  // would make an ambiguous pair look like the only one left.
  //
  // A login that a row already had is no new sign-in, and a row with a login in
  // this list was not replaced by one: both only lost their row to another
  // login when accounts split or joined.
  const known = new Set(previousRows.flatMap(memberIds))
  const listed = new Set(
    groups.flatMap(({ ordered }) =>
      ordered.map((entry) => entry.credential.credentialId),
    ),
  )
  const pairs = plans
    .filter(
      ({ key, members }) =>
        !assigned.has(key) && ![...members].some((id) => known.has(id)),
    )
    .flatMap(({ key, respelled }) =>
      previousRows
        .filter(
          (row) =>
            !kept.has(row) &&
            respelled(row) &&
            !memberIds(row).some((id) => listed.has(id)),
        )
        .map((row) => ({ key, row })),
    )
  for (const { key, row } of pairs) {
    if (pairs.filter((pair) => pair.key === key || pair.row === row).length > 1)
      continue
    // A login of this row is only unreadable in this list, so the sign-in did
    // not replace it. It may be another organization's.
    if (memberIds(row).some(unaccounted)) continue
    assigned.set(key, row)
    newSignIns.add(key)
  }
  return { assigned, newSignIns }
}

/** A listed group with a known account, as a decline can apply to it. */
interface DeclineTarget {
  identity: string
  person?: string
  /**
   * The group's listed credentials, plus the credentials of the same account
   * that wait for their person: each of those could belong to this group.
   */
  members: ReadonlySet<string>
  representativeId: string
  /** The previous row this group keeps. */
  kept?: VaultRosterRow
}

/**
 * Move each decline to the identity the vault now lists for its account, so
 * every later check of a decline can compare identities exactly.
 *
 * A decline for identity `x` covers another listed identity only when `also`
 * accepts the two and the previous roster ties them together: the group holds
 * a credential of the row that had `x`, or keeps that row. Without such a tie,
 * one organization of a person would switch off another one that is signed in
 * beside it. When `x` left the list without a tie, or had no row to begin
 * with, a group new to this roster is covered, because it may be the declined
 * account signed in again.
 *
 * A group that already has a row under its own identity is normally left as it
 * is: the user has seen that row and decided about it. The exception, once
 * `x` is gone, is a group that holds the credential the decline itself names.
 * That is the declined login: a library version that compared identities
 * exactly gave it a new, enabled row when the vault changed its identity, and
 * left the decline behind. A group without that credential is a different
 * login of the person and keeps its state. The decline moves with this step,
 * so switching the account on afterwards lasts.
 *
 * A decline that moved also stays for each member a rejected record may stand
 * for, since that record can come back under yet another identity. It then
 * names that member instead of the credential that moved; otherwise the rule
 * above would switch the moved account off again on every list.
 */
function moveDeclines(
  entries: readonly DeclinedAccount[],
  previousRows: readonly VaultRosterRow[],
  targets: readonly DeclineTarget[],
  held: readonly { credentialId: string; identity?: string }[],
  byPerson: boolean,
  also: AlsoSame,
  unaccounted: (id: string) => boolean,
): DeclinedAccount[] {
  const moved = entries.flatMap((entry) => {
    const { accountIdentity: declinedId, personId } = entry
    if (declinedId === undefined) return [entry]
    // The seats this decline applies to: an unknown person could be any.
    const applies = (person: string | undefined) =>
      !byPerson ||
      person === undefined ||
      personId === undefined ||
      person === personId
    const matching = targets.filter(
      (target) => applies(target.person) && also(declinedId, target.identity),
    )
    if (matching.length === 0) return [entry]
    const rows = previousRows.filter(
      (row) => row.accountIdentity === declinedId && applies(row.personId),
    )
    const rowIds = rows.flatMap(memberIds)
    // A credential still listed under the declined identity itself.
    const unchangedId =
      targets.find(
        (target) => target.identity === declinedId && applies(target.person),
      )?.representativeId ??
      held.find((record) => record.identity === declinedId)?.credentialId
    let covered = matching.filter(
      (target) =>
        (target.kept !== undefined && rows.includes(target.kept)) ||
        rowIds.some((id) => target.members.has(id)),
    )
    // Decide at once what the next list would decide without the row, so the
    // answer does not depend on which list it is asked for.
    if (
      rows.length === 0 ||
      (covered.length === 0 && unchangedId === undefined)
    )
      covered = matching.filter(
        (target) =>
          target.kept?.accountIdentity !== target.identity ||
          target.members.has(entry.credentialId),
      )
    if (covered.length === 0) return [entry]
    const hasMoved = covered.some((target) =>
      target.members.has(entry.credentialId),
    )
    // While the declined identity itself is still listed, one decline stays for
    // it, again naming a credential that has not moved.
    const staying =
      unchangedId !== undefined
        ? [hasMoved ? unchangedId : entry.credentialId]
        : [...new Set([entry.credentialId, ...rowIds])].filter(unaccounted)
    return [
      ...staying.map((credentialId) => ({ ...entry, credentialId })),
      ...covered.map((target) => ({
        ...entry,
        credentialId: target.members.has(entry.credentialId)
          ? entry.credentialId
          : target.representativeId,
        accountIdentity: target.identity,
      })),
    ]
  })
  if (moved.every((entry, index) => entry === entries[index]))
    return [...entries]
  return moved.filter(
    (entry, index) =>
      moved.findIndex(
        (other) =>
          other.credentialId === entry.credentialId &&
          other.accountIdentity === entry.accountIdentity &&
          other.personId === entry.personId,
      ) === index,
  )
}

/**
 * Project the vault's list onto the previous roster. Pure: callers serialize
 * discovery and commit. Route ids, quota and the time an account was added
 * survive for the same account; a credential that now logs into a different
 * known account gets a new route id and no inherited quota.
 *
 * A record listed without an identity keeps the last account it was known to
 * log into (the row is marked `unclaimed`). Dropping that binding would let a
 * later different account look like an identity learned for the first time
 * and inherit the first account's route and quota.
 *
 * A reply with unusable records is incomplete: a previous member it does not
 * account for (its record was rejected, or a rejected record has no usable id
 * and could be any of them) is kept, as an alias of its live account or as a
 * `stale` row. A missing account is removed only when none of its members
 * could be one of the rejected records.
 *
 * With `groupByPerson`, an account whose listed records name two or more
 * distinct people (seats of one ChatGPT Business workspace) projects one row
 * per person, each carrying `personId`. A record of that account that names
 * no person is held: it joins no row, never routes, and is listed in
 * `heldUntilPersonKnown` until the vault names its person. An account naming
 * at most one person groups exactly as without the option (its row carries
 * that one person, if any). A person's row keeps the previous row of the same
 * person, else a previous row of that account that named no person, and never
 * another person's row. Served-identity checks still compare the account.
 *
 * With `sameAccount`, an account whose listed identity is only another
 * spelling of a previous row's keeps that row: route id, position, the time it
 * was added and, when a credential of the row is still in the account, its
 * quota. The row then records the listed identity. A sign-in that shares no
 * credential with the row keeps it only when nothing else could, and without
 * the quota, which may be another organization's. A decline moves to the
 * listed identity in the same projection.
 */
export function projectVaultRoster(
  previous: VaultRosterFile | undefined,
  inventory: VaultInventory,
  options: ProjectionOptions = {},
): VaultRosterFile {
  const now = options.now ?? Date.now()
  const prefix = options.routePrefix ?? DEFAULT_ROUTE_PREFIX
  const reserved = options.reservedRouteIds ?? new Set<string>()
  const previousRows = previous?.rows ?? []
  const seed = previous ? undefined : options.seed
  // Declines follow the account and outlive its records, so none is pruned.
  let declined = [...(previous?.declined ?? seed?.declined ?? [])]
  const undecodableIds = inventory.undecodableCredentialIds ?? []
  const complete = inventory.skipped.length === 0 && undecodableIds.length === 0
  const listed = new Set(
    inventory.credentials.map((credential) => credential.credentialId),
  )
  const rejectedIds = new Set([
    ...undecodableIds,
    ...inventory.skipped.flatMap((record) =>
      record.credentialId === undefined ? [] : [record.credentialId],
    ),
  ])
  const unrecoverable = inventory.skipped.some(
    (record) => record.credentialId === undefined,
  )
  const unaccounted = (id: string) =>
    !listed.has(id) && (rejectedIds.has(id) || unrecoverable)

  const lastKnown = new Map<string, string>()
  for (const row of previousRows) {
    if (row.accountIdentity === undefined) continue
    for (const id of memberIds(row))
      if (!lastKnown.has(id)) lastKnown.set(id, row.accountIdentity)
  }

  const groups = new Map<string, Member[]>()
  for (const credential of inventory.credentials) {
    const member: Member =
      credential.accountIdentity !== undefined
        ? { credential, identity: credential.accountIdentity, claimed: true }
        : {
            credential,
            identity: lastKnown.get(credential.credentialId),
            claimed: false,
          }
    const key = groupKey(member)
    const group = groups.get(key) ?? []
    group.push(member)
    groups.set(key, group)
  }
  const byPerson = options.groupByPerson === true
  const also = options.sameAccount && alsoSame(options.sameAccount)
  const listedIdentities = new Map(
    [...groups.values()]
      .flat()
      .map((member) => [member.credential.credentialId, member.identity]),
  )
  const { persons, held } = byPerson
    ? splitByPerson(groups)
    : { persons: new Map<string, string>(), held: [] }

  const used = new Set<VaultRosterRow>()
  const taken = new Set<string>(reserved)
  const projected: Array<{ row: VaultRosterRow; previousIndex: number }> = []

  const byId = (left: Member, right: Member) =>
    left.credential.credentialId.localeCompare(right.credential.credentialId)
  const sortedGroups = [...groups.entries()]
    .map(([key, group]) => ({ key, ordered: group.toSorted(byId) }))
    .sort((left, right) =>
      left.ordered[0] && right.ordered[0]
        ? byId(left.ordered[0], right.ordered[0])
        : 0,
    )
  const representativeOf = (
    ordered: readonly Member[],
    existing: VaultRosterRow | undefined,
  ): Member | undefined => {
    const active = ordered.filter(
      (entry) => entry.credential.state === 'active',
    )
    const usable = active.length ? active : ordered
    // A record that claims the account itself is preferred over one that is
    // only remembered as belonging to it.
    const claimed = usable.filter((entry) => entry.claimed)
    const choices = claimed.length ? claimed : usable
    return (
      choices.find(
        (entry) => entry.credential.credentialId === existing?.credentialId,
      ) ?? choices[0]
    )
  }
  const preassigned =
    byPerson || also
      ? assignPreviousRows(
          previousRows,
          sortedGroups,
          persons,
          byPerson,
          also,
          unaccounted,
        )
      : undefined
  // A route id is built from the credential and identity its row was created
  // with. A new group can have both again once the row holds another credential
  // (two people's seats that swap theirs) or records another spelling, so no
  // new route id may equal one that a group keeps.
  for (const row of preassigned?.assigned.values() ?? []) taken.add(row.routeId)
  if (also && declined.length > 0) {
    const heldRecords = held.map((credentialId) => ({
      credentialId,
      identity: listedIdentities.get(credentialId),
    }))
    const targets = sortedGroups.flatMap(({ key, ordered }) => {
      const identity = ordered[0]?.identity
      const kept = preassigned?.assigned.get(key)
      const representative = representativeOf(ordered, kept)
      if (identity === undefined || !representative) return []
      return {
        identity,
        person: persons.get(key),
        members: new Set([
          ...ordered.map((entry) => entry.credential.credentialId),
          ...heldRecords
            .filter((record) => record.identity === identity)
            .map((record) => record.credentialId),
        ]),
        representativeId: representative.credential.credentialId,
        kept,
      }
    })
    declined = moveDeclines(
      declined,
      previousRows,
      targets,
      heldRecords,
      byPerson,
      also,
      unaccounted,
    )
  }
  for (const { key, ordered } of sortedGroups) {
    const identity = ordered[0]?.identity
    const person = persons.get(key)
    const members = new Set(
      ordered.map((entry) => entry.credential.credentialId),
    )
    const available = (row: VaultRosterRow) => !used.has(row)
    const hasMember = (row: VaultRosterRow) =>
      memberIds(row).some((id) => members.has(id))
    // If a record learns an already known account, keep that account's route,
    // position and quota rather than inheriting them from the anonymous row.
    const exact = (row: VaultRosterRow) =>
      available(row) && row.accountIdentity === identity
    const existing = preassigned
      ? preassigned.assigned.get(key)
      : ((identity === undefined
          ? undefined
          : (previousRows.find((row) => exact(row) && hasMember(row)) ??
            previousRows.find(exact))) ??
        previousRows.find(
          (row) =>
            available(row) &&
            row.accountIdentity === undefined &&
            hasMember(row),
        ))
    const chosen = representativeOf(ordered, existing)
    if (!chosen) continue
    const representative = chosen.credential
    if (existing) used.add(existing)
    let routeId = existing?.routeId
    if (!routeId || reserved.has(routeId)) {
      const base = vaultRouteId(representative.credentialId, identity, prefix)
      routeId = base
      for (let suffix = 2; taken.has(routeId); suffix++)
        routeId = `${base}~${suffix}`
    }
    taken.add(routeId)
    const retained = existing ? memberIds(existing).filter(unaccounted) : []
    const aliases = [
      ...new Set([
        ...ordered.map((entry) => entry.credential.credentialId),
        ...retained,
      ]),
    ]
      .filter((id) => id !== representative.credentialId)
      .sort((left, right) => left.localeCompare(right))
    const mapped = options.mapAccount?.(representative) ?? {}
    projected.push({
      previousIndex: existing ? previousRows.indexOf(existing) : Infinity,
      row: {
        routeId,
        credentialId: representative.credentialId,
        credentialType: representative.credentialType,
        ...(identity !== undefined && { accountIdentity: identity }),
        ...(person !== undefined && { personId: person }),
        ...(aliases.length && { aliases }),
        state: representative.state,
        label: mapped.label?.trim() || defaultLabel(representative),
        ...(representative.email !== undefined && {
          email: representative.email,
        }),
        ...(representative.orgName !== undefined && {
          orgName: representative.orgName,
        }),
        enabled: ![representative.credentialId, ...aliases].some((id) =>
          isDeclined(declined, id, identity, person),
        ),
        addedAt: existing?.addedAt ?? now,
        ...(existing?.quota !== undefined &&
          !preassigned?.newSignIns.has(key) && { quota: existing.quota }),
        ...(!chosen.claimed && identity !== undefined && { unclaimed: true }),
      },
    })
    // With no previous roster every row is new; a seed from another key
    // sorts them by that key's order instead of by credential id.
    const pushed = projected.at(-1)
    if (seed && pushed) pushed.previousIndex = seedIndex(seed, pushed.row)
  }

  // An account the reply does not account for keeps its last good projection:
  // a rejected record must not read as the account having been removed. A
  // credential this reply lists belongs to the live row it was projected into,
  // so it is taken out of the stale row: otherwise one credential could be
  // authorized, and its readings recorded, under two account bindings. A
  // stale row left with no member is dropped.
  previousRows.forEach((row, previousIndex) => {
    if (used.has(row) || !memberIds(row).some(unaccounted)) return
    if (taken.has(row.routeId)) return
    const [credentialId, ...aliases] = memberIds(row).filter(
      (id) => !listed.has(id),
    )
    if (credentialId === undefined) return
    taken.add(row.routeId)
    const { aliases: _previousAliases, ...rest } = row
    projected.push({
      previousIndex,
      row: {
        ...rest,
        credentialId,
        ...(aliases.length && { aliases }),
        stale: true,
      },
    })
  })

  projected.sort((left, right) =>
    left.previousIndex === right.previousIndex
      ? left.row.credentialId.localeCompare(right.row.credentialId)
      : left.previousIndex - right.previousIndex,
  )
  return {
    version: 1,
    view: inventory.view,
    ...(previous?.limits !== undefined && { limits: previous.limits }),
    complete,
    ...(inventory.skipped.length > 0 && {
      rejected: inventory.skipped.map((record) => ({
        ...(record.credentialId !== undefined && {
          credentialId: record.credentialId,
        }),
        reason: record.reason,
      })),
    }),
    ...(held.length > 0 && { heldUntilPersonKnown: held }),
    rows: projected.map((entry) => entry.row),
    declined,
  }
}

/**
 * The rows `/routing` selects among. Only enabled, active accounts route;
 * a declined or cold vault account stays listed for the menu but never
 * reaches admission.
 */
export function vaultRoutingRows(
  roster: VaultRosterFile | undefined,
): RoutingRow[] {
  return (roster?.rows ?? [])
    .filter((row) => row.enabled && row.state === 'active')
    .map((row) => ({
      id: row.routeId,
      kind: row.credentialType === 'oauth' ? 'oauth' : 'api-key',
      ...(row.quota !== undefined && { quota: row.quota }),
    }))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function optionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string'
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === 'string')
  )
}

function decodeRow(value: unknown): VaultRosterRow | undefined {
  const quota = isRecord(value) ? decodeQuotaMap(value.quota) : undefined
  if (
    !isRecord(value) ||
    typeof value.routeId !== 'string' ||
    typeof value.credentialId !== 'string' ||
    (value.credentialType !== 'oauth' && value.credentialType !== 'api_key') ||
    typeof value.state !== 'string' ||
    typeof value.label !== 'string' ||
    typeof value.enabled !== 'boolean' ||
    typeof value.addedAt !== 'number' ||
    !optionalString(value.accountIdentity) ||
    !optionalString(value.personId) ||
    !optionalString(value.email) ||
    !optionalString(value.orgName) ||
    (value.aliases !== undefined &&
      (!Array.isArray(value.aliases) ||
        !value.aliases.every((alias) => typeof alias === 'string'))) ||
    (value.quota !== undefined && quota === undefined) ||
    (value.stale !== undefined && value.stale !== true) ||
    (value.unclaimed !== undefined && value.unclaimed !== true)
  )
    return undefined
  return {
    ...value,
    ...(quota === undefined ? {} : { quota }),
  } as unknown as VaultRosterRow
}

const SKIPPED_REASONS: ReadonlySet<string> = new Set<SkippedVaultReason>([
  'empty credential id',
  'duplicate credential id',
  'blank account identity',
  'empty state',
])

function decodeRejected(value: unknown): SkippedVaultRecord[] | undefined {
  if (!Array.isArray(value)) return undefined
  const records: SkippedVaultRecord[] = []
  for (const entry of value) {
    if (
      !isRecord(entry) ||
      !optionalString(entry.credentialId) ||
      typeof entry.reason !== 'string' ||
      !SKIPPED_REASONS.has(entry.reason)
    )
      return undefined
    records.push(entry as unknown as SkippedVaultRecord)
  }
  return records
}

function decodeRoster(value: unknown): VaultRosterFile {
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    !optionalString(value.view) ||
    !Array.isArray(value.rows) ||
    !Array.isArray(value.declined) ||
    (value.complete !== undefined && typeof value.complete !== 'boolean') ||
    (value.rejected !== undefined && !decodeRejected(value.rejected)) ||
    (value.heldUntilPersonKnown !== undefined &&
      !isStringArray(value.heldUntilPersonKnown))
  )
    throw new ClaustrumConsumerError(
      'invalid-state',
      'Claustrum roster file is not valid',
    )
  const rows: VaultRosterRow[] = []
  for (const entry of value.rows) {
    const row = decodeRow(entry)
    if (!row)
      throw new ClaustrumConsumerError(
        'invalid-state',
        'Claustrum roster file is not valid',
      )
    rows.push(row)
  }
  const declined: DeclinedAccount[] = []
  for (const entry of value.declined) {
    if (
      !isRecord(entry) ||
      typeof entry.credentialId !== 'string' ||
      !optionalString(entry.accountIdentity) ||
      !optionalString(entry.personId)
    )
      throw new ClaustrumConsumerError(
        'invalid-state',
        'Claustrum roster file is not valid',
      )
    declined.push(entry as unknown as DeclinedAccount)
  }
  const rejected = decodeRejected(value.rejected)
  return {
    version: 1,
    ...(typeof value.view === 'string' && { view: value.view }),
    // A file written before completeness was recorded came from a reply
    // that was used whole, so it reads as complete.
    complete: value.complete !== false,
    ...(rejected && { rejected }),
    ...(isStringArray(value.heldUntilPersonKnown) && {
      heldUntilPersonKnown: value.heldUntilPersonKnown,
    }),
    ...(value.limits !== undefined && { limits: value.limits }),
    rows,
    declined,
  }
}

/**
 * `roster` as `readVaultRoster` decodes it from the file that holds it, so a
 * committed roster and a later read of its file compare equal. Package
 * internal: not exported from `/claustrum`.
 */
export function decodedVaultRoster(roster: VaultRosterFile): VaultRosterFile {
  return decodeRoster(JSON.parse(JSON.stringify(roster)))
}

function createRosterReadCache(recheckMs?: number) {
  return new FileReadCache<VaultRosterFile | undefined>({
    followSymlinks: true,
    recheckMs,
    shouldCache: (roster, [identity]) =>
      (roster === undefined) === (identity === 'absent'),
  })
}

const rosterReadCache = createRosterReadCache()
const requestRosterReadCache = createRosterReadCache(LOCAL_FILE_RECHECK_MS)
const rosterSnapshotTokens = new WeakMap<VaultRosterFile, symbol>()

/** Probe file identity on every call; only reuse a snapshot of the same file. */
export async function readVaultRoster(
  path: string,
): Promise<VaultRosterFile | undefined> {
  const roster = await readVaultRosterSnapshot(path, rosterReadCache)
  // Callers edit rows and nested limits data; none may own the cached objects.
  return windowsPrivateFiles ? roster : structuredClone(roster)
}

/** Send authorization can reuse a roster seen within the past second. */
export async function readVaultRosterForRequest(
  path: string,
): Promise<VaultRosterFile | undefined> {
  const roster = await readVaultRosterSnapshot(path, requestRosterReadCache)
  return windowsPrivateFiles ? roster : structuredClone(roster)
}

/** Probe on every poll, copying the roster only if its file changed. */
export async function readChangedVaultRoster(
  path: string,
  previous?: symbol,
): Promise<{ roster: VaultRosterFile; token?: symbol } | undefined> {
  const roster = await readVaultRosterSnapshot(path, rosterReadCache)
  if (!roster) return undefined
  // Windows never shares the decoded object: each read checks private files.
  if (windowsPrivateFiles) return { roster }
  let token = rosterSnapshotTokens.get(roster)
  if (!token) {
    token = Symbol()
    rosterSnapshotTokens.set(roster, token)
  }
  if (token !== previous) return { roster: structuredClone(roster), token }
}

/** Copy only the requested row for an optional quota lookup. */
export async function readVaultRosterRowForRequest(
  path: string,
  routeId: string,
): Promise<VaultRosterRow | undefined> {
  const roster = await readVaultRosterSnapshot(path, requestRosterReadCache)
  const row = roster?.rows.find((entry) => entry.routeId === routeId)
  return row && structuredClone(row)
}

function readVaultRosterSnapshot(
  path: string,
  cache: FileReadCache<VaultRosterFile | undefined>,
): Promise<VaultRosterFile | undefined> {
  // Windows permission, owner and ancestry checks must still run on every read.
  if (windowsPrivateFiles) return readFreshVaultRoster(path)
  return cache.read([path], ([resolvedPath = path]) =>
    readFreshVaultRoster(resolvedPath),
  )
}

/** Read the bytes directly when deciding whether a roster operation may proceed. */
export async function readFreshVaultRoster(
  path: string,
): Promise<VaultRosterFile | undefined> {
  let text: string
  try {
    text = await readPrivateText(path, windowsPrivateFiles)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new ClaustrumConsumerError(
      'invalid-state',
      'Claustrum roster file is not valid',
    )
  }
  return decodeRoster(value)
}

const WRITE_LOCK = {
  name: 'claustrum-roster-write',
  ttlMs: 10_000,
  timeoutMs: 5_000,
  renew: true,
}
const DISCOVERY_LEASE = { name: 'claustrum-roster', ttlMs: 30_000 }

/** The ownership assertion available to a roster mutation callback. */
export interface VaultRosterLockContext {
  assertOwned: () => Promise<void>
}

export interface MutateVaultRosterOptions {
  signal?: AbortSignal
  /** Runs under the roster lock once published, even if a later step fails. Must not throw. */
  onPublished?: () => void
  /**
   * Runs when the new roster is fully staged on disk, immediately before the
   * rename that publishes it, so a caller can confirm a lease of its own at
   * the moment of publication rather than when `change` returned. If it
   * throws, nothing is published and the staged file is removed. The
   * roster's own write lock is reasserted right after it.
   */
  beforePublish?: () => Promise<void>
}

/**
 * Read, change and write the roster under its write lock. `change` returns
 * undefined to leave the file as it is. Call `assertOwned()` immediately
 * before any rename performed inside `change`; if it throws, do not rename.
 */
export async function mutateVaultRoster<T>(
  path: string,
  change: (
    current: VaultRosterFile | undefined,
    context: VaultRosterLockContext,
  ) =>
    | Promise<{ next?: VaultRosterFile; result: T }>
    | { next?: VaultRosterFile; result: T },
  options: MutateVaultRosterOptions = {},
): Promise<T> {
  return withLock(
    path,
    { ...WRITE_LOCK, signal: options.signal },
    async (lock) => {
      // A read-modify-write always observes the file under its write lock.
      const current = await readFreshVaultRoster(path)
      const { next, result } = await change(current, {
        assertOwned: () => lock.assertOwned(),
      })
      if (next) {
        await lock.assertOwned()
        // Staging the file takes several awaited steps; check both the caller's
        // lease and this lock again at the last moment before the rename.
        try {
          await writeJsonAtomicTracked(
            path,
            next,
            {
              beforeRename: async () => {
                await options.beforePublish?.()
                options.signal?.throwIfAborted()
                await lock.assertOwned()
              },
            },
            // Other paths in the read cache may resolve through symlinks here.
            () => {
              rosterReadCache.clear()
              requestRosterReadCache.clear()
            },
          )
        } catch (error) {
          if (
            error &&
            typeof error === 'object' &&
            'published' in error &&
            error.published === true
          )
            options.onPublished?.()
          throw error
        }
        options.onPublished?.()
      }
      return result
    },
  )
}

/** Mark a vault account declined; it stays listed but never routes. */
export function declineVaultRoute(path: string, routeId: string) {
  return mutateVaultRoster(path, (current) => {
    const row = current?.rows.find((entry) => entry.routeId === routeId)
    if (!current || !row)
      throw new ClaustrumConsumerError(
        'route-unavailable',
        'Claustrum route is not in the roster',
      )
    const declined = declineAccount(
      current.declined,
      row.credentialId,
      row.accountIdentity,
      row.personId,
    )
    return {
      next: {
        ...current,
        declined,
        rows: current.rows.map((entry) =>
          entry === row ? { ...entry, enabled: false } : entry,
        ),
      },
      result: undefined,
    }
  })
}

/** Lift the user's decline for a vault account and every alias of it. */
export function acceptVaultRoute(path: string, routeId: string) {
  return mutateVaultRoster(path, (current) => {
    const row = current?.rows.find((entry) => entry.routeId === routeId)
    if (!current || !row)
      throw new ClaustrumConsumerError(
        'route-unavailable',
        'Claustrum route is not in the roster',
      )
    return {
      next: {
        ...current,
        declined: acceptAccount(
          current.declined,
          memberIds(row),
          row.accountIdentity,
          row.personId,
        ),
        rows: current.rows.map((entry) =>
          entry === row ? { ...entry, enabled: true } : entry,
        ),
      },
      result: undefined,
    }
  })
}

/** Options of `reorderVaultRoster`. */
export interface ReorderVaultRosterOptions {
  /** Aborts the wait for the roster's write lock. */
  signal?: AbortSignal
  /** The route ids in the order shown to the caller, including inactive rows. */
  expectedOrder?: readonly string[]
}

export interface ReorderVaultRosterResult {
  /** The route id order now on disk. */
  ids: string[]
  /** `unchanged` if already in order, `conflict` if the expected order no longer matches; neither writes. */
  outcome: 'reordered' | 'unchanged' | 'conflict'
}

function invalidOrder(message: string): ClaustrumConsumerError {
  return new ClaustrumConsumerError('invalid-order', message)
}

/**
 * Why `routeIds` is not an order of these rows: it must name every distinct
 * route id exactly once and nothing else. The message quotes only ids the
 * caller supplied; route ids it left out are counted, not named.
 */
function vaultOrderProblem(
  rows: readonly VaultRosterRow[],
  routeIds: readonly unknown[],
): string | undefined {
  if (!Array.isArray(routeIds)) return 'route ids must be an array of route ids'
  const rosterIds = new Set(rows.map((row) => row.routeId))
  const given = new Set<string>()
  for (const id of routeIds) {
    if (typeof id !== 'string') return 'route ids must be an array of route ids'
    if (given.has(id)) return `route id ${id} appears more than once`
    if (!rosterIds.has(id)) return `route id ${id} is not in the roster`
    given.add(id)
  }
  const missing = [...rosterIds].filter((id) => !given.has(id)).length
  if (missing > 0)
    return `the order leaves out ${missing} roster route id${missing === 1 ? '' : 's'}`
  return undefined
}

/**
 * Set the order vault accounts are tried in. Routing reads that order from
 * the roster's row order (`vaultRoutingRows`), and a later discovery keeps
 * each account at its position, so the order lasts until the next reorder.
 * The order is this host's routing preference: the vault has no order of its
 * own, and this never contacts it.
 *
 * `routeIds` must name every roster route id exactly once; anything else
 * (an unknown, missing or repeated id) refuses with `invalid-order` and
 * writes nothing. It runs under the roster's write lock, like every other
 * roster write, so a quota reading or decline committed meanwhile is kept.
 * If `expectedOrder` is given, a different order read under that lock
 * returns `conflict` without writing.
 * Each row is kept as the same object, so only the positions change: every
 * row's fields and the rest of the file stay as they were. An order equal to
 * the current one writes nothing. A host with no roster file yet has no
 * routes, so only the empty order is accepted.
 *
 * A `ClaustrumConsumer` in the same process does not see the new order until
 * it re-reads the file: call `consumer.reorder` instead to update both.
 */
export function reorderVaultRoster(
  path: string,
  routeIds: readonly string[],
  options: ReorderVaultRosterOptions = {},
): Promise<ReorderVaultRosterResult> {
  return mutateVaultRoster<ReorderVaultRosterResult>(
    path,
    (current) => {
      const rows = current?.rows ?? []
      const expected = options.expectedOrder
      if (
        expected &&
        (rows.length !== expected.length ||
          rows.some((row, index) => row.routeId !== expected[index]))
      )
        return {
          result: { ids: rows.map((row) => row.routeId), outcome: 'conflict' },
        }
      const problem = vaultOrderProblem(rows, routeIds)
      if (problem) throw invalidOrder(problem)
      // Group by route id so a hand-edited file that repeats one keeps every
      // copy: the later copies travel right after the first.
      const byId = new Map<string, VaultRosterRow[]>()
      for (const row of rows) {
        const group = byId.get(row.routeId)
        if (group) group.push(row)
        else byId.set(row.routeId, [row])
      }
      const ids = [...routeIds]
      const next = ids.flatMap((id) => byId.get(id) ?? [])
      if (!current || next.every((row, index) => row === rows[index]))
        return { result: { ids, outcome: 'unchanged' } }
      return {
        next: { ...current, rows: next },
        result: { ids, outcome: 'reordered' },
      }
    },
    { ...(options.signal && { signal: options.signal }) },
  )
}

/**
 * The receipt fields a quota or profile observation must carry to say which
 * send (credential, account and, when known, person) it came from. Pass the
 * `ClaustrumScopedAttempt` that send was authorized with.
 */
export type QuotaReceipt = Pick<
  ClaustrumScopedAttempt,
  | 'credentialId'
  | 'accountIdentity'
  | 'accountIdentitySource'
  | 'expectedAccountIdentity'
  | 'personId'
>

/**
 * Whether a reading names another person than its row does. Only per-person
 * grouping gives a row a person. Another person of the same workspace can take
 * over a row's credential and keep its route, so a late reading of the earlier
 * person would match on the account (and the credential) alone. A person that
 * is not known on either side is no contradiction.
 */
function namesOtherPerson(
  row: VaultRosterRow,
  personId: string | undefined,
): boolean {
  return (
    row.personId !== undefined &&
    personId !== undefined &&
    row.personId !== personId
  )
}

/**
 * What a receipt may do to a row's quota: `hold` (the row holds the receipt's
 * credential and account, and no other known person), `bind` (the row has never had a known account and
 * the receipt proves one, so the row takes that account with the reading) or
 * `refuse`.
 */
function receiptFence(
  row: VaultRosterRow,
  receipt: QuotaReceipt,
): 'hold' | 'bind' | 'refuse' {
  if (!memberIds(row).includes(receipt.credentialId)) return 'refuse'
  if (namesOtherPerson(row, receipt.personId)) return 'refuse'
  // While the vault makes no claim, the roster's own expectation proves
  // nothing about which account the reading came from.
  if (
    row.unclaimed &&
    (receipt.accountIdentitySource === 'expected' ||
      receipt.accountIdentitySource === 'none')
  )
    return 'refuse'
  // Equality, never compatibility: a known account on one side does not match
  // an absent one on the other. The only absent-absent match is a row that
  // has never had a known account and a receipt that names none either.
  if (row.accountIdentity === receipt.accountIdentity) return 'hold'
  // A row that has never had a known account, reached by a receipt issued for
  // it in that state whose served or parsed identity names an account. The
  // reading belongs to that account, so keeping it without the account would
  // let the next list that names a different account inherit it as if that
  // account had been learned for the first time. The row takes the account
  // with the reading instead: a later list naming another account is then a
  // known replacement and inherits nothing. Only a single-credential row is
  // bound, since one credential's account says nothing about the others.
  if (
    row.accountIdentity === undefined &&
    receipt.expectedAccountIdentity === undefined &&
    receipt.accountIdentity !== undefined &&
    (receipt.accountIdentitySource === 'asserted' ||
      receipt.accountIdentitySource === 'parsed') &&
    memberIds(row).length === 1
  )
    return 'bind'
  return 'refuse'
}

/**
 * Merge a quota observation into a vault row through `/quota`'s merge. The
 * write is fenced on the receipt the reading was taken with: it lands only
 * while the row still holds that receipt's credential (as representative or
 * alias) and account and names no other person, so a slow read for a replaced
 * account or person can never land on its successor. Resolves false when the fence refuses the reading against the
 * current roster file (plus its queued readings), and true once the reading
 * is queued. The locked write applies the fence to fresh bytes again.
 */
export async function recordVaultQuota(
  path: string,
  input: QuotaReceipt & {
    routeId: string
    observation: QuotaObservation
  },
  now: () => number = Date.now,
): Promise<boolean> {
  const { routeId, observation, ...receipt } = input
  return enqueueFencedVaultQuota(path, {
    routeId,
    observation,
    accountIdentity: receipt.accountIdentity,
    receipt,
    now,
  })
}

// A refusal drops the observation before it can reach the locked write.
// Read the file now, then check again under the lock before publication.
async function enqueueFencedVaultQuota(
  path: string,
  publication: VaultQuotaPublication,
): Promise<boolean> {
  if (!isQuotaObservation(publication.observation)) return false
  const current = pendingVaultQuota(path, await readFreshVaultRoster(path))
  if (!applyVaultQuota(current, publication).kept) return false
  return enqueueVaultQuota(path, publication)
}

/**
 * Merge a quota observation that belongs to an account rather than to a
 * served credential, such as a background reading from insula. The write
 * lands only while the row is still bound to that exact known account, so a
 * reading taken before a replacement never reaches the successor. Pass the
 * `personId` the source named for the reading, if any: a row that names
 * another person of that account refuses it, while a person unknown on either
 * side refuses nothing. Unlike `recordVaultQuota` it never binds an account: a
 * row without a known account is refused. Resolves false when the current
 * roster row does not match, and true once the reading is queued, as
 * `recordVaultQuota` does. The locked write checks the row again.
 */
export function recordVaultAccountQuota(
  path: string,
  input: {
    routeId: string
    accountIdentity: string
    personId?: string
    observation: QuotaObservation
  },
  now: () => number = Date.now,
): Promise<boolean> {
  return enqueueFencedVaultQuota(path, { ...input, now })
}

/** Apply the same identity fence to memory overlays and durable quota batches. */
export function applyVaultQuota(
  current: VaultRosterFile | undefined,
  input: VaultQuotaPublication,
): { roster: VaultRosterFile | undefined; kept: boolean } {
  const row = current?.rows.find((entry) => entry.routeId === input.routeId)
  const nextRow = row && applyVaultRowQuota(row, input)
  if (!current || !nextRow) return { roster: current, kept: false }
  return {
    roster: {
      ...current,
      rows: current.rows.map((entry) => (entry === row ? nextRow : entry)),
    },
    kept: true,
  }
}

export function applyVaultRowQuota(
  row: VaultRosterRow,
  input: VaultQuotaPublication,
): VaultRosterRow | undefined {
  if (row.routeId !== input.routeId) return undefined
  const fence = input.receipt
    ? receiptFence(row, input.receipt)
    : row.accountIdentity !== undefined &&
        row.accountIdentity === input.accountIdentity &&
        !namesOtherPerson(row, input.personId)
      ? 'hold'
      : 'refuse'
  if (fence === 'refuse') return undefined
  const quota = mergeQuotaObservation(row.quota, input.observation, input.now())
  // Binding remembers which account this credential proved, without claiming
  // that the vault's discovery has named that account yet.
  const bound =
    fence === 'bind'
      ? { accountIdentity: input.accountIdentity, unclaimed: true as const }
      : {}
  return { ...row, ...bound, quota }
}

const pendingDiscoveries = new Map<
  string,
  { inventory: VaultInventory; previousView: string | undefined }
>()

export function forgetPendingVaultDiscovery(path: string): void {
  pendingDiscoveries.delete(resolve(path))
}

/**
 * Whether `error` from a roster commit at `path` means another writer had the
 * roster at that moment, not that the commit itself failed: the discovery
 * lease was busy before any roster existed, the write lock stayed busy, or a
 * lock this commit held was lost. On Windows the same lock steps can reject
 * with a PrivateFileError instead (a lock file that could not be read or
 * replaced while another process held it), so a PrivateFileError naming one
 * of this roster's lock files counts the same on every OS.
 */
export function isVaultRosterLockRefusal(
  path: string,
  error: unknown,
): boolean {
  const target = resolve(path)
  if (error instanceof ClaustrumConsumerError)
    return error.kind === 'roster-busy'
  if (
    error instanceof LockContentionError ||
    error instanceof LockOwnershipError
  )
    return resolve(error.details.target) === target
  if (error instanceof PrivateFileError) {
    const failed = resolve(error.path)
    return [WRITE_LOCK.name, DISCOVERY_LEASE.name].some((name) => {
      const lock = lockPathFor(target, name)
      // The lock file itself, its eviction marker and the temporary files
      // its owner record is staged in all start with the lock path.
      return failed === lock || failed.startsWith(`${lock}.`)
    })
  }
  return false
}

const UNLOCKED_READ_ATTEMPTS = 4

interface FileStamp {
  dev: number
  ino: number
  size: number
  mtimeMs: number
}

/**
 * What identifies one version of the file at `path`: the roster is always
 * replaced by a rename, so any write gives it a different inode, and an
 * in-place rewrite a different size or modification time. Undefined when it
 * cannot be inspected, which callers must read as 'may have changed'.
 */
async function fileStamp(path: string): Promise<FileStamp | undefined> {
  try {
    const { dev, ino, size, mtimeMs } = await stat(path)
    return { dev, ino, size, mtimeMs }
  } catch {
    return undefined
  }
}

/** Whether two `fileStamp` readings are of the same file version. */
function sameFileStamp(
  left: FileStamp | undefined,
  right: FileStamp | undefined,
): boolean {
  return (
    left !== undefined &&
    right !== undefined &&
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs
  )
}

/**
 * Whether a roster list that lands unlocked would write exactly the file at
 * `path`. `overlay` names what this process holds besides the file: `target` is
 * the file's own roster, which the locked commit compares against, and `local`,
 * when different, is that roster plus unwritten quota readings, which must
 * equal the commit's result too. Both must equal `next(target)`'s bytes, which
 * is the write the commit would make; any difference, a missing or unreadable
 * file, or a read that a concurrent reader keeps changing all mean 'commit'.
 */
async function readUnlockedCommitTarget(
  path: string,
  overlay: (current: VaultRosterFile | undefined) => {
    target: VaultRosterFile | undefined
    local?: VaultRosterFile | undefined
  },
  next: (current: VaultRosterFile | undefined) => VaultRosterFile,
): Promise<'unchanged' | 'commit'> {
  for (let attempt = 0; attempt < UNLOCKED_READ_ATTEMPTS; attempt++) {
    // Roster files are replaced by rename, so each attempt reads one whole
    // file either way.
    const before = await fileStamp(path)
    const current = await readFreshVaultRoster(path)
    // A confirmed absence cannot match the next roster. The locked path
    // reads again, so it will see a file that appears after this probe.
    if (!current) return 'commit'
    let target: VaultRosterFile | undefined
    let local: VaultRosterFile | undefined
    let changed: boolean
    try {
      ;({ target, local } = overlay(current))
      const written = JSON.stringify(next(target))
      changed =
        JSON.stringify(target) !== written ||
        (local !== undefined && JSON.stringify(local) !== written)
    } catch {
      return 'commit'
    }
    // No lock was taken, so another writer may have replaced the file while
    // it was being projected. The answer must describe the file as it is now,
    // otherwise a later list of the same roster would find it changed again.
    if (!sameFileStamp(before, await fileStamp(path))) continue
    if (changed) return 'commit'
    // Quota readings this process enqueued while the file was being projected
    // are not part of `current`, and a list that returns unchanged while they
    // wait would be the only chance to serve them as this list's roster. They
    // keep their own commit either way, so this path takes the locked one.
    return hasPendingVaultQuota(path) ? 'commit' : 'unchanged'
  }
  return 'commit'
}

/**
 * Discover and commit the roster. The lease covers the list call and the
 * commit, not just the write: an opaque view cannot tell a delayed old reply
 * from a newer one, so a run that lost its lease is refused at commit. A
 * failed list, or custody switching off mid-run, never writes anything; a
 * peer holding the lease means its last committed roster is served instead.
 * A write-lock timeout keeps the discovered inventory for the next poll,
 * unless a peer has superseded its base view in the meantime. A list that
 * would write the file the roster already holds takes no write lock at all.
 */
export async function refreshVaultRoster(options: {
  path: string
  custody: Pick<ClaustrumScopedCustody, 'discover'>
  isActive?: () => boolean | Promise<boolean>
  signal?: AbortSignal
  projection?: ProjectionOptions | (() => ProjectionOptions)
  onInventory?: (inventory: VaultInventory) => void
  /** A watch notice invalidates a kept list for a different view. */
  noticedView?: string
  /**
   * For a caller that listed before taking this path's discovery lease (the
   * discovery hub lists once for several rosters): the view this roster file
   * held before that list. `custody.discover` then returns that list. It is
   * held to the rule a kept discovery is held to below: it is projected only
   * while the file still holds this view or the list's own view. Otherwise
   * another process committed since the list, and the file is returned
   * unchanged. No discovery is kept for a later call, because such a caller
   * lists again.
   */
  listedOver?: { readonly view: string | undefined }
}): Promise<VaultRosterFile | undefined> {
  options.signal?.throwIfAborted()
  const active = async () => (await options.isActive?.()) ?? true
  if (!(await active())) {
    forgetPendingVaultDiscovery(options.path)
    return undefined
  }
  const key = resolve(options.path)
  const pendingForView = () => {
    const pending = pendingDiscoveries.get(key)
    // A watch notice can announce a different vault view even while the file
    // still has the kept list's base view. Drop that list before retrying.
    if (
      options.noticedView !== undefined &&
      pending &&
      pending.inventory.view !== options.noticedView
    ) {
      pendingDiscoveries.delete(key)
      return undefined
    }
    return pending
  }
  pendingForView()
  const lease = await acquireRefreshFileLock({
    ...DISCOVERY_LEASE,
    path: options.path,
    renew: true,
  })
  if (!lease) {
    const persisted = await readFreshVaultRoster(options.path)
    options.signal?.throwIfAborted()
    if (!persisted?.view)
      throw new ClaustrumConsumerError(
        'roster-busy',
        'Claustrum account discovery is already in progress',
      )
    return persisted
  }
  const listedOver = options.listedOver
  let discovered:
    | { inventory: VaultInventory; previousView: string | undefined }
    | undefined
  try {
    const previous = await readFreshVaultRoster(options.path)
    const pending = listedOver ? undefined : pendingForView()
    // Opaque view cursors cannot be ordered. Reuse a discovery only while no
    // peer has committed a different view since it was read.
    discovered =
      pending &&
      (pending.previousView === previous?.view ||
        pending.inventory.view === previous?.view)
        ? pending
        : {
            inventory: await options.custody.discover(options.signal),
            previousView: previous?.view,
          }
    pendingDiscoveries.delete(key)
    const { inventory } = discovered
    // Called, not awaited: a caller noting the list here may wait for this
    // roster's write lock, and this refresh decides below whether it needs it.
    void options.onInventory?.(inventory)
    options.signal?.throwIfAborted()
    const projection =
      typeof options.projection === 'function'
        ? options.projection()
        : options.projection
    const next = (current: VaultRosterFile | undefined) =>
      projectVaultRoster(current, inventory, projection)
    const isActive = async () => {
      options.signal?.throwIfAborted()
      await lease.assertOwned()
      return active()
    }
    // The write lock costs a lock file, an eviction marker and staging files in
    // the roster's directory on every poll, so it is skipped when the list
    // would write the file that is already there. The read deciding that takes
    // no lock: a writer that commits between the read and this decision only
    // makes our comparison stale, and a stale comparison never writes (the
    // commit below judges the file again under the lock). Only equality with
    // every byte the commit would write skips; every other answer commits.
    const decision = await readUnlockedCommitTarget(
      options.path,
      (current) => {
        // A hub member listed over a base view of its file: the file's own view
        // is what the commit compares, so the overlay is the plain file. The
        // locked commit below still applies the base-view rule.
        if (listedOver) return { target: current }
        // This process's unwritten quota readings are part of the roster it
        // serves, so a list that matches everything but them still commits.
        const local = pendingVaultQuota(options.path, current)
        return { target: current, ...(local !== current && { local }) }
      },
      next,
    )
    if (decision === 'unchanged') {
      if (!(await isActive())) return undefined
      // Returned as a later read of the file: that is what today's locked
      // unchanged commit returns, and memory keeps only what was committed.
      return await readFreshVaultRoster(options.path)
    }
    return await mutateVaultRoster(
      options.path,
      async (current) => {
        if (!(await active())) return { result: undefined }
        options.signal?.throwIfAborted()
        await lease.assertOwned()
        if (
          listedOver &&
          current?.view !== listedOver.view &&
          current?.view !== inventory.view
        )
          return { result: current }
        const projected = next(current)
        const changed = JSON.stringify(current) !== JSON.stringify(projected)
        return { ...(changed && { next: projected }), result: projected }
      },
      {
        signal: options.signal,
        beforePublish: async () => {
          options.signal?.throwIfAborted()
          await lease.assertOwned()
        },
      },
    )
  } catch (error) {
    if (
      error instanceof LockContentionError &&
      discovered &&
      !listedOver &&
      !options.signal?.aborted &&
      (await active())
    )
      pendingDiscoveries.set(key, discovered)
    throw error
  } finally {
    await lease.release(options.signal)
  }
}

/**
 * A host-owned main account as last verified from the vault: the plugin's
 * logical route, the credential that serves it and the account it logs into.
 */
export interface VaultPrimaryBinding {
  routeId: string
  credentialId: string
  accountIdentity: string
  view: string
}

export type VaultPrimaryUnavailableReason =
  | 'malformed'
  | 'unclaimed'
  | 'incomplete'
  | 'identity-changed'

export type VaultPrimary =
  /**
   * Main is bound. `replaced` is the previous binding when it named a
   * different account: everything owned by that account (quota, profile,
   * backoff, cache affinity) must be dropped, and outstanding observations
   * for it fenced, even though the logical route stays the same.
   */
  | {
      status: 'ready'
      binding: VaultPrimaryBinding
      replaced?: VaultPrimaryBinding
    }
  /** A complete reply lists no primary record: there is no main. */
  | { status: 'absent' }
  /**
   * The reply cannot say who main is. Not the same as absent: the last
   * verified binding is handed back untouched, and serving it still needs a
   * fresh receipt that matches it.
   */
  | {
      status: 'unavailable'
      reason: VaultPrimaryUnavailableReason
      lastVerified?: VaultPrimaryBinding
    }

/**
 * The seam for a plugin that keeps a main account: one fixed account the host
 * owns under a logical route, outside the pool's rotating rows. The library
 * has no main convention of its own: the plugin names the
 * vault record that holds the role (`primaryCredentialId`) and its logical
 * route. Main follows the account that record claims; another credential of
 * that same account may serve it when the record itself is not active, but a
 * credential of any other account is never promoted into main.
 *
 * Inputs are the plugin's filtered inventory, whether that inventory is
 * complete (defaults to the reply having no unusable records; pass the
 * roster's `complete` or false to override), the previous verified binding
 * and, on the request path, the account the chosen request expects.
 *
 * With `groupByPerson` (pass the value the plugin's consumer uses), an
 * account whose records name two or more distinct people is several seats,
 * and the fallback stays inside the primary record's own person: serving it
 * with another seat's credential would spend that person's allowance under
 * main's route. A record naming no person beside them could be any seat, so
 * it is never a fallback, and a primary record naming no person has none.
 */
export function resolveVaultPrimary(input: {
  inventory: VaultInventory
  complete?: boolean
  previous?: VaultPrimaryBinding
  expectedAccountIdentity?: string
  primaryCredentialId: string
  routeId: string
  groupByPerson?: boolean
}): VaultPrimary {
  const { inventory, previous } = input
  const unavailable = (
    reason: VaultPrimaryUnavailableReason,
  ): VaultPrimary => ({
    status: 'unavailable',
    reason,
    ...(previous && { lastVerified: previous }),
  })
  const record = inventory.credentials.find(
    (credential) => credential.credentialId === input.primaryCredentialId,
  )
  if (!record) {
    if (
      inventory.undecodableCredentialIds?.includes(input.primaryCredentialId) ||
      inventory.skipped.some(
        (skipped) => skipped.credentialId === input.primaryCredentialId,
      )
    )
      return unavailable('malformed')
    // A rejected record without a usable id could be the primary record.
    const incomplete =
      input.complete === false ||
      inventory.skipped.some((skipped) => skipped.credentialId === undefined)
    return incomplete ? unavailable('incomplete') : { status: 'absent' }
  }
  const identity = record.accountIdentity
  if (identity === undefined) return unavailable('unclaimed')
  if (
    input.expectedAccountIdentity !== undefined &&
    input.expectedAccountIdentity !== identity
  )
    return unavailable('identity-changed')
  const account = inventory.credentials.filter(
    (credential) => credential.accountIdentity === identity,
  )
  const people = new Set(
    account.flatMap((credential) =>
      credential.personId === undefined ? [] : [credential.personId],
    ),
  )
  // The same group `projectVaultRoster` puts the record in: the whole account
  // unless per-person grouping splits it into seats.
  const sameGroup =
    input.groupByPerson && people.size >= 2
      ? (credential: VaultCredential) =>
          record.personId !== undefined &&
          credential.personId === record.personId
      : () => true
  const representative =
    record.state === 'active'
      ? record
      : (account
          .filter(
            (credential) =>
              credential.state === 'active' && sameGroup(credential),
          )
          .toSorted((left, right) =>
            left.credentialId.localeCompare(right.credentialId),
          )[0] ?? record)
  const binding: VaultPrimaryBinding = {
    routeId: input.routeId,
    credentialId: representative.credentialId,
    accountIdentity: identity,
    view: inventory.view,
  }
  return {
    status: 'ready',
    binding,
    ...(previous &&
      previous.accountIdentity !== identity && { replaced: previous }),
  }
}
