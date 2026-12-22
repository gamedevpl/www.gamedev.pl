// Mid-round creator events; deterministic ids make re-runs no-ops.

import { mintToken } from '../platform/submission-token.js';
import { gameOwnerUid } from '../platform/game-access-resolve.js';
import type { Locale } from '@gamedevpl/contract';
import { createNotification, maybePush, type EmitDeps } from './notify.js';
import type { RoundNotificationType } from '../store/records/notifications.js';
import type { SubmissionRecord } from '../platform/store.js';
import type { GamesStore } from '../delivery/games-store.js';
import type { BuildEvent, CreatorRevision, SubmissionStatusResponse } from '../platform/submission-status.js';

// Older moments are history; skipping them avoids a backfill burst on deploy.
export const ROUND_EVENT_FRESH_MS = 2 * 60 * 60 * 1000;
// Studio replies closer together than this share one push.
export const REPLY_BURST_MS = 5 * 60 * 1000;
// A reply this soon after the creator's message answered them inline.
export const INLINE_REPLY_MS = 60 * 1000;

export type RoundSubmission = Pick<SubmissionRecord, 'jobId' | 'ownerUid' | 'title' | 'slug' | 'builder'> &
  Partial<Pick<SubmissionRecord, 'roundStartedAt' | 'createdAt' | 'agentState' | 'lastAgentSignalAt' | 'transitions'>>;

export interface RoundEvent {
  type: RoundNotificationType;
  // Becomes `sub-<jobId>-<key>`, the dedupe id.
  key: string;
}

const COPY: Record<RoundNotificationType, Record<Locale, { title: string; body: string }>> = {
  'round.draft_ready': {
    en: { title: 'Your draft is ready', body: 'is playable. Try it and tell the agent what to change.' },
    pl: { title: 'Wersja robocza gotowa', body: 'jest grywalna. Zagraj i napisz agentowi, co zmienić.' },
  },
  'round.agent_asking': {
    en: { title: 'The agent has a question', body: 'is waiting for your answer.' },
    pl: { title: 'Agent ma pytanie', body: 'czeka na twoją odpowiedź.' },
  },
  'round.agent_reply': {
    en: { title: 'New reply in Studio', body: 'has a new message for you.' },
    pl: { title: 'Nowa odpowiedź w Studio', body: 'ma dla ciebie nową wiadomość.' },
  },
};

export function roundPushContent(locale: Locale, type: RoundNotificationType, title: string) {
  const copy = COPY[type][locale];
  return { title: copy.title, body: `“${title}” ${copy.body}` };
}

export function isRoundNotification(type: string): type is RoundNotificationType {
  return type.startsWith('round.');
}

function ms(at: string | undefined): number {
  const parsed = Date.parse(at ?? '');
  return Number.isFinite(parsed) ? parsed : NaN;
}

// Round start in base36 ms; empty when the round start is unknown.
export function roundKey(submission: RoundSubmission, status: SubmissionStatusResponse): string {
  const start = ms(status.roundStartedAt ?? submission.roundStartedAt ?? submission.createdAt);
  return Number.isFinite(start) ? start.toString(36) : '';
}

function shortHash(text: string): string {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0;
  return (hash >>> 0).toString(36);
}

// First studio row of the newest burst; creator rows or gaps split.
export function latestReplyBurst(revisions: CreatorRevision[]): CreatorRevision | null {
  const last = revisions.length - 1;
  if (last < 0 || revisions[last].origin !== 'studio') return null;
  let start = last;
  while (start > 0) {
    const prev = revisions[start - 1];
    if (prev.origin !== 'studio' || ms(revisions[start].createdAt) - ms(prev.createdAt) >= REPLY_BURST_MS) break;
    start -= 1;
  }
  const asked = revisions[start - 1];
  if (asked && ms(revisions[start].createdAt) - ms(asked.createdAt) < INLINE_REPLY_MS) return null;
  return revisions[start];
}

