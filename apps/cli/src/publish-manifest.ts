import { isAudioBankSourcePath, isRasterSourcePath } from '@gamedevpl/contract';

const HOT_BEHAVIOR_PATTERN = /^game\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.ts$/;

export function parseManifestObject(gameJsonContent: string | undefined): Record<string, unknown> | null {
  if (!gameJsonContent) return null;
  try {
    const parsed: unknown = JSON.parse(gameJsonContent);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function declaredPaths(entries: unknown, allowed: (path: string) => boolean): string[] {
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return [];
  return Object.values(entries).filter((value): value is string => typeof value === 'string' && allowed(value));
}

export function manifestHotBehavior(manifest: Record<string, unknown> | null): string | null {
  const behavior = (manifest?.hot as { behavior?: unknown } | undefined)?.behavior;
  return typeof behavior === 'string' && HOT_BEHAVIOR_PATTERN.test(behavior) ? behavior : null;
}

export function manifestMediaPaths(manifest: Record<string, unknown> | null): string[] {
  const bank = (manifest?.audio as { bank?: unknown } | undefined)?.bank;
  return [...declaredPaths(manifest?.images, isRasterSourcePath), ...declaredPaths(bank, isAudioBankSourcePath)];
}
