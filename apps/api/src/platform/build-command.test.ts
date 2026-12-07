import { afterEach, describe, expect, it, vi } from 'vitest';
import { interpretBuildCommand, validateBuildPlan, validateWorldSteps } from './build-command.js';

const plank = { from: [0, 0, 0], to: [0, 0, 2], material: 'planks' };
const build = (boxes: unknown[]) => validateBuildPlan({ action: 'buildStructure', boxes });

describe('voxel build plans', () => {
  it('expands inclusive boxes and gives later materials precedence', () => {
    expect(build([plank, { from: [0, 0, 1], to: [0, 0, 1], material: 'red' }])).toEqual({
      action: 'buildStructure',
      blocks: [
        [0, 0, 0, 'planks'],
        [0, 0, 1, 'red'],
        [0, 0, 2, 'planks'],
      ],
    });
  });
  it.each(
    [
      [],
      [{ ...plank, material: 'lava' }],
      [{ ...plank, from: [-1, 0, 0] }],
      [{ ...plank, from: [1, 0, 0] }],
      [{ ...plank, from: [0, 1, 0], to: [0, 1, 2] }],
      [{ ...plank, to: [12, 9, 12] }],
      Array(25).fill(plank),
    ].map((boxes) => ({ boxes })),
  )('rejects invalid geometry', ({ boxes }) => {
    expect(() => build(boxes)).toThrow();
  });
  it('only edits a known object or an explicit source material', () => {
    const objects = [{ id: 3, name: 'Most' }];
    const paint = { action: 'paintBlocks', boxes: [], value: 'blue' };
    expect(validateBuildPlan({ ...paint, target: '3' }, objects)).toEqual({
      action: 'paintBlocks',
      target: '3',
      value: 'blue',
    });
    expect(validateBuildPlan({ ...paint, target: '7' }, objects)).toEqual({ action: 'no_match' });
    expect(validateBuildPlan({ action: 'removeBlocks', target: 'all', boxes: [] }, objects)).toEqual({
      action: 'no_match',
    });
    expect(validateBuildPlan({ ...paint, target: 'red' })).toEqual({
      action: 'paintBlocks',
      target: 'red',
      value: 'blue',
    });
    expect(() => validateBuildPlan({ ...paint, target: '3', value: 'unsupported' }, objects)).toThrow();
  });
  it('validates every step before returning an ordered sequence', () => {
    const clear = { action: 'clearBoard', boxes: [] };
    const day = { action: 'setWorld', value: 'day', boxes: [] };
    expect(validateWorldSteps({ steps: [day, clear] })).toEqual({
      action: 'sequence',
      steps: [{ action: 'setWorld', value: 'day' }, { action: 'clearBoard' }],
    });
    expect(validateWorldSteps({ steps: [clear, { action: 'removeBlocks', target: '404', boxes: [] }] })).toEqual({
      action: 'no_match',
    });
    expect(() => validateWorldSteps({ steps: Array(5).fill(day) })).toThrow();
  });
  it('only enlarges an explicitly identified local structure', () => {
    const grow = { action: 'growStructure', target: '3', boxes: [] };
    const objects = [{ id: 3, name: 'Forteca' }];
    expect(validateBuildPlan(grow, objects)).toEqual({ action: 'growStructure', target: '3' });
    expect(validateBuildPlan(grow)).toEqual({ action: 'no_match' });
    expect(validateBuildPlan({ ...grow, target: 'stone' }, objects)).toEqual({ action: 'no_match' });
    expect(() => validateBuildPlan({ ...grow, boxes: [plank] }, objects)).toThrow();
  });
  it('validates a local patch and restricts excavation to the surface layer', () => {
    const obj = [{ id: 8, name: 'Forteca', roof: ['333', '303', '333'] }];
    const patch = {
      action: 'editStructure',
      target: '8',
      value: 'center',
      boxes: [{ from: [-1, -1, 0], to: [-1, -1, 1], material: 'water' }],
    };
    expect(validateBuildPlan(patch, obj)).toEqual({
      action: 'editStructure',
      target: '8',
      value: 'center',
      blocks: [
        [-1, -1, 0, 'water'],
        [-1, -1, 1, 'water'],
      ],
    });
    expect(validateBuildPlan(patch, [])).toEqual({ action: 'no_match' });
    expect(() => validateBuildPlan({ ...patch, boxes: [{ ...patch.boxes[0], material: 'air' }] }, obj)).toThrow();
    expect(() => validateBuildPlan({ ...patch, value: 'outside' }, obj)).toThrow();
    expect(() =>
      validateBuildPlan({ ...patch, boxes: [{ from: [0, 0, 0], to: [39, 11, 39], material: 'stone' }] }, obj),
    ).toThrow();
  });
  it('mirrors four corners, joins every side of a moat and centres a front opening', () => {
    const obj = [{ id: 1, name: 'Forteca', roof: ['33333', '30003', '33333'] }];
    const sample = (anchor: string, from: number[], to: number[], material: string) => {
      const result = validateBuildPlan(
        { action: 'editStructure', target: '1', boxes: [{ anchor, from, to, material }] },
        obj,
      );
      if (result.action !== 'editStructure') throw Error('Missing edit');
      return result.blocks;
    };
    expect(sample('corners', [-1, 0, -1], [-1, 0, -1], 'stone')).toEqual([
      [-1, 0, -1, 'stone'],
      [-1, 0, 3, 'stone'],
      [5, 0, -1, 'stone'],
      [5, 0, 3, 'stone'],
    ]);
    expect(sample('border', [1, -1, 0], [1, -1, 0], 'water')).toHaveLength(20);
    expect(sample('front', [0, 0, 0], [0, 0, 1], 'air')).toEqual([
      [2, 0, 2, 'air'],
      [2, 0, 1, 'air'],
    ]);
  });
  it('limits global actions to explicit known settings', () => {
    expect(validateBuildPlan({ action: 'clearBoard', boxes: [] })).toEqual({ action: 'clearBoard' });
    expect(() => validateBuildPlan({ action: 'clearBoard', boxes: [plank] })).toThrow();
    expect(() => validateBuildPlan({ action: 'setWorld', value: 'unknown', boxes: [] })).toThrow();
  });
  it('keeps negative and incremental decisions free of geometry', () => {
    for (const action of ['no_match', 'buildNextBlock']) {
      expect(validateBuildPlan({ action, boxes: [] })).toEqual({ action });
      expect(() => validateBuildPlan({ action, boxes: [plank] })).toThrow();
    }
  });
});

