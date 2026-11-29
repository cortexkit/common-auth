import { expect } from 'bun:test'
import {
  lstat,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileReadCache } from '../../src/fs/file-read-cache.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'

const { test, afterEach } = lifetimeHooks()
const directories: string[] = []

async function directory() {
  const path = await mkdtemp(join(tmpdir(), 'file-read-cache-'))
  directories.push(path)
  return path
}

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true })),
  )
})

test('file read cache resolves path sets and caches absent files', async () => {
  const dir = await directory()
  const cache = new FileReadCache<number>()
  let reads = 0
  const read = async () => ++reads
  expect(await cache.read([`${dir}/./config`, join(dir, 'state')], read)).toBe(
    1,
  )
  expect(
    await cache.read([join(dir, 'config'), join(dir, 'state')], read),
  ).toBe(1)
  await writeFile(join(dir, 'state'), '{}')
  expect(
    await cache.read([join(dir, 'config'), join(dir, 'state')], read),
  ).toBe(2)
  expect(reads).toBe(2)
})

test('file read cache evicts the oldest of more than 64 path sets', async () => {
  const dir = await directory()
  const cache = new FileReadCache<number>()
  let reads = 0
  const read = async () => ++reads
  for (let i = 0; i < 65; i++)
    expect(await cache.read([join(dir, `${i}`)], read)).toBe(i + 1)
  expect(await cache.read([join(dir, '64')], read)).toBe(65)
  expect(await cache.read([join(dir, '0')], read)).toBe(66)
  expect(reads).toBe(66)
})

test('file read cache does not reuse values when a probe cannot inspect a path', async () => {
  const dir = await directory()
  const parent = join(dir, 'file')
  await writeFile(parent, '{}')
  const cache = new FileReadCache<number>()
  let reads = 0
  const read = async () => ++reads
  const path = join(parent, 'not-a-directory')
  expect(await cache.read([path], read)).toBe(1)
  expect(await cache.read([path], read)).toBe(2)
})

test('an identity recheck window skips probes and renews on an unchanged probe', async () => {
  const path = join(await directory(), 'file')
  let now = 0
  let probes = 0
  let reads = 0
  const cache = new FileReadCache<number>({
    recheckMs: 1000,
    now: () => now,
    lstat: (path) => {
      probes++
      return lstat(path)
    },
  })
  const read = async () => ++reads
  expect(await cache.read([path], read)).toBe(1)
  now = 999
  expect(await cache.read([path], read)).toBe(1)
  expect(probes).toBe(1)
  now = 1000
  expect(await cache.read([path], read)).toBe(1)
  expect(probes).toBe(2)
  now = 1999
  expect(await cache.read([path], read)).toBe(1)
  expect(probes).toBe(2)
})

test('an external file replacement is seen at the end of the recheck window', async () => {
  const dir = await directory()
  const path = join(dir, 'file')
  const replacement = join(dir, 'replacement')
  let now = 0
  let probes = 0
  const cache = new FileReadCache<string>({
    recheckMs: 1000,
    now: () => now,
    lstat: (path) => {
      probes++
      return lstat(path)
    },
  })
  const read = () => readFile(path, 'utf8')
  await writeFile(path, 'first')
  expect(await cache.read([path], read)).toBe('first')
  await writeFile(replacement, 'second')
  await rename(replacement, path)
  now = 999
  expect(await cache.read([path], read)).toBe('first')
  now = 1000
  expect(await cache.read([path], read)).toBe('second')
  expect(probes).toBe(2)
})

test('a failed probe does not open an identity recheck window', async () => {
  const path = join(await directory(), 'file')
  await writeFile(path, '{}')
  let now = 0
  let probes = 0
  let reads = 0
  const cache = new FileReadCache<number>({
    recheckMs: 1000,
    now: () => now,
    lstat: (path) => {
      if (++probes === 1) {
        throw Object.assign(new Error('I/O failure'), { code: 'EIO' })
      }
      return lstat(path)
    },
  })
  const read = async () => ++reads
  expect(await cache.read([path], read)).toBe(1)
  now = 1
  expect(await cache.read([path], read)).toBe(2)
  now = 2
  expect(await cache.read([path], read)).toBe(2)
  expect(probes).toBe(2)
})

test('an older in-flight read cannot time-trust a snapshot superseded by a newer read', async () => {
  const path = join(await directory(), 'file')
  let probes = 0
  const cache = new FileReadCache<string>({
    recheckMs: 1000,
    now: () => 0,
    lstat: (path) => {
      probes++
      return lstat(path)
    },
  })
  const read = () => readFile(path, 'utf8')
  const captured = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  await writeFile(path, 'first')
  const slow = cache.read([path], async () => {
    const data = await read()
    captured.resolve()
    await release.promise
    return data
  })
  try {
    await captured.promise
    await writeFile(path, 'second')
    expect(await cache.read([path], read)).toBe('second')
  } finally {
    release.resolve()
    await slow
  }
  expect(await cache.read([path], read)).toBe('second')
  expect(probes).toBe(2)
})
