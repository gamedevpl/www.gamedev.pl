import { describe, expect, it } from 'vitest';
import type { GamesStore, VersionManifest } from '../delivery/games-store.js';
import { buildRefsForCandidate } from '../delivery/gate-build-identity.js';
import { candidateSince } from '../delivery/gate-crash-retry.js';
import { InMemoryStore } from '../platform/store.js';
import { regateJobVersion } from './job-admin-regate.js';

const JOB = 1_000_465;
const T0 = Date.parse('2026-12-20T17:35:42.892Z');

// Neon: the copy took 8 s, so the run predated its candidate.
describe('operator regate of a green preview', () => {
  it('records the gate run no earlier than the copied candidate', async () => {
    let clock = T0;
    const store = new InMemoryStore();
    await store.createSubmission(JOB, 'g:creator', 'Neon');
    await store.setSubmissionSlug(JOB, 'neon');
    await store.setSubmissionPreviewVersion(JOB, 'v2');
    await store.recordJobTransition(JOB, {
      to: 'ready_for_review',
      at: new Date(T0 - 60_000).toISOString(),
      by: 'gate',
      reason: 'preview_gate_green',
    });
    const manifests: Record<string, Partial<VersionManifest>> = {
      v2: {
        version: 'v2',
        createdAt: new Date(T0 - 600_000).toISOString(),
        jobId: JOB,
        deliveryMode: 'preview',
        previewGate: { green: true, ranAt: new Date(T0 - 60_000).toISOString() },
        sourceFiles: ['game.ts'],
      },
    };
    const gamesStore = {
      getManifest: async (_slug: string, version: string) => manifests[version] ?? null,
      getSourceFile: async () => '// game',
      putCandidateSources: async () => {
        clock += 8_202;
        manifests.v3 = { version: 'v3', createdAt: new Date(clock).toISOString(), jobId: JOB, deliveryMode: 'publish' };
        return { version: 'v3', manifest: {} };
      },
    } as unknown as GamesStore;
    const log = { info: () => {}, error: () => {} };

    const result = await regateJobVersion(
      { store, gamesStore, gateTrigger: async () => ({ buildId: 'build-op' }), now: () => clock, log },
      JOB,
      'g:boss',
      { version: 'v2' },
    );

    expect(result.status).toBe(200);
    const record = (await store.getSubmission(JOB))!;
    const since = candidateSince(manifests.v3!, record.createdAt);
    expect(buildRefsForCandidate(record.costs, since, 'v3')).toEqual(['build-op']);
  });
});
