import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { APIRequestContext, Browser, Page, Route } from 'playwright-core';
import {
  BASE_URL,
  collectProblems,
  describeProblems,
  e2ePrerequisites,
  launchSiteBrowser,
  signedInApiContext,
  signedInContext,
  visit,
} from './browser.js';

/**
 * Real Studio shell with fixture games and status responses.
 * Covers each responsive layout band: overflowing thread, pinned composer,
 * bottom banners, project rail/drawer, Manage mode, and Code header.
 */
const prereq = e2ePrerequisites();
if (!prereq.ok) {
  console.warn(`[e2e] SKIPPED studio shell: ${prereq.reason}`);
}

const BOTTOM_BARS = ['app-update', 'install-prompt'];

const VIEWPORTS = [
  { label: 'phone', width: 390, height: 844 },
  { label: 'narrow tablet', width: 780, height: 900 },
  { label: 'wide tablet', width: 850, height: 900 },
  { label: 'desktop', width: 1440, height: 900 },
] as const;

const FIXTURE_TOKEN = 'e2e-studio-shell-token';
const FIXTURE_SLUG = 'e2e-studio-shell';
const FOCUS_SHELF_SIZE = 51;

async function fulfillJson(route: Route, body: unknown) {
  await route.fulfill({ json: body });
}

