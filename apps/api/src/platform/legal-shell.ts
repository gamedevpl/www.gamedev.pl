// Legal texts inside the shell, for fetchers that run no scripts.

import { normalizePathname } from './spa-paths.js';

export type LegalShellLocale = 'en' | 'pl';

const LEGAL_PATHS: Record<string, 'privacy' | 'terms'> = { '/privacy': 'privacy', '/terms': 'terms' };

const ROOT_OPEN = '<div id="root">';

export interface LegalShellOptions {
  // The built shell, read once on first use.
  readIndexHtml: () => Promise<string>;
  // A fragment from the web build; null when absent.
  readLegalFragment: (doc: 'privacy' | 'terms', locale: LegalShellLocale) => Promise<string | null>;
}

// English or else Polish, as LegalPage picks; no header reads English.
export function legalShellLocale(acceptLanguage: string | undefined): LegalShellLocale {
  const first = acceptLanguage?.split(',')[0]?.trim().toLowerCase();
  if (!first) return 'en';
  return first.startsWith('en') ? 'en' : 'pl';
}

// The index of #root's own closing tag, or -1.
function rootCloseIndex(indexHtml: string, from: number): number {
  const tag = /<(\/?)div\b[^>]*>/g;
  tag.lastIndex = from;
  let depth = 1;
  for (let match = tag.exec(indexHtml); match !== null; match = tag.exec(indexHtml)) {
    depth += match[1] ? -1 : 1;
    if (depth === 0) return match.index;
  }
  return -1;
}

// Last inside #root, below the boot screen; React replaces it on mount.
export function injectLegalFragment(indexHtml: string, fragment: string): string | null {
  const open = indexHtml.indexOf(ROOT_OPEN);
  if (open === -1) return null;
  const close = rootCloseIndex(indexHtml, open + ROOT_OPEN.length);
  if (close === -1) return null;
  return `${indexHtml.slice(0, close)}${fragment}${indexHtml.slice(close)}`;
}

// The shell carrying the document; null for other paths or failed reads.
export function createLegalShell(options: LegalShellOptions) {
  const cache = new Map<string, Promise<string | null>>();

  async function render(doc: 'privacy' | 'terms', locale: LegalShellLocale): Promise<string | null> {
    const [indexHtml, fragment] = await Promise.all([options.readIndexHtml(), options.readLegalFragment(doc, locale)]);
    return fragment ? injectLegalFragment(indexHtml, fragment) : null;
  }

  return async (request: { url: string; headers: { 'accept-language'?: string } }): Promise<string | null> => {
    const doc = LEGAL_PATHS[normalizePathname(request.url)];
    if (!doc) return null;
    const locale = legalShellLocale(request.headers['accept-language']);
    const key = `${doc}.${locale}`;
    let pending = cache.get(key);
    if (!pending) {
      // A failed read is retried on the next request, never cached.
      pending = render(doc, locale).catch(() => null);
      cache.set(key, pending);
      void pending.then((html) => {
        if (html === null) cache.delete(key);
      });
    }
    return pending;
  };
}
