import { createHash } from 'node:crypto';
import type { LandingSignal } from '@gamedevpl/contract';

export interface LandingView {
  id: string;
  issued: number;
  at: number;
}

export type ReplayFilter = Record<string, string>;
const INTERVAL = 5 * 60_000;
// Bloom filter collisions can undercount busy landings.
const BYTES = 8192;

export function filterLandingSignals(
  recent: ReplayFilter,
  view: LandingView,
  campaign: string,
  signals: LandingSignal[],
): LandingSignal[] {
  const slot = Math.floor(view.issued / INTERVAL);
  const bytes = recent[slot] ? Buffer.from(recent[slot], 'base64') : Buffer.alloc(BYTES);
  function positions(label: string) {
    const hash = createHash('sha256')
      .update(view.id + ':' + label)
      .digest();
    return Array.from({ length: 6 }, (_, index) => hash.readUInt16BE(index * 2));
  }
  function has(label: string) {
    return positions(label).every((bit) => (bytes[bit >> 3]! & (1 << (bit & 7))) !== 0);
  }
  function mark(label: string) {
    for (const bit of positions(label)) bytes[bit >> 3] = bytes[bit >> 3]! | (1 << (bit & 7));
  }

  const fresh: LandingSignal[] = [];
  if (!has('views')) {
    if (!signals.includes('views')) return [];
    mark('views');
    mark('campaign:' + campaign);
    fresh.push('views');
    if (signals.includes('visits')) fresh.push('visits');
  } else if (!has('campaign:' + campaign)) {
    return [];
  }
  for (const key of signals) {
    if (key === 'views' || key === 'visits' || has(key)) continue;
    mark(key);
    fresh.push(key);
  }
  if (fresh.length) {
    for (const key of Object.keys(recent)) {
      if (Number(key) < Math.floor((view.at - 30 * 60_000) / INTERVAL)) delete recent[key];
    }
    recent[slot] = bytes.toString('base64');
  }
  return fresh;
}
