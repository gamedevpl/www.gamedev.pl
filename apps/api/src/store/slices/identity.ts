import { FieldValue, type Firestore } from '@google-cloud/firestore';
import type { AvatarMode } from '../../platform/creator-profile.js';
import { stripUndefined } from '../firestore-util.js';
import { applyChannelPatch, channelPatchPaths, type NotificationChannelPatch } from '../records/identity.js';
import type { User, HandleRecord, ClaimHandleResult } from '../records/identity.js';
import { claimHandleInMemory, claimHandleFirestore } from './identity-claim-handle.js';
import {
  ensureRecipientCodeInMemory,
  rotateRecipientCodeInMemory,
  getUserByRecipientCodeInMemory,
  ensureRecipientCodeFirestore,
  rotateRecipientCodeFirestore,
  getUserByRecipientCodeFirestore,
  type RecipientCodeRecord,
} from './identity-recipient-code.js';

export interface IdentityStore {
  getUser(uid: string): Promise<User | null>;
  // Case-insensitive handle lookup.
  getUserByHandle(handle: string): Promise<User | null>;
  // Includes cooldown-released rows; getUserByHandle hides those.
  getHandleReservation(handle: string): Promise<HandleRecord | null>;
  // Transactional against handles so two creators can't collide.
  claimHandle(uid: string, handle: string, at: string): Promise<ClaimHandleResult>;
  // Updates profileName / bio / avatarMode only; handle unchanged.
  updateCreatorProfile(
    uid: string,
    patch: { profileName?: string; bio?: string; avatarMode?: AvatarMode },
  ): Promise<User | null>;
  // Drops all handle reservations + profile fields (erasure path).
  releaseCreatorHandles(uid: string, at: string): Promise<string[]>;
  // Marks an account for later erasure; deletes nothing yet.
  scheduleAccountDeletion(uid: string, requestedAt: string, scheduledFor: string): Promise<User | null>;
  // Removes a pending deletion marker (e.g. person re-signs in).
  cancelAccountDeletion(uid: string): Promise<boolean>;
  // Accounts whose recovery window elapsed, oldest deadline first.
  listAccountsDueForDeletion(at: string, limit: number): Promise<User[]>;
  // Null on 0 or 2+ matches -- never signs into the wrong account.
  findUserByEmail(email: string): Promise<User | null>;

  upsertUser(userData: Partial<User> & { uid: string }): Promise<User>;
  // Sets/clears the global email-unsubscribe timestamp (null clears).
  setEmailUnsubscribed(uid: string, at: string | null): Promise<void>;
  // Sets/clears the weekly-digest opt-out timestamp (null clears).
  setDigestOptOut(uid: string, at: string | null): Promise<void>;
  // Null turns concept proposals back on.
  setProposalsMuted(uid: string, at: string | null): Promise<void>;
  // Never cached: a delayed opt-out still spends the creator's money.
  readProposalsMutedAt(uid: string): Promise<string | null>;
  // Writes only the given cells (dotted paths), so concurrent patches never clobber.
  setNotificationChannels(uid: string, patch: NotificationChannelPatch): Promise<void>;
  // Idempotent; null only when uid has no account.
  ensureRecipientCode(uid: string, at: string): Promise<string | null>;
  // Mints a fresh code; the old one stops resolving.
  rotateRecipientCode(uid: string, at: string): Promise<string | null>;
  // Null when nothing wears this code, including a rotated-away one.
  getUserByRecipientCode(code: string): Promise<User | null>;
}

export class InMemoryIdentityStore implements IdentityStore {
  // Not private -- deleteAccountIdentity reaches across these (documented exception, see PR).
  users = new Map<string, User>();
  handles = new Map<string, HandleRecord>();
  recipientCodes = new Map<string, RecipientCodeRecord>();

  constructor(private erasedAt: (uid: string) => string | null = () => null) {}

  async getUser(uid: string): Promise<User | null> {
    const user = this.users.get(uid);
    return user ? { ...user } : null;
  }

