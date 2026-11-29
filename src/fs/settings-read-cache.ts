import { FileReadCache } from './file-read-cache.js'

let publications = 0

/** Invalidate all settings readers, including other handles for the same file. */
export function invalidateSettingsReads(): void {
  publications++
}

export function createSettingsReadCache<T>(
  options?: ConstructorParameters<typeof FileReadCache<T>>[0],
): Pick<FileReadCache<T>, 'read' | 'readWithIdentityCheck'> {
  const cache = new FileReadCache<T>(options)
  let seen = publications
  function invalidateAfterPublication() {
    // A shared counter reaches every handle without keeping handles alive.
    if (seen !== publications) {
      seen = publications
      cache.clear()
    }
  }
  return {
    read(...args) {
      invalidateAfterPublication()
      return cache.read(...args)
    },
    readWithIdentityCheck(...args) {
      invalidateAfterPublication()
      return cache.readWithIdentityCheck(...args)
    },
  }
}
