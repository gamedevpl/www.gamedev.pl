// Notification emission (docs/notifications-plan.md). One idempotent entry point
// that both detection paths converge on — the Cloud Scheduler sweep and the
// opportunistic detection on a browser status poll — so double-detection is a
// no-op. Writes an in-app notification now; email fan-out (M1.5) will slot in
// here alongside the unsubscribe path, which is why the store already carries the
// emailedAt column.

import { studioGameLink } from './studio-game-link.js';
import {
  digestNotificationMessage,
  digestPushContent,
  normalizeLocale,
  proposalNotificationMessage,
  proposalPushContent,
  transferNotificationMessage,
  transferPushContent,
  submissionNotificationMessage,
  followedGamePushContent,
  submissionPushContent,
  type DigestEmailParams,
} from './email-templates.js';
import {
  operatorNotificationMessage,
  operatorPushContent,
  type OperatorEmailParams,
} from './operator-email-templates.js';
import { createMailerFromEnv, type Mailer } from './mailer.js';
import { channelAllowed } from './notification-channels.js';
import { invalidateNotificationCache } from './notification-cache.js';
import type { JobAlert } from './operator-alerts.js';
import { gameOwnerUid } from '../platform/game-access-resolve.js';
import { createPusherFromEnv, type Pusher } from './pusher.js';
import {
  failedKey,
  failedRecently,
  isRoundNotification,
  notifyRoundEvents,
  roundPushContent,
  type RoundSubmission,
} from './round-push-events.js';
import type {
  NotificationType,
  OperatorNotificationType,
  ProposalNotificationType,
  TransferNotificationType,
  StoredNotification,
  SubmissionNotificationType,
  SubmissionRecord,
  Store,
} from '../platform/store.js';
import type {
  SubmissionPublishedResponse,
  SubmissionStatus,
  SubmissionStatusResponse,
} from '../platform/submission-status.js';
import { mintUnsubscribeToken, unsubscribeSecretFromEnv } from './unsubscribe-token.js';
import { publicGameSlug } from '@gamedevpl/contract';

const SHORT_TYPE: Record<SubmissionNotificationType, string> = {
  'submission.building': 'building',
  'submission.published': 'published',
  'submission.needs_changes': 'needs-changes',
  'submission.game_health': 'game-health',
  'submission.failed': 'failed',
};

// Which derived statuses are worth a notification, and as which event. queued,
// publishing, and (deliberately) in_review-vs-building share one "it's building"
// event so a WIP→ready flip doesn't double-notify. Idempotent ids back this up.
const STATUS_TO_EVENT: Partial<Record<SubmissionStatus, SubmissionNotificationType>> = {
  building: 'submission.building',
  in_review: 'submission.building',
  published: 'submission.published',
  needs_changes: 'submission.needs_changes',
};

export function statusToEvent(status: SubmissionStatus): SubmissionNotificationType | null {
  return STATUS_TO_EVENT[status] ?? null;
}

/** Narrows a stored notification's type, so the two audiences cannot be crossed by accident. */
function isOperatorNotification(type: NotificationType): type is OperatorNotificationType {
  return type.startsWith('operator.');
}

/** Same narrowing for the proposal family, which has its own copy — see email-templates. */
function isTransferNotification(type: NotificationType): type is TransferNotificationType {
  return type.startsWith('transfer.');
}

function isProposalNotification(type: NotificationType): type is ProposalNotificationType {
  return type.startsWith('proposal.');
}

/**
 * Join an app origin and an in-app path into an absolute URL without double slashes.
 * Rejects absolute / protocol-relative inputs so a poisoned notification.link cannot
 * turn email/push CTAs into an open redirect.
 */
export function absoluteAppUrl(base: string, path: string): string {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('://')) {
    throw new Error(`absoluteAppUrl: expected in-app path, got ${JSON.stringify(path)}`);
  }
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const url = new URL(path, normalizedBase);
  const baseOrigin = new URL(normalizedBase).origin;
  if (url.origin !== baseOrigin) {
    throw new Error(`absoluteAppUrl: path escaped origin (${url.origin})`);
  }
  return url.toString();
}

