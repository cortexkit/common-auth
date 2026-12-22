import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test'
import * as fs from 'node:fs/promises'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  ClaustrumCredentialError,
  type ScopedInventoryRow,
} from '@cortexkit/claustrum-client'
import type { ClaustrumEnrollmentConnection } from '../../src/claustrum/index.js'
import {
  ClaustrumEnrollmentManager,
  connectClaustrumEnrollmentClient,
  hostEnrollmentPaths,
  VAULT_HOST_CONNECT_REFUSAL,
} from '../../src/claustrum/index.js'
import * as files from '../../src/fs/index.js'
import {
  PrivateFileError,
  setPrivateFilesBackendForTest,
} from '../../src/fs/private-files.js'
import { hasUnsafeWording } from '../../src/limits/wording.js'
import {
  connectSetupHost,
  HostNotEnrolledError,
} from '../../src/setup/enroll.js'
import {
  confirmEnrollmentAccess,
  enrollmentAccessLines,
} from '../../src/setup/enrollment-access.js'
import {
  runSetup,
  type SetupIO,
  setupEnrollment,
} from '../../src/setup/index.js'
import { chargeBasisUnknown } from '../claustrum/helpers.js'
import { startMockDaemon } from '../claustrum/mock-daemon.js'
import {
  fakeIO,
  fakeSetupProfile,
  plugin,
  setupTestRoot,
  terminal,
} from './helpers.js'

const roots: string[] = []
// The overall enrollment wait: five minutes, the length of the 300 one-second
// polls setup always made, now measured on the clock.
const WAIT_MS = 300_000
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  )
})
async function profile() {
  const root = await setupTestRoot('common-auth-setup-enroll-')
  roots.push(root)
  return root
}

/** A fake clock that each wait advances, so the overall bound runs instantly. */
function clock(rate = 1): Required<Pick<SetupIO, 'now' | 'wait'>> & {
  waits: number[]
} {
  let time = 0
  const waits: number[] = []
  return {
    waits,
    now: () => time,
    async wait(ms) {
      waits.push(ms)
      time += ms * rate
    },
  }
}

function vault(
  overrides: Partial<ClaustrumEnrollmentConnection>,
): ClaustrumEnrollmentConnection {
  return {
    close() {},
    async enrollPropose() {
      return { requestId: 'request-1' }
    },
    async enrollPoll() {
      return { status: 'pending' }
    },
    ...overrides,
  }
}

async function rejection(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise
  } catch (error) {
    return error as Error
  }
  throw new Error('enrollment did not fail')
}

const unsupported = () =>
  new ClaustrumCredentialError('unknown_method', 'transient', 'retry')

const newRequestLine =
  'The vault approved an earlier request, but its key was never saved here. Setup sends a new request; approve it again.'
const refusedText =
  'Claustrum enrollment refused; inspect its status with ck before rerunning setup.'

