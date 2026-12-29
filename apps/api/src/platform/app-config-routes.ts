import type { FastifyInstance } from 'fastify';
import type { CreationLimits, Store } from './store.js';

// What the native app may play in its web view, per platform.
export interface AppPlayLanes {
  published: boolean;
  drafts: boolean;
}

export interface AppConfigResponse {
  play: { ios: AppPlayLanes; android: AppPlayLanes };
}

export const APP_CONFIG_PATH = '/api/app/config';

// Same answer for everyone, so any cache may hold it a minute.
export const APP_CONFIG_CACHE_CONTROL = 'public, max-age=60';

const DEFAULT_TTL_MS = 30_000;

export interface AppConfigRoutesOptions {
  store: Pick<Store, 'getCreationLimits'>;
  now?: () => number;
  ttlMs?: number;
}

export function appConfigFromLimits(limits: CreationLimits | null): AppConfigResponse {
  return {
    play: {
      ios: {
        published: limits?.appPlayPublishedIosPaused !== true,
        drafts: limits?.appPlayDraftsIosPaused !== true,
      },
      android: {
        published: limits?.appPlayPublishedAndroidPaused !== true,
        drafts: limits?.appPlayDraftsAndroidPaused !== true,
      },
    },
  };
}

export function isAppConfigRequest(url: string): boolean {
  return url === APP_CONFIG_PATH || url.startsWith(`${APP_CONFIG_PATH}?`);
}

export function registerAppConfigRoutes(app: FastifyInstance, options: AppConfigRoutesOptions): void {
  const { store } = options;
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  let cache: { value: AppConfigResponse; expiresAt: number } | null = null;
  // A failed read waits a TTL, bounding outage load.
  let retryAt = 0;

  // Unknown is not all-on; the app keeps its build setting.
  async function read(): Promise<AppConfigResponse | null> {
    const at = now();
    if (cache && cache.expiresAt > at) return cache.value;
    if (retryAt > at) return cache?.value ?? null;
    try {
      const value = appConfigFromLimits(await store.getCreationLimits());
      cache = { value, expiresAt: now() + ttlMs };
      retryAt = 0;
      return value;
    } catch (error) {
      retryAt = now() + ttlMs;
      if (cache) {
        app.log.warn({ err: error }, 'app config unreadable; using the last known values');
        return cache.value;
      }
      app.log.warn({ err: error }, 'app config unreadable and never read');
      return null;
    }
  }

  app.get(APP_CONFIG_PATH, { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (_request, reply) => {
    const value = await read();
    if (!value) {
      return reply.status(503).header('cache-control', 'no-store').send({ error: 'app config unavailable' });
    }
    return reply.header('cache-control', APP_CONFIG_CACHE_CONTROL).send(value);
  });
}
