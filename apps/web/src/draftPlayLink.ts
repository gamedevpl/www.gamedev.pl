// App play links carry a one-time code in `#play=`.

import { DRAFT_PLAY_HEADER } from '@gamedevpl/contract';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';
const CODE_PATTERN = /^#play=([A-Za-z0-9_-]{43})$/;
const STORAGE_PREFIX = 'gdp.draftPlay:';

type StoredGrant = { grant: string; expiresAt: number };

let taken: string | null | undefined;
let redemption: Promise<void> | null = null;
// Holds the grant even where sessionStorage throws.
const grants = new Map<string, StoredGrant>();

// Reads the code and strips it from the address bar at once.
export function takeDraftPlayCode(): string | null {
  if (taken !== undefined) return taken;
  const match = CODE_PATTERN.exec(window.location.hash);
  taken = match ? match[1] : null;
  if (match) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  return taken;
}

function keepGrant(slug: string, value: StoredGrant): void {
  grants.set(slug, value);
  try {
    window.sessionStorage.setItem(STORAGE_PREFIX + slug, JSON.stringify(value));
  } catch {
    // Storage off: this load still plays, a reload does not.
  }
}

function readGrant(slug: string): StoredGrant | null {
  let value = grants.get(slug) ?? null;
  if (!value) {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_PREFIX + slug);
      const parsed = raw ? (JSON.parse(raw) as Partial<StoredGrant>) : null;
      if (typeof parsed?.grant === 'string' && typeof parsed.expiresAt === 'number') {
        value = { grant: parsed.grant, expiresAt: parsed.expiresAt };
      }
    } catch {
      value = null;
    }
  }
  return value && value.expiresAt > Date.now() ? value : null;
}

// Resolves either way; without a grant the game read simply fails.
export function redeemDraftPlayCode(code: string, slug: string): Promise<void> {
  redemption ??= fetch(`${API_BASE}/api/draft-play/redeem`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, slug }),
  })
    .then(async (response) => {
      if (!response.ok) return;
      const body = (await response.json()) as { slug?: unknown; grant?: unknown; expiresAt?: unknown };
      const expiresAt = typeof body.expiresAt === 'string' ? Date.parse(body.expiresAt) : NaN;
      if (body.slug === slug && typeof body.grant === 'string' && Number.isFinite(expiresAt)) {
        keepGrant(slug, { grant: body.grant, expiresAt });
      }
    })
    .catch(() => undefined);
  return redemption;
}

// Sent on the game read; a reload finds it in tab storage.
export function draftPlayHeaders(slug: string): Record<string, string> {
  const value = readGrant(slug);
  return value ? { [DRAFT_PLAY_HEADER]: value.grant } : {};
}

export function resetDraftPlayLinkForTesting(): void {
  taken = undefined;
  redemption = null;
  grants.clear();
}
