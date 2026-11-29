import { rename } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { domainToUnicode } from 'node:url'
import {
  applyEdits,
  createScanner,
  findNodeAtLocation,
  getNodeValue,
  modify,
  type Node,
  type ParseError,
  parseTree,
} from 'jsonc-parser'

import { SetupCommandError } from './command-error.js'
import { defaultCommandRunner, runResolvedCommand } from './command-runner.js'
import { writeHostConfigAtomic } from './config-write.js'
import { defaultSetupFileSystem } from './detect.js'
import { setupPaths } from './paths.js'
import { SetupProcessGuard } from './process-guard.js'
import type {
  OpenCodeGeneration,
  SetupFileSystem,
  SetupIO,
  SetupPlugin,
} from './types.js'

export interface PlannedWrite {
  path: string
  content: string
  changed: boolean
  existingLocalEntries?: string[]
  existingNpmEntries?: string[]
}

const openCodePlanSources = new WeakMap<
  PlannedWrite,
  { bytes: Buffer | null; replan: () => PlannedWrite }
>()

function specifierOf(value: unknown): string | null {
  const entry =
    typeof value === 'string'
      ? value
      : Array.isArray(value)
        ? value[0]
        : value &&
            typeof value === 'object' &&
            'package' in value &&
            Object.hasOwn(value, 'package')
          ? value.package
          : null
  return typeof entry === 'string' ? entry : null
}

function packageOf(value: unknown): string | null {
  const entry = specifierOf(value)
  if (entry === null) return null
  const at = entry.indexOf('@', entry.startsWith('@') ? 1 : 0)
  return at < 0 ? entry : entry.slice(0, at)
}

function localFileURL(entry: string, windows: boolean): string {
  const url = new URL(entry)
  if (/%2f/i.test(url.pathname) || (windows && /%5c/i.test(url.pathname)))
    throw new Error('Encoded path separators are not valid in a file URL.')
  const decoded = decodeURIComponent(url.pathname)
  if (!windows) {
    if (url.hostname) throw new Error('A POSIX file URL must be local.')
    return decoded
  }
  const pathname = decoded.replaceAll('/', '\\')
  if (url.hostname) return `\\\\${domainToUnicode(url.hostname)}${pathname}`
  if (!/^\\[a-z]:/i.test(pathname))
    throw new Error('A Windows file URL must have an absolute drive path.')
  return pathname.slice(1)
}

function localPackageOf(
  entry: string,
  configFile: string,
  io: SetupIO,
): string | null {
  const { path, platform } = setupPaths(io)
  try {
    // Relative paths use the declaring config's directory, not setup's working directory:
    // https://github.com/anomalyco/opencode/blob/b6478dce/packages/opencode/src/config/plugin.ts#L40-L60
    // https://github.com/anomalyco/opencode/blob/v2.0.22/packages/core/src/config/plugin/source.ts#L139-L145
    // Decode file URLs explicitly: Bun 1.3 ignores fileURLToPath's Windows override.
    // The requested platform, not the OS running setup's tests, determines path rules.
    const directory = /^file:\/\//i.test(entry)
      ? localFileURL(entry, platform === 'win32')
      : path.isAbsolute(entry) || entry.startsWith('.')
        ? path.resolve(path.dirname(configFile), entry)
        : null
    if (directory === null) return null
    const manifest: unknown = JSON.parse(
      (io.fs ?? defaultSetupFileSystem).readText(
        path.join(directory, 'package.json'),
      ),
    )
    return manifest &&
      typeof manifest === 'object' &&
      'name' in manifest &&
      typeof manifest.name === 'string'
      ? manifest.name
      : null
  } catch {
    // A missing, unreadable or invalid local package is not a registration of this plugin.
    return null
  }
}

function pluginConfig(text: string, key: 'plugin' | 'plugins', file?: string) {
  const errors: ParseError[] = []
  const tree = parseTree(text, errors, { allowTrailingComma: true })
  const location = file ? ` ${file}` : ''
  if (errors.length || tree?.type !== 'object')
    throw new Error(
      `Invalid OpenCode config${location}. Fix the file so it contains a valid config object, then rerun setup.`,
    )
  const value: Partial<Record<'plugin' | 'plugins', unknown>> = {}
  // The parser resolves duplicate keys to the last value, but a tree edit could hit the first.
  for (const property of tree.children ?? []) {
    const [nameNode, listNode] = property.children ?? []
    const name: unknown = nameNode?.value
    if (!listNode || (name !== 'plugin' && name !== 'plugins')) continue
    if (Object.hasOwn(value, name))
      throw new Error(
        `OpenCode config${location} has duplicate "${name}" keys. Combine their entries into one "${name}" list, then rerun setup.`,
      )
    value[name] = getNodeValue(listNode)
  }
  if (value[key] !== undefined && !Array.isArray(value[key]))
    throw new Error(
      `OpenCode ${key} must be an array in the config${location}. Fix the list, then rerun setup.`,
    )
  return { tree, value }
}

