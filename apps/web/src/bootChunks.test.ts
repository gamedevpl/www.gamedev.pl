import { describe, expect, it } from 'vitest';
import { withBootChunks } from './bootChunks.js';

const chunk = (moduleId: string, imports: string[] = [], css: string[] = [], code = '') => ({
  type: 'chunk',
  code,
  moduleIds: [`/repo/apps/web/src/${moduleId}`],
  imports,
  viteMetadata: { importedCss: new Set(css) },
});
const bundle = {
  'assets/index-a.js': chunk('main.tsx'),
  'assets/App-b.js': chunk('App.tsx', ['assets/index-a.js', 'assets/shared-c.js'], ['assets/App-b.css']),
  'assets/App-b.css': { type: 'asset' },
  'assets/shared-c.js': chunk('catalog.ts', [], ['assets/shared-c.css']),
  'assets/shared-c.css': { type: 'asset' },
  'assets/en-d.js': chunk('i18n/locales/en.json'),
  'assets/pl-e.js': chunk('i18n/locales/pl.json'),
  'assets/client-f.js': chunk('frameAdapterWorkerClient.ts', [], [], 'new Worker("/assets/frame.worker-g.js")'),
  'assets/frame.worker-g.js': { type: 'asset' },
  'assets/frameBootstrap-i.js': chunk('frameBootstrap.ts'),
  'assets/Studio-h.js': chunk('surfaces/studio/CreatorStudioView.tsx', [], ['assets/Studio-h.css']),
  'assets/Studio-h.css': { type: 'asset' },
};

describe('withBootChunks', () => {
  it('adds everything a cached page needs to render and start a game, not lazy routes', () => {
    const expected = Object.keys(bundle).filter((name) => !name.includes('Studio'));
    expect([...withBootChunks(bundle, new Set(['assets/index-a.js']))].sort()).toEqual(expected.sort());
  });

  it.each(['assets/pl-e.js', 'assets/App-b.js', 'assets/frame.worker-g.js', 'assets/frameBootstrap-i.js'])(
    'fails the build without %s',
    (missing) => {
      const rest = Object.fromEntries(Object.entries(bundle).filter(([name]) => name !== missing));
      expect(() => withBootChunks(rest, new Set())).toThrow('shell precache');
    },
  );
});
