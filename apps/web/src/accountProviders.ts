import type { User } from './AuthContext.js';

export type AccountProviderKind = 'google' | 'apple' | 'dev';

export function resolveAccountProviders(user: User): AccountProviderKind[] {
  const providers: AccountProviderKind[] = [];
  if (user.uid.startsWith('g:')) providers.push('google');
  else if (user.uid.startsWith('a:')) providers.push('apple');
  else if (user.uid.startsWith('dev:')) providers.push('dev');
  if (user.appleSub && !providers.includes('apple')) providers.push('apple');
  return providers;
}
