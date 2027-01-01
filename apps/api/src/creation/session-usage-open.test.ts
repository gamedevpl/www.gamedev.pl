import { describe, expect, it, vi } from 'vitest';
import type { AgentBackend } from '../agent-surface/agent-backend.js';
import { InMemoryStore } from '../platform/store.js';
import type { AgentTaskState } from '../platform/agent-state.js';
import { createJobReconciler } from './job-reconciler.js';
import { USAGE_SETTLE_MS } from './session-usage-open.js';

const AT = '2027-01-01T12:00:00.000Z';

async function setup(delivered = true) {
  const store = new InMemoryStore();
  await store.createSubmission(9, 'g:owner', 'Delivered game');
  await store.recordDispatch(9, { backend: 'managed', ref: 's1', workspace: 'ws' });
  await store.recordJobCost(9, { kind: 'agent_session', at: AT, by: 'managed', ref: 's1' });
  await store.setJobCostTokens(9, 's1', { input: 100, output: 10, listCostUsd: 0.1 });
  if (delivered) await store.incrementRoundDeliveryCount(9);
  await store.recordJobTransition(9, { to: 'building', at: AT, by: 'agent', reason: 'task_in_progress' });
  await store.recordJobTransition(9, { to: 'submitted', at: AT, by: 'agent', reason: 'sources_uploaded' });
  const clock = { t: Date.parse(AT) + 60_000 };
  const session = { state: 'in_progress' as AgentTaskState, cost: 0.2 };
  const observe = vi.fn(async () => ({
    state: session.state,
    hasCandidate: true,
    sessionTokens: { input: 200, output: 20, listCostUsd: session.cost },
  }));
  const reconciler = createJobReconciler({
    store,
    gamesStore: undefined,
    log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    now: () => clock.t,
    observeQuietMs: 60_000,
    maxDeliveryNudges: 1,
    backendForRecord: async () => ({ name: 'managed', observe }) as unknown as AgentBackend,
    releaseWorkspace: async () => {},
    resumeBuild: async () => ({}),
    acknowledgeBuilderHandoff: async () => ({ started: false }),
    probeGateCrash: async () => null,
    postGateScreenshot: async () => null,
  });
  const poll = async () => reconciler.reconcileNativeJob((await store.getSubmission(9))!);
  const entry = async () => (await store.getSubmission(9))!.costs![0];
  return { store, clock, session, observe, poll, entry };
}

describe('usage of a session that outlives its delivery', () => {
  it.each(['idle', 'completed'] as const)('is read until the session is %s, without moving the job', async (end) => {
    const { store, session, observe, poll, entry } = await setup();
    await poll();
    expect((await entry()).tokens).toMatchObject({ listCostUsd: 0.2 });

    Object.assign(session, { state: end, cost: 0.3 });
    expect(await poll()).toBeNull();
    expect((await entry()).tokens).toMatchObject({ listCostUsd: 0.3 });

    await poll();
    expect(observe).toHaveBeenCalledTimes(2);
    expect((await store.getSubmission(9))?.state).toBe('submitted');
  });

  it('stops being read once the settle window has passed', async () => {
    const { clock, observe, poll } = await setup();
    clock.t = Date.parse(AT) + USAGE_SETTLE_MS;
    await poll();
    expect(observe).not.toHaveBeenCalled();
  });

  it('is left alone when the round delivered nothing', async () => {
    const { observe, poll } = await setup(false);
    await poll();
    expect(observe).not.toHaveBeenCalled();
  });
});
