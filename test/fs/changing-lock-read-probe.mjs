import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { deletingMarkerFixture } from './deleting-marker-fixture.mjs'
import { startHolder } from './lock-holder.mjs'

const mode = process.argv[2]
// Keep the Windows branch and backend injection isolated from other suites.
if (mode === 'simulated' || mode === 'deleting-marker')
  Object.defineProperty(process, 'platform', { value: 'win32' })
const api = await import('@cortexkit/private-files')
const { PrivateFileError, setPrivateFilesBackendForTest } = await import(
  '../../src/fs/private-files.ts'
)
const { withLock, lockPathFor } = await import('../../src/fs/with-lock.ts')
const root = await fs.mkdtemp(join(tmpdir(), 'changing-lock-read-'))
const target = join(root, 'state.json')
const name = 'claustrum-roster-write'
const lockPath = lockPathFor(target, name)
const heldBytes = JSON.stringify({
  ownerId: 'holder',
  expiresAt: Date.now() + 30_000,
})
const nativeError = (win32Code, reason = 'io-error') =>
  Object.assign(new Error('Cannot open pinned object'), {
    code: 'ERR_PRIVATE_FILES_SECURITY',
    reason,
    win32Code,
  })

try {
  if (mode === 'simulated' || mode === 'deleting-marker') await simulated()
  else await native()
} finally {
  setPrivateFilesBackendForTest()
  await fs.rm(root, { recursive: true, force: true })
}

