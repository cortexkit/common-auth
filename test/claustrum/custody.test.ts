import { describe, expect, mock, test } from 'bun:test'
import {
  ClaustrumClient,
  type ClaustrumConnector,
  ClaustrumCredentialError,
} from '@cortexkit/claustrum-client'
import {
  type ClaustrumScopedClient,
  ClaustrumScopedCustody,
  ClaustrumUnreachableError,
  decideScopedRetryAfter401,
  isScopedCredentialRotation,
  projectVaultRoster,
} from '../../src/claustrum/index.ts'
import type {
  ScopedWatchEnd,
  ScopedWatchNoticeShape,
} from '../../src/claustrum/watch.ts'
import {
  captureLogger,
  deferred,
  exhaustReceiptWait,
  fakeTimers,
  family,
  inventoryRow,
  realApiKeyRow,
  unknownGrants,
  until,
} from './helpers.ts'

const identity = {
  credentialId: 'oauth:test:work',
  credentialType: 'oauth' as const,
  accountIdentity: 'account-1',
}
const served = {
  credentialId: identity.credentialId,
  accountId: identity.accountIdentity,
}
const row = inventoryRow()

function fixture(
  overrides: Partial<ClaustrumScopedClient> = {},
  extra: Partial<ConstructorParameters<typeof ClaustrumScopedCustody>[0]> = {},
) {
  const gets: unknown[] = []
  const reports: unknown[] = []
  const logs = captureLogger()
  let token = '01'.repeat(32)
  const client: ClaustrumScopedClient = {
    listScoped: async () => ({ rows: [row], view: 'view-1', ...unknownGrants }),
    getScoped: async (input) => {
      gets.push(input)
      return {
        ...served,
        material: 'test-access',
        recordVersion: 7,
        expiresAtMs: 1_000_000,
      }
    },
    reportAuthFailureScoped: async (input) => {
      reports.push(input)
    },
    close: () => {},
    ...overrides,
  }
  const custody = new ClaustrumScopedCustody({
    client,
    family,
    readToken: async () => ({ token, token_generation: 1 }),
    now: () => 1_000,
    logger: logs.logger,
    ...extra,
  })
  return {
    custody,
    client,
    gets,
    reports,
    logs,
    rotate: () => {
      token = '02'.repeat(32)
    },
  }
}

describe('scoped custody client replacement', () => {
  test('reports a pre-swap 401 through the replacement with the original token and version', async () => {
    const first = fixture()
    const next = fixture({
      getScoped: async () => ({
        ...served,
        material: 'next-access',
        recordVersion: 8,
        expiresAtMs: 1_000_000,
      }),
    })
    const attempt = await first.custody.authorize(identity)
    first.rotate()
    first.custody.replaceClient(next.client)
    await first.custody.authorize(identity)
    await first.custody.reportFailure(attempt, 403, 'direct')
    await first.custody.reportFailure(attempt, 429, 'direct')
    expect(next.reports).toEqual([])
    await first.custody.reportFailure(attempt, 401, 'relay_status_field')
    expect(next.reports).toEqual([
      {
        credentialId: identity.credentialId,
        enrollmentToken: '01'.repeat(32),
        providerStatus: 401,
        recordVersion: 7,
        reporterSource: 'relay_status_field',
      },
    ])
    expect(first.reports).toEqual([])
  })

  test('authorizes and lists through the replacement client', async () => {
    const first = fixture()
    const next = fixture({
      listScoped: mock(async () => ({
        rows: [row],
        view: 'next-view',
        ...unknownGrants,
      })),
    })
    first.custody.replaceClient(next.client)
    expect((await first.custody.authorize(identity)).accessToken).toBe(
      'test-access',
    )
    expect(next.gets).toEqual([
      {
        credentialId: identity.credentialId,
        enrollmentToken: '01'.repeat(32),
        minTtlMs: 300_000,
      },
    ])
    expect(first.gets).toEqual([])
    expect((await first.custody.discover()).view).toBe('next-view')
    expect(next.client.listScoped).toHaveBeenCalledWith('01'.repeat(32))
  })

  test('keeps a last-good receipt across replacement and drops a kept 401 without reporting', async () => {
    const timers = fakeTimers()
    const first = fixture(
      {
        listScoped: async () => {
          throw new ClaustrumUnreachableError()
        },
      },
      timers,
    )
    const next = fixture({
      getScoped: async () => {
        throw new ClaustrumUnreachableError()
      },
      listScoped: async () => {
        throw new ClaustrumUnreachableError()
      },
    })
    try {
      const original = await first.custody.authorize(identity)
      first.custody.transportLost()
      const before = await first.custody.authorize(identity)
      expect(before.fromKeptReceipt).toBe(true)
      const state = first.custody.keptReceiptState()
      first.custody.replaceClient(next.client)
      expect(first.custody.keptReceiptState()).toEqual(state)
      const kept = await first.custody.authorize(identity)
      expect(kept.fromKeptReceipt).toBe(true)
      expect(kept.accessToken).toBe(original.accessToken)
      expect(kept.recordVersion).toBe(7)
      await first.custody.reportFailure(kept, 401, 'direct')
      expect(first.reports).toEqual([])
      expect(next.reports).toEqual([])
      await expect(
        exhaustReceiptWait(first.custody.authorize(identity), timers),
      ).rejects.toThrow()
    } finally {
      await first.custody.dispose()
    }
  })

  test('refuses another custody receipt after replacement', async () => {
    const first = fixture()
    const next = fixture()
    const foreign = await next.custody.authorize(identity)
    first.custody.replaceClient(next.client)
    await expect(
      first.custody.reportFailure(foreign, 401, 'direct'),
    ).rejects.toMatchObject({ kind: 'no-receipt' })
    expect(first.reports).toEqual([])
    expect(next.reports).toEqual([])
  })

  test('replacement never closes either client and disposal closes only the current client', async () => {
    const first = fixture({ close: mock(() => {}) })
    const next = fixture({ close: mock(() => {}) })
    first.custody.replaceClient(next.client)
    expect(first.client.close).not.toHaveBeenCalled()
    expect(next.client.close).not.toHaveBeenCalled()
    await first.custody.dispose()
    expect(first.client.close).not.toHaveBeenCalled()
    expect(next.client.close).toHaveBeenCalledTimes(1)
    expect(() => first.custody.replaceClient(first.client)).toThrow(
      expect.objectContaining({ kind: 'closed' }),
    )
    expect(() => first.custody.replaceClient(next.client)).toThrow(
      expect.objectContaining({ kind: 'closed' }),
    )
  })

  test('queued usage follows the replacement and retains ownership', async () => {
    const first = fixture({ reportUsageScoped: mock(async () => {}) })
    const next = fixture({ reportUsageScoped: mock(async () => {}) })
    await first.custody.authorize(identity)
    first.custody.reportUsage({
      credentialId: identity.credentialId,
      reading: { provider: 'test-provider', observedAtMs: 1 },
    })
    first.custody.replaceClient(next.client)
    await first.custody.dispose()
    expect(first.client.reportUsageScoped).not.toHaveBeenCalled()
    expect(next.client.reportUsageScoped).toHaveBeenCalledTimes(1)
    expect(next.client.reportUsageScoped).toHaveBeenCalledWith({
      credentialId: identity.credentialId,
      reading: { provider: 'test-provider', observedAtMs: 1 },
      enrollmentToken: '01'.repeat(32),
    })
  })

  function watchFixture() {
    let opened = false
    let notice!: (notice: ScopedWatchNoticeShape) => void
    const ended = deferred<ScopedWatchEnd>()
    const stop = mock(() => ended.resolve({ kind: 'ended' }))
    const f = fixture({
      watchScoped: mock((onNotice) => {
        opened = true
        notice = onNotice
        return { stop, closed: ended.promise }
      }),
    })
    return {
      ...f,
      stop,
      opened: () => opened,
      notify: (seq = 1) =>
        notice({ kind: 'changed', view: 'view-1', epoch: 'epoch', seq }),
    }
  }

  test('reopens watches on replacement with the same handle and discovers across the gap', async () => {
    const first = watchFixture()
    const next = watchFixture()
    const views: string[] = []
    const modes: string[] = []
    await first.custody.discover()
    const watch = first.custody.watchRoster({
      onView: (view) => {
        views.push(view)
      },
      onMode: (mode) => modes.push(mode),
    })
    try {
      await until(first.opened, 'first watch opens')
      first.notify()
      await until(() => watch.mode === 'watching', 'first watch accepted')
      first.custody.replaceClient(next.client)
      expect(first.stop).toHaveBeenCalledTimes(1)
      expect(watch.mode).toBe('polling')
      await until(next.opened, 'replacement watch opens')
      next.notify()
      await until(() => views.length === 1, 'discovery across replacement gap')
      expect(views).toEqual(['view-1'])
      expect(watch.mode).toBe('watching')
      expect(modes).toEqual(['watching', 'polling', 'watching'])
      first.notify(3)
      await Bun.sleep(0)
      expect(views).toEqual(['view-1'])
      watch.close()
      expect(next.stop).toHaveBeenCalledTimes(1)
    } finally {
      await first.custody.dispose()
    }
  })

  test('same-client replacement leaves its receipt and open watch unchanged', async () => {
    const first = watchFixture()
    const attempt = await first.custody.authorize(identity)
    const watch = first.custody.watchRoster({ onView: () => {} })
    try {
      await until(first.opened, 'watch opens')
      first.notify()
      first.custody.replaceClient(first.client)
      expect(first.stop).not.toHaveBeenCalled()
      expect(first.client.watchScoped).toHaveBeenCalledTimes(1)
      expect(watch.mode).toBe('watching')
      await first.custody.reportFailure(attempt, 401, 'direct')
      expect(first.reports).toHaveLength(1)
    } finally {
      watch.close()
      await first.custody.dispose()
    }
  })

  test('replacement waits for an in-flight watch discovery before discovering again', async () => {
    const first = watchFixture()
    const next = watchFixture()
    const blocked = deferred<void>()
    const onView = mock(() => blocked.promise)
    const watch = first.custody.watchRoster({ onView })
    try {
      await until(first.opened, 'first watch opens')
      first.notify()
      await until(
        () => onView.mock.calls.length === 1,
        'first discovery starts',
      )
      first.custody.replaceClient(next.client)
      await until(next.opened, 'replacement watch opens')
      next.notify()
      await Bun.sleep(0)
      expect(onView).toHaveBeenCalledTimes(1)
      blocked.resolve()
      await until(
        () => onView.mock.calls.length === 2,
        'replacement discovery starts',
      )
    } finally {
      blocked.resolve()
      watch.close()
      await first.custody.dispose()
    }
  })
})

