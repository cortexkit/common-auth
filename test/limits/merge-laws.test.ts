import { describe, expect, test } from 'bun:test'
import { EnvelopeGuard } from '../../src/limits/envelope.js'
import type { StoredLimitsNamespace } from '../../src/limits/evidence-state.js'
import type {
  IdentityBinding,
  LimitsCommand,
  LimitsMergeContext,
  LimitsNamespace,
  MergeLaw,
  TimedMarkEntry,
} from '../../src/limits/index.js'
import {
  applyLimitsCommands,
  createLimitsNamespace,
  isIdentityCompatible,
  LIMITS_HISTORY_BOUND,
  mergeAccessState,
  mergeTimedMarkEntries,
  pruneLimitsNamespace,
  retainVerifiedIdentity,
  timedMarkKeyId,
  validateIdentityFence,
} from '../../src/limits/index.js'

const account = {
  namespace: 'provider:store',
  accountId: 'a',
  incarnation: '1',
}
const binding: IdentityBinding = {
  account,
  identity: 'wire-a',
  credentialEpoch: 'epoch-1',
}
const target = { scope: { kind: 'pool' } as const, window: '5h' }
const now = 1000
type Access = { eligible: boolean }
type Snapshot = LimitsNamespace<Access>
type Command = LimitsCommand<Access>
const context: LimitsMergeContext = {
  now,
  bindings: [binding],
  authorizeEpoch: (observed, current) =>
    observed.credentialEpoch === current.credentialEpoch,
}

function empty(): Snapshot {
  return createLimitsNamespace(account.namespace, 'generation-1')
}

function mark(
  snapshot: Snapshot,
  operationId: string,
  until: number,
  mergeLaw: MergeLaw = 'overwrite',
  evidenceAt = now,
): Command {
  return {
    type: 'mark',
    producerId: 'p1',
    operationId,
    binding,
    baseRevision: snapshot.revision,
    ...target,
    mergeLaw,
    until,
    evidenceAt,
  }
}

function clear(
  snapshot: Snapshot,
  operationId: string,
): Extract<Command, { type: 'clear' }> {
  return {
    type: 'clear',
    producerId: 'p1',
    operationId,
    binding,
    baseRevision: snapshot.revision,
    keys: [target],
  }
}

function access(
  snapshot: Snapshot,
  id: string,
  eligible: boolean,
  at: number,
): Command {
  return {
    type: 'access',
    producerId: 'p1',
    operationId: id,
    binding,
    baseRevision: snapshot.revision,
    state: { eligible },
    eligibilityStateUpdatedAt: at,
  }
}

function commit(snapshot: Snapshot, command: Command): Snapshot {
  const result = applyLimitsCommands(snapshot, [command], context)
  expect(result.outcomes[0]!.status).toBe('committed')
  return result.snapshot
}

function reload(snapshot: Snapshot, at = now): Snapshot {
  return pruneLimitsNamespace(JSON.parse(JSON.stringify(snapshot)), at)
}

function entry(
  until: number,
  baseRevision: number,
  committedRevision: number,
  evidenceAt = now,
): TimedMarkEntry {
  return { until, baseRevision, committedRevision, evidenceAt }
}

