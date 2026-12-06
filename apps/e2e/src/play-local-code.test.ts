import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { expect, it } from 'vitest';
import { findChromium } from './browser.js';
import { chromiumSandbox } from './sandbox.js';
import { playCodeFixture, INITIAL_CODE, selectCodeFile } from './play-code-fixture.js';
import { withCheckoutWriter } from '../../cli/src/workbench-lock.js';
const executablePath = findChromium();

it.skipIf(!executablePath)(
  'edits a local checkout with shared Studio tools without resetting Play or calling Studio',
  async () => {
    const fixture = await playCodeFixture();
    const browser = await chromium.launch({
      executablePath: executablePath!,
      headless: true,
      chromiumSandbox: chromiumSandbox().enabled,
      args: ['--disable-dev-shm-usage'],
    });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      const errors: string[] = [],
        requests: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('request', (request) => requests.push(request.url()));
      await page.goto(fixture.url);
      const game = () => page.frameLocator('#game');
      await game().locator('#score').waitFor({ timeout: 30_000 });
      const boot = await game()
        .locator('body')
        .evaluate(() => (window as unknown as { boot: string }).boot);
      await page.click('#code-open');
      await page.waitForSelector('.cm-content');
      await page.waitForFunction(() =>
        document.querySelector('.code-status')?.textContent?.includes('TypeScript ready'),
      );
      expect(await page.locator('#code-file').count()).toBe(0);
      expect(await page.getByRole('combobox', { name: 'Code view' }).count()).toBe(0);
      expect(await page.locator('.code-files .code-surface-tree').count()).toBe(1);
      expect(await page.locator('.code-files [data-path^="shared/"]').count()).toBe(0);
      expect(await page.locator('.code-files').innerText()).not.toContain('game-kit.d.ts');
      await page.click('.cm-content');
      await page.keyboard.press('Control+End');
      await page.keyboard.insertText("\nconst accent = '#0be3a3';");
      const swatch = await page.locator('.cm-color-picker').boundingBox();
      expect(swatch?.width).toBeGreaterThan(5);
      expect(swatch?.width).toBeLessThan(24);
      await page.keyboard.press('Control+z');
      await page.keyboard.type('\n// local draft');
      const folder = page.locator('.code-surface-tree-folder-toggle[title="game"]');
      if ((await folder.getAttribute('aria-expanded')) !== 'true') await folder.click();
      const nestedFile = page.locator('.code-surface-tree-row[data-path="game/logic.ts"] .code-surface-rail-item');
      expect(await nestedFile.innerText()).toBe('logic.ts');
      expect(await nestedFile.getAttribute('title')).toBe('game/logic.ts');
      await folder.click();
      await expect.poll(() => page.locator('.code-surface-tree-row[data-path="game/logic.ts"]').count()).toBe(0);
      await folder.click();
      await expect
        .poll(() => page.locator('.code-surface-tree-row[data-path="game.ts"] .has-staged-edits').count())
        .toBe(1);
      await selectCodeFile(page, 'games/demo/game/logic.ts');
      await selectCodeFile(page, 'games/demo/game.ts');
      expect(await page.locator('.cm-content').innerText()).toContain('local draft');
      await page.click('[aria-label="Close Code"]');
      await page.click('#edit');
      await page.click('#close');
      await page.click('#code-open');
      expect(await page.locator('.cm-content').innerText()).toContain('local draft');
      expect(
        await game()
          .locator('body')
          .evaluate(() => (window as unknown as { boot: string }).boot),
      ).toBe(boot);
      await page.click('.cm-content');
      await page.keyboard.press('Control+z');
      expect(await page.locator('.cm-content').innerText()).not.toContain('local draft');
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText(INITIAL_CODE + '\nGameKit.math.');
      await page.keyboard.press('Control+Space');
      await page.waitForSelector('.cm-tooltip-autocomplete');
      expect(await page.locator('.cm-tooltip-autocomplete').innerText()).toContain('clamp');
      await page.keyboard.press('Escape');
      expect(await page.locator('#code-panel').isVisible()).toBe(true);
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText(INITIAL_CODE.replace('= 1;', '= 2;'));
      const symbol = await page
        .locator('.cm-line')
        .filter({ hasText: 'GameKit.math.clamp' })
        .evaluate((element) => {
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const offset = node.textContent?.indexOf('clamp') ?? -1;
            if (offset < 0) continue;
            const range = document.createRange();
            range.setStart(node, offset + 1);
            range.setEnd(node, offset + 3);
            const rect = range.getBoundingClientRect();
            return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
          }
          throw Error('No clamp symbol');
        });
      await page.keyboard.down('Control');
      await page.mouse.move(symbol.x, symbol.y);
      await page.waitForSelector('.cm-tooltip-hover');
      expect(await page.locator('.cm-tooltip-hover').innerText()).toContain('clamp');
      await page.mouse.click(symbol.x, symbol.y);
      await page.keyboard.up('Control');
      await page.waitForFunction(
        () => document.querySelector('.code-current-file')?.getAttribute('data-path') === 'shared/game-kit.d.ts',
      );
      expect(await page.locator('.code-status').innerText()).toContain('read-only');
      await selectCodeFile(page, 'games/demo/game.ts');
      await page.click('.cm-content');
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText("const broken: number = 'text';");
      await page.waitForSelector('.cm-lintRange-warning');
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText(INITIAL_CODE.replace('= 1;', '= 2;'));
      await page.keyboard.press('Control+s');
      await page.waitForFunction(() => document.querySelector('.code-message')?.textContent?.includes('Saved locally'));
      expect(readFileSync(join(fixture.root, 'games/demo/game.ts'), 'utf8')).toContain('= 2;');
      await page.waitForSelector('#apply:not([hidden])', { timeout: 20_000 });
      expect(
        await game()
          .locator('body')
          .evaluate(() => (window as unknown as { boot: string }).boot),
      ).toBe(boot);
      await page.click('#apply');
      await page.waitForFunction(() => document.querySelector('#notice')?.textContent?.includes('state restored'));
      expect(await game().locator('#build').innerText()).toBe('Build 2');
      expect(
        await game()
          .locator('body')
          .evaluate(
            () =>
              (
                window as unknown as { __GAME_HARNESS__: { snapshotState(): { score: number } } }
              ).__GAME_HARNESS__.snapshotState().score,
          ),
      ).toBe(7);
      await page.click('.cm-content');
      await page.keyboard.press('Control+End');
      await page.click('#commands-open');
      await page.click('#details-open');
      await page.selectOption('#policy', 'freeze');
      await page.click('#drawer-close');
      await page.click('.cm-content');
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText(INITIAL_CODE.replace('= 1;', '= 3;'));
      await page.keyboard.press('Control+s');
      await page.waitForFunction(() => document.querySelector('.code-message')?.textContent?.includes('Saved locally'));
      const credential = new URL(fixture.url);
      const shown = await page.locator('#shown-build').innerText();
      await expect
        .poll(
          async () => {
            const response = await fetch(credential.origin + '/preview/status', {
              headers: { Authorization: 'Bearer ' + credential.hash.slice(1) },
            });
            const status = (await response.json()) as { revision: string; busy: boolean; stale: boolean };
            return !status.busy && !status.stale && !shown.endsWith(status.revision.slice(0, 10));
          },
          { timeout: 20_000 },
        )
        .toBe(true);
      expect(await game().locator('#build').innerText()).toBe('Build 2');
      expect(await page.locator('#apply').isVisible()).toBe(false);
      await page.click('#commands-open');
      await page.click('#details-open');
      await page.selectOption('#policy', 'auto');
      await page.click('#drawer-close');
      await expect.poll(() => game().locator('#build').innerText(), { timeout: 20_000 }).toBe('Build 3');
      expect(
        await game()
          .locator('body')
          .evaluate(
            () =>
              (
                window as unknown as { __GAME_HARNESS__: { snapshotState(): { score: number } } }
              ).__GAME_HARNESS__.snapshotState().score,
          ),
      ).toBe(7);
      await page.click('.cm-content');
      await page.keyboard.press('Control+End');
      await page.keyboard.insertText('// preserved draft');
      let release!: () => void;
      const writer = withCheckoutWriter(
        fixture.root,
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );
      await page.click('#code-save');
      await page.waitForFunction(() => document.querySelector('.code-message')?.textContent?.includes('Save refused'));
      release();
      await writer;
      expect(await page.locator('.cm-content').innerText()).toContain('preserved draft');
      writeFileSync(join(fixture.root, 'games/demo/game.ts'), 'export const external = 5;\n');
      await page.click('#code-save');
      await page.waitForSelector('.code-conflict');
      expect(await page.locator('.cm-content').innerText()).toContain('preserved draft');
      expect(readFileSync(join(fixture.root, 'games/demo/game.ts'), 'utf8')).toBe('export const external = 5;\n');
      await page.locator('.code-conflict summary').click();
      await page.click('#edit');
      await page.evaluate(() => {
        document.body.style.setProperty('--panel-width', '900px');
      });
      await page.click('#dock');
      const codeBounds = (await page.locator('#code-panel').boundingBox())!;
      const chatBounds = (await page.locator('#panel').boundingBox())!;
      expect(chatBounds.x + chatBounds.width).toBeLessThanOrEqual(codeBounds.x);
      await page.click('#close');
      for (const width of [1440, 1200, 900, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 400 : 800 });
        expect(await page.locator('#code-panel').isVisible()).toBe(true);
        expect((await page.locator('#code-panel').boundingBox())!.x).toBeGreaterThanOrEqual(0);
        await page.locator('.code-ai summary').scrollIntoViewIfNeeded();
        expect(await page.locator('.code-ai summary').isVisible()).toBe(true);
      }
      expect(await page.locator('#game').getAttribute('sandbox')).toBe('allow-scripts allow-pointer-lock');
      expect(
        requests.some((url) => {
          const parsed = new URL(url);
          return (
            parsed.pathname.startsWith('/api/') ||
            [
              'api.openai.com',
              'api.anthropic.com',
              'generativelanguage.googleapis.com',
              'aiplatform.googleapis.com',
            ].includes(parsed.hostname)
          );
        }),
      ).toBe(false);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
      await fixture.close();
    }
  },
);

