import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from 'playwright-core';
import { buildApp } from '../../api/src/platform/app.js';
import { InMemoryStore } from '../../api/src/platform/store.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../../api/src/platform/auth.js';
import { mintToken } from '../../api/src/platform/submission-token.js';
import type { GitHubClient } from '../../api/src/catalog/github-client.js';
import type { GamesStore } from '../../api/src/delivery/games-store.js';
import type { ContentChecker } from '../../api/src/platform/moderation.js';
import { DRAFT_PLAY_OPEN_PREFIX } from '@gamedevpl/contract';
import { browserPrerequisite, launchSiteBrowser } from './browser.js';

// App Play on a draft, behind a Hosting-like cookie-dropping edge.

const WEB_DIST = join(dirname(fileURLToPath(import.meta.url)), '../../web/dist');
const OWNER = 'g:e2e-owner';
const JOB_ID = 4_200_101;
const SLUG = 'e2e-draft-hop';
const SECRET = 'e2e-submission-secret';
const SESSION_SECRET = 'e2e-session-secret';

const prereq = browserPrerequisite();
const built = existsSync(join(WEB_DIST, 'index.html'));
if (!prereq.ok) console.warn(`[e2e] SKIPPED draft-play-link: ${prereq.reason}`);
if (!built) {
  // CI builds first, so a skip there would hide a missed check.
  if (process.env.CI) throw new Error(`no web build at ${WEB_DIST}; run: npm run build -w @gamedevpl/web`);
  console.warn(`[e2e] SKIPPED draft-play-link: no web build at ${WEB_DIST}`);
}

const githubClient = {
  getIssueState: async () => ({ state: 'open' as const }),
  findLinkedPR: async () => null,
  createIssueComment: async () => ({ id: 1 }),
  updateIssueBody: async () => {},
  closeIssue: async () => {},
  getGameSources: async () => null,
  getGameMedia: async () => null,
  getCatalog: async () => [],
  getProgressNotes: async () => null,
  getRefSha: async () => null,
} as unknown as GitHubClient;

const allowAll: ContentChecker = {
  async check() {
    return { allowed: true };
  },
  async checkFields() {
    return { allowed: true };
  },
};

const gamesStore = {
  getDerivedArtifact: async (slug: string, version: string, name: string) =>
    name === 'bundle.html'
      ? Buffer.from(`<!doctype html><title>${slug}</title><h1 id="draft">draft ${slug} ${version}</h1>`)
      : null,
  getManifest: async (_slug: string, version: string) => ({
    version,
    deliveryMode: 'publish',
    gate: { green: true, ranAt: '2026-12-23T00:00:00.000Z' },
  }),
} as unknown as GamesStore;

// An app shell from before play links: registers the worker, nothing else.
const OLD_SHELL = `<!doctype html><title>old</title><p id="old-shell">old</p>
<script>navigator.serviceWorker.register('/sw.js')</script>`;
const edgeState = { oldDeploy: false };

function servesOldShell(req: http.IncomingMessage): boolean {
  const path = (req.url ?? '/').split('?')[0];
  if (!edgeState.oldDeploy || req.method !== 'GET' || path.startsWith('/api/')) return false;
  return path === '/index.html' || req.headers['sec-fetch-mode'] === 'navigate';
}

// The same worker, built for a deploy without today's assets.
function oldWorker(): string {
  const source = readFileSync(join(WEB_DIST, 'sw.js'), 'utf8');
  return source.replace(
    /"revision":"[^"]*","shell":\[[^\]]*\]/,
    '"revision":"old","shell":["/index.html","/offline.html"]',
  );
}

// Forwards to the API the way Hosting does: only `__session` survives.
function startHostingEdge(target: number): Promise<http.Server> {
  const edge = http.createServer((req, res) => {
    if (edgeState.oldDeploy && req.url === '/sw.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-cache' });
      res.end(oldWorker());
      return;
    }
    if (servesOldShell(req)) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      res.end(OLD_SHELL);
      return;
    }
    const headers = { ...req.headers };
    const kept = (headers.cookie ?? '').split(/;\s*/).filter((pair) => pair.startsWith(`${SESSION_COOKIE_NAME}=`));
    if (kept.length) headers.cookie = kept.join('; ');
    else delete headers.cookie;
    const upstream = http.request(
      { host: '127.0.0.1', port: target, path: req.url, method: req.method, headers },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      },
    );
    upstream.on('error', () => res.writeHead(502).end());
    req.pipe(upstream);
  });
  return new Promise((resolve) => edge.listen(0, '127.0.0.1', () => resolve(edge)));
}

