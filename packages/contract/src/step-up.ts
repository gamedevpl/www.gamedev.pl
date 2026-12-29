// Step-up confirmation: a fresh proof of presence before a sensitive change.

export const STEP_UP_HEADER = 'X-Step-Up';

export const STEP_UP_ACTIONS = [
  'game.transfer',
  'game.transfer.accept',
  'game.transfer.cancel',
  'game.delete',
  'game.unpublish',
  // The Studio app setting a store address players have not been sent to before.
  'game.store_link',
  'game.editor.invite',
  'game.editor.remove',
  'account.delete',
  'credential.create',
  'credential.revoke',
  'oauth_grant.revoke',
  'profile.handle',
  'passkey.add',
  'passkey.remove',
] as const;

export type StepUpAction = (typeof STEP_UP_ACTIONS)[number];

// 'dev' exists only outside production, for local sign-in accounts.
export type StepUpMethod = 'passkey' | 'apple' | 'google' | 'email_otp' | 'dev';

// Account-wide actions bind to this resource instead of a game slug.
export const STEP_UP_ACCOUNT_RESOURCE = 'account';

export interface StepUpRequiredError {
  error: 'step_up_required';
  action: StepUpAction;
  resource: string;
  // Empty when this client cannot confirm; studioUrl says where to go.
  methods: StepUpMethod[];
  studioUrl?: string;
  message?: string;
}

export interface StepUpChallengeRequest {
  action: StepUpAction;
  resource: string;
  // The app's `stepUpHint`; a different account answers 409 account_mismatch.
  accountHint?: string;
}

export interface StepUpChallengeResponse {
  challengeId: string;
  expiresAt: string;
  methods: StepUpMethod[];
  // Pass to Apple or Google as their nonce parameter.
  providerNonce: string;
  // WebAuthn request options when the account has passkeys.
  webauthn?: Record<string, unknown>;
  // Masked sign-in address an email code would go to.
  email?: string;
}

export interface StepUpEmailCodeRequest {
  challengeId: string;
}

export interface StepUpEmailCodeResponse {
  sentTo: string;
  expiresAt: string;
}

export type StepUpProof =
  { idToken: string } | { credential: Record<string, unknown> } | { code: string } | Record<string, never>;

export interface StepUpVerifyRequest {
  challengeId: string;
  method: StepUpMethod;
  proof: StepUpProof;
}

export interface StepUpVerifyResponse {
  grant: string;
  action: StepUpAction;
  resource: string;
  expiresAt: string;
}

export function isStepUpRequiredError(value: unknown): value is StepUpRequiredError {
  return typeof value === 'object' && value !== null && (value as { error?: unknown }).error === 'step_up_required';
}

// A registered passkey as account settings list it.
export interface PasskeySummary {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface PasskeyListResponse {
  passkeys: PasskeySummary[];
}

export interface PasskeyRegisterOptionsResponse {
  challengeId: string;
  // WebAuthn creation options, passed to navigator.credentials.create.
  options: Record<string, unknown>;
}

export interface PasskeyRegisterVerifyRequest {
  challengeId: string;
  credential: Record<string, unknown>;
  name?: string;
}
