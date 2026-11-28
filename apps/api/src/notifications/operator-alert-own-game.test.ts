import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryStore } from '../store/in-memory.js';
import { ConsoleMailer } from './mailer.js';
import { emitOperatorAlert } from './notify.js';

describe('emitOperatorAlert for an operator who owns the game', () => {
  let store: InMemoryStore;
  let mailer: ConsoleMailer;

  const alert = {
    id: 'op-1000001-review_ready',
    kind: 'review_ready' as const,
    jobId: 1_000_001,
    title: 'Comet Courier',
    ownerUid: 'g:boss',
    slug: 'comet-courier',
    since: '2026-07-30T11:00:00Z',
  };

  const deps = () => ({
    store,
    mailer,
    appBaseUrl: 'https://www.gamedev.pl',
    unsubscribeSecret: 'secret',
    adminUids: ['g:boss', 'g:second'],
  });

  beforeEach(async () => {
    store = new InMemoryStore();
    mailer = new ConsoleMailer(() => {});
    await store.upsertUser({ uid: 'g:boss', email: 'boss@example.com' });
    await store.upsertUser({ uid: 'g:second', email: 'second@example.com' });
  });

  it('keeps the in-app alert but mails only the other operator', async () => {
    const { created } = await emitOperatorAlert(deps(), alert);

    expect(created).toBe(2);
    expect(await store.listNotifications('g:boss')).toHaveLength(1);
    expect(mailer.sent.map((message) => message.to)).toEqual(['second@example.com']);
  });
});
