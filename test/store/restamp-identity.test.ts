import { beforeEach, expect, mock } from 'bun:test'
import type { PoolStore } from '../../src/store/index.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import {
  deferred,
  expireLease,
  oauth,
  objectStateCodec,
  type Scenario,
  scenario,
} from './helpers.js'

const hooks = lifetimeHooks()
const { afterEach, test } = hooks
let s: Scenario
const from = 'account-old'
const to = 'account-new'
const other = 'another-account'
const epoch = { credentialEpoch: 1 }
const credential = oauth('original')
const quota = { readings: ['original reading'] }
const providerState = { project: 'original project' }
const sameAccount = (recorded: string, observed: string) =>
  recorded === from && observed === to

beforeEach(async () => {
  s = hooks.lifetime.manage(await scenario())
})
afterEach(() => s.cleanup())

async function seed(store: PoolStore) {
  await store.add({ id: 'a', credential, identity: from })
}

async function row(store: PoolStore, id = 'a') {
  const load = await store.read()
  if (load.status !== 'ready')
    throw new Error(`expected ready, got ${load.status}`)
  const found = load.rows.find((row) => row.id === id)
  if (!found) throw new Error(`no row ${id}`)
  return found
}

async function dropMaterial(what: 'credential' | 'stamp') {
  const state = await s.state()
  if (what === 'credential') delete state.accounts.a
  else delete state.accounts.a.commonAuthPool
  await s.writeState(state)
}

const refreshReply = (identity: string) => ({
  access: 'successor-access',
  refresh: 'successor',
  expires: 4_000_000_000_000,
  identity,
})

const rowOperations = [
  [
    'rotate',
    (store, identity) => store.rotate('a', oauth('rotated'), { identity }),
  ],
  [
    're-add',
    (store, identity) =>
      store.add({
        id: 'other-id',
        credential: oauth('original', { access: 're-added' }),
        identity,
      }),
  ],
  [
    'complete add',
    (store, identity) =>
      store.add({ id: 'a', credential: oauth('completed'), identity }),
  ],
  [
    'recordIdentity',
    (store, identity) => store.recordIdentity('a', identity, epoch),
  ],
] satisfies Array<
  [string, (store: PoolStore, identity: string) => Promise<unknown>]
>

for (const [operation, run] of rowOperations) {
  for (const [context, observed, hook, allowed] of [
    ['same account', to, true, true],
    ['different account', other, true, false],
    ['no hook', to, false, false],
    ['equal strings', from, true, true],
  ] as const) {
    test(`${operation}: ${context}`, async () => {
      const compare = mock(sameAccount)
      const store = s.open({ ...(hook ? { sameAccount: compare } : {}) })
      await seed(store)
      if (operation === 'complete add') await dropMaterial('credential')
      const before = await s.bytes()
      if (allowed) {
        const result = await run(store, observed)
        expect(await row(store)).toMatchObject({
          identity: from,
          stamp: 'bound',
        })
        if (operation === 'recordIdentity') {
          expect(result).toEqual({ id: 'a', disabled: [] })
          if (observed !== from) expect(await s.bytes()).toEqual(before)
        } else if (operation === 'rotate') {
          expect(result).toMatchObject({ credential: { refresh: 'rotated' } })
        } else if (operation === 're-add') {
          expect(result).toMatchObject({
            id: 'a',
            outcome: 'rotated',
            credential: { access: 're-added' },
          })
        } else {
          expect(result).toMatchObject({
            id: 'a',
            outcome: 'completed',
            credential: { refresh: 'completed' },
          })
        }
      } else {
        await expect(run(store, observed)).rejects.toMatchObject({
          kind: 'identity-mismatch',
          phase: 'before-first-write',
        })
        expect(await s.bytes()).toEqual(before)
      }
      expect(compare.mock.calls).toEqual(
        hook && observed !== from ? [[from, observed]] : [],
      )
    })
  }
}

for (const [context, observed, hook, allowed] of [
  ['same account', to, true, true],
  ['different account', other, true, false],
  ['no hook', to, false, false],
  ['equal strings', from, true, true],
] as const) {
  test(`refresh: ${context}`, async () => {
    const compare = mock(sameAccount)
    const store = s.open({
      requireCredentialStamps: true,
      ...(hook ? { sameAccount: compare } : {}),
    })
    await seed(store)
    const result = await store.refresh('a', async () => refreshReply(observed))
    if (allowed) {
      expect(result).toMatchObject({ status: 'rotated', identity: from })
    } else {
      expect(result).toMatchObject({
        status: 'identity-contradicted',
        expectedIdentity: from,
        returnedIdentity: observed,
      })
    }
    expect(await row(store)).toMatchObject({
      identity: from,
      enabled: allowed,
      stamp: 'bound',
      credential: { refresh: 'successor' },
    })
    expect(compare.mock.calls).toEqual(
      hook && observed !== from ? [[from, observed]] : [],
    )
  })
}