describe('scoped custody dispatch authorization', () => {
  test('a real apikey row is mine and serves with the derived api_key type', async () => {
    const key = realApiKeyRow()
    const { custody } = fixture(
      {
        listScoped: async () => ({ rows: [key], view: 'v', ...unknownGrants }),
        getScoped: async () => ({
          credentialId: key.id,
          material: 'static-key',
          recordVersion: 1,
          expiresAtMs: null,
        }),
      },
      {
        family: {
          category: 'llm-provider',
          refusalCodes: [],
          classify: (facts) =>
            facts.credentialType === 'api_key'
              ? { kind: 'mine', member: 'cerebras' }
              : { kind: 'not-mine' },
        },
      },
    )
    const inventory = await custody.discover()
    expect(inventory.credentials).toMatchObject([
      { credentialId: key.id, credentialType: 'api_key', member: 'cerebras' },
    ])
    expect(inventory.refused).toEqual([])
    expect(inventory.notMine).toBe(0)
    const credential = inventory.credentials[0]
    if (!credential) throw new Error('missing API-key credential')
    expect((await custody.authorize(credential)).credentialType).toBe('api_key')
  })

  test('authorizes every dispatch and rereads the consumer token', async () => {
    const f = fixture()
    await f.custody.authorize(identity)
    f.rotate()
    await f.custody.authorize(identity)
    expect(f.gets).toEqual([
      {
        credentialId: identity.credentialId,
        enrollmentToken: '01'.repeat(32),
        minTtlMs: 300_000,
      },
      {
        credentialId: identity.credentialId,
        enrollmentToken: '02'.repeat(32),
        minTtlMs: 300_000,
      },
    ])
  })

  test('does not reuse a successful credential when the next get refuses', async () => {
    let calls = 0
    const { custody } = fixture({
      getScoped: async () => {
        if (++calls > 1) throw new Error('revoked')
        return {
          ...served,
          material: 'test-access',
          recordVersion: 1,
          expiresAtMs: 1_000_000,
        }
      },
    })
    expect((await custody.authorize(identity)).accessToken).toBe('test-access')
    await expect(custody.authorize(identity)).rejects.toThrow()
    expect(calls).toBe(2)
  })

  test.each([
    { credentialId: 'other' },
    { accountId: 'replacement-account' },
    { expiresAtMs: 300_999 },
    { expiresAtMs: null },
    { recordVersion: Number.NaN },
    { recordVersion: -1 },
    { material: '' },
    { material: 'claustrum-tombstone:v1:test' },
    { material: 'secret\r\nheader' },
  ])('refuses invalid or changed serving identity %j', async (patch) => {
    const { custody } = fixture({
      getScoped: async () => ({
        ...served,
        material: 'test-access',
        recordVersion: 1,
        expiresAtMs: 1_000_000,
        ...patch,
      }),
    })
    await expect(custody.authorize(identity)).rejects.toThrow('Claustrum')
  })

  test('serves when the vault asserts no identity, and checks the plugin parse of the token instead', async () => {
    const reply = {
      credentialId: identity.credentialId,
      material: 'token-for-account-1',
      recordVersion: 1,
      expiresAtMs: 1_000_000,
    }
    const silent = fixture({ getScoped: async () => reply })
    expect((await silent.custody.authorize(identity)).accountIdentity).toBe(
      'account-1',
    )
    const parsed = fixture(
      { getScoped: async () => reply },
      { parseIdentity: (token) => token.replace('token-for-', '') },
    )
    expect((await parsed.custody.authorize(identity)).accessToken).toBe(
      'token-for-account-1',
    )
    const mismatch = fixture(
      { getScoped: async () => reply },
      { parseIdentity: () => 'account-2' },
    )
    await expect(mismatch.custody.authorize(identity)).rejects.toThrow(
      'identity changed',
    )
    const unclaimed = fixture(
      { getScoped: async () => reply },
      { parseIdentity: () => 'account-9' },
    )
    expect(
      (
        await unclaimed.custody.authorize({
          credentialId: identity.credentialId,
          credentialType: 'oauth',
        })
      ).accountIdentity,
    ).toBe('account-9')
  })

  test('the receipt keeps what the vault asserted apart from what the roster expected', async () => {
    const reply = {
      material: 'token-for-account-1',
      recordVersion: 1,
      expiresAtMs: 1_000_000,
    }
    const silent = await fixture({
      getScoped: async () => reply,
    }).custody.authorize(identity)
    expect(silent).toMatchObject({
      accountIdentity: 'account-1',
      expectedAccountIdentity: 'account-1',
      accountIdentitySource: 'expected',
    })
    expect(silent.assertedCredentialId).toBeUndefined()
    expect(silent.assertedAccountIdentity).toBeUndefined()
    const parsed = await fixture(
      { getScoped: async () => reply },
      { parseIdentity: (token) => token.replace('token-for-', '') },
    ).custody.authorize(identity)
    expect(parsed.accountIdentitySource).toBe('parsed')
    expect(parsed.assertedAccountIdentity).toBeUndefined()
    const asserted = await fixture().custody.authorize(identity)
    expect(asserted).toMatchObject({
      accountIdentity: 'account-1',
      assertedCredentialId: identity.credentialId,
      assertedAccountIdentity: 'account-1',
      accountIdentitySource: 'asserted',
    })
    const anonymous = await fixture({
      getScoped: async () => reply,
    }).custody.authorize({
      credentialId: identity.credentialId,
      credentialType: 'oauth',
    })
    expect(anonymous.accountIdentity).toBeUndefined()
    expect(anonymous.accountIdentitySource).toBe('none')
  })

  test('requireAssertion refuses a receipt unless the vault asserts the credential id and the expected account identity', async () => {
    const strict = (
      reply: Partial<Awaited<ReturnType<ClaustrumScopedClient['getScoped']>>>,
      parseIdentity?: (token: string) => string | undefined,
    ) =>
      fixture(
        {
          getScoped: async () => ({
            material: 'test-access',
            recordVersion: 1,
            expiresAtMs: 1_000_000,
            ...reply,
          }),
        },
        { requireAssertion: true, ...(parseIdentity && { parseIdentity }) },
      ).custody
    const refusals: Array<
      [
        string,
        ReturnType<typeof strict>,
        typeof identity | Omit<typeof identity, 'accountIdentity'>,
      ]
    > = [
      ['no served credential id', strict({ accountId: 'account-1' }), identity],
      [
        'no served account',
        strict({ credentialId: identity.credentialId }),
        identity,
      ],
      [
        'blank served account',
        strict({ credentialId: identity.credentialId, accountId: ' ' }),
        identity,
      ],
      [
        'parsed identity only',
        strict({ credentialId: identity.credentialId }, () => 'account-1'),
        identity,
      ],
      [
        'unknown expected account',
        strict(served),
        { credentialId: identity.credentialId, credentialType: 'oauth' },
      ],
      [
        'different served account',
        strict({ ...served, accountId: 'account-2' }),
        identity,
      ],
    ]
    for (const [name, custody, requested] of refusals) {
      const outcome = await custody.authorize(requested).then(
        () => `${name}: served`,
        (error: { kind?: string }) => `${name}: ${error.kind}`,
      )
      expect(outcome).toMatch(/: identity-(unasserted|changed)$/)
    }
    const ok = await strict(served).authorize(identity)
    expect(ok).toMatchObject({
      accountIdentity: 'account-1',
      assertedAccountIdentity: 'account-1',
      assertedCredentialId: identity.credentialId,
      accountIdentitySource: 'asserted',
    })
  })

  test('a static API key is served without an expiry and without a TTL demand', async () => {
    const f = fixture(
      {
        getScoped: async (input) => {
          f.gets.push(input)
          return {
            credentialId: 'apikey:test',
            material: 'sk-test-key',
            recordVersion: 2,
            expiresAtMs: null,
          }
        },
      },
      { family: { ...family, apiKeys: true } },
    )
    const attempt = await f.custody.authorize({
      credentialId: 'apikey:test',
      credentialType: 'api_key',
    })
    expect(attempt.accessToken).toBe('sk-test-key')
    expect(attempt.expiresAtMs).toBeNull()
    expect(f.gets).toEqual([
      { credentialId: 'apikey:test', enrollmentToken: '01'.repeat(32) },
    ])
  })

  test('reports only 401 using exact send-time enrollment and served version', async () => {
    const f = fixture()
    const attempt = await f.custody.authorize(identity)
    f.rotate()
    await f.custody.reportFailure(attempt, 403, 'direct')
    await f.custody.reportFailure(attempt, 429, 'direct')
    expect(f.reports).toHaveLength(0)
    await f.custody.reportFailure(attempt, 401, 'relay_status_field')
    expect(f.reports).toEqual([
      {
        credentialId: identity.credentialId,
        enrollmentToken: '01'.repeat(32),
        providerStatus: 401,
        recordVersion: 7,
        reporterSource: 'relay_status_field',
      },
    ])
    expect(JSON.stringify(attempt)).not.toContain('test-access')
    expect(JSON.stringify(attempt)).not.toContain('01'.repeat(32))
  })

  test('logs a delivered 401 report with its served version and no credential material', async () => {
    const f = fixture()
    const attempt = await f.custody.authorize(identity)
    await f.custody.reportFailure(attempt, 401, 'direct')
    const reported = f.logs.records.filter(
      (record) => record.message === 'scoped 401 reported',
    )
    expect(reported).toHaveLength(1)
    expect(reported[0]?.data).toEqual({
      credentialId: identity.credentialId,
      recordVersion: 7,
      reporterSource: 'direct',
    })
    const serialized = JSON.stringify(f.logs.records)
    expect(serialized).not.toContain('test-access')
    expect(serialized).not.toContain('01'.repeat(32))
  })

  test('does not log a 401 report the vault did not accept', async () => {
    const f = fixture({
      reportAuthFailureScoped: async () => {
        throw new Error('vault unavailable')
      },
    })
    const attempt = await f.custody.authorize(identity)
    await f.custody.reportFailure(attempt, 401, 'direct').catch(() => {})
    expect(
      f.logs.records.some((record) => record.message === 'scoped 401 reported'),
    ).toBe(false)
  })

  test('rejects a copied or foreign attempt receipt', async () => {
    const f = fixture()
    const attempt = await f.custody.authorize(identity)
    await expect(
      f.custody.reportFailure({ ...attempt }, 401, 'direct'),
    ).rejects.toThrow()
    await expect(
      fixture().custody.reportFailure(attempt, 401, 'direct'),
    ).rejects.toThrow()
  })

  test('close fences an in-flight credential reply', async () => {
    let resolve!: (
      value: Awaited<ReturnType<ClaustrumScopedClient['getScoped']>>,
    ) => void
    let entered!: () => void
    const started = new Promise<void>((r) => {
      entered = r
    })
    const { custody } = fixture({
      getScoped: () => {
        entered()
        return new Promise((r) => {
          resolve = r
        })
      },
    })
    const pending = custody.authorize(identity)
    await started
    custody.close()
    resolve({
      ...served,
      material: 'test-access',
      recordVersion: 1,
      expiresAtMs: 1_000_000,
    })
    await expect(pending).rejects.toThrow('closed')
  })

  test('aborted dispatch never asks the daemon for credentials', async () => {
    const f = fixture()
    await expect(
      f.custody.authorize(identity, AbortSignal.abort()),
    ).rejects.toThrow()
    expect(f.gets).toHaveLength(0)
  })
})

