import type { ActivityEntry } from './buildActivityFeed.js';

// Hiding one or two lines costs more than it saves.
const MIN_EARLIER = 3;

function lastIndex(entries: readonly ActivityEntry[], matches: (entry: ActivityEntry) => boolean): number {
  for (let index = entries.length - 1; index >= 0; index -= 1) if (matches(entries[index]!)) return index;
  return -1;
}

const needsEyes = (entry: ActivityEntry) => Boolean(entry.proposal || entry.dreamsOffer || entry.pending);

// The last exchange stays open; older turns and work steps fold.
export function foldThread(
  entries: readonly ActivityEntry[],
  working: boolean,
): { earlier: ActivityEntry[]; shown: ActivityEntry[]; steps: ActivityEntry[] } {
  const lastMine = lastIndex(entries, (entry) => entry.kind === 'revision' && !entry.pending);
  const firstOpen = entries.findIndex(needsEyes);
  let start = lastMine < 0 ? Math.max(0, entries.length - MIN_EARLIER) : lastMine;
  if (firstOpen >= 0) start = Math.min(start, firstOpen);
  if (start < MIN_EARLIER) start = 0;
  const rest = entries.slice(start);
  const lastReply = lastIndex(rest, (entry) => entry.kind !== 'revision' && entry.kind !== 'media');
  const steps = working
    ? []
    : rest.filter((entry, index) => entry.kind !== 'revision' && index !== lastReply && !needsEyes(entry));
  const folded = new Set(start > 0 && steps.length >= 2 ? steps : []);
  return {
    earlier: entries.slice(0, start),
    shown: rest.filter((entry) => !folded.has(entry)),
    steps: [...folded],
  };
}
