import { describe, expect, it } from 'vitest';
import { InMemoryStore } from '../platform/store.js';
import { createBuildStatusAssembler } from './build-status.js';

async function pulledGame() {
  const store = new InMemoryStore();
  await store.upsertUser({ uid: 'g:ada' });
  await store.upsertUser({ uid: 'g:eve' });
  const first = await store.allocateJobId();
  await store.createSubmission(first, 'g:ada', 'Sky Dodge');
  await store.setSubmissionSlug(first, 'sky-dodge');
  const at = (await store.getSubmission(first))!.createdAt;
  await store.ensureGameAccess('sky-dodge', 'g:ada', at, at);
  await new Promise((resolve) => setTimeout(resolve, 2));
  const latest = await store.allocateJobId();
  await store.createSubmission(latest, 'g:ada', 'Sky Dodge');
  await store.setSubmissionSlug(latest, 'sky-dodge');
  await store.setModerationBlocked(latest, '2026-12-01T00:00:00.000Z');
  const assembler = createBuildStatusAssembler({ store, now: () => Date.now(), isPresenceEventText: () => false });
  return { store, first, latest, assembler };
}

describe('takenDown on a status poll', () => {
  it('tells a member the game was taken down, with no moderation detail', async () => {
    const { latest, assembler } = await pulledGame();
    const status = await assembler.attachBuildEvents({ status: 'ready' }, latest, 'en', 'g:ada');
    expect(status.takenDown).toBe(true);
    expect(JSON.stringify(status)).not.toContain('2026-12-01');
  });

  it('says nothing to a token holder who is not a member', async () => {
    const { latest, assembler } = await pulledGame();
    expect((await assembler.attachBuildEvents({ status: 'ready' }, latest, 'en', 'g:eve')).takenDown).toBeUndefined();
    expect((await assembler.attachBuildEvents({ status: 'ready' }, latest, 'en')).takenDown).toBeUndefined();
  });

  it('tells a member polling an older round of a pulled game', async () => {
    const { first, assembler } = await pulledGame();
    expect((await assembler.attachBuildEvents({ status: 'ready' }, first, 'en', 'g:ada')).takenDown).toBe(true);
  });

  it('notices a later takedown within a minute, though older history is cached', async () => {
    const { store, first, latest } = await pulledGame();
    await store.setModerationBlocked(latest, null);
    let clock = Date.now();
    const assembler = createBuildStatusAssembler({ store, now: () => clock, isPresenceEventText: () => false });
    expect((await assembler.attachBuildEvents({ status: 'ready' }, first, 'en', 'g:ada')).takenDown).toBeUndefined();
    await store.setModerationBlocked(latest, '2026-12-01T00:00:00.000Z');
    clock += 61_000;
    expect((await assembler.attachBuildEvents({ status: 'ready' }, first, 'en', 'g:ada')).takenDown).toBe(true);
  });

  it('leaves the flag off a game that was never taken down', async () => {
    const { store, latest, assembler } = await pulledGame();
    await store.setModerationBlocked(latest, null);
    const status = await assembler.attachBuildEvents({ status: 'ready' }, latest, 'en', 'g:ada');
    expect(status).not.toHaveProperty('takenDown');
  });
});