function removeArrayEntry(text: string, key: string, index: number): string {
  const tree = parseTree(text)
  const array = tree && findNodeAtLocation(tree, [key])
  const nodes = array?.children ?? []
  const node = nodes[index]
  if (!node || !array) throw new Error('Invalid plugin array edit.')
  const edits = [{ offset: node.offset, length: node.length, content: '' }]
  const removeComma = (start: number, end: number) => {
    const scanner = createScanner(text.slice(start, end), true)
    scanner.scan()
    if (text[start + scanner.getTokenOffset()] === ',')
      edits.push({
        offset: start + scanner.getTokenOffset(),
        length: 1,
        content: '',
      })
  }
  // Delete punctuation separately so comments beside other entries are not removed.
  if (index === nodes.length - 1) {
    const previous = nodes[index - 1]
    if (previous) removeComma(previous.offset + previous.length, node.offset)
    removeComma(node.offset + node.length, array.offset + array.length - 1)
  } else
    removeComma(
      node.offset + node.length,
      nodes[index + 1]?.offset ?? node.offset + node.length,
    )
  return applyEdits(text, edits)
}

function packageNode(entry: Node): Node {
  if (entry.type === 'string') return entry
  const specifier =
    entry.type === 'array'
      ? entry.children?.[0]
      : entry.children?.findLast(
          ({ children }) => children?.[0]?.value === 'package',
        )?.children?.[1]
  if (specifier?.type !== 'string')
    throw new Error('Invalid plugin array edit.')
  return specifier
}

function replaceSpecifier(
  text: string,
  node: Node,
  entry: string,
  start = 0,
  end = text.length,
): string {
  const specifier = packageNode(node)
  // Changing only the package string leaves the options' spelling and comments intact.
  if (specifier.value === entry) return text.slice(start, end)
  return (
    text.slice(start, specifier.offset) +
    JSON.stringify(entry) +
    text.slice(specifier.offset + specifier.length, end)
  )
}

function editPluginConfig(
  text: string,
  key: 'plugin' | 'plugins',
  pkg: string,
  version: string,
  { tree, value }: ReturnType<typeof pluginConfig>,
): string {
  const options = {
    formattingOptions: {
      insertSpaces: !/^\t+/m.test(text),
      tabSize: /^([ ]+)"/m.exec(text)?.[1]?.length ?? 2,
      eol: text.includes('\r\n') ? '\r\n' : '\n',
    },
  }
  let output = text
  const array: unknown = value[key]
  const entries: unknown[] = Array.isArray(array) ? array : []
  const matches = entries.flatMap((entry, index) =>
    packageOf(entry) === pkg ? [index] : [],
  )
  const other = key === 'plugin' ? 'plugins' : 'plugin'
  const otherEntries: unknown[] = Array.isArray(value[other])
    ? value[other]
    : []
  const otherMatches = otherEntries.flatMap((entry, index) =>
    packageOf(entry) === pkg ? [index] : [],
  )
  const entry = `${pkg}@${version}`
  const first = matches[0]
  if (first === undefined) {
    output = applyEdits(
      text,
      modify(
        text,
        array === undefined ? [key] : [key, entries.length],
        array === undefined ? [entry] : entry,
        options,
      ),
    )
    const migrate = otherMatches[0]
    if (migrate !== undefined) {
      const source = findNodeAtLocation(tree, [other, migrate])
      const updatedTree = parseTree(output)
      const destination =
        updatedTree && findNodeAtLocation(updatedTree, [key, entries.length])
      if (!source || !destination) throw new Error('Invalid plugin array edit.')
      // Let the JSONC editor place the new string, then swap in the original entry so it can't reformat the options.
      const moved = replaceSpecifier(
        text,
        source,
        entry,
        source.offset,
        source.offset + source.length,
      )
      output = applyEdits(output, [
        {
          offset: destination.offset,
          length: destination.length,
          content: moved,
        },
      ])
    }
  } else {
    const source = findNodeAtLocation(tree, [key, first])
    if (!source) throw new Error('Invalid plugin array edit.')
    output = replaceSpecifier(text, source, entry)
    for (const index of matches.slice(1).reverse())
      output = removeArrayEntry(output, key, index)
  }
  for (const index of otherMatches.reverse())
    output = removeArrayEntry(output, other, index)
  return output
}

/** Edit only array entries so unrelated JSONC text, including comments, survives. */
export function updatePluginConfig(
  text: string,
  key: 'plugin' | 'plugins',
  pkg: string,
  version: string,
): string {
  return editPluginConfig(text, key, pkg, version, pluginConfig(text, key))
}

function readConfig(
  fs: SetupFileSystem,
  file: string,
  key: 'plugin' | 'plugins',
) {
  if (!fs.exists(file)) return undefined
  let before: string
  try {
    before = fs.readText(file)
  } catch (cause) {
    throw new Error(
      `Unable to read OpenCode config ${file}. Make sure the file is readable, then rerun setup.`,
      { cause },
    )
  }
  return { file, before, config: pluginConfig(before, key, file) }
}