async function simulated() {
  const base = {
    ...api,
    verifySafeParent: async () => ({ ok: true }),
    createOwnerOnly: async (path) => fs.mkdir(path),
    createPrivateFile: async (path, bytes) =>
      fs.writeFile(path, bytes, { flag: 'wx', mode: 0o600 }),
    verifyOwnerOnly: async () => ({ ok: true }),
    verifyPrivatePath: async (path) => {
      await fs.stat(path)
    },
    readOwnerOnly: async (path) => fs.readFile(path),
  }
  if (mode === 'deleting-marker') {
    const privateFiles = await import('../../src/fs/private-files.ts')
    const { acquireRefreshFileLock } = await import(
      '../../src/fs/refresh-file-lock.ts'
    )
    setPrivateFilesBackendForTest(base)
    for (const stage of ['read', 'verify']) {
      await deletingMarkerFixture({
        root,
        api: base,
        privateFiles,
        acquireRefreshFileLock,
        stage,
      })
    }
    console.log(JSON.stringify({ deletionRaces: 2 }))
    return
  }
  let transient = 0
  let persistent = 0
  let refused = 0
  for (const step of ['lease-contention-read-ready', 'lock-read-ready']) {
    for (const stage of ['read', 'verify']) {
      for (const win32Code of [32, 303, 5]) {
        await fs.writeFile(lockPath, heldBytes)
        let armed = false
        let failures = 0
        const steps = []
        const fail = async (path) => {
          if (!armed || resolve(path) !== lockPath) return
          armed = false
          failures++
          // Remove the holder's file before the simulated read or verification fails.
          await fs.rm(lockPath)
          throw nativeError(win32Code)
        }
        setPrivateFilesBackendForTest({
          ...base,
          [stage === 'read' ? 'readOwnerOnly' : 'verifyPrivatePath']: async (
            path,
          ) => {
            await fail(path)
            return stage === 'read' ? fs.readFile(path) : undefined
          },
        })
        let committed = false
        await withLock(
          target,
          {
            name,
            ttlMs: 10_000,
            timeoutMs: 500,
            onStep: (event) => {
              steps.push(event)
              if (event === step && failures === 0) armed = true
            },
          },
          async (lock) => {
            await lock.assertOwned()
            committed = true
          },
        )
        assert.equal(failures, 1)
        assert.equal(committed, true)
        assert.ok(!steps.includes('stale-lock-removed'))
        transient++
      }
    }
  }
  for (const [win32Code, stage] of [
    [32, 'read'],
    [303, 'read'],
    [5, 'read'],
    [5, 'verify'],
  ]) {
    // An unreadable expired owner must not be inferred stale and removed.
    const bytes = JSON.stringify({
      ownerId: 'holder',
      expiresAt: Date.now() - 1_000,
    })
    await fs.writeFile(lockPath, bytes)
    const error = new PrivateFileError(lockPath, stage, nativeError(win32Code))
    let reads = 0
    const steps = []
    setPrivateFilesBackendForTest({
      ...base,
      [stage === 'read' ? 'readOwnerOnly' : 'verifyPrivatePath']: async () => {
        reads++
        if (win32Code === 5 && reads > 1)
          throw new PrivateFileError(lockPath, stage, nativeError(win32Code))
        throw error
      },
    })
    const start = performance.now()
    await assert.rejects(
      withLock(
        target,
        {
          name,
          ttlMs: 10_000,
          timeoutMs: 90,
          onStep: (step) => {
            steps.push(step)
          },
        },
        async () => {
          assert.fail('unreadable holder cannot be acquired')
        },
      ),
      (caught) => caught === error,
    )
    assert.ok(reads > 1, 'persistent ambiguous reads must be retried')
    assert.ok(
      performance.now() - start >= 90,
      'retries must use the acquire deadline',
    )
    assert.equal(await fs.readFile(lockPath, 'utf8'), bytes)
    assert.ok(!steps.includes('stale-lock-removed'))
    persistent++
  }
  for (const [reason, win32Code, stage, path] of [
    ['io-error', 1117, 'read', lockPath],
    ['io-error', undefined, 'read', lockPath],
    ['wrong-owner', 32, 'read', lockPath],
    ['extra-ace', 32, 'read', lockPath],
    ['unsafe-ancestor', 32, 'read', lockPath],
    ['reparse-point', 32, 'read', lockPath],
    ['io-error', 32, 'create', lockPath],
    ['io-error', 32, 'read', join(root, 'unrelated')],
    ['io-error', 32, 'read', join(`${lockPath}.evicting`, 'owner.json')],
    ['wrong-owner', 303, 'verify', lockPath],
    ['io-error', 5, 'read', join(root, 'unrelated')],
    ['io-error', 5, 'remove', lockPath],
  ]) {
    await fs.writeFile(lockPath, heldBytes)
    const error = new PrivateFileError(
      path,
      stage,
      nativeError(win32Code, reason),
    )
    let reads = 0
    setPrivateFilesBackendForTest({
      ...base,
      readOwnerOnly: async () => {
        reads++
        throw error
      },
    })
    await assert.rejects(
      withLock(target, { name, ttlMs: 10_000, timeoutMs: 90 }, async () => {
        assert.fail('refused owner cannot be acquired')
      }),
      (caught) => caught === error,
    )
    assert.equal(
      reads,
      1,
      `${reason}/${win32Code}/${stage}/${path} must fail immediately`,
    )
    assert.equal(await fs.readFile(lockPath, 'utf8'), heldBytes)
    refused++
  }
  console.log(JSON.stringify({ transient, persistent, refused }))
}

async function native() {
  assert.equal(process.platform, 'win32')
  await api.securePrivatePath(root, 'directory')
  await api.createPrivateFile(lockPath, heldBytes)
  const replacement = JSON.stringify({
    ownerId: 'successor',
    expiresAt: Date.now() + 30_000,
  })
  // Start PowerShell before the acquire deadline; only the handle/open race
  // belongs inside that budget, not cold process startup on a Windows runner.
  // Its startup time is reported so a slow run shows where the time went.
  const holderStarted = performance.now()
  const holder = await holdForChange(mode, replacement)
  const holderStartMs = Math.round(performance.now() - holderStarted)
  try {
    await contend(holder, replacement, holderStartMs)
  } finally {
    // Whatever failed, the holder must be gone before the caller removes the
    // lock folder: a live holder keeps the lock file open and would turn the
    // real failure into an unrelated folder-removal error.
    await holder.kill().catch((error) => {
      process.exitCode = 1
      console.error(error.message)
    })
  }
}

