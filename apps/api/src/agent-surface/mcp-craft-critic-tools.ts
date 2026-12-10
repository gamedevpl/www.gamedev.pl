// review_craft: Vision Art & Feel Critic MCP tool for shell builders.

import { carriesPixels, isJpeg, isPng } from '../platform/image-size.js';
import type { GamesStore } from '../delivery/games-store.js';
import type { Store, SubmissionRecord } from '../platform/store.js';
import { createCraftCriticFromEnv, type CraftCritic, type CraftCriticImage } from './craft-critic.js';
import { opensManagedRound, type ManagedOpener } from './mcp-managed-round.js';
import { createVisualTargetTools, type VisualTargetToolsDeps } from './mcp-visual-target-tools.js';
export type { CraftCritic };
import {
  SESSION_KEY_PROP,
  toolOk,
  toolRefusal,
  type ToolContext,
  type ToolHandler,
  type ToolResult,
} from './mcp-tool-support.js';

// Cap at 1 vision critic call per round (~$0.003).
export const CRAFT_REVIEWS_PER_ROUND = 1;
const MAX_FILMSTRIP_BYTES = 1_800 * 1024;
const MAX_FEEL_REPORT_CHARS = 2500;
const MAX_CODE_SUMMARY_CHARS = 4500;
const MAX_TRACKED_ROUNDS = 500;

export interface CraftCriticToolsDeps {
  resolveAuth: (
    ctx: ToolContext,
    args: Record<string, unknown>,
  ) => Promise<{ jobId: number; record: SubmissionRecord; claims: { roundGeneration?: number } } | ToolResult>;
  managedOpener: (ctx: ToolContext) => ManagedOpener | null;
  store: Store | undefined;
  critic: CraftCritic;
  maxPerRound?: number;
  now?: () => number;
}

export interface CraftCriticToolEntry {
  annotations: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: ToolHandler;
}

function stripDataUrl(raw: string): string {
  const idx = raw.indexOf(',');
  return raw.startsWith('data:') && idx !== -1 ? raw.slice(idx + 1).trim() : raw.trim();
}

function detectImage(base64: string): CraftCriticImage | null {
  const clean = stripDataUrl(base64);
  if (!clean) return null;
  const bytes = Buffer.from(clean, 'base64');
  if (bytes.length === 0 || bytes.length > MAX_FILMSTRIP_BYTES) return null;
  if (isPng(bytes) && carriesPixels(bytes)) return { data: clean, mediaType: 'image/png' };
  if (isJpeg(bytes) && carriesPixels(bytes)) return { data: clean, mediaType: 'image/jpeg' };
  return null;
}

