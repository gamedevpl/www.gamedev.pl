import { describe, expect, it } from 'vitest';
import { stepUpCodeEmail, stepUpRequestTime } from './step-up-code-email.js';

const base = {
  to: 'ada@example.pl',
  name: 'ada',
  code: '482913',
  what: 'delete the game “Sky”',
  requestedAt: '24 Dec 2026, 10:42 UTC',
  logoUrl: 'https://www.gamedev.pl/icons/icon-192.png',
};

describe('step-up code email', () => {
  it('keeps the six digits together in both parts, and out of the subject', () => {
    for (const locale of ['pl', 'en'] as const) {
      const message = stepUpCodeEmail({ ...base, locale });
      expect(message.text).toMatch(/\b\d{6}\b/);
      expect(message.text).toMatch(/^482913$/m);
      expect(message.html).toMatch(/\b\d{6}\b/);
      expect(message.html).toContain('>482913</div>');
      expect(message.subject).not.toMatch(/\d/);
      expect(message.html).not.toMatch(/<a\s/);
    }
  });

  it('shows Polish accounts Warsaw time with the zone, winter and summer', () => {
    expect(stepUpRequestTime('pl', new Date('2026-12-24T10:42:00Z'))).toBe('24.12.2026, 11:42 CET');
    expect(stepUpRequestTime('pl', new Date('2026-07-01T10:42:00Z'))).toBe('01.07.2026, 12:42 CEST');
  });

  it('shows other accounts UTC, or a known client zone', () => {
    expect(stepUpRequestTime('en', new Date('2026-12-24T10:42:00Z'))).toBe('24 Dec 2026, 10:42 UTC');
    expect(stepUpRequestTime('en', new Date('2026-12-24T10:42:00Z'), 'Europe/Warsaw')).toBe('24 Dec 2026, 11:42 CET');
    expect(stepUpRequestTime('en', new Date('2026-12-24T10:42:00Z'), 'Not/AZone')).toBe('24 Dec 2026, 10:42 UTC');
  });
});
