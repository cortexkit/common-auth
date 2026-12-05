// Keep this independent so ./opencode2 does not load the optional claustrum-client peer.
/** The spawn marker, not a global installed by another plugin, selects authority. */
export function hasVaultHost(): boolean {
  return process.env.CORTEXKIT_VAULT_HOST === 'thalamus'
}
