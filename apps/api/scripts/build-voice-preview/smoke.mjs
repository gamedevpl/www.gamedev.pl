import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: process.argv[2],
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({ viewport: { width: 720, height: 640 } });
  page.setDefaultTimeout(25000);
  await page.addInitScript(() => {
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
    const response = page.waitForResponse((r) => r.url().endsWith('/command'));
    await submit.click();
    assert.deepEqual(await (await response).json(), { action });
  }
  await send('Tato, dołóż następny klocek', 'buildNextBlock');
  await page.getByText('Tata dołożył jeden klocek.', { exact: true }).waitFor();
  assert.equal(await left(), initial - 1);
  await send('Tato, nie dokładaj klocka', 'no_match');
  await page.getByText('Spróbuj „Zbuduj zamek” albo „Dołóż klocek”.').waitFor();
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
        const { castlesBuilt, castleAttempts, placed, planLeft } = window.__GAME_HARNESS__.metadata;
        return { castlesBuilt, castleAttempts, placed, planLeft };
      });
  const before = await counts();
  await send('Nie buduj zamku', 'no_match');
  await page.getByText('Spróbuj „Zbuduj zamek” albo „Dołóż klocek”.').waitFor();
  assert.deepEqual(await counts(), before);
  await send('Zbuduj zamek z klocków', 'buildCastle');
  await page.getByText('Zamek gotowy!', { exact: true }).waitFor();
  const after = await counts();
  assert.equal(after.castlesBuilt, before.castlesBuilt + 1);
  assert.equal(after.castleAttempts, before.castleAttempts + 1);
  assert.equal(after.planLeft, before.planLeft);
  assert.equal(after.placed - before.placed, 147);
  if (process.argv[3]) await game.locator('canvas').first().screenshot({ path: process.argv[3] });
  console.log('Castle built:', after.placed - before.placed, 'blocks; active blueprint preserved');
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