describe('scoped credential moving', () => {
  const moving = new ClaustrumCredentialError(
    'credential_moving',
    'transient',
    'retry',
  )
  const request = {
    credentialId: identity.credentialId,
    enrollmentToken: '01'.repeat(32),
  }
  // Without retries, the refusal itself reaches the caller.
  const once = { refreshRetry: false }
  const response = {
    ...served,
    material: 'moving-access',
    recordVersion: 7,
    expiresAtMs: 121_000,
  }

  test('serves a moving OAuth token with two minutes left without asking for a minimum again', async () => {
    const getScoped = mock<ClaustrumScopedClient['getScoped']>(
      async () => response,
    )
    getScoped.mockRejectedValueOnce(moving)
    const { custody } = fixture({ getScoped }, fakeTimers())
    const attempt = await custody.authorize(identity)
    expect(attempt.accessToken).toBe('moving-access')
    expect(attempt.fromKeptReceipt).toBeUndefined()
    expect(getScoped.mock.calls).toEqual([
      [{ ...request, minTtlMs: 300_000 }],
      [request],
    ])
    custody.close()
  })

  test.each([
    ['30 seconds left', { expiresAtMs: 31_000 }],
    ['another account', { accountId: 'other-account' }],
    ['an invalid record version', { recordVersion: -1 }],
  ] as const)(
    'reports the first refusal when the second answer has %s',
    async (_, fields) => {
      const getScoped = mock<ClaustrumScopedClient['getScoped']>(async () => ({
        ...response,
        ...fields,
      }))
      getScoped.mockRejectedValueOnce(moving)
      const { custody } = fixture({ getScoped }, fakeTimers())
      await expect(
        custody.authorize(identity, undefined, 'vault', once),
      ).rejects.toBe(moving)
      expect(getScoped).toHaveBeenCalledTimes(2)
      custody.close()
    },
  )

  test('reports the first refusal when the vault refuses both reads', async () => {
    const getScoped = mock<ClaustrumScopedClient['getScoped']>(async () => {
      throw new ClaustrumCredentialError('grant_denied', 'permanent', 'gone')
    })
    getScoped.mockRejectedValueOnce(moving)
    const { custody } = fixture({ getScoped }, fakeTimers())
    await expect(
      custody.authorize(identity, undefined, 'vault', once),
    ).rejects.toBe(moving)
    expect(getScoped).toHaveBeenCalledTimes(2)
    custody.close()
  })

  test('a cancellation between the two reads stops the second ask', async () => {
    const cancel = new AbortController()
    const reason = new Error('caller cancelled')
    const getScoped = mock<ClaustrumScopedClient['getScoped']>(async () => {
      throw moving
    })
    const { custody } = fixture(
      { getScoped },
      {
        ...fakeTimers(),
        onFirstAnswer: () => cancel.abort(reason),
      },
    )
    await expect(custody.authorize(identity, cancel.signal)).rejects.toBe(
      reason,
    )
    expect(getScoped).toHaveBeenCalledTimes(1)
    custody.close()
  })

  test('the second ask uses only the remaining deadline and surfaces the outage', async () => {
    let now = 1_000
    const timers = fakeTimers()
    const second = deferred<typeof response>()
    const started = deferred<void>()
    const getScoped = mock<ClaustrumScopedClient['getScoped']>(async () => {
      started.resolve()
      return second.promise
    })
    getScoped.mockImplementationOnce(async () => {
      now += 2_000
      throw moving
    })
    const { custody } = fixture({ getScoped }, { ...timers, now: () => now })
    const pending = custody.authorize(identity)
    await started.promise
    expect(timers.pending()).toEqual([8_000])
    now += 8_000
    timers.fire(8_000)
    await expect(pending).rejects.toBeInstanceOf(ClaustrumUnreachableError)
    expect(getScoped).toHaveBeenCalledTimes(2)
    custody.close()
    second.resolve(response)
  })

  test.each([
    [
      'another transient code',
      new ClaustrumCredentialError('vault_locked', 'transient', 'retry'),
      identity,
    ],
    [
      'a permanent moving refusal',
      new ClaustrumCredentialError('credential_moving', 'permanent', 'gone'),
      identity,
    ],
    [
      'an API key',
      moving,
      { credentialId: 'apikey:test', credentialType: 'api_key' },
    ],
  ] as const)(
    'does not retry %s without a minimum',
    async (_, refusal, binding) => {
      const getScoped = mock<ClaustrumScopedClient['getScoped']>(async () => {
        throw refusal
      })
      const { custody } = fixture({ getScoped }, fakeTimers())
      await expect(
        custody.authorize(binding, undefined, 'vault', once),
      ).rejects.toBe(refusal)
      expect(getScoped).toHaveBeenCalledTimes(1)
      custody.close()
    },
  )

  test('keeps the five-minute expiry check for the first answer', async () => {
    const getScoped = mock<ClaustrumScopedClient['getScoped']>(
      async () => response,
    )
    const { custody } = fixture({ getScoped }, fakeTimers())
    await expect(custody.authorize(identity)).rejects.toMatchObject({
      kind: 'insufficient-validity',
    })
    expect(getScoped).toHaveBeenCalledTimes(1)
    custody.close()
  })
})

