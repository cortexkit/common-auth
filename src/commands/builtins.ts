// The four sections every plugin gets from the library: Accounts, Quota,
// Routing and Limits. They read the pool and the plugin's settings through
// the store and write only through store operations, so a menu action takes
// the same locks as any other writer of those files.

import { createHmac, randomBytes } from 'node:crypto'
import {
  formatQuota,
  isQuotaMap,
  type ProjectedQuota,
  projectQuota,
  quotaWindowName,
} from '../quota/index.js'
import {
  DEFAULT_FORMER_MAIN_ID,
  orderForPlacement,
  resolveRoutingMode,
} from '../routing/index.js'
import type {
  AddInput,
  AddResult,
  PoolLoad,
  PoolLockSpec,
  PoolRow,
  PoolSettings,
  PoolStore,
  RemoveOptions,
  SettingsMutator,
} from '../store/index.js'
import type {
  ActionDefinition,
  CommandInvocation,
  KnobValues,
  MenuAccount,
  MenuChoice,
  MenuKnob,
} from './model.js'
import {
  ACTION_CHANGED,
  CommandError,
  projectFailure,
  type ResolvedItem,
  type ResolvedSection,
} from './seam.js'

/**
 * What a plugin's login hands back. `ready` adds the account now. `pending`
 * means the user must finish somewhere else (a browser, a device code):
 * `message` tells them how, and the account is added when `completion`
 * settles, with the result sent to the invocation that started it.
 */
export type LoginOutcome =
  | { status: 'ready'; account: AddInput }
  | {
      status: 'pending'
      message: string
      /** Resolves with the account to add, or undefined when the user gave up. */
      completion: Promise<AddInput | undefined>
    }
  | { status: 'cancelled'; message?: string }

export interface AccountsSectionOptions {
  /** What to show as an account's identity; defaults to its recorded identity. */
  describeIdentity?(row: PoolRow): string | undefined
  /** The plugin's login; without it the section offers no add action. */
  login?: {
    label?: string
    knobs?: MenuKnob[]
    run(
      values: KnobValues,
      invocation: CommandInvocation,
    ): Promise<LoginOutcome>
  }
  /** Passed to `store.remove`: a reason refuses removing that id. */
  protect?: RemoveOptions['protect']
}

export interface QuotaSectionOptions {
  /** The quota scope to show (`all` or a model family); defaults to `all`. */
  scope?: string
  /**
   * Checks quota now for the named rows. Without it, the menu asks the store
   * for a reading of each row and waits for the pulls to settle.
   */
  check?(ids: readonly string[], invocation: CommandInvocation): Promise<void>
}

export interface RoutingSectionOptions {
  /**
   * Show how long the plugin may wait for the current account's limit to
   * reset before switching. Opt in only when the plugin supports that policy.
   */
  sameAccountWait?: boolean
  /**
   * Further `routing.mode` values the plugin routes as `ordered` with the
   * former main row moved (`main-first`, `fallback-first`), offered between
   * `ordered` and `sticky-balanced`.
   */
  orderedVariants?: MenuChoice[]
  formerMainId?: string
  /**
   * The vault accounts' routing order, for a plugin that can run in vault
   * mode. Called on each build; return the order while the plugin routes
   * through vault accounts and undefined otherwise. While it returns one, the
   * section shows and sets the vault accounts' order (by the name the menu
   * shows for each account) instead of the pool roster's. Wire it to
   * `ClaustrumConsumer.snapshot()` and `ClaustrumConsumer.reorder`, or to
   * `readVaultRoster` and `reorderVaultRoster` for a plugin without a
   * consumer.
   */
  vaultOrder?: () =>
    | VaultRoutingOrder
    | undefined
    | Promise<VaultRoutingOrder | undefined>
}

/**
 * The order vault accounts are tried in, as the Routing section reads and
 * sets it in vault mode. Shaped after `/claustrum`'s roster, without
 * importing it, so the menu does not need the vault client.
 */
