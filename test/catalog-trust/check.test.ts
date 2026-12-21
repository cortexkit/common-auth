import { expect, mock, test } from 'bun:test'
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CATALOG_TRUST_REFUSED_MESSAGE,
  CATALOG_TRUST_UNCHECKED_MESSAGE,
  type CatalogTrustResult,
  createCatalogTrustCheck,
} from '../../src/catalog-trust/index.js'

const verifiedId = 'b5c5d3e41310b47d2bf2e7e3663c8c4f'
const format = 'cortexkit-catalog-trust/v1'
const verified = JSON.stringify({ format, state: 'verified', id: verifiedId })

function fixture(name: string): URL {
  return new URL(`./fixtures/${name}.json`, import.meta.url)
}

function readFileFixture(name: string): Promise<string> {
  return readFile(fixture(name), 'utf8')
}

function env(launchId?: string, path = 'catalog-trust.json') {
  return {
    CORTEXKIT_MODEL_FACTS_TRUST: path,
    CORTEXKIT_MODEL_FACTS_TRUST_ID: launchId,
  }
}

const allowed = { ok: true } as const
const unchecked = {
  ok: false,
  reason: 'unchecked',
  message: CATALOG_TRUST_UNCHECKED_MESSAGE,
} as const

function refused(reason: 'changed' | 'withdrawn'): CatalogTrustResult {
  return { ok: false, reason, message: CATALOG_TRUST_REFUSED_MESSAGE }
}

test.each([
  ['verified-file', verifiedId, allowed],
  ['upgraded-file', '173606f05a72c4ea3aa76781a68c4c19', allowed],
  ['withdrawn-file', 'c7c97470c44bc940714e10b66cbe3f48', refused('withdrawn')],
  ['recovered-file', '598f601da6e7505aaeba4f0d3e481e32', allowed],
  ['restored-file-before', verifiedId, allowed],
  ['restored-file-after', '78bfaccfb6b31ec414b6f5f215c09f49', allowed],
] as const)(
  '%s checks matching, different and missing launch ids',
  async (name, id, expected) => {
    const text = await readFileFixture(name)
    const withLaunchId = (id?: string) =>
      createCatalogTrustCheck({ env: env(id), readFile: async () => text })

    expect(await withLaunchId(id).check()).toEqual(expected)
    expect(
      await withLaunchId(
        id === verifiedId ? 'previous-id' : verifiedId,
      ).check(),
    ).toEqual(expected.ok ? refused('changed') : expected)
    expect(await withLaunchId().check()).toEqual(expected)
  },
)

test.each([undefined, '', ' \t\n'])(
  'no trust path (%j) permits sends without reading',
  async (path) => {
    const readFile = mock(async () => verified)
    const check = createCatalogTrustCheck({
      env: { ...env(verifiedId), CORTEXKIT_MODEL_FACTS_TRUST: path },
      readFile,
    })
    expect(check.enabled).toBe(false)
    expect(await check.check()).toEqual(allowed)
    expect(readFile).not.toHaveBeenCalled()
  },
)

test('captures the trust path and launch id at creation', async () => {
  const startupEnv = env(verifiedId, ' catalog-trust.json ')
  const readFile = mock(async (_path: string) => verified)
  const check = createCatalogTrustCheck({ env: startupEnv, readFile })
  startupEnv.CORTEXKIT_MODEL_FACTS_TRUST = 'other-file.json'
  startupEnv.CORTEXKIT_MODEL_FACTS_TRUST_ID = 'other-id'

  expect(check.enabled).toBe(true)
  expect(readFile).not.toHaveBeenCalled()
  expect(await check.check()).toEqual(allowed)
  expect(readFile).toHaveBeenCalledWith(' catalog-trust.json ')
})

test('reuses a successful read until one second has elapsed', async () => {
  let time = 0
  let text = verified
  const readFile = mock(async () => {
    time += 200
    return text
  })
  const check = createCatalogTrustCheck({
    env: env(verifiedId),
    readFile,
    now: () => time,
  })
  expect(await check.check()).toEqual(allowed)

  text = await readFileFixture('withdrawn-file')
  time = 1_199
  expect(await check.check()).toEqual(allowed)
  expect(readFile).toHaveBeenCalledTimes(1)

  time = 1_200
  expect(await check.check()).toEqual(refused('withdrawn'))
  expect(await check.check()).toEqual(refused('withdrawn'))
  expect(readFile).toHaveBeenCalledTimes(2)
})

test('concurrent checks share one in-flight read', async () => {
  const pending = Promise.withResolvers<string>()
  const readFile = mock(() => pending.promise)
  const check = createCatalogTrustCheck({ env: env(verifiedId), readFile })
  const first = check.check()
  const second = check.check()
  pending.resolve(verified)

  expect(await Promise.all([first, second])).toEqual([allowed, allowed])
  expect(readFile).toHaveBeenCalledTimes(1)
})

