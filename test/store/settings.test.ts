import { beforeEach, describe, expect, spyOn } from 'bun:test'
import * as fs from 'node:fs/promises'
import {
  readdir,
  rename,
  stat,
  unlink,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  type LockEvent,
  POOL_KEY,
  POOL_OWNED_KEYS,
  type PoolSettings,
  readPoolSettingsAt,
} from '../../src/store/index.js'
import {
  resetFileReadCacheClock,
  useFileReadCacheClock,
} from '../fixtures/file-read-cache-clock.js'
import { loadAccounts } from '../fixtures/legacy-openai-auth/accounts.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import {
  apiKey,
  oauth,
  rejectionOf,
  type Scenario,
  scenario,
} from './helpers.js'

const hooks = lifetimeHooks()
const { afterEach, it } = hooks

let s: Scenario
beforeEach(async () => {
  s = hooks.lifetime.manage(await scenario())
})
afterEach(() => s.cleanup())
afterEach(resetFileReadCacheClock)

async function populate() {
  const store = s.open()
  await store.add({ id: 'a', credential: oauth('r-a'), identity: 'acct-a' })
  await store.add({ id: 'k', credential: apiKey('key-k') })
  // `main` is a key the older openai-auth writer puts in the config;
  // settings writes must keep it.
  const config = await s.config()
  await s.writeConfig({
    ...config,
    main: { type: 'opencode' },
    logging: { level: 'info' },
  })
}

describe('readSettings', () => {
  it.skipIf(process.platform === 'win32')(
    'opens unchanged config only once and never opens state',
    async () => {
      await populate()
      const store = s.open()
      const reads = spyOn(fs, 'readFile')
      try {
        for (let i = 0; i < 3; i++)
          expect(await store.readSettings()).toEqual({
            status: 'ready',
            settings: {
              main: { type: 'opencode' },
              logging: { level: 'info' },
            },
          })
        expect(
          reads.mock.calls.filter(([path]) => path === s.configPath),
        ).toHaveLength(1)
        expect(
          reads.mock.calls.filter(([path]) => path === s.statePath),
        ).toHaveLength(0)
      } finally {
        reads.mockRestore()
      }
    },
  )

  it('observes config rename replacement, in-place rewrite and deletion', async () => {
    const advance = useFileReadCacheClock()
    await s.writeConfig({ logging: { level: 'info' } })
    const store = s.open()
    expect(await store.readSettings()).toEqual({
      status: 'ready',
      settings: { logging: { level: 'info' } },
    })
    const replacement = `${s.configPath}.next`
    await writeFile(replacement, JSON.stringify({ logging: { level: 'warn' } }))
    await rename(replacement, s.configPath)
    advance()
    expect(await store.readSettings()).toEqual({
      status: 'ready',
      settings: { logging: { level: 'warn' } },
    })
    await utimes(s.configPath, 123, 123)
    advance()
    await store.readSettings()
    const before = await stat(s.configPath)
    await writeFile(
      s.configPath,
      JSON.stringify({ logging: { level: 'info' } }),
    )
    await utimes(s.configPath, 123, 123)
    const after = await stat(s.configPath)
    expect([after.dev, after.ino, after.size, after.mtimeMs]).toEqual([
      before.dev,
      before.ino,
      before.size,
      before.mtimeMs,
    ])
    expect(after.ctimeMs).not.toBe(before.ctimeMs)
    advance()
    expect(await store.readSettings()).toEqual({
      status: 'ready',
      settings: { logging: { level: 'info' } },
    })
    await unlink(s.configPath)
    advance()
    expect(await store.readSettings()).toEqual({
      status: 'ready',
      settings: {},
    })
  })

  it('isolates settings from state errors and caller mutations', async () => {
    const advance = useFileReadCacheClock()
    await s.writeConfig({ logging: { level: 'info' } })
    await writeFile(s.statePath, '{broken')
    const store = s.open()
    const result = await store.readSettings()
    expect(result).toEqual({
      status: 'ready',
      settings: { logging: { level: 'info' } },
    })
    if (result.status !== 'error')
      (result.settings.logging as { level: string }).level = 'mutated'
    expect(await s.open().readSettings()).toEqual({
      status: 'ready',
      settings: { logging: { level: 'info' } },
    })
    await writeFile(s.configPath, '{broken')
    advance()
    expect(await store.readSettings()).toEqual({
      status: 'error',
      file: 'config',
      reason: 'config file is not valid JSON',
    })
    await s.writeConfig({ accounts: [], logging: { level: 'debug' } })
    expect(await store.readSettings()).toEqual({
      status: 'pending-migration',
      settings: { logging: { level: 'debug' } },
    })
  })
})

describe('readPoolSettingsAt', () => {
  it('reads the settings at an exact path as a store does, creating nothing', async () => {
    await populate()
    const folder = dirname(s.configPath)
    const before = (await readdir(folder)).sort()
    expect(await readPoolSettingsAt(s.configPath)).toEqual(
      await s.open().readSettings(),
    )
    expect(await readPoolSettingsAt(s.configPath)).toEqual({
      status: 'ready',
      settings: { main: { type: 'opencode' }, logging: { level: 'info' } },
    })
    // Only the named file is read: another file in the folder is never consulted.
    const other = join(folder, 'other-config.json')
    await writeFile(other, JSON.stringify({ logging: { level: 'warn' } }))
    expect(await readPoolSettingsAt(other)).toEqual({
      status: 'ready',
      settings: { logging: { level: 'warn' } },
    })
    await unlink(other)
    expect(await readPoolSettingsAt(join(folder, 'missing.json'))).toEqual({
      status: 'ready',
      settings: {},
    })
    expect((await readdir(folder)).sort()).toEqual(before)
  })
})

