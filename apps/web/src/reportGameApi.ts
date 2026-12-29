import type { ModerationFlagReason } from '@gamedevpl/contract';
import { postReport } from './reportApi.js';

export type { ReportGameError } from './reportApi.js';

export function submitGameReport(slug: string, reason: ModerationFlagReason, note: string): Promise<void> {
  return postReport(`/api/games/${encodeURIComponent(slug)}/report`, { reason, note });
}
