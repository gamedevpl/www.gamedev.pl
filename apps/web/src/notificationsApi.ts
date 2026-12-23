// Client for the notification read API (docs/notifications-plan.md N3). Same-origin
// in production; the session cookie authenticates. `credentials: 'include'` keeps
// it working through the Vite dev proxy too.

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

export type NotificationType =
  | 'submission.building'
  | 'submission.published'
  | 'submission.needs_changes'
  | 'submission.failed'
  | `round.${'draft_ready' | 'agent_asking' | 'agent_reply'}`
  /** The weekly summary of how a creator's games are doing. */
  | 'creator.digest'
  | 'share.offered'
  | 'share.accepted'
  | 'share.removed'
  | 'share.left'
  | 'share.submit_requested';

export interface AppNotification {
  id: string;
  type: NotificationType;
  createdAt: string;
  readAt: string | null;
  emailedAt: string | null;
  titleKey: string;
  bodyKey: string;
  params: Record<string, string>;
  link: string;
}

export async function fetchNotifications(): Promise<AppNotification[]> {
  const res = await fetch(`${API_BASE}/api/notifications`, { credentials: 'include' });
  if (!res.ok) {
    throw new Error(`Notifications request failed (${res.status})`);
  }
  const body = (await res.json()) as { notifications?: unknown };
  return Array.isArray(body.notifications) ? (body.notifications as AppNotification[]) : [];
}

export async function markNotificationsRead(target: string[] | 'all'): Promise<void> {
  await fetch(`${API_BASE}/api/notifications/read`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(target === 'all' ? { all: true } : { ids: target }),
  });
}

/** Delete notifications — a list of ids (per-item dismiss) or 'all' (clear all). */
export async function clearNotifications(target: string[] | 'all'): Promise<void> {
  await fetch(`${API_BASE}/api/notifications/clear`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(target === 'all' ? { all: true } : { ids: target }),
  });
}

// `true` means "send it"; email false is the one-click unsubscribe.
export type NotificationPreferences = {
  digest: boolean;
  email: boolean;
  proposals?: boolean;
  channels?: ChannelMatrix;
};

export type NotificationChannelGroup =
  'builds' | 'results' | 'selfBuilds' | 'collab' | 'follows' | 'opBuilds' | 'opOwn' | 'opQueue';
export type ChannelMatrix = Record<NotificationChannelGroup, { email: boolean; push: boolean }>;

export async function fetchNotificationPreferences(): Promise<NotificationPreferences> {
  const response = await fetch(`${API_BASE}/api/me/notification-preferences`, { credentials: 'include' });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return (await response.json()) as NotificationPreferences;
}

type PreferencesListener = (prefs: NotificationPreferences) => void;

const preferencesListeners = new Set<PreferencesListener>();

// Several surfaces show these switches; every write tells all of them.
export function onNotificationPreferencesChanged(listener: PreferencesListener): () => void {
  preferencesListeners.add(listener);
  return () => {
    preferencesListeners.delete(listener);
  };
}

// Only the named switches change, so unknown ones are never reset.
export async function updateNotificationPreferences(
  changes: Partial<Omit<NotificationPreferences, 'channels'>> & {
    channels?: Partial<Record<NotificationChannelGroup, Partial<{ email: boolean; push: boolean }>>>;
  },
): Promise<NotificationPreferences> {
  const response = await fetch(`${API_BASE}/api/me/notification-preferences`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(changes),
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  const prefs = (await response.json()) as NotificationPreferences;
  for (const listener of preferencesListeners) listener(prefs);
  return prefs;
}
