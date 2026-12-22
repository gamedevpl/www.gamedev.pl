import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = (name: string) => readFileSync(resolve(import.meta.dirname, name), 'utf8');

function block(source: string, selector: string): string {
  const start = source.indexOf(`\n${selector} {`);
  expect(start).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf('}', start));
}

describe('studio scroll containment', () => {
  // A hidden absolute legend once let the page scroll away.
  it('anchors absolute children inside the studio instead of the page', () => {
    expect(block(`\n${css('studio-shell.css')}`, '.studio-shell')).toMatch(/position: relative/);
    expect(block(css('studio-manage.css'), '.studio-manage-body')).toMatch(/position: relative/);
  });
});
