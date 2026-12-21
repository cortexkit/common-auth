import { readFile as readText } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

export const CATALOG_TRUST_REFUSED_MESSAGE =
  'The model list this agent was started with is no longer trusted, so nothing was sent. Start the agent again to use the current list.'
export const CATALOG_TRUST_UNCHECKED_MESSAGE =
  "The model list for this agent can't be checked, so nothing was sent."

type CatalogTrustReason = 'withdrawn' | 'changed' | 'unchecked'

export type CatalogTrustResult =
  | { ok: true }
  | { ok: false; reason: CatalogTrustReason; message: string }

function refusalMessage(reason: CatalogTrustReason): string {
  return reason === 'unchecked'
    ? CATALOG_TRUST_UNCHECKED_MESSAGE
    : CATALOG_TRUST_REFUSED_MESSAGE
}

export class CatalogTrustRefusal extends Error {
  override readonly name = 'CatalogTrustRefusal'

  constructor(readonly reason: CatalogTrustReason) {
    super(refusalMessage(reason))
  }
}

type TrustFile = {
  state: 'verified' | 'first_release_pending' | 'withdrawn'
  id: string
}

function parseTrustFile(text: string): TrustFile | undefined {
  const file: unknown = JSON.parse(text)
  if (
    typeof file !== 'object' ||
    file === null ||
    !('format' in file) ||
    file.format !== 'cortexkit-catalog-trust/v1' ||
    !('state' in file) ||
    (file.state !== 'verified' &&
      file.state !== 'first_release_pending' &&
      file.state !== 'withdrawn') ||
    !('id' in file) ||
    typeof file.id !== 'string' ||
    file.id.length === 0
  ) {
    return undefined
  }
  return { state: file.state, id: file.id }
}

export function createCatalogTrustCheck(options?: {
  env?: Record<string, string | undefined>
  readFile?: (path: string) => Promise<string>
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}): { enabled: boolean; check(): Promise<CatalogTrustResult> } {
  const env = options?.env ?? process.env
  const path = env.CORTEXKIT_MODEL_FACTS_TRUST
  const launchId = env.CORTEXKIT_MODEL_FACTS_TRUST_ID
  if (!path?.trim()) {
    return { enabled: false, check: async () => ({ ok: true }) }
  }

  const readFile = options?.readFile ?? ((path) => readText(path, 'utf8'))
  const now = options?.now ?? (() => performance.now())
  const sleep = options?.sleep ?? delay
  let cached: { trust: TrustFile; readAt: number } | undefined
  let inFlight: Promise<TrustFile | undefined> | undefined
  // A withdrawal holds until a readable verified file replaces it: the file
  // disappearing (for example a Model Catalog downgrade) never releases it.
  let withdrawnSeen = false

  async function readOnce(path: string): Promise<TrustFile | undefined> {
    try {
      return parseTrustFile(await readFile(path))
    } catch {
      return undefined
    }
  }

  async function refresh(path: string): Promise<TrustFile | undefined> {
    let trust = await readOnce(path)
    // Without a launch id only a readable withdrawal refuses, so a failed read
    // has nothing to wait for.
    if (!trust && launchId) {
      // Catalog may be replacing the file, so retry before refusing to send.
      await sleep(100)
      trust = await readOnce(path)
    }
    cached = trust ? { trust, readAt: now() } : undefined
    if (trust) withdrawnSeen = trust.state === 'withdrawn'
    return trust
  }

  return {
    enabled: true,
    async check() {
      let trust =
        cached && now() - cached.readAt < 1_000 ? cached.trust : undefined
      if (!trust) {
        inFlight ??= refresh(path).finally(() => {
          inFlight = undefined
        })
        trust = await inFlight
      }

      // A program started without a launch id runs on its own model tables,
      // so it stops only on a readable withdrawal.
      const reason =
        trust?.state === 'withdrawn' || (!trust && withdrawnSeen)
          ? 'withdrawn'
          : !launchId
            ? undefined
            : !trust
              ? 'unchecked'
              : // Thalamus sets a launch id only for catalog data, so a launch
                // id on a catalog that is still pending is refused as well.
                trust.state !== 'verified' || launchId !== trust.id
                ? 'changed'
                : undefined
      return reason
        ? { ok: false, reason, message: refusalMessage(reason) }
        : { ok: true }
    },
  }
}
