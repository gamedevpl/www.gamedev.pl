import { hasServiceWorkerSupport } from './serviceWorkerSupport.js';

let requested = false;

// Everyone needs it: browsers only offer installs with a worker.
export function registerServiceWorker(): void {
  if (requested || !hasServiceWorkerSupport()) return;
  requested = true;
  // The precache must not compete with the page's own downloads.
  const register = () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
