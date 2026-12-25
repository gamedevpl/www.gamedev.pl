import type { RoundStopResponse } from '@gamedevpl/contract';
import { API_BASE, invalidateSubmissionStatus, throwResponseError } from '../../submissionApi.js';

// A 409 throws with the RoundStopRefusal code as message.
export async function stopRound(token: string): Promise<RoundStopResponse> {
  const response = await fetch(`${API_BASE}/api/submissions/${encodeURIComponent(token)}/stop`, {
    method: 'POST',
    credentials: 'include',
  });

  if (!response.ok) {
    await throwResponseError(response);
  }
  invalidateSubmissionStatus(token);
  return (await response.json()) as RoundStopResponse;
}