describe('setup enrollment file failures', () => {
  const raw = 'private@example.test, a token, and /not-the-enrollment-path'
  const ioError = (code: string) =>
    Object.assign(new Error(raw), { code, path: '/not-the-enrollment-path' })

  async function localFixture() {
    const setup = plugin(await profile())
    const paths = hostEnrollmentPaths(setup.vault.hosts.opencode.paths)
    const propose = mock(async () => ({ requestId: 'request-1' }))
    const poll = mock(async () => ({ status: 'pending' as const }))
    const term = terminal()
    const connect = (overrides: Partial<ClaustrumEnrollmentConnection> = {}) =>
      connectSetupHost(
        setup,
        'opencode',
        {
          ...clock(300),
          connect: async () =>
            vault({ enrollPropose: propose, enrollPoll: poll, ...overrides }),
        },
        term,
        async () => {},
      )
    return { paths, propose, poll, term, connect }
  }

  function expectLocal(error: Error, path: string, code: string) {
    expect(error).toBeInstanceOf(HostNotEnrolledError)
    expect(error).toMatchObject({ reason: 'local-files', path, code })
    expect(error.message).toContain(`${path} (${code})`)
    expect(error.message).not.toContain(raw)
    expect(error.message).not.toContain('/not-the-enrollment-path')
    expect(hasUnsafeWording(error.message)).toBe(false)
  }

  test('names an unwritable enrollment folder before a proposal', async () => {
    const { paths, propose, poll, term, connect } = await localFixture()
    const folder = dirname(paths.statePath)
    const mkdir = fs.mkdir
    const spy = spyOn(fs, 'mkdir').mockImplementation((async (
      path,
      options,
    ) => {
      if (path === folder) throw ioError('EACCES')
      return mkdir(path, options)
    }) as typeof fs.mkdir)
    if (process.platform === 'win32') {
      const api = await import('@cortexkit/private-files')
      setPrivateFilesBackendForTest({
        ...api,
        async createOwnerOnly(path, options) {
          if (path === folder) throw ioError('EACCES')
          return api.createOwnerOnly(path, options)
        },
      })
    }
    try {
      const error = await rejection(connect())
      expectLocal(error, folder, 'EACCES')
      expect(error.message).toContain("Setup can't write")
      expect(error.message).toContain('rerun setup')
      expect(propose).not.toHaveBeenCalled()
      expect(poll).not.toHaveBeenCalled()
      expect(term.lines.join('')).not.toContain('approve')
    } finally {
      spy.mockRestore()
      setPrivateFilesBackendForTest()
    }
  })

  test('names the ceremony lock when it cannot be created', async () => {
    const { paths, propose, poll, term, connect } = await localFixture()
    const acquire = files.acquireRefreshFileLock
    const spy = spyOn(files, 'acquireRefreshFileLock').mockImplementation(
      async (options) => {
        if (options.path === paths.statePath) throw ioError('EROFS')
        return acquire(options)
      },
    )
    try {
      expectLocal(
        await rejection(connect()),
        `${paths.statePath}.ceremony.lock`,
        'EROFS',
      )
      expect(propose).not.toHaveBeenCalled()
      expect(poll).not.toHaveBeenCalled()
      expect(term.lines.join('')).not.toContain('approve')
    } finally {
      spy.mockRestore()
    }
  })

  test.skipIf(process.platform === 'win32')(
    'names an unreadable enrollment file with its open error',
    async () => {
      const { paths, propose, connect } = await localFixture()
      const open = fs.open
      const spy = spyOn(fs, 'open').mockImplementation(
        async (path, flags, mode) => {
          if (path === paths.tokenPath) throw ioError('EACCES')
          return open(path, flags, mode)
        },
      )
      try {
        const error = await rejection(connect())
        expectLocal(error, paths.tokenPath, 'EACCES')
        expect(error.message).toContain("Setup can't read")
        expect(propose).not.toHaveBeenCalled()
      } finally {
        spy.mockRestore()
      }
    },
  )

  test('an unsafe Windows folder needs a private location, not more write access', async () => {
    const { paths, propose, term, connect } = await localFixture()
    const folder = dirname(paths.statePath)
    await fs.mkdir(folder, { mode: 0o700 })
    const code = 'ERR_PRIVATE_FILES_SECURITY'
    let spy: ReturnType<typeof mock> | undefined
    if (process.platform === 'win32') {
      const api = await import('@cortexkit/private-files')
      setPrivateFilesBackendForTest({
        ...api,
        async verifySafeParent(path, options) {
          if (path === folder)
            return {
              ok: false,
              reason: api.WRITABLE_BY_OTHERS,
              path,
              level: path,
            }
          return api.verifySafeParent(path, options)
        },
      })
    } else {
      // Exercise the same native refusal shape on Unix runners.
      spy = spyOn(fs, 'mkdir').mockRejectedValue(
        new PrivateFileError('/not-the-enrollment-path', 'safe-parent', {
          code,
          reason: 'unsafe-ancestor',
        }),
      )
    }
    try {
      const error = await rejection(connect())
      expectLocal(error, folder, code)
      expect(error.message).toContain('folder that only you')
      expect(error.message).not.toContain('Make that folder writable')
      expect(term.lines.join('')).not.toContain('approve')
      expect(propose).not.toHaveBeenCalled()
    } finally {
      spy?.mockRestore()
      setPrivateFilesBackendForTest()
    }
  })

  for (const flag of ['--claustrum', '--enroll-only'])
    test(`names the token that could not be saved after the vault approved, and a ${flag} rerun connects with a new request`, async () => {
      const root = await profile()
      const setup = plugin(root)
      const paths = hostEnrollmentPaths(setup.vault.hosts.opencode.paths)
      const token = 'ab'.repeat(32)
      const newToken = 'cd'.repeat(32)
      const daemon = await startMockDaemon({ directory: root })
      setup.vault.connectionFile = daemon.connectionFile
      const run = async (requestId: string, token: string, generation = 1) => {
        const time = clock(300)
        const io = fakeSetupProfile(root, ['opencode', 'ck'])
        io.files.set(daemon.connectionFile, '{}')
        const term = terminal()
        const result = runSetup(setup, ['--yes', flag], {
          ...io,
          terminal: term,
          now: time.now,
          async wait(ms) {
            await time.wait(ms)
            daemon.approve(requestId, token, generation)
          },
          connect: () =>
            connectClaustrumEnrollmentClient({
              connectionFile: daemon.connectionFile,
              logger: () => {},
            }),
        })
        const error = await result.then(
          () => undefined,
          (error: Error) => error,
        )
        return { error, output: term.lines.join('') }
      }
      const rename = fs.rename
      let writeFails = true
      const spy = spyOn(fs, 'rename').mockImplementation(async (from, to) => {
        if (writeFails && to === paths.tokenPath) throw ioError('EACCES')
        return rename(from, to)
      })
      try {
        const { error } = await run('request-1', token)
        if (!error) throw new Error('saving the token did not fail')
        expectLocal(error, paths.tokenPath, 'EACCES')
        expect(error.message).toContain('The vault approved the connection')
        expect(error.message).toContain("so opencode isn't connected")
        expect(error.message).toContain(
          'then rerun setup and approve the new request.',
        )
        expect(error.message).not.toContain(token)
        writeFails = false

        const pending = JSON.parse(await readFile(paths.statePath, 'utf8'))
        const rerun = await run('request-2', newToken, 2)
        expect(rerun.error).toBeUndefined()
        expect(rerun.output).toContain(`${newRequestLine}\n`)
        expect(rerun.output.split(newRequestLine)).toHaveLength(2)
        expect(rerun.output.indexOf(newRequestLine)).toBeLessThan(
          rerun.output.indexOf('approve --request-id request-2'),
        )
        expect(rerun.output).not.toContain('request-1')
        expect(rerun.output).toContain('Connected opencode to Claustrum.')
        for (const secret of [token, newToken, pending.requestSecret])
          expect(rerun.output).not.toContain(secret)
        expect(daemon.proposals.map(({ name }) => name)).toEqual([
          'test-auth-opencode',
          'test-auth-opencode',
        ])
        expect(JSON.parse(await readFile(paths.tokenPath, 'utf8'))).toEqual({
          token: newToken,
          token_generation: 2,
        })
        expect(
          JSON.parse(await readFile(paths.statePath, 'utf8')),
        ).toMatchObject({ phase: 'approved', tokenGeneration: 2 })
      } finally {
        spy.mockRestore()
        await daemon.stop()
      }
    })

  test('a vault refusal with a file-like code still has the old refusal text', async () => {
    const { connect } = await localFixture()
    const error = await rejection(
      connect({
        async enrollPropose() {
          throw new ClaustrumCredentialError('EACCES', 'permanent', 'gone')
        },
      }),
    )
    expect(error).toMatchObject({ reason: 'refused', lastErrorCode: 'unknown' })
    expect(error.message).toBe(
      'Claustrum enrollment refused; inspect its status with ck before rerunning setup.',
    )
  })

  test('an unexpected vault exception is not mistaken for a filesystem error', async () => {
    const { connect } = await localFixture()
    const error = await rejection(
      connect({
        async enrollPropose() {
          throw ioError('EACCES')
        },
      }),
    )
    expect(error).toMatchObject({
      reason: 'incomplete',
      lastErrorCode: 'unknown',
    })
    expect(error.message).toBe(
      'Claustrum enrollment did not complete. Inspect and approve with ck, then rerun setup.',
    )
  })
})

