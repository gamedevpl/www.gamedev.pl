import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('./EmbeddedPlayView.css', import.meta.url)), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

function ruleBody(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|})\\s*${escaped}\\s*\\{([^}]+)\\}`, 'm').exec(css);
  expect(match, `no ${selector} rule in EmbeddedPlayView.css`).not.toBeNull();
  return match![1]!;
}

describe('embed HUD while playing', () => {
  it('leaves the top-right corner to the game once idle', () => {
    const hud = ruleBody('.embed-player__hud');
    const idle = ruleBody('.embed-player__hud.is-idle');

    // Games usually put their pause button in this corner.
    expect(hud).toMatch(/top:/);
    expect(hud).toMatch(/right:/);
    expect(idle).toMatch(/pointer-events:\s*none/);
    expect(idle).toMatch(/visibility:\s*hidden/);
    expect(idle).toMatch(/opacity:\s*0/);
  });

  it('puts the way back away from the top-right corner', () => {
    const door = ruleBody('.embed-player__reveal');

    expect(door).toMatch(/left:\s*50%/);
    expect(door).not.toMatch(/(^|[;\s])right:/);
  });
});