describe('identity compatibility and observation fences', () => {
  test('unknown matches either side; two known identities differ', () => {
    const unknown = { ...binding, identity: undefined }
    const different = { ...binding, identity: 'wire-b' }
    expect(isIdentityCompatible(binding, unknown)).toBe(true)
    expect(isIdentityCompatible(unknown, binding)).toBe(true)
    expect(isIdentityCompatible(unknown, different)).toBe(true)
    expect(isIdentityCompatible(binding, different)).toBe(false)
    for (const changed of [
      { ...account, namespace: 'other-store' },
      { ...account, accountId: 'b' },
      { ...account, incarnation: '2' },
    ]) {
      expect(
        isIdentityCompatible(binding, { ...binding, account: changed }),
      ).toBe(false)
    }
  })

  test('unknown intermediary cannot erase a verified binding', () => {
    const retained = retainVerifiedIdentity(binding, {
      ...binding,
      identity: undefined,
      credentialEpoch: 'epoch-2',
    })
    expect(retained.identity).toBe('wire-a')
    expect(retained.credentialEpoch).toBe('epoch-2')
    expect(
      isIdentityCompatible(retained, { ...binding, identity: 'wire-b' }),
    ).toBe(false)
    expect(
      retainVerifiedIdentity({ ...binding, identity: undefined }, binding),
    ).toEqual(binding)
    const replacement = {
      ...binding,
      account: { ...account, incarnation: '2' },
      identity: undefined,
    }
    expect(retainVerifiedIdentity(binding, replacement)).toEqual(replacement)
  })

  test('a refresh epoch is compatible but never bypasses custody authorization', () => {
    const refreshed = { ...binding, credentialEpoch: 'epoch-2' }
    expect(isIdentityCompatible(binding, refreshed)).toBe(true)
    const calls: IdentityBinding[] = []
    expect(
      validateIdentityFence(binding, refreshed, (observed, current) => {
        calls.push(observed, current)
        return true
      }),
    ).toBeUndefined()
    expect(calls).toEqual([binding, refreshed])
    expect(validateIdentityFence(binding, refreshed, () => false)).toBe(
      'credential-epoch',
    )
    expect(validateIdentityFence(binding, binding, () => false)).toBe(
      'credential-epoch',
    )
    expect(
      validateIdentityFence(
        binding,
        { ...binding, identity: 'wire-b' },
        () => true,
      ),
    ).toBe('identity-replaced')
  })
})

describe('timed-mark contribution algebra', () => {
  test('overwrite chooses revision, accepting shorter and zero deadlines', () => {
    const long = entry(10000, 0, 1, 2000)
    const short = entry(2000, 1, 2, 1000)
    expect(mergeTimedMarkEntries('overwrite', [short, long], now)).toEqual([
      short,
    ])
    expect(mergeTimedMarkEntries('overwrite', [long, short], 2000)).toEqual([])
    expect(
      mergeTimedMarkEntries('overwrite', [long, entry(0, 1, 2)], now),
    ).toEqual([])
  })

  test('latest-evidence breaks equal times by revision and expiry cannot revive a loser', () => {
    const long = entry(10000, 0, 1)
    const short = entry(2000, 1, 2)
    const stale = entry(20000, 2, 3, now - 1)
    expect(
      mergeTimedMarkEntries('latest-evidence', [short, stale, long], now),
    ).toEqual([short])
    expect(
      mergeTimedMarkEntries('latest-evidence', [long, short, stale], 2000),
    ).toEqual([])
    const newerEvidence = entry(3000, 0, 1, now + 1)
    expect(
      mergeTimedMarkEntries('latest-evidence', [short, newerEvidence], now),
    ).toEqual([newerEvidence])
  })

  test('max-until retains independent bases and drops dominated or duplicate entries', () => {
    const long = entry(10000, 0, 1)
    const freshShort = entry(2000, 1, 2)
    expect(mergeTimedMarkEntries('max-until', [long, freshShort], now)).toEqual(
      [long, freshShort],
    )
    const dominant = entry(12000, 1, 3)
    expect(
      mergeTimedMarkEntries(
        'max-until',
        [dominant, long, freshShort, dominant],
        now,
      ),
    ).toEqual([dominant])
    expect(
      mergeTimedMarkEntries('max-until', [long, freshShort], 2000),
    ).toEqual([long])
    expect(
      mergeTimedMarkEntries('max-until', [long, freshShort], now, 1),
    ).toEqual([freshShort])
  })

  test('access resolves equal evidence time by revision, never by eligibility', () => {
    const allowed = {
      state: true,
      eligibilityStateUpdatedAt: now,
      committedRevision: 1,
    }
    const denied = {
      state: false,
      eligibilityStateUpdatedAt: now,
      committedRevision: 2,
    }
    expect(mergeAccessState(allowed, denied)).toEqual(denied)
    expect(mergeAccessState(denied, allowed)).toEqual(denied)
    expect(
      mergeAccessState(denied, {
        ...allowed,
        eligibilityStateUpdatedAt: now + 1,
      }),
    ).toEqual({
      ...allowed,
      eligibilityStateUpdatedAt: now + 1,
    })
  })
})