describe('an approved request whose token was never saved', () => {
  const consumed = () =>
    new ClaustrumCredentialError('already_consumed', 'permanent', 'gone')
  const approved = {
    status: 'approved' as const,
    name: 'test-auth-opencode',
    token: 'cd'.repeat(32),
    tokenGeneration: 2,
  }
  const blocked = (fields: Record<string, unknown> = {}) => ({
    version: 1,
    phase: 'blocked',
    proposedName: 'test-auth-opencode',
    errorCode: 'already_consumed',
    updatedAt: 1,
    ...fields,
  })

  /** A host with `state` stored; each poll of a request takes its next answer. */
  async function fixture(
    state: Record<string, unknown> | undefined,
    answer: (
      requestId: string,
      poll: number,
    ) => Awaited<ReturnType<ClaustrumEnrollmentConnection['enrollPoll']>>,
  ) {
    const setup = plugin(await profile())
    const paths = hostEnrollmentPaths(setup.vault.hosts.opencode.paths)
    await fs.mkdir(dirname(paths.statePath), { mode: 0o700 })
    const writeState = (value: unknown) =>
      writeFile(paths.statePath, JSON.stringify(value), { mode: 0o600 })
    if (state) await writeState(state)
    const polled: string[] = []
    let proposals = 0
    const client = vault({
      async enrollPropose() {
        return { requestId: `new-${++proposals}` }
      },
      async enrollPoll({ requestId }) {
        polled.push(requestId)
        return answer(
          requestId,
          polled.filter((entry) => entry === requestId).length,
        )
      },
    })
    const term = terminal()
    const time = clock(100)
    const connect = () =>
      connectSetupHost(
        setup,
        'opencode',
        { ...time, connect: async () => client },
        term,
        async () => {},
      )
    return {
      paths,
      client,
      polled,
      time,
      connect,
      writeState,
      proposals: () => proposals,
      output: () => term.lines.join(''),
    }
  }

  /** Run `before` just before setup's nth attempt to take the ceremony lock. */
  function atCeremonyLock(
    statePath: string,
    before: (attempt: number) => Promise<'held' | undefined>,
  ) {
    const acquire = files.acquireRefreshFileLock
    let attempts = 0
    return spyOn(files, 'acquireRefreshFileLock').mockImplementation(
      async (options) => {
        if (options.path === statePath && (await before(++attempts)) === 'held')
          return null
        return acquire(options)
      },
    )
  }

  test('a stored already_consumed state gets one new request', async () => {
    const run = await fixture(blocked(), (_, poll) =>
      poll === 1 ? { status: 'pending' } : approved,
    )
    await run.connect()
    expect(run.proposals()).toBe(1)
    expect(run.polled).toEqual(['new-1', 'new-1'])
    expect(hasUnsafeWording(newRequestLine)).toBe(false)
    expect(run.output()).toBe(
      [
        'Asking the vault to connect test-auth-opencode…',
        newRequestLine,
        'Waiting for approval. In another terminal, run:',
        '  ck auth enroll approve --request-id new-1 --name test-auth-opencode',
        `Enrollment files: ${run.paths.statePath}, ${run.paths.tokenPath}`,
        'Connected opencode to Claustrum.',
        '',
      ].join('\n'),
    )
    expect(JSON.parse(await readFile(run.paths.tokenPath, 'utf8'))).toEqual({
      token: approved.token,
      token_generation: 2,
    })
  })

  test('a run that learns already_consumed while waiting sends the new request itself', async () => {
    const run = await fixture(undefined, (requestId, poll) => {
      if (poll === 1) return { status: 'pending' }
      if (requestId === 'new-1') throw consumed()
      return approved
    })
    await run.connect()
    expect(run.proposals()).toBe(2)
    expect(run.polled).toEqual(['new-1', 'new-1', 'new-2', 'new-2'])
    const output = run.output()
    expect(output.split(newRequestLine)).toHaveLength(2)
    expect(output.indexOf('--request-id new-1')).toBeLessThan(
      output.indexOf(newRequestLine),
    )
    expect(output.indexOf(newRequestLine)).toBeLessThan(
      output.indexOf('--request-id new-2'),
    )
  })

  for (const stored of [true, false])
    test(`a vault that always answers already_consumed gets one new request ${stored ? 'after a stored refusal' : 'in the run that learns it'}`, async () => {
      const run = await fixture(stored ? blocked() : undefined, () => {
        throw consumed()
      })
      const error = await rejection(run.connect())
      expect(error).toMatchObject({
        reason: 'refused',
        lastErrorCode: 'already_consumed',
        message: refusedText,
      })
      expect(run.proposals()).toBe(stored ? 1 : 2)
      expect(run.output().split(newRequestLine)).toHaveLength(2)
      expect(JSON.parse(await readFile(run.paths.statePath, 'utf8'))).toEqual(
        blocked({ updatedAt: expect.any(Number) }),
      )
    })

  test('a new request the vault never creates is not reported as waiting for approval', async () => {
    const run = await fixture(undefined, (_, poll) => {
      if (poll === 1) return { status: 'pending' }
      throw consumed()
    })
    const propose = run.client.enrollPropose
    run.client.enrollPropose = async (input) => {
      if (run.proposals() > 0)
        throw new ClaustrumCredentialError('store_error', 'transient', 'retry')
      return propose(input)
    }
    expect(await rejection(run.connect())).toMatchObject({
      reason: 'request-not-created',
      lastErrorCode: 'store_error',
    })
  })

  for (const [what, state] of [
    ['a denial', blocked({ phase: 'denied', errorCode: undefined })],
    // Setup itself never stores a denial with this code; the phase decides.
    ['a denial with the code', blocked({ phase: 'denied' })],
    ['superseded', blocked({ errorCode: 'superseded' })],
    ['not_found', blocked({ errorCode: 'not_found' })],
    ['missing_token', blocked({ errorCode: 'missing_token' })],
    ['no code', blocked({ errorCode: undefined })],
  ] as const)
    test(`a stored refusal stays: ${what}`, async () => {
      const run = await fixture(state, () => approved)
      const before = await readFile(run.paths.statePath, 'utf8')
      const error = await rejection(run.connect())
      expect(error).toMatchObject({ reason: 'refused', message: refusedText })
      expect(run.proposals()).toBe(0)
      expect(run.polled).toEqual([])
      expect(run.output()).toBe(
        'Asking the vault to connect test-auth-opencode…\n',
      )
      expect(await readFile(run.paths.statePath, 'utf8')).toBe(before)
    })

  test('a token saved just before the reset connects the host', async () => {
    const run = await fixture(blocked(), () => approved)
    const saved = `${JSON.stringify({ token: 'ef'.repeat(32), token_generation: 7 })}\n`
    const spy = atCeremonyLock(run.paths.statePath, async (attempt) => {
      if (attempt === 2)
        await writeFile(run.paths.tokenPath, saved, { mode: 0o600 })
      return undefined
    })
    try {
      await run.connect()
    } finally {
      spy.mockRestore()
    }
    expect(await readFile(run.paths.tokenPath, 'utf8')).toBe(saved)
    // The reset itself must not have touched the state either.
    expect(JSON.parse(await readFile(run.paths.statePath, 'utf8'))).toEqual(
      blocked(),
    )
    expect(run.proposals()).toBe(0)
    expect(run.output()).not.toContain(newRequestLine)
    expect(run.output()).toContain('Connected opencode to Claustrum.')
  })

  test('a request another process sent just before the reset is kept and awaited', async () => {
    const run = await fixture(blocked(), () => approved)
    const spy = atCeremonyLock(run.paths.statePath, async (attempt) => {
      if (attempt === 2)
        await run.writeState({
          version: 1,
          phase: 'pending',
          proposedName: 'test-auth-opencode',
          requestSecret: '01'.repeat(32),
          requestId: 'theirs',
          createdAt: 2,
          updatedAt: 2,
        })
      return undefined
    })
    try {
      await run.connect()
    } finally {
      spy.mockRestore()
    }
    expect(run.polled).toEqual(['theirs'])
    expect(run.proposals()).toBe(0)
    expect(run.output()).not.toContain(newRequestLine)
  })

  test('a ceremony lock held elsewhere delays the reset', async () => {
    const run = await fixture(blocked(), () => approved)
    const spy = atCeremonyLock(run.paths.statePath, async (attempt) =>
      attempt === 2 ? 'held' : undefined,
    )
    try {
      await run.connect()
    } finally {
      spy.mockRestore()
    }
    expect(run.time.waits).toEqual([1000])
    expect(run.proposals()).toBe(1)
    expect(run.output().split(newRequestLine)).toHaveLength(2)
  })

  test('reconcile alone never sends a new request', async () => {
    const run = await fixture(blocked(), () => approved)
    const manager = new ClaustrumEnrollmentManager({
      client: run.client,
      paths: run.paths,
      proposedName: 'test-auth-opencode',
    })
    for (let attempt = 0; attempt < 2; attempt++)
      expect(await manager.reconcile()).toEqual({
        state: 'blocked',
        proposedName: 'test-auth-opencode',
        code: 'already_consumed',
      })
    expect(run.proposals()).toBe(0)
    expect(run.polled).toEqual([])
    expect(JSON.parse(await readFile(run.paths.statePath, 'utf8'))).toEqual(
      blocked(),
    )
  })
})

