import { describe, expect, it } from 'vitest';
import { parseGameMusicTracks } from './music-tracks.js';

const track = (steps: number) => ({
  version: 1,
  tracks: {
    radio: { bpm: 112, steps, channels: [{ wave: 'square', pattern: Array(steps).fill(null) }] },
  },
});

describe('music-tracks steps', () => {
  it.each([8, 256, 320, 384, 512, 1024])('keeps all %i steps of a GameKit track', (steps) => {
    const score = track(steps);
    score.tracks.radio.channels[0]!.pattern[steps - 1] = 'A4';
    expect(parseGameMusicTracks(JSON.stringify(score)).radio).toEqual(score.tracks.radio);
  });

  it.each([7, 8.5, 1025])('rejects an invalid length of %s steps', (steps) => {
    const score = track(Math.floor(steps));
    score.tracks.radio.steps = steps;
    expect(() => parseGameMusicTracks(JSON.stringify(score))).toThrow(/radio\.steps must be an integer from 8 to 1024/);
  });

  it('still checks the full length of a long channel', () => {
    const score = track(512);
    score.tracks.radio.channels[0]!.pattern.pop();
    expect(() => parseGameMusicTracks(JSON.stringify(score))).toThrow(/pattern must have exactly 512 steps/);
  });
});
