import { beforeEach, expect } from 'bun:test'
import {
  PoolOperationError,
  type PoolStore,
  type QuotaCodec,
} from '../../src/store/index.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import { observed } from '../fixtures/observed.js'
import { manualQuotaTimer } from '../quota/commit-timer.js'
import { deferred, oauth, type Scenario, scenario } from './helpers.js'

const hooks = lifetimeHooks()
const { afterEach, test } = hooks
let s: Scenario
beforeEach(async () => {
  s = hooks.lifetime.manage(await scenario())
})
afterEach(() => s.cleanup())

async function readRow(store: PoolStore, id = 'a') {
  const load = await store.read()
  if (load.status !== 'ready') throw new Error(`pool is ${load.status}`)
  return load.rows.find((row) => row.id === id)
}

test('replace makes a legacy corrupt OAuth row a candidate with the new value', async () => {
  await s.writeConfig({
    version: 1,
    accounts: [{ id: 'a', type: 'oauth', corrupt: true }],
  })
  await s.writeState({ version: 1, accounts: { a: { refresh: 'value-a' } } })
  const store = s.open()
  expect(await store.initialize()).toEqual({ status: 'initialized' })
  expect(await readRow(store)).toMatchObject({ id: 'a', candidate: false })

  await store.replace('a', oauth('value-b'))

  expect(await readRow(store)).toMatchObject({
    candidate: true,
    credential: { type: 'oauth', refresh: 'value-b' },
  })
})

test('an interrupted replace leaves a legacy corrupt OAuth row disabled', async () => {
  await s.writeConfig({
    version: 1,
    accounts: [{ id: 'a', type: 'oauth', corrupt: true }],
  })
  await s.writeState({ version: 1, accounts: { a: { refresh: 'value-a' } } })
  const store = s.open()
  expect(await store.initialize()).toEqual({ status: 'initialized' })
  const config = await s.config()
  const interrupted = s.open({
    onStep: (step) => {
      if (step === 'after-state-write') throw new Error('stop replace')
    },
  })

  await expect(interrupted.replace('a', oauth('value-b'))).rejects.toThrow(
    'stop replace',
  )

  expect(await s.config()).toEqual(config)
  expect(await readRow(store)).toMatchObject({ candidate: false })
})

test('add clears the legacy corrupt flag only when it completes the row', async () => {
  const store = s.open()
  await store.add({ id: 'a', credential: oauth('value-a') })
  const config = await s.config()
  config.accounts[0].corrupt = true
  await s.writeConfig(config)
  expect(await readRow(store)).toMatchObject({
    candidate: false,
    hasEntry: true,
  })
  const interrupted = s.open({
    onStep: (step) => {
      if (step === 'after-state-write') throw new Error('stop add')
    },
  })

  await expect(
    interrupted.add({ id: 'a', credential: oauth('value-b') }),
  ).rejects.toThrow('stop add')
  expect(await s.config()).toEqual(config)
  expect(await readRow(store)).toMatchObject({ candidate: false })

  expect(
    await store.add({ id: 'a', credential: oauth('value-c') }),
  ).toMatchObject({
    outcome: 'completed',
    credentialEpoch: 2,
  })
  expect(await readRow(store)).toMatchObject({
    candidate: true,
    credential: { type: 'oauth', refresh: 'value-c' },
  })
})

test('strict replace refuses an empty identity before writing', async () => {
  const store = s.open({ requireCredentialStamps: true })
  await store.add({ id: 'a', identity: 'acct-a', credential: oauth('value-a') })
  const before = await s.bytes()

  const replace = store.replace('a', oauth('value-b'), { identity: '' })
  await expect(replace).rejects.toBeInstanceOf(PoolOperationError)
  await expect(replace).rejects.toMatchObject({
    operation: 'replace',
    phase: 'before-first-write',
    kind: 'invalid-input',
  })

  expect(await s.bytes()).toEqual(before)
  expect(await readRow(store)).toMatchObject({ candidate: true })
})

test('adding a different OAuth credential to a corrupt row does not reuse its reading', async () => {
  const store = s.open()
  await store.add({ id: 'a', credential: oauth('value-a') })
  await store.recordQuota('a', { credentialEpoch: 1 }, 'old-reading')
  expect(await readRow(store)).toMatchObject({
    needsFirstReading: false,
    quota: { readings: ['old-reading'] },
  })

  const config = await s.config()
  config.accounts[0].corrupt = true
  await s.writeConfig(config)
  expect(await readRow(store)).toMatchObject({ candidate: false })

  await store.add({ id: 'a', credential: oauth('value-b') })

  const row = await readRow(store)
  expect(row).toMatchObject({
    candidate: true,
    credential: { type: 'oauth', refresh: 'value-b' },
    credentialEpoch: 2,
    needsFirstReading: true,
  })
  expect(row?.needsFirstReading ? undefined : row?.quota).toBeUndefined()
  expect(row?.quota).toBeUndefined()
})

