import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { canActOnGame, memberKey, viewerRoleOnGame } from '../platform/game-access-permissions.js';
import { resolveGameAccess } from '../platform/game-access-resolve.js';
import { isRecipientCodeShape } from '../platform/recipient-code.js';
import { isCanonicalSlug } from '../platform/slug-policy.js';
import { flagGate, notifySecurity } from '../platform/step-up.js';
import type { GameEditorInvitation, ShareNotificationType } from '../platform/store.js';
import type { Store } from '../platform/store.js';
import { invalidateEditorInviteInboxCache, readIncomingEditorInvitesCached } from './editor-invite-inbox-cache.js';

export interface GameEditorInviteRoutesOptions {
  store: Store;
  now?: () => number;
  notifyShare?: (event: ShareNotice) => Promise<void>;
}

export interface ShareNotice {
  type: ShareNotificationType;
  uid: string;
  slug: string;
  gameTitle: string;
  actorName: string;
}

export interface EditorInviteSummary {
  inviteId: string;
  slug: string;
  status: GameEditorInvitation['status'];
  you: 'sender' | 'recipient';
  counterparty: { profileName: string };
  memberKey: string;
  createdAt: string;
  expiresAt: string;
}

const InviteBody = z.object({ recipientCode: z.string().min(1).max(64) });
const SlugParams = z.object({ slug: z.string().max(61).refine(isCanonicalSlug) });
const MemberParams = SlugParams.extend({ memberKey: z.string().min(8).max(64) });
const InviteIdParams = z.object({ inviteId: z.string().uuid() });
const InviteCancelParams = SlugParams.extend({ inviteId: z.string().uuid() });

export function requireUser(
  request: { user?: { uid: string; tier?: string } | null },
  reply: { status: (code: number) => { send: (body: unknown) => unknown } },
): boolean {
  if (!request.user) {
    reply.status(401).send({ error: 'authentication required' });
    return false;
  }
  if (request.user.tier === 'blocked') {
    reply.status(403).send({ error: 'account is blocked' });
    return false;
  }
  return true;
}

export async function describeParticipant(store: Store, uid: string): Promise<string> {
  const user = await store.getUser(uid);
  return user?.profileName?.trim() || user?.handle || 'a creator';
}

export async function gameTitle(store: Store, slug: string): Promise<string> {
  const tip = await store.getSubmissionBySlug(slug);
  return tip?.title?.trim() || slug;
}

async function toSummary(store: Store, invite: GameEditorInvitation, viewerUid: string): Promise<EditorInviteSummary> {
  const isSender = invite.senderUid === viewerUid;
  const counterpartyUid = isSender ? invite.recipientUid : invite.senderUid;
  return {
    inviteId: invite.inviteId,
    slug: invite.slug,
    status: invite.status,
    you: isSender ? 'sender' : 'recipient',
    counterparty: { profileName: await describeParticipant(store, counterpartyUid) },
    memberKey: memberKey(invite.slug, invite.recipientUid),
    createdAt: invite.createdAt,
    expiresAt: invite.expiresAt,
  };
}

// A recipient never sees invites from people they block.
async function withoutBlockedSenders(
  store: Store,
  uid: string,
  invites: GameEditorInvitation[],
): Promise<GameEditorInvitation[]> {
  if (invites.length === 0) return invites;
  const blocked = new Set((await store.listContributorBlocks(uid)).map((block) => block.blockedUid));
  return blocked.size === 0 ? invites : invites.filter((invite) => !blocked.has(invite.senderUid));
}

async function safeNotify(
  notifyShare: GameEditorInviteRoutesOptions['notifyShare'],
  event: ShareNotice,
): Promise<void> {
  if (!notifyShare) return;
  try {
    await notifyShare(event);
  } catch {
    // A mailer fault must not undo membership.
  }
}

