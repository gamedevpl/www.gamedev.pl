import type { OAuthClientRecord } from './store.js';

export const GAMEDEV_CLI_CLIENT_ID = 'gamedev-cli';

const GAMEDEV_CLI_CREATED_AT = '2026-01-01T00:00:00.000Z';

export function gamedevCliClient(): OAuthClientRecord {
  return {
    clientId: GAMEDEV_CLI_CLIENT_ID,
    registrationType: 'first-party',
    redirectUris: ['http://127.0.0.1/callback', 'http://[::1]/callback'],
    clientName: 'gamedevpl CLI',
    tokenEndpointAuthMethod: 'none',
    createdAt: GAMEDEV_CLI_CREATED_AT,
  };
}

export function isGamedevCliClient(clientId: string): boolean {
  return clientId === GAMEDEV_CLI_CLIENT_ID;
}

// Studio mobile app: public PKCE client, reverse-DNS redirect (RFC 8252 §7.1).
export const GAMEDEV_STUDIO_APP_CLIENT_ID = 'gamedev-studio-app';
export const GAMEDEV_STUDIO_APP_REDIRECT_URI = 'pl.gamedev.studio:/oauth/callback';

const GAMEDEV_STUDIO_APP_CREATED_AT = '2026-12-20T00:00:00.000Z';

export function gamedevStudioAppClient(): OAuthClientRecord {
  return {
    clientId: GAMEDEV_STUDIO_APP_CLIENT_ID,
    registrationType: 'first-party',
    redirectUris: [GAMEDEV_STUDIO_APP_REDIRECT_URI],
    clientName: 'Gamedev.pl Studio app',
    tokenEndpointAuthMethod: 'none',
    createdAt: GAMEDEV_STUDIO_APP_CREATED_AT,
  };
}

export function isGamedevStudioAppClient(clientId: string | null | undefined): boolean {
  return clientId === GAMEDEV_STUDIO_APP_CLIENT_ID;
}

export function firstPartyClient(clientId: string): OAuthClientRecord | null {
  if (isGamedevCliClient(clientId)) return gamedevCliClient();
  if (isGamedevStudioAppClient(clientId)) return gamedevStudioAppClient();
  return null;
}

const DEVICE_NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9 ._:-]{0,39}$/;

export function sanitizeDeviceName(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? '';
  if (DEVICE_NAME_PATTERN.test(trimmed)) return trimmed;
  return 'this device';
}

export function sameCliDeviceGrant(
  grant: { clientId: string; deviceName?: string },
  clientId: string,
  device: string | undefined,
): boolean {
  if (!isGamedevCliClient(clientId) || grant.clientId !== clientId) return false;
  return (grant.deviceName ?? 'this device') === sanitizeDeviceName(device);
}

export function gamedevCliGrantLabel(deviceName: string): string {
  return `gamedevpl CLI on ${deviceName}`;
}
