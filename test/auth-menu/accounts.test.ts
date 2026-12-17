import { beforeEach, describe, expect } from 'bun:test'
import {
  type AccountMenuOptions,
  accountMenuActions,
  MENU_DISABLE_REASON,
  runAccountMenu,
} from '../../src/auth-menu/accounts.js'
import type { LoginAccount, MenuLogin } from '../../src/auth-menu/login.js'
import {
  VAULT_HOST_CONNECT_REFUSAL,
  VAULT_HOST_STATUS,
} from '../../src/claustrum/index.js'
import { quotaCodec } from '../../src/quota/index.js'
import { POOL_KEY } from '../../src/store/index.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import { phaseClock } from '../fixtures/phase-clock.js'
import { oauth, type Scenario, scenarioSync } from '../store/helpers.js'
import { choose, fakeTerminal, KEY, NO, YES } from './helpers.js'

const hooks = lifetimeHooks()
const { afterEach, test } = hooks

let s: Scenario
// Synchronous setup: an awaited setup can resume after Bun has moved on to
// the next test and replace that test's scenario.
beforeEach(() => {
  s = scenarioSync('auth-menu-')
})
afterEach(() => s.cleanup())

/** Local-mode action order with a login and no doctor checks. */
const LOCAL = {
  add: 0,
  reauth: 1,
  remove: 2,
  toggle: 3,
  quotas: 4,
  deleteAll: 5,
} as const

test('hosted account menu shows Served by Thalamus and offers no local actions', async () => {
  const previous = process.env.CORTEXKIT_VAULT_HOST
  process.env.CORTEXKIT_VAULT_HOST = 'thalamus'
  try {
    const extra = {
      id: 'plugin-action',
      label: 'Plugin action',
      run: async () => {},
    }
    const actions = await accountMenuActions({
      title: 'Example accounts',
      store: s.open(),
      custody: () => false,
      login: loginReturning({ credential: oauth('unused') }),
      extraActions: [extra],
    })
    expect(actions.map((action) => action.id)).toEqual([
      'list-accounts',
      'toggle-account',
      'check-quotas',
      'plugin-action',
    ])
    const listing = menu(choose(0), { custody: () => false })
    await listing.run()
    expect(listing.fake.text()).toContain(VAULT_HOST_STATUS)
    expect(listing.fake.text()).not.toContain(VAULT_HOST_CONNECT_REFUSAL)
    expect(VAULT_HOST_STATUS).toBe('Served by Thalamus')
  } finally {
    if (previous === undefined) delete process.env.CORTEXKIT_VAULT_HOST
    else process.env.CORTEXKIT_VAULT_HOST = previous
  }
})

async function seed(ids: readonly string[]) {
  const store = s.open()
  for (const id of ids)
    await store.add({
      id,
      credential: oauth(`refresh-${id}`),
      identity: `acct-${id}`,
    })
}

async function rosterIds(): Promise<string[]> {
  return (await s.config()).accounts.map((row: { id: string }) => row.id)
}

function loginReturning(account: LoginAccount): MenuLogin {
  return {
    begin: async () => ({
      url: 'https://auth.example/browser',
      instructions: 'Browser instructions',
      completion: Promise.resolve(account),
    }),
    openBrowser: () => true,
  }
}

function menu(
  keys: readonly string[],
  overrides: Partial<AccountMenuOptions> = {},
) {
  const fake = fakeTerminal(keys)
  const options: AccountMenuOptions = {
    title: 'Example accounts',
    store: s.open(),
    terminal: fake.terminal,
    login: loginReturning({ credential: oauth('refresh-new') }),
    ...overrides,
  }
  return { fake, run: () => runAccountMenu(options) }
}

const protectMain: AccountMenuOptions['protect'] = (id) =>
  id === 'main' ? 'main is the account the host signs in with' : undefined

