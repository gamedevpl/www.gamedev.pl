import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: process.argv[2],
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({ viewport: { width: 720, height: 640 } });
  page.setDefaultTimeout(55000);
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await fetch(...args);
      if (args[0] === '/command') window.testDecision = await response.clone().json();
      return response;
    };
    window.SpeechRecognition = class {
      start() {
        window.testRecognition = this;
      }
      stop() {}
      abort() {}
    };
  });
  await page.goto('http://127.0.0.1:4189');
  const game = page.frameLocator('iframe');
  await game.locator('canvas').first().focus();
  const submit = page.getByRole('button', { name: 'Wyślij polecenie' });
  for (let attempt = 0; attempt < 20 && (await submit.isDisabled()); attempt++) {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(600);
  }
  assert.equal(await submit.isEnabled(), true, 'Playable blueprint');
  const status = page.getByRole('status');
  const left = () =>
    game
      .locator('canvas')
      .first()
      .evaluate(() => window.__GAME_HARNESS__.metadata.planLeft);
  const initial = await left();
  async function send(text, action) {
    await page.getByRole('textbox').fill(text);
    await page.evaluate(() => {
      window.testDecision = undefined;
    });
    await submit.click();
    await page.waitForFunction(() => window.testDecision !== undefined);
    const decision = await page.evaluate(() => window.testDecision);
    assert.equal(decision.action, action, JSON.stringify(decision).slice(0, 180));
    return decision;
  }
  await send('Tato, dołóż następny klocek', 'buildNextBlock');
  await page.getByText('Tata dołożył jeden klocek.', { exact: true }).waitFor();
  assert.equal(await left(), initial - 1);
  await send('Tato, nie dokładaj klocka', 'no_match');
  await page.getByText('Powiedz, co chcesz zbudować, albo poproś o dołożenie klocka.').waitFor();
  assert.equal(await left(), initial - 1);
  console.log('Typed commands, real interpreter and blueprint:', initial, '→', await left());

  const speak = page.getByRole('button', { name: 'Mów', exact: true });
  assert.equal(await speak.isEnabled(), false);
  await page.getByRole('checkbox').check();
  await speak.click();
  let requests = 0;
  page.on('request', (r) => {
    if (r.url().endsWith('/command')) requests++;
  });
  await page.evaluate(() => {
    const event = { resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'Postaw kolejny klocek' } }] };
    window.testRecognition.onresult(event);
    window.testRecognition.onresult(event);
  });
  await page.getByText('Tata dołożył jeden klocek.', { exact: true }).waitFor();
  assert.equal(requests, 1);
  assert.equal(await left(), initial - 2);
  console.log('Duplicate final speech event: one request, one block');
  await speak.click();
  await page.evaluate(() => window.testRecognition.onerror({ error: 'not-allowed' }));
  assert.match(await status.innerText(), /Mikrofon niedostępny/);
  assert.equal(await submit.isEnabled(), true);

  const counts = () =>
    game
      .locator('canvas')
      .first()
      .evaluate(() => {
        const { buildsCompleted, buildAttempts, placed, planLeft } = window.__GAME_HARNESS__.metadata;
        return { buildsCompleted, buildAttempts, placed, planLeft };
      });
  const start = await counts();
  await send('Nie buduj mostu', 'no_match');
  await page.getByText('Powiedz, co chcesz zbudować, albo poproś o dołożenie klocka.').waitFor();
  assert.deepEqual(await counts(), start);
  const geometries = [];
  for (const [name, words] of [
    ['most', 'Zbuduj most'],
    ['latarnia', 'Zbuduj wysoką czerwono-białą latarnię morską z żółtym światłem'],
  ]) {
    const before = await counts();
    const { blocks } = await send(words, 'buildStructure');
    await page.getByText('Budowa gotowa! Liczba klocków: ' + blocks.length, { exact: true }).waitFor();
    const after = await counts();
    assert.equal(after.buildsCompleted, before.buildsCompleted + 1);
    assert.equal(after.buildAttempts, before.buildAttempts + 1);
    assert.equal(after.planLeft, before.planLeft);
    assert.equal(after.placed - before.placed, blocks.length);
    geometries.push(
      blocks
        .map((b) => b.slice(0, 3).join(','))
        .sort()
        .join(';'),
    );
    if (process.argv[3])
      await game
        .locator('canvas')
        .first()
        .screenshot({ path: process.argv[3] + '/' + name + '.png' });
    console.log(name, blocks.length, 'placed blocks', [...new Set(blocks.map((b) => b[3]))]);
  }
  assert.notEqual(geometries[0], geometries[1]);
  let release;
  const delayed = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/command', async (route) => {
    await delayed;
    await route.fulfill({ json: { action: 'buildNextBlock' } }).catch(() => {});
  });
  await page.getByRole('textbox').fill('Postaw klocek');
  const pending = page.waitForRequest((r) => r.url().endsWith('/command'));
  await submit.click();
  await pending;
  await game.locator('canvas').first().focus();
  await page.keyboard.press('t');
  await page.getByText('Projekt się zmienił. Powtórz polecenie.').waitFor();
  release();
  await page.waitForTimeout(600);
  assert.equal(await left(), initial - 3);
  console.log('Microphone denial preserves typing; stale reply leaves manual edit intact');
} finally {
  await browser.close();
}
