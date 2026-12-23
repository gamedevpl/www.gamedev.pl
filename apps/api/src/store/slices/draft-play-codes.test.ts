import type { Firestore } from '@google-cloud/firestore';
import { expect, it } from 'vitest';
import { fakeFirestore } from '../fake-firestore.js';
import { DraftPlayCodes, type DraftPlayCode } from './draft-play-codes.js';

const T0 = 1_000_000;
const limit = (nowMs: number) => ({ nowMs, windowMs: 600_000, max: 2 });
const code = (hash: string, createdAt = T0, uid = 'g:a'): DraftPlayCode => ({
  hash,
  uid,
  jobId: 1,
  slug: 'sky',
  version: 'v1',
  createdAt,
  expiresAt: createdAt + 180_000,
});

it.each([
  ['memory', () => new DraftPlayCodes()],
  ['firestore', () => new DraftPlayCodes(fakeFirestore().db as unknown as Firestore)],
] as const)('%s: single use, expiry, limits and erasure', async (_name, create) => {
  const codes = create();
  expect(await codes.mint(code('h1'), limit(T0))).toBe(true);
  expect(await codes.mint(code('h2'), limit(T0))).toBe(true);
  // Used rows still count toward the window.
  expect(await codes.consume('h1', T0 + 1)).toMatchObject({ hash: 'h1', slug: 'sky' });
  expect(await codes.consume('h1', T0 + 2)).toBeNull();
  expect(await codes.mint(code('h3'), limit(T0 + 3))).toBe(false);
  expect(await codes.mint(code('other', T0, 'g:b'), limit(T0))).toBe(true);
  // Expired: refused, and burned.
  expect(await codes.consume('h2', T0 + 180_000)).toBeNull();
  expect(await codes.consume('missing', T0)).toBeNull();
  // Past the window the old rows are pruned and minting resumes.
  expect(await codes.mint(code('h4', T0 + 700_000), limit(T0 + 700_000))).toBe(true);
  await codes.erase('g:a');
  expect(await codes.consume('h4', T0 + 700_001)).toBeNull();
  expect(await codes.consume('other', T0 + 1)).toMatchObject({ uid: 'g:b' });
});
