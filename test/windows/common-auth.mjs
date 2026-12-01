import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  access as fsAccess,
  readFile as fsReadFile,
  rm as fsRm,
  writeFile as fsWriteFile,
  mkdir,
  utimes,
} from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as privateFilesApi from '@cortexkit/private-files'
import { createOwnerOnly } from '@cortexkit/private-files'
import { createDumper } from '../../dist/dump/index.js'
import {
  acquireRefreshFileLock as acquireLease,
  writeJsonAtomic as atomicWrite,
  PrivateFileError,
  withLock,
} from '../../dist/fs/index.js'
import * as privateFiles from '../../dist/fs/private-files.js'
import {
  createPrivateBytes,
  createPrivateDirectoryExclusive,
  readPrivateText,
  verifyPrivate,
} from '../../dist/fs/private-files.js'
import { createLoggerInstance } from '../../dist/logger/index.js'
import { openPiSlot as piSlot } from '../../dist/pi-slot/index.js'
import {
  discoverPortFile as discoverPort,
  writePortFile as writePort,
} from '../../dist/rpc/port-file.js'
import { createSidebarFile } from '../../dist/sidebar-file/index.js'
import {
  deletingLockCreateFixture,
  deletingMarkerFixture,
} from '../fs/deleting-marker-fixture.mjs'
import {
  ownChild,
  pending,
  progress,
  timedOut,
  watchdogFailures,
  withWatchdog,
} from './watchdog.mjs'

const runner = process.versions.bun
  ? await import('bun:test')
  : await import('node:test')
const nativeTest = runner.test
const registerTest = nativeTest
const after = process.versions.bun ? runner.afterAll : runner.after
let registeredTests = 0
const arm64 =
  process.env.PROCESSOR_ARCHITECTURE?.toUpperCase() === 'ARM64' ||
  process.env.PROCESSOR_ARCHITEW6432?.toUpperCase() === 'ARM64'
function test(name, { arm64Watchdog, ...options }, body) {
  const defaultBudget =
    name.includes('second user') || name.includes('migration') ? 60_000 : 30_000
  const budget = (arm64 && arm64Watchdog) || defaultBudget
  registeredTests++
  progress('test-registered', {
    name,
    count: registeredTests,
    runner: process.versions.bun ? 'bun:test' : 'node:test',
  })
  const run = () => withWatchdog(name, budget, body)
  if (process.versions.bun) registerTest(name, run, budget + 10_000)
  else registerTest(name, { ...options, timeout: budget + 10_000 }, run)
}
after(() => {
  // Native IO cannot be cancelled. A failed watchdog must not leave the runner
  // alive indefinitely after all tests have reported their failures.
  if (watchdogFailures) setTimeout(() => process.exit(1), 1_000)
})

const access = (path) => pending(`access ${path}`, () => fsAccess(path))
const readFile = (path, ...args) =>
  pending(`readFile ${path}`, () => fsReadFile(path, ...args))
const writeFile = (path, ...args) =>
  pending(`evidence write ${path}`, () => fsWriteFile(path, ...args))
const rm = (path, options) => {
  if (timedOut()) {
    progress('private-fixture-retained', { path })
    return Promise.resolve()
  }
  return pending(`cleanup ${path}`, () => fsRm(path, options))
}
const writeJsonAtomic = (path, ...args) =>
  pending(`atomic JSON ${path}`, () => atomicWrite(path, ...args))
const writePortFile = (path, ...args) =>
  pending(`RPC port publication ${path}`, () => writePort(path, ...args))
const discoverPortFile = (path, ...args) =>
  pending(`RPC discovery ${path}`, () => discoverPort(path, ...args))
async function acquireRefreshFileLock(options) {
  const lease = await pending(`lease acquire ${options.path}`, () =>
    acquireLease({
      ...options,
      onStep: async (step) => {
        progress('lease-step', { step })
        await options.onStep?.(step)
      },
    }),
  )
  return (
    lease && {
      ...lease,
      assertOwned: () =>
        pending(`lease assertOwned ${options.path}`, () => lease.assertOwned()),
      release: () =>
        pending(`lease release ${options.path}`, () => lease.release()),
    }
  )
}
function openPiSlot(options) {
  const slot = piSlot(options)
  return {
    inspect: () =>
      pending(`Pi inspect ${options.authPath}`, () => slot.inspect()),
    enterVault: () =>
      pending(`Pi stash enter ${options.stashPath}`, () => slot.enterVault()),
    exitVault: () =>
      pending(`Pi stash exit ${options.stashPath}`, () => slot.exitVault()),
  }
}

