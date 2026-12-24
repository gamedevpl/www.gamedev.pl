import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { PasskeySummary } from '@gamedevpl/contract';
import { canonicalAppBaseUrl } from './canonical-app-url.js';
import type { PasskeyRecord } from '../store/slices/passkeys.js';
import type { User } from './store.js';

export interface RelyingParty {
  rpID: string;
  rpName: string;
  origins: string[];
}

const LOCAL_ORIGINS = ['http://localhost:5173', 'http://localhost:4173', 'http://localhost:3000'];

// Production pins the canonical origin; development accepts local dev servers.
export function relyingParty(isProd: boolean): RelyingParty {
  if (!isProd) return { rpID: 'localhost', rpName: 'gamedev.pl', origins: LOCAL_ORIGINS };
  const origin = canonicalAppBaseUrl();
  return { rpID: new URL(origin).hostname, rpName: 'gamedev.pl', origins: [origin] };
}

export function passkeySummary(row: PasskeyRecord): PasskeySummary {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.createdAt,
    ...(row.lastUsedAt ? { lastUsedAt: row.lastUsedAt } : {}),
  };
}

export function registrationOptions(rp: RelyingParty, user: User, existing: PasskeyRecord[]) {
  return generateRegistrationOptions({
    rpName: rp.rpName,
    rpID: rp.rpID,
    userName: user.email ?? user.uid,
    userDisplayName: user.name ?? user.email ?? 'gamedev.pl',
    userID: new TextEncoder().encode(user.uid),
    attestationType: 'none',
    excludeCredentials: existing.map((row) => ({ id: row.id, transports: row.transports })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
  });
}

export async function verifyRegistration(
  rp: RelyingParty,
  expectedChallenge: string,
  response: RegistrationResponseJSON,
): Promise<Pick<PasskeyRecord, 'id' | 'publicKey' | 'counter' | 'transports'> | null> {
  try {
    const result = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.origins,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
    });
    if (!result.verified) return null;
    const { credential } = result.registrationInfo;
    return {
      id: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString('base64url'),
      counter: credential.counter,
      transports: credential.transports ?? [],
    };
  } catch {
    return null;
  }
}

export function authenticationOptions(rp: RelyingParty, passkeys: PasskeyRecord[]) {
  return generateAuthenticationOptions({
    rpID: rp.rpID,
    allowCredentials: passkeys.map((row) => ({ id: row.id, transports: row.transports })),
    userVerification: 'required',
  });
}

// The passkey must match the signer; counters never go back.
export async function verifyAssertion(
  rp: RelyingParty,
  expectedChallenge: string,
  passkey: PasskeyRecord,
  response: AuthenticationResponseJSON,
): Promise<{ counter: number } | null> {
  try {
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.origins,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
      credential: {
        id: passkey.id,
        publicKey: Buffer.from(passkey.publicKey, 'base64url'),
        counter: passkey.counter,
        transports: passkey.transports as never,
      },
    });
    return result.verified ? { counter: result.authenticationInfo.newCounter } : null;
  } catch {
    return null;
  }
}
