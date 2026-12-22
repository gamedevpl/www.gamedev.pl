import { describe, expect, it } from 'vitest';
import type { BuildBrief } from './agent-backend.js';
import { buildPrompt } from './build-prompt.js';
import { builderSystemPrompt } from './builder-system-prompt.js';

const BRIEF: BuildBrief = {
  jobId: 42,
  slug: 'comet-courier',
  spec: 'A game where you deliver parcels between comets.',
  channelToken: 'tok_abc',
  apiBaseUrl: 'https://www.gamedev.pl',
};

describe('buildPrompt for a new game on the shell lane', () => {
  const check = 'Before the first submit, look at the game';
  const rough = 'even if you can see things you would rather improve';

  // 2026-11-27: builders end after one submit.
  it('asks for the visual check before the first submit, Studio slug or create_game', () => {
    const create = { ...BRIEF, slug: undefined, createGame: { title: 'Star Parcel Run', concept: 'Guide a ship.' } };
    for (const brief of [BRIEF, create]) {
      const shell = buildPrompt(brief, { shell: true });
      expect(shell).toContain(check);
      const spriteAdvice = shell.slice(shell.indexOf('- New game:'), shell.indexOf(check));
      expect(spriteAdvice).toContain('docs/draw-surface.md');
      expect(spriteAdvice).toContain('docs/shell-scenes.md');
      expect(shell).toContain('capture the stills and the menu, `read` every PNG');
      expect(builderSystemPrompt({ shell: true })).toContain('--menu --out /tmp/shots/menu.png');
      expect(spriteAdvice).not.toMatch(/draw\.sprite\(["']|GameKit includes/);
      expect(shell).not.toContain(rough);
      expect(shell).toContain('Emit zero text after `end`');
    }
  });

  it('keeps the plain submit line for gate repair, a retry and the MCP lane', () => {
    const later = [
      { ...BRIEF, gateRepair: { version: 'v1', report: 'typecheck failed' } },
      { ...BRIEF, undelivered: true, previewVersion: 'v1' },
    ];
    for (const brief of later) expect(buildPrompt(brief, { shell: true })).toContain(rough);
    expect(buildPrompt({ ...BRIEF, feedback: 'Make it pixel art.' }, { shell: true })).toMatch(
      /change the rendering layer \(`render\.ts`\/`art\.ts`\).*once the request is met/,
    );
    expect(buildPrompt({ ...BRIEF, gateRepair: { version: 'v1', report: 'smoke failed' } }, { shell: true })).toContain(
      'without stripping or downgrading the creator’s requested artDirection',
    );
    expect(buildPrompt(BRIEF)).toContain(rough);
    expect(buildPrompt(BRIEF)).not.toContain(check);
  });
});
