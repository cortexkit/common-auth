import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acquireInsulaQuotaSource } from '../../src/claustrum/insula.ts'
import { mergeQuotaObservation } from '../../src/quota/index.ts'
import { HOUR, now, reading, reload } from './helpers.ts'

test('B: a future Insula reading is not current and does not block a later valid reading', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'insula-future-'))
  let fetchedAt = now + HOUR
  let usedPercent = 80
  const { source, release } = acquireInsulaQuotaSource(
    {
      connectionFile: join(dir, 'connection.json'),
      getUsage: async () => ({
        completeProviders: ['codex'],
        result: [
          {
            provider: 'codex',
            account: 'account-B',
            fetchedAt: new Date(fetchedAt).toISOString(),
            usage: { primary: { usedPercent } },
          },
        ],
      }),
    },
    join(dir, 'token.json'),
  )
  const readCurrent = (at: number) => source.current('codex', 'account-B', at)
  const mergeCurrent = (
    previous: ReturnType<typeof mergeQuotaObservation> | undefined,
    current: ReturnType<typeof readCurrent>,
    at: number,
  ) => {
    const primary = current?.entry.usage?.primary
    return current && primary
      ? mergeQuotaObservation(
          previous,
          {
            checkedAt: current.context.fetchedAt,
            readings: [{ label: 'primary', usedPercent: primary.usedPercent }],
          },
          at,
        )
      : previous
  }
  try {
    await source.refresh(now)
    const current = readCurrent(now)
    const lookup = source.lookup('codex', 'account-B', now)
    const stored = mergeCurrent(undefined, current, now)
    const atSkewLimit = fetchedAt - 30_000
    expect(readCurrent(atSkewLimit)?.context.fetchedAt).toBe(fetchedAt)
    expect(
      source.lookup('codex', 'account-B', atSkewLimit).miss,
    ).toBeUndefined()
    const later = now + 60_000
    fetchedAt = later
    usedPercent = 30
    await source.refresh(later)
    const updated = mergeCurrent(
      stored && reload(stored),
      readCurrent(later),
      later,
    )

    expect({
      currentAccepted: current !== undefined,
      lookupMiss: lookup.miss,
      lookupKeptReading: lookup.reading !== undefined,
      storedReading: updated?.limits[0],
    }).toEqual({
      currentAccepted: false,
      lookupMiss: 'unreachable',
      lookupKeptReading: false,
      storedReading: reading('primary', 30, { checkedAt: later }),
    })
  } finally {
    release()
    await rm(dir, { recursive: true, force: true })
  }
})

test('an already stored future Insula reading does not beat a current reading', () => {
  const future = now + HOUR
  const stored = reload(
    mergeQuotaObservation(undefined, {
      checkedAt: future,
      readings: [{ label: 'primary', usedPercent: 80 }],
    }),
  )

  const updated = mergeQuotaObservation(
    stored,
    {
      checkedAt: now,
      readings: [{ label: 'primary', usedPercent: 30 }],
    },
    now,
  )

  expect(updated.limits[0]).toEqual(reading('primary', 30, { checkedAt: now }))
})
