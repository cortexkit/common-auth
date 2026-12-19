import { expect, test } from 'bun:test'
import { runProbe, startHolder } from './lock-holder.mjs'

// A stand-in for the PowerShell lock holder, so the bounded stages can be
// checked on any platform. STUB_MODE picks where it stops answering.
const stub = `
const mode = process.env.STUB_MODE
const keepAlive = () => setInterval(() => {}, 1_000)
if (mode === 'early-exit') {
  console.error('cannot start')
  process.exit(3)
}
if (mode === 'silent') keepAlive()
else {
  console.log('started')
  let count = 0
  const lines = require('node:readline').createInterface({ input: process.stdin })
  lines.on('line', (line) => {
    count++
    if (count === 1 && line === 'open' && mode !== 'no-ready') console.log('ready')
    if (count === 2 && mode === 'ok') process.exit(0)
  })
  if (mode !== 'ok') keepAlive()
}
`
const limits = { start: 3_000, ready: 300, exit: 300, kill: 3_000 }

async function holder(mode: string, start = limits.start) {
  const stages: string[] = []
  let pid = 0
  const begun = performance.now()
  const result = startHolder({
    command: [process.execPath, '-e', stub],
    env: { ...process.env, STUB_MODE: mode },
    limits: { ...limits, start },
    onStage: (stage: string) => stages.push(stage),
    onSpawn: (child: { pid: number }) => {
      pid = child.pid
    },
  })
  return { result, stages, pid: () => pid, begun }
}

// Awaits the rejection itself rather than using expect().rejects, which in
// Bun can wait on a never-settling promise past the test's own timeout.
async function rejection(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return () => {
      throw error
    }
  }
  return () => {}
}

function expectGone(pid: number) {
  expect(pid).toBeGreaterThan(0)
  expect(() => process.kill(pid, 0)).toThrow()
}

test('a holder that answers every stage finishes cleanly', async () => {
  const { result, stages, pid } = await holder('ok')
  const started = await result
  await started.open()
  await started.finish()
  await started.kill()
  expect(stages).toEqual(['start', 'ready', 'exit'])
  expectGone(pid())
})

test('a holder that never starts fails the start stage and is killed', async () => {
  const { result, pid, begun } = await holder('silent', 300)
  expect(await rejection(result)).toThrow(
    /^holder start did not finish within 300 ms\nholder stderr: \(empty\)$/,
  )
  expect(performance.now() - begun).toBeLessThan(2_000)
  expectGone(pid())
})

test('a holder that exits before starting reports its status and stderr', async () => {
  const { result, pid } = await holder('early-exit')
  expect(await rejection(result)).toThrow(
    /^holder exited with status 3 before answering\nholder stderr: cannot start$/,
  )
  expectGone(pid())
})

test('a holder that never opens the lock fails the ready stage and is killed', async () => {
  const { result, stages, pid } = await holder('no-ready')
  const started = await result
  const begun = performance.now()
  expect(await rejection(started.open())).toThrow(
    /^holder ready did not finish within 300 ms\n/,
  )
  expect(performance.now() - begun).toBeLessThan(2_000)
  expect(stages).toEqual(['start'])
  expectGone(pid())
})

test('a holder that ignores release fails the exit stage and is killed', async () => {
  const { result, stages, pid } = await holder('stuck-exit')
  const started = await result
  await started.open()
  const begun = performance.now()
  expect(await rejection(started.finish())).toThrow(
    /^holder exit did not finish within 300 ms\n/,
  )
  expect(performance.now() - begun).toBeLessThan(2_000)
  expect(stages).toEqual(['start', 'ready'])
  expectGone(pid())
})

test('a probe past its limit is killed and keeps the output it wrote', async () => {
  const begun = performance.now()
  const run = await runProbe(
    [
      process.execPath,
      '-e',
      "console.error('stage: partial'); setInterval(() => {}, 1_000)",
    ],
    { limitMs: 500 },
  )
  expect(run.timedOut).toBe(true)
  expect(run.exit).not.toBe(0)
  expect(run.stderr).toBe('stage: partial\n')
  expect(performance.now() - begun).toBeLessThan(3_000)
  expectGone(run.pid)
})

test('a probe within its limit returns its exit status and output', async () => {
  const run = await runProbe(
    [process.execPath, '-e', "console.log('{}'); process.exit(4)"],
    { limitMs: 5_000 },
  )
  expect(run).toMatchObject({ exit: 4, timedOut: false, stdout: '{}\n' })
})
