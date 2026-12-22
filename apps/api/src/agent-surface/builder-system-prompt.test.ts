import { describe, expect, it } from 'vitest';
import type { BuildBrief } from './agent-backend.js';
import { buildPrompt } from './build-prompt.js';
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
    expect(builderSystemPrompt({ shell: true })).toContain('then deliver those exact edits');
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
    expect(shell).toContain('npm run --silent capture -- <slug> --stills --out /tmp/shots');
    expect(shell).toContain('compare two frames taken seconds apart');
    expect(shell).toContain('takes one to three minutes, so capture a 3D revision once, after your edit');
    expect(shell).toContain('If no browser starts, do not install one');
    expect(shell).toContain('fix what a player would notice');
    expect(builderSystemPrompt({ shell: false })).not.toContain('npm run --silent capture');
  });

  it('names one delivery path per edit size on the shell lane', () => {
    const shell = builderSystemPrompt({ shell: true });
    expect(shell).toContain('send `patch_source_file` with the same old/new text you applied locally');
    expect(shell).toContain('(up to 50 per call), then PUT them all from one bash loop');
  });

  // 2026-11-27: no builder ever sent a second preview.
  it('has a new game looked at before its first preview, on the shell lane only', () => {
    const shell = builderSystemPrompt({ shell: true });
    expect(shell).toContain('and before a new game’s first preview');
    expect(shell).toContain('read `docs/draw-surface.md` and `docs/shell-scenes.md` in the unpacked kit first');
    expect(shell).toContain('shot -- <slug> --menu --out /tmp/shots/menu.png');
    expect(shell).toContain('`read` every PNG');
    expect(shell).toContain('One round of fixes is normally enough');
    expect(shell).toContain('stop immediately with zero assistant text');
    expect(builderSystemPrompt({ shell: false })).not.toContain('PNG');
  });

  // 2026-12-22: the bar stays; the recipe went.
  it('states what a good game is and leaves the way there open', () => {
    const shell = builderSystemPrompt({ shell: true });
    expect(shell).toContain('What a good game is here');
    expect(shell).toContain('How you get there is your decision');
    expect(shell).toContain('painted in `.hud(...)`, not in `.render(...)`');
    expect(shell).toContain('not the stock `GameKit.createHeroScene(...)`');
    expect(shell).toContain('pass `card: false` to `.win(...)` and `.lose(...)`');
    expect(shell).toContain('real values in the language of the brief');
    expect(shell.length).toBeLessThan(13_500);
  });

  // 2026-10-24: the kit-browse rule was read as covering knowledge_query.
  it('keeps knowledge_query and the first report_progress in the shell round order', () => {
    const shell = builderSystemPrompt({ shell: true });
    expect(shell).toContain('`get_brief`, `get_sources`, one `knowledge_query` and one `report_progress`');
    expect(shell).toContain('`get_brief` is never one of those');
    expect(shell).toContain('`knowledge_query` also searches skills and example games');
    expect(shell).toContain('The opening steps are required, also on a clock');
    expect(builderSystemPrompt({ shell: false })).not.toContain('one `knowledge_query`');
  });

  // 2026-11-16: answer named createDirtLand; builder hand-rolled its terrain.
  it('tells the builder to use a GameKit helper the knowledge answer names', () => {
    expect(builderSystemPrompt({ shell: true })).toMatch(
      /answer names a GameKit helper.*`shared\/game-kit\.d\.ts`.*select its module in `GAME\.json`; prefer it to writing the same/s,
    );
  });

  // 2026-11-16: unprompted, never consulted; late cost 3x early.
  it('consults the advisor once, before the first edit of a new game, on the shell lane only', () => {
    const shell = builderSystemPrompt({ shell: true });
    expect(shell).toContain(
      'the kickoff numbers one consultation among its opening steps, before you open any kit or game file',
    );
    expect(shell).toContain('Do not consult it again in the round, nor on a revision or a gate repair');
    // 2026-12-22: the advisor plans before anyone has opened the kit.
    expect(shell).toContain('Its plan is a starting point, not an order');
    expect(builderSystemPrompt({ shell: false })).not.toContain('advisor');
  });

  // 2026-11-16: one report in a six-minute round.
  it('leaves the shell progress points to the kickoff', () => {
    const lane = { channelToken: 't', apiBaseUrl: 'x', jobId: 1, slug: 's', spec: 'x' } as BuildBrief;
    for (const workspace of [undefined, ['mounted']]) {
      const kickoff = buildPrompt(lane, { shell: true, workspace });
      expect(kickoff).toContain('when the game first typechecks, after each capture');
      expect(kickoff).toContain('and just before `submit_sources`');
      expect(kickoff).toContain('in the language of the creator’s own words');
    }
    expect(builderSystemPrompt({ shell: false })).toContain('before and after long steps');
  });
});