export interface EmitDeps {
  store: Store;
  now?: () => number;
  /** When set (with unsubscribeSecret), notifications also fan out to email. */
  mailer?: Mailer;
  /** When set, notifications also fan out to the user's Web Push subscriptions. */
  pusher?: Pusher;
  /** Absolute origin used to build email links, e.g. https://www.gamedev.pl */
  appBaseUrl?: string;
  /** Secret for signing the one-click unsubscribe token. */
  unsubscribeSecret?: string;
  /** Optional logger for best-effort email failures (they're retried next sweep). */
  logError?: (err: unknown, msg: string) => void;
}

// One write path, so a new row drops the bell's window.
export async function createNotification(
  deps: EmitDeps,
  uid: string,
  notification: Parameters<Store['createNotification']>[1],
): ReturnType<Store['createNotification']> {
  const result = await deps.store.createNotification(uid, notification);
  if (result.created) invalidateNotificationCache(deps.store, uid);
  return result;
}

/**
 * Best-effort notification email. Skips silently when email isn't configured, the
 * user has no address or has unsubscribed, or the notification was already emailed.
 * A send failure leaves emailedAt null so the next sweep retries. Never throws.
 */
export async function maybeSendEmail(deps: EmitDeps, uid: string, notification: StoredNotification): Promise<boolean> {
  if (notification.emailedAt) return false;
  // Operator alerts have their own send (see `emitOperatorAlert`): they carry no
  // unsubscribe and must not be silenced by one. Guarded here rather than left to the
  // call sites so a future caller cannot accidentally route one through creator mail.
  if (isOperatorNotification(notification.type) || /^(share|round|security)\./.test(notification.type)) return false;
  // Injected deps win; otherwise a real mailer only when RESEND_API_KEY is set.
  const mailer = deps.mailer ?? (process.env.RESEND_API_KEY ? createMailerFromEnv() : undefined);
  const unsubscribeSecret = deps.unsubscribeSecret ?? unsubscribeSecretFromEnv();
  if (!mailer || !unsubscribeSecret) return false;
  try {
    const user = await deps.store.getUser(uid);
    if (!user?.email || user.emailUnsubscribedAt || !channelAllowed(user, notification, 'email')) return false;

    const appBaseUrl = deps.appBaseUrl ?? process.env.APP_BASE_URL?.trim() ?? 'https://www.gamedev.pl';
    const actionUrl = absoluteAppUrl(appBaseUrl, notification.link);
    // Digest capabilities must not silence transactional email.
    const digestEmail = notification.type === 'creator.digest';
    const unsubscribeToken = mintUnsubscribeToken(uid, unsubscribeSecret, digestEmail ? 'digest' : 'all');
    const unsubscribePath = `/api/email/unsubscribe?token=${unsubscribeToken}`;
    const unsubscribeUrl = absoluteAppUrl(
      appBaseUrl,
      digestEmail ? `${unsubscribePath}&scope=digest` : unsubscribePath,
    );
    const locale = normalizeLocale(user.locale);
    // Three families, three sentences. A proposal is not a submission event — the actor
    // is a second person — so routing one through the submission copy would mail a
    // creator "«your game» has a proposed change waiting for you" with no idea who from.
    const emailParams = { title: notification.params.title ?? '', actionUrl, unsubscribeUrl };
    const message =
      notification.type === 'game.new_version'
        ? // Deliberately not emailed yet. An email about somebody else's game needs its
          // own unsubscribe scope — the digest has one for exactly this reason — and a
          // follow that silences "your game is published" would be a worse bug than the
          // missing mail. In-app and push carry it until that scope exists.
          null
        : notification.type === 'creator.digest'
          ? digestNotificationMessage(user.email, locale, digestEmailParams(notification, actionUrl, unsubscribeUrl))
          : isTransferNotification(notification.type)
            ? transferNotificationMessage(user.email, locale, notification.type, emailParams)
            : isProposalNotification(notification.type)
              ? proposalNotificationMessage(user.email, locale, notification.type, emailParams)
              : submissionNotificationMessage(
                  user.email,
                  locale,
                  notification.type as SubmissionNotificationType,
                  emailParams,
                );

    if (!message) return false;
    await mailer.send(message, { idempotencyKey: `notification-email:${uid}:${notification.id}` });
    await deps.store.markNotificationEmailed(uid, notification.id);
    return true;
  } catch (err) {
    deps.logError?.(err, 'notification email send failed');
    return false;
  }
}

