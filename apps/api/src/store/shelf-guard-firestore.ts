import { FieldValue, Firestore } from '@google-cloud/firestore';
import type { DocumentReference, Transaction } from '@google-cloud/firestore';
import { SHELF_MIRRORED_FIELDS, SHELF_VERSION, type ShelfDocument } from './records/shelf.js';
import { currentReadTally, noteReadTally } from './read-meter.js';
import { patchShelfRound, type ShelfPatchFallback } from './shelf-patch.js';

export { FieldValue, Firestore };

declare const shelfGuarded: unique symbol;
export type GuardedFirestore = Firestore & { readonly [shelfGuarded]: true };

type Data = Record<string, unknown>;
const WRITES = new Set(['set', 'update', 'create', 'delete']);

function notePatchFallback(reason: ShelfPatchFallback | 'patch_error' | 'write_error'): void {
  // Later jobs can encounter the tombstone from an earlier failure.
  if (reason === 'unusable' && currentReadTally()?.notes?.shelfPatchFallback) return;
  noteReadTally('shelfPatchFallback', reason);
}

function blindTombstone(builtAt: string): Data {
  return {
    version: SHELF_VERSION,
    builtAt,
    sourceCount: 0,
    ownedCount: 0,
    rounds: [],
    stale: true,
    // Deleting resets seq and lets an old rebuild win.
    seq: FieldValue.increment(1),
  };
}