test('undecodable vault row leaves its requested access unconfirmed', async () => {
  const tokenPath = join(await profile(), 'token.json')
  await writeFile(
    tokenPath,
    JSON.stringify({ token: 'ab'.repeat(32), token_generation: 1 }),
    { mode: 0o600 },
  )
  const row: ScopedInventoryRow = {
    id: 'healthy',
    categories: ['openai-native'],
    operations: ['read'],
    credentialType: 'oauth',
    serves: [],
    providerIds: [],
    state: 'active',
    recordVersion: 1,
    createdAtMs: null,
    ...chargeBasisUnknown,
  }
  const grants = [
    { selector: { category: 'openai-native' }, operation: 'read' },
    { selector: { exact: 'oauth:test:broken' }, operation: 'read' },
    { selector: { exact: 'unrelated' }, operation: 'read' },
  ] as const
  const access = await confirmEnrollmentAccess(
    {
      async listScoped() {
        return {
          rows: [row],
          view: 'one',
          grants: 3,
          grantTuples: undefined,
          undecodableRows: ['oauth:test:broken: invalid_response'],
        }
      },
    },
    { state: 'approved', proposedName: 'test', tokenGeneration: 1 },
    tokenPath,
    grants,
  )
  if (!access) throw new Error('missing access check')
  expect(access.state).toBe('unconfirmed')
  expect(access.grants.map((grant) => grant.reachableLogins)).toEqual([
    1,
    undefined,
    0,
  ])
  const output = enrollmentAccessLines(access).join('\n')
  expect(output).toContain('access could not be confirmed')
  expect(output).toContain('(1 reachable login)')
  expect(output).not.toContain('invalid_response')
})

