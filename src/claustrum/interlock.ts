/**
 * The declined-account interlock: the user's "do not use this vault account",
 * kept on the consumer side because the vault has no notion of it.
 *
 * A decline follows the provider account, not the vault record: an entry made
 * while the account was known matches any credential id or alias that logs
 * into that same account, so relabelling, adding an alias or removing and
 * re-adding the account never lifts it. A credential id that now logs into a
 * different known account does not match, because that account has its own
 * policy. While either side's account is unknown the entry falls back to the
 * credential id, so an adapter that makes no identity claim cannot slip past
 * it. Never keyed on the record version, so a token refresh cannot lift it.
 * The checks here compare accounts exactly: when the vault starts to spell an
 * account's identity differently, a projection with `sameAccount` moves the
 * entry to the new identity (see `projectVaultRoster`).
 *
 * Under per-person grouping (`groupByPerson`) one workspace account can hold
 * several people's seats, each its own route. A decline made there records
 * the declined route's person, and then matches only that person's seat. An
 * entry without a person (written before per-person grouping, or for a route
 * whose person was not known) still covers the whole account, and a row whose
 * person is not known is matched by every entry of its account, so a seat the
 * vault has not identified yet cannot slip past a decline either.
 */
export interface DeclinedAccount {
  readonly credentialId: string
  readonly accountIdentity?: string
  /** The declined seat's person; written only under per-person grouping. */
  readonly personId?: string
}

function matches(
  entry: DeclinedAccount,
  credentialId: string,
  accountIdentity: string | undefined,
  personId: string | undefined,
): boolean {
  if (entry.accountIdentity !== undefined && accountIdentity !== undefined)
    return (
      entry.accountIdentity === accountIdentity &&
      (personId === undefined ||
        entry.personId === undefined ||
        entry.personId === personId)
    )
  return entry.credentialId === credentialId
}

/**
 * `personId` is the row's person under per-person grouping; callers that do
 * not group by person leave it undefined, which matches exactly as before.
 */
export function isDeclined(
  entries: readonly DeclinedAccount[],
  credentialId: string,
  accountIdentity?: string,
  personId?: string,
): boolean {
  return entries.some((entry) =>
    matches(entry, credentialId, accountIdentity, personId),
  )
}

export function declineAccount(
  entries: readonly DeclinedAccount[],
  credentialId: string,
  accountIdentity?: string,
  personId?: string,
): DeclinedAccount[] {
  const entry: DeclinedAccount = {
    credentialId,
    ...(accountIdentity !== undefined && { accountIdentity }),
    ...(accountIdentity !== undefined &&
      personId !== undefined && { personId }),
  }
  return [
    ...entries.filter(
      (existing) =>
        existing.credentialId !== entry.credentialId ||
        existing.accountIdentity !== entry.accountIdentity ||
        existing.personId !== entry.personId,
    ),
    entry,
  ]
}

/**
 * Lift every entry that declines a row: the row's credential ids (the
 * representative and its aliases) under the row's account. An entry for a
 * different known account is left alone even when it names one of these
 * credential ids, so accepting a replacement never re-enables the account the
 * user declined. Under per-person grouping `personId` is the row's person:
 * an entry for another person of the same account is left alone too.
 */
export function acceptAccount(
  entries: readonly DeclinedAccount[],
  credentialIds: readonly string[],
  accountIdentity?: string,
  personId?: string,
): DeclinedAccount[] {
  return entries.filter(
    (entry) =>
      !credentialIds.some((id) =>
        matches(entry, id, accountIdentity, personId),
      ),
  )
}
