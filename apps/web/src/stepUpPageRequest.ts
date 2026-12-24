import { STEP_UP_ACTIONS, type StepUpAction } from '@gamedevpl/contract';

// The Studio app's only allowed return address.
export const STEP_UP_APP_CALLBACK = '/oauth/app-callback';

export interface StepUpPageRequest {
  action: StepUpAction;
  resource: string;
  redirect: string;
  // Opaque tag of the app's account; the server compares it.
  account?: string;
}

const ACCOUNT_HINT = /^[A-Za-z0-9_-]{16,22}$/;

// Null unless every parameter is valid and returns to the app.
export function parseStepUpPage(search: string, origin: string): StepUpPageRequest | null {
  const params = new URLSearchParams(search);
  const action = params.get('action') as StepUpAction | null;
  const resource = params.get('resource') ?? '';
  const redirect = params.get('redirect') ?? '';
  const account = params.get('account');
  if (!action || !STEP_UP_ACTIONS.includes(action) || !resource || resource.length > 128) return null;
  if (account !== null && !ACCOUNT_HINT.test(account)) return null;
  if (redirect !== `${origin}${STEP_UP_APP_CALLBACK}`) return null;
  return account === null ? { action, resource, redirect } : { action, resource, redirect, account };
}

export function stepUpReturnUrl(request: StepUpPageRequest, grant: string): string {
  // The grant rides in the fragment, out of server logs.
  const fragment = new URLSearchParams({ step_up: grant, action: request.action, resource: request.resource });
  return `${request.redirect}#${fragment.toString()}`;
}
