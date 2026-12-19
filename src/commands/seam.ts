// The one way out of the process for anything the command menu shows. Every
// payload a renderer receives (the dialog payload and every apply result) is
// produced here: each part is projected field by field from its definition,
// so action bodies and stray properties never travel, and the whole payload
// is then scrubbed as a backstop: credential-shaped property names are
// dropped and display strings are passed through the redactor. Nothing
// outside this module can build a payload without passing through
// `dialogPayload` or `applyResult`. A failed action never shows its raw
// exception text: `projectFailure` turns it into a stable code and a message
// the library or the plugin wrote for the user.

import { createRedactor, type RedactionOptions } from '../logger/index.js'
import { MASK } from '../logger/redact.js'
import { type PoolFailureKind, PoolOperationError } from '../store/index.js'
import type {
  ActionDefinition,
  CommandApplyResult,
  CommandDialogPayload,
  CommandMenuModel,
  ItemDefinition,
  MenuAccount,
  MenuAction,
  MenuChoice,
  MenuConfirmation,
  MenuItem,
  MenuKnob,
  MenuSection,
  SectionContent,
  SectionSlot,
} from './model.js'

/** Where a dropped field is reported. Names only, never values. */
export interface SeamLogger {
  warn(message: string, data?: unknown): void
}

/**
 * Masks the secret-shaped parts of one string. `publicValues` names exact
 * strings the caller vouches are public handles (an enrollment request id,
 * say). The hex-run rule leaves such a value unmasked only when it is one
 * whole run of 32 or more hex digits, is not 64 digits long (the shape of a
 * request secret), and no other rule would mask it; every other rule still
 * applies to it. Without `publicValues` the output is unchanged.
 */
export type TextRedactor = (
  text: string,
  publicValues?: readonly string[],
) => string

/**
 * A value assigned to a secret-named field (`client_secret=…`,
 * `"api_key": "…"`, `Authorization: …`).
 */
const SECRET_FIELD_VALUE =
  /\b[\w-]*(?:secret|token|password|passwd|api[_-]?key|authorization|verifier)["']?\s*[:=]\s*["']?(?:(?:Bearer|Basic)\s+)?[^\s"'&,;}]+/gi

/** A run of 32 or more hex digits, the shape of a minted request secret. */
const HEX_RUN = /\b[0-9a-fA-F]{32,}\b/g

/**
 * Secret shapes the seam masks on top of the logger's (bearer tokens, `sk-`
 * keys, JWTs, vault host tokens), in this order. A plugin adds its
 * provider's key shapes through `RedactionOptions.extraValuePatterns`.
 */
const SEAM_VALUE_PATTERNS: readonly RegExp[] = [SECRET_FIELD_VALUE, HEX_RUN]

/** A whole value made of hex digits only, long enough for the hex-run rule. */
const WHOLE_HEX_RUN = /^[0-9a-fA-F]{32,}$/

/**
 * The exact length of an enrollment request secret (64 hex digits). A value
 * of this length is never spared, even when a caller names it as public.
 */
const REQUEST_SECRET_LENGTH = 64

