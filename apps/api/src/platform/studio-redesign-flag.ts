import type { FastifyRequest } from 'fastify';
import { isAdmin } from './admin-session.js';
import type { User } from './store.js';

export function isStudioRedesignUser(
  uid: string | undefined,
  studioRedesignUids: Set<string> | undefined,
  adminUids: Set<string> | undefined,
): boolean {
  if (!uid) return false;
  if (isAdmin(uid, adminUids)) return true;
  if (!studioRedesignUids) return false;
  return studioRedesignUids.has('*') || studioRedesignUids.has(uid);
}

export function isStudioRedesignSession(
  request: FastifyRequest,
  studioRedesignUids: Set<string> | undefined,
  adminUids: Set<string> | undefined,
): boolean {
  if (!request.user || request.authMethod !== 'session' || request.user.tier === 'blocked') return false;
  if (isAdmin(request.user.uid, adminUids)) return true;
  if (!studioRedesignUids) return false;
  return studioRedesignUids.has('*') || studioRedesignUids.has(request.user.uid);
}

export type SessionPayloadUser = User & {
  admin?: true;
  reviewer?: true;
  studioRedesign?: true;
};

export function buildSessionPayload(
  user: User,
  flags: { admin?: boolean; reviewer?: boolean; studioRedesign?: boolean; betaWelcome?: boolean },
): { user: SessionPayloadUser; betaWelcome?: true } {
  const next: SessionPayloadUser = { ...user };
  if (flags.admin) next.admin = true;
  if (flags.reviewer) next.reviewer = true;
  if (flags.studioRedesign) next.studioRedesign = true;
  return { user: next, ...(flags.betaWelcome ? { betaWelcome: true as const } : {}) };
}