describe('OpenCode auth menu', () => {
  test('opening and cancelling the menu performs no network calls', async () => {
    await seed(['fallback'])
    const before = await s.bytes()
    let networkCalls = 0
    const { run } = menu([KEY.ctrlC], {
      login: {
        begin: async () => {
          networkCalls += 1
          throw new Error('unexpected network call')
        },
      },
      pollQuota: async () => {
        networkCalls += 1
        throw new Error('unexpected network call')
      },
    })

    expect(await run()).toEqual({ status: 'cancelled' })
    expect(networkCalls).toBe(0)
    expect(await s.bytes()).toEqual(before)
  })

  test('Add account falls back to device flow when the browser opener throws', async () => {
    await seed(['existing'])
    const starts: boolean[] = []
    const login: MenuLogin = {
      begin: async (options) => {
        starts.push(options.headless)
        if (options.headless) {
          return {
            url: 'https://auth.example/device',
            instructions: 'Enter code: DEVICE-CODE',
            completion: Promise.resolve({
              id: 'device-account',
              credential: oauth('refresh-device'),
              identity: 'acct-device',
            }),
          }
        }
        return {
          url: 'https://auth.example/browser',
          instructions: 'Browser instructions',
          completion: new Promise<LoginAccount>((_resolve, reject) => {
            options.signal?.addEventListener('abort', () =>
              reject(new Error('Login cancelled')),
            )
          }),
        }
      },
      openBrowser: () => {
        throw new Error('no browser')
      },
    }
    const { fake, run } = menu(choose(LOCAL.add), { login })

    expect(await run()).toEqual({ status: 'ran', action: 'add-account' })

    expect(starts).toEqual([false, true])
    expect(fake.text()).toContain('https://auth.example/device')
    expect(fake.text()).toContain('Enter code: DEVICE-CODE')
    expect(fake.text()).toContain('Added account device-account.')
    expect(await rosterIds()).toEqual(['existing', 'device-account'])
    expect((await s.state()).accounts['device-account'].refresh).toBe(
      'refresh-device',
    )
  })

  test('Delete all removes every non-main raw id and prunes matching state', async () => {
    await seed(['main', 'a', 'b'])
    const { fake, run } = menu([KEY.up, KEY.enter, ...YES], {
      protect: protectMain,
    })

    expect(await run()).toEqual({ status: 'ran', action: 'delete-all' })

    expect(await rosterIds()).toEqual(['main'])
    const config = await s.config()
    expect(Object.keys(config[POOL_KEY].rows)).toEqual(['main'])
    expect(Object.keys((await s.state()).accounts)).toEqual(['main'])
    expect(fake.text()).toContain('Deleted 2 account(s).')
    expect(fake.text()).toContain(
      'Kept: main (main is the account the host signs in with).',
    )
  })

  test('declining Delete all leaves both files byte-unchanged', async () => {
    await seed(['main', 'a'])
    const before = await s.bytes()
    const { run } = menu([KEY.up, KEY.enter, ...NO], { protect: protectMain })

    expect(await run()).toEqual({ status: 'declined', action: 'delete-all' })
    expect(await s.bytes()).toEqual(before)
  })
})

