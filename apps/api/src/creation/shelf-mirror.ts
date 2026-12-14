import { buildShelfDocument, type ShelfDocument } from '../store/records/shelf.js';
import { resolveGameAccess } from '../platform/game-access-resolve.js';
import { shelfOwnerErased } from './shelf-source.js';
import { reconcileTransferredOwnership, type ShelfStore } from './studio-shelf-records.js';

// Structural, not Pick<Store>: the store builds the mirror.
export type ShelfMirrorStore = ShelfStore & {
  deleteShelf(ownerUid: string): Promise<void>;
};

export interface ShelfMirrorOptions {
  store: ShelfMirrorStore;
  now: () => number;
  // Best-effort: a mirror failure must never fail the write it followed.
  onError?: (error: unknown, context: { ownerUid?: string; jobId?: number }) => void;
}

export interface ShelfMirror {
  // The document written, or null when nothing could be.
  rebuild(ownerUid: string): Promise<ShelfDocument | null>;
  // The writers know a job, not an owner.
  afterJobWrite(jobId: number): Promise<void>;
  forget(ownerUid: string): Promise<void>;
  pending(): number;
}

export function createShelfMirror(options: ShelfMirrorOptions): ShelfMirror {
  const { store, now } = options;
  const inFlight = new Map<string, Promise<ShelfDocument | null>>();

  const report = (error: unknown, context: { ownerUid?: string; jobId?: number }) => {
    options.onError?.(error, context);
  };

  async function rebuildNow(ownerUid: string): Promise<ShelfDocument | null> {
    const current = await store.getShelf(ownerUid);
    const seq = current?.seq ?? 0;
    if ((!current || current.stale) && (await shelfOwnerErased(store, ownerUid))) {
      await discard(ownerUid);
      return null;
    }
    const owned = await store.listSubmissionsByOwner(ownerUid);
    const records = await reconcileTransferredOwnership(store, ownerUid, owned);
    const shelf = buildShelfDocument(records, new Date(now()).toISOString(), owned.length);
    if (await store.putShelfIfUnchanged(ownerUid, shelf, seq)) return shelf;

    // Another writer won. Defer the next scan to a reader.
    report(new Error('shelf rebuild lost the sequence race'), { ownerUid });
    await discard(ownerUid);
    return null;
  }

  // A delete resets seq, so an earlier pass would win.
  async function discard(ownerUid: string): Promise<void> {
    try {
      await store.tombstoneShelf(ownerUid, new Date(now()).toISOString());
    } catch (error) {
      report(error, { ownerUid });
    }
  }

  function rebuild(ownerUid: string): Promise<ShelfDocument | null> {
    const running = inFlight.get(ownerUid);
    if (running) return running;
    const work = rebuildNow(ownerUid)
      .catch(async (error: unknown) => {
        report(error, { ownerUid });
        await discard(ownerUid);
        return null;
      })
      .finally(() => inFlight.delete(ownerUid));
    inFlight.set(ownerUid, work);
    return work;
  }

  return {
    rebuild,
    async afterJobWrite(jobId) {
      try {
        const record = await store.getSubmission(jobId);
        if (!record?.ownerUid) return;

        // The author's shelf still lists it until it is rebuilt too.
        const owners = new Set([record.ownerUid]);
        const editors = new Set<string>();
        if (record.slug) {
          const access = await resolveGameAccess(store, record.slug);
          owners.add(access.owner.kind === 'creator' ? access.owner.uid : record.ownerUid);
          for (const uid of access.editorUids) editors.add(uid);
        }
        for (const ownerUid of owners) await rebuild(ownerUid);

        // A co-editor's own count never moves; only this does.

        // Tombstoned, not rebuilt: writes outpace a collaborator's reads.
        for (const uid of editors) {
          if (!owners.has(uid)) await discard(uid);
        }
      } catch (error) {
        report(error, { jobId });
      }
    },
    async forget(ownerUid) {
      try {
        await store.deleteShelf(ownerUid);
      } catch (error) {
        report(error, { ownerUid });
      }
    },
    pending() {
      return inFlight.size;
    },
  };
}
