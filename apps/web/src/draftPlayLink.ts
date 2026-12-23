// App play links carry a one-time code in `#play=`.

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';
const CODE_PATTERN = /^#play=([A-Za-z0-9_-]{43})$/;

let taken: string | null | undefined;
let redemption: Promise<void> | null = null;

// Reads the code and strips it from the address bar at once.
export function takeDraftPlayCode(): string | null {
  if (taken !== undefined) return taken;
  const match = CODE_PATTERN.exec(window.location.hash);
  taken = match ? match[1] : null;
  if (match) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  return taken;
}

// Resolves either way; without the cookie the game read simply 404s.
export function redeemDraftPlayCode(code: string, slug: string): Promise<void> {
  redemption ??= fetch(`${API_BASE}/api/draft-play/redeem`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, slug }),
  }).then(
    () => undefined,
    () => undefined,
  );
  return redemption;
}

export function resetDraftPlayLinkForTesting(): void {
  taken = undefined;
  redemption = null;
}
