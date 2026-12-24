import {
  isStepUpRequiredError,
  STEP_UP_HEADER,
  type StepUpChallengeResponse,
  type StepUpMethod,
  type StepUpProof,
  type StepUpRequiredError,
  type StepUpVerifyResponse,
} from '@gamedevpl/contract';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

export type StepUpError = Error & { code?: string; reason?: string };

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await response.json().catch(() => ({}))) as T & { error?: string; reason?: string };
  if (!response.ok) {
    const error = new Error(json.error ?? `Request failed (${response.status})`) as StepUpError;
    error.code = json.error;
    error.reason = json.reason;
    throw error;
  }
  return json;
}

export function requestStepUpChallenge(action: string, resource: string): Promise<StepUpChallengeResponse> {
  return postJson('/api/me/step-up/challenge', { action, resource });
}

export function verifyStepUp(challengeId: string, method: StepUpMethod, proof: StepUpProof) {
  return postJson<StepUpVerifyResponse>('/api/me/step-up/verify', { challengeId, method, proof });
}

type Pending = { required: StepUpRequiredError; resolve: (grant: string | null) => void };
type Listener = (pending: Pending | null) => void;

let current: Pending | null = null;
const listeners = new Set<Listener>();

function publish(next: Pending | null): void {
  current = next;
  for (const listener of listeners) listener(next);
}

// The modal host listens here; one confirmation at a time.
export function subscribeStepUp(listener: Listener): () => void {
  listeners.add(listener);
  listener(current);
  return () => listeners.delete(listener);
}

// Resolves with a grant, or null when the person closes the dialog.
export function askForStepUp(required: StepUpRequiredError): Promise<string | null> {
  if (listeners.size === 0) return Promise.resolve(null);
  current?.resolve(null);
  return new Promise((resolve) => {
    publish({
      required,
      resolve: (grant) => {
        publish(null);
        resolve(grant);
      },
    });
  });
}

// Runs a request; on step_up_required, confirms and retries once with the grant.
export async function withStepUp(run: (headers: Record<string, string>) => Promise<Response>): Promise<Response> {
  const response = await run({});
  if (response.status !== 403) return response;
  const body = await response
    .clone()
    .json()
    .catch(() => null);
  if (!isStepUpRequiredError(body) || body.methods.length === 0) return response;
  const grant = await askForStepUp(body);
  if (!grant) return response;
  return run({ [STEP_UP_HEADER]: grant });
}
