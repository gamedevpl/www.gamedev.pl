import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { APIRequestContext, Browser, Page } from 'playwright-core';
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
import {
  FIXTURE_SLUG,
  FIXTURE_TOKEN,
  fulfillJson,
  stubCodeSurfaceData,
  stubEditorData,
  stubStudioThreadData,
} from './studio-shell-fixtures.js';

/**
 * Real Studio shell with fixture games and status responses.
 * Covers each responsive layout band: overflowing thread, pinned composer,
 * bottom banners, project rail, game library, Manage mode, and Code header.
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

describe.skipIf(!prereq.ok)('the studio shell across viewports', () => {
  let browser: Browser;
  let api: APIRequestContext;
  let page: Page;

  beforeAll(async () => {
    api = await signedInApiContext();
    browser = await launchSiteBrowser();
    const context = await signedInContext(browser, api);
    page = await context.newPage();
    await page.route('**/api/catalog', (route) => fulfillJson(route, []));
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
      await visit(page, `/studio/${FIXTURE_SLUG}`, 4_000);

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
        let defaultLastTurnEndRatio = 0;
        let defaultScrollRemaining = 0;
        if (scroller && pad) {
          padHeight = pad.getBoundingClientRect().height;
          scrollerClientHeight = scroller.clientHeight;
          const turn = document.createElement('div');
          turn.dataset.e2eInjected = 'true';
          // A long talk: more than the pane holds.
          const turnHeight = Math.max(1, scrollerClientHeight * 1.5);
          turn.style.cssText = `height:${turnHeight}px;flex:none;`;
          const mount = body ?? pad.parentElement;
          if (mount && body) body.appendChild(turn);
          else pad.before(turn);
          slackWithTurn = scroller.scrollHeight - scroller.clientHeight;
          const contentEnd = Math.max(0, scroller.scrollHeight - scroller.clientHeight - padHeight);
          scroller.scrollTop = contentEnd;
          const scrollerRect = scroller.getBoundingClientRect();
          const turnRect = turn.getBoundingClientRect();
          defaultLastTurnEndRatio =
            scrollerClientHeight > 0 ? (turnRect.bottom - scrollerRect.top) / scrollerClientHeight : 0;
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
          defaultLastTurnEndRatio,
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
      expect(shell.defaultLastTurnEndRatio, 'default stick keeps the newest words above the box').toBeGreaterThan(0.6);
      expect(shell.defaultLastTurnEndRatio, 'default stick keeps the newest words on screen').toBeLessThanOrEqual(1.05);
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
        expect(tabHeights.length, 'mobile bottom tabs should render').toBe(4);
        for (const height of tabHeights) {
          expect(height, `mobile tab is only ${height}px tall at ${viewport.width}px`).toBeGreaterThanOrEqual(44);
        }
        await page.locator('[data-testid="studio-back"]').waitFor({ state: 'visible' });
      } else {
        expect(await page.locator('[data-testid="studio-rail-game"]').count(), 'the rail stays short').toBe(5);
        const rail = await page.locator('[data-testid="studio-project-rail"]').boundingBox();
        const account = await page.locator('.studio-rail [data-testid="avatar-menu-trigger"]').boundingBox();
        expect(account!.y + account!.height, 'the account button stays on screen').toBeLessThanOrEqual(viewport.height);
        expect(rail!.width, 'the rail leaves the width to the game').toBeLessThanOrEqual(80);
      }

      expect(describeProblems(watcher.drain())).toBe('');
    });
  }

  for (const viewport of [...VIEWPORTS, { label: 'landscape phone', width: 844, height: 390 }]) {
    it(`reaches the last of many games in the library on a ${viewport.label}`, async () => {
      const watcher = collectProblems(page);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await visit(page, '/studio/~games', 4_000);
      const tiles = page.locator('[data-testid="studio-library-game"]');
      await tiles.first().waitFor({ state: 'visible', timeout: 15_000 });
      expect(await tiles.count()).toBe(51);
      const pageOverflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      expect(pageOverflow, 'a long library must keep the page within the viewport').toBeLessThanOrEqual(2);

      await tiles.last().scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      const box = await tiles.last().boundingBox();
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 2);
      await tiles.last().click();
      await page.waitForURL(/\/studio\/e2e-studio-shell-\d+/);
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

  it('opens /studio on the matters of all games and returns there from a game', async () => {
    const watcher = collectProblems(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await visit(page, '/studio', 4_000);
    await page.locator('[data-testid="studio-home"]').waitFor({ state: 'visible', timeout: 15_000 });

    await page.locator('[data-kind="recent"] .studio-home-row').first().click();
    await page.locator('.status-composer.is-compact').waitFor({ state: 'visible', timeout: 15_000 });
    expect(new URL(page.url()).pathname).toBe(`/studio/${FIXTURE_SLUG}/thread`);

    await page.locator('[data-testid="studio-back"]').click();
    await page.locator('[data-testid="studio-home"]').waitFor({ state: 'visible' });
    expect(new URL(page.url()).pathname).toBe('/studio');
    expect(describeProblems(watcher.drain())).toBe('');
  });

  it('keeps chat reachable beside the desktop rail and switches modes on compact landscape', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await visit(page, `/studio/${FIXTURE_SLUG}`, 4_000);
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
    await visit(page, `/studio/${FIXTURE_SLUG}`, 4_000);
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

  it('gives a phone the whole window while playing and asks one question after', async () => {
    const watcher = collectProblems(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await visit(page, `/studio/${FIXTURE_SLUG}`, 4_000);
    await page.locator('[data-testid="studio-stage-play-note-btn"]').first().click();
    const stop = page.locator('[data-testid="studio-stage-stop"]');
    await stop.waitFor({ state: 'visible', timeout: 15_000 });
    const frame = await page.locator('.studio-stage iframe').first().boundingBox();
    expect(frame!.height, 'the game must fill a phone while playing').toBeGreaterThan(600);
    expect(await page.locator('.studio-mobile-tabs').isVisible()).toBe(false);

    await page.locator('[data-testid="studio-stage-exit"]').click();
    await page.locator('.studio-mobile-tabs').waitFor({ state: 'visible' });
    await page.locator('[data-testid="studio-stage-play-note-btn"]').first().click();

    await stop.click();
    await page.locator('[data-testid="studio-play-review"]').waitFor({ state: 'visible' });
    expect(await page.locator('.studio-mobile-tabs').isVisible()).toBe(true);
    expect(describeProblems(watcher.drain())).toBe('');
  });

  it('keeps Code and Chat panels tall when focused on phones (portrait and landscape)', async () => {
    const watcher = collectProblems(page);

    // Build chat composer focus on short portrait phone (390x667) must keep panel tall.
    await page.setViewportSize({ width: 390, height: 667 });
    await visit(page, `/studio/${FIXTURE_SLUG}`, 4_000);
    const chatBox = page.locator('.studio-side-panel textarea').first();
    await chatBox.waitFor({ state: 'visible', timeout: 15_000 });
    await chatBox.click();
    await chatBox.fill('Focus stays tall');
    const chatPanelHeight = await page
      .locator('.studio-side-panel')
      .evaluate((el) => el.getBoundingClientRect().height);
    expect(chatPanelHeight, 'focused chat panel collapsed on 390x667').toBeGreaterThan(250);

    // Override sources to writable so CodeMirror accepts focus and typing.
    const writableSources: Parameters<Page['route']>[1] = async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/sources/kit-declaration')) {
        await fulfillJson(route, { declaration: '', files: {} });
        return;
      }
      if (url.pathname.endsWith('/sources') && route.request().method() === 'GET') {
        await fulfillJson(route, {
          slug: FIXTURE_SLUG,
          version: '1',
          files: [{ path: 'game.ts', content: 'export const x = 1;\n' }],
          deleted: [],
          readOnly: false,
          staged: { totalBytes: 0, maxBytes: 200_000, maxFiles: 50, updatedAt: null },
        });
        return;
      }
      if (url.pathname.endsWith('/sources/stage')) {
        await fulfillJson(route, { staged: { totalBytes: 20, maxBytes: 200_000, maxFiles: 50, updatedAt: 'now' } });
        return;
      }
      await route.fallback();
    };
    await page.route(`**/api/me/studio/games/${FIXTURE_SLUG}/sources**`, writableSources);
    try {
      for (const vp of [
        { label: '390x844', width: 390, height: 844 },
        { label: '844x390', width: 844, height: 390 },
      ]) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await visit(page, `/studio/${FIXTURE_SLUG}/code`, 4_000);
        const cmContent = page.locator('.code-surface .cm-content').first();
        await cmContent.waitFor({ state: 'visible', timeout: 15_000 });
        await cmContent.click();
        await page.keyboard.type('// ok');
        const rightHeight = await page
          .locator('.studio-edit-right')
          .evaluate((el) => el.getBoundingClientRect().height);
        expect(rightHeight, `focused Code panel collapsed on ${vp.label}`).toBeGreaterThan(200);
      }
    } finally {
      await page.unroute(`**/api/me/studio/games/${FIXTURE_SLUG}/sources**`, writableSources);
    }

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
      await visit(page, `/studio/${FIXTURE_SLUG}`, 4_000);
      await page.waitForSelector('.status-composer.is-compact', { state: 'visible', timeout: 15_000 });

      const compact = viewport.width <= 800 || viewport.height <= 500;
      const codeTab = page.locator(
        compact ? '[data-testid="studio-mobile-tab-code"]' : '[data-testid="studio-mode-code"]',
      );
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