export async function registerGameEditorInviteRoutes(
  app: FastifyInstance,
  options: GameEditorInviteRoutesOptions,
): Promise<void> {
  const { store } = options;
  const now = options.now ?? Date.now;
  const slugOf = (request: FastifyRequest) => (request.params as { slug?: string }).slug?.slice(0, 128) || null;
  const inviteGate = flagGate(app, 'game.editor.invite', slugOf, { late: true });
  const removeGate = flagGate(app, 'game.editor.remove', slugOf, { late: true });

  app.post(
    '/api/me/studio/games/:slug/editors/invites',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } }, preHandler: inviteGate.preHandler },
    async (request, reply) => {
      if (!requireUser(request, reply)) return reply;
      const params = SlugParams.safeParse(request.params);
      if (!params.success) return reply.status(400).send({ error: 'invalid slug' });
      const { slug } = params.data;
      const body = InviteBody.safeParse(request.body);
      if (!body.success) return reply.status(400).send({ error: 'invalid request' });
      const uid = request.user!.uid;
      const access = await resolveGameAccess(store, slug);
      if (!canActOnGame(access, uid, 'manageMembers')) return reply.status(403).send({ error: 'not_owner' });
      if (!isRecipientCodeShape(body.data.recipientCode)) return reply.status(400).send({ error: 'invalid_code' });
      const recipient = await store.getUserByRecipientCode(body.data.recipientCode);
      if (!recipient) return reply.status(400).send({ error: 'invalid_code' });
      if (recipient.uid === uid) return reply.status(400).send({ error: 'cannot_invite_self' });
      if (recipient.tier === 'blocked' || recipient.deletionScheduledFor) {
        return reply.status(400).send({ error: 'recipient_ineligible' });
      }
      if (!(await inviteGate.consume(request, reply))) return reply;
      const at = new Date(now()).toISOString();
      const result = await store.createEditorInvitation(slug, uid, recipient.uid, at, body.data.recipientCode);
      if (result === 'busy') return reply.status(409).send({ error: 'busy' });
      if (result === 'ineligible') return reply.status(400).send({ error: 'recipient_ineligible' });
      if (result === 'stale_owner') return reply.status(409).send({ error: 'stale_owner' });
      if (result === 'already_member') return reply.status(409).send({ error: 'already_member' });
      if (result === 'member_cap') return reply.status(409).send({ error: 'member_cap' });
      invalidateEditorInviteInboxCache(store, recipient.uid);
      const title = await gameTitle(store, slug);
      // Same answer to the sender either way; only delivery differs.
      if (!(await store.isContributorBlocked(recipient.uid, uid))) {
        await safeNotify(options.notifyShare, {
          type: 'share.offered',
          uid: recipient.uid,
          slug,
          gameTitle: title,
          actorName: await describeParticipant(store, uid),
        });
      }
      const notice = { event: 'editor_added' as const, key: `${slug}-${at}`, title, link: `/studio/${slug}` };
      await notifySecurity(app, request.log, {
        uid: access.owner.kind === 'creator' ? access.owner.uid : uid,
        ...notice,
      });
      return reply.send({ invite: await toSummary(store, result, uid) });
    },
  );

  app.get(
    '/api/me/studio/games/:slug/editors',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (request, reply) => {
      if (!requireUser(request, reply)) return reply;
      const params = SlugParams.safeParse(request.params);
      if (!params.success) return reply.status(400).send({ error: 'invalid slug' });
      const { slug } = params.data;
      const uid = request.user!.uid;
      const access = await resolveGameAccess(store, slug);
      if (!canActOnGame(access, uid, 'read')) return reply.status(403).send({ error: 'not_member' });
      const at = new Date(now()).toISOString();
      const ownerUid = access.owner.kind === 'creator' ? access.owner.uid : null;
      const owner = ownerUid
        ? {
            memberKey: memberKey(slug, ownerUid),
            role: 'owner' as const,
            profileName: await describeParticipant(store, ownerUid),
            you: ownerUid === uid,
          }
        : null;
      const editors = await Promise.all(
        access.editorUids.map(async (editorUid) => ({
          memberKey: memberKey(slug, editorUid),
          role: 'editor' as const,
          profileName: await describeParticipant(store, editorUid),
          you: editorUid === uid,
        })),
      );
      const pending =
        canActOnGame(access, uid, 'manageMembers') || access.editorUids.includes(uid)
          ? await Promise.all(
              (await store.listPendingEditorInvitesForSlug(slug, at)).map((invite) => toSummary(store, invite, uid)),
            )
          : [];
      return reply.send({
        viewerRole: viewerRoleOnGame(access, uid),
        owner,
        editors,
        invites: pending,
      });
    },
  );

  app.post(
    '/api/me/studio/games/:slug/editors/invites/:inviteId/cancel',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } },
    async (request, reply) => {
      if (!requireUser(request, reply)) return reply;
      const params = InviteCancelParams.safeParse(request.params);
      if (!params.success) return reply.status(400).send({ error: 'invalid slug' });
      const { slug, inviteId } = params.data;
      const uid = request.user!.uid;
      const at = new Date(now()).toISOString();
      const pending = await store.listPendingEditorInvitesForSlug(slug, at);
      const match = pending.find((invite) => invite.senderUid === uid && invite.inviteId === inviteId);
      if (!match) return reply.status(404).send({ error: 'not_found' });
      const result = await store.cancelEditorInvitation(slug, uid, match.recipientUid, at, inviteId);
      if (!result) return reply.status(404).send({ error: 'not_found' });
      invalidateEditorInviteInboxCache(store, result.recipientUid);
      return reply.send({ invite: await toSummary(store, result, uid) });
    },
  );

  app.get(
    '/api/me/editor-invites/incoming',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (request, reply) => {
      if (!requireUser(request, reply)) return reply;
      const at = new Date(now()).toISOString();
      const uid = request.user!.uid;
      const invites = await withoutBlockedSenders(store, uid, await readIncomingEditorInvitesCached(store, uid, at));
      return reply.send({ invites: await Promise.all(invites.map((invite) => toSummary(store, invite, uid))) });
    },
  );

  app.post(
    '/api/me/editor-invites/:inviteId/accept',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } },
    async (request, reply) => {
      if (!requireUser(request, reply)) return reply;
      const params = InviteIdParams.safeParse(request.params);
      if (!params.success) return reply.status(400).send({ error: 'invalid request' });
      const { inviteId } = params.data;
      const uid = request.user!.uid;
      const at = new Date(now()).toISOString();
      const incoming = await withoutBlockedSenders(
        store,
        uid,
        await store.listPendingEditorInvitesForRecipient(uid, at),
      );
      const match = incoming.find((invite) => invite.inviteId === inviteId);
      if (!match) return reply.status(404).send({ error: 'not_found' });
      const result = await store.acceptEditorInvitation(match.slug, uid, at, inviteId);
      if (result === 'ineligible') return reply.status(400).send({ error: 'recipient_ineligible' });
      if (result === 'stale_owner') return reply.status(409).send({ error: 'stale_owner' });
      if (result === 'already_member') return reply.status(409).send({ error: 'already_member' });
      if (result === 'member_cap') return reply.status(409).send({ error: 'member_cap' });
      if (!result) return reply.status(404).send({ error: 'not_found' });
      invalidateEditorInviteInboxCache(store, uid);
      await safeNotify(options.notifyShare, {
        type: 'share.accepted',
        uid: result.senderUid,
        slug: result.slug,
        gameTitle: await gameTitle(store, result.slug),
        actorName: await describeParticipant(store, uid),
      });
      return reply.send({ invite: await toSummary(store, result, uid) });
    },
  );

  app.post(
    '/api/me/editor-invites/:inviteId/reject',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } },
    async (request, reply) => {
      if (!requireUser(request, reply)) return reply;
      const params = InviteIdParams.safeParse(request.params);
      if (!params.success) return reply.status(400).send({ error: 'invalid request' });
      const { inviteId } = params.data;
      const at = new Date(now()).toISOString();
      const uid = request.user!.uid;
      const incoming = await withoutBlockedSenders(
        store,
        uid,
        await store.listPendingEditorInvitesForRecipient(uid, at),
      );
      const match = incoming.find((invite) => invite.inviteId === inviteId);
      if (!match) return reply.status(404).send({ error: 'not_found' });
      const result = await store.rejectEditorInvitation(match.slug, uid, at, inviteId);
      if (!result) return reply.status(404).send({ error: 'not_found' });
      invalidateEditorInviteInboxCache(store, result.recipientUid);
      return reply.send({ invite: await toSummary(store, result, uid) });
    },
  );

  // Reject plus block, for a recipient who only sees a profile name.
  app.post(
    '/api/me/editor-invites/:inviteId/block',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } },
    async (request, reply) => {
      if (!requireUser(request, reply)) return reply;
      const params = InviteIdParams.safeParse(request.params);
      if (!params.success) return reply.status(400).send({ error: 'invalid request' });
      const { inviteId } = params.data;
      const at = new Date(now()).toISOString();
      const uid = request.user!.uid;
      // Unfiltered: an invite hidden by an earlier block can still be closed.
      const incoming = await store.listPendingEditorInvitesForRecipient(uid, at);
      const match = incoming.find((invite) => invite.inviteId === inviteId);
      if (!match) return reply.status(404).send({ error: 'not_found' });
      const result = await store.rejectEditorInvitation(match.slug, uid, at, inviteId);
      if (!result) return reply.status(404).send({ error: 'not_found' });
      if (!(await store.isContributorBlocked(uid, match.senderUid))) {
        await store.blockContributor({ ownerUid: uid, blockedUid: match.senderUid, createdAt: at });
      }
      invalidateEditorInviteInboxCache(store, uid);
      return reply.send({ ok: true });
    },
  );

  app.post(
    '/api/me/studio/games/:slug/editors/:memberKey/remove',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } }, preHandler: removeGate.preHandler },
    async (request, reply) => {
      if (!requireUser(request, reply)) return reply;
      const params = MemberParams.safeParse(request.params);
      if (!params.success) return reply.status(400).send({ error: 'invalid slug' });
      const { slug, memberKey: key } = params.data;
      const uid = request.user!.uid;
      const access = await resolveGameAccess(store, slug);
      if (!canActOnGame(access, uid, 'manageMembers')) return reply.status(403).send({ error: 'not_owner' });
      const target = access.editorUids.find((editorUid) => memberKey(slug, editorUid) === key);
      if (!target) return reply.status(404).send({ error: 'not_found' });
      if (!(await removeGate.consume(request, reply))) return reply;
      const at = new Date(now()).toISOString();
      const result = await store.removeEditor(slug, uid, target, at);
      if (result === 'stale_owner') return reply.status(409).send({ error: 'stale_owner' });
      if (result === 'not_editor' || !result) return reply.status(404).send({ error: 'not_found' });
      invalidateEditorInviteInboxCache(store, target);
      await safeNotify(options.notifyShare, {
        type: 'share.removed',
        uid: target,
        slug,
        gameTitle: await gameTitle(store, slug),
        actorName: await describeParticipant(store, uid),
      });
      return reply.send({ ok: true });
    },
  );

  app.post(
    '/api/me/studio/games/:slug/editors/leave',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } },
    async (request, reply) => {
      if (!requireUser(request, reply)) return reply;
      const params = SlugParams.safeParse(request.params);
      if (!params.success) return reply.status(400).send({ error: 'invalid slug' });
      const { slug } = params.data;
      const uid = request.user!.uid;
      const access = await resolveGameAccess(store, slug);
      if (!canActOnGame(access, uid, 'leave')) return reply.status(403).send({ error: 'not_editor' });
      const at = new Date(now()).toISOString();
      const result = await store.leaveGame(slug, uid, at);
      if (result === 'not_editor' || !result) return reply.status(404).send({ error: 'not_found' });
      const ownerUid = access.owner.kind === 'creator' ? access.owner.uid : null;
      if (ownerUid) {
        await safeNotify(options.notifyShare, {
          type: 'share.left',
          uid: ownerUid,
          slug,
          gameTitle: await gameTitle(store, slug),
          actorName: await describeParticipant(store, uid),
        });
      }
      return reply.send({ ok: true });
    },
  );
}
