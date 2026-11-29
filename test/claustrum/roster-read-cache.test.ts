import { expect, spyOn } from 'bun:test'
import * as fs from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readVaultRoster } from '../../src/claustrum/index.js'
import {
  mutateVaultRoster,
  readVaultRosterForRequest,
  readVaultRosterRowForRequest,
  type VaultRosterFile,
  type VaultRosterRow,
} from '../../src/claustrum/roster.js'
import { writeJsonAtomic } from '../../src/fs/atomic-write.js'
import * as privateFiles from '../../src/fs/private-files.js'
import {
  resetFileReadCacheClock,
  useFileReadCacheClock,
} from '../fixtures/file-read-cache-clock.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import { cleanupDirs, tempDir } from './helpers.js'

const { afterEach, test } = lifetimeHooks()
afterEach(cleanupDirs)
afterEach(resetFileReadCacheClock)

const accountRow: VaultRosterRow = {
  routeId: 'route',
  credentialId: 'credential',
  credentialType: 'oauth',
  accountIdentity: 'original',
  state: 'active',
  label: 'Account',
  enabled: true,
  addedAt: 1,
}

const roster: VaultRosterFile = {
  version: 1,
  view: 'one',
  complete: true,
  rows: [],
  declined: [],
  limits: { future: { values: [1, 2] } },
}

async function fixture(initial = roster) {
  const path = join(await tempDir('roster-read-cache-'), 'host-roster.json')
  await writeJsonAtomic(path, initial)
  return path
}

test.skipIf(process.platform === 'win32')(
  'opens an unchanged roster only once on POSIX',
  async () => {
    const path = await fixture()
    const reads = spyOn(fs, 'readFile')
    try {
      for (let index = 0; index < 5; index++)
        expect(await readVaultRoster(path)).toEqual(roster)
      expect(reads.mock.calls.filter(([file]) => file === path)).toHaveLength(1)
    } finally {
      reads.mockRestore()
    }
  },
)

test('roster reads isolate nested data from caller mutations', async () => {
  const path = await fixture()
  for (let index = 0; index < 2; index++) {
    const value = await readVaultRoster(path)
    if (!value) throw new Error('missing roster')
    expect(value).toEqual(roster)
    value.complete = false
    ;(value.limits as { future: { values: number[] } }).future.values.push(3)
  }
  expect(await readVaultRoster(path)).toEqual(roster)
})

test('roster row reads isolate nested data from caller mutations', async () => {
  const row: VaultRosterRow = {
    routeId: 'route',
    credentialId: 'credential',
    credentialType: 'oauth',
    accountIdentity: 'account',
    aliases: ['alias'],
    state: 'active',
    label: 'Account',
    enabled: true,
    addedAt: 1,
  }
  const path = await fixture({ ...roster, rows: [row] })
  const value = await readVaultRosterRowForRequest(path, row.routeId)
  if (!value) throw new Error('missing roster row')
  expect(value).toEqual(row)
  value.enabled = false
  value.aliases?.push('another-alias')
  expect(await readVaultRosterRowForRequest(path, row.routeId)).toEqual(row)
  expect(await readVaultRosterRowForRequest(path, 'missing')).toBeUndefined()
})

test('roster reads observe rewrites, deletion, absence and recreation', async () => {
  const advance = useFileReadCacheClock()
  const path = await fixture()
  expect(await readVaultRoster(path)).toEqual(roster)
  await writeJsonAtomic(path, { ...roster, view: 'replacement' })
  advance()
  expect((await readVaultRoster(path))?.view).toBe('replacement')
  await fs.writeFile(path, JSON.stringify({ ...roster, view: 'in-place' }))
  advance()
  expect((await readVaultRoster(path))?.view).toBe('in-place')
  await fs.unlink(path)
  advance()
  expect(await readVaultRoster(path)).toBeUndefined()
  expect(await readVaultRoster(path)).toBeUndefined()
  await writeJsonAtomic(path, roster)
  advance()
  expect(await readVaultRoster(path)).toEqual(roster)
})

