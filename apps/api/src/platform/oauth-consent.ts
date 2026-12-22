import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Locale } from '@gamedevpl/contract';
import { escapeHtml, MASCOT_SVG, OAUTH_PAGE_STYLES } from './oauth-page-chrome.js';
import { PRESS_STYLES, submitOnceScript } from './oauth-submit-once.js';
import { isGamedevStudioAppClient } from './oauth-first-party.js';
import { CREATOR_SCOPE, MCP_SCOPE, OWNERSHIP_SCOPE, scopeIncludes } from './oauth-scopes.js';
import { AS_REFRESH_TOKEN_TTL_MS } from './oauth-tokens.js';

const INACTIVITY_DAYS = Math.round(AS_REFRESH_TOKEN_TTL_MS / (24 * 60 * 60 * 1000));

export function consentToken(input: { uid: string; clientId: string; codeChallenge: string; secret: string }): string {
  return createHmac('sha256', input.secret)
    .update(`oauth-consent-v1:${input.uid}:${input.clientId}:${input.codeChallenge}`)
    .digest('hex');
}

export function consentTokenValid(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

function mcpCopy(lang: Locale, client: string): ConsentCopy {
  return lang === 'pl'
    ? {
        title: `Połącz ${client}`,
        lead: `${client} prosi o budowanie gier na Twoim koncie.`,
        as: 'Zatwierdzasz jako',
        canTitle: 'Będzie mógł',
        can: [
          'Rozpoczynać i kontynuować rundy budowania Twoich gier',
          'Zużywać Twój dzienny limit poprawek',
          'Czytać i zastępować źródła Twoich gier',
          'Publikować nowe wersje w katalogu',
        ],
        cannotTitle: 'Nie będzie mógł',
        cannot: [
          'Dotykać gier, których nie jesteś właścicielem',
          'Zmieniać Twojego konta ani logowania',
          'Przenieść gry bez Twojego potwierdzenia w Studio',
        ],
        redirect: 'Wrócisz na',
        redirectHint: 'To powinien być agent, którego przed chwilą użyłeś. Jeśli go nie rozpoznajesz — odmów.',
        duration: `Dostęp trwa, dopóki go nie cofniesz w Studio — albo dopóki agent nie połączy się przez ${INACTIVITY_DAYS} dni.`,
        approve: 'Zatwierdź',
        approving: 'Zatwierdzanie…',
        deny: 'Odmów',
        bail: 'Nie łączyłeś przed chwilą agenta? Naciśnij Odmów — nic nie zostanie udostępnione.',
      }
    : {
        title: `Connect ${client}`,
        lead: `${client} is asking to build games on your account.`,
        as: 'Granting as',
        canTitle: 'It will be able to',
        can: [
          'Start and continue build rounds on games you own',
          'Use your daily improvement rounds',
          'Read and replace the sources of your games',
          'Publish new versions to the catalog',
        ],
        cannotTitle: 'It will not be able to',
        cannot: [
          'Touch games you do not own',
          'Change your account or how you sign in',
          'Transfer a game without your confirmation in Studio',
        ],
        redirect: "You'll be sent back to",
        redirectHint: 'This should be the agent you just used. If you do not recognise it, deny.',
        duration: `Access lasts until you revoke it in Studio, or until the agent goes ${INACTIVITY_DAYS} days without connecting.`,
        approve: 'Approve',
        approving: 'Approving…',
        deny: 'Deny',
        bail: 'Did not just connect an agent? Press Deny — nothing is shared unless you approve.',
      };
}

function creatorCopy(lang: Locale, client: string): ConsentCopy {
  return lang === 'pl'
    ? {
        ...mcpCopy(lang, client),
        lead: `${client} prosi o zarządzanie Twoimi grami i profilem na gamedev.pl.`,
        can: ['Zarządzać Twoimi grami i profilem na gamedev.pl'],
        cannot: [
          'Publikować gier w katalogu',
          'Usuwać konta',
          'Dotykać gier, których nie jesteś właścicielem',
          'Zmieniać Twojego logowania',
        ],
      }
    : {
        ...mcpCopy(lang, client),
        lead: `${client} is asking to manage your games and profile on gamedev.pl.`,
        can: ['Manage your games and profile on gamedev.pl'],
        cannot: [
          'Publish games to the catalog',
          'Delete your account',
          'Touch games you do not own',
          'Change how you sign in',
        ],
      };
}

export interface ConsentCopy {
  title: string;
  lead: string;
  as: string;
  canTitle: string;
  can: string[];
  cannotTitle: string;
  cannot: string[];
  redirect: string;
  redirectHint: string;
  duration: string;
  approve: string;
  approving: string;
  deny: string;
  bail: string;
}

function ownershipCopy(lang: Locale, client: string): { can: string[]; cannot: string[]; lead: string } {
  return lang === 'pl'
    ? {
        lead: `${client} prosi o odczyt dostępu do Twoich gier i przygotowanie propozycji transferu.`,
        can: [
          'Czytać, kto ma dziś dostęp do gier, do których należysz',
          'Przygotować propozycję transferu do potwierdzenia w Studio',
        ],
        cannot: [
          'Wybrać odbiorcy, zaakceptować, odrzucić ani dokończyć transferu',
          'Zobaczyć kodów odbiorcy ani cudzych danych konta',
        ],
      }
    : {
        lead: `${client} is asking to read access on your games and prepare a transfer proposal.`,
        can: [
          'Read who currently has access to games you belong to',
          'Prepare a transfer proposal for you to confirm in Studio',
        ],
        cannot: [
          'Choose a recipient, or accept, reject or complete a transfer',
          'See recipient codes or other people’s account data',
        ],
      };
}

export function copyForScope(lang: Locale, client: string, scope: string): ConsentCopy {
  const mcp = scopeIncludes(scope, MCP_SCOPE);
  const creator = scopeIncludes(scope, CREATOR_SCOPE);
  const ownership = scopeIncludes(scope, OWNERSHIP_SCOPE);
  if (ownership && !mcp && !creator) {
    const own = ownershipCopy(lang, client);
    return { ...mcpCopy(lang, client), lead: own.lead, can: own.can, cannot: own.cannot };
  }
  if (creator && !mcp) {
    const copy = creatorCopy(lang, client);
    if (ownership) {
      const own = ownershipCopy(lang, client);
      copy.can = [...copy.can, ...own.can];
      copy.cannot = [...own.cannot, ...copy.cannot];
    }
    return copy;
  }
  const copy = mcpCopy(lang, client);
  if (creator) copy.can = [...creatorCopy(lang, client).can, ...copy.can];
  if (ownership) {
    const own = ownershipCopy(lang, client);
    copy.can = [...copy.can, ...own.can];
    copy.cannot = [...own.cannot, ...copy.cannot];
  }
  return copy;
}

function unverifiedNote(lang: Locale): string {
  return lang === 'pl'
    ? 'Tę nazwę podała sama aplikacja; gamedev.pl jej nie weryfikuje. Sprawdź adres powrotu poniżej.'
    : 'The app chose this name itself; gamedev.pl does not verify it. Check the return address below.';
}

export function consentHtml(input: {
  lang: Locale;
  redirectUri: string;
  clientId: string;
  clientName?: string;
  clientNameUnverified?: boolean;
  account?: string;
  state?: string;
  codeChallenge: string;
  scope: string;
  consentToken: string;
  device?: string;
}): string {
  const client = input.clientName?.trim() || input.clientId;
  const copy = copyForScope(input.lang, client, input.scope);
  if (isGamedevStudioAppClient(input.clientId) && scopeIncludes(input.scope, CREATOR_SCOPE)) {
    // The app may delete the account (App Store 5.1.1(v)), so say so.
    const pl = input.lang === 'pl';
    copy.cannot = copy.cannot.filter((line) => line !== (pl ? 'Usuwać konta' : 'Delete your account'));
    copy.can = [
      ...copy.can,
      pl ? 'Usunąć Twoje konto, gdy potwierdzisz to w appce' : 'Delete your account when you confirm it in the app',
    ];
  }

  const hidden = [
    `<input type="hidden" name="client_id" value="${escapeHtml(input.clientId)}" />`,
    `<input type="hidden" name="redirect_uri" value="${escapeHtml(input.redirectUri)}" />`,
    input.state ? `<input type="hidden" name="state" value="${escapeHtml(input.state)}" />` : '',
    `<input type="hidden" name="code_challenge" value="${escapeHtml(input.codeChallenge)}" />`,
    `<input type="hidden" name="code_challenge_method" value="S256" />`,
    `<input type="hidden" name="scope" value="${escapeHtml(input.scope)}" />`,
    input.device ? `<input type="hidden" name="device" value="${escapeHtml(input.device)}" />` : '',
    `<input type="hidden" name="response_type" value="code" />`,
    `<input type="hidden" name="consent_token" value="${escapeHtml(input.consentToken)}" />`,
  ].join('\n');

  const list = (items: string[]) => items.map((item) => `<li>${escapeHtml(item)}</li>`).join('\n      ');

  return `<!doctype html>
<html lang="${input.lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(copy.title)}</title>
  ${OAUTH_PAGE_STYLES}
  ${PRESS_STYLES}
</head>
<body>
  <main>
    <p class="brand">${MASCOT_SVG}<span>gamedev.pl</span></p>
    <h1>${escapeHtml(copy.title)}</h1>
    <p class="lead">${escapeHtml(copy.lead)}</p>
    ${input.clientNameUnverified && input.clientName?.trim() ? `<p class="hint unverified">${escapeHtml(unverifiedNote(input.lang))}</p>` : ''}
    ${input.account ? `<p class="who">${escapeHtml(copy.as)} <strong>${escapeHtml(input.account)}</strong></p>` : ''}

    <h2>${escapeHtml(copy.canTitle)}</h2>
    <ul class="can">
      ${list(copy.can)}
    </ul>

    <h2>${escapeHtml(copy.cannotTitle)}</h2>
    <ul class="cannot">
      ${list(copy.cannot)}
    </ul>

    <h2>${escapeHtml(copy.redirect)}</h2>
    <p class="redirect">${escapeHtml(input.redirectUri)}</p>
    <p class="hint">${escapeHtml(copy.redirectHint)}</p>

    <p class="duration">${escapeHtml(copy.duration)}</p>

    <form id="consent-form" method="post" action="/oauth/authorize">
      ${hidden}
      <div class="actions">
        <button type="submit" name="action" value="approve" class="approve" data-busy="${escapeHtml(copy.approving)}">${escapeHtml(copy.approve)}</button>
        <button type="submit" name="action" value="deny">${escapeHtml(copy.deny)}</button>
      </div>
    </form>
    ${submitOnceScript('consent-form')}

    <p class="bail">${escapeHtml(copy.bail)}</p>
  </main>
</body>
</html>`;
}
