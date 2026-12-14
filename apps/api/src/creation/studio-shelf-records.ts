import type { Store, SubmissionRecord } from '../platform/store.js';
import type { ShelfDocument } from '../store/records/shelf.js';
import type { GameAccessRecord } from '../store/records/game-access.js';
import { canonicalGameAccess, type GameAccessResolveStore } from '../platform/game-access-resolve.js';
import { canActOnSubmissionOrSlug, isGameMember } from '../platform/game-access-permissions.js';
import {
  documentAnswersAlone,
  noteShelfOrigin,
  ownerCountAgrees,
  recordsFromShelf,
  shelfOwnerErased,
  shelfSnapshot,
  type ShelfSnapshot,
} from './shelf-source.js';

export type ShelfStore = Pick<
  Store,
  | 'listSubmissionsByOwner'
  | 'getSubmissionBySlug'
  | 'getSubmission'
  | 'countSubmissionsBySlug'
  | 'getShelf'
  | 'getUser'
  | 'putShelfIfUnchanged'
  | 'tombstoneShelf'
  | 'countSubmissionsByOwner'
> &
  GameAccessResolveStore;

export type ShelfRecordsObserver = (
  records: SubmissionRecord[],
  ownedNow?: number,
  snapshot?: ShelfSnapshot,
) => Promise<void>;

// `verify` decides which reads pay source anyway; absent means never.
export interface ShelfReadOptions {
  fromDocument: boolean;
  verify?: (ownerUid: string) => boolean;
}

function jobIdFromToken(token: string): number | null {
  try {
    const [raw] = Buffer.from(token, 'base64url').toString('utf8').split('.');
    if (!raw || !/^\d+$/.test(raw)) return null;
    const jobId = Number.parseInt(raw, 10);
    return Number.isSafeInteger(jobId) && jobId > 0 ? jobId : null;
  } catch {
    return null;
  }
}

async function lookupRequested(
  store: ShelfStore,
  requested: string,
  mintStatusToken: (jobId: number) => string,
): Promise<SubmissionRecord | null> {
  const bySlug = await store.getSubmissionBySlug(requested);
  if (bySlug) return bySlug;
  const jobId = jobIdFromToken(requested);
  if (!jobId || mintStatusToken(jobId) !== requested) return null;
  return store.getSubmission(jobId);
}

// Cheap pre-filter; another uid may hold rounds this owner cannot see.
export function ownerQueryCoversAccess(
  access: GameAccessRecord,
  ownerUid: string,
  owned: readonly Pick<SubmissionRecord, 'slug'>[],
): boolean {
  return (
    access.ownerUid === ownerUid &&
    access.accessRevision === 1 &&
    access.editorUids.length === 0 &&
    access.capabilitiesRevokedAtRevision === undefined &&
    access.memberRevocations === undefined &&
    owned.some((record) => record.slug === access.slug)
  );
}

async function slugRounds(
  store: ShelfStore,
  access: GameAccessRecord,
  ownerUid: string,
  records: SubmissionRecord[],
): Promise<SubmissionRecord[]> {
  if (!ownerQueryCoversAccess(access, ownerUid, records)) return store.listSubmissionsBySlug(access.slug);
  const mine = records.filter((record) => record.slug === access.slug);
  const total = await store.countSubmissionsBySlug(access.slug);
  if (total === mine.length) return mine;
  return store.listSubmissionsBySlug(access.slug);
}

export async function reconcileTransferredOwnership(
  store: ShelfStore,
  ownerUid: string,
  records: SubmissionRecord[],
): Promise<SubmissionRecord[]> {
  const memberAccess = await store.listGameAccessByMember(ownerUid);
  const canonicalSlugs = new Set(memberAccess.map((a) => a.slug));

  const nonCanonical = records.filter((r) => !r.slug || !canonicalSlugs.has(r.slug));
  // Non-canonical rounds stay visible unless a canonical row excludes this author.
  const excluded = new Set<string>();
  const slugs = new Set(nonCanonical.flatMap((record) => (record.slug ? [record.slug] : [])));
  await Promise.all(
    [...slugs].map(async (slug) => {
      const access = await store.getGameAccess(slug);
      if (access && !isGameMember(canonicalGameAccess(access), ownerUid)) excluded.add(slug);
    }),
  );
  const kept = nonCanonical.filter((record) => !record.slug || !excluded.has(record.slug));

  const canonicalJobs = await Promise.all(memberAccess.map((access) => slugRounds(store, access, ownerUid, records)));

  return [...canonicalJobs.flat(), ...kept];
}

export async function readOwnerShelfRecords(
  store: ShelfStore,
  ownerUid: string,
  observe: ShelfRecordsObserver | undefined,
  read: ShelfReadOptions | undefined,
): Promise<SubmissionRecord[]> {
  const verified = read?.fromDocument && read.verify?.(ownerUid);
  const check = read?.fromDocument && !verified;
  let shelf: ShelfDocument | null | undefined;
  let ownedNow: number | undefined;
  try {
    if (check) ownedNow = await store.countSubmissionsByOwner(ownerUid);
    // Read after count for revocations, before source for repair.
    if (check || observe) shelf = await store.getShelf(ownerUid);
  } catch {
    // The source still answers when the mirror is unavailable.
  }
  if (ownedNow !== undefined && shelf && documentAnswersAlone(shelf) && ownerCountAgrees(shelf, ownedNow)) {
    noteShelfOrigin('document');
    return recordsFromShelf(shelf);
  }
  noteShelfOrigin(verified ? 'verified' : 'source');
  if ((!shelf || shelf.stale) && (await shelfOwnerErased(store, ownerUid))) return [];
  const owned = await store.listSubmissionsByOwner(ownerUid);
  const records = await reconcileTransferredOwnership(store, ownerUid, owned);
  // Without a pre-scan sequence, defer repair to the next reader.
  if (observe && shelf !== undefined) {
    const snapshot = shelfSnapshot(store, ownerUid, shelf, records, owned.length);
    await observe(records, ownedNow ?? owned.length, snapshot);
  }
  return records;
}

// Owner-query lag: document GET still finds a just-written draft.
export async function loadShelfRecords(
  store: ShelfStore,
  ownerUid: string,
  requested: string | undefined,
  mintStatusToken: (jobId: number) => string,
  observe?: ShelfRecordsObserver,
  read?: ShelfReadOptions,
): Promise<SubmissionRecord[]> {
  const records = await readOwnerShelfRecords(store, ownerUid, observe, read);
  if (!requested || (!records.length && (await shelfOwnerErased(store, ownerUid)))) return records;
  const known = records.some((record) => record.slug === requested || mintStatusToken(record.jobId) === requested);
  if (known) return records;

  const extra = await lookupRequested(store, requested, mintStatusToken);
  if (!extra) return records;
  if (!(await canActOnSubmissionOrSlug(store, extra, ownerUid, 'read'))) return records;
  if (extra.slug) {
    const slugJobs = await store.listSubmissionsBySlug(extra.slug);
    const jobs = slugJobs.length > 0 ? slugJobs : [extra];
    // The newest round can be an abandoned one over a live build.
    if (!jobs.some((job) => !job.abandonedAt)) return records;
    const jobIds = new Set(jobs.map((j) => j.jobId));
    return [...jobs, ...records.filter((record) => !jobIds.has(record.jobId))];
  }
  if (extra.abandonedAt) return records;
  return [extra, ...records.filter((record) => record.jobId !== extra.jobId)];
}