describe('scoped credential refresh failure', () => {
  function refreshFailure() {
    return new ClaustrumCredentialError('refresh_failed', 'transient', 'retry')
  }

  function clock() {
    let now = 1_000
    const timers = fakeTimers()
    async function waitForArmed(delay: number) {
      for (
        let turn = 0;
        turn < 100 && !timers.pending().includes(delay);
        turn++
      )
        await Promise.resolve()
      expect(timers.pending()).toContain(delay)
    }
    return {
      ...timers,
      waitForArmed,
      now: () => now,
      advance(ms: number) {
        now += ms
      },
      async fireAfterArmed(delay: number, elapsed = delay) {
        await waitForArmed(delay)
        now += elapsed
        timers.fire(delay)
      },
    }
  }

  const refreshed = {
    ...served,
    material: 'refreshed-access',
    recordVersion: 8,
    expiresAtMs: 2_000_000,
  }

  test('serves and keeps a usable receipt when the vault answers refresh_failed', async () => {
    const onTransportLost = mock(() => {})
    const timers = fakeTimers()
    const { custody, client } = fixture({}, { ...timers, onTransportLost })
    const fresh = await custody.authorize(identity)
    const failRead = mock(async () => {
      throw refreshFailure()
    })
    client.getScoped = failRead

    const kept = await custody.authorize(identity)
    expect(kept.fromKeptReceipt).toBe(true)
    expect(kept.accessToken).toBe(fresh.accessToken)
    expect(kept.recordVersion).toBe(fresh.recordVersion)
    expect(custody.keptReceiptState()).toEqual({ active: true, since: 1_000 })
    expect((await custody.authorize(identity)).fromKeptReceipt).toBe(true)
    expect(failRead).toHaveBeenCalledTimes(2)
    expect(onTransportLost).not.toHaveBeenCalled()
    expect(timers.pending()).toEqual([])
  })

  test.each([false, true])(
    'serves the third read after 250 and 500 ms (expired kept receipt: %s)',
    async (seedKept) => {
      const timers = clock()
      const { custody, client } = fixture({}, timers)
      if (seedKept) {
        await custody.authorize(identity)
        timers.advance(939_000) // exactly one minute of validity is not usable
      }
      let reads = 0
      client.getScoped = async () => {
        if (++reads < 3) throw refreshFailure()
        return refreshed
      }
      const pending = custody.authorize(identity)
      await timers.fireAfterArmed(250)
      await timers.fireAfterArmed(500)
      const attempt = await pending
      expect(reads).toBe(3)
      expect(attempt.recordVersion).toBe(8)
      expect(attempt.fromKeptReceipt).toBeUndefined()
      client.getScoped = async () => {
        throw refreshFailure()
      }
      expect(await custody.authorize(identity)).toMatchObject({
        fromKeptReceipt: true,
        recordVersion: 8,
      })
      expect(timers.pending()).toEqual([])
    },
  )

  test('spends only the remaining receipt budget and throws the last refresh error unchanged', async () => {
    const timers = clock()
    const onTransportLost = mock(() => {})
    const first = deferred<never>()
    const last = refreshFailure()
    const slow = deferred<typeof refreshed>()
    let reads = 0
    const { custody } = fixture(
      {
        getScoped: async () => {
          switch (++reads) {
            case 1:
              return await first.promise
            case 2:
              throw last
            case 3:
              throw last
            case 4:
              return await slow.promise
            default:
              throw new Error('unexpected read after budget')
          }
        },
      },
      { ...timers, onTransportLost },
    )
    const pending = custody.authorize(identity)
    // Let the first read start before spending part of its original 10 s wait.
    for (let turn = 0; turn < 100 && reads === 0; turn++)
      await Promise.resolve()
    expect(reads).toBe(1)
    timers.advance(400)
    first.reject(refreshFailure())
    await timers.fireAfterArmed(250)
    await timers.fireAfterArmed(500)
    await timers.fireAfterArmed(1_000)
    expect(reads).toBe(4)
    await timers.fireAfterArmed(9_600, 7_850)
    await expect(pending).rejects.toBe(last)
    slow.resolve(refreshed)
    expect(onTransportLost).not.toHaveBeenCalled()
    expect(timers.pending()).toEqual([])
  })

  test.each([false, true])(
    'shares one running retry across callers (first caller aborts: %s)',
    async (abortFirst) => {
      const timers = clock()
      const controller = new AbortController()
      const secondReadStarted = deferred<void>()
      const secondRead = deferred<typeof refreshed>()
      let reads = 0
      const { custody } = fixture(
        {
          getScoped: async () => {
            if (++reads === 1) throw refreshFailure()
            secondReadStarted.resolve()
            return await secondRead.promise
          },
        },
        timers,
      )
      const first = custody.authorize(identity, controller.signal)
      await timers.fireAfterArmed(250)
      await secondReadStarted.promise
      const second = custody.authorize(identity)
      // Let the second caller finish its enrollment read before aborting the first.
      for (let turn = 0; turn < 10; turn++) await Promise.resolve()
      if (abortFirst) {
        const reason = new Error('first dispatch cancelled')
        controller.abort(reason)
        await expect(first).rejects.toBe(reason)
      }
      secondRead.resolve(refreshed)
      const attempt = await second
      expect(attempt.recordVersion).toBe(8)
      if (!abortFirst) {
        const other = await first
        expect(other.recordVersion).toBe(8)
        expect(other).not.toBe(attempt)
      }
      expect(reads).toBe(2)
      expect(timers.pending()).toEqual([])
    },
  )

  test('abandoning the last waiter clears the retry and ignores its late receipt', async () => {
    const timers = clock()
    const controller = new AbortController()
    const lateRead = deferred<typeof refreshed>()
    let reads = 0
    const { custody, client } = fixture(
      {
        getScoped: async () => {
          if (++reads === 1) throw refreshFailure()
          return await lateRead.promise
        },
      },
      timers,
    )
    const pending = custody.authorize(identity, controller.signal)
    await timers.fireAfterArmed(250)
    expect(reads).toBe(2)
    const reason = new Error('only dispatch cancelled')
    controller.abort(reason)
    await expect(pending).rejects.toBe(reason)
    expect(timers.pending()).toEqual([])

    lateRead.resolve(refreshed)
    client.getScoped = async () => {
      if (++reads === 3) throw refreshFailure()
      return { ...refreshed, recordVersion: 9 }
    }
    const next = custody.authorize(identity)
    await timers.fireAfterArmed(250)
    expect((await next).recordVersion).toBe(9)
    expect(reads).toBe(4)
  })

  test('a matching caller arriving during outage recovery does not join the retry', async () => {
    const timers = clock()
    const secondRead = deferred<never>()
    let reads = 0
    const { custody } = fixture(
      {
        getScoped: async () => {
          if (++reads === 1) throw refreshFailure()
          if (reads === 2) return await secondRead.promise
          return refreshed
        },
      },
      timers,
    )
    const first = custody.authorize(identity)
    await timers.fireAfterArmed(250)
    const joined = custody.authorize(identity)
    for (let turn = 0; turn < 10; turn++) await Promise.resolve()
    secondRead.reject(new ClaustrumUnreachableError())
    await timers.waitForArmed(250)

    let refused: unknown
    const duringOutage = custody.authorize(identity).catch((error: unknown) => {
      refused = error
    })
    for (let turn = 0; turn < 100 && !refused; turn++) await Promise.resolve()
    expect(refused).toBeInstanceOf(ClaustrumUnreachableError)
    await duringOutage
    expect(reads).toBe(2)

    await timers.fireAfterArmed(250)
    expect((await first).recordVersion).toBe(8)
    expect((await joined).recordVersion).toBe(8)
    expect(reads).toBe(3)
    expect(timers.pending()).toEqual([])
  })

  test.each([
    ['vault_locked', { code: 'vault_locked', class: 'transient' }, undefined],
    ['invalid_response', { class: 'transient' }, undefined],
    [
      'refresh_failed',
      { code: 'refresh_failed', class: 'permanent' },
      undefined,
    ],
    [
      'home_unreachable',
      { code: 'home_unreachable', class: 'permanent' },
      undefined,
    ],
    [
      'refresh_failed',
      { code: 'refresh_failed', class: 'transient' },
      { refreshRetry: false },
    ],
  ] as const)(
    'refuses %s without refresh handling for envelope %j (options: %j)',
    async (code, envelope, options) => {
      const timers = fakeTimers()
      const authorizeWire = mock(
        async (): Promise<unknown> => ({
          result: {
            credential_id: served.credentialId,
            account_id: served.accountId,
            payload: Array.from(new TextEncoder().encode('test-access')),
            expires_at_ms: 1_000_000,
            record_version: 7,
          },
        }),
      )
      const client = await ClaustrumClient.connect({
        connectionFile: '/unused-test-connection',
        identity: { project_root: '/unused', harness: 'test', session: 'test' },
        logger: () => {},
        connector: async () =>
          ({
            call: authorizeWire,
            close: () => {},
          }) as unknown as Awaited<ReturnType<ClaustrumConnector>>,
      })
      const { custody } = fixture(
        {
          getScoped: client.getScoped.bind(client),
          close: () => client.close(),
        },
        timers,
      )
      try {
        await custody.authorize(identity)
        authorizeWire.mockImplementationOnce(async () => ({
          result: { error: { code: 'refresh_failed', class: 'transient' } },
        }))
        expect((await custody.authorize(identity)).fromKeptReceipt).toBe(true)
        expect(custody.keptReceiptState().active).toBe(true)

        authorizeWire.mockImplementation(async () => ({
          result: { error: envelope },
        }))
        await expect(
          custody.authorize(identity, undefined, 'vault', options),
        ).rejects.toMatchObject({
          code,
          class: envelope.class,
        })
        expect(authorizeWire).toHaveBeenCalledTimes(3)
        expect(custody.keptReceiptState().active).toBe(false)
        expect(timers.pending()).toEqual([])
      } finally {
        custody.close()
      }
    },
  )

  const listing =
    (
      recordVersion: number,
      metadata: Parameters<typeof inventoryRow>[0] & {
        incarnation?: string
      } = {},
    ) =>
    async () => ({
      rows: [inventoryRow({ recordVersion, ...metadata })],
      view: 'view-1',
      ...unknownGrants,
    })
  const failRefresh = async () => {
    throw refreshFailure()
  }
  const failTransport = async () => {
    throw new ClaustrumUnreachableError()
  }

  // The vault has only a reference to the login. The vault that holds it is off,
  // or receives it now.
  const awayCodes = [
    'home_unreachable',
    'home_unavailable',
    'credential_moving',
  ]
  const failAway = (code: string) => async () => {
    throw new ClaustrumCredentialError(code, 'transient', 'retry')
  }

  test.each(awayCodes)(
    '%s serves the kept receipt until the other vault answers again',
    async (code) => {
      const { custody, client } = fixture({}, clock())
      const fresh = await custody.authorize(identity)
      client.getScoped = failAway(code)
      for (let send = 0; send < 2; send++)
        expect(await custody.authorize(identity)).toMatchObject({
          fromKeptReceipt: true,
          accessToken: fresh.accessToken,
          recordVersion: 7,
        })
      client.getScoped = async () => refreshed
      const attempt = await custody.authorize(identity)
      expect(attempt.fromKeptReceipt).toBeUndefined()
      expect(attempt.recordVersion).toBe(8)
      custody.close()
    },
  )

  test.each(awayCodes)(
    '%s without a kept receipt retries within the receipt budget',
    async (code) => {
      const timers = clock()
      const { custody, client } = fixture({ getScoped: failAway(code) }, timers)
      const pending = custody.authorize(identity)
      await timers.waitForArmed(250)
      client.getScoped = async () => refreshed
      await timers.fireAfterArmed(250)
      expect((await pending).recordVersion).toBe(8)
      custody.close()
    },
  )

  test.each(awayCodes)(
    '%s refuses a background read at once and keeps the receipt',
    async (code) => {
      const timers = clock()
      const { custody, client } = fixture({}, timers)
      await custody.authorize(identity)
      client.getScoped = failAway(code)
      await expect(
        custody.authorize(identity, undefined, 'vault', {
          refreshRetry: false,
        }),
      ).rejects.toMatchObject({ code })
      expect(timers.pending()).toEqual([])
      expect((await custody.authorize(identity)).fromKeptReceipt).toBe(true)
      custody.close()
    },
  )

  const departed: [string, ReturnType<typeof inventoryRow>[]][] = [
    ['gone', []],
    ['not active', [inventoryRow({ state: 'needs_reauth' })]],
    ['another account', [inventoryRow({ accountId: 'other-account' })]],
  ]
  for (const code of awayCodes)
    test.each(departed)(
      `${code} drops the receipt of a login that the listing shows as %s`,
      async (_, rows) => {
        const timers = clock()
        const { custody, client } = fixture({}, timers)
        await custody.authorize(identity)
        client.getScoped = failAway(code)
        client.listScoped = async () => ({
          rows,
          view: 'view-2',
          ...unknownGrants,
        })
        await expect(custody.authorize(identity)).rejects.toMatchObject({
          code,
        })
        const pending = custody.authorize(identity)
        await timers.waitForArmed(250)
        client.getScoped = async () => refreshed
        await timers.fireAfterArmed(250)
        const attempt = await pending
        expect(attempt.fromKeptReceipt).toBeUndefined()
        expect(attempt.accessToken).toBe('refreshed-access')
        custody.close()
      },
    )

  test.each(['refresh_failed', 'unreachable', 'known outage'])(
    'does not serve a receipt of an earlier enrollment (%s)',
    async (failure) => {
      const timers = clock()
      const { custody, client, rotate } = fixture({}, timers)
      await custody.authorize(identity)
      // The user removes this enrollment and approves a new one.
      rotate()
      client.getScoped =
        failure === 'refresh_failed' ? failRefresh : failTransport
      if (failure === 'known outage') custody.transportLost()
      const pending = custody.authorize(identity)
      await timers.waitForArmed(250)
      expect(custody.keptReceiptState().active).toBe(false)
      client.getScoped = async () => refreshed
      await timers.fireAfterArmed(250)
      const attempt = await pending
      expect(attempt.fromKeptReceipt).toBeUndefined()
      expect(attempt.accessToken).toBe('refreshed-access')
      custody.close()
    },
  )

  test.each(['send', 'listing'])(
    'a %s cancelled during the enrollment read keeps every receipt',
    async (kind) => {
      const token = { token: '01'.repeat(32), token_generation: 1 }
      let read = async () => token
      const { custody, client } = fixture(
        {},
        { ...clock(), readToken: () => read() },
      )
      await custody.authorize(identity)
      const reading = deferred<void>()
      const held = deferred<typeof token>()
      read = () => {
        reading.resolve()
        return held.promise
      }
      const controller = new AbortController()
      const cancelled =
        kind === 'send'
          ? custody.authorize(identity, controller.signal)
          : custody.discover(controller.signal)
      await reading.promise
      controller.abort()
      held.resolve(token)
      await expect(cancelled).rejects.toThrow()

      read = async () => token
      client.getScoped = failTransport
      expect((await custody.authorize(identity)).fromKeptReceipt).toBe(true)
      custody.close()
    },
  )

  test('a listing under a changed enrollment drops a receipt shown as active', async () => {
    const { custody, client, rotate } = fixture({}, clock())
    await custody.authorize(identity)
    client.getScoped = failRefresh
    expect((await custody.authorize(identity)).fromKeptReceipt).toBe(true)
    expect(custody.keptReceiptState().active).toBe(true)
    rotate()
    client.listScoped = failTransport
    await expect(custody.discover()).rejects.toThrow()
    expect(custody.keptReceiptState().active).toBe(false)
    custody.close()
  })

  test('a refresh retry of an earlier enrollment leaves no receipt for the new one', async () => {
    const timers = clock()
    const oldRead = deferred<typeof refreshed>()
    const newToken = '02'.repeat(32)
    let oldReads = 0
    const { custody, client, rotate } = fixture(
      {
        getScoped: async ({ enrollmentToken }) => {
          if (enrollmentToken === newToken || ++oldReads === 1)
            throw refreshFailure()
          return await oldRead.promise
        },
      },
      timers,
    )
    const first = custody.authorize(identity)
    await timers.fireAfterArmed(250)
    expect(oldReads).toBe(2)
    rotate()
    await expect(custody.authorize(identity)).rejects.toMatchObject({
      code: 'refresh_failed',
    })
    oldRead.resolve(refreshed)
    expect((await first).recordVersion).toBe(8)

    client.getScoped = failTransport
    const next = custody.authorize(identity)
    await timers.waitForArmed(250)
    client.getScoped = async () => ({ ...refreshed, recordVersion: 9 })
    await timers.fireAfterArmed(250)
    const attempt = await next
    expect(attempt.recordVersion).toBe(9)
    expect(attempt.fromKeptReceipt).toBeUndefined()
    custody.close()
  })

  test('refresh_failed retries instead of serving a superseded OAuth receipt', async () => {
    const timers = clock()
    const { custody, client } = fixture({ listScoped: listing(7) }, timers)
    await custody.authorize(identity)
    client.getScoped = failRefresh
    expect((await custody.authorize(identity)).fromKeptReceipt).toBe(true)
    client.listScoped = listing(8)
    await custody.discover()
    expect(custody.keptReceiptState().active).toBe(false)

    const pending = custody.authorize(identity)
    await timers.waitForArmed(250)
    client.getScoped = async () => refreshed
    await timers.fireAfterArmed(250)
    const attempt = await pending
    expect(attempt.recordVersion).toBe(8)
    expect(attempt.fromKeptReceipt).toBeUndefined()

    // The new receipt is not superseded, also when the same listing repeats.
    await custody.discover()
    client.getScoped = failRefresh
    expect(await custody.authorize(identity)).toMatchObject({
      fromKeptReceipt: true,
      recordVersion: 8,
    })
  })

  test('refresh_failed serves the kept OAuth receipt after a renewal of the same incarnation', async () => {
    const timers = clock()
    const { custody, client, logs } = fixture(
      { listScoped: listing(7, { incarnation: 'test-login-1' }) },
      {
        ...timers,
        sameAccount: (recorded, observed) => `${recorded}@org` === observed,
      },
    )
    await custody.discover()
    const fresh = await custody.authorize(identity)
    client.listScoped = listing(8, {
      incarnation: 'test-login-1',
      accountId: 'account-1@org',
    })
    await custody.discover()
    client.getScoped = failRefresh
    const pending = custody.authorize(identity)
    // Let a superseded receipt reach the retry instead of making a broken
    // fallback test hang waiting for the clock.
    try {
      const first = await Promise.race([pending, timers.waitForArmed(250)])
      expect(first).toMatchObject({ fromKeptReceipt: true, recordVersion: 7 })
      expect(first?.accessToken).toBe(fresh.accessToken)
      expect(first).not.toHaveProperty('incarnation')
      expect(JSON.stringify(logs.records)).not.toContain('test-login-1')
    } finally {
      custody.close()
    }
  })

  test.each([
    ['a changed incarnation', 8, { incarnation: 'test-login-2' }],
    [
      'a changed incarnation at the same version',
      7,
      { incarnation: 'test-login-2' },
    ],
    ['no incarnation', 8, {}],
    ['an empty incarnation', 8, { incarnation: '' }],
    ['no account', 8, { incarnation: 'test-login-1', accountId: undefined }],
    [
      'another account',
      8,
      { incarnation: 'test-login-1', accountId: 'other-account' },
    ],
    [
      'a throwing comparison',
      8,
      { incarnation: 'test-login-1', accountId: 'account-1@org' },
    ],
  ] as const)(
    'does not keep serving after a list shows %s',
    async (_, version, metadata) => {
      const timers = clock()
      const { custody, client } = fixture(
        { listScoped: listing(7, { incarnation: 'test-login-1' }) },
        {
          ...timers,
          sameAccount: (_recorded, observed) => {
            if (observed === 'account-1@org')
              throw new Error('comparison failed')
            return false
          },
        },
      )
      await custody.discover()
      await custody.authorize(identity)
      client.listScoped = listing(version, metadata)
      await custody.discover()
      // Returning to the original listing must not revive the receipt.
      client.listScoped = listing(7, { incarnation: 'test-login-1' })
      await custody.discover()
      client.getScoped = failRefresh
      const pending = custody.authorize(identity)
      await timers.waitForArmed(250)
      await timers.fireAfterArmed(10_000)
      await expect(pending).rejects.toMatchObject({ code: 'refresh_failed' })
      custody.close()
    },
  )

  test.each([
    ['same', 8, 'test-login-1'],
    ['changed', 6, 'test-login-2'],
  ] as const)(
    'a list arriving during the OAuth read shows the %s incarnation',
    async (kind, version, incarnation) => {
      const timers = clock()
      const read = deferred<typeof refreshed>()
      const started = deferred<void>()
      const { custody, client } = fixture(
        {
          listScoped: listing(7, { incarnation: 'test-login-1' }),
          getScoped: async () => {
            started.resolve()
            return read.promise
          },
        },
        timers,
      )
      await custody.discover()
      const first = custody.authorize(identity)
      await started.promise
      client.listScoped = listing(version, { incarnation })
      await custody.discover()
      if (kind === 'changed') {
        client.listScoped = listing(8, { incarnation: 'test-login-1' })
        await custody.discover()
      }
      read.resolve({ ...refreshed, recordVersion: 7 })
      expect((await first).fromKeptReceipt).toBeUndefined()

      client.getScoped = failRefresh
      const pending = custody.authorize(identity)
      if (kind === 'same') {
        expect(await pending).toMatchObject({
          fromKeptReceipt: true,
          recordVersion: 7,
        })
      } else {
        await timers.waitForArmed(250)
        await timers.fireAfterArmed(10_000)
        await expect(pending).rejects.toMatchObject({ code: 'refresh_failed' })
      }
      custody.close()
    },
  )

  test('a list from another enrollment cannot identify an OAuth renewal', async () => {
    const timers = clock()
    const { custody, client, rotate } = fixture(
      { listScoped: listing(7, { incarnation: 'test-login-1' }) },
      timers,
    )
    await custody.discover()
    rotate()
    await custody.authorize(identity)
    client.listScoped = listing(8, { incarnation: 'test-login-1' })
    await custody.discover()
    client.getScoped = failRefresh
    const pending = custody.authorize(identity)
    await timers.waitForArmed(250)
    await timers.fireAfterArmed(10_000)
    await expect(pending).rejects.toMatchObject({ code: 'refresh_failed' })
    custody.close()
  })

  test('refresh_failed throws after the retry budget when the receipt is superseded', async () => {
    const timers = clock()
    const { custody, client } = fixture({ listScoped: listing(8) }, timers)
    await custody.authorize(identity)
    await custody.discover()
    client.getScoped = failRefresh
    const pending = custody.authorize(identity)
    await timers.waitForArmed(250)
    await timers.fireAfterArmed(10_000)
    await expect(pending).rejects.toMatchObject({ code: 'refresh_failed' })
    expect(custody.keptReceiptState().active).toBe(false)
    expect(timers.pending()).toEqual([])
  })

  test('an outage serves a superseded OAuth receipt, but a later refresh_failed does not', async () => {
    const timers = clock()
    const { custody, client } = fixture({ listScoped: listing(8) }, timers)
    await custody.authorize(identity)
    await custody.discover()
    client.getScoped = failTransport
    expect(await custody.authorize(identity)).toMatchObject({
      fromKeptReceipt: true,
      recordVersion: 7,
    })
    expect(custody.keptReceiptState().active).toBe(true)

    custody.reachable()
    client.getScoped = failRefresh
    const pending = custody.authorize(identity)
    await timers.waitForArmed(250)
    expect(custody.keptReceiptState().active).toBe(false)
    client.getScoped = async () => refreshed
    await timers.fireAfterArmed(250)
    expect((await pending).recordVersion).toBe(8)
  })

  test.each(['refresh_failed', 'unreachable'])(
    'serves a receipt of the same enrollment and record version (%s)',
    async (failure) => {
      const { custody, client } = fixture({ listScoped: listing(7) }, clock())
      await custody.authorize(identity)
      await custody.discover()
      client.getScoped =
        failure === 'refresh_failed' ? failRefresh : failTransport
      expect(await custody.authorize(identity)).toMatchObject({
        fromKeptReceipt: true,
        recordVersion: 7,
      })
      expect(custody.keptReceiptState().active).toBe(true)
      custody.close()
    },
  )

  test.each([
    // The listing spells the kept receipt's account with its organization.
    ['a longer form of the same account', true, 'account-1@org', true],
    ['another account', true, 'other-account@org', false],
    ['a longer form, without the hook', false, 'account-1@org', false],
  ] as const)(
    'refresh_failed compares the listed account through sameAccount (%s)',
    async (_, hook, accountId, serves) => {
      const compare = mock(
        (recorded: string, observed: string) =>
          recorded.split('@')[0] === observed.split('@')[0],
      )
      const { custody, client } = fixture(
        {
          listScoped: async () => ({
            rows: [inventoryRow({ accountId, recordVersion: 7 })],
            view: 'view-1',
            ...unknownGrants,
          }),
        },
        { ...clock(), ...(hook && { sameAccount: compare }) },
      )
      await custody.authorize(identity)
      client.getScoped = failRefresh
      const pending = custody.authorize(identity)
      if (serves)
        expect(await pending).toMatchObject({
          fromKeptReceipt: true,
          accountIdentity: 'account-1',
          recordVersion: 7,
        })
      else
        await expect(pending).rejects.toMatchObject({ code: 'refresh_failed' })
      expect(custody.keptReceiptState().active).toBe(serves)
      expect(compare.mock.calls).toEqual(hook ? [['account-1', accountId]] : [])
      custody.close()
    },
  )

  test('a sameAccount exception on a listed account refuses the kept receipt', async () => {
    const { custody, client } = fixture(
      {
        listScoped: async () => ({
          rows: [inventoryRow({ accountId: 'account-1@org' })],
          view: 'view-1',
          ...unknownGrants,
        }),
      },
      {
        ...clock(),
        sameAccount: () => {
          throw new Error('identity parser failed')
        },
      },
    )
    await custody.authorize(identity)
    client.getScoped = failRefresh
    await expect(custody.authorize(identity)).rejects.toMatchObject({
      code: 'refresh_failed',
    })
    expect(custody.keptReceiptState().active).toBe(false)
    custody.close()
  })

  test('an older listing that answers after a newer read does not supersede it', async () => {
    const late = deferred<void>()
    const { custody, client } = fixture(
      {
        listScoped: async () => {
          await late.promise
          return await listing(7)()
        },
      },
      clock(),
    )
    await custody.authorize(identity)
    const discovery = custody.discover()
    client.getScoped = async () => refreshed
    await custody.authorize(identity)
    late.resolve()
    await discovery
    client.getScoped = failRefresh
    expect(await custody.authorize(identity)).toMatchObject({
      fromKeptReceipt: true,
      recordVersion: 8,
    })
  })

  test('a read that answers after a newer listing is kept as superseded', async () => {
    const timers = clock()
    const oldRead = deferred<typeof refreshed>()
    const readStarted = deferred<void>()
    const { custody, client } = fixture(
      {
        getScoped: async () => {
          readStarted.resolve()
          return await oldRead.promise
        },
      },
      timers,
    )
    const first = custody.authorize(identity)
    await readStarted.promise
    client.listScoped = listing(8)
    await custody.discover()
    // A listing taken earlier can answer last; it must not hide the newer one.
    client.listScoped = listing(7)
    await custody.discover()
    oldRead.resolve({ ...refreshed, recordVersion: 7 })
    const attempt = await first
    expect(attempt.recordVersion).toBe(7)
    expect(attempt.fromKeptReceipt).toBeUndefined()

    client.getScoped = failRefresh
    const pending = custody.authorize(identity)
    await timers.waitForArmed(250)
    client.getScoped = async () => refreshed
    await timers.fireAfterArmed(250)
    expect((await pending).recordVersion).toBe(8)
  })

  test.each([false, true])(
    'an outage does not serve a replaced API key (read answers after the listing: %s)',
    async (lateRead) => {
      const timers = clock()
      const key = {
        credentialId: 'apikey:test',
        credentialType: 'api_key' as const,
        accountIdentity: identity.accountIdentity,
      }
      const keyRead = (material: string, recordVersion: number) => ({
        credentialId: key.credentialId,
        accountId: key.accountIdentity,
        material,
        recordVersion,
        expiresAtMs: null,
      })
      const oldRead = deferred<ReturnType<typeof keyRead>>()
      const readStarted = deferred<void>()
      let listedVersion = 7
      const incarnation = { incarnation: 'test-key-1' }
      const { custody, client } = fixture(
        {
          getScoped: async () => {
            readStarted.resolve()
            return await oldRead.promise
          },
          listScoped: async () => ({
            rows: [
              inventoryRow({
                id: key.credentialId,
                accountId: key.accountIdentity,
                credentialType: 'api_key',
                refreshAdapter: undefined,
                recordVersion: listedVersion,
                ...incarnation,
              }),
            ],
            view: 'view-1',
            ...unknownGrants,
          }),
        },
        { ...timers, family: { ...family, apiKeys: true } },
      )
      await custody.discover()
      listedVersion = 8
      const first = custody.authorize(key)
      await readStarted.promise
      if (lateRead) await custody.discover()
      oldRead.resolve(keyRead('old-key', 7))
      expect((await first).accessToken).toBe('old-key')
      if (!lateRead) await custody.discover()

      client.getScoped = failTransport
      const pending = custody.authorize(key)
      await timers.waitForArmed(250)
      expect(custody.keptReceiptState().active).toBe(false)
      client.getScoped = async () => keyRead('new-key', 8)
      await timers.fireAfterArmed(250)
      expect((await pending).accessToken).toBe('new-key')

      // The listed version itself is current, so it still serves an outage.
      await custody.discover()
      client.getScoped = failTransport
      expect(await custody.authorize(key)).toMatchObject({
        fromKeptReceipt: true,
        recordVersion: 8,
      })
      custody.close()
    },
  )

  test('refresh_failed finds a replacement that no listing has shown yet', async () => {
    const timers = clock()
    const { custody, client } = fixture({}, timers)
    await custody.authorize(identity)
    const listScoped = mock(listing(8))
    client.listScoped = listScoped
    client.getScoped = failRefresh
    const pending = custody.authorize(identity)
    await timers.waitForArmed(250)
    expect(listScoped).toHaveBeenCalledTimes(1)
    client.getScoped = async () => refreshed
    await timers.fireAfterArmed(250)
    const attempt = await pending
    expect(attempt.accessToken).toBe('refreshed-access')
    expect(attempt.fromKeptReceipt).toBeUndefined()
    expect(timers.pending()).toEqual([])
  })

  test('concurrent sends share one listing before a kept receipt serves', async () => {
    const timers = clock()
    const { custody, client } = fixture({}, timers)
    await custody.authorize(identity)
    const blocked = deferred<void>()
    const listScoped = mock(async () => {
      await blocked.promise
      return await listing(7)()
    })
    client.listScoped = listScoped
    client.getScoped = failRefresh
    const sends = [custody.authorize(identity), custody.authorize(identity)]
    await timers.waitForArmed(2_000)
    for (let turn = 0; turn < 20; turn++) await Promise.resolve()
    blocked.resolve()
    for (const attempt of await Promise.all(sends))
      expect(attempt).toMatchObject({ fromKeptReceipt: true, recordVersion: 7 })
    expect(listScoped).toHaveBeenCalledTimes(1)
    expect(timers.pending()).toEqual([])
  })

  test('a listing that answered during the vault read is not read again', async () => {
    const { custody, client } = fixture({}, clock())
    await custody.authorize(identity)
    const listScoped = mock(listing(7))
    client.listScoped = listScoped
    const readStarted = deferred<void>()
    const read = deferred<never>()
    client.getScoped = async () => {
      readStarted.resolve()
      return await read.promise
    }
    const pending = custody.authorize(identity)
    await readStarted.promise
    await custody.discover()
    read.reject(refreshFailure())
    expect((await pending).fromKeptReceipt).toBe(true)
    expect(listScoped).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['unreachable', () => new ClaustrumUnreachableError()],
    [
      'transient refusal',
      () => new ClaustrumCredentialError('vault_locked', 'transient', 'retry'),
    ],
    ['unknown error', () => new Error('listing failed')],
  ])(
    'serves a kept receipt when the listing fails (%s)',
    async (_, failure) => {
      const { custody, client } = fixture({}, clock())
      await custody.authorize(identity)
      client.listScoped = async () => {
        throw failure()
      }
      client.getScoped = failRefresh
      expect((await custody.authorize(identity)).fromKeptReceipt).toBe(true)
      expect(custody.keptReceiptState().active).toBe(true)
      custody.close()
    },
  )

  test('does not serve a kept receipt when the listing refuses the enrollment', async () => {
    const timers = clock()
    const { custody, client } = fixture({}, timers)
    await custody.authorize(identity)
    const refusal = new ClaustrumCredentialError(
      'enrollment_revoked',
      'permanent',
      'gone',
    )
    client.listScoped = async () => {
      throw refusal
    }
    client.getScoped = failRefresh
    const pending = custody.authorize(identity)
    await timers.waitForArmed(250)
    client.getScoped = async () => {
      throw refusal
    }
    await timers.fireAfterArmed(250)
    await expect(pending).rejects.toBe(refusal)
  })

  test.each([
    [0, 2_000],
    [9_000, 1_000],
  ])(
    'a hung listing serves after its share of the budget (read took %d ms)',
    async (readTime, wait) => {
      const timers = clock()
      const { custody, client } = fixture({}, timers)
      await custody.authorize(identity)
      const never = deferred<never>()
      client.listScoped = () => never.promise
      client.getScoped = async () => {
        // Spend the time after custody armed the timer of this read.
        await Promise.resolve()
        timers.advance(readTime)
        throw refreshFailure()
      }
      const pending = custody.authorize(identity)
      await timers.fireAfterArmed(wait)
      expect((await pending).fromKeptReceipt).toBe(true)
      expect(timers.pending()).toEqual([])
    },
  )

  test('an aborted send stops waiting for the listing', async () => {
    const timers = clock()
    const { custody, client } = fixture({}, timers)
    await custody.authorize(identity)
    const never = deferred<never>()
    client.listScoped = () => never.promise
    client.getScoped = failRefresh
    const controller = new AbortController()
    const pending = custody.authorize(identity, controller.signal)
    await timers.waitForArmed(2_000)
    const reason = new Error('dispatch cancelled')
    controller.abort(reason)
    await expect(pending).rejects.toBe(reason)
    expect(timers.pending()).toEqual([])
  })

  test.each([
    ['not listed', []],
    ['another account', [inventoryRow({ accountId: 'account-2' })]],
    ['not usable', [inventoryRow({ state: 'needs_reauth' })]],
  ])(
    'refuses every waiting send when the credential is %s',
    async (_, rows) => {
      const timers = clock()
      const { custody, client } = fixture({}, timers)
      await custody.authorize(identity)
      client.listScoped = async () => ({
        rows,
        view: 'view-2',
        ...unknownGrants,
      })
      client.getScoped = failRefresh
      const sends = await Promise.allSettled([
        custody.authorize(identity),
        custody.authorize(identity),
      ])
      for (const send of sends)
        expect(send).toMatchObject({
          status: 'rejected',
          reason: { code: 'refresh_failed' },
        })
      expect(timers.pending()).toEqual([])

      // The receipt is gone, so an outage cannot serve it either.
      client.getScoped = failTransport
      const pending = custody.authorize(identity)
      await timers.waitForArmed(250)
      custody.close()
      await expect(pending).rejects.toThrow('closed')
    },
  )

  test.each([
    ['undecodable', [], [`${identity.credentialId}: invalid_state`]],
    ['unidentified', [], ['row 0: invalid_id']],
    ['malformed', [inventoryRow({ accountId: ' ' })], undefined],
    ['without an account', [inventoryRow({ accountId: undefined })], undefined],
  ])(
    'serves a kept receipt when its listed row is %s',
    async (_, rows, undecodableRows) => {
      const { custody, client } = fixture({}, clock())
      await custody.authorize(identity)
      client.listScoped = async () => ({
        rows,
        view: 'view-2',
        ...unknownGrants,
        ...(undecodableRows && { undecodableRows }),
      })
      client.getScoped = failRefresh
      expect(await custody.authorize(identity)).toMatchObject({
        fromKeptReceipt: true,
        recordVersion: 7,
      })
    },
  )

  test('an unreachable vault read serves without a listing', async () => {
    const { custody, client } = fixture({}, clock())
    await custody.authorize(identity)
    const listScoped = mock(listing(7))
    client.listScoped = listScoped
    client.getScoped = failTransport
    expect((await custody.authorize(identity)).fromKeptReceipt).toBe(true)
    expect(listScoped).not.toHaveBeenCalled()
    custody.close()
  })
})

