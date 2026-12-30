import { describe, expect, it } from 'vitest';
import { withBootChunks } from './bootChunks.js';

const chunk = (moduleId: string, imports: string[] = []) => ({ type: 'chunk', moduleIds: [moduleId], imports });
const bundle = {
  'assets/index-a.js': chunk('/repo/apps/web/src/main.tsx'),
  'assets/App-b.js': chunk('/repo/apps/web/src/App.tsx', ['assets/index-a.js', 'assets/shared-c.js']),
  'assets/shared-c.js': chunk('/repo/apps/web/src/catalog.ts'),
  'assets/en-d.js': chunk('/repo/apps/web/src/i18n/locales/en.json'),
  'assets/pl-e.js': chunk('/repo/apps/web/src/i18n/locales/pl.json'),
  'assets/Studio-f.js': chunk('/repo/apps/web/src/surfaces/studio/CreatorStudioView.tsx'),
};

describe('withBootChunks', () => {
  it('adds App, its static imports and both locales, not lazy routes', () => {
    expect([...withBootChunks(bundle, new Set(['assets/index-a.js']))].sort()).toEqual([
      'assets/App-b.js',
      'assets/en-d.js',
      'assets/index-a.js',
      'assets/pl-e.js',
      'assets/shared-c.js',
    ]);
  });

  it('fails the build rather than cache a page that cannot render', () => {
    const { 'assets/pl-e.js': _pl, ...withoutPolish } = bundle;
    expect(() => withBootChunks(withoutPolish, new Set())).toThrow('no chunk holds');
  });
});