test.skipIf(process.platform === 'win32')(
  'roster reads detect same-size rewrites with restored mtime through ctime',
  async () => {
    const advance = useFileReadCacheClock()
    const path = await fixture()
    await fs.writeFile(path, JSON.stringify(roster))
    await fs.utimes(path, 123, 123)
    expect(await readVaultRoster(path)).toEqual(roster)
    const before = await fs.stat(path)
    await fs.writeFile(path, JSON.stringify({ ...roster, view: 'two' }))
    await fs.utimes(path, 123, 123)
    const after = await fs.stat(path)
    expect([after.dev, after.ino, after.size, after.mtimeMs]).toEqual([
      before.dev,
      before.ino,
      before.size,
      before.mtimeMs,
    ])
    expect(after.ctimeMs).not.toBe(before.ctimeMs)
    advance()
    expect((await readVaultRoster(path))?.view).toBe('two')
  },
)

test('the public roster read sees a peer account replacement without waiting a second', async () => {
  useFileReadCacheClock()
  const path = await fixture({ ...roster, rows: [accountRow] })
  expect((await readVaultRoster(path))?.rows[0]?.accountIdentity).toBe(
    'original',
  )
  const before = await fs.stat(path)
  const staged = `${path}.next`
  await fs.writeFile(
    staged,
    JSON.stringify({
      ...roster,
      rows: [{ ...accountRow, accountIdentity: 'replacement' }],
    }),
    { mode: 0o600 },
  )
  await fs.rename(staged, path)
  const after = await fs.stat(path)
  expect(after.ino).not.toBe(before.ino)
  expect((await readVaultRoster(path))?.rows[0]?.accountIdentity).toBe(
    'replacement',
  )
})

test.skipIf(process.platform === 'win32')(
  'a request roster read sees another process after the recheck interval',
  async () => {
    const advance = useFileReadCacheClock()
    const path = await fixture()
    expect(await readVaultRosterForRequest(path)).toEqual(roster)
    const child = Bun.spawn(
      [
        process.execPath,
        fileURLToPath(
          new URL('../fixtures/roster-replace-process.ts', import.meta.url),
        ),
        path,
      ],
      { stdout: 'pipe', stderr: 'pipe' },
    )
    const [exit, stderr] = await Promise.all([
      child.exited,
      new Response(child.stderr).text(),
    ])
    expect(exit, stderr).toBe(0)
    expect((await readVaultRosterForRequest(path))?.view).toBe('one')
    advance()
    expect((await readVaultRosterForRequest(path))?.view).toBe('peer')
  },
)

test('a custody publication refuses an account replaced before the final rename', async () => {
  useFileReadCacheClock()
  const original = { ...roster, rows: [accountRow] }
  const path = await fixture(original)
  const account = (await readVaultRoster(path))?.rows[0]?.accountIdentity
  expect(account).toBe('original')
  const replacement = {
    ...original,
    rows: [{ ...accountRow, accountIdentity: 'replacement' }],
  }
  const staged = `${path}.next`
  await fs.writeFile(staged, JSON.stringify(replacement), { mode: 0o600 })

  await expect(
    mutateVaultRoster(
      path,
      () => ({ next: { ...original, view: 'published' }, result: undefined }),
      {
        beforePublish: async () => {
          await fs.rename(staged, path)
          if (
            (await readVaultRoster(path))?.rows[0]?.accountIdentity !== account
          )
            throw new Error('the custody account was replaced')
        },
      },
    ),
  ).rejects.toThrow('the custody account was replaced')
  expect(JSON.parse(await fs.readFile(path, 'utf8'))).toEqual(replacement)
})

test.skipIf(process.platform === 'win32')(
  'locked roster mutations always read fresh without sharing the cached value',
  async () => {
    const path = await fixture()
    await readVaultRoster(path)
    const reads = spyOn(fs, 'readFile')
    try {
      await mutateVaultRoster(path, (current) => {
        if (!current) throw new Error('missing roster')
        current.complete = false
        return { result: undefined }
      })
      expect(reads.mock.calls.filter(([file]) => file === path)).toHaveLength(1)
      expect(await readVaultRoster(path)).toEqual(roster)
    } finally {
      reads.mockRestore()
    }
  },
)

