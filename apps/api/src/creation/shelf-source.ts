// Where a shelf read gets its rounds.

import { erasedIncarnation } from '../store/records/game-access.js';
import type { ShelfStore } from './studio-shelf-records.js';
import {
  buildShelfDocument,
  documentAnswersAlone,
  fromShelfRound,
  type ShelfDocument,
} from '../store/records/shelf.js';
import { noteReadTally } from '../store/read-meter.js';
import type { SubmissionRecord } from '../store/records/submission.js';

// A count() checks each read, so full source stays rare.
export const SHELF_VERIFY_EVERY = 100;

// 'source' means the document could not answer; 'verified' is a sampled read.
export type ShelfOrigin = 'document' | 'source' | 'verified';

export { documentAnswersAlone };

// One aggregation against the size the document was built from.
export function ownerCountAgrees(shelf: ShelfDocument, ownedNow: number): boolean {
  return shelf.ownedCount === ownedNow;
}

export function recordsFromShelf(shelf: ShelfDocument): SubmissionRecord[] {
  return shelf.rounds.map(fromShelfRound);
}

// A process-wide counter samples whoever polls hardest; count per owner.

// Bounded: evicting an owner only costs that owner one source read.
export const SHELF_VERIFY_OWNERS = 5000;

// Every owner's first read is verified, then every Nth of theirs.
export function createShelfVerifySampler(
  every: number = SHELF_VERIFY_EVERY,
  capacity: number = SHELF_VERIFY_OWNERS,
): (ownerUid: string) => boolean {
  const seen = new Map<string, number>();
  return (ownerUid: string) => {
    if (every <= 0) return true;
    const next = (seen.get(ownerUid) ?? 0) + 1;
    // Re-inserting moves the key last, so eviction takes the coldest.
    seen.delete(ownerUid);
    seen.set(ownerUid, next);
    if (seen.size > capacity) seen.delete(seen.keys().next().value!);
    // (next - 1) % every, so a window of one verifies every read.
    return (next - 1) % every === 0;
  };
}

// One cadence per app, shared by both routes; fresh per test app.
const SAMPLER = Symbol.for('gamedevpl.shelfVerifySampler');
type SamplerHost = { [SAMPLER]?: (ownerUid: string) => boolean };
export function shelfVerifySamplerFor(app: object): (ownerUid: string) => boolean {
  const host = app as SamplerHost;
  host[SAMPLER] ??= createShelfVerifySampler();
  return host[SAMPLER];
}

// Surfaces in the request's `firestore reads` line, next to fsReads.
export function noteShelfOrigin(origin: ShelfOrigin): void {
  noteReadTally('shelfOrigin', origin);
}

// Judged before the deep-link merge adds its record.
export interface ShelfSnapshot {
  shelf: ShelfDocument | null;
  repair(): Promise<boolean>;
}
export async function shelfOwnerErased(store: ShelfStore, ownerUid: string): Promise<boolean> {
  const at = await store.getAccountErasure(ownerUid);
  return at !== null && erasedIncarnation(await store.getUser(ownerUid), at);
}

export function shelfSnapshot(
  store: ShelfStore,
  ownerUid: string,
  shelf: ShelfDocument | null,
  records: SubmissionRecord[],
  ownedCount: number,
): ShelfSnapshot {
  const seq = shelf?.seq ?? 0;
  return {
    shelf,
    async repair() {
      const at = new Date().toISOString();
      let repaired: boolean;
      try {
        repaired = await store.putShelfIfUnchanged(ownerUid, buildShelfDocument(records, at, ownedCount), seq);
      } catch (error) {
        await store.tombstoneShelf(ownerUid, at);
        throw error;
      }
      // A patch to another round can carry the detected drift forward.
      if (!repaired && documentAnswersAlone(shelf)) await store.tombstoneShelf(ownerUid, at);
      return repaired;
    },
  };
}
