import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('./styles.css', import.meta.url)), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

describe('theater rotate lock pill styling', () => {
  it('makes the lockable rotate pill tappable and clear of the fullscreen exit', () => {
    expect(css).toMatch(/\.theater-rotate-hint\.is-action\s*\{[^}]*pointer-events:\s*auto/);
    expect(css).toMatch(/\.is-native-fullscreen \.theater-rotate-hint\s*\{[^}]*left:\s*68px/);
  });
});

const promptCss = readFileSync(fileURLToPath(new URL('./theater-rotate-prompt.css', import.meta.url)), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

describe('theater portrait letterbox and safe areas', () => {
  it('keeps a landscape frame upright and letterboxed in portrait', () => {
    const rule =
      /\.is-portrait-letterbox \.game-viewport-container \.game-frame\s*\{([^}]*)\}/.exec(promptCss)?.[1] ?? '';
    expect(rule).toMatch(/aspect-ratio:\s*16 \/ 10/);
    expect(rule).toMatch(/height:\s*auto/);
    expect(rule).toMatch(/max-height:\s*100%/);
  });

  it('fits the stage to the visual viewport and pads every safe edge', () => {
    expect(css).toMatch(
      /\.stage\.is-playing-full-viewport\.is-visual-fit\s*\{[^}]*height:\s*var\(--theater-visual-height/,
    );
    const container = /\n\.game-viewport-container\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    for (const edge of ['top', 'bottom', 'left', 'right']) {
      expect(container).toMatch(new RegExp(`padding-${edge}:\\s*env\\(safe-area-inset-${edge}\\)`));
    }
  });
});
