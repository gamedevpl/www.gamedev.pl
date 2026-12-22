import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

function loadCss(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
}

const css = [
  loadCss('../../styles.css'),
  loadCss('./studio-bar.css'),
  loadCss('./code-surface.css'),
  loadCss('./code-surface-agent.css'),
  loadCss('./code-surface-explorer.css'),
  loadCss('./code-surface-editor.css'),
  loadCss('./code-surface-statusbar.css'),
  loadCss('./code-actions-menu.css'),
].join('\n');

function ruleFor(selector: string): string {
  const start = css.indexOf(selector);
  expect(start, `no ${selector} selector in the code surface CSS`).toBeGreaterThan(-1);
  const open = css.indexOf('{', start);
  expect(open, `${selector} selector has no rule body`).toBeGreaterThan(start);
  const end = css.indexOf('}', open);
  expect(end, `${selector} rule is never closed`).toBeGreaterThan(open);
  return css.slice(open + 1, end);
}

describe('the Code surface chrome and top-bar submit styling', () => {
  it('styles the top-bar Submit button with the turquoise accent', () => {
    const rule = ruleFor('.studio-btn.is-submit');
    expect(rule).toMatch(/background:\s*var\(--studio-accent-soft,\s*rgba\(0,\s*228,\s*172/);
    expect(rule).toMatch(/color:\s*var\(--studio-accent,\s*#00e4ac\)/);
  });

  it('no longer ships a separate Stage-it primary CTA — preview rebuilds on autosave', () => {
    expect(css).not.toMatch(/\.code-surface-stage-it/);
  });

  it('keeps the compact read-only banner below desktop widths', () => {
    expect(ruleFor('.code-surface-head')).toMatch(/padding:\s*10px 14px/);
    expect(css).toMatch(/\.code-surface-readonly-banner-compact \{\s*display: none;/);
    expect(css).toMatch(
      /@media \(max-width: 1099px\)[\s\S]*?\.code-surface-readonly-banner-full \{\s*display: none;[\s\S]*?\.code-surface-readonly-banner-compact \{\s*display: inline;/,
    );
  });

  it('keeps mobile file navigation on demand instead of rendering a tab rail', () => {
    expect(css).not.toMatch(/\.code-surface-file-select/);
    expect(css).toMatch(/\.code-surface-file-trigger-path[\s\S]*?text-overflow:\s*ellipsis/);
    expect(css).toMatch(
      /@media \(max-width: 1099px\)[\s\S]*?\.code-surface-file-backdrop \{\s*position: absolute;[\s\S]*?\.code-surface-file-sheet \{\s*position: relative;/,
    );
    expect(css).toMatch(/\.code-surface-file-option \{[\s\S]*?min-height: 44px/);
  });
});
