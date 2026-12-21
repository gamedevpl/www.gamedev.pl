import { canActOnSlug } from './game-access-permissions.js';
import { gameOwnerUid } from './game-access-resolve.js';
import type { SubmissionStatusResponse } from './submission-status.js';
import type { Store, SubmissionRecord } from './store.js';

export interface GateHeadroom {
  peek(uid: string, dateStr: string): Promise<{ allowed: boolean; reason?: string }>;
}

// The hold only describes staging the current round can still deliver.
export function activeGateHold(record: SubmissionRecord | null | undefined): SubmissionRecord['gateHold'] {
  const hold = record?.gateHold;
  return hold && hold.roundGeneration === (record.roundGeneration ?? 1) ? hold : undefined;
}

// The held round stays open; ending its session unlocks creator delivery.
export async function endHeldSession(
  store: Pick<Store, 'markAgentEnded'>,
  record: SubmissionRecord | null | undefined,
): Promise<boolean> {
  if (!record || !activeGateHold(record)) return false;
  if (!record.agentEndedAt) await store.markAgentEnded(record.jobId, undefined, 'end', record.roundGeneration ?? 1);
  return true;
}

function nextUtcMidnight(at: number): string {
  const date = new Date(at);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)).toISOString();
}

// Asked live, so the page flips by itself when checks resume.
export async function gateHoldStatus(
  store: Store,
  record: SubmissionRecord,
  gate: GateHeadroom | null | undefined,
  at: number,
  viewerUid?: string,
): Promise<SubmissionStatusResponse['gateHold']> {
  const hold = activeGateHold(record);
  // Until the agent ends, the refusal is still its own to handle.
  if (!hold || !record.agentEndedAt || !gate) return undefined;
  const mayPublish =
    hold.mode === 'publish' && record.slug && viewerUid
      ? await canActOnSlug(store, record.slug, viewerUid, 'publish')
      : false;
  const maySend = hold.mode === 'preview' || mayPublish;
  const base = { since: hold.at, ...(maySend ? { mode: hold.mode } : {}) };
  const headroom = await gate.peek(await gameOwnerUid(store, record), new Date(at).toISOString().slice(0, 10));
  if (headroom.allowed) return { state: 'ready', ...base };
  if (headroom.reason === 'paused') return { state: 'paused', ...base };
  return { state: 'daily_cap', ...base, resetsAt: nextUtcMidnight(at) };
}
