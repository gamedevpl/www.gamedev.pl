import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../platform/app.js';
import { opsHeaders, opsTestVerifier, opsUrl } from '../platform/ops-console.fixture.js';
import type { GamesStore, VersionManifest } from '../delivery/games-store.js';
import { InMemoryStore } from '../platform/store.js';

const JOB = 1_000_391;
const AT = '2026-12-06T13:09:46.000Z';
const admin = opsHeaders('g:boss');

// Publish v1 never gated, preview v2 green.
async function setup(opts: { sealed?: boolean } = {}) {
  const store = new InMemoryStore();
  await store.upsertUser({ uid: 'g:boss' });
  await store.createSubmission(JOB, 'g:creator', 'Neon');
  await store.setSubmissionSlug(JOB, 'neon');
  await store.recordJobTransition(JOB, { to: 'building', at: AT, by: 'agent', reason: 'channel_signal' });
  if (!opts.sealed) {
    await store.setSubmissionDeliveredVersion(JOB, 'v1');
    await store.recordJobTransition(JOB, { to: 'submitted', at: AT, by: 'agent', reason: 'sources_delivered' });
  }
  await store.setSubmissionPreviewVersion(JOB, 'v2');
  if (opts.sealed) {
    await store.recordJobTransition(JOB, { to: 'ready_for_review', at: AT, by: 'gate', reason: 'preview_gate_green' });
  }
  const generation = (await store.getSubmission(JOB))!.roundGeneration ?? 1;
  const manifests: Record<string, Partial<VersionManifest>> = {
    v1: { version: 'v1', createdAt: AT, jobId: JOB, roundGeneration: generation, deliveryMode: 'publish' },
    v2: {
      version: 'v2',
      createdAt: '2026-12-06T13:11:20.000Z',
      jobId: JOB,
      roundGeneration: opts.sealed ? 1 : generation,
      deliveryMode: 'preview',
      previewGate: { green: true, ranAt: '2026-12-06T13:15:30.000Z' },
      sourceFiles: ['SPEC.md', 'game.ts'],
    },
  };
  const putCandidateSources = vi.fn(async (input: { mode?: string }) => {
    manifests.v3 = { version: 'v3', createdAt: AT, jobId: JOB, deliveryMode: input.mode as 'publish' };
    return { version: 'v3', manifest: {} };
  });
  const gamesStore = {
    getManifest: async (_slug: string, version: string) => manifests[version] ?? null,
    getSourceFile: async (_slug: string, _version: string, path: string) => `// ${path}`,
    putCandidateSources,
    listVersions: async () => Object.values(manifests),
    clearGateCrash: async () => null,
  } as unknown as GamesStore;
  const gate = vi.fn(async () => ({ buildId: 'build-op' }));
  const app = await buildApp({
    store,
    sessionSecret: 'dev-session-secret-change-me',
    adminUids: 'g:boss',
    opsConsole: { verifier: opsTestVerifier },
    submissionRoutes: { agentChannel: { gamesStore, onSourcesDelivered: gate } },
  });
  return { app, store, gate, putCandidateSources };
}

describe('POST /api/admin/jobs/:jobId/regate', () => {
  it('promotes a green preview to a gated publish candidate, with an audit entry', async () => {
    const { app, store, gate, putCandidateSources } = await setup();
    const response = await app.inject({
      method: 'POST',
      url: opsUrl(`/api/admin/jobs/${JOB}/regate`),
      headers: admin,
      payload: { version: 'v2' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ ok: true, fromVersion: 'v2', version: 'v3', copied: true });
    expect(putCandidateSources).toHaveBeenCalledWith(expect.objectContaining({ mode: 'publish', origin: 'seal' }));
    expect(gate).toHaveBeenCalledWith({ jobId: JOB, slug: 'neon', version: 'v3' });
    const after = (await store.getSubmission(JOB))!;
    expect(after.deliveredVersion).toBe('v3');
    expect(after.previewVersion).toBe('v3');
    expect(after.state).toBe('submitted');
    expect(after.transitions?.at(-1)).toMatchObject({ by: 'operator', reason: 'operator_regate:v2->v3' });
    expect(after.costs?.some((cost) => cost.ref === 'build-op' && cost.version === 'v3')).toBe(true);
    await app.close();
  });

  it('restarts the gate of a publish delivery in place', async () => {
    const { app, gate, putCandidateSources } = await setup();
    const response = await app.inject({
      method: 'POST',
      url: opsUrl(`/api/admin/jobs/${JOB}/regate`),
      headers: admin,
      payload: { version: 'v1' },
    });
    expect(response.json()).toMatchObject({ ok: true, version: 'v1', copied: false });
    expect(putCandidateSources).not.toHaveBeenCalled();
    expect(gate).toHaveBeenCalledWith({ jobId: JOB, slug: 'neon', version: 'v1' });
    await app.close();
  });

  it('reopens a preview-only round sealed in ready_for_review', async () => {
    const { app, store } = await setup({ sealed: true });
    const response = await app.inject({
      method: 'POST',
      url: opsUrl(`/api/admin/jobs/${JOB}/regate`),
      headers: admin,
      payload: { version: 'v2' },
    });
    expect(response.statusCode).toBe(200);
    expect((await store.getSubmission(JOB))!.state).toBe('submitted');
    await app.close();
  });

  it('names the body it wants', async () => {
    const { app } = await setup();
    const response = await app.inject({ method: 'POST', url: opsUrl(`/api/admin/jobs/${JOB}/regate`), headers: admin });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: 'version_required', hint: expect.stringContaining('version') });
    await app.close();
  });
});

describe('GET /api/admin/jobs/:jobId/timeline', () => {
  it('shows the never-started publish gate and why publish refuses', async () => {
    const { app } = await setup();
    const response = await app.inject({
      method: 'GET',
      url: opsUrl(`/api/admin/jobs/${JOB}/timeline`),
      headers: admin,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.versions.map((entry: { version: string }) => entry.version)).toEqual(['v1', 'v2']);
    expect(body.warnings.map((warning: { code: string }) => warning.code)).toEqual([
      'publish_gate_not_started',
      'preview_supersedes_delivery',
    ]);
    expect(body.publish).toMatchObject({ ok: false, error: 'not_ready_for_review', hint: expect.any(String) });
    await app.close();
  });
});

describe('publish refusals', () => {
  it('carry the state and a next step', async () => {
    const { app } = await setup();
    const response = await app.inject({
      method: 'POST',
      url: opsUrl(`/api/admin/jobs/${JOB}/publish`),
      headers: admin,
      payload: { expectedVersion: 'v2' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: 'not_ready_for_review',
      state: 'submitted',
      deliveredVersion: 'v1',
      previewVersion: 'v2',
      hint: expect.stringContaining('regate'),
    });
    await app.close();
  });
});
