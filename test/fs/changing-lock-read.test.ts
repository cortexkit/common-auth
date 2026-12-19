import { expect, test } from 'bun:test'
import { runProbe } from './lock-holder.mjs'

// The native probes get 28 s of their 30 s test timeout, so a stuck probe is
// killed here and reported with its own output instead of being killed by
// Bun's timeout with its result lost.
async function probe(mode: string, limitMs = 28_000) {
  const { exit, timedOut, stdout, stderr } = await runProbe(
    [process.execPath, 'test/fs/changing-lock-read-probe.mjs', mode],
    { limitMs },
  )
  if (timedOut)
    throw new Error(
      `${mode} probe still running after ${limitMs} ms; killed it\n${stdout}\n${stderr}`,
    )
  if (exit !== 0) throw new Error(`${mode} failed\n${stdout}\n${stderr}`)
  // The probe notes each finished holder stage on stderr; anything else fails.
  expect(
    stderr.split('\n').filter((line) => line && !line.startsWith('stage: ')),
  ).toEqual([])
  return JSON.parse(stdout)
}

test('changing lock reads recheck access-denied deletion races within the acquire deadline', async () => {
  expect(await probe('simulated')).toEqual({
    transient: 12,
    persistent: 4,
    refused: 12,
  })
})

test('lease release retries access-denied marker reads until holder deletion is confirmed', async () => {
  expect(await probe('deleting-marker')).toEqual({ deletionRaces: 2 })
})

for (const action of ['delete', 'rewrite']) {
  test.skipIf(process.platform !== 'win32')(
    `Windows native contention read retries while the holder ${action}s its lock`,
    async () => {
      const { holderStartMs, ...result } = await probe(action)
      expect(result).toEqual({
        action,
        win32Code: 32,
        reason: 'io-error',
        stage: 'read',
        failures: 1,
        committed: true,
      })
      expect(holderStartMs).toBeGreaterThanOrEqual(0)
    },
    // The probe starts a PowerShell holder before the lock's own 3 s acquire
    // deadline begins. A cold PowerShell start on windows-2022 runners has
    // measured up to about 14 s, past Bun's 5 s default; the lock deadline
    // itself is unchanged.
    30_000,
  )
}