test.skipIf(process.platform === 'win32')(
  'a roster write invalidates the window immediately without using a stale locked snapshot',
  async () => {
    const advance = useFileReadCacheClock()
    const path = await fixture()
    expect(await readVaultRosterForRequest(path)).toEqual(roster)
    const external = { ...roster, view: 'external' }
    await writeJsonAtomic(path, external)
    advance(1)
    expect(await readVaultRosterForRequest(path)).toEqual(roster)
    await mutateVaultRoster(path, (current) => {
      expect(current).toEqual(external)
      return { next: { ...external, complete: false }, result: undefined }
    })
    expect(await readVaultRosterForRequest(path)).toEqual({
      ...external,
      complete: false,
    })
  },
)

test.skipIf(process.platform === 'win32')(
  'roster reads accept mode 0644 on both cache misses and hits',
  async () => {
    const path = await fixture()
    await fs.chmod(path, 0o644)
    for (let index = 0; index < 2; index++)
      expect(await readVaultRoster(path)).toEqual(roster)
    await fs.chmod(path, 0o600)
    expect(await readVaultRoster(path)).toEqual(roster)
  },
)

test.skipIf(process.platform === 'win32')(
  'roster reads follow symlinks on misses and hits and observe new targets',
  async () => {
    const advance = useFileReadCacheClock()
    const target = await fixture()
    const path = `${target}.link`
    await fs.symlink(target, path)
    const reads = spyOn(fs, 'readFile')
    try {
      for (let index = 0; index < 2; index++)
        expect(await readVaultRoster(path)).toEqual(roster)
      expect(reads.mock.calls.filter(([file]) => file === path)).toHaveLength(1)
      await writeJsonAtomic(target, { ...roster, view: 'target-replaced' })
      advance()
      expect((await readVaultRoster(path))?.view).toBe('target-replaced')
      const other = `${target}.other`
      await writeJsonAtomic(other, { ...roster, view: 'repointed' })
      await fs.unlink(path)
      await fs.symlink(other, path)
      advance()
      expect((await readVaultRoster(path))?.view).toBe('repointed')
      expect(reads.mock.calls.filter(([file]) => file === path)).toHaveLength(3)
    } finally {
      reads.mockRestore()
    }
  },
)

test.skipIf(process.platform === 'win32')(
  'roster stat errors fall through to full reads and evict the previous value',
  async () => {
    const advance = useFileReadCacheClock()
    const path = await fixture()
    await readVaultRoster(path)
    advance()
    const probes = spyOn(fs, 'stat').mockRejectedValue(
      Object.assign(new Error('probe refused'), { code: 'EACCES' }),
    )
    const reads = spyOn(fs, 'readFile')
    try {
      for (let index = 0; index < 2; index++)
        expect(await readVaultRoster(path)).toEqual(roster)
      expect(reads.mock.calls.filter(([file]) => file === path)).toHaveLength(2)
    } finally {
      probes.mockRestore()
      reads.mockRestore()
    }
    const after = spyOn(fs, 'readFile')
    try {
      expect(await readVaultRoster(path)).toEqual(roster)
      expect(after.mock.calls.filter(([file]) => file === path)).toHaveLength(1)
    } finally {
      after.mockRestore()
    }
  },
)

test('roster replacement errors cannot return a previous cached success', async () => {
  const advance = useFileReadCacheClock()
  const path = await fixture()
  await readVaultRoster(path)
  await fs.writeFile(path, '{broken')
  advance()
  await expect(readVaultRoster(path)).rejects.toThrow(
    'roster file is not valid',
  )
  await writeJsonAtomic(path, roster)
  expect(await readVaultRoster(path)).toEqual(roster)
  await fs.unlink(path)
  await fs.mkdir(path)
  advance()
  await expect(readVaultRoster(path)).rejects.toThrow()
})

test.skipIf(process.platform !== 'win32')(
  'Windows roster reads keep full private-file validation on every call',
  async () => {
    const path = await fixture()
    const reads = spyOn(privateFiles, 'readPrivateText')
    try {
      for (let index = 0; index < 3; index++)
        expect(await readVaultRoster(path)).toEqual(roster)
      const calls = reads.mock.calls.filter(([file]) => file === path)
      expect(calls).toHaveLength(3)
      expect(calls.every(([, migrate]) => migrate)).toBe(true)
    } finally {
      reads.mockRestore()
    }
  },
)
