import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const heroCss = readFileSync(fileURLToPath(new URL('./surfaces/catalog/featured-hero.css', import.meta.url)), 'utf8');

function ruleBody(css: string, selector: string, which: 'first' | 'last'): string {
  const marker = `${selector} {`;
  const start = which === 'first' ? css.indexOf(marker) : css.lastIndexOf(marker);
  expect(start, `no ${selector} rule`).toBeGreaterThan(-1);
  const end = css.indexOf('}', start);
  expect(end, `${selector} rule is never closed`).toBeGreaterThan(start);
  return css.slice(start + marker.length, end);
}

describe('featured hero layout', () => {
  it('keeps desktop media wide and more-like-this pinned to a 3-column grid', () => {
    expect(ruleBody(heroCss, '.featured-game-media', 'first')).toMatch(/aspect-ratio:\s*16\s*\/\s*10/);
    expect(ruleBody(heroCss, '.featured-game-meta', 'first')).not.toMatch(/line-clamp/);
    expect(ruleBody(heroCss, '.more-like-this-thumbs', 'first')).toMatch(/grid-template-columns:\s*repeat\(3/);
  });

  it('stacks cleanly on mobile with full-width play CTA and clamped text', () => {
    expect(ruleBody(heroCss, '.featured-game-media', 'last')).toMatch(/aspect-ratio:\s*16\s*\/\s*9/);
    expect(ruleBody(heroCss, '.featured-game-title-link', 'last')).toMatch(/-webkit-line-clamp:\s*2/);
    expect(ruleBody(heroCss, '.featured-game-title-link', 'first')).toMatch(/overflow-wrap:\s*anywhere/);
    expect(ruleBody(heroCss, '.featured-play-btn', 'first')).toMatch(/min-height:\s*(?:4[6-9]|5\d)px/);
    expect(heroCss).toMatch(
      /@media\s*\(max-width:\s*768px\)[\s\S]*\.featured-play-btn\s*\{[^}]*min-height:\s*4[4-9]px/,
    );
    expect(ruleBody(heroCss, '.featured-game-stage', 'first')).toMatch(/min-width:\s*0/);
    expect(heroCss).toMatch(/@media\s*\(max-width:\s*1024px\)[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  });
});
