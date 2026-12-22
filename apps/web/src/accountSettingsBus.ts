import type { SettingsSection } from '@gamedevpl/contract';

type Listener = (section: SettingsSection) => void;

const listeners = new Set<Listener>();

export function openAccountSettings(section: SettingsSection = 'profile'): boolean {
  if (listeners.size === 0) return false;
  for (const listener of listeners) listener(section);
  return true;
}

export function subscribeOpenAccountSettings(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
