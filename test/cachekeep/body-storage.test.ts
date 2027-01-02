import { afterEach, expect, mock, test } from 'bun:test'
import {
  type CacheKeepCodec,
  deflateCodec,
  setCacheKeepCodecForTest,
  zstdCodec,
} from '../../src/cachekeep/compression.js'
import type { CacheKeepTargetView } from '../../src/cachekeep/index.js'
import {
  body,
  DUE_MS,
  fakeNow,
  type Meta,
  makeManager,
  sessions,
} from './helpers.js'

const nextImmediate = () =>
  new Promise<void>((resolve) => setImmediate(resolve))
const largeBody = (session: string) =>
  body('🧪 café 東京\n'.repeat(2400), { session })

function controlCompression() {
  const pending: Array<{
    input: Buffer
    done: Parameters<CacheKeepCodec['compress']>[1]
  }> = []
  const decompressSync = mock(deflateCodec.decompressSync)
  const compress = mock<CacheKeepCodec['compress']>((input, done) => {
    pending.push({ input, done })
  })
  setCacheKeepCodecForTest({ ...deflateCodec, compress, decompressSync })
  function finish(data?: Buffer, error: Error | null = null) {
    const job = pending.shift()
    if (!job) throw new Error('test expected a pending compression')
    job.done(error, data ?? deflateCodec.compressSync(job.input))
  }
  return { compress, decompressSync, finish, pending }
}

afterEach(() => setCacheKeepCodecForTest())

const codecs = [['deflate', deflateCodec]] as [string, CacheKeepCodec][]
if (zstdCodec) codecs.push(['zstd', zstdCodec])

for (const [name, codec] of codecs) {
  test(`warm replays the exact captured body after ${name} compression`, async () => {
    const clock = fakeNow()
    const buildBody = mock(
      (target: CacheKeepTargetView<Meta>) => ({ ...target }).bodyText,
    )
    const { mgr, send } = makeManager(clock, {}, { buildBody })
    const complete = Promise.withResolvers<void>()
    const decompressSync = mock(codec.decompressSync)
    setCacheKeepCodecForTest({
      ...codec,
      decompressSync,
      compress: (input, done) => {
        codec.compress(input, (error, data) => {
          done(error, data)
          if (error) complete.reject(error)
          else complete.resolve()
        })
      },
    })

    const text = largeBody('exact')
    expect(mgr.track({ sessionKey: 's', bodyText: text })).toEqual({
      tracked: true,
    })
    await nextImmediate()
    await complete.promise
    expect(mgr.status().totalBytes).toBe(Buffer.byteLength(text))
    expect(decompressSync).not.toHaveBeenCalled()
    clock.advance(DUE_MS)
    await mgr.tick()
    expect(send.mock.calls[0]?.[0].body).toBe(text)
    expect(decompressSync).toHaveBeenCalledTimes(1)
    expect(buildBody).toHaveBeenCalledTimes(1)
    mgr.stop()
  })
}

test('tracking sources and profiling metadata do not read the body; each warm does', async () => {
  const { compress } = controlCompression()
  const clock = fakeNow()
  const text = largeBody('source')
  const read = mock(() => text)
  const activeAccount = mock(() => undefined)
  const profile = mock(({ meta }: { meta: Meta }) => ({
    ttlMs: meta ? 300_000 : 1_000,
  }))
  const buildBody = (target: CacheKeepTargetView<Meta>) => target.bodyText
  const { mgr, send } = makeManager(
    clock,
    {},
    { buildBody, activeAccount, profile },
  )
  mgr.track({
    sessionKey: 's',
    body: { bytes: Buffer.byteLength(text), text: read },
    meta: {},
  })
  await nextImmediate()
  expect(profile).toHaveBeenCalledTimes(1)
  expect(read).not.toHaveBeenCalled()
  expect(compress).not.toHaveBeenCalled()
  for (let i = 0; i < 2; i++) {
    clock.advance(DUE_MS)
    await mgr.tick()
    expect(send.mock.calls[i]?.[0].body).toBe(text)
    expect(read).toHaveBeenCalledTimes(i + 1)
  }
  mgr.stop()
})

test('short captures stay strings and warm without compression', async () => {
  const { compress } = controlCompression()
  const clock = fakeNow()
  const { mgr, send } = makeManager(
    clock,
    {},
    { buildBody: (target) => target.bodyText },
  )
  const text = 'a'.repeat(16 * 1024 - 1)
  mgr.track({ sessionKey: 's', bodyText: text })
  await nextImmediate()
  expect(compress).not.toHaveBeenCalled()
  clock.advance(DUE_MS)
  await mgr.tick()
  expect(send.mock.calls[0]?.[0].body).toBe(text)
  mgr.stop()
})

test('compression preserves raw string code units even for lone surrogates', async () => {
  const { decompressSync, finish } = controlCompression()
  const clock = fakeNow()
  const { mgr, send } = makeManager(
    clock,
    {},
    { buildBody: (target) => target.bodyText },
  )
  const text = largeBody('raw') + String.fromCharCode(0xd800)
  mgr.track({ sessionKey: 's', bodyText: text })
  await nextImmediate()
  finish()
  clock.advance(DUE_MS)
  await mgr.tick()
  expect(send.mock.calls[0]?.[0].body).toBe(text)
  expect(decompressSync).toHaveBeenCalledTimes(1)
  mgr.stop()
})

