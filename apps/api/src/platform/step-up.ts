import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { STEP_UP_HEADER, type StepUpAction, type StepUpMethod, type StepUpRequiredError } from '@gamedevpl/contract';
import type { AppleAuthVerifier } from './apple-auth.js';
import type { GoogleAuthVerifier } from './auth.js';
import { canonicalAppBaseUrl } from './canonical-app-url.js';
import { isGamedevStudioAppClient } from './oauth-first-party.js';
import { authenticationOptions, relyingParty, verifyAssertion, type RelyingParty } from './passkeys.js';
import type { Store, User } from './store.js';
import type { StepUpBinding, StepUpChallenge } from '../store/slices/step-up.js';
import type { SecurityNoticeEvent } from '../store/records/security-events.js';
import type { EmailMessage } from '../notifications/mailer.js';

export type StepUpMode = 'off' | 'report' | 'enforce';

// Which login asks; survives cookie renewal and app token refresh.
export function stepUpRequester(request: FastifyRequest): string {
  return [request.authMethod, request.oauthGrant?.grantId ?? request.sessionTokenId ?? 'browser'].join(':');
}

// Only a browser session or the Studio app proves presence.
export function canIssueStepUp(request: FastifyRequest): boolean {
  if (request.authMethod === 'session') return true;
  const grant = request.authMethod === 'oauth' ? request.oauthGrant : null;
  return isGamedevStudioAppClient(grant?.clientId) && grant?.viaPat === false;
}

export const STEP_UP_TTL_MS = 5 * 60 * 1000;
// A provider token older than this is not a fresh sign-in.
export const PROVIDER_TOKEN_MAX_AGE_S = 5 * 60;
const CLOCK_SKEW_S = 60;

// Nonce and issue time, the claims that make a provider token fresh.
export interface FreshClaims {
  nonce?: string;
  iat?: number;
}

export function freshClaims(payload: { nonce?: unknown; iat?: unknown }): FreshClaims {
  return {
    ...(typeof payload.nonce === 'string' ? { nonce: payload.nonce } : {}),
    ...(typeof payload.iat === 'number' ? { iat: payload.iat } : {}),
  };
}

export function stepUpModeFromEnv(env: NodeJS.ProcessEnv = process.env): StepUpMode {
  const raw = env.STEP_UP?.trim().toLowerCase();
  return raw === 'report' || raw === 'enforce' ? raw : 'off';
}

export function hashStepUpToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function providerNonceFor(nonce: string): string {
  return createHash('sha256').update(nonce).digest('hex');
}

function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export interface StepUpDeps {
  store: Store;
  google?: GoogleAuthVerifier;
  apple?: AppleAuthVerifier;
  mode?: StepUpMode;
  now?: () => number;
  isProd?: boolean;
  rp?: RelyingParty;
  // Server secret the email-code HMAC key is derived from.
  codeSecret?: string;
}

export interface StepUpGateOptions {
  // Enforced regardless of the STEP_UP flag.
  always?: boolean;
  // Late gates peek here; the handler consumes right before mutating.
  late?: boolean;
  studioPath?: (request: FastifyRequest) => string;
}

export interface StepUpGate {
  preHandler: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  // True when the request may proceed; false after a 403 was sent.
  consume: (request: FastifyRequest, reply: FastifyReply, resource?: string) => Promise<boolean>;
}

export const ACCOUNT_HINT_LENGTH = 22;

export type ProofResult = { ok: true; authAt: number } | { ok: false; reason: string };

export class StepUpService {
  readonly mode: StepUpMode;
  readonly now: () => number;
  readonly rp: RelyingParty;
  private readonly isProd: boolean;
  private readonly codeKey: Buffer;
  private readonly hintKey: Buffer;
  // Delivers email codes; tests swap in a recorder.
  codeSender?: (message: EmailMessage, key: string) => Promise<void>;

  constructor(readonly deps: StepUpDeps) {
    this.mode = deps.mode ?? stepUpModeFromEnv();
    this.now = deps.now ?? Date.now;
    this.isProd = deps.isProd ?? process.env.NODE_ENV === 'production';
    this.rp = deps.rp ?? relyingParty(this.isProd);
    const secret = deps.codeSecret ?? process.env.SESSION_SECRET ?? 'dev-session-secret-change-me';
    this.codeKey = createHmac('sha256', secret).update('gamedev.pl step-up email code').digest();
    this.hintKey = createHmac('sha256', secret).update('gamedev.pl step-up account hint').digest();
  }

  // Opaque per-account tag the app passes to /step-up as `account`.
  accountHint(uid: string): string {
    return createHmac('sha256', this.hintKey).update(uid).digest('base64url').slice(0, ACCOUNT_HINT_LENGTH);
  }

