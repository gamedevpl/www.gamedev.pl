import { readStorageItem, writeStorageItem } from './core/persistence.js';

export type ReportedLanguages = {
  languages: string[];
  current: string | null;
  // False on kits that only read the language once, at load.
  live: boolean;
};

const MAX_LANGUAGES = 40;
const LANGUAGE_CODE = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/;

// Untrusted: comes from game code or storage, reaches an HTML attribute.
export function toGameLanguage(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.toLowerCase();
  return LANGUAGE_CODE.test(code) ? code : null;
}

export function readReportedLanguages(data: unknown): ReportedLanguages | null {
  const report = data as { languages?: unknown; current?: unknown; live?: unknown };
  if (!Array.isArray(report.languages)) return null;
  const languages = new Set<string>();
  for (const raw of report.languages.slice(0, MAX_LANGUAGES)) {
    const code = toGameLanguage(raw);
    if (code) languages.add(code);
  }
  return { languages: [...languages], current: toGameLanguage(report.current), live: report.live === true };
}

// Own names, so players find theirs whatever the site speaks.
export function gameLanguageName(code: string): string {
  try {
    const name = new Intl.DisplayNames([code], { type: 'language' }).of(code);
    if (name) return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
  } catch {
    // Browsers without the data show the code.
  }
  return code.toUpperCase();
}

const storageKey = (slug: string) => `gamedevpl:game-lang:${slug}`;

export function readChosenGameLanguage(slug: string): string | null {
  return toGameLanguage(readStorageItem(storageKey(slug)));
}

export function rememberChosenGameLanguage(slug: string, code: string): void {
  writeStorageItem(storageKey(slug), code);
}
