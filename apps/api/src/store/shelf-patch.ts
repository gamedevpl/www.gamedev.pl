import { FieldValue } from '@google-cloud/firestore';
import { isDeepStrictEqual } from 'node:util';
import { fromStoredSubmission } from './records/submission.js';
import { documentAnswersAlone, SHELF_MIRRORED_FIELDS, toShelfRound, type ShelfDocument } from './records/shelf.js';

type Data = Record<string, unknown>;
export type ShelfPatchFallback = 'unusable' | 'mismatch' | 'unsupported' | 'oversize';

// The guard accepts only flat, literal round edits with stable identity.
export function patchShelfRound(
  shelf: ShelfDocument | null,
  id: string,
  before: Data,
  patch: Data,
  builtAt: string,
): ShelfDocument | ShelfPatchFallback {
  const seq = shelf?.seq;
  if (!documentAnswersAlone(shelf) || seq === undefined || !Number.isSafeInteger(seq) || seq < 1) return 'unusable';
  const previous = toShelfRound(fromStoredSubmission(before));
  if (String(previous.jobId) !== id || !previous.createdAt || !previous.ownerUid) return 'mismatch';
  const index = shelf.rounds.findIndex((round) => round.jobId === previous.jobId);
  if (index < 0 || !isDeepStrictEqual(shelf.rounds[index], previous)) return 'mismatch';
  if (shelf.rounds.some((round, i) => i !== index && round.jobId === previous.jobId)) return 'mismatch';
  if (shelf.rounds.filter((round) => round.ownerUid === previous.ownerUid).length > shelf.ownedCount) return 'mismatch';

  const next = { ...before };
  for (const key of SHELF_MIRRORED_FIELDS) {
    if (!(key in patch) || patch[key] === before[key]) continue;
    const value = patch[key];
    if (typeof value === 'string') next[key] = value;
    else if (value instanceof FieldValue && value.isEqual(FieldValue.delete())) delete next[key];
    else return 'unsupported';
  }
  const rounds = shelf.rounds.slice();
  rounds[index] = toShelfRound(fromStoredSubmission(next));
  const result = { ...shelf, rounds, builtAt, seq: seq + 1 };
  // Leave headroom for Firestore's field and array encoding.
  return Buffer.byteLength(JSON.stringify(result)) < 900_000 ? result : 'oversize';
}