describe('scoped discovery', () => {
  test('filters by native protocol, not model vendor or credential ID spelling', async () => {
    const { custody } = fixture({
      listScoped: async () => ({
        ...unknownGrants,
        view: 'changed',
        rows: [
          row,
          { ...row, id: 'arbitrary-label', accountId: 'account-2' },
          { ...row, id: 'oauth:test:proxy', refreshAdapter: 'cursor' },
          {
            ...row,
            id: 'apikey:openrouter',
            credentialType: 'api_key',
            refreshAdapter: undefined,
          },
          { ...row, id: 'no-read', operations: ['sign'] },
          { ...row, id: 'other-grant', categories: ['other-native'] },
        ],
      }),
    })
    const inventory = await custody.discover()
    expect(inventory.view).toBe('changed')
    expect(
      inventory.credentials.map((credential) => credential.credentialId),
    ).toEqual([row.id, 'arbitrary-label'])
  })

  test('a category family refuses gateway OAuth rows that otherwise belong to it', async () => {
    const gateway = inventoryRow({
      id: 'oauth:test:gateway',
      authMethod: 'gateway',
    })
    const { custody } = fixture({
      listScoped: async () => ({
        ...unknownGrants,
        view: 'v',
        rows: [
          row,
          ...(['chatgpt', 'antigravity', 'oauth'] as const).map((authMethod) =>
            inventoryRow({ id: `oauth:test:${authMethod}`, authMethod }),
          ),
          gateway,
          inventoryRow({ id: 'oauth:test:apikey', authMethod: 'apikey' }),
          { ...gateway, id: 'other-category', categories: ['other-native'] },
          { ...gateway, id: 'wrong-adapter', refreshAdapter: 'cursor' },
          { ...gateway, id: 'wrong-type', credentialType: 'apikey' },
          { ...gateway, id: 'no-read', operations: ['sign'] },
        ],
      }),
    })
    const inventory = await custody.discover()
    expect(inventory.credentials.map((c) => c.credentialId)).toEqual([
      row.id,
      'oauth:test:chatgpt',
      'oauth:test:antigravity',
      'oauth:test:oauth',
    ])
    expect(inventory.refused).toEqual([
      { credentialId: gateway.id, code: 'unknown-auth-method' },
      { credentialId: 'oauth:test:apikey', code: 'unknown-auth-method' },
    ])
    expect(inventory.notMine).toBeUndefined()
  })

  test('a category family that opts into API keys refuses non-apikey methods', async () => {
    const key = inventoryRow({
      id: 'apikey:test:legacy',
      credentialType: 'api_key',
      refreshAdapter: undefined,
    })
    const listScoped: ClaustrumScopedClient['listScoped'] = async () => ({
      ...unknownGrants,
      view: 'v',
      rows: [
        key,
        { ...key, id: 'apikey:test:native', authMethod: 'apikey' },
        { ...key, id: 'apikey:test:gateway', authMethod: 'gateway' },
        { ...key, id: 'apikey:test:oauth', authMethod: 'oauth' },
        {
          ...key,
          id: 'apikey:test:refreshable',
          refreshAdapter: family.refreshAdapter,
          authMethod: 'gateway',
        },
      ],
    })
    const off = await fixture({ listScoped }).custody.discover()
    expect(off.credentials).toEqual([])
    expect(off.refused).toBeUndefined()

    const on = await fixture(
      { listScoped },
      { family: { ...family, apiKeys: true } },
    ).custody.discover()
    expect(
      on.credentials.map((c) => [c.credentialId, c.credentialType]),
    ).toEqual([
      [key.id, 'api_key'],
      ['apikey:test:native', 'api_key'],
    ])
    expect(on.refused).toEqual([
      { credentialId: 'apikey:test:gateway', code: 'unknown-auth-method' },
      { credentialId: 'apikey:test:oauth', code: 'unknown-auth-method' },
    ])
  })

  test('admits static API keys by type and category only when the family opts in', async () => {
    const rows = [
      row,
      {
        ...row,
        id: 'apikey:test',
        accountId: undefined,
        credentialType: 'api_key',
        refreshAdapter: undefined,
      },
      {
        ...row,
        id: 'apikey:claims-refresh',
        credentialType: 'api_key',
      },
    ]
    const off = fixture({
      listScoped: async () => ({ rows, view: 'v', ...unknownGrants }),
    })
    expect(
      (await off.custody.discover()).credentials.map((c) => c.credentialId),
    ).toEqual([row.id])
    const on = fixture(
      { listScoped: async () => ({ rows, view: 'v', ...unknownGrants }) },
      { family: { ...family, apiKeys: true } },
    )
    expect(
      (await on.custody.discover()).credentials.map((c) => [
        c.credentialId,
        c.credentialType,
      ]),
    ).toEqual([
      [row.id, 'oauth'],
      ['apikey:test', 'api_key'],
    ])
  })

  test('retains non-active inventory rows for reconciliation, not dispatch', async () => {
    const { custody } = fixture({
      listScoped: async () => ({
        ...unknownGrants,
        view: 'changed',
        rows: [{ ...row, state: 'needs_reauth' }],
      }),
    })
    expect((await custody.discover()).credentials[0]?.state).toBe(
      'needs_reauth',
    )
  })

  test('an absent identity is no claim, and a malformed record is skipped instead of refusing the inventory', async () => {
    const f = fixture({
      listScoped: async () => ({
        ...unknownGrants,
        view: 'changed',
        rows: [
          { ...row, accountId: undefined },
          { ...row, id: 'oauth:test:blank', accountId: ' ' },
          { ...row, id: 'oauth:test:dup', accountId: 'account-d' },
          { ...row, id: 'oauth:test:dup', accountId: 'account-e' },
          { ...row, id: 'oauth:test:ok', accountId: 'account-ok' },
        ],
      }),
    })
    const inventory = await f.custody.discover()
    expect(inventory.credentials).toEqual([
      { credentialId: row.id, credentialType: 'oauth', state: 'active' },
      {
        credentialId: 'oauth:test:ok',
        credentialType: 'oauth',
        accountIdentity: 'account-ok',
        state: 'active',
      },
    ])
    expect(inventory.skipped).toEqual([
      { credentialId: 'oauth:test:blank', reason: 'blank account identity' },
      { credentialId: 'oauth:test:dup', reason: 'duplicate credential id' },
      { credentialId: 'oauth:test:dup', reason: 'duplicate credential id' },
    ])
    expect(
      f.logs.records
        .filter((record) => record.level === 'warn')
        .map((record) => record.message),
    ).toEqual([
      'skipped malformed vault record',
      'skipped malformed vault record',
      'skipped malformed vault record',
    ])
  })
})

