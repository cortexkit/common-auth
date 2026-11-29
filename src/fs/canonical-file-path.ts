import type * as syncFs from 'node:fs'
import type * as fs from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'

type FilePathFs = Pick<typeof fs, 'lstat' | 'readlink' | 'realpath'>
type FilePathSyncFs = Pick<
  typeof syncFs,
  'lstatSync' | 'readlinkSync' | 'realpathSync'
>
const maxSymlinkHops = 40

// Same shape as Node's realpath ELOOP, so callers that branch on `code` keep working.
function symlinkLoop(file: string): NodeJS.ErrnoException {
  return Object.assign(
    new Error(`ELOOP: too many symbolic links encountered, realpath '${file}'`),
    { code: 'ELOOP', syscall: 'realpath', path: file },
  )
}

function linkTarget(parent: string, link: string): string {
  // Keep '..' for the filesystem: a preceding directory symlink can change
  // which parent it refers to. Windows also has drive- and root-relative paths.
  if (process.platform === 'win32') return resolve(parent, link)
  if (isAbsolute(link)) return link
  return `${parent.endsWith(sep) ? parent : parent + sep}${link}`
}

/**
 * Canonical path of a file that other processes may replace by write-and-rename.
 *
 * On Linux, Bun's realpath on such a file can answer "<file> (deleted)" (Bun
 * 1.3) or ENOENT (Bun 1.4) during the rename. So this resolves the folder with
 * realpath and appends the name, then follows a file symlink one readlink hop at
 * a time, at most 40 hops. A missing file resolves to its would-be path; a
 * dangling link or a loop throws. Pass `node:fs/promises` (or a test double).
 */
export async function canonicalFilePath(
  file: string,
  fs: FilePathFs,
): Promise<string> {
  let target = file
  for (let hops = 0; ; hops++) {
    // Bun can report an unlinked inode's " (deleted)" name for realpath(file).
    target = join(await fs.realpath(dirname(target)), basename(target))
    let isSymlink: boolean
    try {
      isSymlink = (await fs.lstat(target)).isSymbolicLink()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' && hops === 0)
        return target
      throw error
    }
    if (!isSymlink) return target
    if (hops >= maxSymlinkHops) throw symlinkLoop(file)
    target = linkTarget(dirname(target), await fs.readlink(target))
  }
}

/** Synchronous counterpart of canonicalFilePath; pass `node:fs`. */
export function canonicalFilePathSync(
  file: string,
  fs: FilePathSyncFs,
): string {
  // Prefer the OS on POSIX: the JavaScript implementation can normalize away
  // '..' before following symlinks.
  const realpath =
    process.platform === 'win32'
      ? fs.realpathSync
      : (fs.realpathSync.native ?? fs.realpathSync)
  let target = file
  for (let hops = 0; ; hops++) {
    target = join(realpath(dirname(target)), basename(target))
    let isSymlink: boolean
    try {
      isSymlink = fs.lstatSync(target).isSymbolicLink()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' && hops === 0)
        return target
      throw error
    }
    if (!isSymlink) return target
    if (hops >= maxSymlinkHops) throw symlinkLoop(file)
    target = linkTarget(dirname(target), fs.readlinkSync(target))
  }
}
