import { describe, expect, it, vi } from 'vitest';
import { InMemoryStore, type SubmissionRecord } from '../platform/store.js';
import { pngOf } from '../platform/image-size.test.js';
import { createCraftCriticFromEnv, normalizeCraftReview, type CraftCritic } from './craft-critic.js';
import { createCraftCriticTools, type CraftCriticToolsDeps } from './mcp-craft-critic-tools.js';
import type { ToolContext } from './mcp-tool-support.js';

const JOB = 11;
const FILMSTRIP = pngOf(6, 4).toString('base64');
const REF_IMG = pngOf(4, 3).toString('base64');
const CTX = { bearerToken: 'opener' } as unknown as ToolContext;
const RECORD = {
  slug: 'neon-taxi',
  title: 'Neon Taxi',
  spec: 'Drive a neon cab through rainy city streets.',
  roundGeneration: 1,
} as SubmissionRecord;
const OPENER = { jobId: JOB, roundGeneration: 1, exp: Date.parse('2026-10-18T00:00:00Z') / 1000, shell: true };

async function setup(overrides: Partial<CraftCriticToolsDeps> = {}) {
  const store = new InMemoryStore();
  await store.createSubmission(JOB, 'g:owner', 'Neon Taxi');
  await store.appendBuildShot(JOB, { data: REF_IMG, mediaType: 'image/png', label: 'creator-reference' }, 1);
  const review = vi.fn(async () => ({
    verdict: 'revise' as const,
    scores: { gameplay: 4, controls: 4, animation: 5, readability: 6, referenceMatch: 6, uiCraft: 7 },
    blockers: ['Taxi uses 4-way rails instead of smooth arcade steering'],
    fixes: ['Use GameKit.driveArcadeVehicle with vehicles/urban modules'],
  }));
  const critic: CraftCritic = { model: 'gemini-3.8-flash', review };
  const deps: CraftCriticToolsDeps = {
    resolveAuth: async () => ({ jobId: JOB, record: RECORD, claims: { roundGeneration: 1 } }),
    managedOpener: () => OPENER,
    store,
    critic,
    now: () => Date.parse('2026-10-17T00:00:00Z'),
    ...overrides,
  };
  const tools = createCraftCriticTools(deps);
  const call = (args: Record<string, unknown>) => tools.review_craft!.handler(args, CTX);
  return { store, review, call };
}

describe('review_craft MCP tool', () => {
  it('reviews filmstrip + creator reference images and caps at 1 call per round', async () => {
    const { review, call } = await setup();
    const res1 = await call({
      sessionKey: 's1',
      filmstripBase64: FILMSTRIP,
      feelReport: '{"movedTiles":4,"warnings":["Missing damped camera"]}',
      codeSummary: 'sim uses 4-way grid',
    });
    expect(res1.isError).toBeUndefined();
    const out1 = res1.structuredContent as { verdict: string; remaining: number; referenceImagesChecked: number };
    expect(out1.verdict).toBe('revise');
    expect(out1.remaining).toBe(0);
    expect(out1.referenceImagesChecked).toBe(1);
    expect(review).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Neon Taxi',
        referenceImages: [expect.objectContaining({ data: REF_IMG, mediaType: 'image/png' })],
      }),
    );

    const res2 = await call({ sessionKey: 's1', filmstripBase64: FILMSTRIP });
    expect(res2.isError).toBe(true);
    expect(JSON.stringify(res2)).toContain('quota_exhausted');
  });

  it('refuses non-shell or non-managed callers and invalid image payloads', async () => {
    const { call: noShell } = await setup({ managedOpener: () => ({ ...OPENER, shell: false }) });
    const denied = await noShell({ sessionKey: 's1', filmstripBase64: FILMSTRIP });
    expect(denied.isError).toBe(true);
    expect(JSON.stringify(denied)).toContain('not_owner');

    const { call } = await setup();
    const badImg = await call({ sessionKey: 's1', filmstripBase64: Buffer.from('not-a-png').toString('base64') });
    expect(badImg.isError).toBe(true);
    expect(JSON.stringify(badImg)).toContain('invalid_arguments');
  });

  it('degrades gracefully when critic model errors without blocking delivery', async () => {
    const { call } = await setup({
      critic: {
        model: 'gemini-3.8-flash',
        review: async () => {
          throw new Error('timeout');
        },
      },
    });
    const res = await call({ sessionKey: 's1', filmstripBase64: FILMSTRIP });
    expect(res.isError).toBeUndefined();
    expect(res.structuredContent).toMatchObject({ skipped: true, verdict: 'pass', reason: 'critic_unavailable' });
  });

  it('enforces revise verdict when any score < 7 and respects env kill switch', () => {
    const normalized = normalizeCraftReview({
      verdict: 'pass',
      scores: { gameplay: 5, controls: 8, animation: 8, readability: 8, referenceMatch: 8, uiCraft: 8 },
      blockers: [],
      fixes: ['Wire crystals into bomb cooldowns and add 3-act pacing'],
    });
    expect(normalized.verdict).toBe('revise');
    expect(createCraftCriticFromEnv({ MANAGED_CRAFT_CRITIC: 'false', K_SERVICE: 'gamedev-app' })).toBeNull();
    expect(createCraftCriticFromEnv({})).toBeNull();
    expect(createCraftCriticFromEnv({ K_SERVICE: 'gamedev-app' })).not.toBeNull();
  });
});