function isData(value: unknown): value is Data {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

function membersOf(record: Data | null): string[] {
  if (!record) return [];
  const uids = [
    record.ownerUid,
    ...(Array.isArray(record.memberUids) ? record.memberUids : []),
    ...(Array.isArray(record.editorUids) ? record.editorUids : []),
  ];
  return uids.filter((uid): uid is string => typeof uid === 'string');
}

interface Mutation {
  ref: DocumentReference;
  collection: 'submissions' | 'gameAccess';
  patch: Data | null;
  merge: boolean;
}

function mutation(method: string, ref: DocumentReference, args: unknown[]): Mutation | null {
  const segments = ref.path.split('/');
  const collection = segments[0];
  if (segments.length !== 2 || (collection !== 'submissions' && collection !== 'gameAccess')) return null;
  const [data, options] = args;
  const patch = isData(data) && method !== 'delete' ? data : null;
  const merge =
    (method === 'update' || (method === 'set' && isData(options) && options.merge === true)) &&
    !!patch &&
    !Object.keys(patch).some((key) => key.includes('.') || key.includes('`'));
  return { ref, collection, patch, merge };
}

function changesShelf({ collection, merge, patch }: Mutation, before: Data | null): boolean {
  if (collection === 'gameAccess' || !merge || !patch) return true;
  return SHELF_MIRRORED_FIELDS.some((key) => key in patch && (!before || patch[key] !== before[key]));
}

// Resolve both sides before committing, including deletes and blind writes.
async function planShelves(
  db: Firestore,
  tx: Transaction,
  seen: Map<string, Data | null>,
  mutations: Mutation[],
  singleWrite: boolean,
  at: string,
): Promise<Map<string, Data | ShelfDocument>> {
  const shelves = new Map<string, Data | ShelfDocument>();
  const invalidate = (uid: unknown) => {
    if (typeof uid === 'string') shelves.set(uid, blindTombstone(at));
  };
  const slugs = new Set<string>();
  const claimants = new Set<string>();
  let candidate: { id: string; before: Data; patch: Data } | undefined;
  for (const change of mutations) {
    const { ref, collection, patch, merge } = change;
    const read = seen.get(ref.path);
    if (!changesShelf(change, read ?? null)) continue;
    const before = read === undefined ? ((await tx.get(ref)).data() ?? null) : read;
    if (collection === 'gameAccess') {
      membersOf(before).forEach(invalidate);
      membersOf(patch).forEach(invalidate);
      claimants.add(ref.id);
      continue;
    }
    for (const record of [before, patch]) {
      invalidate(record?.ownerUid);
      if (typeof record?.slug === 'string') slugs.add(record.slug);
    }
    if (
      singleWrite &&
      read &&
      merge &&
      patch &&
      ['jobId', 'createdAt', 'ownerUid', 'slug'].every((key) => !(key in patch) || patch[key] === read[key])
    ) {
      candidate = { id: ref.id, before: read, patch };
    }
  }

  for (const slug of claimants) {
    const rounds = await tx.get(db.collection('submissions').where('slug', '==', slug).select('ownerUid'));
    for (const doc of rounds.docs) invalidate(doc.data().ownerUid);
  }
  for (const slug of slugs) {
    const ref = db.collection('gameAccess').doc(slug);
    const known = seen.get(ref.path);
    const access = known === undefined ? ((await tx.get(ref)).data() ?? null) : known;
    membersOf(access).forEach(invalidate);
    // The author must still own the game. Editors stay invalidated.
    if (
      !access ||
      access.ownerUid !== candidate?.before.ownerUid ||
      access.slug !== slug ||
      !Array.isArray(access.editorUids) ||
      !Array.isArray(access.memberUids) ||
      !access.memberUids.includes(access.ownerUid)
    )
      candidate = undefined;
  }
  const uid = candidate?.before.ownerUid;
  if (candidate && typeof uid === 'string') {
    try {
      const snap = await tx.get(db.collection('shelves').doc(uid));
      const patched = patchShelfRound(
        (snap.data() as ShelfDocument | undefined) ?? null,
        candidate.id,
        candidate.before,
        candidate.patch,
        at,
      );
      if (typeof patched === 'string') notePatchFallback(patched);
      else shelves.set(uid, patched);
    } catch {
      notePatchFallback('patch_error');
    }
  }
  return shelves;
}

// Firestore requires all reads before writes, including the guard's reads.
async function guardedTransaction<T>(
  real: Transaction,
  db: Firestore,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  const seen = new Map<string, Data | null>();
  const mutations: Mutation[] = [];
  const writes: Array<() => void> = [];
  const tx: Transaction = new Proxy(real, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (prop === 'get' || prop === 'getAll') {
        return async (...args: unknown[]) => {
          if (writes.length)
            throw new Error('Firestore transactions require all reads to be executed before all writes.');
          const result = await value.apply(target, args);
          // Projected queries and field masks cannot prove a complete before image.
          if (prop === 'get' && result.ref && /^(submissions|gameAccess)\/[^/]+$/.test(result.ref.path))
            seen.set(result.ref.path, result.data() ?? null);
          return result;
        };
      }
      if (typeof prop === 'string' && WRITES.has(prop)) {
        return (ref: DocumentReference, ...args: unknown[]) => {
          const change = mutation(prop, ref, args);
          if (change) mutations.push(change);
          writes.push(() => value.apply(target, [ref, ...args]));
          return tx;
        };
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const result = await fn(tx);
  const at = new Date().toISOString();
  const shelves = await planShelves(db, real, seen, mutations, writes.length === 1, at);
  for (const write of writes) write();
  for (const [uid, shelf] of shelves) {
    const ref = db.collection('shelves').doc(uid);
    try {
      real.set(ref, { ...shelf });
    } catch {
      if (!shelf.stale) notePatchFallback('write_error');
      real.set(ref, blindTombstone(at));
    }
  }
  return result;
}

export function createGuardedFirestore(db: Firestore): GuardedFirestore {
  const runTransaction = <T>(
    fn: (tx: Transaction) => Promise<T>,
    options?: Parameters<Firestore['runTransaction']>[1],
  ) => db.runTransaction((real) => guardedTransaction(real, db, fn), options);

  return new Proxy(db, {
    get(target, prop) {
      if (prop === 'runTransaction') return runTransaction;
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as GuardedFirestore;
}
