import { runInNewContext } from 'node:vm';
import Fastify from 'fastify';
import { LATE_DOCUMENT_LENGTH_HEADER, LATE_IMAGES_TYPE } from '@gamedevpl/contract';
import { describe, expect, it } from 'vitest';
import { bakeGameImageAssets } from './bake-game-images.js';
import type { GitHubClient } from './github-client.js';
import { registerGamePlayRoute } from './game-play-route.js';
import { lateImagesBootJs, lateImagesHtml, splitLateImages } from './late-images.js';
import { parseGameManifest } from './parse-game-manifest.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const URI = `data:image/png;base64,${PNG.toString('base64')}`;
const images = { paper: 'scenes/paper.png', land: 'scenes/land.png' };

describe('baking late images', () => {
  it('moves them out of the script but keeps their names listed', async () => {
    const baked = await bakeGameImageAssets(images, async () => PNG, ['land']);
    expect(baked!.assetChunk).toContain(`"paper":"${URI}"`);
    expect(baked!.assetChunk).toContain('"land":""');
    expect(splitLateImages(baked!.loaderHtml)!.images).toEqual([['land', URI]]);
  });

  it('changes nothing for a game that names none', async () => {
    const baked = await bakeGameImageAssets(images, async () => PNG);
    expect(baked!.assetChunk).toContain(`"land":"${URI}"`);
    expect(splitLateImages(baked!.loaderHtml)).toBeNull();
  });

  it('refuses a late image the game does not declare', () => {
    const manifest = (lateImages: unknown) => JSON.stringify({ engine: { modules: [] }, images, lateImages });
    expect(parseGameManifest(manifest(['land'])).lateImages).toEqual(['land']);
    expect(() => parseGameManifest(manifest(['sky']))).toThrow('undeclared image: sky');
    expect(() => parseGameManifest(manifest('land'))).toThrow('invalid lateImages');
  });
});

describe('the boot script in the frame', () => {
  function boot(embedded: string) {
    class FakeImage {
      src = '';
      get complete() {
        return true;
      }
      setAttribute() {}
    }
    const host = { sent: [] as unknown[], postMessage: (message: unknown) => host.sent.push(message) };
    const els: Record<string, FakeImage> = {};
    let listener: ((event: unknown) => void) | undefined;
    const window = {
      parent: host,
      __GAME_IMAGE_ELEMENTS__: els,
      __GAME_LATE_IMAGES__: undefined as unknown,
      addEventListener: (_type: string, next: (event: unknown) => void) => (listener = next),
    };
    const document = { getElementById: () => ({ textContent: embedded, remove() {} }) };
    runInNewContext(lateImagesBootJs(['land']), { window, document, Image: FakeImage });
    return { els, host, window, send: (data: object, source: unknown = host) => listener!({ source, data }) };
  }

  it('uses images already in the document, without asking the host', () => {
    const { els, host } = boot(JSON.stringify({ land: URI }));
    expect(els.land!.src).toBe(URI);
    expect(host.sent).toEqual([]);
  });

  it('asks the host, stays incomplete, then takes only the host image', () => {
    const { els, host, window, send } = boot('');
    expect(host.sent).toEqual([{ ns: 'gdp', v: 1, t: 'media:hello' }]);
    expect(els.land!.complete).toBe(false);
    send({ ns: 'gdp', t: 'media:image', name: 'land', src: URI }, {});
    expect(els.land!.src).toBe('');
    send({ ns: 'gdp', t: 'media:progress', loaded: 5, total: 10 });
    send({ ns: 'gdp', t: 'media:image', name: 'land', src: URI });
    expect(els.land!.src).toBe(URI);
    expect(els.land!.complete).toBe(true);
    expect(window.__GAME_LATE_IMAGES__).toEqual({ loaded: 5, total: 10, done: 1, count: 1 });
  });
});

describe('serving late images', () => {
  async function get(html: string, accept = '*/*') {
    const app = Fastify({ logger: false });
    await registerGamePlayRoute(app, {
      githubClient: {} as GitHubClient,
      snapshotReader: null,
      now: () => 1,
      catalog: {
        storePublishedGame: async () => ({ slug: 'hop', title: 'Hop', html }),
        isSlugPublished: async () => true,
        readSnapshotGame: async () => null,
      },
      draftPreview: { canPlayDraft: async () => null, replyWithDraft: async (_, reply) => reply },
    });
    const response = await app.inject({ method: 'GET', url: '/api/games/hop', headers: { accept } });
    await app.close();
    return response;
  }
  const html = `<html>${lateImagesHtml({ land: URI })}<script>1</script></html>`;

  it('sends the document line, then one line per image', async () => {
    const response = await get(html, LATE_IMAGES_TYPE);
    const lines = response.body.split('\n');
    expect(response.headers['content-type']).toContain(LATE_IMAGES_TYPE);
    expect(Number(response.headers[LATE_DOCUMENT_LENGTH_HEADER])).toBe(Buffer.byteLength(lines[0]!) + 1);
    expect(JSON.parse(lines[0]!).html).not.toContain(URI);
    expect(JSON.parse(lines[1]!)).toEqual({ name: 'land', src: URI });
    expect(lines[2]).toBe('');
  });

  it('keeps the whole document for callers that do not ask', async () => {
    expect((await get(html)).json().html).toBe(html);
  });

  it('answers plain JSON when the game has no late images', async () => {
    const response = await get('<html></html>', LATE_IMAGES_TYPE);
    expect(response.headers['content-type']).toContain('application/json');
  });
});
