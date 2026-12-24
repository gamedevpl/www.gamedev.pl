import { describe, expect, it, vi } from 'vitest';
import type { BuildShot, SubmissionRecord } from '../platform/store.js';
import { fromShelfRound, toShelfRound } from '../store/records/shelf.js';
import { awaitsCreatorReply, createShelfGlances } from './studio-shelf-glances.js';

function record(partial: Partial<SubmissionRecord>): SubmissionRecord {
  return { jobId: 1, lastAgentSignalAt: 'a', ...partial } as SubmissionRecord;
}

const shot = { id: 's1', createdAt: '2026-12-23T10:00:00.000Z' } as BuildShot;

const getSubmission = async () => null;

describe('createShelfGlances', () => {
  it('asks for one real game frame and leaves creator uploads out', async () => {
    const listBuildShots = vi.fn(async () => [shot]);
    const covers = await createShelfGlances({ listBuildShots, getSubmission })([record({})]);
    expect(covers.get(1)?.cover).toEqual({ source: 'channel', ref: 's1', createdAt: shot.createdAt });
    expect(listBuildShots).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ limit: 1, excludeLabels: expect.arrayContaining(['creator-reference']) }),
    );
  });

  it('falls back to a frame of our own check, past the empty opening', async () => {
    const metadata = { captures: { opening: { file: 'opening.png' }, goal: { file: 'goal.png' } } };
    const getDerivedArtifact = vi.fn(async () => Buffer.from(JSON.stringify(metadata)));
    const read = createShelfGlances({ listBuildShots: vi.fn(async () => []), getSubmission }, { getDerivedArtifact });
    const row = record({ slug: 'soccer', previewVersion: 'v1', deliveredVersion: 'v2' });
    expect((await read([row])).get(1)?.cover).toEqual({ source: 'gate', ref: 'v2/goal.png' });
    await read([row]);
    expect(getDerivedArtifact).toHaveBeenCalledTimes(1);
  });

  it('tries the check frame again after a failed read', async () => {
    const getDerivedArtifact = vi.fn(async () => {
      throw new Error('down');
    });
    const read = createShelfGlances({ listBuildShots: vi.fn(async () => []), getSubmission }, { getDerivedArtifact });
    const row = record({ slug: 'soccer', deliveredVersion: 'v2' });
    expect((await read([row])).get(1)).toEqual({});
    await read([row]);
    expect(getDerivedArtifact).toHaveBeenCalledTimes(2);
  });

  it('reads again only after the row changed', async () => {
    const listBuildShots = vi.fn(async () => [shot]);
    const read = createShelfGlances({ listBuildShots, getSubmission });
    await read([record({})]);
    await read([record({})]);
    expect(listBuildShots).toHaveBeenCalledTimes(1);
    await read([record({ lastAgentSignalAt: 'b' })]);
    expect(listBuildShots).toHaveBeenCalledTimes(2);
  });

  it('finds an open question behind a mirrored row', async () => {
    const waiting = record({ agentState: 'waiting_for_user', state: 'building', transitions: [] });
    const mirrored = fromShelfRound(toShelfRound(waiting));
    const getSubmission = vi.fn(async () => waiting);
    const read = createShelfGlances({ listBuildShots: vi.fn(async () => []), getSubmission });
    expect((await read([mirrored])).get(1)?.awaitsReply).toBe(true);
  });

  it('spends no extra read on a settled or complete row', async () => {
    const getSubmission = vi.fn(async () => null);
    const read = createShelfGlances({ listBuildShots: vi.fn(async () => []), getSubmission });
    await read([record({ state: 'published' }), record({ jobId: 2, state: 'building', transitions: [] })]);
    expect(getSubmission).not.toHaveBeenCalled();
  });

  it('keeps the shelf when a picture cannot be read', async () => {
    const listBuildShots = vi.fn(async () => {
      throw new Error('down');
    });
    expect((await createShelfGlances({ listBuildShots, getSubmission })([record({})])).get(1)).toEqual({});
  });
});

describe('awaitsCreatorReply', () => {
  it('is true only while a round is open', () => {
    expect(awaitsCreatorReply(record({ agentState: 'waiting_for_user', state: 'building' }))).toBe(true);
    expect(awaitsCreatorReply(record({ agentState: 'waiting_for_user', state: 'published' }))).toBe(false);
    expect(awaitsCreatorReply(record({ state: 'building' }))).toBe(false);
  });
});
