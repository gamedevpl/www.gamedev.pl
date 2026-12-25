// Mid-round creator events; deterministic ids make re-runs no-ops.

import { mintToken } from '../platform/submission-token.js';
import { gameOwnerUid } from '../platform/game-access-resolve.js';
import type { Locale } from '@gamedevpl/contract';
import { createNotification, maybePush, type EmitDeps } from './notify.js';
import type { RoundNotificationType } from '../store/records/notifications.js';
import type { SubmissionRecord } from '../platform/store.js';
import type { GamesStore } from '../delivery/games-store.js';
import type { BuildEvent, SubmissionStatusResponse } from '../platform/submission-status.js';
import { transitionClosesRound } from '../creation/job-state.js';

// Older moments are history; skipping them avoids a backfill burst on deploy.
export const ROUND_EVENT_FRESH_MS = 2 * 60 * 60 * 1000;

export type RoundSubmission = Pick<SubmissionRecord, 'jobId' | 'ownerUid' | 'title' | 'slug' | 'builder'> &
  Partial<
    Pick<
      SubmissionRecord,
      'roundStartedAt' | 'createdAt' | 'agentState' | 'lastAgentSignalAt' | 'transitions' | 'roundClosed'
    >
  >;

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

// The round a preview gate belongs to. A green gate can close the round straight into
// review, and that close persists the next round's start after the gate ran, so until
// a newer round opens the gate is judged against the start of the round that just closed.
function draftRoundStart(submission: RoundSubmission, status: SubmissionStatusResponse): number {
  const start = ms(status.roundStartedAt ?? submission.roundStartedAt ?? submission.createdAt);
  const closed = submission.roundClosed;
  const transitions = submission.transitions ?? [];
  const last = transitions.at(-1);
  if (!closed || last?.to !== 'ready_for_review' || last.at !== closed.at || ms(closed.at) !== start) {
    return start;
  }
  const previousClose = transitions.slice(0, -1).reverse().find(transitionClosesRound)?.at;
  return ms(closed.startedAt ?? previousClose ?? submission.createdAt);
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
  const events: RoundEvent[] = [];

  const gate = status.previewGate;
  if (gate?.green && fresh(gate.ranAt)) {
    const start = draftRoundStart(submission, status);
    const ranAt = ms(gate.ranAt);
    const known = Number.isFinite(start);
    // Keyed on the gate's round start, so views before and after the close share one id.
    if (!known || ranAt >= start) {
      events.push({ type: 'round.draft_ready', key: `draft-${(known ? start : ranAt).toString(36)}` });
    }
  }

  // Stall form only; asking build events use the channel hook.
  const waiting = status.stall === 'awaiting_input' || submission.agentState === 'waiting_for_user';
  if (waiting && round && fresh(status.lastAgentSignalAt ?? submission.lastAgentSignalAt)) {
    events.push({ type: 'round.agent_asking', key: `ask-r${round}` });
  }

  return events;
}

// Whether the record moved to failed within the freshness window.
export function failedRecently(submission: RoundSubmission, nowMs: number): boolean {
  return nowMs - ms(lastFailedAt(submission)) <= ROUND_EVENT_FRESH_MS;
}

function lastFailedAt(submission: RoundSubmission): string | undefined {
  return [...(submission.transitions ?? [])].reverse().find((t) => t.to === 'failed')?.at;
}

// Stable across the round close that persists a new roundStartedAt.
export function failedKey(submission: RoundSubmission, status: SubmissionStatusResponse): string {
  const at = ms(lastFailedAt(submission));
  return Number.isFinite(at) ? at.toString(36) : roundKey(submission, status);
}

// The sweep's status skips detail; add the preview verdict back cheaply.
export async function withSweepRoundSignals(
  record: SubmissionRecord,
  status: SubmissionStatusResponse,
  gamesStore: Pick<GamesStore, 'getManifest'> | undefined,
  nowMs: number = Date.now(),
): Promise<SubmissionStatusResponse> {
  // A green gate can close the round straight into review.
  const justReady = record.state === 'ready_for_review' && nowMs - ms(record.stateSince) <= ROUND_EVENT_FRESH_MS;
  const live = record.state === 'building' || record.state === 'submitted' || justReady;
  const version = record.previewVersion ?? record.deliveredVersion;
  if (!live || !record.slug || !version || !gamesStore || status.previewGate) return status;
  try {
    const gate = (await gamesStore.getManifest(record.slug, version))?.previewGate;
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

// A reply this soon after draft-ready rides that push instead.
export const REPLY_AFTER_DRAFT_QUIET_MS = 2 * 60 * 1000;

// Whether this round's draft-ready notification landed moments ago.
async function draftReadyJustEmitted(deps: EmitDeps, uid: string, jobId: number): Promise<boolean> {
  const nowMs = deps.now?.() ?? Date.now();
  const recent = await deps.store.listNotifications(uid, { limit: 20 });
  return recent.some(
    (n) =>
      n.type === 'round.draft_ready' &&
      n.id.startsWith(`sub-${jobId}-`) &&
      nowMs - ms(n.createdAt) <= REPLY_AFTER_DRAFT_QUIET_MS,
  );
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
  if (!created) return false;
  // The bell keeps both; the phone buzzes once per event.
  const quiet = event.type === 'round.agent_reply' && (await draftReadyJustEmitted(deps, event.uid, event.jobId));
  if (!quiet) await maybePush(deps, event.uid, notification);
  return true;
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

// Write-path hook for studio rows posted off the creator's request.
export async function notifyStudioReply(
  deps: EmitDeps,
  reply: { record: RoundSubmission; uid: string; message: { text: string; createdAt: string } },
  tokenSecret: string | undefined,
): Promise<void> {
  const { record, uid, message } = reply;
  const at = ms(message.createdAt);
  if (!tokenSecret || !((deps.now?.() ?? Date.now()) - at <= ROUND_EVENT_FRESH_MS)) return;
  try {
    await emitRoundNotification(deps, {
      uid,
      jobId: record.jobId,
      type: 'round.agent_reply',
      key: `reply-${at.toString(36)}-${shortHash(message.text)}`,
      gameTitle: record.title,
      statusToken: mintToken(record.jobId, tokenSecret),
      selfBuilt: record.builder === 'self',
    });
  } catch (err) {
    deps.logError?.(err, 'studio reply notification failed');
  }
}