test('a same-secret corrupt legacy add still requires the exact recorded identity', async () => {
  const compare = mock(sameAccount)
  const store = s.open({ sameAccount: compare })
  await seed(store)
  const config = await s.config()
  config.accounts[0].corrupt = true
  await s.writeConfig(config)
  const before = await s.bytes()
  await expect(
    store.add({ id: 'a', credential, identity: to }),
  ).rejects.toMatchObject({ kind: 'identity-mismatch' })
  expect(compare).not.toHaveBeenCalled()
  expect(await s.bytes()).toEqual(before)
})

test('restamp of a bound row changes only the identity and its stamp', async () => {
  const store = s.open({
    sameAccount,
    requireCredentialStamps: true,
    providerState: objectStateCodec,
  })
  await store.add({ id: 'a', credential, identity: from, providerState })
  await store.recordQuota('a', { ...epoch, identity: from }, 'original reading')
  await store.disable('a', 'parked')
  const before = await row(store)
  expect(before).toMatchObject({
    stamp: 'bound',
    identity: from,
    providerState,
    quota,
    enabled: false,
    disabledReason: 'parked',
  })
  expect(await store.restampIdentity('a', { from, to }, epoch)).toEqual({
    id: 'a',
    disabled: [],
  })
  expect(await row(store)).toEqual({ ...before, identity: to })
  expect((await s.state()).accounts.a.commonAuthPool.binding.identity).toBe(to)
})

test('restamp deduplicates only exact wire identities and disables the later row', async () => {
  const store = s.open({ sameAccount })
  await seed(store)
  await store.add({ id: 'b', credential: oauth('second'), identity: to })
  expect((await row(store, 'b')).enabled).toBe(true)
  expect(await store.restampIdentity('a', { from, to }, epoch)).toEqual({
    id: 'a',
    disabled: ['b'],
  })
  expect(await row(store)).toMatchObject({ identity: to, enabled: true })
  expect(await row(store, 'b')).toMatchObject({
    identity: to,
    enabled: false,
    disabledReason: 'duplicate-identity',
  })
})

for (const [label, change, credentialEpoch, hook, kind] of [
  ['wrong epoch', { from, to }, 2, true, 'attribution'],
  [
    'wrong prior identity even if the hook equates it',
    { from: to, to: from },
    1,
    true,
    'attribution',
  ],
  ['equal identities', { from, to: from }, 1, true, 'identity-mismatch'],
  ['different accounts', { from, to: other }, 1, true, 'identity-mismatch'],
  ['no hook', { from, to }, 1, false, 'identity-mismatch'],
  ['empty from', { from: '', to }, 1, true, 'invalid-input'],
  ['empty to', { from, to: '' }, 1, true, 'invalid-input'],
  ['invalid epoch', { from, to }, 0, true, 'invalid-input'],
] as const) {
  test(`restamp refuses ${label} without writes`, async () => {
    const compare = mock(
      (left: string, right: string) =>
        sameAccount(left, right) || sameAccount(right, left),
    )
    const store = s.open(hook ? { sameAccount: compare } : {})
    await seed(store)
    const before = await s.bytes()
    await expect(
      store.restampIdentity('a', change, { credentialEpoch }),
    ).rejects.toMatchObject({
      operation: 'restampIdentity',
      kind,
      retryable: kind === 'attribution',
      phase: 'before-first-write',
    })
    expect(await s.bytes()).toEqual(before)
    expect(compare.mock.calls).toEqual(
      change.to === other ? [[from, other]] : [],
    )
  })
}

for (const what of ['stamp', 'credential'] as const) {
  test(`restamp without a ${what} is config-only outside strict mode`, async () => {
    await seed(s.open())
    await dropMaterial(what)
    const before = await s.bytes()
    const strict = s.open({ sameAccount, requireCredentialStamps: true })
    await expect(
      strict.restampIdentity('a', { from, to }, epoch),
    ).rejects.toMatchObject({
      kind: 'unbound-credential',
      phase: 'before-first-write',
    })
    expect(await s.bytes()).toEqual(before)

    const store = s.open({ sameAccount })
    const prior = await row(store)
    expect(await store.restampIdentity('a', { from, to }, epoch)).toEqual({
      id: 'a',
      disabled: [],
    })
    expect(await row(store)).toEqual({ ...prior, identity: to })
    expect((await s.bytes()).state).toBe(before.state)
  })
}

test('a sameAccount exception refuses both refresh and restamp without writing', async () => {
  const cause = new Error('plugin refused comparison')
  const store = s.open({
    sameAccount: () => {
      throw cause
    },
  })
  await seed(store)
  const before = await s.bytes()
  await expect(
    store.refresh('a', async () => refreshReply(to)),
  ).rejects.toMatchObject({ cause, phase: 'before-first-write' })
  await expect(
    store.restampIdentity('a', { from, to }, epoch),
  ).rejects.toMatchObject({ cause, phase: 'before-first-write' })
  expect(await s.bytes()).toEqual(before)
})

