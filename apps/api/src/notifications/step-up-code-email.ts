import type { Locale } from '@gamedevpl/contract';
import { escapeHtml } from './email-templates.js';
import type { EmailMessage } from './mailer.js';

// Step-up confirmation code mail: transactional, no action links.

export interface StepUpCodeEmailParams {
  to: string;
  locale: Locale;
  // Handle, or a neutral greeting when the account has none.
  name?: string;
  code: string;
  // Plain-words description of what is being confirmed.
  what: string;
  // Request time with its zone, from stepUpRequestTime.
  requestedAt: string;
  // Coarse device hint such as "iPhone, Studio app", when known.
  device?: string;
  logoUrl: string;
}

const COPY: Record<
  Locale,
  {
    subject: string;
    hello: string;
    why: (what: string) => string;
    codeLabel: string;
    valid: string;
    when: string;
    device: string;
    notYou: string;
    footer: string;
  }
> = {
  en: {
    subject: 'gamedev.pl: confirmation code',
    hello: 'Hi',
    why: (what) => `Someone (probably you) wants to ${what}. Here is your code:`,
    codeLabel: 'Your code',
    valid: 'Valid for 10 minutes.',
    when: 'Requested',
    device: 'Device',
    notYou:
      'Not you? Do not share this code with anyone. Sign in to gamedev.pl and check your account, then change your Google or Apple password.',
    footer: 'This is a security message about your gamedev.pl account.',
  },
  pl: {
    subject: 'gamedev.pl: kod potwierdzenia',
    hello: 'Cześć',
    why: (what) => `Ktoś (pewnie Ty) chce ${what}. Oto kod:`,
    codeLabel: 'Twój kod',
    valid: 'Ważny 10 minut.',
    when: 'Czas prośby',
    device: 'Urządzenie',
    notYou:
      'Nie Ty? Nie podawaj kodu nikomu. Zaloguj się na gamedev.pl i sprawdź konto, a potem zmień hasło do Google lub Apple.',
    footer: 'To wiadomość o bezpieczeństwie twojego konta gamedev.pl.',
  },
};

export function stepUpCodeEmail(params: StepUpCodeEmailParams): EmailMessage {
  const copy = COPY[params.locale];
  const greeting = params.name ? `${params.name},` : `${copy.hello},`;
  const meta = [`${copy.when}: ${params.requestedAt}`, ...(params.device ? [`${copy.device}: ${params.device}`] : [])];

  // A code on its own line lets mail apps copy it.
  const text = [
    greeting,
    '',
    copy.why(params.what),
    '',
    `${copy.codeLabel}:`,
    params.code,
    '',
    copy.valid,
    ...meta,
    '',
    copy.notYou,
    '',
    copy.footer,
  ].join('\n');

  const muted = 'color:#9aa4ad;font-size:13px;line-height:1.5;margin:0 0 6px';
  const html = `<!doctype html><html lang="${params.locale}"><body style="margin:0;background:#0f1418;padding:24px 0">
<div style="max-width:480px;margin:0 auto;background:#171e24;border-radius:12px;padding:28px;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#e8edf0">
<p style="margin:0 0 20px"><img src="${escapeHtml(params.logoUrl)}" width="32" height="32" alt="" style="vertical-align:middle;border-radius:6px"> <strong style="vertical-align:middle;font-size:16px">gamedev.pl</strong></p>
<h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(greeting)}</h1>
<p style="font-size:15px;line-height:1.5;margin:0 0 16px">${escapeHtml(copy.why(params.what))}</p>
<p style="${muted}">${escapeHtml(copy.codeLabel)}:</p>
<div style="background:#0f1418;border:1px solid #2a343c;border-radius:8px;padding:16px;text-align:center;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:32px;letter-spacing:12px;padding-left:28px;color:#00e4ac;font-weight:700">${escapeHtml(params.code)}</div>
<p style="${muted};margin-top:16px">${escapeHtml(copy.valid)}</p>
${meta.map((line) => `<p style="${muted}">${escapeHtml(line)}</p>`).join('\n')}
<p style="font-size:14px;line-height:1.5;margin:16px 0 0">${escapeHtml(copy.notYou)}</p>
<p style="${muted};margin-top:20px">${escapeHtml(copy.footer)}</p>
</div></body></html>`;

  return { to: params.to, subject: copy.subject, text, html };
}

// Polish accounts see Warsaw time; others UTC unless a zone is known.
export function stepUpRequestTime(locale: Locale, at: Date, timeZone?: string): string {
  const zone = locale === 'pl' ? 'Europe/Warsaw' : (timeZone ?? 'UTC');
  try {
    return new Intl.DateTimeFormat(locale === 'pl' ? 'pl-PL' : 'en-GB', {
      timeZone: zone,
      day: locale === 'pl' ? '2-digit' : 'numeric',
      month: locale === 'pl' ? '2-digit' : 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'short',
    }).format(at);
  } catch {
    return stepUpRequestTime(locale, at);
  }
}

const ACTIONS: Record<Locale, Record<string, (game: string) => string>> = {
  en: {
    'game.transfer': (g) => `hand the game “${g}” to another creator`,
    'game.transfer.accept': (g) => `accept the game “${g}”`,
    'game.transfer.cancel': (g) => `cancel the handover of “${g}”`,
    'game.delete': (g) => `delete the game “${g}” in Studio`,
    'game.unpublish': (g) => `unpublish the game “${g}”`,
    'game.store_link': (g) => `change the store link of “${g}”`,
    'game.editor.invite': (g) => `invite an editor to “${g}”`,
    'game.editor.remove': (g) => `remove an editor from “${g}”`,
    'account.delete': () => 'delete your gamedev.pl account',
    'credential.create': () => 'create a new access key for your account',
    'credential.revoke': () => 'revoke an access key',
    'oauth_grant.revoke': () => 'disconnect an app from your account',
    'profile.handle': () => 'change your creator handle',
  },
  pl: {
    'game.transfer': (g) => `przekazać grę „${g}” innemu twórcy`,
    'game.transfer.accept': (g) => `przyjąć grę „${g}”`,
    'game.transfer.cancel': (g) => `anulować przekazanie gry „${g}”`,
    'game.delete': (g) => `usunąć grę „${g}” w Studio`,
    'game.unpublish': (g) => `wycofać z publikacji grę „${g}”`,
    'game.store_link': (g) => `zmienić link do sklepu gry „${g}”`,
    'game.editor.invite': (g) => `zaprosić edytora do gry „${g}”`,
    'game.editor.remove': (g) => `usunąć edytora z gry „${g}”`,
    'account.delete': () => 'usunąć twoje konto gamedev.pl',
    'credential.create': () => 'utworzyć nowy klucz dostępu do twojego konta',
    'credential.revoke': () => 'unieważnić klucz dostępu',
    'oauth_grant.revoke': () => 'odłączyć aplikację od twojego konta',
    'profile.handle': () => 'zmienić twoją nazwę twórcy',
  },
};

export function describeStepUpAction(locale: Locale, action: string, resource: string): string {
  const describe = ACTIONS[locale][action];
  return describe ? describe(resource) : locale === 'pl' ? 'potwierdzić zmianę na koncie' : 'confirm an account change';
}
