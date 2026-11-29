import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import * as fs from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { canonicalFilePath } from '../fs/canonical-file-path.js'

interface ConfigWriteOptions {
  beforeRename?: () => Promise<void>
  expectedSnapshot?: Buffer | null
  platform?: string
  rename?: (from: string, to: string) => Promise<void>
  now?: () => number
  wait?: (ms: number) => Promise<void>
  stageName?: () => string
}

export function readHostConfigSnapshot(file: string): Buffer | null {
  try {
    return readFileSync(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/** Ordinary host config inherits Windows ACLs and preserves an existing POSIX mode. */
export async function writeHostConfigAtomic(
  file: string,
  content: string,
  options: ConfigWriteOptions = {},
): Promise<void> {
  const windows = (options.platform ?? process.platform) === 'win32'
  let target: string
  try {
    await fs.mkdir(dirname(file), { recursive: true })
    // Rename would replace a symlink itself. Stage beside its target so the rename stays atomic.
    target = await canonicalFilePath(file, fs)
  } catch (cause) {
    throw new Error(
      `Unable to resolve host config ${file}. Check access to its folder and make sure any symlinks point to an existing file without forming a loop, then rerun setup.`,
      { cause },
    )
  }
  let mode: number | undefined
  if (!windows) {
    try {
      mode = (await fs.stat(target)).mode & 0o7777
    } catch (error) {
      if ((error as { code?: string }).code !== 'ENOENT') throw error
    }
  }
  const stage = join(
    dirname(target),
    `.${basename(target)}.${(options.stageName ?? randomUUID)()}.tmp`,
  )
  let created = false
  try {
    const handle = await fs.open(stage, 'wx', mode ?? 0o666)
    created = true
    try {
      await handle.writeFile(content, 'utf8')
      // An existing mode is deliberate; restore bits masked by the current umask.
      if (mode !== undefined) await handle.chmod(mode)
    } finally {
      await handle.close()
    }

    const now = options.now ?? (() => performance.now())
    const started = now()
    for (let attempt = 0; ; attempt++) {
      await options.beforeRename?.()
      const expected = options.expectedSnapshot
      if (expected !== undefined) {
        let unchanged: boolean
        try {
          const currentTarget = await canonicalFilePath(file, fs)
          const current = readHostConfigSnapshot(currentTarget)
          unchanged =
            currentTarget === target &&
            (expected === null
              ? current === null
              : current?.equals(expected) === true)
        } catch (cause) {
          throw new Error(
            `Unable to verify host config ${file}. Check the file, then rerun setup.`,
            { cause },
          )
        }
        if (!unchanged)
          throw new Error(
            `Host config ${file} changed during setup. Rerun setup.`,
          )
      }
      try {
        await (options.rename ?? fs.rename)(stage, target)
        created = false
        return
      } catch (error) {
        const code = (error as { code?: string }).code
        const remaining = 2000 - (now() - started)
        if (
          !windows ||
          !['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '') ||
          remaining <= 0 ||
          attempt >= 40
        )
          throw new Error(
            `Unable to replace host config ${file}. Close editors or other programs using the file, then rerun setup.`,
          )
        await (options.wait ?? delay)(
          Math.min(remaining, 25 * 2 ** Math.min(attempt, 2)),
        )
      }
    }
  } finally {
    // Never remove a colliding stage that this call did not create.
    if (created) await fs.unlink(stage).catch(() => {})
  }
}
