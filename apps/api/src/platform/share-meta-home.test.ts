import { describe, expect, it } from 'vitest';
import type { CatalogGameEntry } from '../catalog/github-client.js';
import { injectShareMeta, renderShareMeta } from './share-meta.js';

function sampleEntry(): CatalogGameEntry {
  return {
    slug: 'biplane-skirmish',
    title: 'Biplane Skirmish',
    genre: 'Flight combat',
    controls: '',
    status: 'published',
    media: {
      screenshots: [{ name: 'combat', file: 'combat.png' }],
      video: 'gameplay.mp4',
    },
    multiplayer: null,
    saves: null,
    world: null,
    sensing: null,
    editor: null,
    orientation: 'landscape',
    touch: null,
    tagline: null,
  };
}

describe('injectShareMeta default home meta replacement', () => {
  it('replaces default home OG and Twitter meta without duplicating tags', () => {
    const shellWithDefaults = `<!doctype html><html><head>
      <meta charset="UTF-8" />
      <title>Gamedev.pl — Play browser games instantly</title>
      <meta
        name="description"
        content="Default home description"
      />
      <meta property="og:title" content="gamedev.pl" />
      <meta property="og:image" content="https://www.gamedev.pl/og-image.png" />
      <meta name="twitter:card" content="summary_large_image" />
    </head><body></body></html>`;
    const meta = renderShareMeta({ entry: sampleEntry(), origin: 'https://www.gamedev.pl' });
    const html = injectShareMeta(shellWithDefaults, meta);
    expect(html.match(/property="og:title"/g)).toHaveLength(1);
    expect(html.match(/property="og:image"/g)).toHaveLength(1);
    expect(html.match(/name="description"/g)).toHaveLength(1);
    expect(html.match(/name="twitter:card"/g)).toHaveLength(1);
    expect(html).not.toContain('Default home description');
    expect(html).not.toContain('og-image.png');
    expect(html).toContain('Biplane Skirmish');
  });
});
