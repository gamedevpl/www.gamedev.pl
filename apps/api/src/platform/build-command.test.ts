import { describe, expect, it } from 'vitest';
import { validateBuildPlan } from './build-command.js';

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
      Array(49).fill(plank),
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