  async getUserByHandle(handle: string): Promise<User | null> {
    const key = handle.trim().toLowerCase();
    const reservation = this.handles.get(key);
    if (!reservation || reservation.releasedAt) return null;
    return this.getUser(reservation.uid);
  }

  async getHandleReservation(handle: string): Promise<HandleRecord | null> {
    const key = handle.trim().toLowerCase();
    const reservation = this.handles.get(key);
    return reservation ? { ...reservation } : null;
  }

  async claimHandle(uid: string, handle: string, at: string): Promise<ClaimHandleResult> {
    return claimHandleInMemory(this.users, this.handles, uid, handle, at);
  }

  async updateCreatorProfile(
    uid: string,
    patch: { profileName?: string; bio?: string; avatarMode?: AvatarMode },
  ): Promise<User | null> {
    const user = this.users.get(uid);
    if (!user) return null;
    const updated: User = {
      ...user,
      ...(patch.profileName !== undefined ? { profileName: patch.profileName } : {}),
      ...(patch.bio !== undefined ? { bio: patch.bio } : {}),
      ...(patch.avatarMode !== undefined ? { avatarMode: patch.avatarMode } : {}),
    };
    this.users.set(uid, updated);
    return { ...updated };
  }

  async releaseCreatorHandles(uid: string, at: string): Promise<string[]> {
    const released: string[] = [];
    for (const [key, reservation] of [...this.handles.entries()]) {
      const owns =
        (!reservation.releasedAt && reservation.uid === uid) ||
        (Boolean(reservation.releasedAt) && reservation.previousUid === uid);
      if (!owns) continue;
      this.handles.delete(key);
      released.push(key);
    }
    const user = this.users.get(uid);
    if (user) {
      this.users.set(uid, {
        ...user,
        handle: undefined,
        profileName: undefined,
        bio: undefined,
        avatarMode: undefined,
        profileCreatedAt: undefined,
        handleChangedAt: undefined,
      });
    }
    void at;
    return released.sort();
  }

  async scheduleAccountDeletion(uid: string, requestedAt: string, scheduledFor: string): Promise<User | null> {
    const user = this.users.get(uid);
    if (!user) return null;
    const updated = { ...user, deletionRequestedAt: requestedAt, deletionScheduledFor: scheduledFor };
    this.users.set(uid, updated);
    return { ...updated };
  }

  async cancelAccountDeletion(uid: string): Promise<boolean> {
    const user = this.users.get(uid);
    if (!user?.deletionScheduledFor) return false;
    this.users.set(uid, { ...user, deletionRequestedAt: undefined, deletionScheduledFor: undefined });
    return true;
  }

  async listAccountsDueForDeletion(at: string, limit: number): Promise<User[]> {
    return [...this.users.values()]
      .filter((user) => user.deletionScheduledFor !== undefined && user.deletionScheduledFor <= at)
      .sort((left, right) => left.deletionScheduledFor!.localeCompare(right.deletionScheduledFor!))
      .slice(0, limit)
      .map((user) => ({ ...user }));
  }

  async findUserByEmail(email: string): Promise<User | null> {
    const wanted = email.trim().toLowerCase();
    if (wanted === '') return null;
    const matches = [...this.users.values()].filter((user) => user.email?.trim().toLowerCase() === wanted);
    if (matches.length !== 1) return null;
    return { ...(matches[0] as User) };
  }