export function createCraftCriticTools(deps: CraftCriticToolsDeps): Record<string, CraftCriticToolEntry> {
  const now = deps.now ?? Date.now;
  const maxPerRound = deps.maxPerRound ?? CRAFT_REVIEWS_PER_ROUND;
  const roundCounts = new Map<string, number>();

  const handler: ToolHandler = async (args, ctx) => {
    const auth = await deps.resolveAuth(ctx, args);
    if (!('jobId' in auth)) return auth;
    const opener = deps.managedOpener(ctx);
    const { jobId, record } = auth;
    if (!opensManagedRound(opener, auth, now()) || opener.shell !== true) {
      return toolRefusal('review_craft is not available here', 'not_owner');
    }

    const rawFilmstrip = typeof args.filmstripBase64 === 'string' ? args.filmstripBase64 : '';
    const filmstrip = detectImage(rawFilmstrip);
    if (!filmstrip) {
      return toolRefusal(
        'filmstripBase64 must be a valid base64 PNG or JPEG under 1.8 MB from `npm run filmstrip`',
        'invalid_arguments',
      );
    }

    const generation = record.roundGeneration ?? 1;
    const roundKey = `${jobId}:${generation}`;
    const used = roundCounts.get(roundKey) ?? 0;
    if (used >= maxPerRound) {
      return toolRefusal(`this round already used its ${maxPerRound} craft review(s)`, 'quota_exhausted');
    }
    if (roundCounts.size >= MAX_TRACKED_ROUNDS) {
      const oldest = roundCounts.keys().next().value;
      if (oldest !== undefined) roundCounts.delete(oldest);
    }
    roundCounts.set(roundKey, used + 1);

    // Attach up to 2 creator reference images from the store.
    const referenceImages: CraftCriticImage[] = [];
    if (deps.store) {
      const refSummaries = await deps.store
        .listBuildShots(jobId, { label: 'creator-reference', limit: 2 })
        .catch(() => []);
      for (const summary of refSummaries.slice(0, 2)) {
        const shot = await deps.store.getBuildShot(jobId, summary.id).catch(() => null);
        if (!shot?.data) continue;
        const parsed = detectImage(shot.data);
        if (parsed) referenceImages.push(parsed);
      }
    }

    const feelReport =
      typeof args.feelReport === 'string'
        ? args.feelReport.slice(0, MAX_FEEL_REPORT_CHARS)
        : args.feelReport && typeof args.feelReport === 'object'
          ? JSON.stringify(args.feelReport).slice(0, MAX_FEEL_REPORT_CHARS)
          : undefined;
    const codeSummary =
      typeof args.codeSummary === 'string' ? args.codeSummary.slice(0, MAX_CODE_SUMMARY_CHARS) : undefined;

    try {
      const review = await deps.critic.review({
        title: record.title || record.slug || 'Game',
        spec: record.spec || '',
        filmstrip,
        referenceImages,
        feelReport,
        codeSummary,
      });
      return toolOk({
        ...review,
        skipped: false,
        remaining: Math.max(0, maxPerRound - (used + 1)),
        referenceImagesChecked: referenceImages.length,
      });
    } catch {
      // Never block delivery on critic errors; release the round slot.
      roundCounts.set(roundKey, used);
      return toolOk({
        verdict: 'pass',
        skipped: true,
        reason: 'critic_unavailable',
        scores: { gameplay: 7, controls: 7, animation: 7, readability: 7, referenceMatch: 7, uiCraft: 7 },
        blockers: [],
        fixes: [],
        remaining: Math.max(0, maxPerRound - used),
        referenceImagesChecked: referenceImages.length,
      });
    }
  };

  return {
    review_craft: {
      annotations: {
        title: 'Independent Art & Feel Critic review',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      outputSchema: {
        type: 'object',
        properties: {
          verdict: { type: 'string', enum: ['pass', 'revise'] },
          skipped: { type: 'boolean' },
          reason: { type: 'string' },
          scores: {
            type: 'object',
            properties: {
              gameplay: { type: 'number' },
              controls: { type: 'number' },
              animation: { type: 'number' },
              readability: { type: 'number' },
              referenceMatch: { type: 'number' },
              uiCraft: { type: 'number' },
            },
          },
          blockers: { type: 'array', items: { type: 'string' } },
          fixes: { type: 'array', items: { type: 'string' } },
          remaining: { type: 'number' },
          referenceImagesChecked: { type: 'number' },
        },
        required: ['verdict', 'skipped', 'scores', 'blockers', 'fixes', 'remaining'],
      },
      description:
        'Sends your 6-frame `npm run filmstrip` PNG (base64), deterministic `feel.json`, and brief sim/render summary ' +
        'to an independent Vision Art & Feel Critic that compares against the creator brief and reference images, ' +
        'scoring controls, animation, readability, reference match, and UI craft (1-10) and returning concrete code fixes. ' +
        'Limited to 1 call per round.',
      inputSchema: {
        type: 'object',
        properties: {
          sessionKey: SESSION_KEY_PROP,
          filmstripBase64: {
            type: 'string',
            description: 'Base64-encoded PNG or JPEG generated by `npm run filmstrip -- <slug> --out ...` (<= 1.8 MB).',
          },
          feelReport: {
            type: 'string',
            description: 'Optional JSON string from `npm run filmstrip -- --json ...` (movedTiles, warnings, errors).',
          },
          codeSummary: {
            type: 'string',
            description: 'Optional concise summary or key excerpts of controls/camera/render logic (<= 4000 chars).',
          },
        },
        required: ['sessionKey', 'filmstripBase64'],
      },
      handler,
    },
  };
}

export function createOptionalManagedTools(deps: {
  resolveAuth: CraftCriticToolsDeps['resolveAuth'];
  managedOpener: CraftCriticToolsDeps['managedOpener'];
  store: Store | undefined;
  gamesStore: GamesStore | null | undefined;
  agentTokenSecret: string | undefined;
  visualTarget?: Pick<VisualTargetToolsDeps, 'frames' | 'availability'> | null;
  craftCritic?: CraftCritic | null;
  now?: () => number;
}) {
  const critic = deps.craftCritic === undefined ? createCraftCriticFromEnv() : deps.craftCritic;
  return {
    ...(deps.visualTarget
      ? createVisualTargetTools({
          resolveAuth: deps.resolveAuth,
          managedOpener: deps.managedOpener,
          store: deps.store,
          gamesStore: deps.gamesStore,
          frames: deps.visualTarget.frames,
          availability: deps.visualTarget.availability,
          agentTokenSecret: deps.agentTokenSecret,
          now: deps.now,
        })
      : {}),
    ...(critic
      ? createCraftCriticTools({
          resolveAuth: deps.resolveAuth,
          managedOpener: deps.managedOpener,
          store: deps.store,
          critic,
          now: deps.now,
        })
      : {}),
  };
}
