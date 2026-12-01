import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from 'bun:test'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClaustrumCredentialError } from '@cortexkit/claustrum-client'
import {
  ClaustrumConsumer,
  ClaustrumDiscoveryHub,
  type ClaustrumScopedClient,
  ClaustrumScopedCustody,
  ClaustrumUnreachableError,
  connectVaultHost,
  enrollmentAuthority,
  hasVaultHost,
  vaultAuthority,
} from '../../src/claustrum/index.js'
import {
  deferred,
  exhaustReceiptWait,
  fakeTimers,
  inventoryRow,
  unknownGrants,
} from './helpers.js'

const symbol = Symbol.for('cortexkit.vault')
const globals = globalThis as Record<symbol, unknown>
const family = { refreshAdapter: 'openai', category: 'openai-native' }
const identity = {
  credentialId: 'credential-one',
  credentialType: 'oauth' as const,
  accountIdentity: 'account-one',
}
const now = 1_000_000
const logger = { warn: () => {}, debug: () => {} }

function client(marked = false): ClaustrumScopedClient {
  return {
    listScoped: mock(async () => ({
      view: 'view-one',
      rows: [
        {
          ...inventoryRow({
            id: identity.credentialId,
            authMethod: 'chatgpt',
            refreshAdapter: 'openai',
            accountId: identity.accountIdentity,
            categories: ['openai-native'],
          }),
          ...(marked && {
            condition: { reason: 'provider_ineligible', sinceMs: 1 },
          }),
        },
      ],
      ...unknownGrants,
    })),
    getScoped: mock(async () => ({
      credentialId: identity.credentialId,
      accountId: identity.accountIdentity,
      recordVersion: 7,
      expiresAtMs: now + 600_000,
      material: 'host-access',
    })),
    reportAuthFailureScoped: mock(async () => {}),
    close: mock(() => {}),
  }
}