describe('scoped boundary failures', () => {
  test.each(['host-accessor-missing', 'host-accessor-failed'] as const)(
    'preserves %s when sanitizing unreachable requests and saved outages',
    async (reason) => {
      let now = 1_000
      const { custody, client } = fixture({}, { now: () => now })
      try {
        await custody.authorize(identity)
        client.getScoped = async () => {
          throw new ClaustrumUnreachableError(reason)
        }
        client.listScoped = async () => {
          throw new ClaustrumUnreachableError(reason)
        }
        await expect(custody.discover()).rejects.toMatchObject({ reason })
        expect((await custody.authorize(identity)).fromKeptReceipt).toBe(true)
        now = 1_000_000
        await expect(custody.authorize(identity)).rejects.toMatchObject({
          reason,
        })
        await expect(custody.authorize(identity)).rejects.toMatchObject({
          reason,
        })
      } finally {
        await custody.dispose()
      }
    },
  )

  test('does not coalesce overlapping authorizations', async () => {
    const f = fixture()
    await Promise.all([
      f.custody.authorize(identity),
      f.custody.authorize(identity),
    ])
    expect(f.gets).toHaveLength(2)
  })

  test('redacts unknown transport errors containing bearer params', async () => {
    const { custody } = fixture({
      getScoped: async () => {
        throw new Error(`failed params: ${'01'.repeat(32)}`)
      },
    })
    try {
      await custody.authorize(identity)
      throw new Error('authorization unexpectedly succeeded')
    } catch (error) {
      expect(String(error)).toBe(
        'ClaustrumConsumerError: Claustrum scoped operation failed',
      )
      expect(String(error)).not.toContain('01'.repeat(32))
    }
  })

  test('rejects a malformed consumer token before daemon dispatch', async () => {
    let called = false
    const custody = new ClaustrumScopedCustody({
      client: {
        listScoped: async () => {
          called = true
          return { rows: [], view: 'empty', ...unknownGrants }
        },
        getScoped: async () => {
          throw new Error('unexpected')
        },
        reportAuthFailureScoped: async () => {},
        close: () => {},
      },
      family,
      readToken: async () => ({ token: '', token_generation: 1 }),
    })
    await expect(custody.discover()).rejects.toThrow(
      'Invalid Claustrum enrollment token',
    )
    expect(called).toBe(false)
  })

  test('accepts JSON OAuth material without exposing it in the receipt projection', async () => {
    const { custody } = fixture({
      getScoped: async () => ({
        ...served,
        material: JSON.stringify({ access_token: 'test-json-access' }),
        recordVersion: 1,
        expiresAtMs: 1_000_000,
      }),
    })
    const attempt = await custody.authorize(identity)
    expect(attempt.accessToken).toBe('test-json-access')
    expect(JSON.stringify(attempt)).not.toContain('test-json-access')
  })
})

