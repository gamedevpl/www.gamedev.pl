import { z } from 'zod';
import type { NotificationType } from '../store/records/notifications.js';
import type {
  NotificationChannel,
  NotificationChannelPrefs,
  NotificationGroup,
  User,
} from '../store/records/identity.js';

export const NOTIFICATION_GROUPS = [
  'builds',
  'results',
  'selfBuilds',
  'collab',
  'follows',
  'opBuilds',
  'opOwn',
  'opQueue',
] as const;

// Off by default: the person already watches these from their own agent.
const OFF_BY_DEFAULT = new Set<NotificationGroup>(['selfBuilds', 'opOwn']);

type Routable = { type: NotificationType; params?: Record<string, string> };

const CHANNELS: readonly NotificationChannel[] = ['email', 'push'];

const OPERATOR_QUEUE_TYPES = new Set<NotificationType>([
  'operator.waitlist_joined',
  'operator.review_sweep',
  'operator.moderation_flag',
]);

// Digest has its own all-channel switch, so no group.
export function notificationGroup({ type, params }: Routable): NotificationGroup | null {
  const selfQuiet = type === 'submission.building' || type === 'submission.needs_changes';
  if (selfQuiet && params?.builder === 'self') return 'selfBuilds';
  if (type === 'submission.building') return 'builds';
  if (type.startsWith('submission.')) return 'results';
  if (type.startsWith('proposal.') || type.startsWith('transfer.') || type.startsWith('share.')) return 'collab';
  if (type === 'game.new_version') return 'follows';
  if (type.startsWith('operator.') && params?.own === '1') return 'opOwn';
  if (type.startsWith('operator.')) return OPERATOR_QUEUE_TYPES.has(type) ? 'opQueue' : 'opBuilds';
  return null;
}

// In-app always lands; this only gates the outbound copies.
export function channelAllowed(
  user: Pick<User, 'notificationChannels' | 'digestOptOutAt'> | null | undefined,
  notification: Routable,
  channel: NotificationChannel,
): boolean {
  if (notification.type === 'creator.digest') return !user?.digestOptOutAt;
  const group = notificationGroup(notification);
  if (!group) return true;
  return user?.notificationChannels?.[group]?.[channel] ?? !OFF_BY_DEFAULT.has(group);
}

export type ChannelMatrix = Record<NotificationGroup, Record<NotificationChannel, boolean>>;

export function readChannelMatrix(prefs: NotificationChannelPrefs | undefined): ChannelMatrix {
  const matrix = {} as ChannelMatrix;
  for (const group of NOTIFICATION_GROUPS) {
    const fallback = !OFF_BY_DEFAULT.has(group);
    matrix[group] = { email: prefs?.[group]?.email ?? fallback, push: prefs?.[group]?.push ?? fallback };
  }
  return matrix;
}

const CellSchema = z.object({ email: z.boolean().optional(), push: z.boolean().optional() }).strict();

export const ChannelPatchSchema = z.partialRecord(z.enum(NOTIFICATION_GROUPS), CellSchema);

// Sent cells overwrite; only choices that differ from default are stored.
export function mergeChannelPrefs(
  current: NotificationChannelPrefs | undefined,
  patch: z.infer<typeof ChannelPatchSchema>,
): NotificationChannelPrefs {
  const next: NotificationChannelPrefs = {};
  for (const group of NOTIFICATION_GROUPS) {
    const cell = { ...current?.[group], ...patch[group] };
    const fallback = !OFF_BY_DEFAULT.has(group);
    const kept = Object.fromEntries(
      CHANNELS.filter((c) => cell[c] !== undefined && cell[c] !== fallback).map((c) => [c, cell[c]]),
    );
    if (Object.keys(kept).length > 0) next[group] = kept;
  }
  return next;
}
