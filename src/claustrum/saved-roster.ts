import { readClaustrumEnrollmentToken } from './enrollment.js'
import { hasVaultHost } from './host.js'

/** Local authority observed while bootstrapping routing; never persisted. */
export type SavedRosterScope =
  | { host: true; bridge: unknown }
  | { host: false; token: string; generation: number }

export async function readSavedRosterScope(
  tokenPath: string,
): Promise<SavedRosterScope | undefined> {
  if (hasVaultHost())
    return {
      host: true,
      bridge: (globalThis as Record<symbol, unknown>)[
        Symbol.for('cortexkit.vault')
      ],
    }
  try {
    const token = await readClaustrumEnrollmentToken(tokenPath)
    return {
      host: false,
      token: token.token,
      generation: token.token_generation,
    }
  } catch {
    // Let normal discovery report an unavailable enrollment. It cannot seed
    // provisional routes without knowing which authority will dispatch them.
    return undefined
  }
}

export function sameSavedRosterScope(
  start: SavedRosterScope,
  current: SavedRosterScope | undefined,
): boolean {
  if (start.host)
    return current?.host === true && start.bridge === current.bridge
  return (
    current?.host === false &&
    start.token === current.token &&
    start.generation === current.generation
  )
}