/** A plan reflects the files when read; if you do other work first, plan again just before writing. */
export function planOpenCodeRegistration(
  plugin: SetupPlugin,
  generation: OpenCodeGeneration,
  io: SetupIO = {},
): PlannedWrite[] {
  const key = generation === '2' ? 'plugins' : 'plugin'
  const names = generation === '2' ? ['opencode'] : ['opencode', 'tui']
  return names.map((name) => planOpenCodeConfig(plugin, key, name, io))
}

function planOpenCodeConfig(
  plugin: SetupPlugin,
  key: 'plugin' | 'plugins',
  name: string,
  io: SetupIO,
): PlannedWrite {
  const fs = io.fs ?? defaultSetupFileSystem
  const { path, opencode } = setupPaths(io)
  const jsonc = path.join(opencode, `${name}.jsonc`)
  const json = path.join(opencode, `${name}.json`)
  const withComments = readConfig(fs, jsonc, key)
  let existing = withComments
  if (name === 'opencode' && key === 'plugin') {
    const plain = readConfig(fs, json, key)
    // OpenCode 1 replaces the JSON list with the JSONC list, rather than merging them.
    if (plain?.config.value.plugin !== undefined) {
      if (withComments?.config.value.plugin !== undefined)
        throw new Error(
          `OpenCode configs ${json} and ${jsonc} both contain a "plugin" list. Combine the entries into one file and remove the list from the other, then rerun setup.`,
        )
      existing = plain
    } else existing ??= plain
  } else existing ??= readConfig(fs, json, key)
  const file = existing?.file ?? jsonc
  const before =
    existing?.before ??
    `${JSON.stringify({ $schema: `https://opencode.ai/${name === 'tui' ? 'tui' : 'config'}.json` }, null, 2)}\n`
  const config = existing?.config ?? pluginConfig(before, key, file)
  const existingLocalEntries: string[] = []
  const existingNpmEntries: string[] = []
  for (const field of ['plugin', 'plugins'] as const) {
    const list = config.value[field]
    if (!Array.isArray(list)) continue
    for (const entry of list) {
      const spec = specifierOf(entry)
      if (spec === null) continue
      if (localPackageOf(spec, file, io) === plugin.packages.opencode)
        existingLocalEntries.push(JSON.stringify(entry))
      else if (packageOf(entry) === plugin.packages.opencode)
        existingNpmEntries.push(JSON.stringify(entry))
    }
  }
  // A local build is deliberate: do not replace it, deduplicate it or migrate its key.
  if (existingLocalEntries.length > 0)
    return {
      path: file,
      content: before,
      changed: false,
      existingLocalEntries,
      existingNpmEntries,
    }
  const content = editPluginConfig(
    before,
    key,
    plugin.packages.opencode,
    plugin.version,
    config,
  )
  const write = {
    path: file,
    content,
    changed: !existing || content !== before,
  }
  openCodePlanSources.set(write, {
    bytes: existing ? Buffer.from(existing.before) : null,
    replan: () => planOpenCodeConfig(plugin, key, name, io),
  })
  return write
}

/** Replan once if a config changes before publication. A write not produced by the planner replaces the file as given. */
export async function registerOpenCode(
  writes: readonly PlannedWrite[],
  beforeWrite?: (() => Promise<void>) | SetupProcessGuard,
): Promise<void> {
  const guard =
    typeof beforeWrite === 'function'
      ? new SetupProcessGuard(beforeWrite)
      : beforeWrite
  await publishOpenCodeRegistration(writes, guard)
}

export async function publishOpenCodeRegistration(
  writes: readonly PlannedWrite[],
  guard?: Pick<SetupProcessGuard, 'check' | 'step'>,
): Promise<void> {
  for (const original of writes) {
    let write = original
    for (const retry of [false, true]) {
      if (!write.changed) break
      const source = openCodePlanSources.get(write)
      const result = await writeHostConfigAtomic(write.path, write.content, {
        // Only the rename publishes host-readable config; recheck on every retry.
        beforeRename: guard ? () => guard.check({ reuse: true }) : undefined,
        expectedSource: source?.bytes,
        rename: guard
          ? (from, to) => guard.step(() => rename(from, to))
          : undefined,
        wait: guard ? (ms) => guard.step(() => delay(ms)) : undefined,
      })
      if (result !== 'source-changed') break
      if (!source || retry)
        throw new Error(
          `OpenCode config ${write.path} changed during setup. Run setup again.`,
        )
      // Another process saved the config. Inspect again before publishing the redo.
      write = guard ? await guard.step(source.replan) : source.replan()
    }
  }
}

export async function registerPi(
  plugin: SetupPlugin,
  executable: string,
  io: SetupIO = {},
): Promise<void> {
  const { platform, env } = setupPaths(io)
  const result = await runResolvedCommand(
    io.runner ?? defaultCommandRunner,
    platform,
    executable,
    ['install', `npm:${plugin.packages.pi}@${plugin.version}`],
    env,
  )
  if (result.exitCode !== 0 || result.timedOut)
    throw new SetupCommandError({
      exitCode: result.spawnError ? null : result.exitCode,
      signal: result.signal ?? null,
      stderrTail: result.stderr,
      stderrTruncated: result.stderrTruncated ?? false,
    })
}
