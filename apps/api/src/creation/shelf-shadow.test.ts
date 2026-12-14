import { describe, expect, it } from 'vitest';
import { judgeShelfShadow, recordShelfShadow } from './shelf-shadow.js';
import { buildShelfDocument, SHELF_VERSION, tombstoneShelf } from '../store/records/shelf.js';
import type { SubmissionRecord } from '../store/records/submission.js';

const record = (jobId: number, extra: Partial<SubmissionRecord> = {}): SubmissionRecord =>
  ({
    jobId,
    ownerUid: 'g:owner',
    createdAt: `2026-09-0${jobId}T00:00:00.000Z`,
    title: `Round ${jobId}`,
    ...extra,
  }) as SubmissionRecord;

const at = '2026-09-13T00:00:00.000Z';

describe('judgeShelfShadow', () => {
  const source = [record(1, { slug: 'sky' }), record(2, { slug: 'dunes' })];
  const shelf = buildShelfDocument(source, at);

  it('matches a shelf built from the same rounds', () => {
    expect(judgeShelfShadow(shelf, source, 2)).toMatchObject({ verdict: 'match' });
  });

  it('names why a shelf was unusable rather than reporting one failure for all of them', () => {
    expect(judgeShelfShadow(null, source, 2).verdict).toBe('absent');
    expect(judgeShelfShadow({ ...shelf, version: SHELF_VERSION + 1 }, source, 2).verdict).toBe('version');
    expect(judgeShelfShadow({ ...shelf, truncated: true }, source, 2).verdict).toBe('truncated');
    expect(judgeShelfShadow(shelf, source, 3).verdict).toBe('count');
  });

  it('rejects a missing hidden round even when the tip agrees', () => {
    const rows = [record(1, { slug: 'sky' }), record(2, { slug: 'sky' })];
    const built = buildShelfDocument(rows, at, 2);
    const short = { ...built, rounds: built.rounds.slice(0, 1) };
    expect(judgeShelfShadow(short, rows, 2, 2).verdict).toBe('count');
  });

  it('catches a same-count difference the count guard cannot see', () => {
    const drifted = buildShelfDocument(
      [record(1, { slug: 'sky', title: 'Renamed' }), record(2, { slug: 'dunes' })],
      at,
    );

    expect(judgeShelfShadow(drifted, source, 2).verdict).toBe('collapse');
  });

  it('catches a drift in every tip field a shelf response serves', () => {
    // Each of these reaches the creator's screen.
    const drifts: Array<Partial<SubmissionRecord>> = [
      { title: 'Renamed' },
      { publishedAt: '2026-09-12T00:00:00.000Z' },
      { previewVersion: 'v9' },
      { deliveredVersion: 'v9' },
      { draftSharedAt: '2026-09-12T00:00:00.000Z' },
      { lastStatus: 'needs_changes' },
      { createdAt: '2026-09-09T00:00:00.000Z' },
    ];
    for (const drift of drifts) {
      const one = [record(1, { slug: 'sky', ...drift }), record(2, { slug: 'dunes' })];
      expect(judgeShelfShadow(buildShelfDocument(one, at), source, 2).verdict).toBe('collapse');
    }
  });

  it('ignores a difference the collapse would have hidden anyway', () => {
    // deliveryNudges is not mirrored and not read.
    const noisy = [record(1, { slug: 'sky', deliveryNudges: 4 }), record(2, { slug: 'dunes' })];

    expect(judgeShelfShadow(shelf, noisy, 2).verdict).toBe('match');
  });

  it('compares the tip the reader would pick, not the raw round list', () => {
    // Two rounds of one game; order alone is not drift.
    const rounds = [record(1, { slug: 'sky' }), record(2, { slug: 'sky' })];
    const built = buildShelfDocument([...rounds].reverse(), at);

    expect(judgeShelfShadow(built, rounds, 2).verdict).toBe('match');
  });
});