function fixtureGames() {
  return Array.from({ length: FOCUS_SHELF_SIZE }, (_, i) => ({
    token: i === 0 ? FIXTURE_TOKEN : `${FIXTURE_TOKEN}-${i}`,
    title: i === 0 ? 'E2E Studio Shell Fixture' : `E2E Studio Shell Fixture ${i + 1}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    lastKnownStatus: 'published' as const,
    slug: i === 0 ? FIXTURE_SLUG : `${FIXTURE_SLUG}-${i}`,
    publishedAt: '2026-01-02T00:00:00.000Z',
    editable: i === 0,
    codeSurface: i === 0,
  }));
}

async function stubEditorData(page: Page) {
  await page.route(`**/api/me/games/${FIXTURE_SLUG}/editor**`, async (route) => {
    if (route.request().method() === 'GET') {
      await fulfillJson(route, {
        version: '1',
        definition: {
          version: 1,
          params: {
            speed: { type: 'int', min: 1, max: 20, default: 8, label: { en: 'Speed', pl: 'Prędkość' } },
            gravity: { type: 'int', min: 1, max: 10, default: 5, label: { en: 'Gravity', pl: 'Grawitacja' } },
          },
          content: {},
        },
        content: { params: { speed: 8, gravity: 5 } },
        draft: null,
      });
      return;
    }
    await fulfillJson(route, { revision: 2, updatedAt: '2026-01-02T00:01:00.000Z' });
  });
}

// Code surface sources route, stubbed read-only (#862).
async function stubCodeSurfaceData(page: Page) {
  await page.route(`**/api/me/studio/games/${FIXTURE_SLUG}/sources**`, async (route) => {
    const request = route.request();
    if (request.method() !== 'GET') {
      await route.fulfill({ status: 405, contentType: 'application/json', body: '{"error":"method not allowed"}' });
      return;
    }
    const path = new URL(request.url()).pathname.replace(/\/$/, '');
    if (path.endsWith('/sources/kit-declaration')) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not found"}' });
      return;
    }
    if (path.endsWith('/sources')) {
      await fulfillJson(route, {
        slug: FIXTURE_SLUG,
        version: '1',
        files: [{ path: 'game.ts', content: "import { startGame } from './game/runtime.ts';\n\nstartGame();\n" }],
        deleted: [],
        readOnly: true,
        reason: 'agent_round',
        staged: { totalBytes: 0, maxBytes: 200_000, maxFiles: 50, updatedAt: null },
      });
      return;
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not found"}' });
  });
}

async function stubStudioThreadData(page: Page) {
  await page.route('**/api/me/studio**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/\/$/, '');
    if (path.endsWith('/api/me/studio/health')) {
      await fulfillJson(route, { days: [], truncated: false, games: [] });
      return;
    }
    if (path.endsWith('/api/me/studio/scorecards')) {
      await fulfillJson(route, { scorecards: [] });
      return;
    }
    if (path.endsWith('/api/me/studio')) {
      await fulfillJson(route, { games: fixtureGames(), totalGames: 60, truncated: true });
      return;
    }
    await route.continue();
  });

  await page.route(`**/api/submissions/${FIXTURE_TOKEN}**`, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.fulfill({ status: 405, contentType: 'application/json', body: '{"error":"method not allowed"}' });
      return;
    }
    const path = new URL(route.request().url()).pathname.replace(/\/$/, '');
    if (path.endsWith(`/api/submissions/${FIXTURE_TOKEN}`)) {
      await fulfillJson(route, { status: 'needs_changes', slug: FIXTURE_SLUG });
      return;
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not found"}' });
  });

  await page.route(`**/api/games/${FIXTURE_SLUG}`, async (route) => {
    await fulfillJson(route, { slug: FIXTURE_SLUG, title: 'E2E Studio Shell Fixture', html: '<p>fixture</p>' });
  });

  await page.route('**/sw.js', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
}

describe.skipIf(!prereq.ok)('the studio shell across viewports', () => {
  let browser: Browser;
  let api: APIRequestContext;
  let page: Page;

  beforeAll(async () => {
    api = await signedInApiContext();
    browser = await launchSiteBrowser();
    const context = await signedInContext(browser, api);
    page = await context.newPage();
    await stubStudioThreadData(page);
    await stubCodeSurfaceData(page);
    await stubEditorData(page);
  });

  afterAll(async () => {
    await browser?.close();
    await api?.dispose();
  });

  async function coverageBy(bar: string): Promise<{ overlapsComposer: boolean; sendIsHittable: boolean }> {
    return page.evaluate((className) => {
      const app = document.querySelector('.app');
      const injected = document.createElement('div');
      injected.className = className;
      injected.dataset.e2eInjected = 'true';
      injected.innerHTML = '<span>A new version is ready.</span><button type="button">Reload</button>';
      app?.appendChild(injected);

      return new Promise<{ overlapsComposer: boolean; sendIsHittable: boolean }>((resolve) => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const composer = document.querySelector('.status-composer.is-compact')?.getBoundingClientRect();
            const send = document.querySelector('.status-composer-send');
            const barRect = injected.getBoundingClientRect();

            let overlapsComposer = false;
            let sendIsHittable = false;

            if (composer) {
              overlapsComposer = barRect.top < composer.bottom && barRect.bottom > composer.top;
            }
            if (send) {
              const box = send.getBoundingClientRect();
              const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
              sendIsHittable = hit === send || send.contains(hit);
            }

            injected.remove();
            resolve({ overlapsComposer, sendIsHittable });
          }),
        );
      });
    }, bar);
  }

  for (const viewport of VIEWPORTS) {
    it(`keeps the conversation reachable and the composer clear on a ${viewport.label}`, async () => {
      const watcher = collectProblems(page);

      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await visit(page, '/studio', 4_000);

      try {
        await page.waitForSelector('[data-testid="studio-shell"]', { state: 'visible', timeout: 15_000 });
        await page.waitForSelector('.status-composer.is-compact', { state: 'visible', timeout: 15_000 });
      } catch {
        expect.fail('studio shell fixture did not open a thread with a composer');
      }

      const shell = await page.evaluate(() => {
        const scroller = document.querySelector('.studio-thread-scroll');
        const pad = document.querySelector('.studio-thread-scroll-pad');
        const body = document.querySelector('.studio-thread-scroll-body');
        const main = document.querySelector('.studio-main');
        const side = document.querySelector('.studio-side-panel');
        const composer = document.querySelector('.status-composer.is-compact');
        const mobileTabs = document.querySelector('.studio-mobile-tabs');
        const rail = document.querySelector('[data-testid="studio-project-rail"]');
        let padHeight = 0;
        let scrollerClientHeight = 0;
        let slackWithTurn = 0;
        let defaultLastTurnTopRatio = 1;
        let defaultScrollRemaining = 0;
        if (scroller && pad) {
          padHeight = pad.getBoundingClientRect().height;
          scrollerClientHeight = scroller.clientHeight;
          const turn = document.createElement('div');
          turn.dataset.e2eInjected = 'true';
          const turnHeight = Math.min(200, Math.max(1, Math.floor(scrollerClientHeight * 0.3) || 1));
          turn.style.cssText = `height:${turnHeight}px;flex:none;`;
          const mount = body ?? pad.parentElement;
          if (mount && body) body.appendChild(turn);
          else pad.before(turn);
          slackWithTurn = scroller.scrollHeight - scroller.clientHeight;
          const contentEnd = Math.max(0, scroller.scrollHeight - scroller.clientHeight - padHeight);
          scroller.scrollTop = contentEnd;
          const scrollerRect = scroller.getBoundingClientRect();
          const turnRect = turn.getBoundingClientRect();
          defaultLastTurnTopRatio =
            scrollerClientHeight > 0 ? (turnRect.top - scrollerRect.top) / scrollerClientHeight : 1;
          defaultScrollRemaining = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
          turn.remove();
        }
        const composerRect = composer?.getBoundingClientRect();
        const mobileTabsRect = mobileTabs?.getBoundingClientRect();
        return {
          pageScroll: document.documentElement.scrollHeight - document.documentElement.clientHeight,
          scrollerOverflowY: scroller ? getComputedStyle(scroller).overflowY : null,
          hasScrollPad: Boolean(pad),
          hasScrollBody: Boolean(body),
          padHeight,
          scrollerClientHeight,
          slackWithTurn,
          defaultLastTurnTopRatio,
          defaultScrollRemaining,
          sideHeight: side?.getBoundingClientRect().height ?? 0,
          mainWidth: main?.getBoundingClientRect().width ?? 0,
          composerBottom: composerRect?.bottom ?? 9999,
          mobileTabsTop: mobileTabsRect && mobileTabsRect.height > 0 ? mobileTabsRect.top : window.innerHeight,
          railVisible: Boolean(rail && getComputedStyle(rail).display !== 'none'),
        };
      });

      expect(shell.sideHeight, 'assistant panel needs real height').toBeGreaterThan(120);
      expect(shell.scrollerClientHeight, 'transcript scrollport needs measurable height').toBeGreaterThan(80);
      expect(shell.pageScroll, 'studio shell should own the window').toBeLessThanOrEqual(2);
      expect(shell.scrollerOverflowY, 'transcript needs its own scroller').toMatch(/^(auto|scroll)$/);
      expect(shell.hasScrollPad, 'transcript needs a bottom pad').toBe(true);
      expect(shell.hasScrollBody, 'transcript body anchors short threads').toBe(true);
      expect(shell.padHeight, 'bottom pad needs real height').toBeGreaterThan(80);
      expect(shell.padHeight, 'bottom pad should clear half the scrollport').toBeGreaterThan(
        shell.scrollerClientHeight * 0.5,
      );
      expect(shell.slackWithTurn, 'thread must scroll with a turn above the pad').toBeGreaterThan(80);
      expect(shell.defaultLastTurnTopRatio, 'default stick keeps last turn low').toBeGreaterThan(0.4);
      expect(shell.defaultScrollRemaining, 'default stick keeps runway below fold').toBeGreaterThan(
        shell.padHeight * 0.5,
      );
      expect(shell.composerBottom, `composer clips below viewport/tabs at ${viewport.width}px`).toBeLessThanOrEqual(
        shell.mobileTabsTop + 1,
      );

      if (viewport.width >= 801) {
        expect(shell.railVisible, `project rail should be visible at ${viewport.width}px`).toBe(true);
        expect(shell.mainWidth, `workspace should fill beside project rail at ${viewport.width}px`).toBeGreaterThan(
          viewport.width - 260,
        );
      }

      for (const bar of BOTTOM_BARS) {
        const { overlapsComposer, sendIsHittable } = await coverageBy(bar);
        expect(overlapsComposer, `.${bar} covers the composer at ${viewport.width}px`).toBe(false);
        expect(sendIsHittable, `.${bar} covers the send button at ${viewport.width}px`).toBe(true);
      }

      if (viewport.width <= 800) {
        const tabHeights = await page.evaluate(() =>
          Array.from(document.querySelectorAll('.studio-mobile-tab')).map((el) => el.getBoundingClientRect().height),
        );
        expect(tabHeights.length, 'mobile bottom tabs should render').toBe(3);
        for (const height of tabHeights) {
          expect(height, `mobile tab is only ${height}px tall at ${viewport.width}px`).toBeGreaterThanOrEqual(44);
        }
        await page.locator('[data-testid="studio-drawer-open"]').click();
        await page.locator('[data-testid="studio-mobile-drawer"]').waitFor({ state: 'visible' });
      }

      const list = page.locator('.studio-shelf-list');
      await list.waitFor({ state: 'visible' });
      const pageOverflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      expect(pageOverflow, 'long shelf must keep page within viewport').toBeLessThanOrEqual(2);
      const scrollHost = viewport.width <= 800 ? page.locator('.studio-drawer-body') : list;
      await scrollHost.hover();
      const scrollHeight = await scrollHost.evaluate((el) => el.scrollHeight);
      await page.mouse.wheel(0, scrollHeight);
      await expect
        .poll(() =>
          page.evaluate((compact) => {
            const target = document.querySelector(compact ? '.studio-drawer-body' : '.studio-shelf-list');
            const railEl = document.querySelector('[data-testid="studio-project-rail"]');
            return Math.max(target?.scrollTop ?? 0, railEl?.scrollTop ?? 0);
          }, viewport.width <= 800),
        )
        .toBeGreaterThan(0);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);

      if (viewport.width <= 800) {
        await page.keyboard.press('Escape');
        await page.locator('[data-testid="studio-mobile-drawer"]').waitFor({ state: 'hidden' });
      }

      expect(describeProblems(watcher.drain())).toBe('');
    });
  }

  for (const viewport of VIEWPORTS) {
    it(`claims the window while the shelf loads on a ${viewport.label}`, async () => {
      const watcher = collectProblems(page);

      let releaseShelf!: () => void;
      const shelfHeld = new Promise<void>((resolve) => {
        releaseShelf = resolve;
      });
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        releaseShelf();
      };

      const holdShelf: Parameters<Page['route']>[1] = async (route) => {
        const path = new URL(route.request().url()).pathname.replace(/\/$/, '');
        if (path.endsWith('/api/me/studio/health')) {
          await fulfillJson(route, { days: [], truncated: false, games: [] });
          return;
        }
        if (path.endsWith('/api/me/studio/scorecards')) {
          await fulfillJson(route, { scorecards: [] });
          return;
        }
        if (path.endsWith('/api/me/studio')) {
          await shelfHeld;
          await fulfillJson(route, {
            games: [
              {
                token: FIXTURE_TOKEN,
                title: 'E2E Studio Shell Fixture',
                createdAt: '2026-01-01T00:00:00.000Z',
                lastKnownStatus: 'published',
                slug: FIXTURE_SLUG,
                publishedAt: '2026-01-02T00:00:00.000Z',
              },
            ],
          });
          return;
        }
        await route.fallback();
      };

      await page.route('**/api/me/studio**', holdShelf);
      try {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.goto(`${BASE_URL}/studio`, { waitUntil: 'domcontentloaded' });
        try {
          await page.waitForSelector('.studio-shell-pending', { state: 'attached', timeout: 15_000 });
        } catch {
          expect.fail('studio shell did not mount .studio-shell-pending while shelf was held');
        }

        const pending = await page.evaluate(() => {
          const footer = document.querySelector('.site-footer');
          const siteHeader = document.querySelector('.app-header');
          const app = document.querySelector('.app');
          return {
            footerDisplay: footer ? getComputedStyle(footer).display : null,
            siteHeaderDisplay: siteHeader ? getComputedStyle(siteHeader).display : null,
            appOverflow: app ? getComputedStyle(app).overflow : null,
            pageScroll: document.documentElement.scrollHeight - document.documentElement.clientHeight,
            gameOpen: Boolean(document.querySelector('.studio-build-layout')),
          };
        });

        expect(pending.gameOpen, 'game must not open while shelf is held').toBe(false);
        expect(pending.footerDisplay, 'marketing footer must stay hidden').toBe('none');
        expect(pending.siteHeaderDisplay, 'site header must stay hidden').toBe('none');
        expect(pending.appOverflow, 'pending shell must lock page scroll').toBe('hidden');
        expect(pending.pageScroll, 'pending shell should own window').toBeLessThanOrEqual(2);

        for (const bar of BOTTOM_BARS) {
          const position = await page.evaluate((className) => {
            const app = document.querySelector('.app');
            const injected = document.createElement('div');
            injected.className = className;
            injected.dataset.e2eInjected = 'true';
            app?.appendChild(injected);
            const computed = getComputedStyle(injected).position;
            injected.remove();
            return computed;
          }, bar);
          expect(position, `.${bar} should join column while pending`).toBe('static');
        }

        release();
        try {
          await page.waitForSelector('.studio-build-layout', { state: 'attached', timeout: 15_000 });
        } catch {
          expect.fail('releasing the shelf did not open a game');
        }
        expect(await page.locator('.studio-shell-pending').count(), 'pending marker must clear').toBe(0);

        expect(describeProblems(watcher.drain())).toBe('');
      } finally {
        release();
        await page.unroute('**/api/me/studio**', holdShelf);
      }
    });
  }

  it('keeps chat reachable beside the desktop rail and switches modes on compact landscape', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await visit(page, '/studio', 4_000);
    const composer = page.locator('.studio-side-panel textarea').first();
    await composer.waitFor({ state: 'visible' });
    await page.locator('[data-testid="studio-project-rail"]').waitFor({ state: 'visible' });
    await composer.fill('Draft beside project rail');

    await page.setViewportSize({ width: 900, height: 420 });
    const composerBox = await page.locator('.status-composer.is-compact').boundingBox();
    expect(composerBox).not.toBeNull();
    expect(composerBox!.y + composerBox!.height).toBeLessThanOrEqual(420);

    await page.locator('[data-testid="studio-mobile-tab-manage"]').click();
    await page.locator('[data-testid="studio-manage-panel"]').waitFor({ state: 'visible' });
    await page.locator('[data-testid="studio-mobile-tab-build"]').click();
    await composer.waitFor({ state: 'visible' });
  });

  it('keeps Edit sliders visible and interactive beside the game on a landscape phone', async () => {
    const watcher = collectProblems(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await visit(page, '/studio', 4_000);
    await page.locator('[data-testid="studio-mobile-tab-edit"]').click();
    await page.waitForSelector('.editor-panel input[type="range"]', { state: 'visible', timeout: 15_000 });

    const layout = await page.evaluate(() => {
      const stage = document.querySelector('.studio-stage-pane')?.getBoundingClientRect();
      const right = document.querySelector('.studio-edit-right')?.getBoundingClientRect();
      const tabs = document.querySelector('.studio-mobile-tabs')?.getBoundingClientRect();
      const slider = document.querySelector<HTMLInputElement>('.editor-panel input[type="range"]');
      const field = slider?.closest('.editor-tuning-row') ?? slider?.closest('label');
      const sliderRect = slider?.getBoundingClientRect();
      const fieldRect = field?.getBoundingClientRect();
      let hittable = false;
      if (slider && sliderRect) {
        const hit = document.elementFromPoint(
          sliderRect.left + sliderRect.width / 2,
          sliderRect.top + sliderRect.height / 2,
        );
        hittable = hit === slider || slider.contains(hit);
      }
      return {
        sideBySide: Boolean(stage && right && right.left >= stage.right - 2),
        fieldVisible: Boolean(
          fieldRect && right && tabs && fieldRect.top >= right.top - 1 && fieldRect.bottom <= tabs.top + 1,
        ),
        hittable,
      };
    });

    expect(layout.sideBySide, 'stage and editor must sit side-by-side at 844x390').toBe(true);
    expect(layout.fieldVisible, 'at least one full slider with label must fit above bottom tabs').toBe(true);
    expect(layout.hittable, 'slider must not be covered by the editor toolbar').toBe(true);

    const slider = page.locator('.editor-panel input[type="range"]').first();
    await slider.fill('14');
    expect(await slider.inputValue()).toBe('14');
    expect(describeProblems(watcher.drain())).toBe('');
  });

  const CODE_HEADER_VIEWPORTS = [
    { label: 'phone', width: 390, height: 844 },
    { label: 'wide tablet', width: 850, height: 900 },
    { label: 'desktop', width: 1440, height: 900 },
  ] as const;

  for (const viewport of CODE_HEADER_VIEWPORTS) {
    it(`keeps the Code header on-screen without overflow on a ${viewport.label}`, async () => {
      const watcher = collectProblems(page);

      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await visit(page, '/studio', 4_000);
      await page.waitForSelector('.status-composer.is-compact', { state: 'visible', timeout: 15_000 });

      const compact = viewport.width <= 800 || viewport.height <= 500;
      const editBtn = page.locator(
        compact ? '[data-testid="studio-mobile-tab-edit"]' : '[data-testid="studio-mode-edit"]',
      );
      await editBtn.waitFor({ state: 'visible', timeout: 15_000 });
      await editBtn.click();

      const codeTab = page.locator('[data-testid="studio-subtab-code"]');
      await codeTab.waitFor({ state: 'visible', timeout: 15_000 });
      await codeTab.click();

      await page.waitForSelector('.code-surface-readonly-banner', { state: 'visible', timeout: 15_000 });

      const geometry = await page.evaluate(() => {
        const head = document.querySelector('.code-surface-head');
        const actions = document.querySelector('.code-surface-actions-trigger');
        if (!head || !actions) return null;
        const headRect = head.getBoundingClientRect();
        const actionsRect = actions.getBoundingClientRect();
        return {
          headScrollWidth: head.scrollWidth,
          headClientWidth: head.clientWidth,
          pageScrollWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
          actionsRight: actionsRect.right,
          headRight: headRect.right,
        };
      });

      if (!geometry) {
        expect.fail('Code header or actions trigger did not mount');
        return;
      }

      expect(geometry.headScrollWidth, `code-surface-head overflows at ${viewport.width}px`).toBeLessThanOrEqual(
        geometry.headClientWidth + 1,
      );
      expect(geometry.pageScrollWidth, `page scrolls horizontally at ${viewport.width}px`).toBeLessThanOrEqual(
        geometry.viewportWidth + 1,
      );
      expect(geometry.actionsRight, `actions trigger overflows head at ${viewport.width}px`).toBeLessThanOrEqual(
        geometry.headRight + 1,
      );

      expect(describeProblems(watcher.drain())).toBe('');
    });
  }
});