  async upsertUser(userData: Partial<User> & { uid: string }): Promise<User> {
    const now = new Date().toISOString();
    const existing = this.users.get(userData.uid);

    const updated: User = {
      uid: userData.uid,
      email: userData.email ?? existing?.email,
      name: userData.name ?? existing?.name,
      picture: userData.picture ?? existing?.picture,
      createdAt: existing?.createdAt ?? now,
      lastLoginAt: now,
      tier: userData.tier ?? existing?.tier ?? 'standard',
      // Preserve email prefs across logins — a re-login must not resubscribe.
      locale: userData.locale ?? existing?.locale,
      emailUnsubscribedAt: existing?.emailUnsubscribedAt ?? null,
      digestOptOutAt: existing?.digestOptOutAt ?? null,
      proposalsMutedAt: existing?.proposalsMutedAt ?? null,
      notificationChannels: existing?.notificationChannels,
      // Carried explicitly -- omitting it silently dropped every activity-hook write.
      activeDays: userData.activeDays ?? existing?.activeDays,
      // Profile fields are never set by sign-in, only claim/update routes.
      handle: existing?.handle,
      profileName: existing?.profileName,
      bio: existing?.bio,
      avatarMode: existing?.avatarMode,
      profileCreatedAt: existing?.profileCreatedAt,
      handleChangedAt: existing?.handleChangedAt,
      deletionRequestedAt: existing?.deletionRequestedAt,
      deletionScheduledFor: existing?.deletionScheduledFor,
      // Never set by sign-in either; dropping it here orphaned the reservation.
      recipientCode: existing?.recipientCode,
      appleSub: existing?.appleSub,
      discoveryJournalSince: existing?.discoveryJournalSince,
    };

    this.users.set(userData.uid, updated);
    return { ...updated };
  }

  async setEmailUnsubscribed(uid: string, at: string | null): Promise<void> {
    const existing = this.users.get(uid);
    if (existing) this.users.set(uid, { ...existing, emailUnsubscribedAt: at });
  }

  async setDigestOptOut(uid: string, at: string | null): Promise<void> {
    const existing = this.users.get(uid);
    if (existing) this.users.set(uid, { ...existing, digestOptOutAt: at });
  }

  async setProposalsMuted(uid: string, at: string | null): Promise<void> {
    const existing = this.users.get(uid);
    if (existing) this.users.set(uid, { ...existing, proposalsMutedAt: at });
  }

  async readProposalsMutedAt(uid: string): Promise<string | null> {
    return this.users.get(uid)?.proposalsMutedAt ?? null;
  }

  async setNotificationChannels(uid: string, patch: NotificationChannelPatch): Promise<void> {
    const user = this.users.get(uid);
    if (user)
      this.users.set(uid, { ...user, notificationChannels: applyChannelPatch(user.notificationChannels, patch) });
  }

  async ensureRecipientCode(uid: string, at: string): Promise<string | null> {
    return ensureRecipientCodeInMemory(this.users, this.recipientCodes, uid, at, this.erasedAt);
  }

  async rotateRecipientCode(uid: string, at: string): Promise<string | null> {
    return rotateRecipientCodeInMemory(this.users, this.recipientCodes, uid, at, this.erasedAt);
  }

  async getUserByRecipientCode(code: string): Promise<User | null> {
    return getUserByRecipientCodeInMemory(this.users, this.recipientCodes, code);
  }
}

// Every authenticated request reads this user; it is the floor.
const USER_CACHE_TTL_MS = 30_000;

// A long-lived instance would otherwise hold every uid it ever served.
const USER_CACHE_MAX = 2_000;

export class FirestoreIdentityStore implements IdentityStore {
  private userCache = new Map<string, { user: User; at: number }>();

  // Bumped by every drop; a read in flight then stores nothing.
  private generation = 0;

  constructor(private db: Firestore) {}

  // Tier and blocks live here, so every write drops it.
  forgetUser(uid: string): void {
    this.userCache.delete(uid);
    this.generation += 1;
  }

  async getUser(uid: string): Promise<User | null> {
    const hit = this.userCache.get(uid);
    if (hit && Date.now() - hit.at < USER_CACHE_TTL_MS) return { ...hit.user };
    const generation = this.generation;
    const docRef = this.db.collection('users').doc(uid);
    const snap = await docRef.get();
    if (!snap.exists) {
      this.forgetUser(uid);
      return null;
    }
    const user = snap.data() as User;
    if (this.generation !== generation) return { ...user };
    if (this.userCache.size >= USER_CACHE_MAX) this.userCache.clear();
    this.userCache.set(uid, { user, at: Date.now() });
    return { ...user };
  }