test('cancels an in-flight scoped get without waiting for its reply', async () => {
  let entered!: () => void
  let reply!: (
    value: Awaited<ReturnType<ClaustrumScopedClient['getScoped']>>,
  ) => void
  const started = new Promise<void>((resolve) => {
    entered = resolve
  })
  const { custody } = fixture({
    getScoped: () => {
      entered()
      return new Promise((resolve) => {
        reply = resolve
      })
    },
  })
  const controller = new AbortController()
  const pending = custody.authorize(identity, controller.signal)
  await started
  controller.abort(new Error('dispatch cancelled'))
  await expect(pending).rejects.toThrow('dispatch cancelled')
  reply({
    ...served,
    material: 'test-access',
    recordVersion: 1,
    expiresAtMs: 1_000_000,
  })
})

test('preserves the producer contract allowing record version zero', async () => {
  const { custody } = fixture({
    getScoped: async () => ({
      ...served,
      material: 'test-access',
      recordVersion: 0,
      expiresAtMs: 1_000_000,
    }),
  })
  expect((await custody.authorize(identity)).recordVersion).toBe(0)
})

const wireRow = {
  id: identity.credentialId,
  account_id: identity.accountIdentity,
  type: 'oauth',
  categories: [family.category],
  serves: ['test-vendor'],
  refresh_adapter: family.refreshAdapter,
  operations: ['read'],
  state: 'active',
  record_version: 1,
}

test.each([
  '',
  [{ ...wireRow, operations: 'read' }],
  [{ ...wireRow, id: 123 }],
  [{ ...wireRow, account_id: 123 }],
])(
  'producer decoder rejects malformed inventory before reconciliation: %j',
  async (credentials) => {
    let calls = 0
    const client = await ClaustrumClient.connect({
      connectionFile: '/unused-test-connection',
      identity: { project_root: '/unused', harness: 'test', session: 'test' },
      logger: () => {},
      connector: async () =>
        ({
          call: async () => {
            calls++
            return { result: { credentials, view: 'view' } }
          },
          close: () => {},
        }) as unknown as Awaited<ReturnType<ClaustrumConnector>>,
    })
    const custody = new ClaustrumScopedCustody({
      client,
      family,
      readToken: async () => ({ token: '01'.repeat(32), token_generation: 1 }),
    })
    try {
      await expect(custody.discover()).rejects.toThrow()
      expect(calls).toBe(1)
    } finally {
      custody.close()
    }
  },
)

