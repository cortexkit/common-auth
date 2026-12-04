export type SameAccount = (recorded: string, observed: string) => boolean

/** Compare two observations of one account, never the identities of two rows. */
export function accountIdentityMatches(
  recorded: string | undefined,
  observed: string | undefined,
  sameAccount?: SameAccount,
): boolean {
  return (
    recorded === observed ||
    (recorded !== undefined &&
      observed !== undefined &&
      sameAccount?.(recorded, observed) === true)
  )
}