describe('Haiku interpreter', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it('uses the preview key, pins the model and validates the returned plan', async () => {
    vi.stubEnv('CLAUDE_API_KEY', 'preview-test-key');
    vi.stubEnv('SEED_ANTHROPIC_API_KEY', 'other-test-key');
    vi.stubEnv('VERTEX_MODEL', 'other-model');
    const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: JSON.stringify({ steps: [{ action: 'buildStructure', boxes: [plank] }] }) }],
      }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(interpretBuildCommand('Zbuduj most')).resolves.toEqual(build([plank]));
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(new Headers(init.headers).get('x-api-key')).toBe('preview-test-key');
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: 'claude-haiku-5-5',
      messages: [{ role: 'user', content: 'Zbuduj most' }],
      output_config: { format: { type: 'json_schema' } },
    });
  });
  it('keeps a directly negated command from changing the game', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    for (const text of ['Tato, nie dokładaj klocka', 'Nie buduj mostu', 'Prosze, nie czysc planszy']) {
      await expect(interpretBuildCommand(text)).resolves.toEqual({ action: 'no_match' });
    }
    expect(fetch).not.toHaveBeenCalled();
  });
  it('allows one correction to invalid geometry before returning it to the game', async () => {
    vi.stubEnv('CLAUDE_API_KEY', 'test-key');
    const reply = (to: number[]) =>
      Response.json({
        stop_reason: 'end_turn',
        content: [
          { type: 'text', text: JSON.stringify({ steps: [{ action: 'buildStructure', boxes: [{ ...plank, to }] }] }) },
        ],
      });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(reply([0, 10, 2]))
      .mockResolvedValueOnce(reply([0, 0, 2]));
    vi.stubGlobal('fetch', fetch);
    await expect(interpretBuildCommand('Zbuduj most')).resolves.toEqual(build([plank]));
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('propagates provider failure after one request', async () => {
    vi.stubEnv('CLAUDE_API_KEY', 'test-key');
    const fetch = vi.fn(async () => new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    await expect(interpretBuildCommand('Zbuduj most')).rejects.toThrow('503');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
