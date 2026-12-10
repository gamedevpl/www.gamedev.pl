import { describe, expect, it } from 'vitest';
import { builderSystemPrompt } from './builder-system-prompt.js';

// Rules from the 2026-10-11 session review; both lanes carry them.
describe('builderSystemPrompt', () => {
  it.each([true, false])('asks for the whole request, honestly reported (shell=%s)', (shell) => {
    const prompt = builderSystemPrompt({ shell });
    expect(prompt).toContain('Deliver the whole request');
    expect(prompt).toContain('which renderer actually draws the game');
    expect(prompt).toContain('never claim more than you shipped');
    expect(prompt).toContain('`end` with `summaryLocalized` and `locale`');
    expect(prompt).toContain('`transcript_unread` means read `get_transcript` before your first source edit');
    expect(prompt).toContain('Images the creator attached');
  });

  it('keeps one edit path per file on the shell lane only', () => {
    expect(builderSystemPrompt({ shell: true })).toContain('Change each file through one path only');
    expect(builderSystemPrompt({ shell: true })).toContain('Do not change anything over MCP');
    expect(builderSystemPrompt({ shell: false })).not.toContain('Change each file through one path only');
    expect(builderSystemPrompt({ shell: false })).toContain('Prefer patching single files');
    expect(builderSystemPrompt({ shell: true })).not.toContain('Prefer patching single files');
    expect(builderSystemPrompt({ shell: true })).toContain('look at each before your first source edit');
    expect(builderSystemPrompt({ shell: false })).toContain('you cannot open their URLs here');
  });

  // Kit typecheck needs node_modules and the game in games/<slug>/.
  it('sets the unpacked kit up as a typecheck workspace on the shell lane only', () => {
    const shell = builderSystemPrompt({ shell: true });
    expect(shell).toContain('run `npm ci --ignore-scripts` in it once');
    expect(shell).toContain('`gamedevpl-creator-kit/games/<slug>/`');
    expect(shell).toContain('until it prints `typecheck exit 0`');
    expect(shell).toContain('Never tell the creator a typecheck passed unless you saw that line');
    expect(shell).not.toContain('no browser, npm ci');
    expect(builderSystemPrompt({ shell: false })).not.toContain('npm ci');
  });

  it('captures visual requests on the shell lane only, once for 3D', () => {
    const shell = builderSystemPrompt({ shell: true });
    expect(shell).toContain('npm run --silent capture -- <slug> --stills --out /tmp/shots-after');
    expect(shell).toContain('compare two of its PNGs taken seconds apart');
    expect(shell).toContain('SwiftShader and takes one to three minutes, so capture it once, after your edit');
    expect(shell).toContain('If no browser starts, do not try to install one');
    expect(shell).toContain('revise it and capture again before you submit');
    expect(builderSystemPrompt({ shell: false })).not.toContain('npm run --silent capture');
  });

  it('names one delivery path per edit size on the shell lane', () => {
    const shell = builderSystemPrompt({ shell: true });
    expect(shell).toContain('send `patch_source_file` with the same old/new text you applied locally');
    expect(shell).toContain('(up to 50 per call), then PUT them all from one bash loop');
    expect(shell).toContain('Do not change anything over MCP that you did not change and typecheck locally');
  });

  // 2026-11-27: no builder ever sent a second preview.
  it('gives a new game one visual check before its first preview, on the shell lane only', () => {
    const shell = builderSystemPrompt({ shell: true });
    expect(shell).toContain('A new game gets an art & feel brief and a dedicated Art & Feel Director polish phase');
    expect(shell).toContain('GameKit.driveArcadeVehicle');
    expect(shell).toContain('GameKit.stepPlatformerBody');
    expect(shell).toContain('GameKit.moveWithAvoidance');
    expect(shell).toContain('GameKit.stepGuardAlert');
    expect(shell).toContain('GameKit.createPacingDirector');
    expect(shell).toContain('GameKit.generateReachablePlatforms');
    expect(shell).toContain('draw.telegraph');
    expect(shell).toContain('GameKit.createSmoothCamera');
    expect(shell).toContain('npm run --silent filmstrip');
    expect(shell).toContain('review_craft');
    expect(shell).toContain('GameKit.spriteDefaults(GameKit.artDirection(...))');
    expect(shell).toContain('Read `docs/draw-surface.md` and `docs/shell-scenes.md` in the unpacked kit');
    expect(shell).toContain('Do not use `GameKit.createHeroScene(...)`');
    expect(shell).toContain('bespoke `.menu({ scene(draw, view) })`');
    expect(shell).toContain(
      'Put ALL HUD counters and tool/action bars inside `.hud(...)`, NEVER inside `.render(...)`',
    );
    expect(shell).toContain('draw.plaque(x, y, w, h,');
    expect(shell).toContain('use dark ink `#1a0e06` on bright `primary: true` buttons');
    expect(shell).toContain('never let an old note like "capture once" override the visual polish phase');
    expect(shell).toContain('mandatory after any menu or tagline edit');
    expect(shell).toContain('draw.liquid(x, y, w, h,');
    expect(shell).toContain('shot -- <slug> --menu --out /tmp/shots-art/menu.png');
    expect(shell).toContain('draw.terrain(solidAt, x, y, w, h, { theme, version })');
    expect(shell).toContain('draw.atmosphere({ warmth, vignette, keyColor, shadowColor })');
    expect(shell).toContain('Draw at native canvas resolution');
    expect(shell).toContain('do not keep patching flat `draw.rect`/`draw.poly` primitives');
    expect(shell).toContain('`read` every PNG it writes (not just one)');
    expect(shell).not.toContain('no `.github/` directory');
    expect(shell).toContain('stop immediately with zero assistant text');
    // 2026-11-28: one build captured 14 times, another fixed nothing.
    expect(shell).toContain('never exceed three captures and two polish passes');
    expect(shell).toContain('A check that names no defect and changes nothing is not done');
    expect(shell).toContain('is in the language of the brief');
    expect(shell).toContain('never placeholder text');
    expect(shell).toContain('every kind of object the brief names on screen');
    expect(shell).toContain('objects enter the play area below that band');
    expect(shell).toContain('before you stage that first preview');
    expect(shell).toContain('staging the same `CAPTURE.json` you just ran');
    expect(shell).toContain('capture only for a visual request or a new game’s first preview');
    expect(shell).not.toContain('second preview');
    expect(builderSystemPrompt({ shell: false })).not.toContain('visual check');
  });

  // 2026-10-24: the kit-browse rule was read as covering knowledge_query.
  it('keeps knowledge_query and the first report_progress in the shell round order', () => {
    const shell = builderSystemPrompt({ shell: true });
    expect(shell).toMatch(
      /`get_brief`.*one `knowledge_query`.*one `report_progress` saying what you will change, before you open any kit or game file → the unpacked kit/s,
    );
    expect(shell).toContain('That never covers `get_brief`');
    expect(shell).toContain('`knowledge_query` is not a kit-browse tool and this rule does not cover it');
    expect(shell).toContain('are required, every one of them, even when the round is on a clock');
    expect(builderSystemPrompt({ shell: false })).not.toContain('one `knowledge_query`');
  });

  // 2026-11-16: answer named createDirtLand; builder hand-rolled its terrain.
  it('tells the builder to use a GameKit helper the knowledge answer names', () => {
    expect(builderSystemPrompt({ shell: true })).toMatch(
      /When the answer names a GameKit helper.*grep `shared\/game-kit\.d\.ts`.*select its module in `GAME\.json` before writing that mechanism yourself/s,
    );
  });

  // 2026-11-16: unprompted, never consulted; late cost 3x early.
  it('consults the advisor once, before the first edit of a new game, on the shell lane only', () => {
    const shell = builderSystemPrompt({ shell: true });
    expect(shell).toContain(
      'the kickoff numbers one consultation among its opening steps, and it is required like the others',
    );
    expect(shell).toContain(
      'right after your opening `report_progress`, before you open any kit or game file. Ask it for a plan',
    );
    expect(shell).toContain('Do not consult it again in the round, and not at all on a revision or a gate repair');
    expect(builderSystemPrompt({ shell: false })).not.toContain('advisor');
  });

  // 2026-11-16: one report in a six-minute round.
  it('names fixed progress points on the shell lane', () => {
    const shell = builderSystemPrompt({ shell: true });
    expect(shell).toContain('when the game first typechecks, after each capture');
    expect(shell).toContain('and just before `submit_sources`');
    expect(builderSystemPrompt({ shell: false })).toContain('before and after long steps');
  });
});
