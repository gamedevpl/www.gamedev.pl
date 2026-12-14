const STORAGE_KEY = 'gdp:splash-play-resume';
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_AGE_MS = 10 * 60 * 1000;

// Sign-in replaces the splash, so remember which game asked for it.
export function rememberSplashPlay(slug: string, now = Date.now()): void {
  if (!SLUG_PATTERN.test(slug)) return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ slug, at: now }));
  } catch {
    // Blocked storage: the visitor lands on home as before.
  }
}

// Hands the remembered game back once, while still fresh.
export function takeSplashPlay(now = Date.now()): string | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(STORAGE_KEY);
    const parsed = JSON.parse(raw) as { slug?: unknown; at?: unknown } | null;
    if (!parsed || typeof parsed.slug !== 'string' || typeof parsed.at !== 'number') return null;
    if (!SLUG_PATTERN.test(parsed.slug)) return null;
    if (now < parsed.at || now - parsed.at > MAX_AGE_MS) return null;
    return parsed.slug;
  } catch {
    return null;
  }
}
