import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('./styles.css', import.meta.url)), 'utf8');
const shown = ':has(.game-landing:not(.game-landing--pending))';

function rule(selector: string): string {
  const start = css.indexOf(selector);
  expect(start, selector).toBeGreaterThan(-1);
  return css.slice(css.indexOf('{', start), css.indexOf('}', start));
}

// iOS: 100vh is the large viewport, the landing frame is 100dvh.
describe('the page around a shown landing', () => {
  it('cannot scroll', () => {
    expect(rule(`html${shown},`)).toContain('overflow: hidden');
    expect(css).toContain(`html${shown} body {`);
  });

  it('is no taller than the frame', () => {
    expect(rule(`#root${shown},`)).toContain('min-height: 0');
    expect(css).toContain(`#root${shown} > .app {`);
  });
});