/**
 * Best-effort Web Push fan-out to every browser the user opted in on. Skips
 * silently when push isn't configured. Dead subscriptions (404/410) are pruned so
 * the list self-heals; transient errors are ignored (the next event retries).
 * Never throws. Unlike email there's no per-notification "sent" flag — push is
 * cheap and ephemeral, and re-emits are idempotent (same `tag` coalesces).
 */
export async function maybePush(deps: EmitDeps, uid: string, notification: StoredNotification): Promise<void> {
  const pusher = deps.pusher ?? createPusherFromEnv();
  if (!pusher) return;

  try {
    const [user, subscriptions] = await Promise.all([deps.store.getUser(uid), deps.store.listPushSubscriptions(uid)]);
    if (subscriptions.length === 0 || notification.type.startsWith('share.')) return;
    // Digest opt-out covers every channel, so channelAllowed checks it too.
    if (!channelAllowed(user, notification, 'push')) return;

    const appBaseUrl = deps.appBaseUrl ?? process.env.APP_BASE_URL?.trim() ?? 'https://www.gamedev.pl';
    const locale = normalizeLocale(user?.locale);
    const { title, body } =
      notification.type === 'game.new_version'
        ? followedGamePushContent(locale, notification.params.title ?? '')
        : notification.type === 'creator.digest'
          ? digestPushContent(locale, digestEmailParams(notification, '', ''))
          : isRoundNotification(notification.type)
            ? roundPushContent(locale, notification.type, notification.params.title ?? '')
            : isOperatorNotification(notification.type)
              ? // English regardless of the reader's locale — see the operator copy's comment.
                operatorPushContent(notification.type, notification.params.title ?? '')
              : isTransferNotification(notification.type)
                ? transferPushContent(locale, notification.params.title ?? '')
                : isProposalNotification(notification.type)
                  ? proposalPushContent(locale, notification.type, notification.params.title ?? '')
                  : submissionPushContent(
                      locale,
                      notification.type as SubmissionNotificationType,
                      notification.params.title ?? '',
                    );
    const payload = { title, body, url: absoluteAppUrl(appBaseUrl, notification.link), tag: notification.id };

    await Promise.all(
      subscriptions.map(async (sub) => {
        const result = await pusher.send({ endpoint: sub.endpoint, keys: sub.keys }, payload);
        if (result.outcome === 'gone') {
          await deps.store.deletePushSubscription(uid, sub.endpoint).catch(() => {});
        }
      }),
    );
  } catch (err) {
    deps.logError?.(err, 'notification push send failed');
  }
}

/**
 * Reads a digest notification's string params back into numbers for rendering.
 *
 * Params are stored as strings so a locale switch re-renders an old notification from its
 * data rather than from text frozen at emission. A missing or malformed value becomes 0
 * rather than NaN — an email reading "NaN play sessions" is worse than one reading "0".
 */
