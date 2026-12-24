import { STEP_UP_ACTIONS, type StepUpAction } from '@gamedevpl/contract';

// The Studio app's only allowed return address.
export const STEP_UP_APP_CALLBACK = '/oauth/app-callback';

export interface StepUpPageRequest {
  action: StepUpAction;
  resource: string;
  redirect: string;
}

// Null unless every parameter is valid and returns to the app.
export function parseStepUpPage(search: string, origin: string): StepUpPageRequest | null {
  const params = new URLSearchParams(search);
  const action = params.get('action') as StepUpAction | null;
  const resource = params.get('resource') ?? '';
  const redirect = params.get('redirect') ?? '';
  if (!action || !STEP_UP_ACTIONS.includes(action) || !resource || resource.length > 128) return null;
  return redirect === `${origin}${STEP_UP_APP_CALLBACK}` ? { action, resource, redirect } : null;
}

export function stepUpReturnUrl(request: StepUpPageRequest, grant: string): string {
  // The grant rides in the fragment, out of server logs.
  const fragment = new URLSearchParams({ step_up: grant, action: request.action, resource: request.resource });
  return `${request.redirect}#${fragment.toString()}`;
}
