import type { CatalogEntry } from '@gamedevpl/contract';
import { hasPlayableHowToPlay } from '../platform/how-to-play.js';

function brief(raw: unknown, limit: number) {
  if (typeof raw !== 'string') return '';
  const text = raw
    .replaceAll('&larr;', '←')
    .replaceAll('&rarr;', '→')
    .replaceAll('&uarr;', '↑')
    .replaceAll('&darr;', '↓')
    .replace(/\s+/gu, ' ')
    .trim();
  if (text.length <= limit) return text;
  const slice = text.slice(0, limit);
  const sentence = slice.match(/^.*[.!?](?=\s)/u);
  return sentence?.[0] ?? slice.replace(/\s+\S*$/u, '') + '…';
}

export function gameOpening(source: string | null): CatalogEntry['opening'] {
  if (!source) return;
  let help: unknown;
  try {
    help = JSON.parse(source)?.howToPlay;
  } catch {
    return;
  }
  if (!hasPlayableHowToPlay(help)) return;
  const { controls, goal, touch } = help;
  // Some legends lead with replay or recovery after a failed run.
  const afterPlay =
    /^(?:after |retry|review |watch, retry|recover |train from|new dungeon after|during play toggle|wait one turn|show par)/i;
  const row = Array.isArray(controls)
    ? controls.find((item) => typeof item?.action?.en === 'string' && !afterPlay.test(item.action.en.trim()))
    : undefined;
  if (!row && !touch) return;
  function localize(lang: 'en' | 'pl') {
    const key = brief(typeof row?.keys === 'string' ? row.keys : row?.keys?.[lang], 46);
    const action = brief(row?.action?.[lang], 76);
    const gesture = touch && brief(touch[lang], 116);
    return {
      goal: brief(goal[lang], 135),
      ...(action ? { keys: key && key !== '—' ? key + ' · ' + action : action } : {}),
      ...(gesture ? { touch: gesture } : {}),
    };
  }
  return { en: localize('en'), pl: localize('pl') };
}
