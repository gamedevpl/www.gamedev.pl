// App play links: a fragment code traded once for a draft grant.

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { DRAFT_PLAY_HEADER, DRAFT_PLAY_OPEN_PREFIX } from '@gamedevpl/contract';
import { canonicalAppBaseUrl } from '../platform/canonical-app-url.js';
import { registerPlayLinkShell } from '../platform/play-link-shell.js';
import { canActOnSubmissionOrSlug } from '../platform/game-access-permissions.js';
import { sessionWriteAllowed } from '../platform/session-csrf.js';
import { InvalidTokenError, verifyToken } from '../platform/submission-token.js';
import type { Store, SubmissionRecord } from '../platform/store.js';

export const DRAFT_PLAY_CODE_TTL_MS = 3 * 60_000;
export const DRAFT_PLAY_GRANT_TTL_MS = 2 * 60 * 60_000;
export const DRAFT_PLAY_MINT_WINDOW_MS = 10 * 60_000;
export const DRAFT_PLAY_MINT_MAX = 20;

const CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

export interface DraftPlayGrant {
  jobId: number;
  record: SubmissionRecord;
  version: string;
}

interface GrantClaims {
  j: number;
  s: string;
  v: string;
  u: string;
  e: number;
}

export interface DraftPlayLinkOptions {
  store?: Store;
  now: () => number;
  submissionTokenSecret?: string;
  checkUserAccess: (request: FastifyRequest, reply: FastifyReply) => boolean;
}

export function hashDraftPlayCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

function grantKey(secret: string): Buffer {
  return createHmac('sha256', secret).update('draft-play-grant:v1').digest();
}

export function signDraftPlayGrant(claims: GrantClaims, secret: string): string {
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const mac = createHmac('sha256', grantKey(secret)).update(body).digest('base64url');
  return `${body}.${mac}`;
}

function readGrantClaims(value: string, secret: string): GrantClaims | null {
  const [body, mac, extra] = value.split('.');
  if (!body || !mac || extra !== undefined) return null;
  const expected = createHmac('sha256', grantKey(secret)).update(body).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as GrantClaims;
    const valid =
      Number.isSafeInteger(claims.j) &&
      typeof claims.s === 'string' &&
      typeof claims.v === 'string' &&
      typeof claims.u === 'string' &&
      Number.isFinite(claims.e);
    return valid ? claims : null;
  } catch {
    return null;
  }
}

// The same test at mint, at redeem and at every play.
async function ownerStillPlays(store: Store, record: SubmissionRecord | null, uid: string, slug: string) {
  if (!record || record.abandonedAt || record.slug !== slug) return false;
  const user = await store.getUser(uid);
  if (!user || user.deletionScheduledFor || user.tier === 'blocked') return false;
  return canActOnSubmissionOrSlug(store, record, uid, 'read');
}

function noStore(reply: FastifyReply): FastifyReply {
  return reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer');
}

