import { afterEach, describe, expect, it, vi } from 'vitest';
import { interpretBuildCommand, validateBuildPlan } from './build-command.js';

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
        content: [{ type: 'text', text: JSON.stringify({ action: 'buildStructure', boxes: [plank] }) }],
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
  it('propagates provider failure after one request', async () => {
    vi.stubEnv('CLAUDE_API_KEY', 'test-key');
    const fetch = vi.fn(async () => new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    await expect(interpretBuildCommand('Zbuduj most')).rejects.toThrow('503');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
