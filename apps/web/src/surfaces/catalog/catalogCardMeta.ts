import { isPlatformAuthor, type CatalogEntry } from '../../catalog.js';
import type { GameCommunityStats } from '../../recommendationStats.js';

export type InputMode = 'keyboard' | 'mouse' | 'touch';

// Honest floors so tiny early counts never look awkward on cards.
export const MIN_VISIBLE_SESSIONS = 20;
export const MIN_VISIBLE_LIKES = 3;
export const MIN_DURATION_SESSIONS = 5;
export const MIN_DURATION_SECONDS = 30;

export function hasVerifiedTouch(entry: Pick<CatalogEntry, 'touch'>): boolean {
  return entry.touch === 'gamekit' || entry.touch === 'native';
}

// Mobile-ready means verified touch and not locked to landscape-only layout.
export function isMobilePlayable(
  entry: Pick<CatalogEntry, 'touch'> & Partial<Pick<CatalogEntry, 'orientation'>>,
): boolean {
  return hasVerifiedTouch(entry) && entry.orientation !== 'landscape';
}

const INTERNAL_AUTHOR_NAMES = new Set([
  'ai',
  'agent',
  'bot',
  'system',
  'admin',
  'gamedev',
  'gamedev.pl',
  'gamedev-platform',
  'gamedev-acceptance',
]);

export function hasCommunityAuthor(entry: Pick<CatalogEntry, 'submittedBy'>): boolean {
  const raw = entry.submittedBy?.trim();
  if (!raw || isPlatformAuthor(raw)) return false;
  return !INTERNAL_AUTHOR_NAMES.has(raw.toLowerCase());
}

export function formatPlayCount(sessions: number | undefined): string | null {
  if (typeof sessions !== 'number' || !Number.isFinite(sessions) || sessions < MIN_VISIBLE_SESSIONS) return null;
  if (sessions >= 10_000) return `${Math.round(sessions / 1000)}k`;
  if (sessions >= 1_000) return `${(sessions / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.floor(sessions));
}

export function formatLikeCount(votesUp: number | undefined): string | null {
  if (typeof votesUp !== 'number' || !Number.isFinite(votesUp) || votesUp < MIN_VISIBLE_LIKES) return null;
  if (votesUp >= 1_000) return `${(votesUp / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.floor(votesUp));
}

// Rounds measured median session duration into clean player-friendly buckets.
export function formatSessionDuration(
  stats: GameCommunityStats | undefined,
): { key: 'underMinute' | 'minutes' | 'tenPlus'; count?: number } | null {
  if (!stats || stats.sessions < MIN_DURATION_SESSIONS) return null;
  const seconds = stats.medianPlaySeconds;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < MIN_DURATION_SECONDS) return null;
  if (seconds < 55) return { key: 'underMinute' };
  const minutes = Math.round(seconds / 60);
  if (minutes >= 10) return { key: 'tenPlus' };
  return { key: 'minutes', count: Math.max(1, minutes) };
}

const MOUSE_PATTERN = /\b(mouse|click|drag|pointer|aim|cursor|wheel|mysz|myszk|klik|przeci[aą]g)\b/i;
const KEYBOARD_PATTERN =
  /\b(key|keys|keyboard|arrow|arrows|wasd|space|shift|enter|ctrl|hjkl|strza[lł]k|klaw|spacja|klawiatura)\b/i;
const TOUCH_PATTERN = /\b(tap|swipe|pinch|touch|dotyk|stuk|przesu[nń]|palc)\b/i;

// Infers concise input modes from verified touch support and control hints.
export function inferInputModes(entry: Pick<CatalogEntry, 'controls' | 'shortControls' | 'touch'>): InputMode[] {
  const text = [entry.shortControls?.en, entry.shortControls?.pl, entry.controls].filter(Boolean).join(' ');
  const modes: InputMode[] = [];
  const hasMouse = MOUSE_PATTERN.test(text);
  const hasKeyboard = KEYBOARD_PATTERN.test(text) || entry.touch === 'none';
  const hasTouch = hasVerifiedTouch(entry) || (entry.touch !== 'none' && TOUCH_PATTERN.test(text));

  if (hasKeyboard) modes.push('keyboard');
  if (hasMouse) modes.push('mouse');
  if (hasTouch) modes.push('touch');
  if (modes.length === 0 && text.trim().length > 0) modes.push('keyboard');
  return modes;
}
