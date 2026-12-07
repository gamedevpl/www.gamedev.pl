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
  await page
    .getByText(
      'Możesz zbudować obiekt, przemalować lub usunąć klocki, wyczyścić teren albo zmienić pogodę i porę dnia.',
    )
    .waitFor();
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
  await page
    .getByText(
      'Możesz zbudować obiekt, przemalować lub usunąć klocki, wyczyścić teren albo zmienić pogodę i porę dnia.',
    )
    .waitFor();
  assert.deepEqual(await counts(), start);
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
  await page.unroute('**/command');
  console.log('Microphone denial preserves typing; stale reply leaves manual edit intact');
  const beforeClear = await counts();
  await send('Nie czyść planszy', 'no_match');
  await send('wyczysc plansze', 'clearBoard');
  await page.getByRole('button', { name: 'Anuluj', exact: true }).click();
  await page.getByText('Anulowano usuwanie.').waitFor();
  assert.deepEqual(await counts(), beforeClear);
  await send('wyczysc plansze', 'clearBoard');
  await page.getByRole('button', { name: 'Potwierdź usunięcie' }).click();
  await page.getByText('Plansza wyczyszczona. Możesz budować od nowa.').waitFor();
  const cleared = await game
    .locator('canvas')
    .first()
    .evaluate(() => {
      const { flatMap, planTotal, props } = window.__GAME_HARNESS__.metadata;
      return { flatMap, planTotal, props };
    });
  assert.deepEqual(cleared, { flatMap: true, planTotal: 0, props: 0 });
  console.log('Clear board: negation and cancellation preserved state; confirmation flattened terrain');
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
  const inspect = () =>
    game
      .locator('canvas')
      .first()
      .evaluate(() => {
        const { namedBuilds, night, props, planTotal, flatMap, buildAttempts } = window.__GAME_HARNESS__.metadata;
        return { namedBuilds, night, props, planTotal, flatMap, buildAttempts };
      });
  const scene = await inspect();
  assert.equal(scene.namedBuilds.length, 2);
  const paint = await send('Przemaluj most na niebiesko', 'paintBlocks');
  assert.equal(paint.target, String(scene.namedBuilds[0].id));
  assert.equal(paint.value, 'blue');
  await page.getByText('Zmieniono materiał wskazanych klocków.').waitFor();
  await send('Usun latarnie', 'removeBlocks');
  await page.getByText('Potwierdź usunięcie').click();
  await page.getByText('Usunięto wskazane klocki.').waitFor();
  assert.deepEqual((await inspect()).namedBuilds, scene.namedBuilds.slice(0, 1));
  await send('Ustaw noc', 'setWorld');
  await page.getByText('Zmieniono ustawienia świata.').waitFor();
  assert.equal((await inspect()).night, true);
  console.log('Recoloured the named bridge, removed only the lighthouse, set night');
  const beforeSequence = await inspect();
  await send('Wyczyść planszę, a potem ustaw dzień', 'sequence');
  await page.getByRole('button', { name: 'Anuluj', exact: true }).click();
  await page.getByText('Anulowano usuwanie.').waitFor();
  assert.deepEqual(await inspect(), beforeSequence);
  const sequence = await send('Ustaw dzień i zbuduj małą zieloną wieżę', 'sequence');
  assert.deepEqual(
    sequence.steps.map((s) => s.action),
    ['setWorld', 'buildStructure'],
  );
  await page.getByText('Wykonano wszystkie kroki: 2.').waitFor();
  const afterSequence = await inspect();
  assert.equal(afterSequence.night, false);
  assert.equal(afterSequence.namedBuilds.length, beforeSequence.namedBuilds.length + 1);
  console.log('Cancelled sequence: no changes; accepted sequence: day and a new tower');
  await send('Wyczyść planszę', 'clearBoard');
  await page.getByRole('button', { name: 'Potwierdź usunięcie' }).click();
  await page.getByText('Plansza wyczyszczona. Możesz budować od nowa.').waitFor();
  await send('Zbuduj małą kamienną fortecę z dziedzińcem', 'buildStructure');
  await page.getByText(/^Budowa gotowa!/).waitFor();
  const forts = (await inspect()).namedBuilds;
  const fortCapture = async (label) => {
    if (process.argv[3])
      await game
        .locator('canvas')
        .first()
        .screenshot({ path: process.argv[3] + '/fort-' + label + '.png' });
  };
  await fortCapture('before');
  for (const words of ['jeszcze większa forteca proszę', 'jeszcze większa']) {
    const before = await counts();
    const grow = await send(words, 'growStructure');
    assert.equal(grow.target, String(forts[0].id));
    await page.getByText(/^Powiększono budowlę/).waitFor();
    assert.deepEqual(
      (await inspect()).namedBuilds.map((b) => b.id),
      forts.map((b) => b.id),
    );
    assert.ok((await counts()).placed > before.placed);
    const size = await game
      .locator('canvas')
      .first()
      .evaluate(() => window.__GAME_HARNESS__.metadata.lastGrowth);
    assert.equal(size.id, forts[0].id);
    assert.ok(size.after[0] > size.before[0] && size.after[2] > size.before[2]);
    await fortCapture(size.after.join('x'));
    console.log(words, size.before, '→', size.after);
  }
  const originalRoof = (await inspect()).namedBuilds[0].roof;
  const edited = await send('dodaj 4 wieżyczki i daj brame i fosę, i przesuń ją na środek', 'editStructure');
  assert.equal(edited.target, String(forts[0].id));
  assert.equal(edited.value, 'center');
  for (const material of ['air', 'water']) assert.ok(edited.blocks.some((b) => b[3] === material));
  const w = originalRoof[0].length,
    d = originalRoof.length;
  const water = edited.blocks.filter((b) => b[3] === 'water');
  const wx = water.map((b) => b[0]),
    wz = water.map((b) => b[2]);
  const perimeter = new Set(water.map((b) => [b[0], b[2]].join(',')));
  const moatLeft = Math.min(...wx),
    right = Math.max(...wx),
    front = Math.min(...wz),
    back = Math.max(...wz);
  for (let x = moatLeft; x <= right; x++)
    for (const z of [front, back]) assert.ok(perimeter.has([x, z].join(',')), 'continuous moat');
  for (let z = front; z <= back; z++)
    for (const x of [moatLeft, right]) assert.ok(perimeter.has([x, z].join(',')), 'continuous moat');
  for (const [cx, cz] of [
    [0, 0],
    [w - 1, 0],
    [0, d - 1],
    [w - 1, d - 1],
  ]) {
    assert.ok(
      edited.blocks.some(([x, y, z, m]) => Math.abs(x - cx) <= 2 && Math.abs(z - cz) <= 2 && y >= 5 && m !== 'air'),
      'four corner towers',
    );
  }
  assert.ok(
    edited.blocks.some(([x, y, z, m]) => Math.abs(x - (w - 1) / 2) <= 2 && z === d - 1 && y === 0 && m === 'air'),
    'opening at ground level',
  );
  await page.getByRole('button', { name: 'Zastosuj przebudowę' }).click();
  await page.getByText('Przebudowa gotowa.').waitFor();
  const result = await game
    .locator('canvas')
    .first()
    .evaluate(() => window.__GAME_HARNESS__.metadata.lastEdit);
  assert.equal(result.id, forts[0].id);
  assert.ok(result.water > 0);
  assert.ok(Math.abs((result.left + result.right) / 2 - 19.5) <= 0.5);
  assert.ok(Math.abs((result.front + result.back) / 2 - 19.5) <= 0.5);
  await fortCapture('remodel');
  console.log('Remodelled fortress', result);
} finally {
  await browser.close();
}
