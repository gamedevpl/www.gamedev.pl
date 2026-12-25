import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryStore } from '../platform/store.js';
import { notifyOnTransition, type EmitDeps } from './notify.js';
import { notificationGroup } from './notification-channels.js';
import type { Pusher, PushPayload } from './pusher.js';
import {
  detectRoundEvents,
  notifyChannelAsking,
  notifyStudioReply,
  withSweepRoundSignals,
} from './round-push-events.js';
import { verifyToken } from '../platform/submission-token.js';
import type { SubmissionStatusResponse } from '../platform/submission-status.js';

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
      endpoint: `apns:sandbox:${'ab'.repeat(32)}`,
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

  // A green gate that closes the round straight into review persists the next round's start.
  async function closedIntoReview(closeAt: string) {
    return {
      ...(await record()),
      roundStartedAt: closeAt,
      transitions: [{ to: 'ready_for_review' as const, at: closeAt, by: 'gate' as const, reason: 'gate_green' }],
      roundClosed: { generation: 1, reason: 'gate_green' as const, at: closeAt, startedAt: ROUND_START },
    };
  }
  const draftIds = async () => (await ids()).filter((id) => id.includes('draft'));
  const roundDraftId = `sub-7-draft-${Date.parse(ROUND_START).toString(36)}`;

  it('draft ready fires once for a fast round first seen after the gate closed it', async () => {
    const closed = await closedIntoReview(at(11));
    const status: SubmissionStatusResponse = { status: 'in_review', previewGate: { green: true, ranAt: at(10) } };
    await notifyOnTransition(deps, closed, status, 'tok');
    await notifyOnTransition(deps, closed, status, 'tok');
    expect(await draftIds()).toEqual([roundDraftId]);
    expect(sent.filter((p) => p.title === 'Your draft is ready')).toHaveLength(1);
  });

  it('draft ready keeps one id when seen both before and after the close', async () => {
    const gate = { green: true, ranAt: at(10) };
    await sweep({ status: 'building', phase: 'building', previewGate: gate });
    await notifyOnTransition(deps, await closedIntoReview(at(11)), { status: 'in_review', previewGate: gate }, 'tok');
    expect(await draftIds()).toEqual([roundDraftId]);
    expect(sent.filter((p) => p.title === 'Your draft is ready')).toHaveLength(1);
  });

  it('draft ready after a close falls back to the previous close, then to createdAt', () => {
    const closeAt = at(11);
    const transitions = [
      { to: 'needs_changes' as const, at: at(-30), by: 'operator' as const, reason: 'rejected' },
      { to: 'ready_for_review' as const, at: closeAt, by: 'gate' as const, reason: 'gate_green' },
    ];
    const base = {
      jobId: 7,
      ownerUid: 'g:owner',
      title: 'Sky Dodge',
      createdAt: at(-60),
      roundStartedAt: closeAt,
      roundClosed: { generation: 2, reason: 'gate_green' as const, at: closeAt },
    };
    const status: SubmissionStatusResponse = { status: 'in_review', previewGate: { green: true, ranAt: at(10) } };
    expect(detectRoundEvents({ ...base, transitions }, status, NOW)).toEqual([
      { type: 'round.draft_ready', key: `draft-${Date.parse(at(-30)).toString(36)}` },
    ]);
    expect(detectRoundEvents({ ...base, transitions: transitions.slice(1) }, status, NOW)).toEqual([
      { type: 'round.draft_ready', key: `draft-${Date.parse(at(-60)).toString(36)}` },
    ]);
  });

  it('draft ready after a close still ignores a gate from an older round or a newer round start', async () => {
    const closed = await closedIntoReview(at(11));
    // Ran before the closed round started.
    expect(
      detectRoundEvents(closed, { status: 'in_review', previewGate: { green: true, ranAt: at(-5) } }, NOW),
    ).toEqual([]);
    // A newer round opened since the close: the old gate belongs to neither.
    const reopened = { ...closed, roundStartedAt: at(15) };
    expect(
      detectRoundEvents(reopened, { status: 'building', previewGate: { green: true, ranAt: at(10) } }, NOW),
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

  it('agent reply pushes once per studio message written off-request', async () => {
    const reply = {
      record: await record(),
      uid: 'g:owner',
      message: { text: 'Two directions for you', createdAt: at(20) },
    };
    await notifyStudioReply(deps, reply, 'secret');
    await notifyStudioReply(deps, reply, 'secret');
    await notifyStudioReply(deps, { ...reply, message: { text: 'Another', createdAt: at(25) } }, 'secret');
    expect((await ids()).filter((id) => id.includes('reply'))).toHaveLength(2);
    expect(sent.filter((p) => p.title === 'New reply in Studio')).toHaveLength(2);
    expect(verifyToken(sent[0].url.split('/status/')[1], 'secret')).toBe(7);
  });

  it('agent reply right after draft ready stays in the bell without a second push', async () => {
    const green: SubmissionStatusResponse = {
      status: 'building',
      phase: 'building',
      previewGate: { green: true, ranAt: at(29) },
    };
    await sweep(green);
    const reply = { record: await record(), uid: 'g:owner', message: { text: 'Try it now', createdAt: at(30) } };
    await notifyStudioReply(deps, reply, 'secret');
    expect((await ids()).filter((id) => id.includes('reply'))).toHaveLength(1);
    const titles = () => sent.map((p) => p.title).filter((t) => t !== 'Your game is being built');
    expect(titles()).toEqual(['Your draft is ready']);

    // Past the quiet window a reply pushes again.
    deps.now = () => NOW + 3 * 60_000;
    await notifyStudioReply(deps, { ...reply, message: { text: 'Later', createdAt: at(32) } }, 'secret');
    expect(titles()).toEqual(['Your draft is ready', 'New reply in Studio']);
  });

  it('a draft ready on another round does not quiet this reply', async () => {
    await store.createNotification('g:owner', {
      id: 'sub-8-draft-x',
      type: 'round.draft_ready',
      createdAt: new Date(NOW).toISOString(),
      titleKey: 't',
      bodyKey: 'b',
      params: {},
    });
    const reply = { record: await record(), uid: 'g:owner', message: { text: 'Hi', createdAt: at(30) } };
    await notifyStudioReply(deps, reply, 'secret');
    expect(sent.map((p) => p.title)).toEqual(['New reply in Studio']);
  });

  it('agent reply skips stale messages and a missing token secret', async () => {
    const reply = { record: await record(), uid: 'g:owner', message: { text: 'old', createdAt: at(-200) } };
    await notifyStudioReply(deps, reply, 'secret');
    await notifyStudioReply(deps, { ...reply, message: { text: 'new', createdAt: at(20) } }, undefined);
    expect(await ids()).toEqual([]);
  });

  it('status polls and sweeps never push replies; only the write path does', async () => {
    const revisions = [
      { text: 'make it red', createdAt: at(1) },
      { text: 'On it!', createdAt: at(2), origin: 'studio' as const },
    ];
    await sweep({ status: 'building', progress: { headSha: '', commits: [], checklist: [], revisions } });
    expect((await ids()).filter((id) => id.includes('reply'))).toEqual([]);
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

  it('failed keeps one id when the round close persists a new roundStartedAt', async () => {
    const failedAt = at(25);
    const transitions = [{ to: 'failed' as const, at: failedAt, by: 'agent' as const }];
    const status: SubmissionStatusResponse = { status: 'needs_changes', phase: 'failed' };
    await notifyOnTransition(deps, { ...(await record()), transitions }, status, 'tok');
    await store.setSubmissionNotifiedStatus(7, 'needs_changes');
    const closed = { ...(await record()), roundStartedAt: failedAt, lastNotifiedStatus: 'needs_changes' as const };
    await notifyOnTransition(deps, { ...closed, transitions }, status, 'tok');
    expect(await ids()).toEqual([`sub-7-failed-${Date.parse(failedAt).toString(36)}`]);
    expect(sent).toHaveLength(1);
  });
});
