import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { isStudioRedesignSession } from '../platform/studio-redesign-flag.js';
import { InMemoryStore } from '../platform/store.js';

const sessionSecret = 'dev-session-secret-change-me';

function sessionCookie(uid: string) {
  return `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}`;
}

describe('STUDIO_REDESIGN_UIDS per-user rollout flag', () => {
  it('enables studioRedesign for listed uids and operators, never for others or PAT sessions', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:pilot', tier: 'standard', name: 'Pilot' });
    await store.upsertUser({ uid: 'g:admin', tier: 'standard', name: 'Operator' });
    await store.upsertUser({ uid: 'g:other', tier: 'standard', name: 'Other' });

    const app = await buildApp({
      store,
      sessionSecret,
      adminUids: 'g:admin',
      studioRedesignUids: 'g:pilot',
    });

    const pilotRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: sessionCookie('g:pilot') },
    });
    expect(pilotRes.statusCode).toBe(200);
    expect(pilotRes.json().user.studioRedesign).toBe(true);

    const adminRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: sessionCookie('g:admin') },
    });
    expect(adminRes.statusCode).toBe(200);
    expect(adminRes.json().user.studioRedesign).toBe(true);

    const otherRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: sessionCookie('g:other') },
    });
    expect(otherRes.statusCode).toBe(200);
    expect(otherRes.json().user.studioRedesign).toBeUndefined();

    // PAT / token-authenticated requests and blocked accounts never get studioRedesign.
    expect(
      isStudioRedesignSession(
        { user: { uid: 'g:pilot', tier: 'standard' }, authMethod: 'token' } as unknown as FastifyRequest,
        new Set(['g:pilot']),
        new Set(['g:admin']),
      ),
    ).toBe(false);
    expect(
      isStudioRedesignSession(
        { user: { uid: 'g:admin', tier: 'blocked' }, authMethod: 'session' } as unknown as FastifyRequest,
        new Set(['*']),
        new Set(['g:admin']),
      ),
    ).toBe(false);
  });

  it('supports wildcard * rollout for all human sessions', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:anyone', tier: 'standard', name: 'Anyone' });
    const app = await buildApp({
      store,
      sessionSecret,
      studioRedesignUids: '*',
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: sessionCookie('g:anyone') },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().user.studioRedesign).toBe(true);
  });
});