/** A copy of `pattern` that replaces every match, as the logger compiles it. */
function replacingAll(pattern: RegExp): RegExp {
  return new RegExp(
    pattern.source,
    pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`,
  )
}

/** The string redactor for text crossing the seam. */
export function createTextRedactor(
  options: RedactionOptions = {},
): TextRedactor {
  const extras = options.extraValuePatterns ?? []
  const { redactStrings } = createRedactor({
    ...options,
    extraValuePatterns: [...SEAM_VALUE_PATTERNS, ...extras],
  })
  // The same rules split around the hex-run rule, so a text naming public
  // values is masked in exactly the order `redactStrings` uses: the logger's
  // token shapes and secret-named fields, then hex runs, then the plugin's.
  const beforeHex = createRedactor({
    ...options,
    extraValuePatterns: [SECRET_FIELD_VALUE],
  }).redactStrings
  const afterHex = extras.map(replacingAll)
  // Every rule except the hex-run one: a value any of them would mask on its
  // own is token-shaped, so it is never spared.
  const otherRules = createRedactor({
    ...options,
    extraValuePatterns: [SECRET_FIELD_VALUE, ...extras],
  }).redactStrings

  /**
   * True when `value` may be spared by the hex-run rule: it is one whole hex
   * run, it is not the length of a request secret, and no other rule masks
   * it.
   */
  function isPublicHexValue(value: unknown): value is string {
    return (
      typeof value === 'string' &&
      WHOLE_HEX_RUN.test(value) &&
      value.length !== REQUEST_SECRET_LENGTH &&
      otherRules(value) === value
    )
  }

  return (text, publicValues) => {
    // `publicValues` may come from plugin code built outside the type
    // checker, so anything but an array of eligible strings spares nothing.
    const spared = new Set(
      Array.isArray(publicValues) ? publicValues.filter(isPublicHexValue) : [],
    )
    if (spared.size === 0) return redactStrings(text) as string
    const hexMasked = (beforeHex(text) as string).replace(
      replacingAll(HEX_RUN),
      (run) => (spared.has(run) ? run : MASK),
    )
    return afterHex.reduce(
      (masked, pattern) => masked.replace(pattern, MASK),
      hexMasked,
    )
  }
}

/**
 * A failure whose message was written for the user. An action throws it to
 * show `message` with the stable `code`; any other thrown value is shown only
 * as a generic message, because its text may quote a request, a response or
 * a credential. `code` is lowercase letters, digits and dashes; anything else
 * is reported as `action-failed`.
 */
export class CommandError extends Error {
  readonly code: string
  constructor(code: string, message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'CommandError'
    this.code = code
  }
}

/** What a failed action shows: a stable code and a message safe to display. */
export interface ProjectedFailure {
  code: string
  text: string
}

const CODE_SHAPE = /^[a-z][a-z0-9-]{0,63}$/

/** The code and message shown for an exception the seam cannot vouch for. */
export const ACTION_FAILED: ProjectedFailure = {
  code: 'action-failed',
  text: 'That action failed.',
}

/**
 * Store failure kinds whose message the store composes itself from row ids
 * and the plugin's own refusal reasons (`protect`). Other kinds can carry a
 * lock or filesystem error's text, or an arbitrary exception from a hook, so
 * they show a generic message with the kind as the code.
 */
const STORE_KINDS_WITH_OWN_MESSAGE: ReadonlySet<PoolFailureKind> = new Set([
  'unknown-row',
  'invalid-row',
  'invalid-input',
  'id-exists',
  'id-removed',
  'type-mismatch',
  'no-credential',
  'row-disabled',
  'row-protected',
  'duplicate-identity',
  'row-key-changed',
  'invalid-order',
  'pending-migration',
  'provider',
  'pull',
  'attribution',
])

/** The code and display text for a thrown value; never its raw text. */
export function projectFailure(error: unknown): ProjectedFailure {
  if (error instanceof CommandError)
    return {
      code: CODE_SHAPE.test(error.code) ? error.code : ACTION_FAILED.code,
      text: error.message,
    }
  if (error instanceof PoolOperationError)
    return {
      code: `pool-${error.kind}`,
      text: STORE_KINDS_WITH_OWN_MESSAGE.has(error.kind)
        ? error.message
        : `The account pool could not do that (${error.kind}).`,
    }
  return ACTION_FAILED
}

/** A built-in item may carry the account it shows; plugin items cannot. */
export interface ResolvedItem extends ItemDefinition {
  account?: MenuAccount
}

/** A section with its bodies, as the menu holds it between builds. */
export interface ResolvedSection {
  id: string
  slot: SectionSlot
  title: string
  content: Omit<SectionContent, 'items'> & { items?: ResolvedItem[] }
}

/** The confirmation shown when an irreversible action names none. */
export const DEFAULT_IRREVERSIBLE_CONFIRMATION =
  'This cannot be undone. Continue?'

const CREDENTIAL_NAMES = new Set([
  'access',
  'refresh',
  'apikey',
  'password',
  'authheader',
  'credential',
  'credentials',
])

/**
 * True for a property name that looks like it holds a secret. Case, `-` and
 * `_` are ignored, so `api_key`, `API-Key` and `apiKey` all match. Any name
 * ending in `token`, `key` or `secret` matches: no menu field is named that
 * way, so a match is a leak whatever the rest of the name says.
 */
function isCredentialName(name: string): boolean {
  const normalized = name.toLowerCase().replace(/[-_]/g, '')
  return (
    CREDENTIAL_NAMES.has(normalized) ||
    normalized.endsWith('token') ||
    normalized.endsWith('key') ||
    normalized.endsWith('secret')
  )
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

interface ScrubReport {
  redact: TextRedactor
  /** The public values the string at `path` may show; see `TextRedactor`. */
  publicAt(path: string): readonly string[] | undefined
  /** Paths of the credential-shaped properties dropped. */
  dropped: string[]
  /** Paths of the string values the redactor changed. */
  redacted: string[]
}

// The host echoes protocol fields verbatim. Allow only these projected paths
// through unchanged; a plugin fact named "id" or "value" is still scrubbed.
const WIRE_STRINGS = [
  /^payload\.(?:command|code|menu\.command)$/,
  /^payload\.menu\.sections\[\d+\]\.(?:id|slot)$/,
  /^payload\.menu\.sections\[\d+\]\.items\[\d+\]\.(?:id|account\.(?:id|type))$/,
  /^payload\.menu\.sections\[\d+\]\.(?:items\[\d+\]\.)?actions\[\d+\]\.(?:id|knobs\[\d+\]\.(?:id|kind|choices\[\d+\]\.value))$/,
]
const CHOICE_DEFAULT =
  /^payload\.menu\.sections\[\d+\]\.(?:items\[\d+\]\.)?actions\[\d+\]\.knobs\[\d+\]$/

/**
 * A copy of `value` without credential-shaped properties and with display
 * strings redacted; the paths of both go to `report`.
 */
function scrub(value: unknown, path: string, report: ScrubReport): unknown {
  if (typeof value === 'string') {
    if (WIRE_STRINGS.some((pattern) => pattern.test(path))) return value
    const clean = report.redact(value, report.publicAt(path))
    if (clean !== value) report.redacted.push(path)
    return clean
  }
  if (Array.isArray(value))
    return value.map((entry, index) =>
      scrub(entry, `${path}[${index}]`, report),
    )
  if (!isPlainRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const [name, entry] of Object.entries(value)) {
    if (isCredentialName(name)) {
      report.dropped.push(`${path}.${name}`)
      continue
    }
    Object.defineProperty(out, name, {
      value:
        name === 'value' &&
        typeof entry === 'string' &&
        value.kind === 'choice' &&
        CHOICE_DEFAULT.test(path)
          ? entry
          : scrub(entry, `${path}.${name}`, report),
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }
  return out
}

/** What every payload builder needs besides the payload itself. */
export interface SeamContext {
  logger: SeamLogger
  redact: TextRedactor
}

/** Where a payload's strings may name public values; see `TextRedactor`. */
type PublicValuesAt = (path: string) => readonly string[] | undefined

const SECTION_PATH = /^payload\.menu\.sections\[(\d+)\]\./

/**
 * The public values each section's content names, for every string the
 * section shows. They are read here and never projected into the payload.
 */
function sectionPublicValues(
  sections: readonly ResolvedSection[],
): PublicValuesAt {
  return (path) => {
    const index = SECTION_PATH.exec(path)?.[1]
    return index === undefined
      ? undefined
      : sections[Number(index)]?.content.publicValues
  }
}

function sealed<T>(
  payload: T,
  command: string,
  seam: SeamContext,
  publicAt: PublicValuesAt,
): T {
  const report: ScrubReport = {
    redact: seam.redact,
    publicAt,
    dropped: [],
    redacted: [],
  }
  const clean = scrub(payload, 'payload', report) as T
  if (report.dropped.length > 0)
    seam.logger.warn('credential-shaped field dropped from a command payload', {
      command,
      fields: report.dropped,
    })
  if (report.redacted.length > 0)
    seam.logger.warn('secret-shaped text masked in a command payload', {
      command,
      fields: report.redacted,
    })
  return clean
}

function projectChoice(choice: MenuChoice): MenuChoice {
  return { value: String(choice.value), label: String(choice.label) }
}

function projectKnob(knob: MenuKnob): MenuKnob {
  switch (knob.kind) {
    case 'choice':
      return {
        kind: 'choice',
        id: knob.id,
        label: knob.label,
        choices: (knob.choices ?? []).map(projectChoice),
        ...(knob.value !== undefined ? { value: knob.value } : {}),
      }
    case 'toggle':
      return {
        kind: 'toggle',
        id: knob.id,
        label: knob.label,
        value: knob.value === true,
      }
    case 'number':
      return {
        kind: 'number',
        id: knob.id,
        label: knob.label,
        ...(knob.value !== undefined ? { value: knob.value } : {}),
        ...(knob.min !== undefined ? { min: knob.min } : {}),
        ...(knob.max !== undefined ? { max: knob.max } : {}),
        ...(knob.required ? { required: true } : {}),
      }
    case 'text':
      // A masked input holds a secret, so its current value is never shown;
      // the action still receives it when the user leaves the input alone.
      return {
        kind: 'text',
        id: knob.id,
        label: knob.label,
        ...(knob.value !== undefined && !knob.masked
          ? { value: knob.value }
          : {}),
        ...(knob.placeholder !== undefined
          ? { placeholder: knob.placeholder }
          : {}),
        ...(knob.masked ? { masked: true } : {}),
        ...(knob.required ? { required: true } : {}),
      }
  }
}

/**
 * The confirmation an action must pass before it runs, or undefined. An
 * irreversible action always has one, even when its definition (built
 * outside the type checker) names none.
 */
export function confirmationOf(
  action: ActionDefinition,
): MenuConfirmation | undefined {
  if (action.irreversible === true)
    return {
      message: action.confirm || DEFAULT_IRREVERSIBLE_CONFIRMATION,
      irreversible: true,
    }
  if (action.confirm) return { message: action.confirm, irreversible: false }
  return undefined
}

function projectAction(action: ActionDefinition): MenuAction {
  const confirm = confirmationOf(action)
  return {
    id: action.id,
    label: action.label,
    ...(action.description !== undefined
      ? { description: action.description }
      : {}),
    ...(action.group !== undefined ? { group: String(action.group) } : {}),
    knobs: (action.knobs ?? []).map(projectKnob),
    ...(confirm ? { confirm } : {}),
  }
}

/** The account fields a renderer may show; see `MenuAccount`. */
export function projectAccount(account: MenuAccount): MenuAccount {
  return {
    id: account.id,
    ...(account.label !== undefined ? { label: account.label } : {}),
    enabled: account.enabled,
    type: account.type,
    ...(account.identity !== undefined ? { identity: account.identity } : {}),
  }
}

function projectItem(item: ResolvedItem): MenuItem {
  return {
    id: item.id,
    label: item.label,
    ...(item.detail !== undefined ? { detail: item.detail } : {}),
    ...(item.group !== undefined ? { group: String(item.group) } : {}),
    ...(item.status !== undefined ? { status: String(item.status) } : {}),
    ...(item.account ? { account: projectAccount(item.account) } : {}),
    ...(item.facts !== undefined ? { facts: item.facts } : {}),
    actions: (item.actions ?? []).map(projectAction),
  }
}

function projectSection(section: ResolvedSection): MenuSection {
  const { content } = section
  return {
    id: section.id,
    slot: section.slot,
    title: section.title,
    lines: (content.lines ?? []).map(String),
    items: (content.items ?? []).map(projectItem),
    actions: (content.actions ?? []).map(projectAction),
    ...(content.facts !== undefined ? { facts: content.facts } : {}),
  }
}

function projectMenu(
  command: string,
  title: string,
  sections: readonly ResolvedSection[],
): CommandMenuModel {
  return { command, title, sections: sections.map(projectSection) }
}

/** The payload a host's TUI receives when the slash command opens. */
export function dialogPayload(
  command: string,
  title: string,
  sections: readonly ResolvedSection[],
  seam: SeamContext,
): CommandDialogPayload {
  return sealed(
    { command, menu: projectMenu(command, title, sections) },
    command,
    seam,
    sectionPublicValues(sections),
  )
}

/** How an apply ended, before the seam turns it into a payload. */
export interface ApplyOutcome {
  ok: boolean
  text: string
  /** Present on every failure. */
  code?: string
  needsConfirmation?: boolean
  /** Public values `text` may show; see `ActionOutcome.publicValues`. */
  publicValues?: readonly string[]
}

export const ACTION_CHANGED: ApplyOutcome = {
  ok: false,
  code: 'changed',
  text: 'That selection changed. Choose again from the refreshed menu.',
}

/** An apply's result: the message and the refreshed menu. */
export function applyResult(
  command: string,
  title: string,
  sections: readonly ResolvedSection[],
  outcome: ApplyOutcome,
  seam: SeamContext,
): CommandApplyResult {
  const inSections = sectionPublicValues(sections)
  return sealed(
    {
      command,
      ok: outcome.ok,
      text: String(outcome.text),
      ...(!outcome.ok && outcome.code !== undefined
        ? { code: CODE_SHAPE.test(outcome.code) ? outcome.code : 'refused' }
        : {}),
      ...(outcome.needsConfirmation ? { needsConfirmation: true } : {}),
      menu: projectMenu(command, title, sections),
    },
    command,
    seam,
    (path) =>
      path === 'payload.text' ? outcome.publicValues : inSections(path),
  )
}