// Pure: which round events this status shows, keyed for dedupe.
export function detectRoundEvents(
  submission: RoundSubmission,
  status: SubmissionStatusResponse,
  nowMs: number,
): RoundEvent[] {
  if (status.status === 'published' || status.status === 'abandoned' || status.phase === 'failed') return [];
  const fresh = (at: string | undefined) => nowMs - ms(at) <= ROUND_EVENT_FRESH_MS;
  const round = roundKey(submission, status);
  const roundStart = ms(status.roundStartedAt ?? submission.roundStartedAt ?? submission.createdAt);
  const events: RoundEvent[] = [];

  const gate = status.previewGate;
  const gateInRound = !Number.isFinite(roundStart) || ms(gate?.ranAt) >= roundStart;
  if (gate?.green && fresh(gate.ranAt) && gateInRound) {
    events.push({ type: 'round.draft_ready', key: `draft-${round || ms(gate.ranAt).toString(36)}` });
  }

  // Stall form only; asking build events use the channel hook.
  const waiting = status.stall === 'awaiting_input' || submission.agentState === 'waiting_for_user';
  if (waiting && round && fresh(status.lastAgentSignalAt ?? submission.lastAgentSignalAt)) {
    events.push({ type: 'round.agent_asking', key: `ask-r${round}` });
  }

  const reply = latestReplyBurst(status.progress?.revisions ?? []);
  if (reply && fresh(reply.createdAt)) {
    events.push({
      type: 'round.agent_reply',
      key: `reply-${ms(reply.createdAt).toString(36)}-${shortHash(reply.text)}`,
    });
  }
  return events;
}

// Whether the record moved to failed within the freshness window.
export function failedRecently(submission: RoundSubmission, nowMs: number): boolean {
  const failed = [...(submission.transitions ?? [])].reverse().find((t) => t.to === 'failed');
  return nowMs - ms(failed?.at) <= ROUND_EVENT_FRESH_MS;
}

// The sweep's status skips detail; add the preview verdict back cheaply.
export async function withSweepRoundSignals(
  record: SubmissionRecord,
  status: SubmissionStatusResponse,
  gamesStore: Pick<GamesStore, 'getManifest'> | undefined,
): Promise<SubmissionStatusResponse> {
  const live = record.state === 'building' || record.state === 'submitted';
  if (!live || !record.slug || !record.previewVersion || !gamesStore || status.previewGate) return status;
  try {
    const gate = (await gamesStore.getManifest(record.slug, record.previewVersion))?.previewGate;
    return gate ? { ...status, previewGate: { green: gate.green, ranAt: gate.ranAt } } : status;
  } catch {
    return status;
  }
}

interface RoundEmit {
  uid: string;
  jobId: number;
  type: RoundNotificationType;
  key: string;
  gameTitle: string;
  statusToken: string;
  selfBuilt: boolean;
}

// In-app plus push only; these moments are too chatty for email.
export async function emitRoundNotification(deps: EmitDeps, event: RoundEmit): Promise<boolean> {
  const { created, notification } = await createNotification(deps, event.uid, {
    id: `sub-${event.jobId}-${event.key}`,
    type: event.type,
    createdAt: new Date(deps.now?.() ?? Date.now()).toISOString(),
    titleKey: `notifications.${event.type}.title`,
    bodyKey: `notifications.${event.type}.body`,
    params: { title: event.gameTitle, ...(event.selfBuilt ? { builder: 'self' } : {}) },
    link: `/status/${event.statusToken}`,
  });
  if (created) await maybePush(deps, event.uid, notification);
  return created;
}

// Called from notifyOnTransition, so the sweep and the status poll share it.
export async function notifyRoundEvents(
  deps: EmitDeps,
  submission: RoundSubmission,
  status: SubmissionStatusResponse,
  statusToken: string,
): Promise<number> {
  const events = detectRoundEvents(submission, status, deps.now?.() ?? Date.now());
  if (events.length === 0) return 0;
  const uid = submission.slug ? await gameOwnerUid(deps.store, submission) : submission.ownerUid;
  let created = 0;
  for (const event of events) {
    const fresh = await emitRoundNotification(deps, {
      ...event,
      uid,
      jobId: submission.jobId,
      gameTitle: submission.title,
      statusToken,
      selfBuilt: submission.builder === 'self',
    });
    if (fresh) created += 1;
  }
  return created;
}

// Channel hook: one push per 'asking' build event id. Never throws.
export async function notifyChannelAsking(
  deps: EmitDeps,
  jobId: number,
  event: Pick<BuildEvent, 'id' | 'kind'> | undefined,
  tokenSecret: string | undefined,
): Promise<void> {
  if (event?.kind !== 'asking' || !tokenSecret) return;
  try {
    const record = await deps.store.getSubmission(jobId);
    if (!record) return;
    await emitRoundNotification(deps, {
      uid: record.slug ? await gameOwnerUid(deps.store, record) : record.ownerUid,
      jobId,
      type: 'round.agent_asking',
      key: `ask-${event.id}`,
      gameTitle: record.title,
      statusToken: mintToken(jobId, tokenSecret),
      selfBuilt: record.builder === 'self',
    });
  } catch (err) {
    deps.logError?.(err, 'asking notification failed');
  }
}
