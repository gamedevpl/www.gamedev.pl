import { describe, expect, it } from 'vitest';
import type { BuildBrief } from './agent-backend.js';
import { buildPrompt } from './build-prompt.js';

const BRIEF: BuildBrief = {
  jobId: 42,
  slug: 'comet-courier',
  spec: 'A game where you deliver parcels between comets.',
  channelToken: 'tok_abc',
  apiBaseUrl: 'https://www.gamedev.pl',
};

describe('buildPrompt for a new game on the shell lane', () => {
  const check = 'before the first submit, do the Art & Feel Director check';
  const rough = 'even if you can see things you would rather improve';

  // 2026-11-27: builders end after one submit.
  it('asks for the visual check before the first submit, Studio slug or create_game', () => {
    const create = { ...BRIEF, slug: undefined, createGame: { title: 'Star Parcel Run', concept: 'Guide a ship.' } };
    for (const brief of [BRIEF, create]) {
      const shell = buildPrompt(brief, { shell: true });
      expect(shell).toContain(check);
      expect(shell).toContain('compare frames against any reference image');
      expect(shell).toContain('GameKit.artDirection');
      expect(shell).toContain('draw.sprite(kind, x, y, size, { seed, color, facing, heading, role, anim, t })');
      expect(shell).toContain('filmstrip');
      expect(shell).toContain('review_craft');
      const spriteAdvice = shell.slice(shell.indexOf('- New game:'), shell.indexOf(' Then, before the first submit'));
      expect(spriteAdvice).toContain('docs/draw-surface.md');
      expect(spriteAdvice).toContain('docs/shell-scenes.md');
      expect(spriteAdvice).toContain('bespoke `.menu({ scene(draw, view) })` (never `GameKit.createHeroScene`)');
      expect(spriteAdvice).toContain('ALL HUD/tool bars in `.hud(...)`');
      expect(spriteAdvice).toContain('draw.plaque');
      expect(spriteAdvice).toContain('draw.icon');
      expect(spriteAdvice).toContain('draw.liquid');
      expect(spriteAdvice).toContain('draw.terrain');
      expect(shell).toContain('shot -- <slug> --menu --out /tmp/shots-art/menu.png');
      expect(spriteAdvice).toContain('draw.light');
      expect(spriteAdvice).toContain('draw.atmosphere');
      expect(shell.slice(shell.indexOf('- New game:'), shell.indexOf(check))).not.toMatch(
        /draw\.sprite\(["']|GameKit includes/,
      );
      expect(shell).toContain('GameKit.defineSprite(name, build)');
      expect(shell).not.toContain(rough);
      expect(shell).toContain('Emit zero text after `end`');
    }
  });

  it('keeps the plain submit line for feedback, gate repair, a retry and the MCP lane', () => {
    const later = [
      { ...BRIEF, feedback: 'Make the comets bigger.' },
      { ...BRIEF, gateRepair: { version: 'v1', report: 'typecheck failed' } },
      { ...BRIEF, undelivered: true, previewVersion: 'v1' },
    ];
    for (const brief of later) expect(buildPrompt(brief, { shell: true })).toContain(rough);
    expect(buildPrompt({ ...BRIEF, feedback: 'Make it pixel art.' }, { shell: true })).toContain(
      'upgrade the rendering layer (`render.ts`/`art.ts`)',
    );
    expect(buildPrompt({ ...BRIEF, gateRepair: { version: 'v1', report: 'smoke failed' } }, { shell: true })).toContain(
      'without stripping or downgrading the creator’s requested artDirection',
    );
    expect(buildPrompt(BRIEF)).toContain(rough);
    expect(buildPrompt(BRIEF)).not.toContain(check);
  });
});
