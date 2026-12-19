// Child-process helpers for the Windows lock-read probe and its test.
//
// Every wait on a child process is bounded and named by its stage. A child
// that is slow to start, stops answering, or will not exit then fails with the
// stage it stopped in and whatever it wrote to stderr, and is killed, instead
// of leaving the test to run into Bun's timeout with no clue where it stopped.

/** Resolves like `promise`, or rejects naming `stage` once `ms` have passed. */
export async function bounded(stage, ms, promise) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${stage} did not finish within ${ms} ms`)),
      ms,
    )
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Reads a stream into `text` as it arrives, so the output so far is still
 * available if the process has to be killed before the stream ends.
 */
export function collect(stream) {
  const decoder = new TextDecoder()
  const state = { text: '' }
  state.done = (async () => {
    for await (const chunk of stream)
      state.text += decoder.decode(chunk, { stream: true })
    state.text += decoder.decode()
  })()
  return state
}

/**
 * Starts a holder process that speaks a line protocol on stdin and stdout:
 * it prints `started` once it runs, prints `ready` after reading `open`, and
 * exits with status 0 and empty stderr after reading `release`.
 *
 * `limits` bounds each stage in milliseconds: `start` (spawn until `started`),
 * `ready` (`open` until `ready`), `exit` (`release` until exit) and `kill`.
 * `onStage(stage, ms)` reports each stage that finished in time. Any failure
 * kills the holder before it is thrown; `kill()` is safe to call at any time
 * and must be awaited before the holder's files are removed.
 *
 * @param {{
 *   command: string[],
 *   env: Record<string, string | undefined>,
 *   limits: { start: number, ready: number, exit: number, kill: number },
 *   onStage?: (stage: string, ms: number) => void,
 *   onSpawn?: (child: { pid: number }) => void,
 * }} options
 */
export async function startHolder({
  command,
  env,
  limits,
  onStage = () => {},
  onSpawn = () => {},
}) {
  const child = Bun.spawn(command, {
    env,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  onSpawn(child)
  const stderr = collect(child.stderr)
  const reader = child.stdout.getReader()
  const decoder = new TextDecoder()
  let buffered = ''
  async function line() {
    while (!buffered.includes('\n')) {
      const result = await reader.read()
      if (result.done) {
        await child.exited
        throw new Error(
          `holder exited with status ${child.exitCode} before answering`,
        )
      }
      buffered += decoder.decode(result.value, { stream: true })
    }
    const end = buffered.indexOf('\n')
    const text = buffered.slice(0, end).trim()
    buffered = buffered.slice(end + 1)
    return text
  }
  async function expectLine(expected) {
    const text = await line()
    if (text !== expected)
      throw new Error(`holder sent ${JSON.stringify(text)}, not ${expected}`)
  }
  async function stage(name, ms, work) {
    const started = performance.now()
    const result = await bounded(`holder ${name}`, ms, work())
    onStage(name, Math.round(performance.now() - started))
    return result
  }
  let killing
  function kill() {
    killing ??= (async () => {
      child.kill()
      await bounded('holder kill', limits.kill, child.exited)
    })()
    return killing
  }
  // Kills the holder, then names the failed stage together with the holder's
  // stderr, which usually says why PowerShell stopped.
  async function failed(error) {
    await kill().catch((killError) => {
      error.message += `; ${killError.message}`
    })
    error.message += `\nholder stderr: ${stderr.text.trim() || '(empty)'}`
    return error
  }
  try {
    await stage('start', limits.start, () => expectLine('started'))
  } catch (error) {
    throw await failed(error)
  }
  let finishing
  return {
    async open() {
      try {
        await stage('ready', limits.ready, async () => {
          child.stdin.write('open\n')
          await child.stdin.flush()
          await expectLine('ready')
        })
      } catch (error) {
        throw await failed(error)
      }
    },
    finish() {
      finishing ??= (async () => {
        try {
          const exit = await stage('exit', limits.exit, async () => {
            child.stdin.write('release\n')
            await child.stdin.end()
            const code = await child.exited
            await stderr.done
            return code
          })
          if (exit !== 0 || stderr.text !== '')
            throw new Error(`holder exited with status ${exit}`)
        } catch (error) {
          throw await failed(error)
        }
        reader.releaseLock()
      })()
      return finishing
    },
    kill,
  }
}

/**
 * Runs a probe script to completion, killing it after `limitMs` so the test
 * can report the probe's own output rather than time out with nothing.
 * Output is read for at most `outputMs` after exit, so a pipe still held open
 * by some other process cannot keep the test waiting.
 */
export async function runProbe(
  argv,
  { limitMs, killMs = 3_000, outputMs = 2_000 },
) {
  const child = Bun.spawn(argv, { stdout: 'pipe', stderr: 'pipe' })
  const stdout = collect(child.stdout)
  const stderr = collect(child.stderr)
  let timedOut = false
  let exit = await bounded('probe', limitMs, child.exited).catch(() => {
    timedOut = true
  })
  if (timedOut) {
    child.kill()
    exit = await bounded('probe kill', killMs, child.exited)
  }
  await bounded(
    'probe output',
    outputMs,
    Promise.all([stdout.done, stderr.done]),
  ).catch(() => {})
  return {
    pid: child.pid,
    exit,
    timedOut,
    stdout: stdout.text,
    stderr: stderr.text,
  }
}
