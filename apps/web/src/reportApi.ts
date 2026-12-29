import type { ModerationFlagReason } from '@gamedevpl/contract';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

export type ReportGameError = Error & { status?: number; category?: string };

export const REPORT_REASON_KEYS: Record<ModerationFlagReason, string> = {
  sexual: 'report.inApp.reasonSexual',
  hate: 'report.inApp.reasonHate',
  violence: 'report.inApp.reasonViolence',
  targets_person: 'report.inApp.reasonTargetsPerson',
  infringing: 'report.inApp.reasonInfringing',
  other: 'report.inApp.reasonOther',
};

// The server refuses a longer quote.
const MAX_REPLY = 1000;

export function submitDraftReport(
  token: string,
  input: { reason: ModerationFlagReason; note: string; reply?: string },
): Promise<void> {
  const reply = input.reply?.trim().slice(0, MAX_REPLY);
  return postReport(`/api/submissions/${encodeURIComponent(token)}/report`, {
    reason: input.reason,
    note: input.note,
    ...(reply ? { reply } : {}),
  });
}

export async function postReport(path: string, payload: Record<string, string>): Promise<void> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string; category?: string } | null;
    const error = new Error(body?.error ?? `Report request failed (${res.status})`) as ReportGameError;
    error.status = res.status;
    error.category = body?.category;
    throw error;
  }
}
