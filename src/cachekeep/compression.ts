import * as zlib from 'node:zlib'

type CompressCallback = (error: Error | null, data: Buffer) => void

export interface CacheKeepCodec {
  compress(input: Buffer, callback: CompressCallback): void
  compressSync(input: Buffer): Buffer
  decompressSync(input: Buffer): Buffer
}

const deflateOptions = { level: 1 }
export const deflateCodec: CacheKeepCodec = {
  compress: (input, callback) => zlib.deflate(input, deflateOptions, callback),
  compressSync: (input) => zlib.deflateSync(input, deflateOptions),
  decompressSync: zlib.inflateSync,
}

const { zstdCompress, zstdCompressSync, zstdDecompressSync } = zlib
const zstdLevel = zlib.constants.ZSTD_c_compressionLevel
export const zstdCodec: CacheKeepCodec | undefined =
  typeof zstdCompress === 'function' &&
  typeof zstdCompressSync === 'function' &&
  typeof zstdDecompressSync === 'function' &&
  typeof zstdLevel === 'number'
    ? {
        compress: (input, callback) =>
          zstdCompress(input, { params: { [zstdLevel]: 1 } }, callback),
        compressSync: (input) =>
          zstdCompressSync(input, { params: { [zstdLevel]: 1 } }),
        decompressSync: zstdDecompressSync,
      }
    : undefined

let testCodec: CacheKeepCodec | undefined

/** Internal test hook; not exported by the package entry point. */
export function setCacheKeepCodecForTest(codec?: CacheKeepCodec): void {
  testCodec = codec
}

export interface PackedBytes {
  readonly data: Buffer
  readonly codec: CacheKeepCodec
}

function compact(data: Buffer, codec: CacheKeepCodec): PackedBytes {
  // zlib can return a short slice of a much larger output allocation.
  return { data: Buffer.from(data), codec }
}

export function packBytes(input: Buffer): PackedBytes {
  const codec = testCodec ?? zstdCodec ?? deflateCodec
  return compact(codec.compressSync(input), codec)
}

export function unpackBytes({ data, codec }: PackedBytes): Buffer {
  return codec.decompressSync(data)
}

export interface PackedText extends PackedBytes {
  readonly encoding: 'utf8' | 'utf16le'
}

export function packText(
  text: string,
  bytes: number,
  done: (failed: boolean, packed?: PackedText) => void,
): void {
  const codec = testCodec ?? zstdCodec ?? deflateCodec
  // Raw string callers may send lone surrogates, which UTF-8 would replace.
  const encoding = text.isWellFormed() ? 'utf8' : 'utf16le'
  codec.compress(Buffer.from(text, encoding), (error, data) => {
    if (error) done(true)
    else if (data.length < bytes)
      done(false, { ...compact(data, codec), encoding })
    else done(false)
  })
}
