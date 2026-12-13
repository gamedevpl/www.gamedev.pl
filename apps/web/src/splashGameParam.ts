const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

// Launches the configured splash game by default; `?splashGame=0|off` disables it.
export function resolveSplashGameFromSearch(search: string, configuredSlug: string | null): string | null {
  if (!configuredSlug) return null;
  const raw = new URLSearchParams(search).get('splashGame')?.trim();
  if (raw === '0' || raw === 'false' || raw === 'off') return null;
  if (!raw || raw === '1' || raw === 'true') return configuredSlug;
  return SLUG_PATTERN.test(raw) ? raw : configuredSlug;
}
