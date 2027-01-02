import { afterEach, expect, mock, test } from 'bun:test'
import {
  deflateCodec,
  setCacheKeepCodecForTest,
} from '../../src/cachekeep/compression.js'
import { PackedJsonItems } from '../../src/cachekeep/index.js'

const PART_BYTES = 64 * 1024
const jsonOfSize = (bytes: number) =>
  JSON.stringify(`${'a'.repeat(bytes - 6)}🧪`)

function check(version: PackedJsonItems, items: readonly string[]) {
  expect(version.join()).toBe(items.join(','))
  expect(version.count).toBe(items.length)
  expect(version.bytes).toBe(
    items.reduce((sum, item) => sum + Buffer.from(item).length, 0),
  )
}

afterEach(() => setCacheKeepCodecForTest())

test('packs at the UTF-8 edge and keeps an oversized JSON item in its own part', () => {
  const compressSync = mock(deflateCodec.compressSync)
  setCacheKeepCodecForTest({ ...deflateCodec, compressSync })
  const empty = PackedJsonItems.empty
  const belowEdge = jsonOfSize(PART_BYTES - 2)
  const atEdge = jsonOfSize(PART_BYTES)
  const aboveEdge = jsonOfSize(PART_BYTES + 1)

  const tail = empty.append([belowEdge])
  expect(compressSync).not.toHaveBeenCalled()
  const sealed = tail.append(['0'])
  check(sealed, [belowEdge, '0'])
  expect(compressSync.mock.calls.map(([buffer]) => buffer.length)).toEqual([
    PART_BYTES,
  ])

  const full = sealed.append([atEdge, 'null', aboveEdge, 'true'])
  check(full, [belowEdge, '0', atEdge, 'null', aboveEdge, 'true'])
  expect(compressSync.mock.calls.map(([buffer]) => buffer.length)).toEqual([
    PART_BYTES,
    PART_BYTES,
    4,
    PART_BYTES + 1,
  ])
  check(tail, [belowEdge])
  check(empty, [])
  expect(full.append([])).toBe(full)
})

test('random Unicode JSON joins exactly across long conversations and older versions', () => {
  let state = 0x9e3779b9
  const random = () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return state >>> 0
  }
  const alphabet = [
    'a',
    'ü',
    '⇢',
    '日',
    '🧪',
    '\u0000',
    '\n',
    '\\',
    '"',
    '\ud800',
    '\udfff',
  ]
  const items = Array.from({ length: 350 }, (_, index) => {
    const length = index % 20 === 0 ? 22_000 : random() % 3_000
    return JSON.stringify({
      index,
      content: Array.from(
        { length },
        () => alphabet[random() % alphabet.length],
      ).join(''),
    })
  })

  const snapshots = []
  let current = PackedJsonItems.empty
  for (let first = 0; first < items.length; ) {
    const next = Math.min(items.length, first + 1 + (random() % 13))
    current = current.append(items.slice(first, next))
    snapshots.push({ version: current, count: next })
    first = next
  }

  check(current, items)
  for (const { version, count } of snapshots.filter(
    (_, index) => index % 5 === 0,
  ))
    check(version, items.slice(0, count))
  expect(current.join()).toContain('\\ud800')
  expect(current.join()).toContain('\\udfff')
})