describe('Thalamus host vault', () => {
  let directory: string
  let previousMarker: string | undefined
  let previousAccessor: PropertyDescriptor | undefined
  const custodies: ClaustrumScopedCustody[] = []
  const consumers: ClaustrumConsumer[] = []
  const hubs: ClaustrumDiscoveryHub[] = []

  beforeEach(async () => {
    directory = await fs.mkdtemp(join(tmpdir(), 'common-auth-host-'))
    previousMarker = process.env.CORTEXKIT_VAULT_HOST
    previousAccessor = Object.getOwnPropertyDescriptor(globalThis, symbol)
    process.env.CORTEXKIT_VAULT_HOST = 'thalamus'
    delete globals[symbol]
  })

  afterEach(async () => {
    for (const consumer of consumers.splice(0)) await consumer.dispose()
    for (const hub of hubs.splice(0)) await hub.dispose()
    for (const custody of custodies.splice(0)) await custody.dispose()
    if (previousMarker === undefined) delete process.env.CORTEXKIT_VAULT_HOST
    else process.env.CORTEXKIT_VAULT_HOST = previousMarker
    if (previousAccessor)
      Object.defineProperty(globalThis, symbol, previousAccessor)
    else delete globals[symbol]
    mock.restore()
    await fs.rm(directory, { recursive: true, force: true })
  })

  test('hasVaultHost is exported and true only for the exact marker value', () => {
    expect(hasVaultHost()).toBe(true)
    process.env.CORTEXKIT_VAULT_HOST = 'Thalamus'
    expect(hasVaultHost()).toBe(false)
    delete process.env.CORTEXKIT_VAULT_HOST
    expect(hasVaultHost()).toBe(false)
    // An accessor installed without the marker never selects host mode.
    globals[symbol] = () => ({})
    expect(hasVaultHost()).toBe(false)
  })

  function custody(
    options: Partial<
      ConstructorParameters<typeof ClaustrumScopedCustody>[0]
    > = {},
  ) {
    const value = new ClaustrumScopedCustody({
      family,
      pluginId: 'openai-auth',
      now: () => now,
      logger,
      ...options,
    })
    custodies.push(value)
    return value
  }

  function consumer(
    options: Partial<
      import('../../src/claustrum/index.js').ClaustrumConsumerOptions
    > = {},
  ) {
    const value = new ClaustrumConsumer({
      family,
      pluginId: 'openai-auth',
      tokenPath: join(directory, 'token.json'),
      rosterPath: join(directory, 'roster.json'),
      now: () => now,
      logger,
      ...options,
    })
    consumers.push(value)
    return value
  }

  const conditionInput = {
    reason: 'provider_ineligible',
    providerStatus: 403,
  } as const

  test('host custody forwards condition methods offered by the relay', async () => {
    const report = mock(
      async (
        _input: Parameters<
          NonNullable<ClaustrumScopedClient['reportCondition']>
        >[0],
      ) => {},
    )
    const clear = mock(
      async (
        _input: Parameters<
          NonNullable<ClaustrumScopedClient['clearCondition']>
        >[0],
      ) => true,
    )
    globals[symbol] = () => ({
      ...client(true),
      reportCondition: report,
      clearCondition: clear,
    })
    const scoped = custody()
    await scoped.discover()
    const attempt = await scoped.authorize(identity)
    expect(await scoped.reportCondition(attempt, conditionInput)).toBe(
      'reported',
    )
    expect(await scoped.clearCondition(attempt)).toBe('reported')
    const served = {
      credentialId: identity.credentialId,
      recordVersion: 7,
      enrollmentToken: '',
    }
    expect(report.mock.calls).toStrictEqual([
      [{ ...served, ...conditionInput }],
    ])
    expect(clear.mock.calls).toStrictEqual([[served]])
  })

  test('host custody reports unsupported when the relay omits condition methods', async () => {
    globals[symbol] = () => client(true)
    const scoped = custody()
    await scoped.discover()
    const attempt = await scoped.authorize(identity)
    expect(await scoped.reportCondition(attempt, conditionInput)).toBe(
      'unsupported',
    )
    expect(await scoped.clearCondition(attempt)).toBe('unsupported')
  })

  test('marker selects host authority and never reads a present enrollment token', async () => {
    const paths = {
      tokenPath: join(directory, 'token.json'),
      statePath: join(directory, 'state.json'),
    }
    await fs.writeFile(
      paths.tokenPath,
      JSON.stringify({ token: '01'.repeat(32), token_generation: 1 }),
      { mode: 0o600 },
    )
    expect(await enrollmentAuthority(paths, 'openai-auth-test')).toBe('vault')
    const read = spyOn(fs, 'open')
    const host = client()
    const accessor = mock(() => host)
    globals[symbol] = accessor
    expect(await vaultAuthority(paths, 'openai-auth-test')).toBe('host')
    const readToken = mock(async () => {
      throw new Error('token must not be read')
    })
    const direct = custody({ tokenPath: paths.tokenPath, readToken })
    expect((await direct.authorize(identity)).accessToken).toBe('host-access')
    expect((await direct.discover()).credentials).toHaveLength(1)
    await custody({ tokenPath: paths.tokenPath }).authorize(identity)
    expect(readToken).not.toHaveBeenCalled()
    expect(
      read.mock.calls.filter(([path]) => path === paths.tokenPath),
    ).toHaveLength(0)
    expect(accessor).toHaveBeenCalledWith('openai-auth')
    expect(host.getScoped).toHaveBeenCalledWith({
      credentialId: identity.credentialId,
      enrollmentToken: '',
      minTtlMs: 300_000,
    })
  })

  test('without marker an accessor is never touched and authority is unchanged', async () => {
    delete process.env.CORTEXKIT_VAULT_HOST
    const touched = mock(() => {
      throw new Error('unexpected accessor read')
    })
    Object.defineProperty(globalThis, symbol, {
      configurable: true,
      get: touched,
    })
    const paths = {
      tokenPath: join(directory, 'token.json'),
      statePath: join(directory, 'state.json'),
    }
    expect(await vaultAuthority(paths, 'openai-auth-test')).toBe(
      await enrollmentAuthority(paths, 'openai-auth-test'),
    )
    expect(() => connectVaultHost('openai-auth')).toThrow(
      ClaustrumUnreachableError,
    )
    const native = client()
    const direct = custody({
      client: native,
      readToken: async () => ({ token: '01'.repeat(32), token_generation: 1 }),
    })
    await direct.authorize(identity)
    expect(native.getScoped).toHaveBeenCalledWith({
      credentialId: identity.credentialId,
      enrollmentToken: '01'.repeat(32),
      minTtlMs: 300_000,
    })
    expect(touched).not.toHaveBeenCalled()
    process.env.CORTEXKIT_VAULT_HOST = 'Thalamus'
    expect(await vaultAuthority(paths, 'openai-auth-test')).toBe('local')
    expect(touched).not.toHaveBeenCalled()
  })

  test.each(['missing', 'throwing', 'missing-plugin-id'] as const)(
    '%s accessor fails closed without consulting local authority',
    async (mode) => {
      if (mode === 'throwing')
        globals[symbol] = () => {
          throw new Error('host secret')
        }
      if (mode === 'missing-plugin-id') globals[symbol] = () => client()
      const local = mock(() => false)
      const hosted = consumer({
        isCustodyActive: local,
        ...(mode === 'missing-plugin-id' && { pluginId: undefined }),
      })
      await expect(hosted.refresh()).rejects.toBeInstanceOf(
        ClaustrumUnreachableError,
      )
      expect(hosted.routingRows()).toEqual([])
      expect(local).not.toHaveBeenCalled()
    },
  )

  test('accessor installed after a failed connection is looked up on the next connect', async () => {
    const onFirstAnswer = mock(() => {})
    const hosted = consumer({ onFirstAnswer })
    await expect(hosted.refresh()).rejects.toBeInstanceOf(
      ClaustrumUnreachableError,
    )
    expect(onFirstAnswer).not.toHaveBeenCalled()
    globals[symbol] = () => client()
    expect((await hosted.refresh())?.rows).toHaveLength(1)
    expect(onFirstAnswer).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['missing', 'host-accessor-missing'],
    ['throwing', 'host-accessor-failed'],
    ['invalid-client', 'host-accessor-failed'],
  ] as const)(
    '%s accessor reason reaches consumer errors and request refusals',
    async (mode, reason) => {
      if (mode === 'throwing')
        globals[symbol] = () => {
          throw new Error('host secret')
        }
      if (mode === 'invalid-client') globals[symbol] = () => undefined
      const failure = deferred<unknown>()
      const hosted = consumer({
        pollIntervalMs: 0,
        onError: failure.resolve,
      })
      hosted.start()
      const error = await failure.promise
      expect(error).toBeInstanceOf(ClaustrumUnreachableError)
      expect(error).toMatchObject({
        reason,
        kind: 'unavailable',
        message: 'Claustrum vault could not be reached',
      })
      const dispatch = mock(async () => new Response('unexpected'))
      await expect(
        hosted.send('vault-route', dispatch, { site: 'model' }),
      ).rejects.toMatchObject({
        reason,
        kind: 'unavailable',
        message: 'Claustrum vault could not be reached',
      })
      expect(dispatch).not.toHaveBeenCalled()
      expect(JSON.stringify(error)).not.toContain('host secret')
    },
  )

  test.each(['marker-off', 'missing-plugin-id'] as const)(
    '%s connection refusal has no host accessor reason',
    async (mode) => {
      if (mode === 'marker-off') delete process.env.CORTEXKIT_VAULT_HOST
      const accessor = mock(() => client())
      globals[symbol] = accessor
      const error = await Promise.resolve()
        .then(() =>
          connectVaultHost(mode === 'marker-off' ? 'openai-auth' : undefined),
        )
        .catch((error: unknown) => error)
      expect(error).toBeInstanceOf(ClaustrumUnreachableError)
      expect((error as ClaustrumUnreachableError).reason).toBeUndefined()
      expect(accessor).not.toHaveBeenCalled()
    },
  )

  test.each([
    ['host-accessor-missing', 'host-accessor-missing'],
    ['host-accessor-failed', 'host-accessor-failed'],
    ['host secret', undefined],
  ] as const)(
    'host error normalization preserves only a finite reason: %s',
    async (reason, expected) => {
      const timers = fakeTimers()
      const host = client()
      globals[symbol] = () => host
      host.getScoped = mock(async () => {
        throw {
          name: 'ClaustrumUnreachableError',
          reason,
          message: 'host secret',
        }
      })
      const error = await exhaustReceiptWait(
        custody(timers).authorize(identity),
        timers,
      ).catch((error: unknown) => error)
      expect(error).toBeInstanceOf(ClaustrumUnreachableError)
      expect((error as ClaustrumUnreachableError).reason).toBe(expected)
      expect((error as Error).message).toBe(
        'Claustrum vault could not be reached',
      )
      expect(JSON.stringify(error)).not.toContain('host secret')
    },
  )

  test.each([
    { code: 'connection_closed' },
    { name: 'ClaustrumUnreachableError' },
  ])('lost relay %j serves a kept receipt', async (failure) => {
    const host = client()
    globals[symbol] = () => host
    const direct = custody()
    await direct.authorize(identity)
    host.getScoped = mock(async () => {
      throw failure
    })
    const kept = await direct.authorize(identity)
    expect(kept.fromKeptReceipt).toBe(true)
    expect(kept.accessToken).toBe('host-access')
  })

  test('the first hosted vault answer counts even when its receipt cannot assert identity', async () => {
    const host = client()
    const getScoped = host.getScoped
    host.getScoped = mock(async (input) => ({
      ...(await getScoped(input)),
      accountId: '',
    }))
    globals[symbol] = () => host
    const events: string[] = []
    const direct = custody({
      ...fakeTimers(),
      requireAssertion: true,
      onFirstAnswer: () => events.push('first answer'),
      onTransportLost: () => events.push('lost'),
      onReachable: () => events.push('reachable'),
    })

    await expect(
      direct.authorize({ ...identity, accountIdentity: undefined }),
    ).rejects.toMatchObject({ kind: 'identity-unasserted' })
    expect(host.getScoped).not.toHaveBeenCalled()
    expect(events).toEqual([])

    await expect(direct.authorize(identity)).rejects.toMatchObject({
      kind: 'identity-unasserted',
    })
    expect(host.getScoped).toHaveBeenCalledTimes(1)
    expect(events).toEqual(['first answer'])
    await direct.discover()
    expect(events).toEqual(['first answer'])

    const listScoped = host.listScoped
    host.listScoped = async () => {
      throw { code: 'connection_closed' }
    }
    await expect(direct.discover()).rejects.toBeInstanceOf(
      ClaustrumUnreachableError,
    )
    expect(events).toEqual(['first answer', 'lost'])
    host.listScoped = listScoped
    await direct.discover()
    expect(events).toEqual(['first answer', 'lost', 'reachable'])
  })

  test('plain out-of-share refusal becomes ClaustrumCredentialError and drops the kept receipt', async () => {
    const timers = fakeTimers()
    const host = client()
    globals[symbol] = () => host
    const direct = custody(timers)
    await direct.authorize(identity)
    host.getScoped = mock(async () => {
      throw {
        code: 'not_found',
        class: 'permanent',
        action: 'gone',
        message: 'host secret',
      }
    })
    let refusal: unknown
    try {
      await direct.authorize(identity)
    } catch (error) {
      refusal = error
    }
    expect(refusal).toBeInstanceOf(ClaustrumCredentialError)
    expect(refusal).toMatchObject({
      code: 'not_found',
      class: 'permanent',
      action: 'gone',
    })
    expect((refusal as Error).message).not.toContain('host secret')
    expect(timers.pending()).toEqual([])
    expect(direct.keptReceiptState()).toEqual({ active: false, since: null })
    host.getScoped = mock(async () => {
      throw { code: 'connection_closed' }
    })
    // Only the later transport failure waits: the refusal already discarded
    // the kept receipt and must not have entered recovery itself.
    await expect(
      exhaustReceiptWait(direct.authorize(identity), timers),
    ).rejects.toBeInstanceOf(ClaustrumUnreachableError)
  })

  test('401 reports use the client that served the receipt', async () => {
    const first = client()
    globals[symbol] = () => first
    const direct = custody()
    const receipt = await direct.authorize(identity)
    const second = client()
    globals[symbol] = () => second
    await direct.reportFailure(receipt, 401, 'direct')
    expect(first.reportAuthFailureScoped).toHaveBeenCalledWith({
      credentialId: identity.credentialId,
      enrollmentToken: '',
      providerStatus: 401,
      recordVersion: 7,
      reporterSource: 'direct',
    })
    expect(second.reportAuthFailureScoped).not.toHaveBeenCalled()
  })

  test('replacing a relay preserves hosted receipts and their empty enrollment argument', async () => {
    const first = client()
    globals[symbol] = () => first
    const direct = custody()
    const receipt = await direct.authorize(identity)
    const second = client()
    globals[symbol] = () => second
    direct.replaceClient(connectVaultHost('openai-auth'))
    expect(first.close).not.toHaveBeenCalled()
    expect(second.close).not.toHaveBeenCalled()
    first.close()
    await direct.reportFailure(receipt, 401, 'direct')
    expect(first.reportAuthFailureScoped).not.toHaveBeenCalled()
    expect(second.reportAuthFailureScoped).toHaveBeenCalledWith({
      credentialId: identity.credentialId,
      enrollmentToken: '',
      providerStatus: 401,
      recordVersion: 7,
      reporterSource: 'direct',
    })
    await direct.authorize(identity)
    expect(first.getScoped).toHaveBeenCalledTimes(1)
    expect(second.getScoped).toHaveBeenCalledTimes(1)
  })

  test('replacing a hosted client refuses a native client without changing custody', async () => {
    const host = client()
    globals[symbol] = () => host
    const direct = custody()
    const native = client()
    expect(() => direct.replaceClient(native)).toThrow(
      ClaustrumUnreachableError,
    )
    await direct.authorize(identity)
    expect(host.getScoped).toHaveBeenCalledTimes(1)
    expect(native.getScoped).not.toHaveBeenCalled()
    expect(native.close).not.toHaveBeenCalled()
  })

  test('native adapters remain structurally strict outside host authority', async () => {
    delete process.env.CORTEXKIT_VAULT_HOST
    const accessor = mock(() => client())
    globals[symbol] = accessor
    const native = client()
    const failure = { code: 'not_found', class: 'permanent', action: 'gone' }
    native.getScoped = mock(async () => {
      throw failure
    })
    await expect(
      custody({
        client: native,
        readToken: async () => ({
          token: '01'.repeat(32),
          token_generation: 1,
        }),
      }).authorize(identity),
    ).rejects.toMatchObject({ kind: 'unavailable' })
    await fs.writeFile(
      join(directory, 'token.json'),
      JSON.stringify({ token: '01'.repeat(32), token_generation: 1 }),
      { mode: 0o600 },
    )
    await consumer({ connect: async () => native }).refresh()
    expect(accessor).not.toHaveBeenCalled()
  })

  test('host authority ignores an explicit consumer connection', async () => {
    const host = client()
    const accessor = mock(() => host)
    globals[symbol] = accessor
    const native = client()
    const connect = mock(async () => native)
    const hosted = consumer({ connect })
    const roster = await hosted.refresh()
    const row = roster?.rows[0]
    if (!row) throw new Error('host row missing')
    expect((await hosted.authorize(row.routeId)).accessToken).toBe(
      'host-access',
    )
    expect(connect).not.toHaveBeenCalled()
    expect(native.listScoped).not.toHaveBeenCalled()
    expect(native.getScoped).not.toHaveBeenCalled()
    expect(host.getScoped).toHaveBeenCalledTimes(1)
    expect(accessor).toHaveBeenCalledTimes(1)
    expect(accessor).toHaveBeenCalledWith('openai-auth')
  })

  test('host authority refuses a native custody client', () => {
    const accessor = mock(() => client())
    globals[symbol] = accessor
    const native = client()
    expect(() => custody({ client: native })).toThrow(ClaustrumUnreachableError)
    expect(native.listScoped).not.toHaveBeenCalled()
    expect(native.getScoped).not.toHaveBeenCalled()
    expect(accessor).not.toHaveBeenCalled()
  })

  test('host custody accepts the shared wrapped client without reconnecting', async () => {
    const host = client()
    const accessor = mock(() => host)
    globals[symbol] = accessor
    const wrapped = connectVaultHost('anthropic-auth')
    const direct = custody({ client: wrapped, pluginId: 'anthropic-auth' })
    expect((await direct.authorize(identity)).accessToken).toBe('host-access')
    expect(accessor).toHaveBeenCalledTimes(1)
    expect(accessor).toHaveBeenCalledWith('anthropic-auth')
    expect(host.getScoped).toHaveBeenCalledTimes(1)
  })

  test('watch, usage reports and insula go through the host client', async () => {
    const host = client()
    const stop = mock(() => {})
    host.watchScoped = mock(() => ({
      stop,
      closed: Promise.resolve({ kind: 'stopped' as const }),
    }))
    host.reportUsageScoped = mock(async () => {})
    host.insula = {
      connectionFile: 'host-relay',
      getUsage: mock(async () => ({ entries: [] })),
      watchUsage: mock(() => ({ stop, closed: Promise.resolve() })),
    }
    globals[symbol] = () => host
    const wrapped = connectVaultHost('openai-auth')
    const watch = wrapped.watchScoped?.(() => {}, { enrollmentToken: '' })
    await watch?.closed
    watch?.stop()
    await wrapped.reportUsageScoped?.({
      credentialId: identity.credentialId,
      enrollmentToken: '',
      reading: {
        provider: 'codex',
        account: identity.accountIdentity,
        observedAt: now,
        windows: [],
      },
    })
    await wrapped.insula?.getUsage()
    const usageWatch = wrapped.insula?.watchUsage?.(() => {})
    await usageWatch?.closed
    usageWatch?.stop()
    expect(host.watchScoped).toHaveBeenCalledTimes(1)
    expect(host.reportUsageScoped).toHaveBeenCalledTimes(1)
    expect(host.insula.getUsage).toHaveBeenCalledTimes(1)
    expect(host.insula.watchUsage).toHaveBeenCalledTimes(1)
    expect(stop).toHaveBeenCalledTimes(2)
    const minimal = client()
    globals[symbol] = () => minimal
    const withoutOptions = connectVaultHost('openai-auth')
    expect(withoutOptions.watchScoped).toBeUndefined()
    expect(withoutOptions.reportUsageScoped).toBeUndefined()
    expect(withoutOptions.insula).toBeUndefined()
  })

  test('consumer uses host insula and custody flushes usage without reading a token', async () => {
    const host = client()
    host.reportUsageScoped = mock(async () => {})
    host.insula = {
      connectionFile: 'host-relay',
      getUsage: mock(async () => ({ entries: [] })),
    }
    globals[symbol] = () => host
    const hosted = consumer({
      insula: { provider: 'codex', normalize: () => undefined },
    })
    await hosted.refreshInsulaQuota()
    expect(host.insula.getUsage).toHaveBeenCalledTimes(1)
    const readToken = mock(async () => {
      throw new Error('token must not be read')
    })
    const direct = custody({ readToken })
    await direct.authorize(identity)
    const reading = {
      provider: 'codex',
      observedAtMs: now,
      account: identity.accountIdentity,
    }
    direct.reportUsage({ credentialId: identity.credentialId, reading })
    await direct.dispose()
    expect(host.reportUsageScoped).toHaveBeenCalledWith({
      credentialId: identity.credentialId,
      enrollmentToken: '',
      reading,
    })
    expect(readToken).not.toHaveBeenCalled()
  })

  test('custody opens the host roster watch without reading a token', async () => {
    const host = client()
    const opened = Promise.withResolvers<unknown>()
    const ended = Promise.withResolvers<{ kind: 'stopped' }>()
    host.watchScoped = mock((_onNotice, options) => {
      opened.resolve(options)
      return {
        stop: () => ended.resolve({ kind: 'stopped' }),
        closed: ended.promise,
      }
    })
    globals[symbol] = () => host
    const readToken = mock(async () => {
      throw new Error('token must not be read')
    })
    const direct = custody({ readToken })
    const watch = direct.watchRoster({
      onView: () => {},
      view: () => 'view-one',
    })
    expect(await opened.promise).toEqual({ enrollmentToken: '' })
    watch.close()
    expect(readToken).not.toHaveBeenCalled()
  })

  test('host authority ignores an explicit hub connection', async () => {
    const host = client()
    const accessor = mock(() => host)
    globals[symbol] = accessor
    const local = mock(() => false)
    const native = client()
    const connect = mock(async () => native)
    const hub = new ClaustrumDiscoveryHub({
      stateDir: directory,
      hostGeneration: 'opencode2',
      classifierInput: {},
      members: ['openai'],
      tokenPath: join(directory, 'absent-token.json'),
      pluginId: 'claustrum-auth',
      connect,
      family: {
        category: 'openai-native',
        refusalCodes: [],
        classify: () => ({ kind: 'mine', member: 'openai' }),
      },
      isCustodyActive: local,
      now: () => now,
      logger,
    })
    hubs.push(hub)
    const member = hub.member('openai', {})
    consumers.push(member)
    const roster = await member.refresh()
    expect(roster?.rows).toHaveLength(1)
    const row = roster?.rows[0]
    if (!row) throw new Error('host row missing')
    const receipt = await member.authorize(row.routeId)
    expect(receipt.accessToken).toBe('host-access')
    expect(connect).not.toHaveBeenCalled()
    expect(native.listScoped).not.toHaveBeenCalled()
    expect(native.getScoped).not.toHaveBeenCalled()
    expect(host.getScoped).toHaveBeenCalledTimes(1)
    expect(accessor).toHaveBeenCalledTimes(1)
    expect(accessor).toHaveBeenCalledWith('claustrum-auth')
    expect(local).not.toHaveBeenCalled()
  })
})
