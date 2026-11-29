import { expect, test } from 'bun:test'
import {
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildTui } from '@cortexkit/common-auth/tui-build'
import { makeRepoScratchDir } from '../fixtures/scratch.js'

async function withLocalImports(
  entryCode: string,
  dependencies: Record<string, string>,
  check: (
    build: () => ReturnType<typeof buildTui>,
    destination: string,
  ) => Promise<void>,
  entryName = 'entry.js',
) {
  const root = await makeRepoScratchDir()
  try {
    const entry = join(root, entryName)
    const destination = join(root, 'out')
    await writeFile(entry, entryCode)
    for (const [name, code] of Object.entries(dependencies)) {
      const path = join(root, name)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, code)
    }
    await check(
      () => buildTui(entry, 'raw', destination, { inline: [] }),
      destination,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('copies the dependency when the imported binding is named from', async () => {
  await withLocalImports(
    "import { from } from './dep.js'; export default from",
    { 'dep.js': 'export const from = 1' },
    async (build, destination) => {
      await build()
      expect(await readdir(destination)).toContain('dep.js')
      const entry = await readFile(join(destination, 'entry.js'), 'utf8')
      expect(entry).toMatch(/\bfrom\s+["']\.\/dep\.js["']/)
    },
  )
})

test('reports both sources when same-stem TypeScript and JavaScript modules claim one output', async () => {
  await withLocalImports(
    "import { tsValue } from './util.ts'; import { jsValue } from './util.js'; export default [tsValue, jsValue]",
    {
      'util.ts': 'export const tsValue = 1',
      'util.js': 'export const jsValue = 2',
    },
    async (build, destination) => {
      const root = await realpath(dirname(destination))
      await expect(build()).rejects.toThrow(
        `Output module name util.js is claimed by both ${join(root, 'util.ts')} and ${join(root, 'util.js')}`,
      )
      expect(await readFile(join(destination, 'util.js'), 'utf8')).toContain(
        'tsValue',
      )
    },
  )
})

test('rejects an entry that would overwrite the copied selector', async () => {
  await withLocalImports(
    'export default 1',
    {},
    async (build, destination) => {
      const selector = fileURLToPath(
        import.meta.resolve('@cortexkit/common-auth/tui'),
      )
      const root = await realpath(dirname(destination))
      await expect(build()).rejects.toThrow(
        `Output module name selector.js is claimed by both ${selector} and ${join(root, 'selector.ts')}`,
      )
    },
    'selector.ts',
  )
})

test('mirrors directories so the same stem in different folders is not a clash', async () => {
  await withLocalImports(
    "export { left, right } from './left/util'",
    {
      'left/util.ts':
        "export const left = 'left'; export { right } from '../right/util'",
      'right/util.js': "export const right = 'right'",
    },
    async (build, destination) => {
      const result = await build()
      expect(result.emitted.sort()).toEqual([
        'entry.js',
        'left/util.js',
        'right/util.js',
        'selector.js',
      ])
      const entry = import(pathToFileURL(join(destination, 'entry.js')).href)
      await expect(entry).resolves.toMatchObject({
        left: 'left',
        right: 'right',
      })
    },
  )
})

test('loads a JSON dependency or rejects JSON imports with a clear error', async () => {
  await withLocalImports(
    "import settings from './settings.json' with { type: 'json' }; export default settings",
    { 'settings.json': '{"enabled":true}' },
    async (build, destination) => {
      try {
        await build()
      } catch (error) {
        expect(String(error)).toMatch(/\bjson\b/i)
        expect(String(error)).toMatch(
          /unsupported|not supported|cannot import|not allowed/i,
        )
        return
      }
      const entry = import(pathToFileURL(join(destination, 'entry.js')).href)
      await expect(entry).resolves.toMatchObject({ default: { enabled: true } })
    },
  )
})

test('resolves an extensionless directory import to its index module', async () => {
  await withLocalImports(
    "export { value } from './widgets'",
    { 'widgets/index.ts': 'export const value = 3' },
    async (build, destination) => {
      await expect(build()).resolves.toBeDefined()
      const entry = import(pathToFileURL(join(destination, 'entry.js')).href)
      await expect(entry).resolves.toMatchObject({ value: 3 })
    },
  )
})

test('keeps the relative prefix when importing a dotfile', async () => {
  await withLocalImports(
    "export { theme } from './.theme.js'",
    { '.theme.js': 'export const theme = "dark"' },
    async (build, destination) => {
      await build()
      const entry = await readFile(join(destination, 'entry.js'), 'utf8')
      expect(entry).toMatch(/\bfrom\s+["']\.\/\.theme\.js["']/)
    },
  )
})

test('ignores import-shaped text in a regex after an if condition', async () => {
  await withLocalImports(
    "if (true) /import(variable)/.test(''); export default 1;",
    {},
    async (build) => {
      await expect(build()).resolves.toBeDefined()
    },
  )
})

test('distinguishes a regex after a nested condition from division after a method call', async () => {
  await withLocalImports(
    `if (Boolean(true)) /* condition is over */ /import(variable)/.test('');
     const obj = { if: () => 4 };
     export const divide = async () => obj.if() / (await import('./dep.js')).value;`,
    { 'dep.js': 'export const value = 2' },
    async (build, destination) => {
      await build()
      const entry = await import(
        pathToFileURL(join(destination, 'entry.js')).href
      )
      expect(await entry.divide()).toBe(2)
    },
  )
})
