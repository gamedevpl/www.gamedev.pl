import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryStore } from '../platform/store.js';
import { ConsoleMailer } from './mailer.js';
import { retryPendingNotificationEmails } from './notification-email-retry.js';
import type { EmitDeps } from './notify.js';
import { emitSecurityNotice } from './security-notify.js';

describe('security notices', () => {
  let store: InMemoryStore;
  let mailer: ConsoleMailer;
  const deps = (): EmitDeps => ({ store, mailer, appBaseUrl: 'https://www.gamedev.pl', unsubscribeSecret: 's' });
  const event = {
    uid: 'g:owner',
    event: 'transfer_accepted' as const,
    key: 'sky-1',
    title: 'Sky Dodge',
    when: '2026-01-02 10:00 UTC',
    link: '/studio/sky',
  };

  beforeEach(async () => {
    store = new InMemoryStore();
    mailer = new ConsoleMailer(() => {});
    await store.upsertUser({ uid: 'g:owner', email: 'owner@example.com', locale: 'pl' });
  });

  it('lands in-app and by email, in the reader’s language', async () => {
    expect(await emitSecurityNotice(deps(), event)).toEqual({ created: true });
    const [row] = await store.listNotifications('g:owner');
    expect(row).toMatchObject({ type: 'security.transfer_accepted', link: '/studio/sky' });
    expect(row.params).toEqual({ title: 'Sky Dodge', when: '2026-01-02 10:00 UTC' });
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0].subject).toBe('Przekazanie twojej gry zostało przyjęte');
    expect(mailer.sent[0].text).toContain('https://www.gamedev.pl/studio/sky');
    expect(mailer.sent[0].headers?.['List-Unsubscribe']).toBeUndefined();
  });

  it('is sent even to someone who unsubscribed from email', async () => {
    await store.upsertUser({ uid: 'g:owner', emailUnsubscribedAt: '2026-01-01T00:00:00.000Z' });
    await emitSecurityNotice(deps(), event);
    expect(mailer.sent).toHaveLength(1);
  });

  it('emits once per occurrence', async () => {
    await emitSecurityNotice(deps(), event);
    expect(await emitSecurityNotice(deps(), event)).toEqual({ created: false });
    expect(mailer.sent).toHaveLength(1);
  });

  it('the retry sweep resends a security notice whose first send failed', async () => {
    const failing = { name: 'resend', send: async () => Promise.reject(new Error('down')) } as unknown as ConsoleMailer;
    await emitSecurityNotice({ ...deps(), mailer: failing }, event);
    await store.upsertUser({ uid: 'g:owner', emailUnsubscribedAt: '2026-01-01T00:00:00.000Z' });
    const sent: unknown[] = [];
    const live = {
      name: 'resend',
      send: async (message: unknown) => {
        sent.push(message);
        return { id: '1', provider: 'resend' };
      },
    } as unknown as ConsoleMailer;
    const result = await retryPendingNotificationEmails({ ...deps(), mailer: live });
    expect(result.sent).toBe(1);
    expect(sent).toHaveLength(1);
  });
});
