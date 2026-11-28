import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext.js';
import {
  fetchNotificationPreferences,
  onNotificationPreferencesChanged,
  updateNotificationPreferences,
  type NotificationChannelGroup,
  type NotificationPreferences,
} from './notificationsApi.js';
import './notification-settings.css';

const CREATOR_GROUPS: NotificationChannelGroup[] = ['builds', 'results', 'selfBuilds', 'collab', 'follows'];
const OPERATOR_GROUPS: NotificationChannelGroup[] = ['opBuilds', 'opOwn', 'opQueue'];
const CHANNELS = ['email', 'push'] as const;
// Followed-game email is not sent yet; push only.
const UNSUPPORTED = new Set(['follows:email']);

// Per-group email/push matrix; operator mail ignores the creator unsubscribe.
export function NotificationSettingsPanel() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    fetchNotificationPreferences()
      .then(setPrefs)
      .catch(() => setFailed(true));
    return onNotificationPreferencesChanged(setPrefs);
  }, []);

  const save = useCallback(async (change: Parameters<typeof updateNotificationPreferences>[0]) => {
    setBusy(true);
    try {
      setPrefs(await updateNotificationPreferences(change));
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    } finally {
      setBusy(false);
    }
  }, []);

  if (failed && !prefs) return <p className="notif-settings-hint">{t('notificationSettings.loadError')}</p>;
  if (!prefs?.channels) return null;
  const channels = prefs.channels;
  const groups = user?.admin || user?.reviewer ? [...CREATOR_GROUPS, ...OPERATOR_GROUPS] : CREATOR_GROUPS;

  return (
    <section className="notif-settings" aria-label={t('notificationSettings.title')}>
      <p className="notif-settings-hint">{t('notificationSettings.hint')}</p>
      {saveFailed && (
        <p className="notif-settings-error" role="alert">
          {t('notificationSettings.saveError')}
        </p>
      )}
      <label className="notif-settings-switch">
        <input
          type="checkbox"
          checked={prefs.email}
          disabled={busy}
          onChange={() => void save({ email: !prefs.email })}
        />
        <span>{t('notificationSettings.emailMaster')}</span>
      </label>
      <label className="notif-settings-switch">
        <input
          type="checkbox"
          checked={prefs.digest}
          disabled={busy}
          onChange={() => void save({ digest: !prefs.digest })}
        />
        <span>{t('notificationSettings.digest')}</span>
      </label>
      <table className="notif-settings-table">
        <thead>
          <tr>
            <th scope="col">{t('notificationSettings.typeColumn')}</th>
            {CHANNELS.map((channel) => (
              <th key={channel} scope="col">
                {t(`notificationSettings.channel.${channel}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <tr key={group} data-group={group}>
              <th scope="row">
                <span className="notif-settings-label">{t(`notificationSettings.group.${group}.label`)}</span>
                <span className="notif-settings-help">{t(`notificationSettings.group.${group}.help`)}</span>
              </th>
              {CHANNELS.map((channel) => (
                <td key={channel}>
                  {UNSUPPORTED.has(`${group}:${channel}`) ? (
                    <span aria-label={t('notificationSettings.unavailable')}>—</span>
                  ) : (
                    <input
                      type="checkbox"
                      aria-label={`${t(`notificationSettings.group.${group}.label`)}: ${t(`notificationSettings.channel.${channel}`)}`}
                      checked={channels[group][channel]}
                      disabled={busy || (channel === 'email' && !prefs.email && !OPERATOR_GROUPS.includes(group))}
                      onChange={() => void save({ channels: { [group]: { [channel]: !channels[group][channel] } } })}
                    />
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="notif-settings-hint">{t('notificationSettings.pushHint')}</p>
    </section>
  );
}
