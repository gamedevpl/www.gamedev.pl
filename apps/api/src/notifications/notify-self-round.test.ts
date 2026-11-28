import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryStore } from '../platform/store.js';
import { ConsoleMailer } from './mailer.js';
import { notifyOnTransition, type EmitDeps } from './notify.js';

// 2026-11-28: self rounds sent about 80 emails a day.
describe('self-built round notifications', () => {
  let store: InMemoryStore;
  let mailer: ConsoleMailer;
  const deps = (): EmitDeps => ({ store, mailer, appBaseUrl: 'https://www.gamedev.pl', unsubscribeSecret: 'secret' });

  beforeEach(async () => {
    store = new InMemoryStore();
    mailer = new ConsoleMailer(() => {});
    await store.upsertUser({ uid: 'g:owner', email: 'owner@example.com' });
    await store.createSubmission(9, 'g:owner', 'Sky Dodge');
  });

  it('keeps building and needs-changes in-app, and emails the publish', async () => {
    const self = { ...(await store.getSubmission(9))!, builder: 'self' as const };
    await notifyOnTransition(deps(), self, { status: 'building' }, 'tok');
    await notifyOnTransition(
      deps(),
      { ...self, lastNotifiedStatus: 'building' },
      { status: 'needs_changes' } as never,
      'tok',
    );
    expect(mailer.sent).toHaveLength(0);
    expect((await store.listNotifications('g:owner')).map((n) => n.id).sort()).toEqual([
      'sub-9-building',
      'sub-9-needs-changes',
    ]);
    const published = { status: 'published' as const, slug: 'sky-dodge' };
    await notifyOnTransition(deps(), { ...self, lastNotifiedStatus: 'needs_changes' }, published, 'tok');
    expect(mailer.sent).toHaveLength(1);
  });

  it('still emails a platform round when it starts building', async () => {
    const platform = { ...(await store.getSubmission(9))!, builder: 'platform' as const };
    await notifyOnTransition(deps(), platform, { status: 'building' }, 'tok');
    expect(mailer.sent).toHaveLength(1);
  });
});
