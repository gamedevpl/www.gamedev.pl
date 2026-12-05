import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { holdPreview } from './play-presence.js';
import { CAPTURE_READY_BRIDGE } from './capture-readiness.js';
import { CAPTURE_SCENARIO_SCRIPT } from './generated/capture-scenario.js';
import type { CaptureScenario } from './capture-scenario.js';
import { parse } from 'parse5';
import { HOT_BUNDLE_MAX_LENGTH, playHotArtifact, type PlayHotArtifact } from './play-hot-protocol.js';

export type PreviewStatus = {
  revision: string;
  busy: boolean;
  error: string;
  stale: boolean;
  canRetry?: boolean;
  hot?: boolean;
};
export type PreviewSnapshot = { html: string; revision: string; hot?: PlayHotArtifact };
export type PreviewSource = {
  status(): Promise<PreviewStatus>;
  snapshot(): Promise<PreviewSnapshot>;
  retry?(): Promise<void>;
};

export function previewSource(url: string, signal: AbortSignal): PreviewSource {
  const parsed = new URL(url);
  if (
    parsed.protocol !== 'http:' ||
    parsed.hostname !== '127.0.0.1' ||
    !parsed.port ||
    (parsed.pathname !== '/' && !/^\/[a-f0-9]{48}\/$/.test(parsed.pathname))
  ) {
    throw new Error('Local tools require a CLI-owned loopback preview.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('Invalid preview URL.');
  void holdPreview(url, signal);
  async function read(path: string, limit: number): Promise<string> {
    const response = await fetch(`${url}${path}`, {
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    if (!response.ok || !response.body) throw new Error(`Preview unavailable (${response.status}).`);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) throw new Error('Preview response exceeds the local tools limit.');
        chunks.push(value);
      }
    } finally {
      await reader.cancel();
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  async function status(): Promise<PreviewStatus> {
    const value = JSON.parse(await read('status', 16_384)) as PreviewStatus;
    if (typeof value.revision !== 'string' || typeof value.busy !== 'boolean' || typeof value.error !== 'string') {
      throw new Error('Invalid preview status.');
    }
    if (typeof value.stale !== 'boolean') throw new Error('Restart /play to enable versioned local captures.');
    return {
      revision: value.revision,
      busy: value.busy,
      error: value.error.slice(0, 4000),
      stale: value.stale,
      canRetry: value.canRetry === true,
      ...(value.hot === true ? { hot: true } : {}),
    };
  }
  async function retry(): Promise<void> {
    if (!(await status()).canRetry) throw new Error('Restart /play to enable build retries.');
    const response = await fetch(`${url}retry`, {
      method: 'POST',
      headers: { Origin: parsed.origin },
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    if (!response.ok) throw new Error(`Build retry unavailable (${response.status}).`);
    await response.body?.cancel();
  }
  async function snapshot(): Promise<PreviewSnapshot> {
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      const before = await status();
      if (before.error && !before.busy) throw new Error(before.error);
      if (!before.busy && !before.stale && before.revision) {
        const html = await read('game', 32 * 1024 * 1024);
        const after = await status();
        if (
          !after.busy &&
          !after.stale &&
          !after.error &&
          before.revision === after.revision &&
          createHash('sha256').update(html).digest('hex') === after.revision
        ) {
          let hot: PlayHotArtifact | undefined;
          if (after.hot) {
            const value = JSON.parse(await read('hot', 3 * HOT_BUNDLE_MAX_LENGTH)) as {
              revision?: string;
              hot?: unknown;
            };
            if (value.revision !== after.revision) continue;
            if (value.hot) {
              hot = playHotArtifact.parse(value.hot);
              if (createHash('sha256').update(hot.bundle).digest('hex') !== hot.bundleHash)
                throw Error('Hot candidate hash mismatch.');
            }
          }
          return { html, revision: after.revision, ...(hot ? { hot } : {}) };
        }
      }
      await delay(250, undefined, { signal });
    }
    throw new Error('No current playable build within 45 seconds. Fix build errors and retry.');
  }
  return { status, snapshot, retry };
}

export const CAPTURE_CSP =
  "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; frame-src about:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
export function captureGameDocument(html: string, scenario?: CaptureScenario): string {
  const bridge = scenario
    ? `<script>${CAPTURE_SCENARIO_SCRIPT}\nGAMEDEV_CAPTURE_SCENARIO.start(${JSON.stringify(scenario.plan).replace(/</g, '\\u003c')}, ${JSON.stringify(scenario.mark ?? null).replace(/</g, '\\u003c')});</script>`
    : CAPTURE_READY_BRIDGE;
  const document = parse(html, { sourceCodeLocationInfo: true });
  const root = document.childNodes.find((node) => node.nodeName === 'html');
  const head = root && 'childNodes' in root ? root.childNodes.find((node) => node.nodeName === 'head') : undefined;
  const doctype = document.childNodes.find((node) => node.nodeName === '#documentType');
  const headEnd = head && 'tagName' in head ? head.sourceCodeLocation?.startTag?.endOffset : undefined;
  const offset = headEnd ?? doctype?.sourceCodeLocation?.endOffset ?? 0;
  return html.slice(0, offset) + bridge + html.slice(offset);
}
export function capturePage(html: string, gameUrl?: string): string {
  const document = gameUrl ? undefined : JSON.stringify(captureGameDocument(html)).replace(/</g, '\\u003c');
  return `<!doctype html><html data-gamedev-capture><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body,iframe{margin:0;width:100%;height:100%;border:0;overflow:hidden}</style></head><body><iframe title="Game capture" sandbox="allow-scripts allow-pointer-lock"></iframe><script>
window.__GAMEDEV_CAPTURE_READY__ = false;
const frame = document.querySelector('iframe');
addEventListener('message', event => {
  if (event.source !== frame.contentWindow || event.data?.source !== 'gdpl-capture') return;
  if (event.data.type === 'error') window.__GAMEDEV_CAPTURE_ERROR__ = String(event.data.value).slice(0, 2500);
  if (event.data.type === 'result') window.__GAMEDEV_CAPTURE_RESULT__ = event.data.value;
  if (event.data.type === 'ready' || event.data.type === 'result')
    window.__GAMEDEV_CAPTURE_READY__ = true;
});
${gameUrl ? `frame.src=${JSON.stringify(gameUrl).replace(/</g, '\\u003c')};` : `frame.srcdoc=${document};`}
</script></body></html>`;
}