async function interruptRestamp() {
  const interrupted = new Error('interrupted after stamp write')
  const store = s.open({
    sameAccount,
    requireCredentialStamps: true,
    providerState: objectStateCodec,
    onStep(step, info) {
      if (info.operation === 'restampIdentity' && step === 'after-state-write')
        throw interrupted
    },
  })
  await store.add({ id: 'a', credential, identity: from, providerState })
  await store.recordQuota('a', { ...epoch, identity: from }, 'original reading')
  await store.add({ id: 'b', credential: oauth('second'), identity: to })
  const before = await s.bytes()
  await expect(
    store.restampIdentity('a', { from, to }, epoch),
  ).rejects.toMatchObject({
    operation: 'restampIdentity',
    cause: interrupted,
    phase: 'after-first-write',
  })
  expect((await s.bytes()).config).toBe(before.config)
  expect((await s.state()).accounts.a.commonAuthPool.binding.identity).toBe(to)
}

test('a restamp interrupted between writes recovers forward without consulting the hook', async () => {
  await interruptRestamp()
  const store = s.open({
    requireCredentialStamps: true,
    providerState: objectStateCodec,
  })
  const projected = await row(store)
  expect(projected).toMatchObject({
    identity: to,
    stamp: 'bound',
    torn: true,
    candidate: false,
    credentialEpoch: 1,
    credential,
    providerState,
    quota,
    enabled: true,
  })
  expect(await row(store, 'b')).toMatchObject({
    enabled: false,
    disabledReason: 'duplicate-identity',
  })
  expect((await s.config()).accounts[0].accountId).toBe(from)
  await store.add({ id: 'repairing-write', credential: oauth('third') })
  expect((await s.config()).accounts[0].accountId).toBe(to)
  expect(await row(store)).toMatchObject({
    identity: to,
    stamp: 'bound',
    candidate: true,
  })
  expect((await row(store)).torn).toBeUndefined()
  expect(await row(store, 'b')).toMatchObject({
    enabled: false,
    disabledReason: 'duplicate-identity',
  })
})

for (const damage of [
  'unmarked stamp',
  'different dispatch',
  'different predecessor',
] as const) {
  test(`torn recovery does not advance a known identity with ${damage}`, async () => {
    await interruptRestamp()
    const state = await s.state()
    if (damage === 'different predecessor') {
      const config = await s.config()
      config.accounts[0].accountId = other
      await s.writeConfig(config)
    } else {
      if (damage === 'unmarked stamp')
        delete state.accounts.a.commonAuthPool.restampFrom
      else state.accounts.a.access = 'foreign-access'
      await s.writeState(state)
    }
    const compare = mock(sameAccount)
    const store = s.open({
      requireCredentialStamps: true,
      sameAccount: compare,
    })
    const loaded = await row(store)
    expect(loaded).toMatchObject({
      identity: damage === 'different predecessor' ? other : from,
      stamp: 'mismatched',
      unbound: true,
    })
    expect(loaded.torn).toBeUndefined()
    expect(compare).not.toHaveBeenCalled()
  })
}

test('an in-flight refresh across a restamp is discarded by exact attribution', async () => {
  const store = s.open({ sameAccount, requireCredentialStamps: true })
  await seed(store)
  const entered = deferred()
  const release = deferred()
  hooks.lifetime.unpark(() => release.resolve())
  const compare = mock(sameAccount)
  const persisted = mock(() => {})
  const refreshing = s.open({
    sameAccount: compare,
    lockOptions: { renew: false },
    // A store-lock acquisition would reject the lost outer lease before
    // reaching attribution. The writes here are sequenced by the test.
    storeLocks: [],
  })
  const refresh = refreshing.refresh(
    'a',
    async () => {
      entered.resolve()
      await release.promise
      return refreshReply(to)
    },
    { onPersisted: persisted },
  )
  await entered.promise
  // A normal restamp waits for the refresh's locks. Expire this paused
  // holder so a successor can restamp before the provider reply arrives.
  await expireLease(s.statePath, `row-${from}`)
  await expireLease(s.statePath, 'provider-openai')
  await store.restampIdentity('a', { from, to }, epoch)
  const restamped = await s.bytes()
  release.resolve()
  await expect(refresh).rejects.toMatchObject({
    kind: 'attribution',
    retryable: true,
    phase: 'before-first-write',
  })
  expect(persisted).not.toHaveBeenCalled()
  expect(compare).not.toHaveBeenCalled()
  expect(await s.bytes()).toEqual(restamped)
})
