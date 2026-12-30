import type { Locale } from '@gamedevpl/contract';

// One request for the active locale only.
export async function loadLocale(language: Locale): Promise<Record<string, unknown>> {
  const module: { default: Record<string, unknown> } = await import(`./locales/${language}.json`);
  return module.default;
}

const RETRY_DELAYS_MS = [400, 1200];

// One dropped request would show raw keys across the whole page.
export async function loadLocaleWithRetry(language: Locale, load = loadLocale): Promise<Record<string, unknown>> {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await load(language);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return load(language);
}
