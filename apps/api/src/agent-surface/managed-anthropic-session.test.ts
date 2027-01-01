import { describe, expect, it } from 'vitest';
import { SessionSchema, toSession } from './managed-anthropic-session.js';
import { ledgerTokens } from './managed-ledger-tokens.js';

const usage = {
  input_tokens: 5_000,
  output_tokens: 3_200,
  cache_read_input_tokens: 20_000,
  cache_creation: { ephemeral_5m_input_tokens: 2_000, ephemeral_1h_input_tokens: 100 },
  list_cost: { amount: '187', currency: 'USD' },
};
const read = (raw: object) => toSession(SessionSchema.parse({ id: 's', status: 'idle', ...raw })).usage!;

describe('usage on a live anthropic session', () => {
  it('reaches the ledger with its model, cache split and list cost', () => {
    const tokens = ledgerTokens(read({ agent: { model: { id: 'claude-sonnet-5-6' } }, usage }));

    expect(tokens).toEqual({
      vendor: 'anthropic',
      model: 'claude-sonnet-5-6',
      input: 27_100,
      output: 3_200,
      cached: 20_000,
      cacheWrite: 2_100,
      listCostUsd: 1.87,
    });
  });

  it.each([{ amount: '1.5', currency: 'USD' }, { amount: '187', currency: 'EUR' }, null])(
    'drops an unreadable list cost without losing the session: %j',
    (list_cost) => {
      const tokens = ledgerTokens(read({ usage: { ...usage, list_cost } }));
      expect(tokens).toMatchObject({ input: 27_100 });
      expect(tokens).not.toHaveProperty('listCostUsd');
    },
  );
});