async function contend(holder, replacement, holderStartMs) {
  let failures = 0
  let observed
  let checkedRewrite = false
  const steps = []
  setPrivateFilesBackendForTest({
    ...api,
    readOwnerOnly: async (path) => {
      if (resolve(path) !== lockPath || failures !== 0)
        return api.readOwnerOnly(path)
      // Verification already finished. Pin the holder exclusively during its
      // delete/rewrite so the real native reader (not an injected error) fails.
      await holder.open()
      try {
        return await api.readOwnerOnly(path)
      } catch (error) {
        observed = new PrivateFileError(path, 'read', error)
        failures++
        assert.equal(error.reason, 'io-error')
        assert.equal(
          error.win32Code,
          32,
          'native ERROR_SHARING_VIOLATION must be retained',
        )
        throw observed
      } finally {
        await holder.finish()
      }
    },
  })
  let committed = false
  await withLock(
    target,
    {
      name,
      ttlMs: 10_000,
      timeoutMs: 3_000,
      onStep: async (step) => {
        steps.push(step)
        if (mode === 'rewrite' && failures === 1 && !checkedRewrite) {
          assert.equal(
            await fs.readFile(lockPath, 'utf8'),
            replacement,
            'retry must preserve the successor',
          )
          checkedRewrite = true
          // The successor now releases its own file; the contender never deletes it.
          await fs.rm(lockPath)
        }
      },
    },
    async (lock) => {
      await lock.assertOwned()
      committed = true
    },
  ).finally(() => holder.finish())
  assert.equal(failures, 1)
  assert.equal(committed, true)
  assert.ok(!steps.includes('stale-lock-removed'))
  assert.equal(checkedRewrite, mode === 'rewrite')
  console.log(
    JSON.stringify({
      action: mode,
      win32Code: observed.win32Code,
      reason: observed.reason,
      stage: observed.stage,
      failures,
      committed,
      holderStartMs,
    }),
  )
}

async function holdForChange(action, replacement) {
  const script = `
    $ErrorActionPreference = 'Stop'
    [Console]::Out.WriteLine('started')
    [Console]::Out.Flush()
    if ([Console]::ReadLine() -ne 'open') { exit 0 }
    $options = if ($env:LOCK_READ_ACTION -eq 'delete') { [IO.FileOptions]::DeleteOnClose } else { [IO.FileOptions]::None }
    $file = [IO.FileStream]::new($env:LOCK_READ_PATH, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None, 4096, $options)
    try {
      [Console]::Out.WriteLine('ready')
      [Console]::Out.Flush()
      $null = [Console]::ReadLine()
      if ($env:LOCK_READ_ACTION -eq 'rewrite') {
        $bytes = [Text.Encoding]::UTF8.GetBytes($env:LOCK_READ_BYTES)
        $file.Position = 0
        $file.Write($bytes, 0, $bytes.Length)
        $file.SetLength($bytes.Length)
        $file.Flush()
      }
    } finally { $file.Dispose() }
  `
  return startHolder({
    command: [
      'powershell.exe',
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      script,
    ],
    env: {
      ...process.env,
      LOCK_READ_PATH: lockPath,
      LOCK_READ_ACTION: action,
      LOCK_READ_BYTES: replacement,
    },
    // The test allows the probe 28 s of its 30 s. A cold PowerShell start on
    // windows-2022 runners has measured up to about 14 s; once running, the
    // holder answers `open` and `release` in well under a second. The start,
    // ready and exit bounds total 26 s, so a holder stuck at any stage fails
    // here with that stage named, and is killed, before the test gives up.
    limits: { start: 20_000, ready: 3_000, exit: 3_000, kill: 3_000 },
    // Each finished stage is noted on stderr, so a probe killed by the test
    // still shows the last stage it got through.
    onStage: (stage, ms) => {
      process.stderr.write(`stage: holder ${stage} after ${ms} ms\n`)
    },
  })
}