assert.ok(
  process.env.LOCALAPPDATA,
  'Windows requires a per-user local application-data root',
)
assert.equal(process.platform, 'win32', 'this harness must run on real Windows')
const here = dirname(fileURLToPath(import.meta.url))
const evidence = resolve(
  'windows-private-files-evidence',
  `${process.release.name}-${process.versions.bun ?? process.version}-${process.arch}`,
)
try {
  await withWatchdog('harness evidence setup', 10_000, () =>
    pending('evidence directory mkdir', () =>
      mkdir(evidence, { recursive: true }),
    ),
  )
} catch (error) {
  setTimeout(() => process.exit(1), 1_000)
  throw error
}
const powershell = join(
  process.env.SystemRoot,
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe',
)
const timeout = 45_000
const arm64HelperWatchdog = timeout + 15_000
// The sharing test waits for the holder before starting the inspector. On
// ARM64 the holder alone took 29.7 s to signal readiness.
const arm64SharingWatchdog = 2 * timeout + 10_000
// Leave room for inspector startup and cleanup around its 60 s ARM64 child
// wait, then for fixture setup and independent ACL reads around the probe.
const arm64ProbeHelperTimeout = 90_000
const arm64ProbeWatchdog = arm64ProbeHelperTimeout + 30_000

function helper(script, request) {
  const credentialed =
    request.action === 'deny' || request.action === 'config-user'
  const helperTimeout =
    arm64 && credentialed ? arm64ProbeHelperTimeout : timeout
  // pwsh's module paths are incompatible with Windows PowerShell 5.1. Let the
  // child rebuild its own default module paths instead of inheriting pwsh's.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => key.toUpperCase() !== 'PSMODULEPATH',
    ),
  )
  const child = spawn(
    powershell,
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      join(here, script),
    ],
    { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env },
  )
  ownChild(child)
  let output = ''
  let errors = ''
  child.stdout.on('data', (bytes) => {
    output += bytes
    progress('powershell-stdout', {
      script,
      action: request.action,
      output: bytes.toString(),
    })
  })
  child.stderr.on('data', (bytes) => {
    errors += bytes
    progress('powershell-stderr', {
      script,
      action: request.action,
      output: bytes.toString(),
    })
  })
  child.stdin.end(JSON.stringify(request))
  const done = pending(
    `PowerShell ${script} ${request.action ?? 'hold'}`,
    () =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          child.kill()
          reject(new Error(`${script} timed out`))
        }, helperTimeout)
        child.on('error', (error) => {
          clearTimeout(timer)
          reject(error)
        })
        child.on('close', (code) => {
          clearTimeout(timer)
          code === 0
            ? resolve(output.trim())
            : reject(new Error(`${script} failed (${code}): ${errors}`))
        })
      }),
  )
  return { child, done }
}
async function inspect(paths, label) {
  const result = JSON.parse(
    await helper('inspect.ps1', { action: 'inspect', paths }).done,
  )
  assert.equal(result.filesystem, 'NTFS')
  for (const object of result.objects) {
    assert.equal(object.owner, result.sid)
    assert.ok(
      (object.control & 0x1004) === 0x1004,
      `protected present DACL: ${object.path}`,
    )
    assert.deepEqual(object.aces, [
      {
        type: 0,
        flags: object.directory ? 3 : 0,
        mask: 0x1f01ff,
        sid: result.sid,
      },
    ])
  }
  await writeFile(
    join(evidence, `${label}.json`),
    JSON.stringify(result, null, 2),
  )
}
async function privateRoot() {
  const root = join(
    process.env.LOCALAPPDATA,
    `common-auth-windows-${randomUUID()}`,
  )
  await pending(`private root create ${root}`, () =>
    createOwnerOnly(root, { kind: 'dir' }),
  )
  return root
}
async function createEvictionMarker(markerPath) {
  await pending(`eviction marker create ${markerPath}`, async () => {
    await createPrivateDirectoryExclusive(markerPath)
    await createPrivateBytes(
      join(markerPath, 'owner.json'),
      `${JSON.stringify({ ownerId: 'contender', createdAt: Date.now() })}\n`,
    )
  })
}
async function hold(path) {
  const releaseFile = `${path}.release-${randomUUID()}`
  const running = helper('hold.ps1', { path, releaseFile })
  let releasePromise = null
  const release = () => {
    releasePromise ??= writeFile(releaseFile, 'release')
    return releasePromise
  }
  const done = running.done.finally(() => rm(releaseFile, { force: true }))
  await pending(
    `wait for no-delete-sharing handle ${path}`,
    () =>
      new Promise((resolve, reject) => {
        let output = ''
        running.child.stdout.on('data', (bytes) => {
          output += bytes
          if (output.includes('ready')) resolve()
        })
        done.catch(reject)
      }),
  )
  return { child: running.child, done, release }
}