export interface VaultRoutingOrder {
  /**
   * Every vault roster row, in roster (routing) order: its route id and the
   * name the plugin shows for that account (the roster row's `label`, or its
   * email). Route ids are long and opaque, so the section shows and accepts
   * labels; a route id is still accepted wherever a label is.
   */
  rows: readonly { id: string; label: string }[]
  /**
   * Sets the order. `ids` are route ids, every one exactly once. Forward the
   * shown `expectedOrder` to `ClaustrumConsumer.reorder` or `reorderVaultRoster`
   * so they can refuse a concurrent change without writing.
   */
  reorder(
    ids: readonly string[],
    options?: { expectedOrder?: readonly string[] },
  ): Promise<{
    ids: readonly string[]
    outcome: 'reordered' | 'unchanged' | 'conflict'
  }>
}

export interface LimitsSectionOptions {
  /**
   * The quota window labels a floor can be set for. Defaults to every label
   * the pool's quota readings carry, or `primary` when there are none.
   */
  labels?: readonly string[]
}

/**
 * Where the Routing and Limits sections read and write the settings they show
 * (`routing.mode`, `routing.maxSameAccountWait`, `killswitch.enabled`,
 * `killswitch.accounts`). Without a port they use the account store's own
 * settings through `readSettings` and `updateSettings`. A plugin that moved
 * its settings to its own file (`./settings`) passes a port that translates
 * this store-shaped view to that file.
 */
export interface BuiltinSettingsPort {
  /** The current settings, in the store's settings shape. */
  read(): Promise<PoolSettings>
  /**
   * Apply one menu change. `mutator` gets a private copy in the store's shape
   * and edits it in place or returns the whole next object, as with
   * `updateSettings`. A refusal is thrown and shown as the action's failure.
   */
  update(mutator: SettingsMutator): Promise<void>
}

export interface BuiltinOptions {
  store: PoolStore
  extraLocks?: readonly PoolLockSpec[]
  settings?: BuiltinSettingsPort
  now: () => number
  onSettingsReadError?: (error: unknown) => void
  accounts?: AccountsSectionOptions
  quota?: QuotaSectionOptions
  routing?: RoutingSectionOptions
  limits?: LimitsSectionOptions
}

/** `disabledReason` recorded when the user disables an account from the menu. */
export const MENU_DISABLED_REASON = 'disabled from the command menu'

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function record(value: unknown): Record<string, unknown> {
  return isRecord(value) ? { ...value } : {}
}

/** The rows the menu can name: one per id, in roster order. */
function distinctRows(load: PoolLoad): PoolRow[] {
  if (load.status !== 'ready') return []
  const seen = new Set<string>()
  return load.rows.filter((row) => {
    if (seen.has(row.id)) return false
    seen.add(row.id)
    return true
  })
}

function rowName(row: PoolRow, identity: string | undefined): string {
  return row.label ?? identity ?? row.id
}

function projected(row: PoolRow, scope: string): ProjectedQuota | undefined {
  return isQuotaMap(row.quota) ? projectQuota(row.quota, scope) : undefined
}

