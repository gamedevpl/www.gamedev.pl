import type { CatalogEntry } from './catalog.js';

export type PlayGuide = { title: string; goal: string; move?: string };
export type OpeningCopy = Pick<CatalogEntry, 'opening' | 'shortControls' | 'tagline'>;

export function firstMove(copy: OpeningCopy | undefined, title: string, language: string): PlayGuide | undefined {
  const locale = language.startsWith('pl') ? 'pl' : 'en';
  const opening = copy?.opening?.[locale];
  const goal = opening?.goal || copy?.tagline?.[locale];
  if (!goal) return;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const move = coarse ? opening?.touch : opening?.keys || copy?.shortControls?.[locale];
  return { title, goal, ...(move && move !== goal ? { move } : {}) };
}

export function parseOpening(value: unknown): CatalogEntry['opening'] {
  if (!value || typeof value !== 'object') return;
  const result: NonNullable<CatalogEntry['opening']> = {};
  for (const language of ['pl', 'en'] as const) {
    const raw = (value as Record<string, unknown>)[language];
    if (!raw || typeof raw !== 'object') continue;
    const { goal, keys, touch } = raw as Record<string, unknown>;
    if (typeof goal !== 'string' || !goal.trim()) continue;
    result[language] = {
      goal: goal.trim().slice(0, 140),
      ...(typeof keys === 'string' ? { keys: keys.trim().slice(0, 126) } : {}),
      ...(typeof touch === 'string' ? { touch: touch.trim().slice(0, 120) } : {}),
    };
  }
  return result.pl || result.en ? result : undefined;
}