test('hosted setup and Connect explain why the host cannot enroll itself', async () => {
  const root = await profile()
  const previous = process.env.CORTEXKIT_VAULT_HOST
  process.env.CORTEXKIT_VAULT_HOST = 'thalamus'
  try {
    const connect = mock(async () => vault({}))
    const fence = mock(async () => {})
    const setup = plugin(root)
    setup.signInLocal = mock(async () => {})
    const io = { ...fakeIO(root), connect }
    const direct = await rejection(
      connectSetupHost(setup, 'opencode', io, terminal(), fence),
    )
    expect(direct.message).toBe(VAULT_HOST_CONNECT_REFUSAL)
    for (const argv of [
      ['--claustrum', '--yes'],
      ['--enroll-only', '--yes'],
      ['--no-claustrum', '--yes'],
    ]) {
      const error = await rejection(runSetup(setup, argv, io))
      expect(error.message).toBe(
        "This host gets its vault accounts from Thalamus, so it can't connect to the vault itself.",
      )
    }
    expect(connect).not.toHaveBeenCalled()
    expect(fence).not.toHaveBeenCalled()
    expect(setup.signInLocal).not.toHaveBeenCalled()
  } finally {
    if (previous === undefined) delete process.env.CORTEXKIT_VAULT_HOST
    else process.env.CORTEXKIT_VAULT_HOST = previous
  }
})

