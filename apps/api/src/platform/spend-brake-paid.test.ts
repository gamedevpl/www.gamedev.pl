import { afterEach, describe, expect, it } from 'vitest';
import { createManagedAvailabilityGate } from '../agent-surface/managed-availability.js';
import { createGateRunGate } from '../creation/creation-limits.js';
import { fakeFirestore } from '../store/fake-firestore.js';
import { buildApp } from './app.js';
import { FirestoreStore, InMemoryStore, type Store } from './store.js';

const DAY = '2027-01-01';
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

describe.each<[string, () => Store]>([
  ['InMemoryStore', () => new InMemoryStore()],
  ['FirestoreStore(fake)', () => new FirestoreStore(fakeFirestore().db)],
])('budget brake and prepaid rounds: %s', (_name, makeStore) => {
  async function setup() {
    const store = makeStore();
    const app = await buildApp({
      store,
      sessionSecret: 'brake-test-session-secret-0123456789',
      spendBrakeRoutes: { internalAuthVerifier: { verify: async () => true } },
    });
    closers.push(async () => void (await app.close()));
    const send = async (payload: object) => {
      const data = Buffer.from(JSON.stringify(payload)).toString('base64');
      const res = await app.inject({
        method: 'POST',
        url: '/api/internal/spend-brake',
        payload: { message: { data } },
      });
      expect(res.statusCode).toBe(200);
    };
    const budget = (ratio: object) => send({ budgetDisplayName: 'Total monthly', ...ratio });
    const open = async () => {
      const vendors = new Set(['anthropic']);
      const ai = createManagedAvailabilityGate({
        store,
        hasPlatformBackend: true,
        configuredVendors: vendors,
        defaultVendor: 'anthropic',
      });
      const gate = createGateRunGate({ store });
      return {
        freeAi: (await ai.peek('g:a', DAY)).available,
        paidAi: (await ai.peek('g:a', DAY, true)).available,
        freeBuild: (await gate.peek('g:a', DAY)).allowed,
        paidBuild: (await gate.checkAndSpend('g:a', DAY, true)).allowed,
      };
    };
    return { store, send, budget, open };
  }

  it('stops only free AI on a forecast', async () => {
    const { budget, open } = await setup();
    await budget({ forecastThresholdExceeded: 1 });
    expect(await open()).toEqual({ freeAi: false, paidAi: true, freeBuild: true, paidBuild: true });
  });

  it('stops free AI and builds once the budget is spent', async () => {
    const { budget, open } = await setup();
    await budget({ alertThresholdExceeded: 1 });
    expect(await open()).toEqual({ freeAi: false, paidAi: true, freeBuild: false, paidBuild: true });
  });

  it('stops everything at the last step, and a milder alert does not reopen it', async () => {
    const { budget, open } = await setup();
    await budget({ alertThresholdExceeded: 1 });
    await budget({ alertThresholdExceeded: 1.5 });
    const closed = { freeAi: false, paidAi: false, freeBuild: false, paidBuild: false };
    expect(await open()).toEqual(closed);
    await budget({ alertThresholdExceeded: 1.25 });
    expect(await open()).toEqual(closed);
  });

  it('spares nobody when an operator or a named alert closes the lane', async () => {
    const { store, send, budget, open } = await setup();
    await budget({ alertThresholdExceeded: 1 });
    await store.setCreationLimits({ managedBuilderMode: 'off' }, 'g:boss');
    await send({ incident: { incident_id: 'i', state: 'OPEN', policy_user_labels: { lanes: 'gate' } } });
    expect(await open()).toEqual({ freeAi: false, paidAi: false, freeBuild: false, paidBuild: false });
  });

  it('keeps the exemption through unrelated changes and drops it on resume', async () => {
    const { store, budget, open } = await setup();
    await budget({ alertThresholdExceeded: 1 });
    await store.setCreationLimits({ partyPaused: true }, 'g:boss');
    expect(await open()).toMatchObject({ paidAi: true, paidBuild: true });
    await store.setCreationLimits({ managedBuilderMode: 'auto', gatePaused: false }, 'g:boss');
    expect(await store.getCreationLimits()).toMatchObject({ managedSparesPaid: false, gateSparesPaid: false });
    expect(await open()).toEqual({ freeAi: true, paidAi: true, freeBuild: true, paidBuild: true });
  });
});
