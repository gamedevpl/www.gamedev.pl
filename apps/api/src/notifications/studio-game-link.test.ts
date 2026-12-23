import { describe, expect, it } from 'vitest';
import { InMemoryStore } from '../platform/store.js';
import { emitProposalNotification } from './notify.js';

describe('emitProposalNotification', () => {
  it('takes the reviewer to the game with the decision, the proposer to their tracker', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:owner' });
    const base = { uid: 'g:owner', proposalId: 'p1', gameTitle: 'Sky Dodge', slug: 'sky-dodge' };
    await emitProposalNotification({ store }, { ...base, type: 'proposal.awaiting_review' });
    await emitProposalNotification({ store }, { ...base, type: 'proposal.decided' });

    const links = Object.fromEntries((await store.listNotifications('g:owner')).map((row) => [row.type, row.link]));
    expect(links).toEqual({
      'proposal.awaiting_review': '/studio/sky-dodge/details/overview',
      'proposal.decided': '/proposals',
    });
  });
});