test('real admin config parent permits write read lock and RPC publication', {
  arm64Watchdog: arm64HelperWatchdog,
}, async () => {
  const dir = join(process.env.USERPROFILE, '.config', 'opencode')
  await mkdir(dir, { recursive: true })
  const before = JSON.parse(
    await helper('inspect.ps1', {
      action: 'inspect',
      paths: [dir, process.env.USERPROFILE],
    }).done,
  )
  assert.ok(
    before.objects[0].aces.some(
      (ace) => ace.sid === 'S-1-5-18' && ace.flags & 16,
    ),
  )
  const path = join(dir, `common-auth-${randomUUID()}.json`)
  let port
  try {
    await writeJsonAtomic(path, { realConfig: true })
    assert.deepEqual(JSON.parse(await readPrivateText(path)), {
      realConfig: true,
    })
    const lease = await acquireRefreshFileLock({
      path,
      name: 'config-proof',
      ttlMs: 30_000,
      renew: false,
    })
    assert.ok(lease)
    await lease.assertOwned()
    assert.equal(
      await acquireRefreshFileLock({
        path,
        name: 'config-proof',
        ttlMs: 30_000,
        renew: false,
      }),
      null,
    )
    await lease.release()
    port = await writePortFile(dir, {
      port: 34567,
      token: 'config-proof-token',
      pid: process.pid,
    })
    assert.equal(
      JSON.parse(await readPrivateText(port)).token,
      'config-proof-token',
    )
    await inspect([path, port], 'real-admin-config-files')
    const after = JSON.parse(
      await helper('inspect.ps1', {
        action: 'inspect',
        paths: [dir, process.env.USERPROFILE],
      }).done,
    )
    assert.deepEqual(
      after.objects,
      before.objects,
      'existing profile/config ACLs must not be tightened',
    )
    await writeFile(
      join(evidence, 'real-admin-config-parent.json'),
      JSON.stringify(after, null, 2),
    )
  } finally {
    await rm(path, { force: true })
    if (port) await rm(port, { force: true })
  }
})

test('real standard second user config supports inherited secret migration and all writers', {
  arm64Watchdog: arm64ProbeWatchdog,
}, async () => {
  const result = JSON.parse(
    await helper('inspect.ps1', {
      action: 'config-user',
      runtime: process.execPath,
    }).done,
  )
  assert.equal(result.standardUser, true)
  assert.equal(result.sid, process.env.COMMON_AUTH_PROBE_SID)
  for (const name of ['write', 'read', 'lock', 'migration', 'rpc'])
    assert.equal(result.checks[name], true)
  assert.equal(result.checks.runtime, process.versions.bun ?? process.version)
  assert.match(result.checks.dir, /\\\.config\\opencode$/i)
  assert.ok(
    result.before.aces.some((ace) => ace.flags & 16 && ace.sid === 'S-1-5-18'),
  )
  await writeFile(
    join(evidence, 'real-standard-config-migration.json'),
    JSON.stringify(result, null, 2),
  )
})