test('retries a missing file once after 100 ms and accepts the published file', async () => {
  let published = false
  const readFile = mock(async () => {
    if (!published)
      throw Object.assign(new Error('missing'), { code: 'ENOENT' })
    return verified
  })
  const sleep = mock(async (_ms: number) => {
    published = true
  })
  const check = createCatalogTrustCheck({
    env: env(verifiedId),
    readFile,
    sleep,
  })

  expect(await check.check()).toEqual(allowed)
  expect(readFile).toHaveBeenCalledTimes(2)
  expect(sleep.mock.calls).toEqual([[100]])
})

test('a file missing twice is unchecked and the failure is not cached', async () => {
  let published = false
  const readFile = mock(async () => {
    if (!published)
      throw Object.assign(new Error('missing'), { code: 'ENOENT' })
    return verified
  })
  const sleep = mock(async (_ms: number) => {})
  const check = createCatalogTrustCheck({
    env: env(verifiedId),
    readFile,
    sleep,
    now: () => 0,
  })

  expect(await check.check()).toEqual(unchecked)
  expect(readFile).toHaveBeenCalledTimes(2)
  expect(sleep.mock.calls).toEqual([[100]])

  published = true
  expect(await check.check()).toEqual(allowed)
  expect(readFile).toHaveBeenCalledTimes(3)
  expect(sleep.mock.calls).toEqual([[100]])
})

test.each([
  [
    'unknown format',
    { format: 'cortexkit-catalog-trust/v2', state: 'verified', id: verifiedId },
  ],
  ['unknown state', { format, state: 'pending', id: verifiedId }],
  ['missing id', { format, state: 'verified' }],
  ['empty id', { format, state: 'verified', id: '' }],
  ['numeric id', { format, state: 'verified', id: 1 }],
  ['null', null],
  ['invalid JSON', undefined],
] as const)('retries and refuses %s', async (_label, payload) => {
  const readFile = mock(async () => JSON.stringify(payload) ?? '{')
  const sleep = mock(async (_ms: number) => {})
  const check = createCatalogTrustCheck({
    env: env(verifiedId),
    readFile,
    sleep,
  })

  expect(await check.check()).toEqual(unchecked)
  expect(readFile).toHaveBeenCalledTimes(2)
  expect(sleep.mock.calls).toEqual([[100]])
})

test.each([
  ['missing file', undefined],
  ['unknown state', { format, state: 'pending', id: verifiedId }],
  ['invalid JSON', '{'],
] as const)(
  'without a launch id, %s still sends without waiting',
  async (_label, payload) => {
    const readFile = mock(async () => {
      if (payload === undefined)
        throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      return typeof payload === 'string' ? payload : JSON.stringify(payload)
    })
    const sleep = mock(async (_ms: number) => {})
    const check = createCatalogTrustCheck({ env: env(), readFile, sleep })

    expect(await check.check()).toEqual(allowed)
    expect(readFile).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()
  },
)

test('the default reader checks a real UTF-8 trust file', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'common-auth-catalog-trust-'))
  const path = join(directory, 'trust.json')
  try {
    await copyFile(fixture('verified-file'), path)
    const check = createCatalogTrustCheck({ env: env(verifiedId, path) })
    expect(await check.check()).toEqual(allowed)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test.each([
  ['with a launch id', verifiedId],
  ['without a launch id', undefined],
] as const)(
  'a seen withdrawal holds when the file disappears, %s, until a verified file returns',
  async (_label, launchId) => {
    let time = 0
    let text: string | undefined = await readFileFixture('withdrawn-file')
    const readFile = mock(async () => {
      if (text === undefined)
        throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      return text
    })
    const check = createCatalogTrustCheck({
      env: env(launchId),
      readFile,
      now: () => time,
      sleep: async () => {},
    })
    expect(await check.check()).toEqual(refused('withdrawn'))

    text = undefined
    time = 2_000
    expect(await check.check()).toEqual(refused('withdrawn'))

    text = verified
    time = 4_000
    expect(await check.check()).toEqual(allowed)
  },
)

test('a pending catalog refuses any launch id and allows a launch without one', async () => {
  const text = await readFileFixture('first-release-pending-file')
  const withLaunchId = (id?: string) =>
    createCatalogTrustCheck({ env: env(id), readFile: async () => text })

  expect(
    await withLaunchId('1b6edc0665cce82dbdc4b0525845eec9').check(),
  ).toEqual(refused('changed'))
  expect(await withLaunchId(verifiedId).check()).toEqual(refused('changed'))
  expect(await withLaunchId().check()).toEqual(allowed)
})