describe('updateSettings', () => {
  it.skipIf(process.platform === 'win32')(
    'publishes pool settings immediately inside the reader recheck window',
    async () => {
      const advance = useFileReadCacheClock()
      const store = s.open()
      await s.writeConfig({ marker: 'cached' })
      expect(await store.readSettings()).toEqual({
        status: 'ready',
        settings: { marker: 'cached' },
      })
      await s.writeConfig({ marker: 'external' })
      advance(1)
      expect(await store.readSettings()).toEqual({
        status: 'ready',
        settings: { marker: 'cached' },
      })
      await store.updateSettings((settings) => {
        expect(settings.marker).toBe('external')
        settings.next = true
      })
      expect(await readPoolSettingsAt(s.configPath)).toEqual({
        status: 'ready',
        settings: { marker: 'external', next: true },
      })
    },
  )

  it('updateSettings writes settings beside the pool, keeping every pool-owned key and the state file unchanged', async () => {
    await populate()
    const before = await s.config()
    const stateBefore = (await s.bytes()).state
    const store = s.open()
    const read = await store.readSettings()
    expect(read).toEqual({
      status: 'ready',
      settings: { main: { type: 'opencode' }, logging: { level: 'info' } },
    })
    const result = await store.updateSettings((settings) => {
      settings.routing = { mode: 'sticky-balanced' }
      ;(settings.logging as Record<string, unknown>).level = 'debug'
      return undefined
    })
    expect(result).toEqual({
      outcome: 'updated',
      settings: {
        main: { type: 'opencode' },
        logging: { level: 'debug' },
        routing: { mode: 'sticky-balanced' },
      },
    })
    const after = await s.config()
    for (const key of POOL_OWNED_KEYS) expect(after[key]).toEqual(before[key])
    expect(after.main).toEqual({ type: 'opencode' })
    expect(after.routing).toEqual({ mode: 'sticky-balanced' })
    expect((await s.bytes()).state).toBe(stateBefore)
    // The older reader still loads every row and credential.
    const legacy = await loadAccounts(s.paths)
    expect(
      legacy?.accounts.map((account) => [
        account.id,
        account.type === 'api' ? account.apiKey : account.refresh,
      ]),
    ).toEqual([
      ['a', 'r-a'],
      ['k', 'key-k'],
    ])
    // A returned object that equals the current settings writes nothing.
    const unchanged = await s.bytes()
    const again = await store.updateSettings((settings) => ({ ...settings }))
    expect(again.outcome).toBe('unchanged')
    expect(await s.bytes()).toEqual(unchanged)
  })

  it('updateSettings refuses a result that sets a pool-owned key, with both files unchanged', async () => {
    await populate()
    const before = await s.bytes()
    const store = s.open()
    const failures: string[] = []
    const mutators: Array<
      (settings: PoolSettings) => PoolSettings | undefined
    > = [
      (settings) => {
        settings.accounts = []
        return undefined
      },
      (settings) => ({ ...settings, [POOL_KEY]: { schemaVersion: 1 } }),
      (settings) => ({ ...settings, version: 2 }),
    ]
    for (const mutator of mutators) {
      const error = await rejectionOf(
        store.updateSettings(mutator, {
          onFailure: (failure) =>
            void failures.push(`${failure.operation} ${failure.kind}`),
        }),
      )
      expect(error).toMatchObject({
        operation: 'updateSettings',
        kind: 'invalid-input',
        phase: 'before-first-write',
      })
      expect(error.message).toContain('pool-owned key')
      expect(await s.bytes()).toEqual(before)
    }
    expect(failures).toEqual(mutators.map(() => 'updateSettings invalid-input'))
  })

  it('updateSettings refuses a pending-migration pool and a store call from inside the mutator, writing nothing', async () => {
    await s.writeConfig({ version: 1, accounts: [{ id: 'x', type: 'oauth' }] })
    const legacy = await s.bytes()
    const store = s.open()
    expect(await store.readSettings()).toEqual({
      status: 'pending-migration',
      settings: {},
    })
    let ran = false
    const pending = await rejectionOf(
      store.updateSettings(() => {
        ran = true
        return { logging: { level: 'debug' } }
      }),
    )
    expect(pending).toMatchObject({ kind: 'pending-migration' })
    expect(ran).toBe(false)
    expect(await s.bytes()).toEqual(legacy)

    s.cleanup()
    s = hooks.lifetime.manage(await scenario())
    await populate()
    const before = await s.bytes()
    const ready = s.open()
    const reentry = await rejectionOf(
      ready.updateSettings(async (settings) => {
        await ready.disable('a', 'from inside')
        return settings
      }),
    )
    expect(reentry.operation).toBe('updateSettings')
    expect(String(reentry.message)).toContain('called from inside a store hook')
    expect(await s.bytes()).toEqual(before)
  })

  it('updateSettings takes extra locks before the store locks', async () => {
    await populate()
    const log: string[] = []
    const onLockEvent = (event: LockEvent) => {
      if (event.type !== 'acquired') return
      log.push(
        `${event.name}@${event.path === s.configPath ? 'config' : 'state'}`,
      )
    }
    await s
      .open({ onLockEvent })
      .updateSettings(
        (settings) => ({ ...settings, costZeroing: { enabled: true } }),
        { extraLocks: [{ name: 'extra-1', path: s.statePath }] },
      )
    expect(log).toEqual(['extra-1@state', 'save@config', 'save@state'])
    expect((await s.config()).costZeroing).toEqual({ enabled: true })
  })
})