describe('namespace publication and reload', () => {
  test('a clear removes older weekly evidence and leaves newer short-window evidence', () => {
    const weekly = { ...target, window: '7d' }
    const weeklyUntil = now + 7 * 24 * 60 * 60_000
    const shortUntil = now + 5 * 60_000
    const initial = empty()
    const withWeekly = commit(initial, {
      ...mark(initial, 'weekly', weeklyUntil, 'latest-evidence', now - 3),
      ...weekly,
    })
    const clearBoth: Command = {
      ...clear(withWeekly, 'clear-both'),
      keys: [weekly, target],
      evidenceAt: now - 2,
    }
    const withBoth = commit(
      withWeekly,
      mark(withWeekly, 'short', shortUntil, 'latest-evidence', now - 1),
    )
    const result = applyLimitsCommands(withBoth, [clearBoth], context)

    expect(result.snapshot.tombstones.map(({ key }) => key.window)).toEqual([
      '7d',
    ])
    expect({
      windowsAfterClear: result.snapshot.marks.map((mark) => mark.key.window),
      windowsAfterShortReset: reload(result.snapshot, shortUntil + 1).marks.map(
        (mark) => mark.key.window,
      ),
    }).toEqual({ windowsAfterClear: ['5h'], windowsAfterShortReset: [] })
  })

  test('newer mark evidence survives an older clear in either commit order', () => {
    const initial = empty()
    const older = { ...clear(initial, 'older-clear'), evidenceAt: now - 2 }
    const newer = mark(
      initial,
      'newer-mark',
      now + 60_000,
      'latest-evidence',
      now - 1,
    )

    const markFirst = commit(initial, newer)
    const clearLast = applyLimitsCommands(markFirst, [older], context)
    expect(clearLast.outcomes[0]?.reason).toBe('newer-evidence')
    expect(clearLast.snapshot.marks).toEqual(markFirst.marks)

    const clearFirst = reload(commit(initial, older))
    const markLast = applyLimitsCommands(clearFirst, [newer], context)
    const evidence = (snapshot: Snapshot) =>
      snapshot.marks.flatMap(({ entries }) =>
        entries.map(({ evidenceAt, until }) => ({ evidenceAt, until })),
      )
    expect({
      status: markLast.outcomes[0]?.status,
      reason: markLast.outcomes[0]?.reason,
      evidence: evidence(markLast.snapshot),
    }).toEqual({
      status: 'committed',
      reason: undefined,
      evidence: evidence(clearLast.snapshot),
    })
  })

  test('expired newer evidence does not let a delayed older mark start a hold', () => {
    const initial = empty()
    const delayed = mark(
      initial,
      'delayed',
      now + 60 * 60_000,
      'latest-evidence',
      now - 2,
    )
    const shortUntil = now + 30_000
    const live = commit(
      initial,
      mark(initial, 'newer', shortUntil, 'latest-evidence', now - 1),
    )
    const afterExpiry = shortUntil + 1
    const expired = reload(live, afterExpiry)
    expect(expired.marks).toEqual([])

    const result = applyLimitsCommands(expired, [delayed], {
      ...context,
      now: afterExpiry,
    })
    expect({
      status: result.outcomes[0]?.status,
      holdDeadlines: result.snapshot.marks.flatMap(({ entries }) =>
        entries.map(({ until }) => until),
      ),
    }).toEqual({ status: 'committed', holdDeadlines: [] })

    const loaded = reload(result.snapshot, afterExpiry)
    expect(
      applyLimitsCommands(
        loaded,
        [
          mark(
            loaded,
            'old-reading',
            afterExpiry + 1_000,
            'latest-evidence',
            now - 2,
          ),
        ],
        { ...context, now: afterExpiry },
      ).snapshot.marks,
    ).toEqual([])
    expect(
      applyLimitsCommands(
        loaded,
        [
          mark(
            loaded,
            'new-reading',
            afterExpiry + 1_000,
            'latest-evidence',
            afterExpiry,
          ),
        ],
        { ...context, now: afterExpiry },
      ).snapshot.marks[0]?.entries[0]?.until,
    ).toBe(afterExpiry + 1_000)
  })

  for (const law of ['overwrite', 'latest-evidence'] as const) {
    test(`${law}: long-short-expiry and long-zero leave no mark through publication and reload`, () => {
      let snapshot = empty()
      snapshot = commit(snapshot, mark(snapshot, 'long', 10000, law))
      snapshot = reload(snapshot)
      snapshot = commit(snapshot, mark(snapshot, 'short', 2000, law))
      expect(reload(snapshot).marks[0]!.entries).toEqual([entry(2000, 1, 2)])
      expect(reload(snapshot, 2000).marks).toEqual([])
      expect(reload(reload(snapshot, 2000), 3000).marks).toEqual([])
      snapshot = empty()
      snapshot = commit(snapshot, mark(snapshot, 'long', 10000, law))
      snapshot = commit(reload(snapshot), mark(snapshot, 'zero', 0, law))
      expect(snapshot.marks).toEqual([])
      expect(reload(snapshot).marks).toEqual([])
    })
  }

  test('max-until keeps the later deadline and removes dominated contributions', () => {
    let snapshot = empty()
    snapshot = commit(snapshot, mark(snapshot, 'long', 10000, 'max-until'))
    snapshot = commit(snapshot, mark(snapshot, 'short', 2000, 'max-until'))
    expect(reload(snapshot).marks[0]!.entries).toHaveLength(2)
    snapshot = commit(snapshot, mark(snapshot, 'longest', 12000, 'max-until'))
    expect(reload(snapshot).marks[0]!.entries).toEqual([entry(12000, 2, 3)])
  })

  test('access equal eligibilityStateUpdatedAt resolves by revision across reload', () => {
    let snapshot = empty()
    snapshot = commit(snapshot, access(snapshot, 'allowed', true, now))
    snapshot = commit(reload(snapshot), access(snapshot, 'denied', false, now))
    snapshot = commit(snapshot, access(snapshot, 'old-allowed', true, now - 1))
    expect(reload(snapshot).access).toEqual([
      {
        account,
        state: { eligible: false },
        eligibilityStateUpdatedAt: now,
        committedRevision: 2,
      },
    ])
  })

  test('a clear fences a delayed mark but permits post-clear evidence and does not reset access', () => {
    let snapshot = empty()
    const delayed = mark(snapshot, 'delayed', 20000)
    snapshot = commit(snapshot, mark(snapshot, 'long', 10000))
    snapshot = commit(snapshot, access(snapshot, 'denied', false, now))
    snapshot = commit(snapshot, clear(snapshot, 'clear'))
    const result = applyLimitsCommands(reload(snapshot), [delayed], context)
    expect(result.outcomes[0]!.reason).toBe('cleared')
    expect(result.snapshot.marks).toEqual([])
    expect(result.snapshot.access[0]!.state).toEqual({ eligible: false })
    snapshot = commit(result.snapshot, mark(result.snapshot, 'fresh', 3000))
    expect(reload(snapshot).marks[0]!.entries).toEqual([entry(3000, 3, 4)])
  })

  test('automatic stale headroom cannot clear newer exhaustion', () => {
    let snapshot = empty()
    const staleClear = { ...clear(snapshot, 'headroom'), evidenceAt: now }
    snapshot = commit(
      snapshot,
      mark(snapshot, 'exhausted', 10000, 'overwrite', now + 1),
    )
    const result = applyLimitsCommands(snapshot, [staleClear], context)
    expect(result.outcomes[0]!.reason).toBe('newer-evidence')
    expect(result.snapshot).toEqual(snapshot)
  })

  test('clear coverage and key encoding keep scope, window, namespace and incarnation separate', () => {
    let snapshot = empty()
    const other = {
      ...mark(snapshot, 'model', 10000),
      scope: { kind: 'model', model: 'claude' } as const,
    }
    snapshot = commit(snapshot, mark(snapshot, 'pool', 10000))
    snapshot = commit(snapshot, other)
    snapshot = commit(snapshot, clear(snapshot, 'clear-pool'))
    expect(snapshot.marks.map((m) => m.key.scope)).toEqual([
      { kind: 'model', model: 'claude' },
    ])
    const keys = [
      { ...target, account },
      {
        ...target,
        account,
        scope: { kind: 'family', family: 'claude' } as const,
      },
      {
        ...target,
        account,
        scope: { kind: 'model', model: 'claude' } as const,
      },
      { ...target, account, window: '7d' },
      { ...target, account: { ...account, namespace: 'other' } },
      { ...target, account: { ...account, incarnation: '2' } },
    ]
    expect(new Set(keys.map(timedMarkKeyId)).size).toBe(keys.length)
  })

  test('stable producer and operation ids deduplicate without reallocating a revision', () => {
    const command = mark(empty(), 'same-id', 10000)
    const snapshot = commit(empty(), command)
    const duplicate = applyLimitsCommands(reload(snapshot), [command], context)
    expect(duplicate.outcomes[0]!).toEqual({
      producerId: 'p1',
      operationId: 'same-id',
      status: 'duplicate',
      revision: 1,
    })
    expect(duplicate.snapshot).toEqual(snapshot)
    const otherProducer = { ...command, producerId: 'p2' }
    expect(commit(snapshot, otherProducer).revision).toBe(2)
  })

  test('authoritative binding inputs reject replacement but authorize a refresh or learned identity', () => {
    const command = mark(empty(), 'observed', 10000)
    const replacement = { ...binding, identity: 'wire-b' }
    expect(
      applyLimitsCommands(empty(), [command], {
        ...context,
        bindings: [replacement],
      }).outcomes[0]!.reason,
    ).toBe('identity-replaced')
    expect(
      applyLimitsCommands(empty(), [command], {
        ...context,
        bindings: [{ ...binding, account: { ...account, incarnation: '2' } }],
      }).outcomes[0]!.status,
    ).toBe('rejected')
    const refreshed = { ...binding, credentialEpoch: 'epoch-2' }
    expect(
      applyLimitsCommands(empty(), [command], {
        ...context,
        bindings: [refreshed],
      }).outcomes[0]!.reason,
    ).toBe('credential-epoch')
    expect(
      applyLimitsCommands(empty(), [command], {
        ...context,
        bindings: [refreshed],
        authorizeEpoch: () => true,
      }).outcomes[0]!.status,
    ).toBe('committed')
    const unknown = { ...command, binding: { ...binding, identity: undefined } }
    expect(
      applyLimitsCommands(empty(), [unknown], context).outcomes[0]!.status,
    ).toBe('committed')
  })

  test('merge is immutable and refuses future bases, foreign namespaces and law changes', () => {
    const initial = empty()
    const before = JSON.stringify(initial)
    const command = mark(initial, 'mark', 10000)
    const result = applyLimitsCommands(initial, [command], context)
    expect(JSON.stringify(initial)).toBe(before)
    expect(
      applyLimitsCommands(initial, [{ ...command, baseRevision: 1 }], context)
        .outcomes[0]!.reason,
    ).toBe('future-revision')
    expect(
      applyLimitsCommands(
        initial,
        [
          {
            ...command,
            binding: {
              ...binding,
              account: { ...account, namespace: 'foreign' },
            },
          },
        ],
        context,
      ).outcomes[0]!.reason,
    ).toBe('wrong-namespace')
    expect(
      applyLimitsCommands(
        result.snapshot,
        [mark(result.snapshot, 'new-law', 20000, 'max-until')],
        context,
      ).outcomes[0]!.reason,
    ).toBe('merge-law-conflict')
  })
})