  async getUserByHandle(handle: string): Promise<User | null> {
    const key = handle.trim().toLowerCase();
    if (!key) return null;
    const snap = await this.db.collection('handles').doc(key).get();
    if (!snap.exists) return null;
    const reservation = snap.data() as HandleRecord;
    if (reservation.releasedAt) return null;
    return this.getUser(reservation.uid);
  }

  async getHandleReservation(handle: string): Promise<HandleRecord | null> {
    const key = handle.trim().toLowerCase();
    if (!key) return null;
    const snap = await this.db.collection('handles').doc(key).get();
    if (!snap.exists) return null;
    return snap.data() as HandleRecord;
  }

  async claimHandle(uid: string, handle: string, at: string): Promise<ClaimHandleResult> {
    const result = await claimHandleFirestore(this.db, uid, handle, at);
    this.forgetUser(uid);
    return result;
  }

  async updateCreatorProfile(
    uid: string,
    patch: { profileName?: string; bio?: string; avatarMode?: AvatarMode },
  ): Promise<User | null> {
    const user = await this.getUser(uid);
    if (!user) return null;
    const updated: User = {
      ...user,
      ...(patch.profileName !== undefined ? { profileName: patch.profileName } : {}),
      ...(patch.bio !== undefined ? { bio: patch.bio } : {}),
      ...(patch.avatarMode !== undefined ? { avatarMode: patch.avatarMode } : {}),
    };
    await this.db.collection('users').doc(uid).set(stripUndefined(patch), { merge: true });
    this.forgetUser(uid);
    return updated;
  }

  async releaseCreatorHandles(uid: string, at: string): Promise<string[]> {
    const released = new Set<string>();
    const user = await this.getUser(uid);
    if (user?.handle) released.add(user.handle);

    // Cooldown-held former handles still block claims; free those too.
    const previous = await this.db.collection('handles').where('previousUid', '==', uid).get();
    for (const doc of previous.docs) released.add(doc.id);
    const owned = await this.db.collection('handles').where('uid', '==', uid).get();
    for (const doc of owned.docs) released.add(doc.id);

    const batch = this.db.batch();
    for (const key of released) {
      batch.delete(this.db.collection('handles').doc(key));
    }
    if (user) {
      batch.set(
        this.db.collection('users').doc(uid),
        {
          handle: FieldValue.delete(),
          profileName: FieldValue.delete(),
          bio: FieldValue.delete(),
          avatarMode: FieldValue.delete(),
          profileCreatedAt: FieldValue.delete(),
          handleChangedAt: FieldValue.delete(),
        },
        { merge: true },
      );
    }
    if (released.size > 0 || user?.handle) {
      await batch.commit();
      this.forgetUser(uid);
    }
    void at;
    return [...released].sort();
  }

