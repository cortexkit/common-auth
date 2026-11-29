import { join, resolve } from 'node:path'
import { LOCAL_FILE_RECHECK_MS } from '../fs/file-read-cache.js'
import {
  createSettingsReadCache,
  invalidateSettingsReads,
} from '../fs/settings-read-cache.js'
import type { ChannelLogger } from '../logger/engine.js'
import { watchSettings } from '../tui-prefs/watcher.js'
import type { SettingDeclaration, SettingsDefinition } from './define.js'
import { isJsonObject, type ValueOf } from './descriptors.js'
import type { SettingsEdit, UpdateResult } from './edit.js'
import { SettingsFs } from './fs.js'
import { parseSettings, type SettingsParseResult } from './parse.js'
import { type GetOptions, resolveSetting } from './resolve.js'
import {
  buildSettingsSnapshot,
  type ReportEntry,
  type SettingsSnapshot,
} from './snapshot.js'
import { type SettingsUpdatePlan, updateSettings } from './update.js'

export interface LegacyProjectSource {
  readonly path: string
  read(text: string): unknown
}

export interface OpenSettingsOptions {
  readonly file: string
  readonly log: Pick<ChannelLogger, 'warn' | 'info'>
  readonly separateInstall: boolean
  readonly createMissing?: boolean
  readonly lockTimeoutMs?: number
  readonly legacyProject?: (project: string) => LegacyProjectSource | undefined
}

/**
 * `get()` can reuse a snapshot for up to a second. Call `read()` before a
 * write or adoption decision to recheck the file and update `report()`.
 */
export interface SettingsHandle<
  S extends Readonly<Record<string, SettingDeclaration>> = Readonly<
    Record<string, SettingDeclaration>
  >,
> {
  read(options?: { readonly project?: string }): Promise<void>
  /**
   * Resolve configured levels without the declaration default, so an explicit
   * empty list is distinguishable from no configured value. An object that the
   * configured levels don't complete reads as no value (`undefined`).
   */
  get<K extends keyof S & string>(
    name: K,
    options: GetOptions & { readonly fallback: false },
  ): Promise<ValueOf<S[K]['value']> | undefined>
  /** Resolve the setting, filling in missing values from the declaration default. */
  get<K extends keyof S & string>(
    name: K,
    options: GetOptions & { readonly fallback?: true },
  ): Promise<ValueOf<S[K]['value']>>
  report(): ReportEntry[]
  update(
    edits: readonly SettingsEdit[] | SettingsUpdatePlan,
    options: Pick<GetOptions, 'host' | 'model'>,
  ): Promise<UpdateResult>
  watch(onChange: () => void): () => void
}

type ReadOutcome =
  | { status: 'snapshot'; snapshot: SettingsSnapshot }
  | { status: 'missing' }
  | { status: 'unparseable' }
  | { status: 'unreadable'; readFailed: boolean }

interface FileState {
  status: ReadOutcome['status']
  snapshot?: SettingsSnapshot
  entries: ReportEntry[]
}

const reportedKey = Symbol.for('cortexkit.common-auth.settings.reported.v1')

function reportedEntries(): Set<string> {
  let reported = Reflect.get(globalThis, reportedKey) as Set<string> | undefined
  if (!reported) {
    reported = new Set<string>()
    Reflect.set(globalThis, reportedKey, reported)
  }
  return reported
}

/** Internal test hook; not part of the settings package exports. */
export function resetSettingsReportedForTest(): void {
  reportedEntries().clear()
}

export function openSettings<
  S extends Readonly<Record<string, SettingDeclaration>>,
