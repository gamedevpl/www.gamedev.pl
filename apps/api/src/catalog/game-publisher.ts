import type { GamePublisherIdentity } from '@gamedevpl/contract';

const FIELD_MAX = 300;

function field(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length > 0 && flat.length <= FIELD_MAX ? flat : null;
}

/**
 * The legal publisher a game declares in GAME.json (`publisher`), when the declaration
 * is complete. Nothing verifies it: the owner reviews it with the rest of a release
 * before approving the publish. Any malformed or partial declaration reads as none rather than failing
 * the game: the identity is an addition to the page, never a condition of playing.
 */
export function parseGamePublisher(gameJson: string | null | undefined): GamePublisherIdentity | null {
  if (!gameJson) return null;
  let raw: unknown;
  try {
    raw = (JSON.parse(gameJson) as { publisher?: unknown } | null)?.publisher;
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const declared = raw as Record<string, unknown>;
  const legalName = field(declared.legalName);
  const legalNameEn = field(declared.legalNameEn);
  const registrationNumber = field(declared.registrationNumber);
  const registeredAddress = field(declared.registeredAddress);
  if (!legalName || !legalNameEn || !registrationNumber || !registeredAddress) return null;
  return { legalName, legalNameEn, registrationNumber, registeredAddress };
}
