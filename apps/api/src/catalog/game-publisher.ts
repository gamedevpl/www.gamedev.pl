import type { GamePublisherIdentity } from '@gamedevpl/contract';

const FIELD_MAX = 300;

function field(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length > 0 && flat.length <= FIELD_MAX ? flat : null;
}

// GAME.json `publisher`, unverified; partial or malformed reads as none.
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