test('only a changed record version for the same scoped credential and provider identity permits a 401 replay', () => {
  const attempt = {
    ...identity,
    accountIdentitySource: 'asserted' as const,
    accessToken: 'old',
    recordVersion: 7,
    expiresAtMs: 1_000_000,
  }
  expect(
    isScopedCredentialRotation(attempt, {
      ...attempt,
      accessToken: 'new',
      recordVersion: 8,
    }),
  ).toBe(true)
  for (const candidate of [
    undefined,
    { ...attempt, accessToken: 'new' },
    { ...attempt, credentialId: 'oauth:test:other', recordVersion: 8 },
    { ...attempt, accountIdentity: 'other-account', recordVersion: 8 },
  ]) {
    expect(isScopedCredentialRotation(attempt, candidate)).toBe(false)
  }
})

test('records both arms of a scoped 401 retry decision without credential material', () => {
  const logs = captureLogger()
  const attempt = {
    ...identity,
    accountIdentitySource: 'asserted' as const,
    accessToken: 'served-secret',
    recordVersion: 7,
    expiresAtMs: 1_000_000,
  }
  const rotated = {
    ...attempt,
    accessToken: 'rotated-secret',
    recordVersion: 8,
  }
  const retried = [
    decideScopedRetryAfter401('model', attempt, rotated, logs.logger),
    decideScopedRetryAfter401(
      'cachekeep',
      attempt,
      { ...attempt },
      logs.logger,
    ),
    decideScopedRetryAfter401('prime', attempt, undefined, logs.logger),
    decideScopedRetryAfter401(
      'pi-model',
      attempt,
      { ...rotated, accountIdentity: 'other-account' },
      logs.logger,
    ),
    decideScopedRetryAfter401(
      'pi-model-relay',
      attempt,
      { ...rotated, credentialId: 'oauth:test:other' },
      logs.logger,
    ),
  ]
  expect(retried).toEqual([true, false, false, false, false])
  expect(
    logs.records
      .filter((record) => record.message === 'scoped 401 re-authorized')
      .map((record) => record.data),
  ).toEqual([
    {
      site: 'model',
      credentialId: identity.credentialId,
      servedVersion: 7,
      currentVersion: 8,
      retry: true,
      reason: 'rotated',
    },
    {
      site: 'cachekeep',
      credentialId: identity.credentialId,
      servedVersion: 7,
      currentVersion: 7,
      retry: false,
      reason: 'version-unchanged',
    },
    {
      site: 'prime',
      credentialId: identity.credentialId,
      servedVersion: 7,
      currentVersion: null,
      retry: false,
      reason: 'reauthorize-failed',
    },
    {
      site: 'pi-model',
      credentialId: identity.credentialId,
      servedVersion: 7,
      currentVersion: 8,
      retry: false,
      reason: 'account-changed',
    },
    {
      site: 'pi-model-relay',
      credentialId: identity.credentialId,
      servedVersion: 7,
      currentVersion: 8,
      retry: false,
      reason: 'credential-changed',
    },
  ])
  expect(JSON.stringify(logs.records)).not.toContain('secret')
})

describe('what the vault listed about a receipt', () => {
  // Object.assign keeps the members out of the oldest supported client's types.
  const listed = (facts: { providerIds?: unknown; authMethod?: unknown }) =>
    Object.assign(inventoryRow(), facts)

  function listing(...first: ReturnType<typeof listed>[]) {
    let rows = first
    let refuse: Error | undefined
    const s = fixture({
      listScoped: async () => ({ rows, view: 'view-1', ...unknownGrants }),
      getScoped: async () => {
        if (refuse) throw refuse
        return {
          ...served,
          material: 'test-access',
          recordVersion: 7,
          expiresAtMs: 1_000_000,
        }
      },
    })
    return {
      ...s,
      list: async (...next: ReturnType<typeof listed>[]) => {
        rows = next
        return s.custody.discover()
      },
      refuse: (error: Error) => {
        refuse = error
      },
    }
  }

  test('a receipt has no facts before the first list and the listed ones after it', async () => {
    const s = listing(listed({ providerIds: ['a', 'b'], authMethod: 'oauth' }))
    expect(await s.custody.authorize(identity)).not.toHaveProperty('rowFacts')
    await s.custody.discover()
    const receipt = await s.custody.authorize(identity)
    expect(receipt.rowFacts).toEqual({
      providerIds: ['a', 'b'],
      authMethod: 'oauth',
    })
    expect(Object.isFrozen(receipt.rowFacts)).toBe(true)
    expect(Object.isFrozen(receipt.rowFacts?.providerIds)).toBe(true)
  })

  test('receipts served before and after a changed row keep their own facts', async () => {
    const s = listing(listed({ providerIds: ['a'], authMethod: 'oauth' }))
    await s.custody.discover()
    const before = await s.custody.authorize(identity)
    await s.list(listed({ providerIds: ['b'], authMethod: 'chatgpt' }))
    const after = await s.custody.authorize(identity)
    expect(before.rowFacts).toEqual({ providerIds: ['a'], authMethod: 'oauth' })
    expect(after.rowFacts).toEqual({
      providerIds: ['b'],
      authMethod: 'chatgpt',
    })
  })

  test('a kept receipt repeats the facts it was served with', async () => {
    const s = listing(listed({ providerIds: ['a'], authMethod: 'oauth' }))
    await s.custody.discover()
    await s.custody.authorize(identity)
    await s.list(listed({ providerIds: ['b'], authMethod: 'chatgpt' }))
    s.refuse(new ClaustrumUnreachableError())
    const kept = await s.custody.authorize(identity)
    expect(kept.fromKeptReceipt).toBe(true)
    expect(kept.rowFacts).toEqual({ providerIds: ['a'], authMethod: 'oauth' })
  })

  test('a list that arrives during the request does not describe the served record', async () => {
    let rows = [listed({ providerIds: ['a'], authMethod: 'oauth' })]
    const reply = Promise.withResolvers<void>()
    const s = fixture({
      listScoped: async () => ({ rows, view: 'view-1', ...unknownGrants }),
      getScoped: async () => {
        await reply.promise
        return {
          ...served,
          material: 'test-access',
          recordVersion: 7,
          expiresAtMs: 1_000_000,
        }
      },
    })
    await s.custody.discover()
    const pending = s.custody.authorize(identity)
    rows = [
      Object.assign(listed({ providerIds: ['b'], authMethod: 'chatgpt' }), {
        accountId: 'account-2',
        recordVersion: 8,
      }),
    ]
    await s.custody.discover()
    reply.resolve()
    expect((await pending).rowFacts).toEqual({
      providerIds: ['a'],
      authMethod: 'oauth',
    })
  })

  // The served record is version 7 of account-1.
  test.each([
    ['the same version', { recordVersion: 7 }, {}, true],
    ['an older version of the same account', { recordVersion: 6 }, {}, true],
    ['a newer version', { recordVersion: 8 }, {}, false],
    [
      'another account',
      { recordVersion: 7, accountId: 'account-2' },
      {},
      false,
    ],
    [
      'an older version of another account',
      { recordVersion: 6, accountId: 'account-2' },
      {},
      false,
    ],
    [
      'an older version without an account',
      { recordVersion: 6, accountId: undefined },
      {},
      false,
    ],
    [
      'the same version without an account',
      { recordVersion: 7, accountId: undefined },
      {},
      true,
    ],
    [
      'an older version of another person',
      { recordVersion: 6, personId: 'one' },
      { personId: 'two' },
      false,
    ],
    [
      'an older version without its person',
      { recordVersion: 6 },
      { personId: 'two' },
      false,
    ],
    [
      'an older version of the same person',
      { recordVersion: 6, personId: 'two' },
      { personId: 'two' },
      true,
    ],
  ] as const)(
    'facts of a listed row with %s',
    async (_name, listedAs, servedAs, used) => {
      const s = fixture({
        listScoped: async () => ({
          rows: [Object.assign(listed({ authMethod: 'oauth' }), listedAs)],
          view: 'view-1',
          ...unknownGrants,
        }),
        getScoped: async () => ({
          ...served,
          ...servedAs,
          material: 'test-access',
          recordVersion: 7,
          expiresAtMs: 1_000_000,
        }),
      })
      await s.custody.discover()
      expect((await s.custody.authorize(identity)).rowFacts).toEqual(
        used ? { authMethod: 'oauth' } : undefined,
      )
    },
  )

  test('facts from a list read with another enrollment are left out', async () => {
    const s = listing(listed({ providerIds: ['a'], authMethod: 'oauth' }))
    await s.custody.discover()
    s.rotate()
    expect(await s.custody.authorize(identity)).not.toHaveProperty('rowFacts')
  })

  test('only readable facts of the one listed row are taken', async () => {
    const s = listing()
    const facts = async (...rows: ReturnType<typeof listed>[]) => {
      await s.list(...rows)
      return (await s.custody.authorize(identity)).rowFacts
    }
    expect(await facts()).toBeUndefined()
    const other = Object.assign(listed({ authMethod: 'oauth' }), {
      id: 'oauth:test:other',
    })
    expect(await facts(other)).toBeUndefined()
    const row = listed({ providerIds: ['a'], authMethod: 'oauth' })
    expect(await facts(row, listed({ authMethod: 'chatgpt' }))).toBeUndefined()
    expect(
      await facts(listed({ providerIds: undefined, authMethod: undefined })),
    ).toBeUndefined()
    expect(
      await facts(listed({ providerIds: ['a', 1], authMethod: 'oauth' })),
    ).toEqual({ authMethod: 'oauth' })
    expect(await facts(listed({ providerIds: [] }))).toBeUndefined()
    const unreadable = Object.defineProperty(listed({}), 'providerIds', {
      get() {
        throw new Error('unreadable')
      },
    })
    expect(await facts(unreadable)).toBeUndefined()
  })

  test('the facts change neither the inventory nor the roster', async () => {
    const plain = await listing(listed({ providerIds: undefined })).list(
      listed({ providerIds: undefined }),
    )
    const known = await listing().list(
      listed({ providerIds: ['a'], authMethod: 'oauth' }),
    )
    expect(JSON.stringify(known)).toBe(JSON.stringify(plain))
    const project = (inventory: typeof known) =>
      JSON.stringify(projectVaultRoster(undefined, inventory, { now: 1 }))
    expect(project(known)).toBe(project(plain))
  })
})
