import { utmFields } from './visitTelemetry.js';

// Play Console attributes installs by the `referrer` query.
export function storeHandoffHref(url: string, search: string): string {
  const fields = utmFields(search);
  if (!fields.utmSource && !fields.utmMedium && !fields.utmCampaign) return url;
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return url;
  }
  if (target.hostname !== 'play.google.com' || target.searchParams.has('referrer')) return url;
  const referrer = new URLSearchParams();
  if (fields.utmSource) referrer.set('utm_source', fields.utmSource);
  if (fields.utmMedium) referrer.set('utm_medium', fields.utmMedium);
  if (fields.utmCampaign) referrer.set('utm_campaign', fields.utmCampaign);
  target.searchParams.set('referrer', referrer.toString());
  return target.href;
}

// Campaign tags only, so a landing can adapt to ad traffic.
export function landingVisitMessage(search: string) {
  const tags = utmFields(search);
  return Object.keys(tags).length ? { type: 'visit' as const, ...tags } : null;
}