describe('namespace tombstones and bounded history', () => {
  test('a longer max-until mark with older evidence cannot hide a newer mark from a dated clear', () => {
    const initial = empty()
    const base = commit(initial, access(initial, 'access', true, now))
    const newer = mark(base, 'newer', now + 100_000, 'max-until', now - 10)
    const older = mark(base, 'older', now + 200_000, 'max-until', now - 20)
    const withMarks = reload(commit(commit(base, newer), older))
    const result = applyLimitsCommands(
      withMarks,
      [{ ...clear(withMarks, 'dated-clear'), evidenceAt: now - 15 }],
      context,
    )
    expect({
      reason: result.outcomes[0]?.reason,
      deadlines: result.snapshot.marks.flatMap(({ entries }) =>
        entries.map(({ until }) => until),
      ),
    }).toEqual({
      reason: 'newer-evidence',
      deadlines: [now + 100_000, now + 200_000],
    })
  })

  test('the watermark bounds expired evidence after 3000 keys and unrelated commits', () => {
    const initial = empty()
    const keyCount = 3000
    const firstRetainedRevision = keyCount - LIMITS_HISTORY_BOUND + 1
    const snapshot: Snapshot = {
      ...initial,
      revision: keyCount,
      lowWatermark: firstRetainedRevision,
      marks: Array.from({ length: keyCount }, (_, i) => ({
        key: { ...target, account, window: `window-${i}` },
        mergeLaw: 'latest-evidence',
        entries: [entry(now + 1, i, i + 1)],
      })),
      operationIds: Array.from({ length: LIMITS_HISTORY_BOUND }, (_, i) => ({
        producerId: 'p1',
        operationId: `mark-${i}`,
        revision: firstRetainedRevision + i,
      })),
    }
    const expired = reload(snapshot, now + 1)
    const unrelated = 256
    const commands = Array.from({ length: unrelated }, (_, i) =>
      access(expired, `unrelated-access-${i}`, false, now + 1),
    )
    const result = applyLimitsCommands(expired, commands, {
      ...context,
      now: now + 1,
    })
    const stored: StoredLimitsNamespace<Access> = result.snapshot
    expect(stored.marks).toEqual([])
    expect(stored.lowWatermark).toBe(firstRetainedRevision + unrelated)
    expect(stored.expiredLatestEvidence).toHaveLength(
      keyCount - stored.lowWatermark,
    )
    expect(stored.expiredLatestEvidence?.[0]?.entry.committedRevision).toBe(
      stored.lowWatermark + 1,
    )
  })

  test('successive clears keep both newer-evidence and newer-revision fences', () => {
    const initial = empty()
    const first = commit(initial, {
      ...clear(initial, 'newer-evidence'),
      evidenceAt: now - 1,
    })
    const second = reload(
      commit(first, { ...clear(first, 'newer-revision'), evidenceAt: now - 3 }),
    )
    expect(second.tombstones.map(({ revision }) => revision)).toEqual([1, 2])
    for (const [base, evidenceAt, expected] of [
      [initial, now - 2, 'cleared'],
      [first, now - 3, 'cleared'],
      [first, now - 2, undefined],
    ] as const) {
      const result = applyLimitsCommands(
        second,
        [mark(base, 'delayed', now + 1000, 'latest-evidence', evidenceAt)],
        context,
      )
      expect(result.outcomes[0]?.reason).toBe(expected)
      expect(result.snapshot.marks).toHaveLength(expected ? 0 : 1)
    }
  })

  test('a restored undated fence checks the original observation revision', () => {
    const initial = empty()
    const legacy = commit(initial, clear(initial, 'manual'))
    const later = commit(
      { ...initial, revision: 1 },
      {
        ...clear(initial, 'older-evidence'),
        evidenceAt: now - 2,
      },
    )
    const withMark = commit(
      later,
      mark(initial, 'delayed', now + 1000, 'latest-evidence', now - 1),
    )
    expect(withMark.marks[0]?.entries[0]?.baseRevision).toBe(2)
    expect(
      reload({
        ...withMark,
        tombstones: [...legacy.tombstones, ...withMark.tombstones],
      }).marks,
    ).toEqual([])
  })

  test('schema-1 snapshots without evidence metadata keep legacy fences and expiry behaviour', () => {
    const initial = empty()
    const oldClear = { key: { ...target, account }, revision: 2 }
    const oldSnapshot = { ...initial, revision: 2, tombstones: [oldClear] }
    const loaded = new EnvelopeGuard(account.namespace).decode(
      JSON.parse(JSON.stringify(oldSnapshot)),
    )
    expect(loaded.replacement).toBeUndefined()
    expect(loaded.snapshot).toEqual(oldSnapshot)

    const newerButDelayed = mark(
      initial,
      'delayed',
      now + 1000,
      'latest-evidence',
      now + 1,
    )
    const delayed = applyLimitsCommands(
      loaded.snapshot!,
      [newerButDelayed],
      context,
    )
    expect(delayed.outcomes[0]?.reason).toBe('cleared')
    expect(delayed.snapshot.marks).toEqual([])

    const older = mark(
      oldSnapshot,
      'older',
      now + 1000,
      'latest-evidence',
      now - 1,
    )
    // The earlier writer expired and dropped the winner, so the new reader
    // cannot infer any evidence about a key with no surviving history.
    const afterOldExpiry = { ...oldSnapshot, revision: 3 }
    expect(
      applyLimitsCommands(afterOldExpiry, [older], context).snapshot.marks[0]
        ?.entries[0]?.evidenceAt,
    ).toBe(now - 1)
  })

  test('dropping optional metadata retains the published hold and the legacy clear fence', () => {
    const initial = empty()
    const cleared = commit(initial, {
      ...clear(initial, 'dated'),
      evidenceAt: now - 2,
    })
    const newer = mark(initial, 'newer', now + 1000, 'latest-evidence', now - 1)
    const active = commit(cleared, newer)
    const archivedKey = { ...target, window: '7d' }
    const stored: StoredLimitsNamespace<Access> = commit(active, {
      ...mark(active, 'expired', now, 'latest-evidence'),
      ...archivedKey,
    })
    expect(stored.expiredLatestEvidence).toHaveLength(1)

    // A writer that serializes only fields it knows can lose the new history,
    // but it still writes the accepted live mark and the original clear fence.
    const { expiredLatestEvidence, ...legacy } = stored
    const rewritten = reload({
      ...legacy,
      marks: legacy.marks.map((mark) => ({
        ...mark,
        entries: mark.entries.map(
          ({ until, evidenceAt, baseRevision, committedRevision }) => ({
            until,
            evidenceAt,
            baseRevision,
            committedRevision,
          }),
        ),
      })),
      tombstones: legacy.tombstones.map(({ key, revision }) => ({
        key,
        revision,
      })),
    })
    const legacyResult = applyLimitsCommands(
      rewritten,
      [mark(initial, 'stale', now + 10_000, 'latest-evidence', now - 3)],
      context,
    )
    expect(legacyResult.outcomes[0]?.reason).toBe('cleared')
    expect(legacyResult.snapshot.marks[0]?.entries[0]?.until).toBe(now + 1000)
    const delayed = {
      ...mark(initial, 'old-delayed', now + 10_000, 'latest-evidence', now - 3),
      ...archivedKey,
    }
    expect(commit(rewritten, delayed).marks).toHaveLength(2)
    expect(commit(stored, delayed).marks).toHaveLength(1)
  })

  test('one key keeps at most one expired winner and bounds its clear history', () => {
    let snapshot = empty()
    for (let i = 0; i <= LIMITS_HISTORY_BOUND; i++) {
      snapshot = commit(snapshot, {
        ...clear(snapshot, `clear-${i}`),
        evidenceAt: now - i,
        cause: 'payment-balance',
      })
      snapshot = commit(
        snapshot,
        mark(snapshot, `expiry-${i}`, now, 'latest-evidence', now + i),
      )
    }
    const stored: StoredLimitsNamespace<Access> = reload(snapshot)
    expect(stored.marks).toEqual([])
    expect(stored.tombstones).toHaveLength(LIMITS_HISTORY_BOUND)
    expect(stored.operationIds).toHaveLength(LIMITS_HISTORY_BOUND)
    expect(stored.expiredLatestEvidence).toHaveLength(1)
    expect(stored.expiredLatestEvidence?.[0]?.entry.evidenceAt).toBe(
      now + LIMITS_HISTORY_BOUND,
    )
  })

  test('a restored tombstone removes lower-based entries even if committed later', () => {
    const initial = empty()
    const retained = commit(initial, clear(initial, 'clear'))
    let present: Snapshot = {
      ...empty(),
      generation: 'present-generation',
      revision: 2,
    }
    present = commit(present, {
      ...mark(present, 'stale-long', 10000, 'max-until'),
      baseRevision: 0,
    })
    present = commit(present, mark(present, 'fresh-short', 2000, 'max-until'))
    const merged = pruneLimitsNamespace(
      { ...present, tombstones: retained.tombstones },
      now,
    )
    expect(merged.generation).toBe('present-generation')
    expect(merged.revision).toBe(4)
    expect(merged.tombstones).toEqual(retained.tombstones)
    expect(merged.marks[0]!.entries).toEqual([entry(2000, 3, 4)])
    expect(reload(merged, 2000).marks).toEqual([])
  })

  // 3,000 full commit-and-prune passes take about 2.2 s locally on Bun 1.3.14,
  // but 2.4 to 5.0 s on shared GitHub runners, against Bun's 5 s default.
  // The work is the point of the test, so it gets room instead of fewer commands.
  test('3000 commands bound tombstones and operation ids, advance watermark and reject stale bases', () => {
    let snapshot = empty()
    for (let i = 0; i < 3000; i++) {
      const command = {
        ...clear(snapshot, `clear-${i}`),
        keys: [{ ...target, window: `window-${i}` }],
      }
      snapshot = commit(snapshot, command)
    }
    snapshot = reload(snapshot)
    expect(snapshot.revision).toBe(3000)
    expect(snapshot.tombstones).toHaveLength(LIMITS_HISTORY_BOUND)
    expect(snapshot.operationIds).toHaveLength(LIMITS_HISTORY_BOUND)
    expect(snapshot.lowWatermark).toBe(1977)
    expect(snapshot.tombstones[0]!.revision).toBe(1977)
    const stale = {
      ...mark(snapshot, 'stale', 10000),
      baseRevision: snapshot.lowWatermark - 1,
      window: 'window-0',
    }
    const rejected = applyLimitsCommands(snapshot, [stale], context)
    expect(rejected.outcomes[0]!.reason).toBe('below-watermark')
    expect(rejected.snapshot.marks).toEqual([])
    const boundary = {
      ...mark(snapshot, 'boundary', 2000),
      baseRevision: snapshot.lowWatermark,
    }
    expect(commit(snapshot, boundary).marks[0]!.entries[0]!.until).toBe(2000)
  }, 20_000)

  test('operation-id compaction alone advances the watermark', () => {
    let snapshot = empty()
    for (let i = 0; i <= LIMITS_HISTORY_BOUND; i++) {
      snapshot = commit(snapshot, mark(snapshot, `mark-${i}`, 10000))
    }
    expect(snapshot.tombstones).toEqual([])
    expect(snapshot.operationIds).toHaveLength(LIMITS_HISTORY_BOUND)
    expect(snapshot.lowWatermark).toBe(2)
    const stale = { ...mark(snapshot, 'forgotten-op', 2000), baseRevision: 1 }
    expect(
      applyLimitsCommands(snapshot, [stale], context).outcomes[0]!.reason,
    ).toBe('below-watermark')
  })

  test('one clear exceeding the tombstone bound leaves a usable revision at its watermark', () => {
    const command = {
      ...clear(empty(), 'many-keys'),
      keys: Array.from({ length: LIMITS_HISTORY_BOUND + 1 }, (_, i) => ({
        ...target,
        window: `${i}`,
      })),
    }
    const snapshot = commit(empty(), command)
    expect(snapshot.tombstones).toHaveLength(LIMITS_HISTORY_BOUND)
    expect(snapshot.operationIds).toHaveLength(1)
    expect(snapshot.lowWatermark).toBe(2)
    expect(snapshot.revision).toBe(2)
    const stale = { ...mark(snapshot, 'stale', 10000), baseRevision: 1 }
    expect(
      applyLimitsCommands(snapshot, [stale], context).outcomes[0]!.reason,
    ).toBe('below-watermark')
    expect(commit(snapshot, mark(snapshot, 'fresh', 2000)).revision).toBe(3)
  })
})
