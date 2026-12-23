import { describe, expect, it, vi } from 'vitest';
import type { BuildShot, SubmissionRecord } from '../platform/store.js';
import { awaitsCreatorReply, createShelfGlances } from './studio-shelf-glances.js';

function record(partial: Partial<SubmissionRecord>): SubmissionRecord {
  return { jobId: 1, lastAgentSignalAt: 'a', ...partial } as SubmissionRecord;
}

const shot = { id: 's1', createdAt: '2026-12-23T10:00:00.000Z' } as BuildShot;

describe('createShelfGlances', () => {
  it('asks for one real game frame and leaves creator uploads out', async () => {
    const listBuildShots = vi.fn(async () => [shot]);
    const covers = await createShelfGlances({ listBuildShots })([record({})]);
    expect(covers.get(1)?.cover).toEqual({ source: 'channel', ref: 's1', createdAt: shot.createdAt });
    expect(listBuildShots).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ limit: 1, excludeLabels: expect.arrayContaining(['creator-reference']) }),
    );
  });

  it('reads again only after the row changed', async () => {
    const listBuildShots = vi.fn(async () => [shot]);
    const read = createShelfGlances({ listBuildShots });
    await read([record({})]);
    await read([record({})]);
    expect(listBuildShots).toHaveBeenCalledTimes(1);
    await read([record({ lastAgentSignalAt: 'b' })]);
    expect(listBuildShots).toHaveBeenCalledTimes(2);
  });

  it('keeps the shelf when a picture cannot be read', async () => {
    const listBuildShots = vi.fn(async () => {
      throw new Error('down');
    });
    expect((await createShelfGlances({ listBuildShots })([record({})])).get(1)).toEqual({});
  });
});

describe('awaitsCreatorReply', () => {
  it('is true only while a round is open', () => {
    expect(awaitsCreatorReply(record({ agentState: 'waiting_for_user', state: 'building' }))).toBe(true);
    expect(awaitsCreatorReply(record({ agentState: 'waiting_for_user', state: 'published' }))).toBe(false);
    expect(awaitsCreatorReply(record({ state: 'building' }))).toBe(false);
  });
});
