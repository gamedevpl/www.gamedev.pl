import { describe, expect, it } from 'vitest';
import { harness } from './dream-job.harness.js';
import { DREAMS_OFFER_TEXT_EN } from './dream-offer.js';

// Background studio posts hand their row to the push hook.
describe('dream job studio replies', () => {
  it('hands a posted proposal to onStudioReply with the owner and stored row', async () => {
    const { store, run, replies } = await harness({});
    expect(await run()).toBe('posted');
    const [stored] = await store.listCreatorMessages(7);
    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({ uid: 'g:owner', message: { text: stored!.text, createdAt: stored!.createdAt } });
    expect(replies[0]!.record.jobId).toBe(7);
  });

  it('hands the one-time sketch offer to onStudioReply, and only once', async () => {
    const { store, run, replies } = await harness({ hud: [], sources: { 'CAPTURE.json': null } });
    expect(await run({ screenshotPath: undefined })).toBe('no_capture');
    await store.setSubmissionPreviewVersion(7, 'v2');
    expect(await run({ version: 'v2', screenshotPath: undefined })).toBe('no_capture');
    expect(replies.map((r) => r.message.text)).toEqual([DREAMS_OFFER_TEXT_EN]);
  });

  it('stays silent when nothing was posted', async () => {
    const { run, replies } = await harness({ limits: { dreamsPaused: true } });
    expect(await run()).not.toBe('posted');
    expect(replies).toEqual([]);
  });

  it('addresses the sketch offer to the current owner after a transfer', async () => {
    const { store, run, replies } = await harness({ hud: [], sources: { 'CAPTURE.json': null } });
    const at = new Date().toISOString();
    await store.setSubmissionSlug(7, 'parcel-run');
    await store.upsertUser({ uid: 'g:newowner' });
    await store.ensureGameAccess('parcel-run', 'g:owner', at, at);
    await store.recordSettledOwner('parcel-run', 'g:newowner', 999, at, at);
    expect(await run({ screenshotPath: undefined })).toBe('no_capture');
    expect(replies.map((r) => r.uid)).toEqual(['g:newowner']);
  });
});
