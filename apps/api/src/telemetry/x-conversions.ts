import { createHash, createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';

// Store clicks from X ads; docs/game-landings.md, Ad conversions.

const API = 'https://ads-api.x.com/12/measurement/conversions/';
export const TWCLID = /^[A-Za-z0-9_-]{1,256}$/;

const configSchema = z
  .object({
    consumerKey: z.string().min(1),
    consumerSecret: z.string().min(1),
    accessToken: z.string().min(1),
    accessSecret: z.string().min(1),
    pixelId: z.string().regex(/^[A-Za-z0-9]+$/),
    events: z.record(z.string(), z.string().regex(/^[A-Za-z0-9-]+$/)),
  })
  .strict();
export type XConversionsConfig = z.infer<typeof configSchema>;

export interface XConversions {
  storeClick(slug: string, twclid: string, viewId: string, at: number): Promise<boolean>;
}

const encode = (value: string) =>
  encodeURIComponent(value).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

// OAuth 1.0a HMAC-SHA1; JSON bodies are not signed.
export function oauthHeader(
  config: Pick<XConversionsConfig, 'consumerKey' | 'consumerSecret' | 'accessToken' | 'accessSecret'>,
  method: string,
  url: string,
  nonce: string,
  timestamp: number,
): string {
  const params: Record<string, string> = {
    oauth_consumer_key: config.consumerKey,
    oauth_nonce: nonce,
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(timestamp),
    oauth_token: config.accessToken,
    oauth_version: '1.0',
  };
  const target = new URL(url);
  const all: Array<[string, string]> = [...Object.entries(params), ...target.searchParams.entries()];
  const normalized = all
    .map(([k, v]) => [encode(k), encode(v)] as const)
    .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : 1) : a < b ? -1 : 1))
    .map(([k, v]) => k + '=' + v)
    .join('&');
  const base = [method.toUpperCase(), encode(target.origin + target.pathname), encode(normalized)].join('&');
  const key = encode(config.consumerSecret) + '&' + encode(config.accessSecret);
  params.oauth_signature = createHmac('sha1', key).update(base).digest('base64');
  return (
    'OAuth ' +
    Object.entries(params)
      .map(([k, v]) => `${encode(k)}="${encode(v)}"`)
      .join(', ')
  );
}

export function parseXConversionsConfig(raw: string | undefined): XConversionsConfig | null {
  if (!raw) return null;
  try {
    const parsed = configSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function xConversions(
  config: XConversionsConfig | null,
  send: typeof fetch = fetch,
  onError: (error: unknown) => void = () => {},
): XConversions | null {
  if (!config) return null;
  return {
    async storeClick(slug, twclid, viewId, at) {
      const eventId = config.events[slug];
      if (!eventId || !TWCLID.test(twclid)) return false;
      const url = API + encodeURIComponent(config.pixelId);
      const body = JSON.stringify({
        conversions: [
          {
            conversion_time: new Date(at).toISOString(),
            event_id: eventId,
            identifiers: [{ twclid }],
            // One conversion per landing view.
            conversion_id: createHash('sha256')
              .update(slug + ':' + viewId)
              .digest('hex')
              .slice(0, 32),
          },
        ],
      });
      try {
        const response = await send(url, {
          method: 'POST',
          headers: {
            authorization: oauthHeader(config, 'POST', url, randomBytes(16).toString('hex'), Math.floor(at / 1000)),
            'content-type': 'application/json',
          },
          body,
          signal: AbortSignal.timeout(3000),
        });
        if (!response.ok) onError(new Error('x conversions ' + response.status));
        return response.ok;
      } catch (error) {
        onError(error);
        return false;
      }
    },
  };
}