test('adding a different OAuth credential and identity to a corrupt row starts a new account epoch', async () => {
  const store = s.open()
  await store.add({
    id: 'a',
    credential: oauth('value-a'),
    identity: 'account-a',
  })
  await store.recordQuota(
    'a',
    { credentialEpoch: 1, identity: 'account-a' },
    'old-reading',
  )
  const config = await s.config()
  config.accounts[0].corrupt = true
  await s.writeConfig(config)

  expect(
    await store.add({
      id: 'a',
      credential: oauth('value-b'),
      identity: 'account-b',
    }),
  ).toMatchObject({ outcome: 'completed', credentialEpoch: 2 })

  const row = await readRow(store)
  expect(row).toMatchObject({
    candidate: true,
    credential: { type: 'oauth', refresh: 'value-b' },
    identity: 'account-b',
    credentialEpoch: 2,
    needsFirstReading: true,
  })
  expect(row?.quota).toBeUndefined()
})

test('adding the same OAuth credential to a corrupt row keeps its reading', async () => {
  const store = s.open()
  await store.add({ id: 'a', credential: oauth('value-a') })
  await store.recordQuota('a', { credentialEpoch: 1 }, 'old-reading')
  const config = await s.config()
  config.accounts[0].corrupt = true
  await s.writeConfig(config)

  await store.add({ id: 'a', credential: oauth('value-a') })

  expect(await readRow(store)).toMatchObject({
    candidate: true,
    credential: { type: 'oauth', refresh: 'value-a' },
    credentialEpoch: 1,
    needsFirstReading: false,
    quota: { readings: ['old-reading'] },
  })
})

test('strict rotate refuses an empty first identity without changing either file', async () => {
  const store = s.open({ requireCredentialStamps: true })
  await store.add({ id: 'a', credential: oauth('value-a') })
  const row = await readRow(store)
  expect(row).toMatchObject({ candidate: true })
  expect(row?.identity).toBeUndefined()
  const before = await s.bytes()

  const result = await store
    .rotate('a', oauth('value-b'), { identity: '' })
    .then(
      () => ({ outcome: 'rotated' }),
      (error: unknown) => {
        if (!(error instanceof PoolOperationError)) throw error
        return { outcome: error.kind, phase: error.phase }
      },
    )
  const after = await s.bytes()

  expect({
    ...result,
    configUnchanged: after.config === before.config,
    stateUnchanged: after.state === before.state,
  }).toEqual({
    outcome: 'invalid-input',
    phase: 'before-first-write',
    configUnchanged: true,
    stateUnchanged: true,
  })
})

test('strict add refuses an empty identity before writing', async () => {
  const store = s.open({ requireCredentialStamps: true })

  const add = store.add({ id: 'a', identity: '', credential: oauth('value-a') })
  await expect(add).rejects.toBeInstanceOf(PoolOperationError)
  await expect(add).rejects.toMatchObject({
    operation: 'add',
    phase: 'before-first-write',
    kind: 'invalid-input',
  })

  expect(await s.bytes()).toEqual({ config: null, state: null })
})

test('an open pool pulls again after a second pool replaces the value', async () => {
  const writer = s.open()
  await writer.add({ id: 'a', credential: oauth('value-a') })
  const calls: Array<[string, number]> = []
  const reader = s.open({
    pull: async (request) => {
      calls.push([request.id, request.credentialEpoch])
      return 'reading'
    },
  })
  await reader.load()
  await reader.pullsSettled()
  expect(calls).toEqual([['a', 1]])
  expect(await readRow(reader)).toMatchObject({ needsFirstReading: false })

  await writer.replace('a', oauth('value-b'))
  expect(await readRow(reader)).toMatchObject({
    candidate: true,
    credentialEpoch: 2,
    needsFirstReading: true,
  })
  await reader.load()
  await reader.pullsSettled()

  expect(calls).toEqual([
    ['a', 1],
    ['a', 2],
  ])
})

const sumCodec: QuotaCodec = {
  validate: (value) => typeof value === 'number' && Number.isFinite(value),
  merge(stored, delta) {
    if (typeof delta !== 'number') throw new Error('expected a numeric delta')
    return (typeof stored === 'number' ? stored : 0) + delta
  },
}

const replaceCodec: QuotaCodec = {
  validate: sumCodec.validate,
  merge: (_, next) => next,
}