/** Real plurals for counts in summaries: `1 account`, `3 accounts`. */
function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`
}

/** The header every section's own actions are listed under. */
const ACTIONS_GROUP = 'Actions'

function rowGeneration({ id, credentialEpoch }: PoolRow) {
  return { id, credentialEpoch: credentialEpoch ?? null }
}

function rowActions(
  row: PoolRow,
  actions: ActionDefinition[],
): ActionDefinition[] {
  // Hosts already echo action ids. Bind each one to the account key and
  // credential generation the user saw, not to a label, identity or token.
  const pin = Buffer.from(
    JSON.stringify([row.id, row.credentialEpoch ?? null]),
  ).toString('base64url')
  return actions.map((action) => ({ ...action, id: `row:${action.id}:${pin}` }))
}

const orderKey = randomBytes(32)

function orderActionId(snapshot: unknown): string {
  // A keyed digest binds the prompt to its ordered roster and label mapping
  // without putting vault labels (which can be email addresses) on the wire.
  const pin = createHmac('sha256', orderKey)
    .update(JSON.stringify(snapshot))
    .digest('base64url')
  return `order:${pin}`
}

function loadProblem(load: PoolLoad): string | undefined {
  if (load.status === 'pending-migration')
    return 'The account pool has not been migrated yet.'
  if (load.status === 'error')
    return `The ${load.file} file cannot be read: ${load.reason}`
  return undefined
}

function addedText(name: string, result: AddResult): string {
  switch (result.outcome) {
    case 'added':
      return `Added ${name}.`
    case 'added-disabled':
      return `Added ${name}, disabled: another enabled account has the same identity.`
    case 'completed':
      return `Finished adding ${name}.`
    case 'rotated':
      return `${name} was already in the pool; its credential was updated.`
    case 'exists':
      return `${name} was already in the pool; its credential is unchanged.`
  }
}

/**
 * What the user is told about a failed late login: the projected message,
 * never the exception's own text, which can quote the login's request.
 */
function failureMessage(error: unknown): string {
  return projectFailure(error).text
}

/** What every built-in section reads, once per build. */
interface Snapshot {
  load: PoolLoad
  rows: PoolRow[]
  settings?: PoolSettings
  /** Set while the plugin routes through vault accounts. */
  vault?: VaultRoutingOrder
}

/** The plugin's settings port, or one over the account store's own settings. */
function settingsPort(
  options: BuiltinOptions,
  row?: PoolRow,
): BuiltinSettingsPort {
  if (options.settings) return options.settings
  const { store, extraLocks } = options
  const locks = extraLocks ? { extraLocks } : {}
  return {
    async read() {
      const read = await store.readSettings()
      if (read.status === 'error') throw new Error(read.reason)
      return read.settings
    },
    async update(mutator) {
      await store.updateSettings(mutator, {
        ...locks,
        ...(row ? { expectedRow: rowGeneration(row) } : {}),
      })
    },
  }
}

async function snapshot(options: BuiltinOptions): Promise<Snapshot> {
  const { store } = options
  const load = await store.read()
  // Missing settings use defaults, but an unreadable file must not make
  // those defaults look like the user's saved settings.
  let settings: PoolSettings | undefined
  try {
    settings = await settingsPort(options).read()
  } catch (error) {
    options.onSettingsReadError?.(error)
  }
  const vault = settings ? await options.routing?.vaultOrder?.() : undefined
  return {
    load,
    rows: distinctRows(load),
    ...(settings ? { settings } : {}),
    ...(vault ? { vault } : {}),
  }
}

function accountView(
  row: PoolRow,
  options: BuiltinOptions,
): { account: MenuAccount; name: string } {
  const identity = options.accounts?.describeIdentity
    ? options.accounts.describeIdentity(row)
    : row.identity
  // Copy only the fields the menu shows: the store row also carries its
  // credential and fingerprint, which must never reach a payload.
  const account: MenuAccount = {
    id: row.id,
    ...(row.label !== undefined ? { label: row.label } : {}),
    enabled: row.enabled,
    type: row.type,
    ...(identity !== undefined ? { identity } : {}),
  }
  return { account, name: rowName(row, identity) }
}

function accountsSection(
  options: BuiltinOptions,
  snap: Snapshot,
): ResolvedSection {
  const { store, extraLocks } = options
  const locks = extraLocks ? { extraLocks } : {}
  const ids = snap.rows.map((row) => row.id)
  const roster = snap.rows.map(rowGeneration)
  const problem = loadProblem(snap.load)
  const enabledCount = snap.rows.filter((row) => row.enabled).length
  const items: ResolvedItem[] = snap.rows.map((row, index) => {
    const { account, name } = accountView(row, options)
    const write = {
      ...locks,
      expectedCredentialEpoch: row.credentialEpoch ?? null,
    }
    // An Accounts row shows only the credential type, identity and any
    // disabled reason; the account's quota windows are shown in the Quota
    // section instead, so this row fits one line.
    const detail = [
      row.type === 'api' ? 'API key' : 'OAuth',
      ...(account.identity !== undefined ? [account.identity] : []),
      ...(!row.invalid && !row.enabled && row.disabledReason
        ? [`disabled: ${row.disabledReason}`]
        : []),
    ].join(' · ')
    const status = row.invalid
      ? 'invalid'
      : row.enabled
        ? 'enabled'
        : 'disabled'
    const actions: ActionDefinition[] = []
    if (!row.invalid && row.enabled)
      actions.push({
        id: 'disable',
        label: 'Disable',
        run: async () => {
          await store.disable(row.id, MENU_DISABLED_REASON, write)
          return `Disabled ${name}.`
        },
      })
    if (!row.invalid && !row.enabled)
      actions.push({
        id: 'enable',
        label: 'Enable',
        run: async () => {
          await store.enable(row.id, write)
          return `Enabled ${name}.`
        },
      })
    if (ids.length > 1)
      actions.push({
        id: 'move',
        label: 'Move',
        knobs: [
          {
            kind: 'choice',
            id: 'position',
            label: 'Position',
            choices: ids.map((_, at) => ({
              value: String(at + 1),
              label: String(at + 1),
            })),
            value: String(index + 1),
          },
        ],
        run: async ({ values }) => {
          const position = Number(values.position)
          const order = ids.filter((id) => id !== row.id)
          order.splice(position - 1, 0, row.id)
          const result = await store.reorder(order, {
            ...locks,
            expectedRows: roster,
          })
          return result.outcome === 'unchanged'
            ? `${name} is already at position ${position}.`
            : `Moved ${name} to position ${position}.`
        },
      })
    actions.push({
      id: 'remove',
      label: 'Remove',
      irreversible: true,
      confirm: `Remove ${name}? Its stored credential is deleted.`,
      run: async () => {
        await store.remove(row.id, {
          ...write,
          ...(options.accounts?.protect
            ? { protect: options.accounts.protect }
            : {}),
        })
        return `Removed ${name}.`
      },
    })
    return {
      id: row.id,
      label: name,
      detail,
      group: 'Accounts',
      status,
      account,
      actions: rowActions(row, actions),
    }
  })

  const login = options.accounts?.login
  const actions: ActionDefinition[] = []
  if (login && !problem)
    actions.push({
      id: 'add',
      label: login.label ?? 'Add account',
      group: ACTIONS_GROUP,
      knobs: login.knobs ?? [],
      run: async ({ values, invocation }) => {
        const outcome = await login.run(values, invocation)
        if (outcome.status === 'cancelled')
          return { ok: false, text: outcome.message ?? 'Login cancelled.' }
        if (outcome.status === 'ready') {
          const result = await store.add(outcome.account, locks)
          return addedText(outcome.account.label ?? result.id, result)
        }
        // The login finishes after this call returns: add the account then,
        // and send the outcome to the invocation that started the login.
        void outcome.completion
          .then(
            async (account) => {
              if (!account) {
                invocation.notify('Login cancelled.', 'warning')
                return
              }
              const result = await store.add(account, locks)
              invocation.notify(addedText(account.label ?? result.id, result))
            },
            (error) => {
              invocation.notify(
                `Adding the account failed: ${failureMessage(error)}`,
                'error',
              )
            },
          )
          .catch((error) => {
            invocation.notify(
              `Adding the account failed: ${failureMessage(error)}`,
              'error',
            )
          })
        return outcome.message
      },
    })

  return {
    id: 'accounts',
    slot: 'accounts',
    title: 'Accounts',
    content: {
      lines: problem
        ? [problem]
        : [
            snap.rows.length === 0
              ? 'No accounts yet'
              : `${count(snap.rows.length, 'account')}, ${enabledCount} enabled`,
          ],
      items: problem ? [] : items,
      actions,
    },
  }
}

function quotaSection(
  options: BuiltinOptions,
  snap: Snapshot,
): ResolvedSection {
  const scope = options.quota?.scope ?? 'all'
  const now = options.now()
  // A scoped menu names its model family in the header, since the quota
  // shown is that family's view of each account.
  const group = scope === 'all' ? 'Accounts' : `Accounts · ${scope}`
  // Checking quota asks the provider for a fresh reading. A plugin that
  // polls its accounts itself (its own HTTP quota call) supplies
  // `quota.check`; otherwise each row's reading is requested from the store,
  // which runs the plugin's pull for that row. Checking one account and
  // checking all use the same path.
  const check = async (
    ids: readonly string[],
    invocation: CommandInvocation,
  ): Promise<void> => {
    if (options.quota?.check) await options.quota.check(ids, invocation)
    else {
      for (const id of ids) options.store.requestReading(id)
      await options.store.pullsSettled()
    }
  }
  // Only a routing candidate (enabled, valid and holding a credential) is a
  // row, because a row must do something when chosen and its action checks
  // that account's quota. Any other account becomes a read-only line naming
  // why it can't be checked (disabled, invalid, no credential), followed by
  // its last stored quota reading.
  const candidates = snap.rows.filter((row) => row.candidate)
  const items: ResolvedItem[] = candidates.map((row) => {
    const { account, name } = accountView(row, options)
    const quota = projected(row, scope)
    return {
      id: row.id,
      label: name,
      group,
      status: formatQuota(quota, { now, form: 'compact' }),
      detail: formatQuota(quota, { now, form: 'full' }),
      account,
      actions: rowActions(row, [
        {
          id: 'check',
          label: 'Check this account',
          run: async ({ invocation }) => {
            await check([row.id], invocation)
            return `Checked quota for ${name}.`
          },
        },
      ]),
    }
  })
  const unchecked = snap.rows
    .filter((row) => !row.candidate)
    .map((row) => {
      const { name } = accountView(row, options)
      const reason = row.invalid
        ? 'invalid'
        : !row.enabled
          ? 'disabled'
          : row.credential === undefined
            ? 'no credential'
            : 'unavailable'
      const quota = formatQuota(projected(row, scope), {
        now,
        form: 'compact',
      })
      return `${name} (${reason}): ${quota}`
    })
  const actions: ActionDefinition[] = []
  if (candidates.length > 0)
    actions.push({
      id: 'check',
      label: 'Check now',
      description: 'Checks every account that can be checked.',
      group: ACTIONS_GROUP,
      run: async ({ invocation }) => {
        const ids = candidates.map((row) => row.id)
        await check(ids, invocation)
        return `Checked quota for ${count(ids.length, 'account')}.`
      },
    })
  return {
    id: 'quota',
    slot: 'quota',
    title: 'Quota',
    content: {
      lines: snap.rows.length === 0 ? ['No accounts yet'] : unchecked,
      items,
      actions,
    },
  }
}

/**
 * Sets the vault order. The roster's own refusal of the list (`invalid-order`:
 * an account left out, which it counts without naming) is shown with its own
 * message; any other failure is projected as usual. The kind is read from
 * the error object so the menu does not import the vault client.
 */
async function reorderVault(
  vault: VaultRoutingOrder,
  order: readonly string[],
  expectedOrder: readonly string[],
): ReturnType<VaultRoutingOrder['reorder']> {
  try {
    return await vault.reorder(order, { expectedOrder })
  } catch (error) {
    if (
      error instanceof Error &&
      error.name === 'ClaustrumConsumerError' &&
      (error as { kind?: unknown }).kind === 'invalid-order'
    )
      throw new CommandError('vault-invalid-order', error.message, {
        cause: error,
      })
    throw error
  }
}

function invalidVaultOrder(message: string): CommandError {
  return new CommandError('vault-invalid-order', message)
}

/**
 * How the Routing section names vault accounts: by label, since route ids
 * are long and opaque. A typed entry may be a label or a route id, and must
 * name exactly one account. Refusals quote only the entry the user typed.
 */
function vaultNames(vault: VaultRoutingOrder) {
  const rows = vault.rows.map((row) => ({
    id: row.id,
    label: row.label.trim() || row.id,
  }))
  const matches = (entry: string) =>
    rows.filter((row) => row.id === entry || row.label === entry)
  return {
    actionId: orderActionId(['vault', rows]),
    ids: rows.map((row) => row.id),
    nameOf: (id: string) => rows.find((row) => row.id === id)?.label ?? id,
    /**
     * What the order input starts with for an account: its label when
     * typing that label back names this account alone, else its route id
     * (two accounts sharing a label, or a label with a comma or line break
     * in it, either of which would split it into two entries).
     */
    entryOf: (id: string) => {
      const row = rows.find((entry) => entry.id === id)
      return row && !/[,\n]/.test(row.label) && matches(row.label).length === 1
        ? row.label
        : id
    },
    /** The route ids the typed entries name, in order; refuses before any write. */
    resolve: (entries: readonly string[]): string[] => {
      const ids: string[] = []
      for (const entry of entries) {
        const found = matches(entry)
        if (found.length === 0)
          throw invalidVaultOrder(`"${entry}" is not a vault account.`)
        if (found.length > 1)
          throw invalidVaultOrder(
            `"${entry}" matches more than one vault account; enter those accounts by route id.`,
          )
        const id = (found[0] as { id: string }).id
        if (ids.includes(id))
          throw invalidVaultOrder(
            `"${entry}" names an account already in the order.`,
          )
        ids.push(id)
      }
      return ids
    },
  }
}

function routingSection(
  options: BuiltinOptions,
  snap: Snapshot,
): ResolvedSection {
  if (!snap.settings)
    return {
      id: 'routing',
      slot: 'routing',
      title: 'Routing',
      content: { lines: ['The settings could not be read.'] },
    }
  const { store, extraLocks } = options
  const locks = extraLocks ? { extraLocks } : {}
  const port = settingsPort(options)
  const choices: MenuChoice[] = [
    { value: 'ordered', label: 'Ordered (roster order)' },
    ...(options.routing?.orderedVariants ?? []),
    { value: 'sticky-balanced', label: 'Sticky balanced' },
  ]
  const raw = record(snap.settings.routing).mode
  const current =
    typeof raw === 'string' && choices.some((choice) => choice.value === raw)
      ? raw
      : 'ordered'
  const resolved = resolveRoutingMode(current)
  // In vault mode routing tries the vault accounts, so their order is the
  // one shown and set here; the pool roster's order is not used.
  const vault = snap.vault ? vaultNames(snap.vault) : undefined
  const poolRoster = snap.rows.map(rowGeneration)
  const ids = vault ? vault.ids : snap.rows.map((row) => row.id)
  const nameOf = (id: string) => (vault ? vault.nameOf(id) : id)
  const tried = orderForPlacement(
    ids,
    resolved.placement,
    options.routing?.formerMainId ?? DEFAULT_FORMER_MAIN_ID,
  )
  const label =
    choices.find((choice) => choice.value === current)?.label ?? current
  const lines = [`Mode: ${label}`]
  if (ids.length > 0)
    lines.push(
      `${vault ? 'Vault account order' : 'Roster order'}: ${ids.map(nameOf).join(', ')}`,
    )
  if (resolved.mode === 'ordered' && tried.join() !== ids.join())
    lines.push(`Tried in order: ${tried.map(nameOf).join(', ')}`)
  const actions: ActionDefinition[] = [
    {
      id: 'mode',
      label: 'Change mode',
      group: ACTIONS_GROUP,
      knobs: [
        { kind: 'choice', id: 'mode', label: 'Mode', choices, value: current },
      ],
      run: async ({ values }) => {
        const mode = String(values.mode)
        await port.update((settings) => {
          settings.routing = { ...record(settings.routing), mode }
          return undefined
        })
        return `Routing mode set to ${choices.find((choice) => choice.value === mode)?.label ?? mode}.`
      },
    },
  ]
  if (ids.length > 1)
    actions.push({
      id: vault?.actionId ?? orderActionId(['pool', poolRoster]),
      label: 'Set order',
      group: ACTIONS_GROUP,
      knobs: [
        {
          kind: 'text',
          id: 'order',
          label: vault
            ? 'Vault accounts, first to last, separated by commas'
            : 'Account ids, first to last',
          value: vault ? ids.map(vault.entryOf).join(', ') : ids.join(', '),
          required: true,
        },
      ],
      run: async ({ values }) => {
        const text = String(values.order)
        // A vault label may contain spaces, so vault entries are separated by
        // commas or line breaks, not spaces; pool ids never contain spaces.
        const entries = text
          .split(vault ? /[,\n]+/ : /[\s,]+/)
          .map((entry) => entry.trim())
          .filter((entry) => entry.length > 0)
        // This action id already proved the shown label mapping is unchanged.
        // Convert typed labels once; the writer only ever receives route ids.
        const result =
          snap.vault && vault
            ? await reorderVault(snap.vault, vault.resolve(entries), ids)
            : await store.reorder(entries, {
                ...locks,
                expectedRows: poolRoster,
              })
        if (result.outcome === 'conflict') return ACTION_CHANGED
        return result.outcome === 'unchanged'
          ? 'The order is unchanged.'
          : `Order set to ${result.ids.map(nameOf).join(', ')}.`
      },
    })
  if (options.routing?.sameAccountWait) {
    const waitLabel = 'Longest wait on the same account'
    const waitChoices: MenuChoice[] = [
      { value: '0', label: "Don't wait" },
      { value: '15', label: '15 minutes' },
      { value: 'max', label: 'Until the cache expires' },
    ]
    const rawWait = record(snap.settings.routing).maxSameAccountWait
    const wait = String(rawWait === 0 || rawWait === 'max' ? rawWait : 15)
    const waitName = (value: string) =>
      waitChoices.find((choice) => choice.value === value)?.label ?? value
    lines.push(`${waitLabel}: ${waitName(wait)}`)
    actions.push({
      id: 'maxSameAccountWait',
      label: waitLabel,
      group: ACTIONS_GROUP,
      knobs: [
        {
          kind: 'choice',
          id: 'maxSameAccountWait',
          label: waitLabel,
          choices: waitChoices,
          value: wait,
        },
      ],
      run: async ({ values }) => {
        const value = String(values.maxSameAccountWait)
        const maxSameAccountWait = value === 'max' ? 'max' : Number(value)
        await port.update((settings) => {
          settings.routing = {
            ...record(settings.routing),
            maxSameAccountWait,
          }
          return undefined
        })
        return `${waitLabel} set to ${waitName(value)}.`
      },
    })
  }
  return {
    id: 'routing',
    slot: 'routing',
    title: 'Routing',
    content: { lines, actions },
  }
}

function floorLabels(options: BuiltinOptions, snap: Snapshot): string[] {
  if (options.limits?.labels) return [...options.limits.labels]
  const scope = options.quota?.scope ?? 'all'
  const labels: string[] = []
  for (const row of snap.rows)
    for (const limit of projected(row, scope)?.limits ?? [])
      if (!labels.includes(limit.label)) labels.push(limit.label)
  return labels.length > 0 ? labels : ['primary']
}

/**
 * The display name for each floor. A floor is keyed by the quota window
 * label the plugin stores readings under (`primary`, `five_hour`). When some
 * account's stored quota reading records that window's length, the floor is
 * shown under the same name `formatQuota` gives the window (`5h`, `7d`);
 * otherwise under the label itself. The settings file keeps the label.
 */
function floorNames(
  options: BuiltinOptions,
  snap: Snapshot,
): (label: string) => string {
  const scope = options.quota?.scope ?? 'all'
  const names = new Map<string, string>()
  for (const row of snap.rows)
    for (const limit of projected(row, scope)?.limits ?? [])
      if (limit.windowMinutes !== undefined && !names.has(limit.label))
        names.set(limit.label, quotaWindowName(limit))
  return (label) => names.get(label) ?? label
}

function limitsSection(
  options: BuiltinOptions,
  snap: Snapshot,
): ResolvedSection {
  if (!snap.settings)
    return {
      id: 'limits',
      slot: 'limits',
      title: 'Limits',
      content: { lines: ['The settings could not be read.'] },
    }
  const port = settingsPort(options)
  const killswitch = record(snap.settings.killswitch)
  const enabled = killswitch.enabled === true
  const floors = record(killswitch.accounts)
  const labels = floorLabels(options, snap)
  const nameOf = floorNames(options, snap)
  const state = enabled ? 'on' : 'off'
  const items: ResolvedItem[] = snap.rows.map((row) => {
    const { account, name } = accountView(row, options)
    const own = record(floors[row.id])
    const set = labels.filter((label) => typeof own[label] === 'number')
    return {
      id: row.id,
      label: name,
      group: `Floors · killswitch ${state}`,
      // A floor is the least "% left" the account may fall to.
      status:
        set.length === 0
          ? 'no floors'
          : set.map((label) => `${nameOf(label)} ≥${own[label]}%`).join(' · '),
      account,
      actions: rowActions(row, [
        {
          id: 'floors',
          label: 'Set floors',
          knobs: labels.map(
            (label): MenuKnob => ({
              kind: 'number',
              id: label,
              label: `Minimum % left for ${nameOf(label)}`,
              min: 0,
              max: 100,
              ...(typeof own[label] === 'number'
                ? { value: own[label] as number }
                : {}),
            }),
          ),
          run: async ({ values }) => {
            await settingsPort(options, row).update((settings) => {
              const next = record(settings.killswitch)
              const accounts = record(next.accounts)
              const mine = record(accounts[row.id])
              for (const label of labels) {
                const value = values[label]
                if (typeof value === 'number') mine[label] = value
                else if (value === null) delete mine[label]
              }
              if (Object.keys(mine).length > 0) accounts[row.id] = mine
              else delete accounts[row.id]
              if (Object.keys(accounts).length > 0) next.accounts = accounts
              else delete next.accounts
              settings.killswitch = next
              return undefined
            })
            return `Floors updated for ${name}.`
          },
        },
      ]),
    }
  })
  return {
    id: 'limits',
    slot: 'limits',
    title: 'Limits',
    content: {
      lines: [`Killswitch ${state}`],
      items,
      actions: [
        {
          id: 'killswitch',
          label: enabled ? 'Turn killswitch off' : 'Turn killswitch on',
          description:
            'With the killswitch on, an account whose quota falls below one of its floors is not used.',
          group: ACTIONS_GROUP,
          knobs: [
            {
              kind: 'toggle',
              id: 'enabled',
              label: 'Killswitch',
              // Renderers mark the saved setting as current, not the option
              // the action label is offering to switch to.
              value: enabled,
            },
          ],
          run: async ({ values }) => {
            const on = values.enabled === true
            await port.update((settings) => {
              settings.killswitch = {
                ...record(settings.killswitch),
                enabled: on,
              }
              return undefined
            })
            return `Killswitch ${on ? 'on' : 'off'}.`
          },
        },
      ],
    },
  }
}

/** The four built-in sections, in their fixed order, from one read of the store. */
export async function builtinSections(
  options: BuiltinOptions,
): Promise<ResolvedSection[]> {
  const snap = await snapshot(options)
  return [
    accountsSection(options, snap),
    quotaSection(options, snap),
    routingSection(options, snap),
    limitsSection(options, snap),
  ]
}