describe.skipIf(!prereq.ok || !built)('app play link for an unshared draft', () => {
  let browser: Browser;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let edge: http.Server;
  let origin: string;
  const savedEnv = { WEB_DIST_DIR: process.env.WEB_DIST_DIR, CANONICAL_HOST: process.env.CANONICAL_HOST };

  beforeAll(async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: OWNER });
    await store.createSubmission(JOB_ID, OWNER, SLUG);
    await store.setSubmissionSlug(JOB_ID, SLUG);
    await store.setSubmissionDeliveredVersion(JOB_ID, 'v1');

    process.env.WEB_DIST_DIR = WEB_DIST;
    app = await buildApp({
      store,
      sessionSecret: SESSION_SECRET,
      contentChecker: allowAll,
      // Production runs the closed beta; the play link must pass its wall.
      betaAllowedUids: OWNER,
      submissionRoutes: {
        githubToken: 'e2e',
        githubClient,
        submissionTokenSecret: SECRET,
        gamesRepo: 'gamedevpl/www.gamedev.pl-games',
        agentChannel: { gamesStore },
      },
    });
    await app.listen({ port: 0, host: '127.0.0.1' });
    edge = await startHostingEdge((app.server.address() as AddressInfo).port);
    origin = `http://127.0.0.1:${(edge.address() as AddressInfo).port}`;
    // Minted links point at the canonical host, here the edge.
    process.env.CANONICAL_HOST = origin;
    browser = await launchSiteBrowser();
  });

  afterAll(async () => {
    await browser?.close();
    await new Promise((resolve) => edge?.close(resolve));
    await app?.close();
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  async function mintLink(): Promise<string> {
    const response = await fetch(`${origin}/api/submissions/${mintToken(JOB_ID, SECRET)}/play-link`, {
      method: 'POST',
      headers: { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(OWNER, SESSION_SECRET)}` },
    });
    expect(response.status).toBe(200);
    const { url } = (await response.json()) as { url: string };
    expect(url.startsWith(`${origin}${DRAFT_PLAY_OPEN_PREFIX}${SLUG}#play=`)).toBe(true);
    return url;
  }

  async function expectDraftPlays(page: Page): Promise<void> {
    const game = page.frameLocator('iframe.game-frame').locator('#draft');
    await expect
      .poll(() => game.textContent({ timeout: 1_000 }).catch(() => null), { timeout: 20_000 })
      .toBe(`draft ${SLUG} v1`);
    expect(await page.locator('[role="alert"]').count()).toBe(0);
  }

  it('plays the draft from a fresh browser, and again after a reload', async () => {
    const url = await mintLink();
    // The app opens it in a browser without a gamedev.pl session.
    const context = await browser.newContext({ viewport: { width: 375, height: 667 } });
    const page = await context.newPage();
    const reads: number[] = [];
    page.on('response', (response) => {
      if (new URL(response.url()).pathname === `/api/games/${SLUG}`) reads.push(response.status());
    });

    await page.goto(url);
    await expectDraftPlays(page);
    // The one-time code leaves the address bar before anything else runs.
    expect(new URL(page.url()).hash).toBe('');

    await page.reload();
    await expectDraftPlays(page);
    expect(reads.length).toBeGreaterThanOrEqual(2);
    expect(reads.every((status) => status === 200)).toBe(true);
    await context.close();
  });

  it('plays from a browser whose service worker still holds the previous deploy', async () => {
    const context = await browser.newContext({ viewport: { width: 375, height: 667 } });
    const page = await context.newPage();
    edgeState.oldDeploy = true;
    try {
      await page.goto(`${origin}/`);
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
      await page.reload();
      expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    } finally {
      edgeState.oldDeploy = false;
    }
    // New deploy live; the worker still answers /embed with its old shell.
    await page.goto(`${origin}/embed/${SLUG}`);
    expect(await page.locator('#old-shell').count()).toBe(1);

    const redeems: number[] = [];
    page.on('response', (response) => {
      if (new URL(response.url()).pathname === '/api/draft-play/redeem') redeems.push(response.status());
    });
    await page.goto(await mintLink());
    await expectDraftPlays(page);
    expect(redeems).toEqual([200]);
    await page.reload();
    await expectDraftPlays(page);
    await context.close();
  });

  it('opens nothing for a second browser holding the same, already used link', async () => {
    const url = await mintLink();
    const first = await browser.newContext();
    await (await first.newPage()).goto(url);
    await expectDraftPlays(first.pages()[0]);

    const second = await browser.newContext({ viewport: { width: 375, height: 667 } });
    const page = await second.newPage();
    await page.goto(url);
    await expect.poll(() => page.locator('[role="alert"]').count(), { timeout: 20_000 }).toBe(1);
    expect(await page.locator('iframe.game-frame').count()).toBe(0);

    // iPhone SE width: the button keeps its label inside, padded.
    const cta = page.locator('.embed-player__cta');
    const room = await cta.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(element);
      const text = range.getBoundingClientRect();
      const card = element.parentElement!.getBoundingClientRect();
      return {
        overflow: element.scrollWidth - element.clientWidth,
        left: text.left - box.left,
        right: box.right - text.right,
        insideCard: box.left >= card.left && box.right <= card.right,
      };
    });
    expect(room.overflow).toBeLessThanOrEqual(0);
    expect(room.left).toBeGreaterThanOrEqual(8);
    expect(room.right).toBeGreaterThanOrEqual(8);
    expect(room.insideCard).toBe(true);
    await first.close();
    await second.close();
  });
});
