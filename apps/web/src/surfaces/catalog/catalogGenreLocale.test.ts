import { describe, expect, it } from 'vitest';
import { localizeGenre } from './catalogGenreLocale.js';

describe('localizeGenre', () => {
  it('keeps English genres unchanged for English locale', () => {
    expect(localizeGenre('Rally time trial (3D)', 'en')).toBe('Rally time trial (3D)');
    expect(localizeGenre('Flight simulator', 'en-US')).toBe('Flight simulator');
  });

  it('translates known catalog genres cleanly into Polish', () => {
    expect(localizeGenre('Rally time trial (3D)', 'pl')).toBe('Rajdy 3D');
    expect(localizeGenre('Photography (3D)', 'pl-PL')).toBe('Fotografia 3D');
    expect(localizeGenre('Flight combat', 'pl')).toBe('Walki powietrzne');
    expect(localizeGenre('Tactical shooter', 'pl')).toBe('Taktyczna strzelanka');
    expect(localizeGenre('party', 'pl')).toBe('Imprezowa');
    expect(localizeGenre('rhythm', 'pl')).toBe('Rytmiczna');
  });

  it('falls back to token translation for unfamiliar English genres in Polish', () => {
    expect(localizeGenre('cozy puzzle', 'pl')).toBe('Cozy łamigłówka');
    expect(localizeGenre('', 'pl')).toBe('');
  });
});