  async scheduleAccountDeletion(uid: string, requestedAt: string, scheduledFor: string): Promise<User | null> {
    const ref = this.db.collection('users').doc(uid);
    const outcome = await this.db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists) return null;
      const updated = {
        ...(snap.data() as User),
        deletionRequestedAt: requestedAt,
        deletionScheduledFor: scheduledFor,
      };
      transaction.set(ref, { deletionRequestedAt: requestedAt, deletionScheduledFor: scheduledFor }, { merge: true });
      return updated;
    });
    this.forgetUser(uid);
    return outcome;
  }

  async cancelAccountDeletion(uid: string): Promise<boolean> {
    const ref = this.db.collection('users').doc(uid);
    const cancelled = await this.db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists || !(snap.data() as User).deletionScheduledFor) return false;
      transaction.set(
        ref,
        { deletionRequestedAt: FieldValue.delete(), deletionScheduledFor: FieldValue.delete() },
        { merge: true },
      );
      return true;
    });
    this.forgetUser(uid);
    return cancelled;
  }

  async listAccountsDueForDeletion(at: string, limit: number): Promise<User[]> {
    const snap = await this.db
      .collection('users')
      .where('deletionScheduledFor', '<=', at)
      .orderBy('deletionScheduledFor', 'asc')
      .limit(limit)
      .get();
    return snap.docs.map((doc) => doc.data() as User);
  }

  async findUserByEmail(email: string): Promise<User | null> {
    const trimmed = email.trim();
    if (trimmed === '') return null;

    // Collection-scoped equality; auto-indexed, checks both original and lowercased email.
    const lower = trimmed.toLowerCase();
    const candidates = [lower, ...(trimmed === lower ? [] : [trimmed])];

    for (const candidate of candidates) {
      // limit(2) detects an ambiguous match rather than picking the first one.
      const snap = await this.db.collection('users').where('email', '==', candidate).limit(2).get();
      if (snap.size === 1) return snap.docs[0]?.data() as User;
      if (snap.size > 1) return null;
    }

    return null;
  }

  async upsertUser(userData: Partial<User> & { uid: string }): Promise<User> {
    const now = new Date().toISOString();
    const docRef = this.db.collection('users').doc(userData.uid);

    const written = await this.db.runTransaction(async (transaction) => {
      const snap = await transaction.get(docRef);
      let user: User;

      if (!snap.exists) {
        user = {
          uid: userData.uid,
          email: userData.email,
          name: userData.name,
          picture: userData.picture,
          createdAt: now,
          lastLoginAt: now,
          tier: userData.tier ?? 'standard',
          locale: userData.locale,
          activeDays: userData.activeDays,
        };
      } else {
        const existing = snap.data() as User;
        user = {
          ...existing,
          email: userData.email ?? existing.email,
          name: userData.name ?? existing.name,
          picture: userData.picture ?? existing.picture,
          lastLoginAt: now,
          tier: userData.tier ?? existing.tier,
          // existing was silently kept before -- dropping every incoming update.
          locale: userData.locale ?? existing.locale,
          activeDays: userData.activeDays ?? existing.activeDays,
        };
      }

      transaction.set(docRef, stripUndefined(user), { merge: true });
      return user;
    });
    this.forgetUser(userData.uid);
    return written;
  }

  async setEmailUnsubscribed(uid: string, at: string | null): Promise<void> {
    await this.db.collection('users').doc(uid).set({ emailUnsubscribedAt: at }, { merge: true });
    this.forgetUser(uid);
  }

  async setDigestOptOut(uid: string, at: string | null): Promise<void> {
    await this.db.collection('users').doc(uid).set({ digestOptOutAt: at }, { merge: true });
    this.forgetUser(uid);
  }

  async setProposalsMuted(uid: string, at: string | null): Promise<void> {
    await this.db.collection('users').doc(uid).set({ proposalsMutedAt: at }, { merge: true });
    this.forgetUser(uid);
  }

  async setNotificationChannels(uid: string, patch: NotificationChannelPatch): Promise<void> {
    const fields = Object.fromEntries(channelPatchPaths(patch).map(([k, v]) => [k, v ?? FieldValue.delete()]));
    if (Object.keys(fields).length > 0) await this.db.collection('users').doc(uid).update(fields);
    this.forgetUser(uid);
  }

  // Straight to the document; another instance's window is not ours.
  async readProposalsMutedAt(uid: string): Promise<string | null> {
    const snap = await this.db.collection('users').doc(uid).get();
    return (snap.data() as { proposalsMutedAt?: string | null } | undefined)?.proposalsMutedAt ?? null;
  }

  async ensureRecipientCode(uid: string, at: string): Promise<string | null> {
    const code = await ensureRecipientCodeFirestore(this.db, uid, at);
    if (code) this.forgetUser(uid);
    return code;
  }

  async rotateRecipientCode(uid: string, at: string): Promise<string | null> {
    const code = await rotateRecipientCodeFirestore(this.db, uid, at);
    if (code) this.forgetUser(uid);
    return code;
  }

  async getUserByRecipientCode(code: string): Promise<User | null> {
    return getUserByRecipientCodeFirestore(this.db, code);
  }
}