  canIssue(request: FastifyRequest): boolean {
    return canIssueStepUp(request);
  }

  // Passkey changes need a provider sign-in; email codes only without passkeys.
  async methodsFor(user: User, action?: StepUpAction): Promise<StepUpMethod[]> {
    const methods: StepUpMethod[] = [];
    const hasPasskey = (await this.deps.store.stepUp.passkeys.list(user.uid)).length > 0;
    const passkeyChange = action?.startsWith('passkey.') ?? false;
    if (hasPasskey && action !== 'passkey.remove') methods.push('passkey');
    if (this.deps.google && user.uid.startsWith('g:')) methods.push('google');
    if (this.deps.apple && (user.uid.startsWith('a:') || user.appleSub)) methods.push('apple');
    const mailable = this.codeSender && user.email && user.emailVerified !== false;
    if (!hasPasskey && !passkeyChange && mailable) methods.push('email_otp');
    if (!this.isProd && user.uid.startsWith('dev:')) methods.push('dev');
    return methods;
  }

  // Keyed hash of an email code, bound to its challenge.
  emailCodeHash(challenge: StepUpChallenge, code: string): string {
    const bound = [challenge.id, challenge.uid, challenge.action, challenge.resource, code].join('\n');
    return createHmac('sha256', this.codeKey).update(bound).digest('hex');
  }

  async required(
    request: FastifyRequest,
    action: StepUpAction,
    resource: string,
    studioPath = '/studio',
  ): Promise<StepUpRequiredError> {
    const methods = request.user && this.canIssue(request) ? await this.methodsFor(request.user, action) : [];
    return {
      error: 'step_up_required',
      action,
      resource,
      methods,
      studioUrl: `${canonicalAppBaseUrl()}${studioPath}`,
      ...(methods.length === 0
        ? { message: 'Confirm this change in gamedev.pl Studio; it needs a fresh sign-in.' }
        : {}),
    };
  }

  async createChallenge(
    user: User,
    action: StepUpAction,
    resource: string,
  ): Promise<{ challenge: StepUpChallenge; webauthn?: Record<string, unknown> }> {
    const nowMs = this.now();
    const passkeys = await this.deps.store.stepUp.passkeys.list(user.uid);
    const webauthn = passkeys.length > 0 ? await authenticationOptions(this.rp, passkeys) : undefined;
    const challenge: StepUpChallenge = {
      id: randomBytes(16).toString('base64url'),
      uid: user.uid,
      action,
      resource,
      providerNonce: providerNonceFor(randomBytes(32).toString('base64url')),
      ...(webauthn ? { webauthnChallenge: webauthn.challenge } : {}),
      createdAt: nowMs,
      expiresAt: nowMs + STEP_UP_TTL_MS,
    };
    await this.deps.store.stepUp.createChallenge(challenge);
    return { challenge, ...(webauthn ? { webauthn: { ...webauthn } } : {}) };
  }

  // Passkey re-auth: one of this account's passkeys signed the challenge.
  async verifyPasskey(user: User, challenge: StepUpChallenge, credential: unknown): Promise<ProofResult> {
    const id = (credential as { id?: unknown } | null)?.id;
    if (!challenge.webauthnChallenge || typeof id !== 'string') return { ok: false, reason: 'invalid_credential' };
    const passkeys = this.deps.store.stepUp.passkeys;
    const passkey = await passkeys.get(id);
    if (!passkey || passkey.uid !== user.uid) return { ok: false, reason: 'invalid_credential' };
    const verified = await verifyAssertion(this.rp, challenge.webauthnChallenge, passkey, credential as never);
    if (!verified) return { ok: false, reason: 'invalid_credential' };
    const nowMs = this.now();
    await passkeys.markUsed(passkey.id, verified.counter, new Date(nowMs).toISOString());
    return { ok: true, authAt: nowMs };
  }

