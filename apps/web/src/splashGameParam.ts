const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

// Opt-in `?splashGame=1` or `?splashGame=<slug>` gate for staged testing.
export function resolveSplashGameFromSearch(search: string, configuredSlug: string | null): string | null {
  if (!configuredSlug) return null;
  const raw = new URLSearchParams(search).get('splashGame')?.trim();
  if (!raw || raw === '0' || raw === 'false' || raw === 'off') return null;
  if (raw === '1' || raw === 'true') return configuredSlug;
  return SLUG_PATTERN.test(raw) ? raw : null;
}
