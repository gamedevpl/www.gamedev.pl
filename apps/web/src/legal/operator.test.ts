import { describe, expect, it } from 'vitest';
import {
  OPERATOR_ADDRESS,
  OPERATOR_KRS,
  OPERATOR_LEGAL_NAME,
  OPERATOR_NIP,
  OPERATOR_REGON,
  operatorIdentityLines,
  operatorIdentitySentence,
} from './operator.js';
import { privacyEn } from './privacy.en.js';
import { privacyPl } from './privacy.pl.js';
import { termsEn } from './terms.en.js';
import { termsPl } from './terms.pl.js';

const FACTS = [OPERATOR_ADDRESS, OPERATOR_KRS, OPERATOR_NIP, OPERATOR_REGON];

// KSH art. 206 § 1: mandatory company data.
describe('operator identity', () => {
  it('opens every legal document with the full company identity', () => {
    const docs = { pl: [privacyPl, termsPl], en: [privacyEn, termsEn] } as const;
    for (const locale of ['pl', 'en'] as const) {
      for (const doc of docs[locale]) {
        const first = doc.sections[0].blocks[0];
        expect(first.kind === 'p' && first.text.includes(operatorIdentitySentence(locale))).toBe(true);
      }
    }
  });

  it('carries name, address, register numbers and share capital in both languages', () => {
    for (const locale of ['pl', 'en'] as const) {
      const lines = operatorIdentityLines(locale).join(' ');
      const sentence = operatorIdentitySentence(locale);
      expect(sentence).toContain(OPERATOR_LEGAL_NAME);
      for (const fact of FACTS) {
        expect(lines).toContain(fact);
        expect(sentence).toContain(fact);
      }
      expect(lines).toMatch(/5[ ,]000[.,]00/);
      expect(sentence).toMatch(/5[ ,]000[.,]00/);
    }
  });
});