  // Provider re-auth: right nonce, issued just now, same account.
  async verifyProviderToken(
    user: User,
    challenge: StepUpChallenge,
    method: 'google' | 'apple',
    idToken: string,
  ): Promise<ProofResult> {
    const verifier = method === 'google' ? this.deps.google : this.deps.apple;
    if (!verifier) return { ok: false, reason: 'method_unavailable' };
    let payload: { sub: string } & FreshClaims;
    try {
      payload = await verifier.verifyIdToken(idToken);
    } catch {
      return { ok: false, reason: 'invalid_token' };
    }
    if (!payload.nonce || !sameString(payload.nonce, challenge.providerNonce)) {
      return { ok: false, reason: 'nonce_mismatch' };
    }
    const nowS = Math.floor(this.now() / 1000);
    if (typeof payload.iat !== 'number' || payload.iat > nowS + CLOCK_SKEW_S) {
      return { ok: false, reason: 'stale_token' };
    }
    if (nowS - payload.iat > PROVIDER_TOKEN_MAX_AGE_S) return { ok: false, reason: 'stale_token' };
    const sameAccount =
      method === 'google'
        ? user.uid === `g:${payload.sub}`
        : user.uid === `a:${payload.sub}` || user.appleSub === payload.sub;
    if (!sameAccount) return { ok: false, reason: 'wrong_account' };
    return { ok: true, authAt: payload.iat * 1000 };
  }

  devProof(user: User): ProofResult {
    if (this.isProd || !user.uid.startsWith('dev:')) return { ok: false, reason: 'method_unavailable' };
    return { ok: true, authAt: this.now() };
  }

  async issueGrant(challenge: StepUpChallenge, method: StepUpMethod, authAt: number) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = this.now() + STEP_UP_TTL_MS;
    await this.deps.store.stepUp.createGrant({
      hash: hashStepUpToken(token),
      uid: challenge.uid,
      action: challenge.action,
      resource: challenge.resource,
      method,
      authAt,
      expiresAt,
    });
    return { grant: token, action: challenge.action, resource: challenge.resource, expiresAt };
  }

  private grantHeader(request: FastifyRequest): string | null {
    const raw = request.headers[STEP_UP_HEADER.toLowerCase()];
    const value = Array.isArray(raw) ? raw[0] : raw;
    return typeof value === 'string' && /^[A-Za-z0-9_-]{20,100}$/.test(value) ? value : null;
  }

  private async grantValid(request: FastifyRequest, binding: StepUpBinding, consume: boolean): Promise<boolean> {
    const token = this.grantHeader(request);
    // A grant only counts on a client that could have earned it.
    if (!token || !this.canIssue(request)) return false;
    const hash = hashStepUpToken(token);
    const store = this.deps.store.stepUp;
    return consume
      ? (await store.consumeGrant(hash, binding, this.now())) !== null
      : store.peekGrant(hash, binding, this.now());
  }

  gate(
    action: StepUpAction,
    resourceOf: (request: FastifyRequest) => string | null,
    options: StepUpGateOptions = {},
  ): StepUpGate {
    const mode = (): StepUpMode => (options.always ? 'enforce' : this.mode);
    const check = async (
      request: FastifyRequest,
      reply: FastifyReply,
      consume: boolean,
      known?: string,
    ): Promise<boolean> => {
      if (mode() === 'off' || !request.user) return true;
      const resource = known ?? resourceOf(request);
      // Unparseable input is the handler's 400, not a step-up refusal.
      if (resource === null) return true;
      const binding = { uid: request.user.uid, action, resource };
      const valid = await this.grantValid(request, binding, consume);
      if (valid) return true;
      if (mode() === 'report') {
        request.log.info({ stepUp: 'report', action, uid: request.user.uid, auth: request.authMethod }, 'step-up');
        return true;
      }
      reply.status(403).send(await this.required(request, action, resource, options.studioPath?.(request)));
      return false;
    };
    return {
      preHandler: async (request, reply) => {
        if (!(await check(request, reply, !options.late))) return reply;
      },
      consume: (request, reply, resource) =>
        options.late ? check(request, reply, true, resource) : Promise.resolve(true),
    };
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    stepUp?: StepUpService;
    securityNotice?: (event: SecurityNoticeEvent) => Promise<unknown>;
  }
}

// Best-effort: a failed notice never fails the change it reports.
export async function notifySecurity(
  app: FastifyInstance,
  log: FastifyBaseLogger,
  event: SecurityNoticeEvent,
): Promise<void> {
  try {
    await app.securityNotice?.(event);
  } catch (error) {
    log.warn({ err: error, event: event.event }, 'security notice failed');
  }
}

export function stepUpOf(app: FastifyInstance): StepUpService {
  if (!app.stepUp) throw new Error('step-up is not registered');
  return app.stepUp;
}

const OPEN_GATE: StepUpGate = { preHandler: async () => undefined, consume: async () => true };

// Flag-gated routes stay open where step-up is not registered.
export function flagGate(
  app: FastifyInstance,
  action: StepUpAction,
  resourceOf: (request: FastifyRequest) => string | null,
  options: Omit<StepUpGateOptions, 'always'> = {},
): StepUpGate {
  return app.stepUp?.gate(action, resourceOf, options) ?? OPEN_GATE;
}
