import type { CreationLimits } from '../records/quota.js';
import { mergePaidSpares, readPaidSpares } from './brake-spares-paid.js';
import { mergeRoundPoints, readRoundPoints } from './round-points-limits.js';
import { mergeTokenLaneLimits, readTokenLaneLimits } from './assistant-quota.js';

export const APP_PLAY_PAUSE_FIELDS = [
  'appPlayPublishedIosPaused',
  'appPlayDraftsIosPaused',
  'appPlayPublishedAndroidPaused',
  'appPlayDraftsAndroidPaused',
] as const;

type AppPlayPauseField = (typeof APP_PLAY_PAUSE_FIELDS)[number];
type AppPlayLimits = Pick<CreationLimits, AppPlayPauseField>;

// A patch over stored app play pauses; absent fields keep their value.
export function mergeAppPlayLimits(
  patch: Partial<CreationLimits>,
  stored: Partial<CreationLimits> | null | undefined,
): AppPlayLimits {
  const merged: AppPlayLimits = {};
  for (const field of APP_PLAY_PAUSE_FIELDS) merged[field] = patch[field] ?? stored?.[field] ?? false;
  return merged;
}

// Only a literal true pauses; anything else stored reads as on.
export function readAppPlayLimits(data: Partial<CreationLimits> | undefined): AppPlayLimits {
  const read: AppPlayLimits = {};
  for (const field of APP_PLAY_PAUSE_FIELDS) read[field] = data?.[field] === true;
  return read;
}

// Every optional lane switch, so the store lists them once.
export function mergeLaneSwitches(patch: Partial<CreationLimits>, stored: Partial<CreationLimits> | null | undefined) {
  return {
    ...mergeTokenLaneLimits(patch, stored),
    ...mergeAppPlayLimits(patch, stored),
    ...mergePaidSpares(patch, stored),
    ...mergeRoundPoints(patch, stored),
  };
}

export function readLaneSwitches(data: Partial<CreationLimits> | undefined) {
  return {
    ...readTokenLaneLimits(data),
    ...readAppPlayLimits(data),
    ...readPaidSpares(data),
    ...readRoundPoints(data),
  };
}
