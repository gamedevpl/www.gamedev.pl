import type { SecurityEvent, SecurityNoticeEvent } from '../store/records/security-events.js';
import type { StoredNotification } from '../platform/store.js';
import { escapeHtml, normalizeLocale } from './email-templates.js';
import { createMailerFromEnv } from './mailer.js';
import { absoluteAppUrl, createNotification, type EmitDeps } from './notify.js';
import { createPusherFromEnv } from './pusher.js';

type Locale = 'en' | 'pl';
type Copy = { subject: string; lead: (title: string, when: string) => string; cta: string };

const COPY: Record<SecurityEvent, Record<Locale, Copy>> = {
  transfer_offered: {
    en: {
      subject: 'You offered a game to another creator',
      lead: (title) => `“${title}” is waiting for another creator to accept it. If this was not you, cancel it now.`,
      cta: 'Review in Studio',
    },
    pl: {
      subject: 'Zaproponowano przekazanie twojej gry',
      lead: (title) => `„${title}” czeka na przyjęcie przez innego twórcę. Jeśli to nie ty, anuluj to teraz.`,
      cta: 'Sprawdź w Studio',
    },
  },
  transfer_accepted: {
    en: {
      subject: 'Your game handover was accepted',
      lead: (title, when) => `“${title}” moves to its new owner at ${when}. Until then you can cancel it in Studio.`,
      cta: 'Review or cancel',
    },
    pl: {
      subject: 'Przekazanie twojej gry zostało przyjęte',
      lead: (title, when) => `„${title}” przejdzie do nowego właściciela ${when}. Do tego czasu możesz to anulować.`,
      cta: 'Sprawdź lub anuluj',
    },
  },
  transfer_completed: {
    en: {
      subject: 'Your game now belongs to another creator',
      lead: (title) => `“${title}” was handed over and is no longer yours.`,
      cta: 'Open Studio',
    },
    pl: {
      subject: 'Twoja gra należy teraz do innego twórcy',
      lead: (title) => `„${title}” została przekazana i nie jest już twoja.`,
      cta: 'Otwórz Studio',
    },
  },
};

const FOOTER: Record<Locale, string> = {
  en: 'This is a security notice about your gamedev.pl account. These notices cannot be turned off.',
  pl: 'To powiadomienie o bezpieczeństwie twojego konta gamedev.pl. Tych powiadomień nie można wyłączyć.',
};

export type { SecurityNoticeEvent };

function copyFor(notification: StoredNotification, locale: Locale) {
  const event = notification.type.slice('security.'.length) as SecurityEvent;
  const copy = COPY[event]?.[locale];
  if (!copy) return null;
  return { ...copy, lead: copy.lead(notification.params.title ?? '', notification.params.when ?? '') };
}

// Ignores unsubscribe and channel choices: a security notice is transactional.
export async function sendSecurityEmail(deps: EmitDeps, uid: string, notification: StoredNotification) {
  const mailer = deps.mailer ?? (process.env.RESEND_API_KEY ? createMailerFromEnv() : undefined);
  if (!mailer || notification.emailedAt) return false;
  try {
    const user = await deps.store.getUser(uid);
    const locale = normalizeLocale(user?.locale);
    const copy = copyFor(notification, locale);
    if (!user?.email || !copy) {
      // Nothing to deliver to; stop the retry sweep from asking again.
      await deps.store.markNotificationEmailed(uid, notification.id);
      return false;
    }
    const appBaseUrl = deps.appBaseUrl ?? process.env.APP_BASE_URL?.trim() ?? 'https://www.gamedev.pl';
    const actionUrl = absoluteAppUrl(appBaseUrl, notification.link);
    const text = [copy.lead, '', `${copy.cta}: ${actionUrl}`, '', FOOTER[locale]].join('\n');
    const html = [
      `<p>${escapeHtml(copy.lead)}</p>`,
      `<p><a href="${escapeHtml(actionUrl)}">${escapeHtml(copy.cta)}</a></p>`,
      `<p style="color:#888;font-size:12px">${escapeHtml(FOOTER[locale])}</p>`,
    ].join('\n');
    await mailer.send(
      { to: user.email, subject: copy.subject, text, html },
      { idempotencyKey: `notification-email:${uid}:${notification.id}` },
    );
    await deps.store.markNotificationEmailed(uid, notification.id);
    return true;
  } catch (err) {
    deps.logError?.(err, 'security notice email failed');
    return false;
  }
}

async function pushSecurityNotice(deps: EmitDeps, uid: string, notification: StoredNotification): Promise<void> {
  const pusher = deps.pusher ?? createPusherFromEnv();
  if (!pusher) return;
  try {
    const [user, subscriptions] = await Promise.all([deps.store.getUser(uid), deps.store.listPushSubscriptions(uid)]);
    const copy = copyFor(notification, normalizeLocale(user?.locale));
    if (!copy || subscriptions.length === 0) return;
    const appBaseUrl = deps.appBaseUrl ?? process.env.APP_BASE_URL?.trim() ?? 'https://www.gamedev.pl';
    const payload = {
      title: copy.subject,
      body: copy.lead,
      url: absoluteAppUrl(appBaseUrl, notification.link),
      tag: notification.id,
    };
    await Promise.all(
      subscriptions.map(async (sub) => {
        const result = await pusher.send({ endpoint: sub.endpoint, keys: sub.keys }, payload);
        if (result.outcome === 'gone') await deps.store.deletePushSubscription(uid, sub.endpoint).catch(() => {});
      }),
    );
  } catch (err) {
    deps.logError?.(err, 'security notice push failed');
  }
}

// In-app, push and email, once per occurrence.
export async function emitSecurityNotice(deps: EmitDeps, event: SecurityNoticeEvent): Promise<{ created: boolean }> {
  const { created, notification } = await createNotification(deps, event.uid, {
    id: `security-${event.event}-${event.key}`,
    type: `security.${event.event}`,
    createdAt: new Date(deps.now?.() ?? Date.now()).toISOString(),
    titleKey: `notifications.security.${event.event}.title`,
    bodyKey: `notifications.security.${event.event}.body`,
    params: { title: event.title, ...(event.when ? { when: event.when } : {}) },
    link: event.link,
  });
  if (created) {
    await sendSecurityEmail(deps, event.uid, notification);
    await pushSecurityNotice(deps, event.uid, notification);
  }
  return { created };
}
