// 2026-11-26: signed-out players get a save in this browser.
const DEVICE_SAVE_PREFIX = 'gdp.save.';

type Reply = (payload: Record<string, unknown>) => void;
type DeviceWrite = { t: 'save:put'; data: string; version: number } | { t: 'save:clear' };

function readDeviceSave(slug: string) {
  try {
    const snapshot = window.localStorage.getItem(DEVICE_SAVE_PREFIX + slug);
    if (snapshot === null) return null;
    const parsed: unknown = JSON.parse(snapshot);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { data, version } = parsed as { data?: unknown; version?: unknown };
    if (typeof data !== 'string') return null;
    return { data, version: typeof version === 'number' && Number.isInteger(version) ? version : 1, snapshot };
  } catch {
    return null;
  }
}

// The save:state answer for a signed-out player.
export function deviceSaveState(slug: string): Record<string, unknown> {
  const save = readDeviceSave(slug);
  return { t: 'save:state', available: true, data: save?.data ?? null, version: save?.version ?? 0 };
}

// An empty account slot adopts the browser save; next put migrates.
export function accountSaveState(slug: string, save: { data: string | null; version: number }) {
  const device = save.data === null ? readDeviceSave(slug) : null;
  const chosen = device ?? save;
  return {
    state: { t: 'save:state', available: true, data: chosen.data, version: chosen.version },
    snapshot: device?.snapshot ?? null,
  };
}

// Preserve another tab's writes while migration is in flight.
export function retireDeviceSave(slug: string, snapshot: string): void {
  try {
    const key = DEVICE_SAVE_PREFIX + slug;
    if (window.localStorage.getItem(key) === snapshot) window.localStorage.removeItem(key);
  } catch {
    // Blocked storage must not turn a successful account write into an error.
  }
}

// Applies a put or clear and acks it like the API path.
export function writeDeviceSave(slug: string, message: DeviceWrite, reply: Reply): void {
  try {
    const key = DEVICE_SAVE_PREFIX + slug;
    if (message.t === 'save:put') {
      window.localStorage.setItem(key, JSON.stringify({ data: message.data, version: message.version }));
    } else {
      window.localStorage.removeItem(key);
    }
    reply({ t: 'save:ack', ok: true });
  } catch {
    reply({ t: 'save:ack', ok: false, error: 'device storage unavailable' });
  }
}