describe('account actions', () => {
  test('Remove keeps a protected account and removes another after confirmation', async () => {
    await seed(['main', 'spare'])

    const protectedRun = menu([...choose(LOCAL.remove), KEY.enter, ...YES], {
      protect: protectMain,
    })
    await protectedRun.run()
    expect(protectedRun.fake.text()).toContain(
      'Account main was kept: main is the account the host signs in with',
    )
    expect(await rosterIds()).toEqual(['main', 'spare'])

    const declined = menu([...choose(LOCAL.remove), ...choose(1), ...NO])
    await declined.run()
    expect(await rosterIds()).toEqual(['main', 'spare'])

    const removed = menu([...choose(LOCAL.remove), ...choose(1), ...YES], {
      protect: protectMain,
    })
    await removed.run()
    expect(removed.fake.text()).toContain('Removed account spare.')
    expect(await rosterIds()).toEqual(['main'])
  })

  test('enable or disable toggles the chosen account through the store', async () => {
    await seed(['a', 'b'])

    await menu([...choose(LOCAL.toggle), ...choose(1)]).run()
    let load = await s.open().read()
    if (load.status !== 'ready') throw new Error(load.status)
    expect(load.rows.map((row) => [row.id, row.enabled])).toEqual([
      ['a', true],
      ['b', false],
    ])
    expect(load.rows[1]?.disabledReason).toBe(MENU_DISABLE_REASON)

    await menu([...choose(LOCAL.toggle), ...choose(1)]).run()
    load = await s.open().read()
    if (load.status !== 'ready') throw new Error(load.status)
    expect(load.rows.map((row) => row.enabled)).toEqual([true, true])
  })

  test('Re-authenticate replaces the chosen account credential', async () => {
    await seed(['a', 'b'])
    const { fake, run } = menu([...choose(LOCAL.reauth), ...choose(1)], {
      login: loginReturning({
        credential: oauth('refresh-b-again'),
        identity: 'acct-b',
      }),
    })

    await run()

    expect(fake.text()).toContain('Updated the sign-in of account b.')
    const state = await s.state()
    expect(state.accounts.b.refresh).toBe('refresh-b-again')
    expect(state.accounts.a.refresh).toBe('refresh-a')
  })

  test('Re-authenticate refuses a sign-in as a different account', async () => {
    await seed(['a'])
    const before = await s.bytes()
    const { fake, run } = menu([...choose(LOCAL.reauth), KEY.enter], {
      login: loginReturning({
        credential: oauth('refresh-other'),
        identity: 'acct-other',
      }),
    })

    await run()

    expect(fake.text()).toContain(
      'That sign-in is a different account from a; nothing was changed.',
    )
    expect(await s.bytes()).toEqual(before)
  })

  test('Check quotas polls each account once and prints its windows from the store', async () => {
    const clock = phaseClock('Check quotas failure phases', 5_000)
    try {
      const quotaStore = () =>
        s.open({
          quota: quotaCodec,
          onStep: (step, info) => clock.mark(step, { ...info }),
        })
      const store = quotaStore()
      for (const id of ['a', 'b'])
        await clock.span('store-add', { id }, () =>
          store.add({
            id,
            credential: oauth(`refresh-${id}`),
            identity: `acct-${id}`,
          }),
        )
      const recordQuota = store.recordQuota.bind(store)
      store.recordQuota = (...args) =>
        clock.span('store-record-quota', { id: args[0] }, () =>
          recordQuota(...args),
        )
      const read = store.read.bind(store)
      store.read = (...args) =>
        clock.span('store-read', {}, () => read(...args))
      const polled: string[] = []
      // Two days before the reset, a minute after the poll's reading.
      const now = Date.parse('2029-12-30T00:00:00.000Z')
      const { fake, run } = menu(choose(LOCAL.quotas), {
        store,
        now: () => now,
        pollQuota: (row) =>
          clock.span('poll', { id: row.id }, async () => {
            polled.push(row.id)
            if (row.id === 'b') throw new Error('HTTP 503')
            return {
              checkedAt: now - 60_000,
              readings: [
                {
                  label: 'primary',
                  usedPercent: 42,
                  windowMinutes: 300,
                  resetsAt: '2030-01-01T00:00:00.000Z',
                },
              ],
            }
          }),
      })
      const write = fake.terminal.output.write.bind(fake.terminal.output)
      fake.terminal.output.write = (text) => {
        clock.mark('print-start', { bytes: Buffer.byteLength(text) })
        try {
          return write(text)
        } finally {
          clock.mark('print-end')
        }
      }

      expect(await clock.span('menu', {}, run)).toEqual({
        status: 'ran',
        action: 'check-quotas',
      })

      expect(polled).toEqual(['a', 'b'])
      expect(fake.text()).toContain('a:\n  5h 58% left, resets 2d\n')
      expect(fake.text()).toContain(
        'b:\n  quota check failed: HTTP 503\n  no quota reading yet\n',
      )
      const load = await clock.span('verification-read', {}, () =>
        quotaStore().read(),
      )
      if (load.status !== 'ready') throw new Error(load.status)
      expect(load.rows[0]?.quota).toMatchObject({
        limits: [{ label: 'primary', usedPercent: 42 }],
      })
      clock.succeeded()
    } finally {
      clock.finish()
    }
  })

  test('custody mode lists accounts read-only with enable and disable', async () => {
    await seed(['vaulted'])
    const options: AccountMenuOptions = {
      title: 'Example accounts',
      store: s.open(),
      login: loginReturning({ credential: oauth('refresh-new') }),
      doctor: [{ id: 'none', run: () => [] }],
    }

    const local = await accountMenuActions(options)
    expect(local.map((action) => action.id)).toEqual([
      'add-account',
      'reauthenticate',
      'remove-account',
      'toggle-account',
      'check-quotas',
      'doctor',
      'delete-all',
    ])

    const custody = await accountMenuActions({
      ...options,
      custody: () => true,
    })
    expect(custody.map((action) => action.id)).toEqual([
      'list-accounts',
      'toggle-account',
      'check-quotas',
      'doctor',
    ])

    const listing = menu(choose(0), { custody: () => true })
    await listing.run()
    expect(listing.fake.text()).toContain('Accounts come from the vault')
    expect(listing.fake.text()).toContain('vaulted: enabled\n')
  })
})