export function registerDraftPlayLinkRoutes(app: FastifyInstance, options: DraftPlayLinkOptions) {
  const { store, now, submissionTokenSecret, checkUserAccess } = options;
  registerPlayLinkShell(app);

  // Owner only, Bearer or session; answers an absolute URL with the code.
  app.post(
    '/api/submissions/:token/play-link',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      noStore(reply);
      if (!submissionTokenSecret || !store) return reply.status(503).send({ error: 'play links are not configured' });
      if (!checkUserAccess(request, reply)) return reply;
      const uid = request.user!.uid;

      let jobId: number;
      try {
        jobId = verifyToken(z.string().parse((request.params as { token?: string }).token), submissionTokenSecret);
      } catch (error) {
        if (error instanceof InvalidTokenError) return reply.status(400).send({ error: 'invalid submission token' });
        throw error;
      }

      const record = (await store.getSubmission(jobId)) ?? null;
      const slug = record?.slug;
      if (!record || !slug || !(await ownerStillPlays(store, record, uid, slug))) {
        return reply.status(403).send({ error: 'only the creator can open this draft' });
      }
      const version = record.previewVersion ?? record.deliveredVersion;
      if (!version) return reply.status(409).send({ error: 'nothing to play yet' });

      const code = randomBytes(32).toString('base64url');
      const createdAt = now();
      const expiresAt = createdAt + DRAFT_PLAY_CODE_TTL_MS;
      const minted = await store.draftPlayCodes.mint(
        { hash: hashDraftPlayCode(code), uid, jobId, slug, version, createdAt, expiresAt },
        { nowMs: createdAt, windowMs: DRAFT_PLAY_MINT_WINDOW_MS, max: DRAFT_PLAY_MINT_MAX },
      );
      if (!minted) return reply.status(429).send({ error: 'too many play links, please try again later' });

      const url = `${canonicalAppBaseUrl()}${DRAFT_PLAY_OPEN_PREFIX}${slug}#play=${code}`;
      return reply.send({ url, slug, expiresAt: new Date(expiresAt).toISOString() });
    },
  );

  // The embed page trades the fragment's code for a grant, once.
  app.post(
    '/api/draft-play/redeem',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      noStore(reply);
      if (!submissionTokenSecret || !store) return reply.status(503).send({ error: 'play links are not configured' });
      // A cross-site page must not plant another person's draft here.
      if (!sessionWriteAllowed(request)) return reply.status(403).send({ error: 'untrusted request origin' });
      const body = z
        .object({ code: z.string().regex(CODE_PATTERN), slug: z.string().regex(SLUG_PATTERN) })
        .safeParse(request.body ?? {});
      if (!body.success) return reply.status(400).send({ error: 'invalid play link' });

      const nowMs = now();
      const row = await store.draftPlayCodes.consume(hashDraftPlayCode(body.data.code), nowMs);
      // Burned either way; a mismatched code is not retried.
      if (!row || row.slug !== body.data.slug) {
        return reply.status(404).send({ error: 'this play link has expired or was already used' });
      }
      const record = (await store.getSubmission(row.jobId)) ?? null;
      if (!(await ownerStillPlays(store, record, row.uid, row.slug))) {
        return reply.status(404).send({ error: 'this play link has expired or was already used' });
      }

      const expiresAt = nowMs + DRAFT_PLAY_GRANT_TTL_MS;
      const claims = { j: row.jobId, s: row.slug, v: row.version, u: row.uid, e: expiresAt };
      const grant = signDraftPlayGrant(claims, submissionTokenSecret);
      return reply.send({ slug: row.slug, grant, expiresAt: new Date(expiresAt).toISOString() });
    },
  );

  // Null unless this request carries a live grant for exactly this slug.
  async function headerGrant(request: FastifyRequest, slug: string): Promise<DraftPlayGrant | null> {
    const value = request.headers[DRAFT_PLAY_HEADER];
    if (typeof value !== 'string' || !submissionTokenSecret || !store) return null;
    const claims = readGrantClaims(value, submissionTokenSecret);
    if (!claims || claims.s !== slug || claims.e <= now()) return null;
    const record = (await store.getSubmission(claims.j)) ?? null;
    if (!record || !(await ownerStillPlays(store, record, claims.u, slug))) return null;
    return { jobId: record.jobId, record, version: claims.v };
  }

  // Beta wall: the landing shell, the redeem post, or a granted read.
  async function admits(request: FastifyRequest): Promise<boolean> {
    const path = request.url.split('?')[0];
    if (request.method === 'POST' && path === '/api/draft-play/redeem') return true;
    if (['GET', 'HEAD'].includes(request.method) && path.startsWith(DRAFT_PLAY_OPEN_PREFIX)) return true;
    const slug = request.method === 'GET' ? /^\/api\/games\/([a-z0-9][a-z0-9-]*)$/.exec(path)?.[1] : undefined;
    return slug !== undefined && (await headerGrant(request, slug)) !== null;
  }

  return { headerGrant, admits };
}