describe('recordShelfShadow', () => {
  const source = [record(1, { slug: 'sky' })];

  it('does not rescan or overwrite a winner after a fenced repair loses', async () => {
    let repaired = 0;
    const unexpected = async () => {
      throw new Error('unexpected rescan');
    };
    const result = await recordShelfShadow(
      { store: { getShelf: unexpected, rebuildShelf: unexpected }, log: { warn: () => {} } },
      'g:owner',
      source,
      1,
      {
        shelf: tombstoneShelf(at, 3),
        repair: async () => {
          repaired++;
          return false;
        },
      },
    );
    expect(result?.verdict).toBe('stale');
    expect(repaired).toBe(1);
  });

  it('logs a mismatch and reports it', async () => {
    const warnings: object[] = [];
    const result = await recordShelfShadow(
      {
        store: { getShelf: async () => null, rebuildShelf: async () => true },
        log: { warn: (context) => warnings.push(context) },
      },
      'g:owner',
      source,
    );

    expect(result?.verdict).toBe('absent');
    expect(warnings).toHaveLength(1);
  });

  it('says nothing when the shelf agrees', async () => {
    const warnings: object[] = [];
    const result = await recordShelfShadow(
      {
        store: {
          getShelf: async () => buildShelfDocument(source, at),
          rebuildShelf: async () => true,
        },
        log: { warn: (context) => warnings.push(context) },
      },
      'g:owner',
      source,
    );

    expect(result?.verdict).toBe('match');
    expect(warnings).toEqual([]);
  });

  it('matches a recipient shelf containing only transferred canonical rounds', async () => {
    const inherited = [record(1, { slug: 'sky', ownerUid: 'g:sender' })];
    const shelf = buildShelfDocument(inherited, at);
    const warnings: object[] = [];
    const result = await recordShelfShadow(
      {
        store: {
          getShelf: async () => shelf,
          rebuildShelf: async () => true,
        },
        log: { warn: (context) => warnings.push(context) },
      },
      'g:recipient',
      inherited,
    );

    expect(result?.verdict).toBe('match');
    expect(warnings).toEqual([]);
  });

  it('never throws into the reader it is shadowing', async () => {
    const warnings: object[] = [];
    const result = await recordShelfShadow(
      {
        store: {
          getShelf: async () => {
            throw new Error('firestore is having a day');
          },
          rebuildShelf: async () => true,
        },
        log: { warn: (context) => warnings.push(context) },
      },
      'g:owner',
      source,
    );

    expect(result).toBeNull();
    expect(warnings).toHaveLength(1);
  });

  // A purely-reading account would stay 'absent' forever without this.
  it('waits for the repair on absent, since unawaited work can be lost', async () => {
    let rebuildOwner: string | undefined;
    let resolveRebuild!: (value: boolean) => void;
    const rebuildDone = new Promise<boolean>((resolve) => {
      resolveRebuild = resolve;
    });
    let settled = false;

    const pending = recordShelfShadow(
      {
        store: {
          getShelf: async () => null,
          rebuildShelf: async (ownerUid: string) => {
            rebuildOwner = ownerUid;
            return rebuildDone;
          },
        },
        log: { warn: () => {} },
      },
      'g:owner',
      source,
    ).then((result) => {
      settled = true;
      return result;
    });

    // The rebuild has started, but recordShelfShadow must still be waiting on it.
    await Promise.resolve();
    await Promise.resolve();
    expect(rebuildOwner).toBe('g:owner');
    expect(settled).toBe(false);

    resolveRebuild(true);
    const result = await pending;
    expect(settled).toBe(true);
    expect(result?.verdict).toBe('absent');
  });

  it('leaves an agreeing shelf alone', async () => {
    let rebuildCalled = false;
    const result = await recordShelfShadow(
      {
        store: {
          getShelf: async () => buildShelfDocument(source, at),
          rebuildShelf: async () => {
            rebuildCalled = true;
            return true;
          },
        },
        log: { warn: () => {} },
      },
      'g:owner',
      source,
    );
    expect(result?.verdict).toBe('match');
    expect(rebuildCalled).toBe(false);
  });

  // Rebuilding cannot un-truncate it, so repairing costs a rebuild per read.
  it('reports a truncated shelf without rebuilding it', async () => {
    let rebuildCalled = false;
    const result = await recordShelfShadow(
      {
        store: {
          getShelf: async () => ({ ...buildShelfDocument(source, at), truncated: true as const }),
          rebuildShelf: async () => {
            rebuildCalled = true;
            return true;
          },
        },
        log: { warn: () => {} },
      },
      'g:owner',
      source,
    );
    expect(result?.verdict).toBe('truncated');
    expect(rebuildCalled).toBe(false);
  });

  // A discard leaves this behind; it must not read as agreement.
  it('repairs a tombstone rather than treating an empty one as a match', async () => {
    let rebuildCalled = false;
    const result = await recordShelfShadow(
      {
        store: {
          getShelf: async () => tombstoneShelf(at, 3),
          rebuildShelf: async () => {
            rebuildCalled = true;
            return true;
          },
        },
        log: { warn: () => {} },
      },
      'g:owner',
      [],
    );
    expect(result?.verdict).toBe('stale');
    expect(rebuildCalled).toBe(true);
  });

  // A pre-ownedCount shelf would otherwise read from source forever.
  it('repairs a shelf left behind by an older version', async () => {
    let rebuildCalled = false;
    const result = await recordShelfShadow(
      {
        store: {
          getShelf: async () => ({ ...buildShelfDocument(source, at), version: SHELF_VERSION - 1 }),
          rebuildShelf: async () => {
            rebuildCalled = true;
            return true;
          },
        },
        log: { warn: () => {} },
      },
      'g:owner',
      source,
    );
    expect(result?.verdict).toBe('version');
    expect(rebuildCalled).toBe(true);
  });

  // Readers serve this document, so drift is wrong answers until rewritten.
  it('repairs a shelf that exists but disagrees', async () => {
    let rebuildCalled = false;
    const result = await recordShelfShadow(
      {
        store: {
          // Document counts a round source lacks: 'count', not 'absent'.
          getShelf: async () => buildShelfDocument([...source, record(2)], at),
          rebuildShelf: async () => {
            rebuildCalled = true;
            return true;
          },
        },
        log: { warn: () => {} },
      },
      'g:owner',
      source,
    );
    expect(result?.verdict).toBe('count');
    expect(rebuildCalled).toBe(true);
  });

  it('reports a rebuild that throws, though the real stores never do', async () => {
    const messages: string[] = [];
    await recordShelfShadow(
      {
        store: {
          getShelf: async () => null,
          rebuildShelf: async () => {
            throw new Error('write refused');
          },
        },
        log: { warn: (_context, message) => messages.push(message ?? '') },
      },
      'g:owner',
      source,
    );

    expect(messages).toContain('shelf repair errored');
  });

  it('reports a rebuild that resolves false, which can also mean a tombstone landed', async () => {
    // The mirror answers false on failure; it never rejects.
    const messages: string[] = [];
    await recordShelfShadow(
      {
        store: {
          getShelf: async () => null,
          rebuildShelf: async () => false,
        },
        log: { warn: (_context, message) => messages.push(message ?? '') },
      },
      'g:owner',
      source,
    );

    expect(messages).toContain('shelf repair did not rebuild');
  });
});
