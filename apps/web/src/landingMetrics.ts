import {
  LANDING_TAG,
  LANDING_DEPTHS,
  type LandingDepth,
  type LandingSignal,
  type LandingTags,
} from '@gamedevpl/contract';
import { utmFields } from './visitTelemetry.js';

const SESSION_GAP = 30 * 60 * 1000;
const api = import.meta.env.VITE_API_BASE_URL ?? '';

// Only the last opening time per game stays in the tab.
function startsVisit(slug: string) {
  const key = 'gdpl:landing:last:' + slug;
  const now = Date.now();
  try {
    const previous = Number(sessionStorage.getItem(key));
    sessionStorage.setItem(key, String(now));
    return !previous || previous > now || now - previous >= SESSION_GAP;
  } catch {
    return true;
  }
}

// X's ad click id, sent only with store clicks.
function adClick(): { twclid?: string } {
  const twclid = new URLSearchParams(window.location.search).get('twclid');
  return twclid && /^[A-Za-z0-9_-]{1,256}$/.test(twclid) ? { twclid } : {};
}

export function landingMetrics(slug: string, ticket: string) {
  let opened = false;
  let opening = false;
  let tags: LandingTags | null = {};
  const seen = new Set<LandingSignal>();
  const pending = new Set<LandingSignal>();
  let timer: number | undefined;
  function flush() {
    window.clearTimeout(timer);
    timer = undefined;
    if (!opened || !pending.size) return;
    // An immediate click can reach the server before the opening request.
    if (opening) {
      pending.add('views');
      if (seen.has('visits')) pending.add('visits');
    }
    const signals = [...pending];
    if (signals.includes('views')) opening = true;
    pending.clear();
    try {
      void fetch(api + '/api/telemetry/landing', {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
        referrerPolicy: 'origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug, ticket, signals, tags, ...(signals.includes('stores') ? adClick() : {}) }),
      })
        .then((response) => {
          if (response.ok && signals.includes('views')) opening = false;
        })
        .catch(() => {});
    } catch {
      // Best effort, including during page teardown.
    }
  }
  function mark(signal: LandingSignal) {
    if (!opened || seen.has(signal)) return;
    if (document.hidden && signal.startsWith('scroll')) return;
    seen.add(signal);
    pending.add(signal);
    timer ??= window.setTimeout(flush, 1500);
  }
  function visibility() {
    if (document.hidden) {
      flush();
      return;
    }
    if (opened || navigator.webdriver || !ticket) return;
    opened = true;
    const params = new URLSearchParams(window.location.search);
    const invalid = ['utm_source', 'utm_medium', 'utm_campaign'].some(
      (key) =>
        params.getAll(key).length > 1 || (params.has(key) && !LANDING_TAG.test(params.get(key)!.trim().toLowerCase())),
    );
    tags = invalid ? null : utmFields(window.location.search);
    mark('views');
    if (startsVisit(slug)) mark('visits');
    flush();
  }
  function show() {
    visibility();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }
  function scroll(depth: LandingDepth) {
    for (const step of LANDING_DEPTHS) if (step <= depth) mark(`scroll${step}`);
  }
  return { show, scroll, mark };
}

export type LandingMetrics = ReturnType<typeof landingMetrics>;