test('runner temp and Users Modify parents refuse with writable-by-others', {
  arm64Watchdog: arm64HelperWatchdog,
}, async () => {
  assert.ok(process.env.RUNNER_TEMP)
  const root = await privateRoot()
  try {
    await helper('inspect.ps1', { action: 'users-modify', path: root }).done
    for (const parent of [process.env.RUNNER_TEMP, root]) {
      const path = join(parent, `common-auth-refused-${randomUUID()}.json`)
      await assert.rejects(
        writeJsonAtomic(path, { secret: 'never written' }),
        (error) =>
          error instanceof PrivateFileError &&
          error.reason === 'writable-by-others',
      )
      await assert.rejects(access(path))
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('Administrators-owned inherited legacy file migrates in place without changing ownership', {
  arm64Watchdog: arm64HelperWatchdog,
}, async () => {
  const dir = join(process.env.USERPROFILE, '.config', 'opencode')
  await mkdir(dir, { recursive: true })
  const path = join(dir, `common-auth-admin-legacy-${randomUUID()}.json`)
  try {
    await helper('inspect.ps1', { action: 'admin-legacy', path }).done
    const before = JSON.parse(
      await helper('inspect.ps1', { action: 'inspect', paths: [path] }).done,
    )
    assert.equal(before.objects[0].owner, 'S-1-5-32-544')
    assert.equal(before.objects[0].control & 0x1000, 0)
    assert.ok(
      before.objects[0].aces.some(
        (ace) => ace.flags & 16 && ace.sid === 'S-1-5-18',
      ),
    )
    await verifyPrivate(path, 'file', true)
    assert.deepEqual(JSON.parse(await readPrivateText(path)), { legacy: true })
    const after = JSON.parse(
      await helper('inspect.ps1', { action: 'inspect', paths: [path] }).done,
    )
    assert.equal(after.objects[0].owner, before.objects[0].owner)
    assert.equal(after.objects[0].control & 0x1004, 0x1004)
    assert.deepEqual(after.objects[0].aces, [
      { type: 0, flags: 0, mask: 0x1f01ff, sid: after.sid },
    ])
    await writeFile(
      join(evidence, 'admin-owned-legacy-migration.json'),
      JSON.stringify({ before, after }, null, 2),
    )
  } finally {
    await rm(path, { force: true })
  }
})

test('real writers have independently inspected ACLs and deny a standard second user', {
  arm64Watchdog: arm64ProbeWatchdog,
}, async () => {
  const root = await privateRoot()
  let lease
  try {
    const atomic = join(root, 'state.json')
    await writeJsonAtomic(atomic, { secret: 'private fixture' })
    const port = await writePortFile(
      join(root, 'rpc'),
      { port: 12345, token: 'private bearer fixture', pid: process.pid },
      { secureDir: true },
    )
    const sidebarPath = join(root, 'sidebar', 'state.json')
    const sidebar = createSidebarFile({
      path: sidebarPath,
      defaultValue: {},
      normalize: (value) => value,
    })
    await pending('sidebar write', () =>
      sidebar.write({ active: 'private fixture' }),
    )
    assert.deepEqual(await pending('sidebar read', () => sidebar.read()), {
      active: 'private fixture',
    })
    const logPath = join(root, 'logs', 'private.log')
    const logger = createLoggerInstance({ file: logPath })
    logger.createLogger('qualification').info('ordered one')
    const firstFlush = logger.flushLogs()
    logger.createLogger('qualification').info('ordered two')
    await pending('ordered logger flush', () =>
      Promise.all([firstFlush, logger.flushLogs()]),
    )
    const log = await readFile(logPath, 'utf8')
    assert.ok(log.indexOf('ordered one') < log.indexOf('ordered two'))
    for (let batch = 0; batch < 50; batch++)
      for (let line = 0; line < 50; line++)
        logger.createLogger('qualification').info(`append ${batch} ${line}`)
    await pending('persistent logger append and close', () =>
      logger.flushLogs(),
    )
    const appendedLog = await readFile(logPath, 'utf8')
    assert.equal(appendedLog.split('\n').length - 1, 2502)
    await writeJsonAtomic(logPath, null, {
      serialize: () => `${appendedLog}${'x'.repeat(5 * 1024 * 1024)}`,
    })
    logger.createLogger('qualification').info('after rotation')
    await pending('verified logger rotation and close', () =>
      logger.flushLogs(),
    )
    assert.ok((await readFile(`${logPath}.1`, 'utf8')).startsWith(appendedLog))
    assert.ok((await readFile(logPath, 'utf8')).includes('after rotation'))
    const dumper = createDumper({ dir: join(root, 'dumps'), enabled: true })
    const dump = await pending('dump artifacts', () =>
      dumper.dump({
        channel: 'qualification',
        session: 'private',
        bodyText: '{"prompt":"private prompt fixture"}',
      }),
    )
    assert.ok(dump)
    const response = await pending('dump response', () =>
      dumper.dumpResponse(dump, {
        status: 200,
        fields: { private: 'fixture' },
      }),
    )
    assert.ok(response)
    const authPath = join(root, 'pi', 'auth.json')
    const stashPath = join(root, 'stash', 'pi.json')
    await writeJsonAtomic(authPath, {
      anthropic: { type: 'api_key', key: 'private pi fixture' },
    })
    const slot = openPiSlot({
      authPath,
      stashPath,
      provider: 'anthropic',
      placeholderKey: 'vault-managed',
      privateParents: true,
    })
    await slot.enterVault()
    // Entering the vault discards Pi's own login and keeps no copy of it.
    assert.deepEqual(await slot.inspect(), { slot: 'placeholder' })
    await assert.rejects(access(stashPath))
    let finishRenewal
    const renewed = new Promise((resolve) => {
      finishRenewal = resolve
    })
    let markerInspected = false
    let initialExpiry
    lease = await acquireRefreshFileLock({
      path: atomic,
      name: 'qualification',
      ttlMs: 30_000,
      renew: true,
      renewIntervalMs: 20,
      onStep: async (step) => {
        if (step === 'renewal-owner-confirmed' && initialExpiry === undefined) {
          initialExpiry = JSON.parse(
            await readFile(`${atomic}.qualification.lock`, 'utf8'),
          ).expiresAt
        }
        if (step === 'renewal-finished') finishRenewal()
        if (step === 'eviction-marker-acquired' && !markerInspected) {
          markerInspected = true
          const marker = `${atomic}.qualification.lock.evicting`
          await inspect([marker, join(marker, 'owner.json')], 'lease-marker')
        }
      },
    })
    assert.ok(lease)
    assert.equal(
      await acquireRefreshFileLock({
        path: atomic,
        name: 'qualification',
        ttlMs: 30_000,
      }),
      null,
    )
    await lease.assertOwned()
    const leasePath = `${atomic}.qualification.lock`
    await pending(
      'wait for first lease renewal-finished callback',
      () => renewed,
    )
    await lease.assertOwned()
    assert.ok(
      JSON.parse(await readFile(leasePath, 'utf8')).expiresAt > initialExpiry,
    )
    await lease.release()
    await lease.release()
    lease = await acquireRefreshFileLock({
      path: atomic,
      name: 'qualification',
      ttlMs: 30_000,
    })
    assert.ok(lease)
    const files = [
      atomic,
      port,
      sidebarPath,
      logPath,
      `${logPath}.1`,
      ...Object.values(dump.files),
      response,
      authPath,
      leasePath,
    ]
    const directories = [root, ...new Set(files.map(dirname))]
    await inspect([...new Set([...directories, ...files])], 'writers')
    const denial = JSON.parse(
      await helper('inspect.ps1', {
        action: 'deny',
        directory: root,
        paths: files,
      }).done,
    )
    assert.equal(denial.publicRead, true)
    assert.equal(denial.standardUser, true)
    assert.equal(denial.directoryDenied, true)
    assert.equal(denial.filesDenied, true)
    assert.equal(denial.fileCount, files.length)
    await writeFile(
      join(evidence, 'second-user.json'),
      JSON.stringify(denial, null, 2),
    )
    await lease.release()
    await lease.release()
    lease = undefined
    await assert.rejects(access(leasePath))
    await assert.rejects(access(`${leasePath}.evicting`))
    // Leaving the vault removes the placeholder and restores nothing.
    assert.equal(await slot.exitVault(), 'cleared')
    await assert.rejects(access(stashPath))
    assert.equal(
      JSON.parse(await readFile(authPath, 'utf8')).anthropic,
      undefined,
    )
  } finally {
    if (!timedOut()) await lease?.release()
    await rm(root, { recursive: true, force: true })
  }
})

test('sharing violation released within retry budget publishes complete replacement', {
  arm64Watchdog: arm64SharingWatchdog,
}, async () => {
  const root = await privateRoot()
  try {
    const path = join(root, 'replace.json')
    await writeJsonAtomic(path, { old: true })
    const held = await hold(path)
    let attempts = 0
    let missing = 0
    const observations = []
    const monitor = setInterval(() => {
      observations.push(
        access(path).catch(() => {
          missing++
        }),
      )
    }, 1)
    try {
      await writeJsonAtomic(
        path,
        { new: true },
        {
          beforeRename: async () => {
            // Reaching the second attempt proves the first rename was refused by the held handle.
            if (++attempts === 2) await held.release()
          },
        },
      )
    } finally {
      clearInterval(monitor)
      await held.release()
      await held.done
      await Promise.all(observations)
    }
    assert.equal(missing, 0, 'destination was never unlinked')
    assert.ok(attempts >= 2, 'a held first rename was retried')
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { new: true })
    await inspect([root, path], 'sharing-replaced')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('sharing violation beyond retry budget keeps the complete old destination', {
  arm64Watchdog: arm64HelperWatchdog,
}, async () => {
  const root = await privateRoot()
  try {
    const path = join(root, 'replace.json')
    await writeJsonAtomic(path, { old: true })
    const before = await readFile(path)
    const held = await hold(path)
    let failure
    try {
      await assert.rejects(writeJsonAtomic(path, { new: true }), (error) => {
        failure = error
        return (
          error instanceof PrivateFileError &&
          !error.published &&
          error.stage === 'rename'
        )
      })
      assert.deepEqual(await readFile(path), before)
      await writeFile(
        join(evidence, 'sharing-refusal.json'),
        JSON.stringify(
          {
            stage: failure.stage,
            code: failure.code,
            win32Code: failure.win32Code,
            attempts: failure.attempts,
            elapsedMs: failure.elapsedMs,
            published: failure.published,
          },
          null,
          2,
        ),
      )
    } finally {
      // Release only after the rejection and old-byte assertions, not after an arbitrary delay.
      await held.release()
      await held.done
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('unsafe private parent refuses before any secret file is written', {
  arm64Watchdog: arm64HelperWatchdog,
}, async () => {
  const root = await privateRoot()
  try {
    await helper('inspect.ps1', { action: 'grant', path: root }).done
    const path = join(root, 'must-not-exist.json')
    await assert.rejects(
      writeJsonAtomic(path, { secret: 'never write this' }),
      (error) => error instanceof PrivateFileError && !error.published,
    )
    await assert.rejects(access(path))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('foreign grant on a port token is a typed refusal not discovery fallback', {
  arm64Watchdog: arm64HelperWatchdog,
}, async () => {
  const root = await privateRoot()
  try {
    const path = await writePortFile(root, {
      port: 12345,
      pid: process.pid,
      token: 'never disclose this',
    })
    await helper('inspect.ps1', { action: 'grant', path }).done
    await assert.rejects(
      discoverPortFile(root, process.pid),
      (error) =>
        error instanceof PrivateFileError &&
        error.stage === 'read' &&
        !error.message.includes('never disclose this'),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('dedicated sidebar migration repairs owned objects without rewriting siblings', {
  arm64Watchdog: arm64ProbeWatchdog,
}, async () => {
  const root = await privateRoot()
  try {
    const parent = join(root, 'sidebar')
    const path = join(parent, 'state.json')
    const sibling = join(parent, 'unrelated.json')
    await writeJsonAtomic(path, { retained: 'private migration fixture' })
    await writeJsonAtomic(sibling, { unrelated: true })
    for (const fixture of [path, sibling])
      await helper('inspect.ps1', { action: 'grant', path: fixture }).done
    const before = JSON.parse(
      await helper('inspect.ps1', {
        action: 'inspect',
        paths: [parent, path, sibling],
      }).done,
    )
    for (const fixture of before.objects.slice(1))
      assert.ok(
        fixture.aces.some((ace) => ace.sid === 'S-1-1-0'),
        'foreign-grant fixture really exists',
      )
    const sidebar = createSidebarFile({
      path,
      defaultValue: {},
      normalize: (value) => value,
      secureDir: true,
    })
    await pending('sidebar permission migration and update', () =>
      sidebar.update((current) => ({ ...current, migrated: true })),
    )
    assert.deepEqual(await pending('sidebar read', () => sidebar.read()), {
      retained: 'private migration fixture',
      migrated: true,
    })
    await inspect([root, parent, path], 'migration')
    const after = JSON.parse(
      await helper('inspect.ps1', { action: 'inspect', paths: [sibling] }).done,
    )
    assert.deepEqual(
      after.objects[0].aces,
      before.objects[2].aces,
      'migration must not rewrite an existing sibling',
    )
    const denial = JSON.parse(
      await helper('inspect.ps1', {
        action: 'deny',
        directory: parent,
        paths: [path],
      }).done,
    )
    assert.equal(denial.publicRead, true)
    assert.equal(denial.filesDenied, true)
    await writeFile(
      join(evidence, 'migration-second-user.json'),
      JSON.stringify(denial, null, 2),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('native absence and exclusive collision retain precise adapter codes', {
  timeout,
}, async () => {
  const { readPrivateText } = await import('../../dist/fs/private-files.js')
  const root = await privateRoot()
  try {
    const path = join(root, 'state.json')
    await assert.rejects(
      pending('native missing-file read', () => readPrivateText(path)),
      (error) =>
        error instanceof PrivateFileError &&
        error.code === 'ENOENT' &&
        [2, 3].includes(error.win32Code),
    )
    await writeJsonAtomic(path, { old: true })
    const stage = `${path}.collision.tmp`
    await writeJsonAtomic(stage, { collision: true })
    await assert.rejects(
      writeJsonAtomic(path, { new: true }, { stageName: () => 'collision' }),
      (error) =>
        error instanceof PrivateFileError &&
        error.code === 'EEXIST' &&
        [80, 183].includes(error.win32Code) &&
        !error.published,
    )
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { old: true })
    assert.deepEqual(JSON.parse(await readFile(stage, 'utf8')), {
      collision: true,
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('lease contender acquires a lock its holder releases mid-contention', {
  timeout,
}, async () => {
  const root = await privateRoot()
  try {
    const path = join(root, 'state.json')
    const lockPath = `${path}.vanish.lock`
    // Two rounds. In the first the holder releases at the contender's owner
    // read right after its exclusive create fails; in the second, at the
    // contender's first live-or-stale read. Either way the real native read
    // finds no lock file, which means the lock is free.
    for (const releaseAt of [
      'lease-contention-read-ready',
      'lock-read-ready',
    ]) {
      const holder = await acquireRefreshFileLock({
        path,
        name: 'vanish',
        ttlMs: 30_000,
        renew: false,
      })
      assert.ok(holder)
      const steps = []
      let released = false
      const contender = await acquireRefreshFileLock({
        path,
        name: 'vanish',
        ttlMs: 30_000,
        renew: false,
        onStep: async (step) => {
          steps.push(step)
          if (step === releaseAt && !released) {
            released = true
            await holder.release()
          }
        },
      })
      assert.ok(contender, `contender acquires after release at ${releaseAt}`)
      assert.equal(released, true)
      if (releaseAt === 'lock-read-ready')
        assert.ok(steps.includes('lock-missing'))
      else assert.ok(!steps.includes('lock-read-ready'))
      assert.equal(
        JSON.parse(await readPrivateText(lockPath)).ownerId,
        contender.ownerId,
      )
      await contender.assertOwned()
      await contender.release()
      await assert.rejects(access(lockPath))
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('lease release rechecks access-denied owner reads while the marker holder deletes it', {
  timeout,
}, async () => {
  const root = await privateRoot()
  try {
    for (const stage of ['read', 'verify']) {
      await deletingMarkerFixture({
        root,
        api: privateFilesApi,
        privateFiles,
        acquireRefreshFileLock,
        stage,
      })
    }
  } finally {
    privateFiles.setPrivateFilesBackendForTest()
    await rm(root, { recursive: true, force: true })
  }
})

test('lease release retries access-denied marker creates while the holder deletes it', {
  timeout,
}, async () => {
  const root = await privateRoot()
  try {
    await deletingMarkerFixture({
      root,
      api: privateFilesApi,
      privateFiles,
      acquireRefreshFileLock,
      stage: 'directory-create',
    })
  } finally {
    privateFiles.setPrivateFilesBackendForTest()
    await rm(root, { recursive: true, force: true })
  }
})

test('acquisition retries access-denied lock creates while the holder releases', {
  timeout,
}, async () => {
  const root = await privateRoot()
  try {
    for (const outer of [undefined, withLock]) {
      await deletingLockCreateFixture({
        root,
        api: privateFilesApi,
        privateFiles,
        acquireRefreshFileLock,
        withLock: outer,
      })
    }
  } finally {
    privateFiles.setPrivateFilesBackendForTest()
    await rm(root, { recursive: true, force: true })
  }
})

test('lease release refuses persistent code 5 on a wrong-ACL marker owner without stale eviction', {
  arm64Watchdog: arm64HelperWatchdog,
}, async () => {
  const root = await privateRoot()
  const path = join(root, 'state.json')
  const lockPath = `${path}.denied-marker.lock`
  const markerPath = `${lockPath}.evicting`
  const ownerPath = join(markerPath, 'owner.json')
  let lease
  try {
    lease = await acquireRefreshFileLock({
      path,
      name: 'denied-marker',
      ttlMs: 30_000,
    })
    assert.ok(lease)
    const lockBytes = await readPrivateText(lockPath)
    await createEvictionMarker(markerPath)
    await helper('inspect.ps1', {
      action: 'owner-read-deny',
      path: ownerPath,
    }).done
    const old = new Date(Date.now() - 60_000)
    await utimes(markerPath, old, old)
    const started = performance.now()
    await assert.rejects(lease.release(), (error) => {
      assert.ok(error instanceof PrivateFileError)
      assert.equal(error.path, ownerPath)
      assert.equal(error.stage, 'verify')
      assert.equal(error.reason, 'io-error')
      assert.equal(error.win32Code, 5)
      return true
    })
    assert.ok(performance.now() - started >= 6_000)
    assert.equal(await readPrivateText(lockPath), lockBytes)
    await access(markerPath)
    await access(ownerPath)
  } finally {
    await rm(markerPath, { recursive: true, force: true })
    await lease?.release()
    await assert.rejects(access(lockPath), { code: 'ENOENT' })
    await rm(root, { recursive: true, force: true })
  }
})

test('lease release waits for a fresh eviction marker held for 300 ms', {
  timeout,
}, async () => {
  const root = await privateRoot()
  try {
    const path = join(root, 'state.json')
    const lockPath = `${path}.fresh-marker.lock`
    const markerPath = `${lockPath}.evicting`
    const lease = await acquireRefreshFileLock({
      path,
      name: 'fresh-marker',
      ttlMs: 30_000,
    })
    assert.ok(lease)
    await createEvictionMarker(markerPath)
    const markerReleased = (async () => {
      await new Promise((resolve) => setTimeout(resolve, 300))
      await rm(markerPath, { recursive: true, force: true })
    })()
    try {
      await lease.release()
      await assert.rejects(access(lockPath), { code: 'ENOENT' })
      await assert.rejects(access(markerPath), { code: 'ENOENT' })
    } finally {
      await markerReleased
      await lease.release()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('lease release times out safely when an eviction marker stays fresh', {
  timeout,
}, async () => {
  const root = await privateRoot()
  try {
    const path = join(root, 'state.json')
    const lockPath = `${path}.busy-marker.lock`
    const markerPath = `${lockPath}.evicting`
    const lease = await acquireRefreshFileLock({
      path,
      name: 'busy-marker',
      ttlMs: 30_000,
    })
    assert.ok(lease)
    await createEvictionMarker(markerPath)
    // A future mtime keeps the marker fresh throughout the release deadline,
    // without a refresh timer that could miss a tick on a slow Windows runner.
    const future = new Date(Date.now() + 60_000)
    await pending('keep eviction marker fresh', () =>
      utimes(markerPath, future, future),
    )
    try {
      const started = performance.now()
      await assert.rejects(lease.release(), (error) => {
        assert.ok(error instanceof PrivateFileError)
        assert.equal(error.path, lockPath)
        assert.equal(error.stage, 'release-not-confirmed')
        assert.equal(error.code, 'ETIMEDOUT')
        return true
      })
      const elapsed = performance.now() - started
      assert.ok(
        elapsed >= 6_000,
        `release waited its full deadline: ${elapsed}`,
      )
      assert.equal(
        JSON.parse(await readPrivateText(lockPath)).ownerId,
        lease.ownerId,
      )
      await access(markerPath)
    } finally {
      await rm(markerPath, { recursive: true, force: true })
      await lease.release()
    }
    await assert.rejects(access(lockPath), { code: 'ENOENT' })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('paths past 260 characters keep leases and atomic writes working', {
  timeout,
}, async () => {
  const root = await privateRoot()
  try {
    // Nested folders under the private root push the lock's eviction-marker
    // owner file past Windows' 260-character MAX_PATH (aimed past 300),
    // proving long store paths still acquire, verify and release leases.
    const segment = 'long-path-segment'
    let dir = root
    for (let depth = 0; ; depth++) {
      const markerOwner = join(
        dir,
        'store.json.long-path.lock.evicting',
        'owner.json',
      )
      if (markerOwner.length > 300) break
      assert.ok(
        depth < 40,
        `deep directory chain stays bounded: ${markerOwner}`,
      )
      dir = join(dir, segment)
      await pending(`deep directory create ${dir}`, () =>
        createPrivateDirectoryExclusive(dir),
      )
    }
    const store = join(dir, 'store.json')
    const lockPath = `${store}.long-path.lock`
    const markerOwner = join(`${lockPath}.evicting`, 'owner.json')
    assert.ok(
      markerOwner.length > 300,
      `eviction-marker owner path passes 300 characters (got ${markerOwner.length})`,
    )
    const deep = join(dir, `atomic-${randomUUID()}.json`)
    assert.ok(
      deep.length > 300,
      `atomic file path passes 300 characters (got ${deep.length})`,
    )
    await writeJsonAtomic(deep, { deep: true })
    assert.deepEqual(JSON.parse(await readPrivateText(deep)), {
      deep: true,
    })
    const lease = await acquireRefreshFileLock({
      path: store,
      name: 'long-path',
      ttlMs: 30_000,
      renew: false,
    })
    assert.ok(lease)
    await lease.assertOwned()
    await lease.release()
    await assert.rejects(access(lockPath))
    await assert.rejects(access(`${lockPath}.evicting`))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