describe('setup enrollment wait', () => {
  test('invalid requested grants on either setup host fail before connecting', async () => {
    const root = await profile()
    for (const host of ['opencode', 'pi'] as const) {
      const setup = plugin(root)
      setup.vault.hosts[host].requestedGrants = []
      const connect = mock(async () => vault({}))
      await expect(
        runSetup(setup, ['--yes', '--claustrum'], { ...fakeIO(root), connect }),
      ).rejects.toThrow('invalid Claustrum enrollment requested grants')
      expect(connect).not.toHaveBeenCalled()
    }
  })

  test('invalid grant fallback on either setup host fails before connecting', async () => {
    const root = await profile()
    for (const host of ['opencode', 'pi'] as const) {
      const setup = plugin(root)
      Object.assign(setup.vault.hosts[host], { grantFallback: 'invalid' })
      const connect = mock(async () => vault({}))
      await expect(
        runSetup(setup, ['--yes', '--claustrum'], { ...fakeIO(root), connect }),
      ).rejects.toThrow('invalid Claustrum enrollment grant fallback')
      expect(connect).not.toHaveBeenCalled()
    }
  })

  const accessCases = ([undefined, 'setup', 'plugin'] as const).flatMap(
    (grantFallback) => [
      ...(
        [
          'reachable',
          'partial',
          'no-logins',
          'older-vault',
          'unconfirmed',
        ] as const
      ).map((outcome) => ({ grantFallback, outcome, legacyEnrollment: false })),
      { grantFallback, outcome: 'no-logins' as const, legacyEnrollment: true },
    ],
  )
  for (const { grantFallback, outcome, legacyEnrollment } of accessCases) {
    test(`requested grants report ${outcome} with ${grantFallback ?? 'default'} fallback in terminal and setupEnrollment outcomes${legacyEnrollment ? ' for pre-0.44.0 enrollment' : ''}`, async () => {
      const root = await profile()
      const setup = plugin(root)
      const requestedGrants = [
        { selector: { category: 'openai-native' }, operation: 'read' },
        { selector: { exact: 'credential-1' }, operation: 'list' },
      ] as const
      setup.vault.hosts.opencode.requestedGrants = requestedGrants
      setup.vault.hosts.opencode.grantFallback = grantFallback
      setup.vault.hosts.opencode.displayName = 'Plugin for OpenCode'
      const io = fakeSetupProfile(root, ['opencode', 'ck'])
      io.files.set(setup.vault.connectionFile, '{}')
      const term = terminal()
      let listings = 0
      const proposals: Parameters<
        ClaustrumEnrollmentConnection['enrollPropose']
      >[0][] = []
      const row = (id: string, categories: string[]): ScopedInventoryRow => ({
        id,
        categories,
        operations: ['read', 'list'],
        credentialType: 'oauth',
        serves: [],
        providerIds: [],
        state: 'ready',
        recordVersion: 1,
        createdAtMs: null,
        ...chargeBasisUnknown,
      })
      io.connect = async () =>
        vault({
          async enrollPropose(input) {
            proposals.push(input)
            if (outcome === 'older-vault' && input.requestedGrants)
              throw new ClaustrumCredentialError(
                'invalid_params',
                'permanent',
                'gone',
              )
            return { requestId: 'request-1' }
          },
          async enrollPoll() {
            return {
              status: 'approved',
              name: 'operator-renamed',
              token: 'ab'.repeat(32),
              tokenGeneration: 1,
            }
          },
          async listScoped(token) {
            listings++
            expect(token).toBe('ab'.repeat(32))
            expect(
              JSON.parse(
                await readFile(
                  join(root, 'vault', 'opencode-enrollment.json'),
                  'utf8',
                ),
              ).token,
            ).toBe(token)
            if (outcome === 'unconfirmed')
              throw new Error(`listing failed with secret ${token}`)
            return {
              rows:
                outcome === 'reachable'
                  ? [
                      row('credential-1', ['openai-native']),
                      row('second', ['openai-native']),
                      row('unrelated', ['other']),
                    ]
                  : outcome === 'partial'
                    ? [row('second', ['openai-native'])]
                    : [],
              view: 'one',
              grants: 2,
              grantTuples: undefined,
            }
          },
        })
      if (legacyEnrollment) {
        delete setup.vault.hosts.opencode.requestedGrants
        await connectSetupHost(
          setup,
          'opencode',
          io,
          terminal(),
          async () => {},
        )
        setup.vault.hosts.opencode.requestedGrants = requestedGrants
      }
      const failure = new Error('registration stopped after enrollment')
      setup.beforeRegister = async () => {
        throw failure
      }
      const error = await rejection(
        runSetup(setup, ['--yes', '--claustrum'], { ...io, terminal: term }),
      )
      expect(error).toBe(failure)
      const access = setupEnrollment(error)?.[0]?.access
      expect(access?.state).toBe(outcome)
      if (legacyEnrollment)
        expect(access).not.toHaveProperty('requestedGrantsStatus')
      else
        expect(access?.requestedGrantsStatus).toBe(
          outcome === 'older-vault' ? 'dropped' : 'sent',
        )
      expect(setupEnrollment(error)?.[0]).toMatchObject({
        host: 'opencode',
        outcome: 'enrolled',
      })
      expect(proposals[0]?.requestedGrants).toEqual(
        legacyEnrollment ? undefined : requestedGrants,
      )
      expect(proposals).toHaveLength(outcome === 'older-vault' ? 2 : 1)
      expect(listings).toBe(outcome === 'older-vault' ? 0 : 1)
      const output = term.lines.join('')
      expect(output).not.toContain('ab'.repeat(32))
      const commands = [
        'ck auth grant --principal enrolled:operator-renamed --selector-kind category --selector openai-native --operation read',
        'ck auth grant --principal enrolled:operator-renamed --selector-kind exact --selector credential-1 --operation list',
      ]
      if (outcome === 'reachable') {
        expect(output).not.toContain('ck auth grant')
        expect(output).toContain(
          'Confirmed read access to the vault\'s "openai-native" accounts (2 reachable logins).',
        )
        expect(output).toContain(
          'Confirmed list access to credential "credential-1" (1 reachable login).',
        )
        expect(access?.grants.map((entry) => entry.reachableLogins)).toEqual([
          2, 1,
        ])
      } else if (outcome === 'partial') {
        expect(access?.grants.map((entry) => entry.reachableLogins)).toEqual([
          1, 0,
        ])
        expect(access?.grants.map((entry) => entry.grantCommand)).toEqual([
          undefined,
          commands[1],
        ])
        expect(output).toContain(
          'Confirmed read access to the vault\'s "openai-native" accounts (1 reachable login).',
        )
        expect(output).not.toContain(commands[0]!)
        expect(output).toContain(commands[1]!)
        const message =
          'Approved, but some requested access has no reachable logins yet; run:'
        expect(output).toContain(message)
        expect(output).toContain(
          `OpenCode: connected to the vault — ${message}`,
        )
      } else {
        expect(access?.grants.map((entry) => entry.grantCommand)).toEqual(
          commands,
        )
        const message =
          outcome === 'older-vault'
            ? 'Approved. This vault is too old to grant access with the approval; run:'
            : outcome === 'no-logins'
              ? 'Approved, but no logins are reachable yet; run:'
              : 'Approved, but access could not be confirmed; check ck auth status or run:'
        if (
          grantFallback === 'plugin' &&
          (outcome === 'older-vault' || legacyEnrollment)
        ) {
          expect(output).not.toContain('Approved.')
          expect(output).not.toContain('Approved,')
          expect(output).not.toContain('ck auth grant')
          expect(output).toContain('OpenCode: connected to the vault')
          expect(output).not.toContain('OpenCode: connected to the vault —')
        } else {
          for (const command of commands) expect(output).toContain(command)
          expect(output.indexOf(commands[0]!)).toBeLessThan(
            output.indexOf(commands[1]!),
          )
          expect(output).toContain(message)
          expect(output).toContain(
            `OpenCode: connected to the vault — ${message}`,
          )
        }
        if (outcome === 'older-vault') {
          expect(proposals[1]).not.toHaveProperty('displayName')
          expect(proposals[1]).not.toHaveProperty('requestedGrants')
          const resumed = terminal()
          const resumedAccess = await connectSetupHost(
            setup,
            'opencode',
            io,
            resumed,
            async () => {},
          )
          expect(resumedAccess).toEqual(access)
          const resumedOutput = resumed.lines.join('')
          if (grantFallback === 'plugin') {
            expect(resumedOutput).not.toContain('Approved.')
            expect(resumedOutput).not.toContain('ck auth grant')
          } else expect(resumedOutput).toContain(message)
          expect(listings).toBe(0)
        }
      }
    })
  }

  test('requested grants are per host and require the requested operation to be reachable', async () => {
    const root = await profile()
    const setup = plugin(root)
    setup.vault.hosts.opencode.requestedGrants = [
      { selector: { category: 'native-one' }, operation: 'read' },
    ]
    setup.vault.hosts.pi.requestedGrants = [
      { selector: { category: 'native-two' }, operation: 'list' },
    ]
    const proposals: unknown[] = []
    for (const host of ['opencode', 'pi'] as const) {
      const term = terminal()
      const access = await connectSetupHost(
        setup,
        host,
        {
          ...clock(),
          connect: async () =>
            vault({
              async enrollPropose(input) {
                proposals.push(input.requestedGrants)
                return { requestId: `request-${host}` }
              },
              async enrollPoll() {
                return {
                  status: 'approved',
                  name: `approved-${host}`,
                  token: 'ab'.repeat(32),
                  tokenGeneration: 1,
                }
              },
              async listScoped() {
                return {
                  rows: [
                    {
                      id: 'one',
                      categories: ['native-one', 'native-two'],
                      operations: ['list'],
                      credentialType: 'oauth',
                      serves: [],
                      providerIds: [],
                      state: 'ready',
                      recordVersion: 1,
                      createdAtMs: null,
                      ...chargeBasisUnknown,
                    },
                  ],
                  view: 'one',
                  grants: undefined,
                  grantTuples: undefined,
                }
              },
            }),
        },
        term,
        async () => {},
      )
      expect(access?.state).toBe(
        host === 'opencode' ? 'no-logins' : 'reachable',
      )
    }
    expect(proposals).toEqual([
      setup.vault.hosts.opencode.requestedGrants,
      setup.vault.hosts.pi.requestedGrants,
    ])
  })

  test('passes each host display name through to its enrollment proposal', async () => {
    const root = await profile()
    const setup = plugin(root)
    setup.vault.hosts.opencode.displayName = 'ChatGPT for OpenCode'
    setup.vault.hosts.pi.displayName = 'ChatGPT for Pi'
    const proposals: Parameters<
      ClaustrumEnrollmentConnection['enrollPropose']
    >[0][] = []
    for (const host of ['opencode', 'pi'] as const) {
      await connectSetupHost(
        setup,
        host,
        {
          ...clock(),
          connect: async () =>
            vault({
              async enrollPropose(input) {
                proposals.push(input)
                return { requestId: `request-${host}` }
              },
              async enrollPoll() {
                return {
                  status: 'approved',
                  name: setup.vault.hosts[host].name,
                  token: 'ab'.repeat(32),
                  tokenGeneration: 1,
                }
              },
            }),
        },
        terminal(),
        async () => {},
      )
    }
    expect(
      proposals.map(({ name, displayName }) => ({ name, displayName })),
    ).toEqual([
      { name: 'test-auth-opencode', displayName: 'ChatGPT for OpenCode' },
      { name: 'test-auth-pi', displayName: 'ChatGPT for Pi' },
    ])
  })

  test('a proposal refused with unknown_method stops after one attempt with the fixed message', async () => {
    const root = await profile()
    const time = clock()
    let proposals = 0
    const term = terminal()
    const error = await rejection(
      connectSetupHost(
        plugin(root),
        'opencode',
        {
          ...time,
          connect: async () =>
            vault({
              async enrollPropose() {
                proposals++
                throw unsupported()
              },
            }),
        },
        term,
        async () => {},
      ),
    )
    expect(error).toBeInstanceOf(HostNotEnrolledError)
    expect(error.message).toBe(
      'This Claustrum vault is too old to connect plugins. Run ck upgrade to move to Claustrum v0.2.0 or newer (read "Upgrading from v0.1.3" in its release notes first), or run setup without --claustrum to use local accounts.',
    )
    expect(error).toMatchObject({
      reason: 'unsupported-vault',
      lastErrorCode: 'unknown_method',
    })
    expect(proposals).toBe(1)
    expect(time.waits).toEqual([])
  })

  test('setup reports an unsupported vault with the fixed message and the host not connected', async () => {
    const root = await profile()
    const p = plugin(root)
    const io = fakeIO()
    io.env = { PATH: '/bin', OPENCODE_CONFIG_DIR: join(root, 'config') }
    io.files.set('/bin/opencode', '')
    io.files.set('/bin/ck', '')
    io.files.set(p.vault.connectionFile, '{}')
    Object.assign(io, clock())
    io.connect = async () =>
      vault({
        async enrollPropose() {
          throw unsupported()
        },
      })
    const term = terminal()
    const error = await rejection(
      runSetup(p, ['--yes', '--claustrum'], { ...io, terminal: term }),
    )
    expect(error.message).toBe(
      'This Claustrum vault is too old to connect plugins. Run ck upgrade to move to Claustrum v0.2.0 or newer (read "Upgrading from v0.1.3" in its release notes first), or run setup without --claustrum to use local accounts.',
    )
    expect(setupEnrollment(error)).toEqual([
      { host: 'opencode', outcome: 'not-enrolled' },
    ])
    expect(term.lines.join('')).toContain(
      'Asking the vault to connect test-auth-opencode…\n',
    )
  })

  test('a retryable proposal failure backs off and stops at the overall bound naming its code', async () => {
    const root = await profile()
    const time = clock()
    let proposals = 0
    const term = terminal()
    const error = await rejection(
      connectSetupHost(
        plugin(root),
        'opencode',
        {
          ...time,
          connect: async () =>
            vault({
              async enrollPropose() {
                proposals++
                throw new ClaustrumCredentialError(
                  'store_error',
                  'transient',
                  'retry',
                )
              },
            }),
        },
        term,
        async () => {},
      ),
    )
    expect(error).toBeInstanceOf(HostNotEnrolledError)
    expect(error.message).toBe(
      'The vault never created the enrollment request (last error: store_error). Check that ck is running, then rerun setup.',
    )
    expect(error).toMatchObject({
      reason: 'request-not-created',
      lastErrorCode: 'store_error',
    })
    expect(time.waits.slice(0, 7)).toEqual([
      1000, 2000, 4000, 8000, 16_000, 30_000, 30_000,
    ])
    expect(time.waits.reduce((sum, ms) => sum + ms, 0)).toBe(WAIT_MS)
    // One proposal per pause, plus the last one at the bound.
    expect(proposals).toBe(time.waits.length + 1)
    expect(proposals).toBeLessThan(20)
    const printed = term.lines.join('')
    expect(printed).toContain(
      'The vault has not created the request yet (store_error); retrying.\n',
    )
    // Said once, not once per attempt.
    expect(printed.split('retrying.').length).toBe(2)
    expect(printed).not.toContain('ck auth enroll approve')
  })

  test('a progress line prints before the first proposal', async () => {
    const root = await profile()
    const term = terminal()
    let before: string | undefined
    await connectSetupHost(
      plugin(root),
      'opencode',
      {
        ...clock(),
        connect: async () =>
          vault({
            async enrollPropose() {
              before ??= term.lines.join('')
              return { requestId: 'request-1' }
            },
            async enrollPoll() {
              return {
                status: 'approved',
                token: 'f'.repeat(64),
                tokenGeneration: 1,
                name: 'test-auth-opencode',
              }
            },
          }),
      },
      term,
      async () => {},
    )
    expect(before).toBe('Asking the vault to connect test-auth-opencode…\n')
  })

  test('an already approved host prints its approved name instead of the proposed name', async () => {
    const root = await profile()
    let proposals = 0
    let polls = 0
    let closed = 0
    const io = {
      ...clock(),
      connect: async () =>
        vault({
          close() {
            closed++
          },
          async enrollPropose() {
            proposals++
            return { requestId: 'request-1' }
          },
          async enrollPoll() {
            polls++
            return {
              status: 'approved',
              token: 'f'.repeat(64),
              tokenGeneration: 1,
              name: 'operator-approved-host',
            }
          },
        }),
    }
    await connectSetupHost(
      plugin(root),
      'opencode',
      io,
      terminal(),
      async () => {},
    )

    const term = terminal()
    await connectSetupHost(plugin(root), 'opencode', io, term, async () => {})

    expect(term.lines.join('')).toBe(
      'Already connected as operator-approved-host.\n',
    )
    expect(proposals).toBe(1)
    expect(polls).toBe(1)
    expect(closed).toBe(2)
  })

  test('a request still waiting for approval at the bound repeats the approve command', async () => {
    const root = await profile()
    // Sample the beginning, midpoint and deadline without repeating hundreds
    // of identical pending-state disk reads. Requested pauses stay one second.
    const rate = 150
    const time = clock(rate)
    const term = terminal()
    let polls = 0
    const error = await rejection(
      connectSetupHost(
        plugin(root),
        'opencode',
        {
          ...time,
          connect: async () =>
            vault({
              async enrollPoll() {
                polls++
                return { status: 'pending' }
              },
            }),
        },
        term,
        async () => {},
      ),
    )
    expect(error).toBeInstanceOf(HostNotEnrolledError)
    expect(error.message).toBe(
      'Claustrum approval is still pending. In another terminal, run: ck auth enroll approve --request-id request-1 --name test-auth-opencode and then rerun setup.',
    )
    expect(error).toMatchObject({ reason: 'approval-pending' })
    expect(term.lines.join('')).toContain(
      'Waiting for approval. In another terminal, run:\n  ck auth enroll approve --request-id request-1 --name test-auth-opencode\n',
    )
    expect(time.waits.every((ms) => ms === 1000)).toBe(true)
    expect(time.waits.reduce((sum, ms) => sum + ms * rate, 0)).toBe(WAIT_MS)
    expect(time.now()).toBe(WAIT_MS)
    expect(time.waits).toEqual([1000, 1000])
    expect(polls).toBe(time.waits.length + 1)
  })

  test('each tick of the wait checks the process fence once', async () => {
    const root = await profile()
    let fences = 0
    const fencesAtPoll: number[] = []
    let polls = 0
    await connectSetupHost(
      plugin(root),
      'opencode',
      {
        ...clock(),
        connect: async () =>
          vault({
            async enrollPoll() {
              fencesAtPoll.push(fences)
              return ++polls < 6
                ? { status: 'pending' }
                : {
                    status: 'approved',
                    token: 'f'.repeat(64),
                    tokenGeneration: 1,
                    name: 'test-auth-opencode',
                  }
            },
          }),
      },
      terminal(),
      async () => {
        fences++
      },
    )
    // The entry check also guards the first tick; later ticks follow a wait.
    expect(fencesAtPoll).toEqual([1, 2, 3, 4, 5, 6])
    // Writing the approved token checks once more.
    expect(fences).toBe(7)
  })
})
