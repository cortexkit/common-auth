import { FileReadCache, LOCAL_FILE_RECHECK_MS } from './file-read-cache.js'

let publications = 0

/** Invalidate all settings readers, including other handles for the same file. */
export function invalidateSettingsReads(): void {
  publications++
}

export function createSettingsReadCache<T>(
  options?: ConstructorParameters<typeof FileReadCache<T>>[0],
): Pick<FileReadCache<T>, 'read'> {
  const cache = new FileReadCache<T>({
    ...options,
    recheckMs: LOCAL_FILE_RECHECK_MS,
  })
  let seen = publications
  return {
    read(...args) {
      // A shared counter reaches every handle without keeping handles alive.
      if (seen !== publications) {
        seen = publications
        cache.clear()
      }
      return cache.read(...args)
    },
  }
}
