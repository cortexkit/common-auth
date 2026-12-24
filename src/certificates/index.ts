/**
 * Explains why a request failed on the server's HTTPS certificate. Companies
 * that inspect HTTPS sign the connection with an authority of their own, which
 * the program may not trust even when the computer does. Without this, Pi on
 * Node shows only "fetch failed" and tries again three times.
 */

export type CertificateProblem = 'untrusted' | 'expired' | 'wrong_host'

export interface CertificateFailure {
  problem: CertificateProblem
  /** The runtime's own name for the failure, such as `SELF_SIGNED_CERT_IN_CHAIN`. */
  code: string
  /** A finished text for the person. It ends with the code, in brackets. */
  message: string
}

const problems = new Map<string, CertificateProblem>([
  ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'untrusted'],
  ['SELF_SIGNED_CERT_IN_CHAIN', 'untrusted'],
  ['DEPTH_ZERO_SELF_SIGNED_CERT', 'untrusted'],
  ['UNABLE_TO_GET_ISSUER_CERT', 'untrusted'],
  ['UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'untrusted'],
  ['CERT_HAS_EXPIRED', 'expired'],
  ['CERT_NOT_YET_VALID', 'expired'],
  ['ERR_TLS_CERT_ALTNAME_INVALID', 'wrong_host'],
])

// Bun puts the code on the error itself, Node on its cause, and a wrapper can
// add a level. The bound also ends a cause that points back to itself.
const maxDepth = 4

function certificateCode(error: unknown): string | undefined {
  let current = error
  for (let depth = 0; depth < maxDepth; depth++) {
    if (typeof current !== 'object' || current === null) return undefined
    try {
      const { code, cause } = current as { code?: unknown; cause?: unknown }
      if (typeof code === 'string' && problems.has(code)) return code
      current = cause
    } catch {
      return undefined
    }
  }
  return undefined
}

/**
 * Names the certificate problem behind a failed `fetch` or WebSocket, or
 * returns `undefined` for any other error. `program` is what the person has to
 * restart. The text holds no address and nothing else of the error, and none
 * of the words that make a host send the request again.
 */
export function certificateFailure(
  error: unknown,
  program: 'OpenCode' | 'Pi',
): CertificateFailure | undefined {
  const code = certificateCode(error)
  const problem = code && problems.get(code)
  if (!problem) return undefined
  const text = {
    untrusted: `This computer's network checks HTTPS with a certificate that ${program} doesn't trust. Set NODE_EXTRA_CA_CERTS to your company's root certificate file and restart ${program}.`,
    expired:
      "The server's certificate isn't valid today. Check this computer's date and time. If they're right, the server's certificate has to be renewed.",
    wrong_host:
      "The server's certificate belongs to another address. A proxy or a wrong address in the settings can cause this.",
  }[problem]
  return { problem, code, message: `${text} (${code})` }
}
