import { afterEach, expect, test } from 'bun:test'
import * as api from '@cortexkit/private-files'
import {
  PrivateFileError,
  setPrivateFilesBackendForTest,
  verifySafeDirectory,
} from '../../src/fs/private-files.js'
import { makeTempDir } from '../fixtures/scratch.js'

afterEach(() => setPrivateFilesBackendForTest())

/** What the Windows package answers while another process creates `folder`. */
const busy = (folder: string) => ({
  ok: false as const,
  reason: 'io-error',
  path: folder,
  level: folder,
})

test('a folder that another process is creating is checked again', async () => {
  const folder = await makeTempDir('busy-folder-')
  let failures = 2
  setPrivateFilesBackendForTest({
    ...api,
    verifySafeParent: async (path, options) =>
      failures-- > 0 ? busy(path) : api.verifySafeParent(path, options),
  })
  await verifySafeDirectory(folder)
  expect(failures).toBe(-1)
})

test('a folder that stays unreadable is refused with its own error', async () => {
  const folder = await makeTempDir('busy-folder-')
  setPrivateFilesBackendForTest({
    ...api,
    verifySafeParent: async (path) => busy(path),
  })
  const error = await verifySafeDirectory(folder).catch((cause) => cause)
  expect(error).toBeInstanceOf(PrivateFileError)
  expect(error).toMatchObject({ stage: 'safe-parent', reason: 'io-error' })
})

test('an unsafe folder is refused at once', async () => {
  const folder = await makeTempDir('busy-folder-')
  let checks = 0
  setPrivateFilesBackendForTest({
    ...api,
    verifySafeParent: async (path) => {
      checks++
      return { ...busy(path), reason: api.WRITABLE_BY_OTHERS }
    },
  })
  await expect(verifySafeDirectory(folder)).rejects.toMatchObject({
    reason: 'writable-by-others',
  })
  expect(checks).toBe(1)
})
