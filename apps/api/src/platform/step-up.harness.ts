// Test helper: mints a step-up grant straight into the store.

import { randomBytes } from 'node:crypto';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { readSessionToken, SESSION_COOKIE_NAME } from './auth.js';
import { STEP_UP_HEADER, type StepUpAction } from '@gamedevpl/contract';
import { hashStepUpToken, STEP_UP_TTL_MS } from './step-up.js';
import type { Store } from './store.js';

export async function stepUpHeader(
  store: Store,
  uid: string,
  action: StepUpAction,
  resource: string,
  options: { nowMs?: number; ttlMs?: number } = {},
): Promise<Record<string, string>> {
  const token = randomBytes(32).toString('base64url');
  const nowMs = options.nowMs ?? Date.now();
  await store.stepUp.createGrant({
    hash: hashStepUpToken(token),
    uid,
    action,
    resource,
    method: 'google',
    authAt: nowMs,
    expiresAt: nowMs + (options.ttlMs ?? STEP_UP_TTL_MS),
  });
  return { [STEP_UP_HEADER.toLowerCase()]: token };
}

const TRANSFER_ACTIONS: Array<[RegExp, StepUpAction]> = [
  [/^\/api\/me\/studio\/games\/([^/]+)\/transfer$/, 'game.transfer'],
  [/^\/api\/me\/studio\/games\/([^/]+)\/transfer\/propose\/[^/]+$/, 'game.transfer'],
  [/^\/api\/me\/studio\/games\/([^/]+)\/transfer\/cancel$/, 'game.transfer.cancel'],
  [/^\/api\/me\/transfers\/([^/]+)\/accept$/, 'game.transfer.accept'],
];

// Test-only: transfer POSTs arrive as if freshly re-authenticated.
export function autoConfirmTransfers(app: FastifyInstance, store: Store, sessionSecret: string): void {
  const inject = app.inject.bind(app) as (opts: InjectOptions) => Promise<LightMyRequestResponse>;
  const confirmed = async (opts: InjectOptions): Promise<LightMyRequestResponse> => {
    const url = typeof opts.url === 'string' ? opts.url.split('?')[0] : '';
    const match = opts.method === 'POST' ? TRANSFER_ACTIONS.find(([pattern]) => pattern.test(url)) : undefined;
    const headers = { ...(opts.headers ?? {}) } as Record<string, string>;
    const session = headers.cookie?.split(`${SESSION_COOKIE_NAME}=`)[1]?.split(';')[0];
    if (match && session && !headers[STEP_UP_HEADER.toLowerCase()]) {
      const { uid } = readSessionToken(session, sessionSecret);
      const slug = decodeURIComponent(match[0].exec(url)![1]);
      Object.assign(headers, await stepUpHeader(store, uid, match[1], slug));
    }
    return inject({ ...opts, headers });
  };
  (app as { inject: unknown }).inject = confirmed;
}