test('a coalesced reading is counted once during a write and after a retry', async () => {
  const plain = s.open({ quota: sumCodec })
  await plain.add({ id: 'a', credential: oauth('value-a') })
  await plain.add({ id: 'b', credential: oauth('value-b') })
  const timer = manualQuotaTimer()
  const written = deferred()
  const release = deferred()
  hooks.lifetime.unpark(() => release.resolve())
  const paused = s.open({
    quota: sumCodec,
    coalesceQuota: true,
    quotaCommitTimer: timer.clock,
    onStep: async (step) => {
      if (step !== 'after-config-write') return
      written.resolve()
      await release.promise
    },
  })
  hooks.lifetime.finish(() => paused.dispose())
  await paused.recordQuota('a', { credentialEpoch: 1 }, 1)
  const flush = timer.advance(100)
  let duringWrite: unknown
  try {
    await observed(hooks.lifetime, written.promise)
    expect((await readRow(plain))?.quota).toBe(1)
    duringWrite = (await readRow(paused))?.quota
  } finally {
    release.resolve()
    await flush
  }

  const retryTimer = manualQuotaTimer()
  let writes = 0
  const retrying = s.open({
    quota: sumCodec,
    coalesceQuota: true,
    quotaCommitTimer: retryTimer.clock,
    onStep: (step) => {
      if (step === 'after-config-write' && ++writes === 1)
        throw new Error('stop after the first quota write')
    },
  })
  hooks.lifetime.finish(() => retrying.dispose())
  await retrying.recordQuota('b', { credentialEpoch: 1 }, 1)
  await retryTimer.advance(100)
  expect(writes).toBe(1)
  expect((await readRow(plain, 'b'))?.quota).toBe(1)
  await retryTimer.advance(60_000)
  await retrying.dispose()

  expect({
    duringWrite,
    afterRetry: (await readRow(plain, 'b'))?.quota,
    writes,
  }).toEqual({
    duringWrite: 1,
    afterRetry: 1,
    writes: 1,
  })
})

test('a coalesced replace codec exposes the latest value before and after its write', async () => {
  const plain = s.open({ quota: replaceCodec })
  await plain.add({ id: 'a', credential: oauth('value-a') })
  const fence = { credentialEpoch: 1 }
  await plain.recordQuota('a', fence, 3)
  const timer = manualQuotaTimer()
  const written = deferred()
  const release = deferred()
  hooks.lifetime.unpark(() => release.resolve())
  const buffered = s.open({
    quota: replaceCodec,
    coalesceQuota: true,
    quotaCommitTimer: timer.clock,
    onStep: async (step) => {
      if (step !== 'after-config-write') return
      written.resolve()
      await release.promise
    },
  })
  hooks.lifetime.finish(() => buffered.dispose())

  await buffered.recordQuota('a', fence, 4)
  await buffered.recordQuota('a', fence, 5)
  expect((await readRow(buffered))?.quota).toBe(5)
  expect((await readRow(plain))?.quota).toBe(3)

  const flush = timer.advance(100)
  try {
    await observed(hooks.lifetime, written.promise)
    expect((await readRow(buffered))?.quota).toBe(5)
    expect((await readRow(plain))?.quota).toBe(5)
  } finally {
    release.resolve()
    await flush
  }
  expect((await readRow(buffered))?.quota).toBe(5)
})

test('initializing a legacy config preserves its own __proto__ member', async () => {
  const legacy = JSON.parse(
    '{"version":1,"accounts":[],"__proto__":{"pluginMetadata":true}}',
  )
  expect(Object.hasOwn(legacy, '__proto__')).toBe(true)
  await s.writeConfig(legacy)

  expect(await s.open().initialize({ dropKeys: [] })).toEqual({
    status: 'initialized',
  })

  const converted = await s.config()
  const member = Object.getOwnPropertyDescriptor(converted, '__proto__')
  expect(member?.value).toEqual({ pluginMetadata: true })
  expect(Object.getPrototypeOf(converted)).toBe(Object.prototype)
  expect('pluginMetadata' in converted).toBe(false)
  expect('pluginMetadata' in {}).toBe(false)
})

test('repair during add does not make a row with no value a candidate', async () => {
  const reader = s.open()
  await reader.add({ id: 'a', credential: oauth('value-a') })
  const replacing = s.open({
    onStep: (step) => {
      if (step === 'after-state-write') throw new Error('stop replace')
    },
  })
  await expect(replacing.replace('a', oauth('value-a2'))).rejects.toThrow(
    'stop replace',
  )
  expect(await readRow(reader)).toMatchObject({ torn: true })

  const adding = s.open({
    onStep: (step) => {
      if (step === 'after-config-write' || step === 'before-state-write')
        throw new Error('stop add before its state write')
    },
  })
  await expect(
    adding.add({ id: 'b', credential: oauth('value-b') }),
  ).rejects.toThrow('stop add before its state write')
  expect((await s.state()).accounts.b).toBeUndefined()

  const added = await readRow(reader, 'b')
  expect({
    candidate: added?.candidate ?? false,
    credential: added?.credential,
  }).toEqual({
    candidate: false,
    credential: undefined,
  })
})