it.skipIf(!executablePath)('previews selected game assets without mounting a text editor', async () => {
  const fixture = await playCodeFixture();
  const browser = await chromium.launch({
    executablePath: executablePath!,
    headless: true,
    chromiumSandbox: chromiumSandbox().enabled,
  });
  try {
    const dir = join(fixture.root, 'games/demo/assets');
    mkdirSync(dir);
    for (const name of ['intro.mp4', 'tone.mp3'])
      copyFileSync(new URL('../fixtures/asset-preview/' + name, import.meta.url), join(dir, name));
    const wasm = Buffer.from('0061736d010000000105016000017f030201000707010372756e00000a06010400412a0b', 'hex');
    writeFileSync(join(dir, 'flight.wasm'), wasm);
    const wasmDir = join(fixture.root, 'games/demo/wasm');
    mkdirSync(wasmDir);
    writeFileSync(join(wasmDir, 'flight.wasm'), wasm.toString('base64'));
    writeFileSync(join(dir, 'mesh.custom'), 'hidden payload');
    const page = await browser.newPage();
    const reads: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/code/asset') reads.push(request.postDataJSON().path);
    });
    await page.goto(fixture.url);
    await page.click('#code-open');
    await page.waitForSelector('.cm-content');
    expect(reads).toEqual([]);
    for (const [name, tag] of [
      ['tone.mp3', 'audio'],
      ['intro.mp4', 'video'],
    ]) {
      await selectCodeFile(page, 'assets/' + name);
      const media = page.locator('.source-asset-preview ' + tag);
      await media.waitFor();
      await expect.poll(() => media.evaluate((el: HTMLMediaElement) => el.duration)).toBeGreaterThan(0);
      expect(await media.evaluate((el: HTMLMediaElement) => el.controls)).toBe(true);
      await media.evaluate(async (el: HTMLMediaElement) => {
        el.muted = true;
        await el.play();
      });
      await expect.poll(() => media.evaluate((el: HTMLMediaElement) => el.currentTime)).toBeGreaterThan(0);
      expect(await page.locator('#code-save').isDisabled()).toBe(true);
    }
    await selectCodeFile(page, 'assets/flight.wasm');
    await page.locator('.wasm-viewer-symbol code', { hasText: 'run' }).waitFor();
    expect(await page.locator('.wasm-viewer input[type=file]').count()).toBe(0);
    await selectCodeFile(page, 'wasm/flight.wasm');
    await page.locator('.wasm-viewer-symbol code', { hasText: 'run' }).waitFor();
    const replacement = Buffer.from('0061736d01000000', 'hex');
    await page
      .locator('.wasm-viewer input[type=file]')
      .setInputFiles({ name: 'empty.wasm', mimeType: 'application/wasm', buffer: replacement });
    await page.click('#code-save');
    await expect.poll(() => readFileSync(join(wasmDir, 'flight.wasm'))).toEqual(replacement);
    await selectCodeFile(page, 'assets/mesh.custom');
    await page.getByText('No preview is available for this file type.').waitFor();
    expect(await page.locator('.source-asset-preview').innerText()).not.toContain('hidden payload');
    expect(await page.locator('.cm-content').count()).toBe(0);
    expect(reads).toEqual([
      'games/demo/assets/tone.mp3',
      'games/demo/assets/intro.mp4',
      'games/demo/assets/flight.wasm',
    ]);
    await selectCodeFile(page, 'game.ts');
    await page.waitForSelector('.cm-content');
  } finally {
    await browser.close();
    await fixture.close();
  }
});
