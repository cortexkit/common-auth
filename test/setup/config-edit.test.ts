import { afterEach, describe, expect, test } from 'bun:test'
import {
  lstat,
  readdir,
  readFile,
  readlink,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'jsonc-parser'
import {
  planOpenCodeRegistration,
  registerOpenCode,
  runSetup,
  updatePluginConfig,
} from '../../src/setup/index.js'
import { fakeIO, plugin, setupTestRoot, terminal } from './helpers.js'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  )
})

async function profile() {
  const root = await setupTestRoot('common-auth-setup-config-edit-')
  roots.push(root)
  return root
}

const packageName = 'test-auth'
const version = '1.2.3'
const entry = `${packageName}@${version}`

function setupPlugin(root: string) {
  const p = plugin(root)
  return { ...p, packages: { ...p.packages, opencode: packageName }, version }
}

function memoryProfile(root: string) {
  const io = fakeIO()
  return {
    ...io,
    home: root,
    cwd: root,
    env: { PATH: '', OPENCODE_CONFIG_DIR: root },
  }
}

describe('setup config edit preservation', () => {
  test('keeps tuple options when generation 2 moves the entry to plugins', async () => {
    const root = await profile()
    const io = memoryProfile(root)
    const options = '{\r\n\t\t/* why */ "enabled" : true,\r\n\t}'
    io.files.set(
      join(root, 'opencode.jsonc'),
      `{"plugin":[["test-auth@1.0.0",${options}]]}`,
    )
    const [write] = planOpenCodeRegistration(setupPlugin(root), '2', io)
    expect(parse(write!.content).plugins).toEqual([[entry, { enabled: true }]])
    expect(parse(write!.content).plugin).toEqual([])
    expect(write!.content).toContain(`["${entry}",${options}]`)
  })

  test('keeps a comment inside a tuple options object on version update', () => {
    const text =
      '{"plugin":[["test-auth@1.0.0", { /* why */ "enabled" : true }]]}'
    const result = updatePluginConfig(text, 'plugin', packageName, version)
    expect(parse(result).plugin).toEqual([[entry, { enabled: true }]])
    expect(result).toBe(text.replace('test-auth@1.0.0', entry))
  })

  test('refuses duplicate plugin keys, naming the file and leaving it untouched', async () => {
    const root = await profile()
    const file = join(root, 'opencode.jsonc')
    const text = '{"plugin":["other@1"],"plugin":[]}'
    await writeFile(file, text)
    expect(() =>
      planOpenCodeRegistration(setupPlugin(root), '2', {
        home: root,
        env: { OPENCODE_CONFIG_DIR: root },
      }),
    ).toThrow(`OpenCode config ${file} has duplicate "plugin" keys`)
    expect(await readFile(file, 'utf8')).toBe(text)
  })

  test('keeps the existing list when JSON and JSONC settings coexist', async () => {
    const root = await profile()
    const io = memoryProfile(root)
    io.files.set(join(root, 'opencode.json'), '{"plugin":["other@1"]}')
    io.files.set(join(root, 'opencode.jsonc'), '{"theme":"x"}')
    const [write] = planOpenCodeRegistration(setupPlugin(root), '1', io)
    expect(write).toMatchObject({
      path: join(root, 'opencode.json'),
      changed: true,
    })
    expect(parse(write!.content).plugin).toEqual(['other@1', entry])
  })

  test('refuses OpenCode 1 lists in both config files without editing either', async () => {
    const root = await profile()
    const json = join(root, 'opencode.json')
    const jsonc = join(root, 'opencode.jsonc')
    await writeFile(json, '{"plugin":["other@1"]}')
    await writeFile(jsonc, '{"plugin":[]}')

    expect(() =>
      planOpenCodeRegistration(setupPlugin(root), '1', {
        home: root,
        env: { OPENCODE_CONFIG_DIR: root },
      }),
    ).toThrow(
      `OpenCode configs ${json} and ${jsonc} both contain a "plugin" list`,
    )
    expect(await readFile(json, 'utf8')).toBe('{"plugin":["other@1"]}')
    expect(await readFile(jsonc, 'utf8')).toBe('{"plugin":[]}')
  })

  test.skipIf(process.platform === 'win32')(
    'keeps the settings symlink and updates its target',
    async () => {
      const root = await profile()
      const file = join(root, 'opencode.jsonc')
      const targetFolder = await profile()
      const target = join(targetFolder, 'settings.jsonc')
      await writeFile(target, '{"plugins":["other@1"]}')
      await symlink(target, file)

      await registerOpenCode(
        planOpenCodeRegistration(setupPlugin(root), '2', {
          home: root,
          env: { OPENCODE_CONFIG_DIR: root },
        }),
        async () => {
          expect(await readFile(target, 'utf8')).toBe('{"plugins":["other@1"]}')
          expect(await readdir(root)).toEqual(['opencode.jsonc'])
          expect((await readdir(targetFolder)).sort()).toEqual([
            expect.stringMatching(/^\.settings\.jsonc\..+\.tmp$/),
            'settings.jsonc',
          ])
        },
      )

      expect({
        isSymlink: (await lstat(file)).isSymbolicLink(),
        targetList: parse(await readFile(target, 'utf8')).plugins,
      }).toEqual({
        isSymlink: true,
        targetList: expect.arrayContaining(['other@1', entry]),
      })
    },
  )

  test.skipIf(process.platform === 'win32')(
    'refuses a symlink loop without replacing either link',
    async () => {
      const root = await profile()
      const file = join(root, 'opencode.jsonc')
      const target = join(root, 'settings.jsonc')
      await symlink('settings.jsonc', file)
      await symlink('opencode.jsonc', target)
      await expect(
        registerOpenCode(
          planOpenCodeRegistration(setupPlugin(root), '2', {
            home: root,
            env: { OPENCODE_CONFIG_DIR: root },
          }),
        ),
      ).rejects.toThrow(`Unable to resolve host config ${file}.`)
      expect(await readlink(file)).toBe('settings.jsonc')
      expect(await readlink(target)).toBe('opencode.jsonc')
      expect((await readdir(root)).sort()).toEqual([
        'opencode.jsonc',
        'settings.jsonc',
      ])
    },
  )

  test('keeps a list edit made during beforeRegister', async () => {
    const root = await profile()
    const file = join(root, 'opencode.jsonc')
    await writeFile(file, '{"plugin":["other@1"]}')
    const p = setupPlugin(root)
    p.beforeRegister = async () => {
      await writeFile(file, '{"plugin":["other@1","third@1"]}')
    }

    await runSetup(p, ['--yes', '--no-claustrum', '--opencode=1'], {
      home: root,
      cwd: root,
      env: { PATH: '', OPENCODE_CONFIG_DIR: root, XDG_STATE_HOME: root },
      fence: fakeIO().fence,
      terminal: terminal(),
    })

    expect(parse(await readFile(file, 'utf8')).plugin).toEqual([
      'other@1',
      'third@1',
      entry,
    ])
  })

  test.each(['edited', 'created'] as const)(
    'keeps an OpenCode config %s while checking host processes before rename',
    async (change) => {
      const root = await profile()
      const file = join(root, 'opencode.jsonc')
      if (change === 'edited') await writeFile(file, '{"model":"test/old"}')
      const checkEntered = Promise.withResolvers<void>()
      const releaseCheck = Promise.withResolvers<void>()
      const setup = runSetup(
        setupPlugin(root),
        ['--yes', '--no-claustrum', '--opencode=2'],
        {
          home: root,
          cwd: root,
          env: { PATH: '', OPENCODE_CONFIG_DIR: root, XDG_STATE_HOME: root },
          fence: {
            async listRunningHosts() {
              if ((await readdir(root)).some((name) => name.endsWith('.tmp'))) {
                checkEntered.resolve()
                await releaseCheck.promise
              }
              return []
            },
          },
          terminal: terminal(),
        },
      )
      try {
        expect(
          await Promise.race([checkEntered.promise, setup]),
        ).toBeUndefined()
        await writeFile(file, '{"model":"test/new"}')
      } finally {
        releaseCheck.resolve()
        await setup
      }
      expect(parse(await readFile(file, 'utf8'))).toMatchObject({
        model: 'test/new',
        plugins: [entry],
      })
      expect(
        (await readdir(root)).filter((name) => name.endsWith('.tmp')),
      ).toEqual([])
    },
  )

  test('refuses registration after a second save and leaves the last save intact', async () => {
    const root = await profile()
    const file = join(root, 'opencode.jsonc')
    await writeFile(file, '{"model":"test/old"}')
    const saves = ['{"model":"test/new"}', '{"model":"test/newer"}'] as const
    let checks = 0
    await expect(
      registerOpenCode(
        planOpenCodeRegistration(setupPlugin(root), '2', {
          home: root,
          env: { OPENCODE_CONFIG_DIR: root },
        }),
        async () => {
          const save = saves[checks++]
          if (save !== undefined) await writeFile(file, save)
        },
      ),
    ).rejects.toThrow(
      `OpenCode config ${file} changed during setup. Run setup again.`,
    )
    expect(checks).toBe(2)
    expect(await readFile(file, 'utf8')).toBe(saves[1])
    expect(await readdir(root)).toEqual(['opencode.jsonc'])
  })

  test('refuses invalid config saved during beforeRegister before writing either config', async () => {
    const root = await profile()
    const file = join(root, 'opencode.jsonc')
    const tui = join(root, 'tui.jsonc')
    await writeFile(file, '{"plugin":["other@1"]}')
    await writeFile(tui, '{"plugin":["tui-other@1"]}')
    const p = setupPlugin(root)
    const malformed = '{"plugin":['
    p.beforeRegister = async () => {
      await writeFile(file, malformed)
    }

    await expect(
      runSetup(p, ['--yes', '--no-claustrum', '--opencode=1'], {
        home: root,
        cwd: root,
        env: { PATH: '', OPENCODE_CONFIG_DIR: root, XDG_STATE_HOME: root },
        fence: fakeIO().fence,
        terminal: terminal(),
      }),
    ).rejects.toThrow(`Invalid OpenCode config ${file}. Fix the file`)
    expect(await readFile(file, 'utf8')).toBe(malformed)
    expect(await readFile(tui, 'utf8')).toBe('{"plugin":["tui-other@1"]}')
  })
})