>(
  definition: SettingsDefinition<S>,
  options: OpenSettingsOptions,
): SettingsHandle<S> {
  options = { createMissing: false, lockTimeoutMs: 2_000, ...options }
  const userPath = resolve(options.file)
  const createCache = () =>
    createSettingsReadCache<ReadOutcome>({
      followSymlinks: true,
      recheckMs: LOCAL_FILE_RECHECK_MS,
      // Read SettingsFs at call time so setSettingsFsForTest reaches open handles.
      stat: (path: string) => SettingsFs.stat(path),
      lstat: (path: string) => SettingsFs.lstat(path),
      // Stat can succeed while a read fails transiently. Cache absence only when
      // the probe agrees, and retry I/O errors even if the file hasn't changed.
      shouldCache: (outcome, [identity]) =>
        !(outcome.status === 'unreadable' && outcome.readFailed) &&
        (outcome.status === 'missing') === (identity === 'absent'),
    })
  const userCache = createCache()
  const projectCache = createCache()
  let user: FileState | undefined
  const projects = new Map<string, FileState>()
  // A project's report and resolution use only the source selected by its read.
  const projectLevels = new Map<string, string>()
  const projectSequences = new Map<string, number>()
  let sequence = 0
  // Keep ordering metadata after eviction so an older in-flight read cannot win.
  const committedSequences = new Map<string, number>()
  const projectPath = (project: string): string =>
    resolve(join(project, '.cortexkit', `${definition.plugin}.jsonc`))
  // Windows reads every time (below), so remember each file's last bytes to
  // tell a changed file from an unchanged one, as the cache does elsewhere.
  const windows = process.platform === 'win32'
  const windowsSeen = new Map<string, string | symbol>()
  const unreadFile = {
    missing: Symbol('missing'),
    unreadable: Symbol('unreadable'),
  }

  async function load(
    file: ReportEntry['file'],
    checkIdentity: boolean,
    reader?: LegacyProjectSource['read'],
  ): Promise<void> {
    const currentSequence = ++sequence
    const cache = file.kind === 'user' ? userCache : projectCache
    let loaded = false
    const seen = (path: string, content: string | symbol): void => {
      if (!windows) {
        // The cache calls this reader on a miss, including retries after failures.
        loaded = true
        return
      }
      loaded = windowsSeen.get(path) !== content
      windowsSeen.set(path, content)
    }
    const readFile = async ([path]: string[]): Promise<ReadOutcome> => {
      let text: string
      try {
        text = await SettingsFs.readFile(path as string, 'utf8')
      } catch (error) {
        const status =
          (error as NodeJS.ErrnoException).code === 'ENOENT'
            ? 'missing'
            : 'unreadable'
        seen(path as string, unreadFile[status])
        return status === 'missing' ? { status } : { status, readFailed: true }
      }
      seen(path as string, text)
      let parsed: SettingsParseResult
      if (reader) {
        let value: unknown
        try {
          value = reader(text)
        } catch {
          return { status: 'unreadable', readFailed: false }
        }
        if (!isJsonObject(value)) return { status: 'unparseable' }
        // Legacy readers return an object keyed by setting name, not JSONC text.
        parsed = {
          parseable: true,
          text,
          hasBom: false,
          tree: undefined,
          value,
          duplicateKeyPaths: [],
          hasDuplicates: false,
        }
      } else {
        parsed = parseSettings(text)
      }
      return parsed.parseable
        ? {
            status: 'snapshot',
            snapshot: buildSettingsSnapshot(
              definition as SettingsDefinition,
              file,
              parsed,
            ),
          }
        : { status: 'unparseable' }
    }
    // On Windows a quick same-size rewrite can keep the size and timestamps
    // the cache compares, so read the file every time instead of using the cache.
    const outcome =
      process.platform === 'win32'
        ? await readFile([file.path])
        : checkIdentity
          ? await cache.readWithIdentityCheck([file.path], readFile)
          : await cache.read([file.path], readFile)
    const key = JSON.stringify([file.kind, file.path])
    if (currentSequence <= (committedSequences.get(key) ?? 0)) return
    committedSequences.set(key, currentSequence)
    const previous = file.kind === 'user' ? user : projects.get(file.path)
    const snapshot =
      outcome.status === 'snapshot'
        ? outcome.snapshot
        : outcome.status === 'missing'
          ? undefined
          : previous?.snapshot
    const entries = [...(snapshot?.entries ?? [])]
    if (outcome.status === 'unparseable' || outcome.status === 'unreadable') {
      entries.unshift({
        file: { ...file },
        keyPath: [],
        reason: outcome.status,
      })
    }
    const state: FileState = { status: outcome.status, snapshot, entries }
    if (file.kind === 'user') {
      user = state
    } else {
      // Cache hits do not refresh insertion order; changed files do.
      if (loaded) projects.delete(file.path)
      if (!projects.has(file.path) && projects.size >= 64) {
        const oldest = projects.keys().next().value
        if (oldest !== undefined) {
          projects.delete(oldest)
          windowsSeen.delete(oldest)
          for (const [project, selected] of projectLevels) {
            if (selected === oldest) projectLevels.delete(project)
          }
        }
      }
      projects.set(file.path, state)
    }
    const reported = reportedEntries()
    for (const entry of entries) {
      const identity = JSON.stringify([
        entry.file.path,
        entry.keyPath,
        entry.reason,
      ])
      if (reported.has(identity)) continue
      reported.add(identity)
      options.log.warn(
        `Settings ${entry.reason}: ${entry.file.path} (${entry.keyPath.join('.') || '<root>'})`,
        structuredClone(entry),
      )
    }
  }

  async function readProject(
    project: string,
    checkIdentity: boolean,
  ): Promise<void> {
    const path = projectPath(project)
    const currentSequence = ++sequence
    await load({ kind: 'project', path }, checkIdentity)
    if (currentSequence <= (projectSequences.get(path) ?? 0)) return
    let selected = path
    if (projects.get(path)?.status === 'missing') {
      const source = options.legacyProject?.(project)
      if (source) {
        selected = resolve(source.path)
        await load(
          { kind: 'legacy-project', path: selected },
          checkIdentity,
          (text) => source.read(text),
        )
      }
    }
    // A slow legacy reader must not replace a newer read's project-file choice.
    if (currentSequence <= (projectSequences.get(path) ?? 0)) return
    projectSequences.set(path, currentSequence)
    projectLevels.set(path, selected)
  }

  async function read(project: string | undefined, checkIdentity: boolean) {
    if (options.separateInstall) return
    await Promise.all([
      load({ kind: 'user', path: userPath }, checkIdentity),
      ...(project === undefined ? [] : [readProject(project, checkIdentity)]),
    ])
  }

  function get<K extends keyof S & string>(
    name: K,
    getOptions: GetOptions & { readonly fallback: false },
  ): Promise<ValueOf<S[K]['value']> | undefined>
  function get<K extends keyof S & string>(
    name: K,
    getOptions: GetOptions & { readonly fallback?: true },
  ): Promise<ValueOf<S[K]['value']>>
  async function get<K extends keyof S & string>(
    name: K,
    getOptions: GetOptions & { readonly fallback?: boolean },
  ): Promise<ValueOf<S[K]['value']> | undefined> {
    if (!Object.hasOwn(definition.settings, name)) {
      throw new TypeError(`Undeclared setting: ${name}`)
    }
    await read(getOptions.project, false)
    return resolveSetting(definition, name, getOptions, {
      user: user?.snapshot,
      project:
        getOptions.project === undefined
          ? undefined
          : projects.get(
              projectLevels.get(projectPath(getOptions.project)) ?? '',
            )?.snapshot,
    })
  }

  const handle: SettingsHandle<S> = {
    read({ project } = {}) {
      return read(project, true)
    },
    get,
    report() {
      return structuredClone([
        ...(user?.entries ?? []),
        ...Array.from(new Set(projectLevels.values())).flatMap(
          (path) => projects.get(path)?.entries ?? [],
        ),
      ])
    },
    update(edits, context) {
      return updateSettings(
        definition as SettingsDefinition,
        { ...options, file: userPath },
        edits,
        context,
      )
    },
    watch(onChange) {
      if (options.separateInstall) return () => {}
      // A watcher event is the news of another writer's edit, so the read it
      // prompts must see the file, not the last second's cached value.
      const changed = () => {
        invalidateSettingsReads()
        onChange()
      }
      return watchSettings(userPath, changed, {
        fs: {
          stat: (path) => SettingsFs.stat(path),
          readFile: (path) => SettingsFs.readFile(path, 'utf8'),
        },
      })
    },
  }
  return handle
}
