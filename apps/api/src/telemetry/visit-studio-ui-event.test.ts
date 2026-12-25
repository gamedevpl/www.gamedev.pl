import {
  SETTINGS_MODAL_KINDS,
  SETTINGS_SECTIONS,
  STUDIO_DETAILS_PANES,
  STUDIO_HOME_STEPS,
  STUDIO_MODES,
  STUDIO_PUBLISH_CTA_VIAS,
} from '@gamedevpl/contract';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { InMemoryStore } from '../platform/store.js';

const sessionSecret = 'dev-session-secret-change-me';
const visitId = '00000000-0000-4000-8000-000000000000';

function authHeaders(uid = 'g:me') {
  return { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` };
}

function post(app: Awaited<ReturnType<typeof buildApp>>, payload: unknown) {
  return app.inject({
    method: 'POST',
    url: '/api/telemetry/visit',
    payload: payload as object,
    headers: authHeaders(),
  });
}

const today = () => new Date().toISOString().slice(0, 10);

describe('POST /api/telemetry/visit studio UI baseline events', () => {
  let store: InMemoryStore;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:me' });
    app = await buildApp({ store, sessionSecret });
  });

  it('accepts all closed Studio details panes, publish CTAs, and settings modals', async () => {
    const events = [
      ...STUDIO_DETAILS_PANES.map((pane, idx) => ({
        type: 'studio_details_pane_opened' as const,
        pane,
        msSinceStart: idx * 10,
      })),
      ...STUDIO_PUBLISH_CTA_VIAS.map((via, idx) => ({
        type: 'studio_publish_cta_clicked' as const,
        via,
        msSinceStart: 200 + idx * 10,
      })),
      ...SETTINGS_MODAL_KINDS.map((modal, idx) => ({
        type: 'settings_modal_opened' as const,
        modal,
        msSinceStart: 300 + idx * 10,
      })),
      ...SETTINGS_SECTIONS.map((section, idx) => ({
        type: 'settings_section_opened' as const,
        section,
        msSinceStart: 340 + idx * 10,
      })),
    ];

    const res = await post(app, { visitId, flushMsSinceStart: 420, events });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ accepted: events.length });

    const stored = await store.listVisitEvents(today(), { visitId });
    expect(stored).toHaveLength(events.length);
    expect(stored).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'studio_details_pane_opened', pane: 'overview', signedIn: true }),
        expect.objectContaining({ type: 'studio_details_pane_opened', pane: 'transfer', signedIn: true }),
        expect.objectContaining({ type: 'studio_publish_cta_clicked', via: 'history', signedIn: true }),
        expect.objectContaining({ type: 'studio_publish_cta_clicked', via: 'editor', signedIn: true }),
        expect.objectContaining({ type: 'studio_publish_cta_clicked', via: 'code', signedIn: true }),
        expect.objectContaining({ type: 'studio_publish_cta_clicked', via: 'bar', signedIn: true }),
        expect.objectContaining({ type: 'settings_modal_opened', modal: 'account_settings', signedIn: true }),
        expect.objectContaining({ type: 'settings_modal_opened', modal: 'edit_profile', signedIn: true }),
        expect.objectContaining({ type: 'settings_section_opened', section: 'profile', signedIn: true }),
        expect.objectContaining({ type: 'settings_section_opened', section: 'keys', signedIn: true }),
      ]),
    );
  });

  it('accepts every studio mode', async () => {
    const events = STUDIO_MODES.map((mode) => ({ type: 'studio_mode_opened', mode, msSinceStart: 10 }));
    expect((await post(app, { visitId, flushMsSinceStart: 20, events })).statusCode).toBe(202);
    const stored = await store.listVisitEvents(today(), { visitId });
    expect(stored.map((row) => row.mode).sort()).toEqual([...STUDIO_MODES].sort());
  });

  it('accepts every studio home step', async () => {
    const events = STUDIO_HOME_STEPS.map((step) => ({ type: 'studio_home_step', step, msSinceStart: 10 }));
    expect((await post(app, { visitId, flushMsSinceStart: 20, events })).statusCode).toBe(202);
    const stored = await store.listVisitEvents(today(), { visitId });
    expect(stored.map((row) => row.step).sort()).toEqual([...STUDIO_HOME_STEPS].sort());
  });

  it('strips unexpected identity fields so slugs and uids never reach storage', async () => {
    const res = await post(app, {
      visitId,
      flushMsSinceStart: 100,
      events: [
        { type: 'studio_details_pane_opened', pane: 'stats', slug: 'secret-game', uid: 'g:me', msSinceStart: 10 },
        { type: 'studio_publish_cta_clicked', via: 'code', slug: 'secret-game', msSinceStart: 20 },
        { type: 'settings_modal_opened', modal: 'edit_profile', uid: 'g:me', msSinceStart: 30 },
      ],
    });
    expect(res.statusCode).toBe(202);

    const stored = await store.listVisitEvents(today(), { visitId });
    expect(stored).toHaveLength(3);
    for (const row of stored) {
      expect(row).not.toHaveProperty('slug');
      expect(row).not.toHaveProperty('uid');
    }
  });

  it('rejects unknown or missing dimensions with 400', async () => {
    const badPayloads = [
      { type: 'studio_details_pane_opened', pane: 'bogus', msSinceStart: 0 },
      { type: 'studio_details_pane_opened', msSinceStart: 0 },
      { type: 'studio_publish_cta_clicked', via: 'bogus', msSinceStart: 0 },
      { type: 'studio_publish_cta_clicked', msSinceStart: 0 },
      { type: 'settings_modal_opened', modal: 'profile', msSinceStart: 0 },
      { type: 'settings_modal_opened', msSinceStart: 0 },
      { type: 'settings_section_opened', section: 'bogus', msSinceStart: 0 },
      { type: 'studio_mode_opened', mode: 'bogus', msSinceStart: 0 },
      { type: 'studio_home_step', step: 'bogus', msSinceStart: 0 },
    ];

    for (const event of badPayloads) {
      const res = await post(app, { visitId, flushMsSinceStart: 0, events: [event] });
      expect(res.statusCode).toBe(400);
    }
  });
});
