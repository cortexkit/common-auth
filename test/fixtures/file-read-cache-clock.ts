import * as cache from '../../src/fs/file-read-cache.js'

export function useFileReadCacheClock() {
  let now = 0
  // The probe-every-time implementation does not have a clock to install.
  cache.setFileReadCacheNowForTest?.(() => now)
  return (ms = 1000) => {
    now += ms
  }
}

export function resetFileReadCacheClock(): void {
  cache.setFileReadCacheNowForTest?.()
}
