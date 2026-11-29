import { createHash } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { ensurePrivateDirectory } from '../fs/private-files.js'
import {
  acquireRefreshFileLockAtPath,
  type RefreshFileLock,
} from '../fs/refresh-file-lock.js'
import { isChangingLockRecordAtPath } from '../fs/with-lock.js'
import type { SetupIO } from './types.js'

// Give quick registrations time to finish without waiting indefinitely on migration.
const SETUP_LOCK_WAIT_MS = 5_000
const SETUP_LOCK_LEASE_MS = 30_000
const SETUP_LOCK_RETRY_MS = 50
const SETUP_LOCK_NAME = 'setup'

export async function acquireSetupLock(
  configDirectory: string,
  stateHome: string,
  {
    now = () => performance.now(),
    wait,
  }: Pick<SetupIO, 'now'> & Required<Pick<SetupIO, 'wait'>>,
): Promise<RefreshFileLock> {
  // A directory link and its target must contend on the same lease.
  // A new profile may not have a directory until setup writes its config.
  let target = resolve(configDirectory)
  let directoryToResolve = target
  const missing: string[] = []
  for (;;) {
    try {
      const resolved = await realpath(directoryToResolve)
      target =
        missing.length === 0 ? resolved : join(resolved, ...missing.reverse())
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      const parent = dirname(directoryToResolve)
      if (parent === directoryToResolve) break
      missing.push(basename(directoryToResolve))
      directoryToResolve = parent
    }
  }
  // Store the shared profile lease in user state: the config's parent need
  // not be owned by the user or safe for private-file creation.
  const directory = join(stateHome, 'cortexkit', 'setup-locks')
  const key = createHash('sha256').update(target).digest('hex').slice(0, 16)
  const lockPath = join(directory, key)
  await ensurePrivateDirectory(directory)
  const deadline = now() + SETUP_LOCK_WAIT_MS
  let changingRecordError: unknown
  do {
    try {
      const lock = await acquireRefreshFileLockAtPath(lockPath, {
        path: target,
        name: SETUP_LOCK_NAME,
        ttlMs: SETUP_LOCK_LEASE_MS,
        renew: true,
      })
      if (lock) return lock
      changingRecordError = undefined
    } catch (error) {
      if (!isChangingLockRecordAtPath(error, lockPath)) throw error
      // Windows can refuse a read while the other setup replaces its record.
      // Retry without treating an unreadable record as an expired lease.
      changingRecordError = error
    }
    const remaining = deadline - now()
    if (remaining <= 0) break
    await wait(Math.min(SETUP_LOCK_RETRY_MS, Math.ceil(remaining)))
  } while (now() < deadline)

  if (changingRecordError) throw changingRecordError
  throw new Error(
    'Another setup is already running for this profile. Run setup again when it finishes.',
  )
}
