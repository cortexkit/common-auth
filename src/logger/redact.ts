export interface RedactionOptions {
  extraSecretKeys?: (normalizedKey: string) => boolean
  extraValuePatterns?: RegExp[]
  /**
   * The home folder, written as `~` wherever a string names it. Its name is
   * the person's account name, and people send log files to strangers.
   */
  home?: string
}

const SECRET_KEY_EXACT =
  /^(authorization|x-api-key|cookie|set-cookie|refresh|access|token)$/i
const TOKEN_VALUE =
  /\b(Bearer\s+[\w.-]+|sk-[\w-]+|eyJ[\w.-]+)\b|ckh_[A-Za-z0-9_-]{20,}/g
export const MASK = '***REDACTED***'
// How many errors deep a cause chain is followed. A chain this long is
// already unreadable in a log line, and an unbounded one (each cause a fresh
// object, so the cycle check never trips) must not grow the line forever.
const MAX_ERROR_DEPTH = 8

// Error's own fields are non-enumerable, so a plain entry walk renders an
// Error as `{}` and the name, message and stack a plugin logged are lost.
// The tag check also recognises an Error from another realm (a worker or a
// vm context), whose prototype is not this realm's Error.
function isError(value: object): value is Error {
  return (
    value instanceof Error ||
    Object.prototype.toString.call(value) === '[object Error]'
  )
}

/** Matches the home folder as a whole, also with its separators doubled as JSON writes them. */
function homePattern(home: string): RegExp | undefined {
  const parts = home.split(/[\\/]/).filter(Boolean)
  // A root such as `/` or `C:\` names nobody.
  if (!parts.some((part) => !part.endsWith(':'))) return undefined
  const path = parts
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[\\\\/]+')
  const windows = /^[a-z]:/i.test(home)
  return new RegExp(
    `${windows ? '(?<![a-z])' : '(?<![\\w.~-])/'}${path}(?![\\w-]|\\.\\w)`,
    windows ? 'gi' : 'g',
  )
}

export function createRedactor(options: RedactionOptions = {}) {
  const home = options.home ? homePattern(options.home) : undefined
  const patterns = [TOKEN_VALUE, ...(options.extraValuePatterns ?? [])].map(
    (pattern) =>
      new RegExp(
        pattern.source,
        pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`,
      ),
  )
  function isSecretKey(key: string): boolean {
    const normalized = key.toLowerCase().replace(/[-_]/g, '')
    return (
      SECRET_KEY_EXACT.test(key) ||
      normalized.includes('apikey') ||
      normalized.endsWith('secret') ||
      normalized.endsWith('password') ||
      (normalized.endsWith('token') && !normalized.endsWith('tokens')) ||
      !!options.extraSecretKeys?.(normalized)
    )
  }
  // The fields every log reader wants first, then whatever else the error
  // carries as its own enumerable properties (which is all an Error rendered
  // as before). Every entry goes through the same key and string scrubbing as
  // any other object, so a token in a message or stack is still masked.
  function errorEntries(error: Error): [string, unknown][] {
    const fields = error as Error & Record<string, unknown>
    const entries: [string, unknown][] = [
      ['name', error.name],
      ['message', error.message],
      ['stack', error.stack],
    ]
    for (const key of ['code', 'status', 'cause'])
      if (fields[key] !== undefined) entries.push([key, fields[key]])
    const listed = new Set(entries.map(([key]) => key))
    for (const entry of Object.entries(error))
      if (!listed.has(entry[0])) entries.push(entry)
    return entries
  }
  function walk(
    value: unknown,
    keys: boolean,
    seen: WeakSet<object>,
    errorDepth = 0,
  ): unknown {
    if (typeof value === 'string') {
      const masked = patterns.reduce(
        (text, pattern) => text.replace(pattern, MASK),
        value,
      )
      return home ? masked.replace(home, '~') : masked
    }
    if (!value || typeof value !== 'object') return value
    if (seen.has(value)) return '[Circular]'
    seen.add(value)
    try {
      if (Array.isArray(value))
        return value.map((item) => walk(item, keys, seen, errorDepth))
      const error = isError(value)
      if (error && errorDepth >= MAX_ERROR_DEPTH) return '[Truncated]'
      const childDepth = error ? errorDepth + 1 : errorDepth
      // Define own properties so a diagnostic __proto__ key cannot change the output prototype.
      return Object.fromEntries(
        (error ? errorEntries(value) : Object.entries(value)).map(
          ([key, item]) => [
            key,
            keys && isSecretKey(key)
              ? MASK
              : walk(item, keys, seen, childDepth),
          ],
        ),
      )
    } finally {
      seen.delete(value)
    }
  }
  return {
    redact: (value: unknown): unknown => walk(value, true, new WeakSet()),
    // Schema keys describe arguments, not credentials; only their string values are scrubbed.
    redactStrings: (value: unknown): unknown =>
      walk(value, false, new WeakSet()),
  }
}

export type Redactor = ReturnType<typeof createRedactor>
const defaultRedactor = createRedactor()
export const redact = defaultRedactor.redact
export const redactStrings = defaultRedactor.redactStrings
