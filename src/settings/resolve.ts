import type { SettingDeclaration, SettingsDefinition } from './define.js'
import {
  isJsonObject,
  type ValueDescriptor,
  type ValueOf,
} from './descriptors.js'
import { defineSettingsKey } from './parse.js'
import type { SettingsSnapshot } from './snapshot.js'

export interface GetOptions {
  readonly host: string
  readonly model?: string
  readonly project?: string
}

/** The caller selects the project snapshot for the requested project, if any. */
export interface ResolutionSnapshots {
  readonly user?: SettingsSnapshot
  readonly project?: SettingsSnapshot
}

function valueAtLevel(
  declaration: SettingDeclaration,
  name: string,
  snapshot: SettingsSnapshot | undefined,
  options: GetOptions,
): unknown {
  if (!snapshot || !Object.hasOwn(snapshot.settings, name)) return undefined
  const value = snapshot.settings[name]
  const { overrides } = declaration
  const { model, host } = options
  const isolated = overrides?.isolatedHosts?.includes(host)
  if (overrides === undefined || !isJsonObject(value)) {
    return isolated ? undefined : value
  }

  if (
    overrides.model &&
    model !== undefined &&
    model !== 'default' &&
    model !== 'opencode' &&
    model !== 'pi' &&
    Object.hasOwn(value, model)
  ) {
    return value[model]
  }
  if (
    overrides.host &&
    (host === 'opencode' || host === 'pi') &&
    Object.hasOwn(value, host)
  ) {
    return value[host]
  }
  return !isolated && Object.hasOwn(value, 'default')
    ? value.default
    : undefined
}

/** Snapshot validation has already removed unusable values and unknown fields. */
function resolveValue(descriptor: ValueDescriptor, levels: unknown[]): unknown {
  const first = levels.find((value) => value !== undefined)
  if (descriptor.kind !== 'object' || first === undefined) return first

  const result: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(descriptor.fields)) {
    const candidates = levels.map((value) =>
      isJsonObject(value) && Object.hasOwn(value, key) ? value[key] : undefined,
    )
    const resolved = resolveValue(field, candidates)
    if (resolved === undefined) return undefined
    defineSettingsKey(result, key, resolved)
  }
  return result
}

/** Resolve sanitized snapshots without reading files or adding report entries. */
export function resolveSetting<
  S extends Readonly<Record<string, SettingDeclaration>>,
  K extends keyof S & string,
>(
  definition: SettingsDefinition<S>,
  name: K,
  options: GetOptions & { readonly fallback?: true },
  snapshots?: ResolutionSnapshots,
): ValueOf<S[K]['value']>
export function resolveSetting<
  S extends Readonly<Record<string, SettingDeclaration>>,
  K extends keyof S & string,
>(
  definition: SettingsDefinition<S>,
  name: K,
  options: GetOptions & { readonly fallback?: boolean },
  snapshots?: ResolutionSnapshots,
): ValueOf<S[K]['value']> | undefined
export function resolveSetting<
  S extends Readonly<Record<string, SettingDeclaration>>,
  K extends keyof S & string,
>(
  definition: SettingsDefinition<S>,
  name: K,
  options: GetOptions & { readonly fallback?: boolean },
  snapshots: ResolutionSnapshots = {},
): ValueOf<S[K]['value']> | undefined {
  if (!Object.hasOwn(definition.settings, name)) {
    throw new TypeError(`Undeclared setting: ${name}`)
  }
  const declaration = definition.settings[name]
  const levels: unknown[] = []
  if (declaration.project === 'allowed' && options.project !== undefined) {
    levels.push(valueAtLevel(declaration, name, snapshots.project, options))
  }
  levels.push(valueAtLevel(declaration, name, snapshots.user, options))
  if (options.fallback !== false) levels.push(declaration.default)

  // Clone even a whole-list or whole-record winner so callers cannot mutate it.
  return structuredClone(resolveValue(declaration.value, levels)) as
    | ValueOf<S[K]['value']>
    | undefined
}