test('one compression at a time; replaced and dropped captures cannot publish results', async () => {
  const { compress, decompressSync, finish, pending } = controlCompression()
  const clock = fakeNow()
  const { mgr, send } = makeManager(
    clock,
    {},
    { buildBody: (target) => target.bodyText },
  )
  const active = largeBody('active')
  const newest = largeBody('newest')
  const removed = largeBody('removed')

  mgr.track({ sessionKey: 's', bodyText: active })
  expect(compress).not.toHaveBeenCalled()
  await nextImmediate()
  expect(pending[0]?.input.toString()).toBe(active)

  mgr.track({ sessionKey: 's', bodyText: largeBody('superseded in queue') })
  mgr.track({ sessionKey: 's', bodyText: newest })
  mgr.track({ sessionKey: 'd', bodyText: largeBody('removed from queue') })
  mgr.remove('d')
  mgr.track({ sessionKey: 'r', bodyText: removed })
  await nextImmediate()
  expect(compress).toHaveBeenCalledTimes(1)

  clock.advance(DUE_MS)
  await mgr.tick()
  expect(send.mock.calls.map(([input]) => input.body)).toEqual([
    newest,
    removed,
  ])
  const newestView = send.mock.calls[0]?.[0].target
  const removedView = send.mock.calls[1]?.[0].target

  finish()
  await nextImmediate()
  expect(pending[0]?.input.toString()).toBe(newest)
  expect(newestView?.bodyText).toBe(newest)
  expect(decompressSync).not.toHaveBeenCalled()
  finish()
  await nextImmediate()
  expect(pending[0]?.input.toString()).toBe(removed)
  mgr.remove('r')
  finish()
  await nextImmediate()
  expect(removedView?.bodyText).toBe(removed)
  expect(decompressSync).not.toHaveBeenCalled()
  expect(compress).toHaveBeenCalledTimes(3)
  expect(sessions(mgr)).toEqual(['s'])
  expect(mgr.status().totalBytes).toBe(Buffer.byteLength(newest))
  mgr.stop()
})

test('stop forgets all captures without waiting for compression', async () => {
  const { compress, finish, pending } = controlCompression()
  const { mgr } = makeManager(fakeNow())
  mgr.track({ sessionKey: 's', bodyText: largeBody('active') })
  mgr.track({ sessionKey: 'queued', bodyText: largeBody('queued') })
  await nextImmediate()
  mgr.stop()
  expect(pending).toHaveLength(1)
  expect(mgr.status()).toMatchObject({
    running: false,
    tracked: 0,
    totalBytes: 0,
  })
  finish()
  await nextImmediate()
  expect(compress).toHaveBeenCalledTimes(1)
})

test('sources and strings share the uncompressed UTF-8 byte budget', () => {
  const { mgr } = makeManager(fakeNow(), { maxBytes: 11 })
  const read = mock(() => '東京')
  mgr.track({ sessionKey: 'string', bodyText: '😀' })
  mgr.track({ sessionKey: 'source', body: { bytes: 6, text: read } })
  expect(mgr.status().totalBytes).toBe(10)
  expect(mgr.status().targets.map(({ bodyBytes }) => bodyBytes)).toEqual([4, 6])
  mgr.track({ sessionKey: 'latest', bodyText: 'é' })
  expect(sessions(mgr)).toEqual(['source', 'latest'])
  expect(mgr.status().totalBytes).toBe(8)
  expect(
    mgr.track({ sessionKey: 'source', body: { bytes: 12, text: read } }),
  ).toEqual({
    tracked: false,
    reason: 'body-exceeds-max-bytes',
  })
  expect(mgr.status().totalBytes).toBe(2)
  expect(read).not.toHaveBeenCalled()
  mgr.stop()
})

test('failed and non-shrinking compressions keep their strings; only the failure logs', async () => {
  const { decompressSync, finish } = controlCompression()
  const clock = fakeNow()
  const { mgr, send, log } = makeManager(
    clock,
    {},
    { buildBody: (target) => target.bodyText },
  )
  const failed = largeBody('failed')
  const unchanged = largeBody('unchanged')
  mgr.track({ sessionKey: 'f', bodyText: failed })
  mgr.track({ sessionKey: 'u', bodyText: unchanged })
  await nextImmediate()
  finish(Buffer.alloc(0), new Error('test compression error'))
  await nextImmediate()
  finish(Buffer.alloc(Buffer.byteLength(unchanged)))
  clock.advance(DUE_MS)
  await mgr.tick()
  expect(send.mock.calls.map(([input]) => input.body)).toEqual([
    failed,
    unchanged,
  ])
  expect(decompressSync).not.toHaveBeenCalled()
  expect(
    log.debug.mock.calls.filter(([message]) =>
      message.includes('compression failed'),
    ),
  ).toEqual([
    [
      'cachekeep kept uncompressed body (compression failed)',
      { sessionKey: 'f' },
    ],
  ])
  mgr.stop()
})

test('a throwing source backs off like an unbuildable replay body', async () => {
  const clock = fakeNow()
  const { mgr, send, log } = makeManager(clock, { backoffMs: 1_234 })
  const read = mock(() => {
    throw new Error('test source error')
  })
  expect(
    mgr.track({ sessionKey: 's', body: { bytes: 1, text: read } }),
  ).toEqual({ tracked: true })
  expect(read).not.toHaveBeenCalled()
  clock.advance(DUE_MS)
  await mgr.tick()
  expect(send).not.toHaveBeenCalled()
  expect(read).toHaveBeenCalledTimes(1)
  expect(log.warn.mock.calls[0]?.[0]).toBe(
    'cachekeep skip (replay body unbuildable)',
  )
  expect(mgr.status().targets[0]).toMatchObject({
    failures: 1,
    backoffUntil: clock.now() + 1_234,
  })
  mgr.stop()
})
