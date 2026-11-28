import { realpath } from 'node:fs/promises'
import {
  acquireRefreshFileLock,
  type RefreshFileLock,
} from '../fs/refresh-file-lock.js'
import { isChangingLockRecord } from '../fs/with-lock.js'
import type { SetupIO } from './types.js'

// Give quick registrations time to finish without waiting indefinitely on migration.
const SETUP_LOCK_WAIT_MS = 5_000
const SETUP_LOCK_LEASE_MS = 30_000
const SETUP_LOCK_RETRY_MS = 50
const SETUP_LOCK_NAME = 'setup'

export async function acquireSetupLock(
  configDirectory: string,
  {
    now = () => performance.now(),
    wait,
  }: Pick<SetupIO, 'now'> & Required<Pick<SetupIO, 'wait'>>,
): Promise<RefreshFileLock> {
  // A directory link and its target must contend on the same sibling lease.
  // A new profile may not have a directory until setup writes its config.
  const target = await realpath(configDirectory).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return configDirectory
    throw error
  })
  const deadline = now() + SETUP_LOCK_WAIT_MS
  let changingRecordError: unknown
  do {
    try {
      // The sibling lease is shared by every plugin registering in this directory.
      const lock = await acquireRefreshFileLock({
        path: target,
        name: SETUP_LOCK_NAME,
        ttlMs: SETUP_LOCK_LEASE_MS,
        renew: true,
      })
      if (lock) return lock
      changingRecordError = undefined
    } catch (error) {
      if (!isChangingLockRecord(error, target, SETUP_LOCK_NAME)) throw error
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
