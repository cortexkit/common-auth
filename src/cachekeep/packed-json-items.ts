import { type PackedBytes, packBytes, unpackBytes } from './compression.js'

const PART_BYTES = 64 * 1024
const COMMA = Buffer.from(',')

interface Part {
  readonly packed: PackedBytes
  readonly previous: Part | undefined
}

/** A persistent sequence of texts produced by `JSON.stringify`. */
export class PackedJsonItems {
  static readonly empty = new PackedJsonItems(undefined, Buffer.alloc(0), 0, 0)
  readonly #parts: Part | undefined
  readonly #tail: Buffer

  private constructor(
    parts: Part | undefined,
    tail: Buffer,
    /** Number of items. */
    readonly count: number,
    /** UTF-8 bytes of the item texts, not including commas. */
    readonly bytes: number,
  ) {
    this.#parts = parts
    this.#tail = tail
  }

  /** Append `JSON.stringify` output without changing this version. */
  append(texts: readonly string[]): PackedJsonItems {
    if (texts.length === 0) return this

    let parts = this.#parts
    let tailBytes = this.#tail.length
    let tail = tailBytes === 0 ? [] : [this.#tail]
    let bytes = this.bytes
    const tailBuffer = () => {
      const first = tail[0]
      return first && tail.length === 1 ? first : Buffer.concat(tail, tailBytes)
    }
    const sealTail = () => {
      if (tailBytes === 0) return
      parts = { packed: packBytes(tailBuffer()), previous: parts }
      tail = []
      tailBytes = 0
    }

    for (const text of texts) {
      const item = Buffer.from(text, 'utf8')
      bytes += item.length
      if (item.length > PART_BYTES) {
        sealTail()
        parts = { packed: packBytes(item), previous: parts }
      } else {
        if (tailBytes > 0) {
          tail.push(COMMA)
          tailBytes += COMMA.length
        }
        tail.push(item)
        tailBytes += item.length
        if (tailBytes >= PART_BYTES) sealTail()
      }
    }

    return new PackedJsonItems(
      parts,
      tailBuffer(),
      this.count + texts.length,
      bytes,
    )
  }

  /** The original item texts joined with commas, without brackets. */
  join(): string {
    // Walk the shared parts iteratively so long conversations need no recursion.
    const texts = this.#tail.length ? [this.#tail.toString('utf8')] : []
    for (let part = this.#parts; part; part = part.previous)
      texts.push(unpackBytes(part.packed).toString('utf8'))
    return texts.reverse().join(',')
  }
}