function digestEmailParams(
  notification: StoredNotification,
  actionUrl: string,
  unsubscribeUrl: string,
): DigestEmailParams {
  const num = (key: string): number => {
    const parsed = Number(notification.params[key]);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  return {
    games: num('games'),
    sessions: num('sessions'),
    votesUp: num('votesUp'),
    votesDown: num('votesDown'),
    feedback: num('feedback'),
    actionUrl,
    unsubscribeUrl,
  };
}

// Operator alerts bypass creator unsubscribe and honor their channel settings.
export async function emitOperatorAlert(
  deps: EmitDeps & { adminUids: Iterable<string> },
  alert: JobAlert,
): Promise<{ created: number }> {
  const createdAt = deps.now ? new Date(deps.now()).toISOString() : new Date().toISOString();
  const type: OperatorNotificationType = `operator.${alert.kind}`;
  let created = 0;

  for (const uid of deps.adminUids) {
    const result = await createNotification(deps, uid, {
      id: alert.id,
      type,
      createdAt,
      titleKey: `notifications.${type}.title`,
      bodyKey: `notifications.${type}.body`,
      params: {
        title: alert.title,
        jobId: String(alert.jobId),
        ...(alert.stall ? { detail: alert.stall } : {}),
        ...(alert.ownerUid === uid ? { own: '1' } : {}),
      },
      link: OPERATOR_ALERT_LINK,
    });
    if (!result.created) continue;
    created += 1;
    const emailParams = { title: alert.title, jobId: alert.jobId, ...(alert.stall ? { detail: alert.stall } : {}) };
    await sendOperatorEmail(deps, uid, alert.id, type, OPERATOR_ALERT_LINK, emailParams, result.notification.params);
    await maybePush(deps, uid, result.notification);
  }
  return { created };
}

/**
 * Tell every operator someone asked to join the closed beta.
 *
 * Same fan-out as `emitOperatorAlert` (in-app + email + push, no unsubscribe), but not
 * shaped like a job: there is no issue number, and the deep link is the Waitlist panel
 * where the applicant can be approved rather than the build queue. Idempotent per
 * applicant uid (`op-waitlist-{uid}`), so a visitor who clicks Join twice is one
 * notification.
 */
export async function emitWaitlistJoined(
  deps: EmitDeps & { adminUids: Iterable<string> },
  event: { uid: string; title: string; email?: string },
): Promise<{ created: number }> {
  const createdAt = deps.now ? new Date(deps.now()).toISOString() : new Date().toISOString();
  const type: OperatorNotificationType = 'operator.waitlist_joined';
  const id = `op-waitlist-${event.uid}`;
  let created = 0;

  for (const uid of deps.adminUids) {
    const result = await createNotification(deps, uid, {
      id,
      type,
      createdAt,
      titleKey: `notifications.${type}.title`,
      bodyKey: `notifications.${type}.body`,
      params: {
        title: event.title,
        ...(event.email ? { email: event.email } : {}),
      },
      link: WAITLIST_ALERT_LINK,
    });
    if (!result.created) continue;
    created += 1;
    await sendOperatorEmail(deps, uid, id, type, WAITLIST_ALERT_LINK, {
      title: event.title,
      ...(event.email ? { email: event.email } : {}),
    });
    await maybePush(deps, uid, result.notification);
  }

  return { created };
}

// The operator console runs locally (ops repo), so alerts cannot deep-link it.
const OPERATOR_ALERT_LINK = '/';

const WAITLIST_ALERT_LINK = '/';

const REVIEW_SWEEP_LINK = '/review';

// The reported game itself; the takedown lives in the ops console.
const moderationFlagLink = (slug: string) => `/play/${encodeURIComponent(publicGameSlug(slug))}`;

// One report is actionable alone, so it pages.
export async function emitModerationFlag(
  deps: EmitDeps & { adminUids: Iterable<string> },
  event: { flagId: string; slug: string; reason: string },
): Promise<{ created: number }> {
  const createdAt = deps.now ? new Date(deps.now()).toISOString() : new Date().toISOString();
  const type: OperatorNotificationType = 'operator.moderation_flag';
  const id = `op-flag-${event.flagId}`;
  let created = 0;

  for (const uid of deps.adminUids) {
    const result = await createNotification(deps, uid, {
      id,
      type,
      createdAt,
      titleKey: `notifications.${type}.title`,
      bodyKey: `notifications.${type}.body`,
      params: { title: event.slug, detail: event.reason },
      link: moderationFlagLink(event.slug),
    });
    if (!result.created) continue;
    created += 1;
    await sendOperatorEmail(deps, uid, id, type, moderationFlagLink(event.slug), {
      title: event.slug,
      detail: event.reason,
    });
    await maybePush(deps, uid, result.notification);
  }

  return { created };
}

// Fan out review-sweep alerts to every reviewer.
export async function emitReviewSweep(
  deps: EmitDeps & { reviewerUids: Iterable<string> },
  event: { notificationId: string; title: string; detail?: string },
): Promise<{ created: number }> {
  const createdAt = deps.now ? new Date(deps.now()).toISOString() : new Date().toISOString();
  const type: OperatorNotificationType = 'operator.review_sweep';
  let created = 0;

  for (const uid of deps.reviewerUids) {
    const result = await createNotification(deps, uid, {
      id: event.notificationId,
      type,
      createdAt,
      titleKey: `notifications.${type}.title`,
      bodyKey: `notifications.${type}.body`,
      params: {
        title: event.title,
        ...(event.detail ? { detail: event.detail } : {}),
      },
      link: REVIEW_SWEEP_LINK,
    });
    if (!result.created) continue;
    created += 1;
    await sendOperatorEmail(deps, uid, event.notificationId, type, REVIEW_SWEEP_LINK, {
      title: event.title,
      ...(event.detail ? { detail: event.detail } : {}),
    });
    await maybePush(deps, uid, result.notification);
  }

  return { created };
}

/**
 * Best-effort, like every other send here: a failed alert email must not fail the caller.
 *
 * `actionUrl` is built here — after the mailer early-return — so a bad `APP_BASE_URL`
 * cannot abort the operator fan-out loop before in-app + push land for everyone else.
 */
export async function sendOperatorEmail(
  deps: EmitDeps,
  uid: string,
  notificationId: string,
  type: OperatorNotificationType,
  link: string,
  params: Omit<OperatorEmailParams, 'actionUrl'>,
  routing?: Record<string, string>,
): Promise<void> {
  const mailer = deps.mailer ?? (process.env.RESEND_API_KEY ? createMailerFromEnv() : undefined);
  if (!mailer) return;

  try {
    const user = await deps.store.getUser(uid);
    // Explicit opt-out from Settings, unlike the email-link unsubscribe.
    if (!user?.email || !channelAllowed(user, { type, params: routing }, 'email')) return;
    const appBaseUrl = deps.appBaseUrl ?? process.env.APP_BASE_URL?.trim() ?? 'https://www.gamedev.pl';
    const actionUrl = absoluteAppUrl(appBaseUrl, link);
    await mailer.send(operatorNotificationMessage(user.email, type, { ...params, actionUrl }));
    await deps.store.markNotificationEmailed(uid, notificationId);
  } catch (err) {
    deps.logError?.(err, 'operator alert email send failed');
  }
}

export interface SubmissionNotificationEvent {
  /** Owner of the submission — the notification recipient. */
  uid: string;
  type: SubmissionNotificationType;
  jobId: number;
  /** Sanitized game title, shown in the notification text. */
  gameTitle: string;
  /** Status-page share token — the default deep link. */
  statusToken: string;
  /** Present for `submission.published`: deep-link straight to the playable game. */
  slug?: string;
  selfBuilt?: boolean;
  // Appended to the id, so a per-round event fires once per round.
  idSuffix?: string;
}

export interface FollowedGameNotificationEvent {
  /** The follower being told, never the creator — they have their own publish note. */
  uid: string;
  slug: string;
  gameTitle: string;
  /** The version that just went live; part of the id so each release notifies once. */
  version: string;
  link: string;
}

/**
 * Tell one follower that a game they follow published a new version.
 *
 * Idempotent by `follow-<slug>-<version>`: a republish of the same version (a retried
 * operator click, a reconciliation pass) must not notify twice, and a genuinely new
 * version must. Emission is per-follower rather than batched because the store's
 * notification model is per-user, and because a failure to reach one follower must not
 * cost the rest theirs.
 */
export async function emitFollowedGameNotification(
  deps: EmitDeps,
  event: FollowedGameNotificationEvent,
): Promise<{ created: boolean }> {
  const { created, notification } = await createNotification(deps, event.uid, {
    id: `follow-${event.slug}-${event.version}`,
    type: 'game.new_version',
    createdAt: new Date(deps.now?.() ?? Date.now()).toISOString(),
    titleKey: 'notifications.game.new_version.title',
    bodyKey: 'notifications.game.new_version.body',
    params: { title: event.gameTitle, slug: event.slug },
    link: event.link,
  });

  await maybeSendEmail(deps, event.uid, notification);
  if (created) await maybePush(deps, event.uid, notification);

  return { created };
}

export interface TransferOfferedEvent {
  uid: string;
  slug: string;
  gameTitle: string;
  // This invitation, not this game: re-inviting is a new ask.
  invitedAt: string;
}

export async function emitTransferOfferedNotification(
  deps: EmitDeps,
  event: TransferOfferedEvent,
): Promise<{ created: boolean }> {
  const { created, notification } = await createNotification(deps, event.uid, {
    id: `transfer-${event.slug}-${event.invitedAt}`,
    type: 'transfer.offered',
    createdAt: new Date(deps.now?.() ?? Date.now()).toISOString(),
    titleKey: 'notifications.transfer.offered.title',
    bodyKey: 'notifications.transfer.offered.body',
    params: { title: event.gameTitle, slug: event.slug },
    link: '/studio',
  });

  await maybeSendEmail(deps, event.uid, notification);
  if (created) await maybePush(deps, event.uid, notification);

  return { created };
}

export interface DigestNotificationEvent {
  uid: string;
  /** Week-keyed id, so a sweep that runs twice in one week emits once. */
  id: string;
  /** Counts only — see digest.ts for why no player-written text travels this path. */
  params: Record<string, string>;
  link: string;
  createdAt: string;
}

/**
 * Emit a creator's weekly digest (docs/improvement-loop-plan.md IL-2).
 *
 * Lives here rather than in digest.ts so it shares the email and Web Push fan-out with
 * submission notifications, including their unsubscribe handling and the `emailedAt` retry
 * flag. A digest that delivered through its own path would be a second place for
 * "respect the unsubscribe" to be got wrong.
 */
export async function emitDigestNotification(
  deps: EmitDeps,
  event: DigestNotificationEvent,
): Promise<{ created: boolean }> {
  const { created, notification } = await createNotification(deps, event.uid, {
    id: event.id,
    type: 'creator.digest',
    createdAt: event.createdAt,
    titleKey: 'notifications.creator.digest.title',
    bodyKey: 'notifications.creator.digest.body',
    params: event.params,
    link: event.link,
  });

  await maybeSendEmail(deps, event.uid, notification);
  if (created) await maybePush(deps, event.uid, notification);

  return { created };
}

/**
 * Emit a creator submission notification. Idempotent by a deterministic id
 * (`sub-<issue>-<event>`), so the sweep can re-run and the poll path can race it
 * without producing duplicates. Returns whether a new notification was created.
 */
export async function emitSubmissionNotification(
  deps: EmitDeps,
  event: SubmissionNotificationEvent,
): Promise<{ created: boolean }> {
  const id = `sub-${event.jobId}-${SHORT_TYPE[event.type]}${event.idSuffix ? `-${event.idSuffix}` : ''}`;
  const now = deps.now ? new Date(deps.now()).toISOString() : new Date().toISOString();

  // Published games deep-link to play; the health nudge to the studio, where the
  // improvement round it is asking for actually starts; everything else to the
  // status page.
  const link =
    event.type === 'submission.published' && event.slug
      ? `/play/${publicGameSlug(event.slug)}`
      : event.type === 'submission.game_health'
        ? studioGameLink(event.slug)
        : `/status/${event.statusToken}`;

  const { created, notification } = await createNotification(deps, event.uid, {
    id,
    type: event.type,
    createdAt: now,
    titleKey: `notifications.${event.type}.title`,
    bodyKey: `notifications.${event.type}.body`,
    params: { title: event.gameTitle, ...(event.selfBuilt ? { builder: 'self' } : {}) },
    link,
  });

  // Email is best effort and idempotent via emailedAt; a failed send retries.
  await maybeSendEmail(deps, event.uid, notification);

  // Push only when fresh: a re-emit would re-ping every device.
  if (created) await maybePush(deps, event.uid, notification);

  return { created };
}

/** One proposal event, for whichever side of it is being told. */
export interface ProposalNotificationEvent {
  /** Who is being told — the reviewer for `awaiting_review`, the proposer otherwise. */
  uid: string;
  type: ProposalNotificationType;
  proposalId: string;
  /** The game's title, or its slug when no title is to hand. Rendered in the copy. */
  gameTitle: string;
  slug?: string;
}

/**
 * Tell somebody about a proposal.
 *
 * The id is keyed by proposal and event rather than by job, because a proposal has no job
 * — deliberately, since one owned by the proposer against the target's slug is what the
 * ownership rule reads as a transfer. Idempotent on that id, so a retried sweep or a
 * double-decided race re-emits nothing.
 * Links differ by audience: the reviewer goes to the game they own, the proposer to their
 * own tracker. Sending both to one place is how somebody lands on a page that has no row
 * for the thing they were just told about.
 */
export async function emitProposalNotification(
  deps: EmitDeps,
  event: ProposalNotificationEvent,
): Promise<{ created: boolean }> {
  const now = deps.now ? new Date(deps.now()).toISOString() : new Date().toISOString();
  const shortType = event.type.slice('proposal.'.length);
  const link = event.type === 'proposal.awaiting_review' ? studioGameLink(event.slug, 'overview') : '/proposals';

  const { created, notification } = await createNotification(deps, event.uid, {
    id: `prop-${event.proposalId}-${shortType}`,
    type: event.type,
    createdAt: now,
    titleKey: `notifications.${event.type}.title`,
    bodyKey: `notifications.${event.type}.body`,
    params: { title: event.gameTitle },
    link,
  });

  await maybeSendEmail(deps, event.uid, notification);
  if (created) await maybePush(deps, event.uid, notification);
  return { created };
}

/**
 * The transition gate both detection paths share: given a submission's record and
 * its freshly-derived status, emit the mapped event iff the event changed since
 * `lastNotifiedStatus`, then record the new status. Returns whether it emitted.
 * `statusToken` is the recipient's status-page link (the poll path already has it;
 * the sweep mints one).
 */
export async function notifyOnTransition(
  deps: EmitDeps,
  submission: Pick<SubmissionRecord, 'jobId' | 'ownerUid' | 'title' | 'lastNotifiedStatus' | 'slug' | 'builder'> &
    RoundSubmission,
  status: SubmissionStatusResponse,
  statusToken: string,
): Promise<{ emitted: boolean }> {
  const roundEmitted = (await notifyRoundEvents(deps, submission, status, statusToken)) > 0;
  const event = statusToEvent(status.status);
  if (!event) return { emitted: roundEmitted };

  const prevEvent = submission.lastNotifiedStatus ? statusToEvent(submission.lastNotifiedStatus) : null;
  // A failed retry can reuse needs_changes; its per-round id dedupes instead.
  const failed = status.phase === 'failed' && event === 'submission.needs_changes';
  const failedNow = failed && failedRecently(submission, deps.now?.() ?? Date.now());
  if (prevEvent === event && !failedNow) return { emitted: roundEmitted };

  // Canonical ownership, not the stale ownerUid a transfer leaves behind.
  const recipientUid = submission.slug ? await gameOwnerUid(deps.store, submission) : submission.ownerUid;

  await emitSubmissionNotification(deps, {
    uid: recipientUid,
    type: failed ? 'submission.failed' : event,
    ...(failed ? { idSuffix: failedKey(submission, status) } : {}),
    jobId: submission.jobId,
    gameTitle: submission.title,
    statusToken,
    slug: status.status === 'published' ? (status as SubmissionPublishedResponse).slug : undefined,
    selfBuilt: submission.builder === 'self',
  });
  await deps.store.setSubmissionNotifiedStatus(submission.jobId, status.status);
  // Stamp the finish line the first time we see it, so build times can be measured
  // (and shown to the next creator as a real expectation instead of a guess).
  if (status.status === 'published') {
    const at = deps.now ? new Date(deps.now()).toISOString() : new Date().toISOString();
    await deps.store.setSubmissionPublishedAt(submission.jobId, at);
  }
  return { emitted: true };
}
