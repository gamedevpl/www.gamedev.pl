import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryStore } from '../platform/store.js';
import { notifyOnTransition, type EmitDeps } from './notify.js';
import { notificationGroup } from './notification-channels.js';
import type { Pusher, PushPayload } from './pusher.js';
import {
  detectRoundEvents,
  latestReplyBurst,
  notifyChannelAsking,
  REPLY_BURST_MS,
  withSweepRoundSignals,
} from './round-push-events.js';
import { verifyToken } from '../platform/submission-token.js';
import type { CreatorRevision, SubmissionStatusResponse } from '../platform/submission-status.js';

const ROUND_START = '2026-12-22T10:00:00.000Z';
const NOW = Date.parse('2026-12-22T10:30:00.000Z');
const at = (minutes: number) => new Date(Date.parse(ROUND_START) + minutes * 60_000).toISOString();

describe('round push events', () => {
  let store: InMemoryStore;
  let sent: PushPayload[];
  let deps: EmitDeps;

  beforeEach(async () => {
    store = new InMemoryStore();
    sent = [];
    const pusher: Pusher = {
      name: 'test',
      send: async (_sub, payload) => {
        sent.push(payload);
        return { outcome: 'sent' };
      },
    };
    deps = { store, pusher, now: () => NOW, appBaseUrl: 'https://www.gamedev.pl' };
    await store.createSubmission(7, 'g:owner', 'Sky Dodge');
    await store.upsertUser({ uid: 'g:owner', locale: 'en' });
    await store.savePushSubscription('g:owner', {
      endpoint: 'expo:ExponentPushToken[abcdefgh12]',
      keys: { p256dh: '', auth: '' },
    });
  });

  async function record() {
    return { ...(await store.getSubmission(7))!, roundStartedAt: ROUND_START };
  }

  async function sweep(status: SubmissionStatusResponse) {
    return notifyOnTransition(deps, await record(), status, 'tok');
  }

  async function ids() {
    return (await store.listNotifications('g:owner')).map((n) => n.id).sort();
  }

  it('draft ready fires once per round when the preview gate turns green', async () => {
    const green: SubmissionStatusResponse = {
      status: 'building',
      phase: 'building',
      previewGate: { green: true, ranAt: at(20) },
    };
    await sweep(green);
    await sweep({ ...green, previewGate: { green: true, ranAt: at(25) } });
    await sweep(green);
    const draft = (await ids()).filter((id) => id.includes('draft'));
    expect(draft).toEqual([`sub-7-draft-${Date.parse(ROUND_START).toString(36)}`]);
    const push = sent.find((p) => p.title === 'Your draft is ready');
    expect(push?.url).toBe('https://www.gamedev.pl/status/tok');
    expect(push?.body).toContain('Sky Dodge');
  });

  it('draft ready ignores a red gate, a stale gate and a previous round', async () => {
    await sweep({ status: 'building', previewGate: { green: false, ranAt: at(20) } });
    await sweep({ status: 'building', previewGate: { green: true, ranAt: at(-5) } });
    expect((await ids()).filter((id) => id.includes('draft'))).toEqual([]);
    expect(
      detectRoundEvents(
        await record(),
        { status: 'building', previewGate: { green: true, ranAt: at(20) } },
        NOW + 3 * 3600_000,
      ),
    ).toEqual([]);
  });

  it('agent asking (stall) fires once per round across repeat sweeps', async () => {
    const asking: SubmissionStatusResponse = { status: 'building', stall: 'awaiting_input', lastAgentSignalAt: at(10) };
    await sweep(asking);
    await sweep(asking);
    expect((await ids()).filter((id) => id.includes('ask'))).toHaveLength(1);
    expect(sent.filter((p) => p.title === 'The agent has a question')).toHaveLength(1);
  });

  it('agent asking (channel event) fires once per event id', async () => {
    await notifyChannelAsking(deps, 7, { id: 'ev1', kind: 'asking' }, 'secret');
    await notifyChannelAsking(deps, 7, { id: 'ev1', kind: 'asking' }, 'secret');
    await notifyChannelAsking(deps, 7, { id: 'ev2', kind: 'step' }, 'secret');
    await notifyChannelAsking(deps, 7, { id: 'ev3', kind: 'asking' }, 'secret');
    expect(await ids()).toEqual(['sub-7-ask-ev1', 'sub-7-ask-ev3']);
    expect(sent).toHaveLength(2);
    const token = sent[0].url.split('/status/')[1];
    expect(verifyToken(token, 'secret')).toBe(7);
  });

  it('agent reply fires once per burst of studio messages', async () => {
    const revisions: CreatorRevision[] = [
      { text: 'make it red', createdAt: at(1) },
      { text: 'On it!', createdAt: at(2), origin: 'studio' },
    ];
    await sweep({ status: 'building', progress: { headSha: '', commits: [], checklist: [], revisions } });
    revisions.push({ text: 'Done, try it.', createdAt: at(4), origin: 'studio' });
    await sweep({ status: 'building', progress: { headSha: '', commits: [], checklist: [], revisions } });
    expect((await ids()).filter((id) => id.includes('reply'))).toHaveLength(1);

    revisions.push({ text: 'and blue', createdAt: at(5) }, { text: 'Sure.', createdAt: at(6), origin: 'studio' });
    await sweep({ status: 'building', progress: { headSha: '', commits: [], checklist: [], revisions } });
    await sweep({ status: 'building', progress: { headSha: '', commits: [], checklist: [], revisions } });
    expect((await ids()).filter((id) => id.includes('reply'))).toHaveLength(2);
    expect(sent.filter((p) => p.title === 'New reply in Studio')).toHaveLength(2);
  });

  it('agent reply skips relayed rows and creator rows', () => {
    expect(latestReplyBurst([{ text: 'relayed', createdAt: at(1), origin: 'agent' }])).toBeNull();
    expect(latestReplyBurst([{ text: 'mine', createdAt: at(1) }])).toBeNull();
    const gap: CreatorRevision[] = [
      { text: 'a', createdAt: at(0), origin: 'studio' },
      { text: 'b', createdAt: new Date(Date.parse(at(0)) + REPLY_BURST_MS).toISOString(), origin: 'studio' },
    ];
    expect(latestReplyBurst(gap)?.text).toBe('b');
  });

  it('failed replaces needs_changes and fires once per round', async () => {
    const failed: SubmissionStatusResponse = { status: 'needs_changes', phase: 'failed' };
    expect((await sweep(failed)).emitted).toBe(true);
    await sweep(failed);
    expect(await ids()).toEqual([`sub-7-failed-${Date.parse(ROUND_START).toString(36)}`]);
    expect(sent.map((p) => p.title)).toEqual(['Your build stopped']);
  });

  it('a red gate still sends needs_changes, not failed', async () => {
    await sweep({ status: 'needs_changes', phase: 'needs_changes' });
    expect(await ids()).toEqual(['sub-7-needs-changes']);
  });

  it('self-built rounds land in-app but skip push by default', async () => {
    const self = { ...(await record()), builder: 'self' as const };
    await notifyOnTransition(
      deps,
      self,
      { status: 'building', stall: 'awaiting_input', lastAgentSignalAt: at(10) },
      'tok',
    );
    expect((await ids()).some((id) => id.includes('ask'))).toBe(true);
    expect(sent.filter((p) => p.title === 'The agent has a question')).toEqual([]);
  });

  it('routes round events to the builds group, or selfBuilds for self rounds', () => {
    expect(notificationGroup({ type: 'round.agent_reply' })).toBe('builds');
    expect(notificationGroup({ type: 'round.draft_ready', params: { builder: 'self' } })).toBe('selfBuilds');
    expect(notificationGroup({ type: 'submission.failed' })).toBe('results');
  });

  it('skips a studio reply that answered the creator inline', () => {
    const inline: CreatorRevision[] = [
      { text: 'make it red', createdAt: at(1) },
      { text: 'Done.', createdAt: new Date(Date.parse(at(1)) + 5_000).toISOString(), origin: 'studio' },
    ];
    expect(latestReplyBurst(inline)).toBeNull();
  });

  it('sweep: agent asking comes from the record when the status has no stall', async () => {
    const waiting = { ...(await record()), agentState: 'waiting_for_user' as const, lastAgentSignalAt: at(10) };
    await notifyOnTransition(deps, waiting, { status: 'building' }, 'tok');
    await notifyOnTransition(deps, waiting, { status: 'building' }, 'tok');
    expect((await ids()).filter((id) => id.includes('ask'))).toHaveLength(1);
  });

  it('sweep: the preview verdict is read back from the manifest', async () => {
    const rec = { ...(await record()), state: 'building' as const, slug: 'sky', previewVersion: 'v1' };
    const gamesStore = { getManifest: async () => ({ previewGate: { green: true, ranAt: at(20) } }) as never };
    const status = await withSweepRoundSignals(rec, { status: 'building' }, gamesStore);
    expect(status.previewGate).toEqual({ green: true, ranAt: at(20) });
    expect(await withSweepRoundSignals({ ...rec, state: 'published' }, { status: 'published' }, gamesStore)).toEqual({
      status: 'published',
    });
  });

  it('failed after an earlier needs_changes still fires for the new round', async () => {
    await sweep({ status: 'needs_changes', phase: 'needs_changes' });
    await store.setSubmissionNotifiedStatus(7, 'needs_changes');
    const failedRec = {
      ...(await record()),
      lastNotifiedStatus: 'needs_changes' as const,
      transitions: [{ to: 'failed' as const, at: at(25), by: 'system' as const }],
    };
    await notifyOnTransition(deps, failedRec, { status: 'needs_changes', phase: 'failed' }, 'tok');
    await notifyOnTransition(deps, failedRec, { status: 'needs_changes', phase: 'failed' }, 'tok');
    expect((await ids()).filter((id) => id.includes('failed'))).toHaveLength(1);
  });
});
