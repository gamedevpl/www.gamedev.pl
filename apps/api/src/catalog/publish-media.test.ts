import { describe, expect, it } from 'vitest';
import { namedMedia, namesMedia } from './publish-media.js';

describe('publish entry media', () => {
  it('keeps names written as any kind of string literal', () => {
    for (const code of ['draw("sky")', "draw('sky')", 'draw(`sky`)']) expect(namesMedia(code, 'sky')).toBe(true);
    expect(namesMedia('const sky = skyline;', 'sky')).toBe(false);
  });

  it('keeps names the minifier turned into properties', () => {
    expect(namesMedia('window.__GAME_IMAGE_ELEMENTS__.sky', 'sky')).toBe(true);
    expect(namesMedia('const plates={sky:1};', 'sky')).toBe(true);
    expect(namesMedia('scene.skyline;', 'sky')).toBe(false);
  });

  it('keeps names built at run time', () => {
    expect(namesMedia('draw(`plate-${n}`)', 'plate-0')).toBe(true);
    expect(namesMedia('draw("plate-lit-" + n)', 'plate-lit-map')).toBe(true);
    expect(namesMedia('draw(`plate-${n}`)', 'radio-mayday')).toBe(false);
    expect(namesMedia('draw(`${scene}-sky`)', 'dawn-sky')).toBe(true);
    expect(namesMedia('draw(scene + "-sky")', 'dawn-sky')).toBe(true);
  });

  it('drops unnamed media from a demo and nothing from the full game', () => {
    const images = { sky: 'scenes/sky.webp', boss: 'scenes/boss.webp' };
    expect(namedMedia(images, 'draw("sky")')).toEqual({ sky: 'scenes/sky.webp' });
    expect(namedMedia(images, null)).toEqual(images);
  });
});
