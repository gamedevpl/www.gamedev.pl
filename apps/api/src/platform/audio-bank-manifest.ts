import { isAudioBankSourcePath } from '@gamedevpl/contract';

const BANK_NAME = /^[a-z][a-z0-9-]*$/;

export function parseAudioBank(raw: unknown): Record<string, string> {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('game manifest contains invalid audio bank');
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 64) throw new Error('game manifest audio bank lists too many clips');
  const bank: Record<string, string> = Object.create(null);
  for (const [name, rel] of entries) {
    if (!BANK_NAME.test(name) || typeof rel !== 'string' || !isAudioBankSourcePath(rel)) {
      throw new Error('game manifest contains invalid audio bank');
    }
    bank[name] = rel;
  }
  return bank;
}
