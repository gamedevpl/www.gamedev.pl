import { invalidateCachedPrefix } from './core/dataLayer.js';
import { API_BASE, type SubmissionApiError } from './submissionApi.js';

export interface RetrySubmissionGateResult {
  ok: boolean;
  version: string;
  buildId?: string;
}

export async function retrySubmissionGate(token: string, version?: string): Promise<RetrySubmissionGateResult> {
  const response = await fetch(`${API_BASE}/api/submissions/${encodeURIComponent(token)}/retry-gate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(version ? { version } : {}),
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    const error = new Error(body?.error ?? `Request failed (${response.status})`) as SubmissionApiError;
    error.status = response.status;
    throw error;
  }

  invalidateCachedPrefix(`submission-status:${token}:`);
  return (await response.json()) as RetrySubmissionGateResult;
}
