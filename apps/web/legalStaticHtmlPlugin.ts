import type { Plugin } from 'vite';
import { privacyEn } from './src/legal/privacy.en.js';
import { privacyPl } from './src/legal/privacy.pl.js';
import { renderLegalStaticHtml } from './src/legal/staticHtml.js';
import { termsEn } from './src/legal/terms.en.js';
import { termsPl } from './src/legal/terms.pl.js';

// Emits the legal fragments the API serves to script-less readers.
export function legalStaticHtml(): Plugin {
  const documents = { en: [privacyEn, termsEn], pl: [privacyPl, termsPl] } as const;
  return {
    name: 'legal-static-html',
    apply: 'build',
    generateBundle() {
      for (const [locale, docs] of Object.entries(documents)) {
        for (const doc of docs) {
          this.emitFile({
            type: 'asset',
            fileName: `legal/${doc.id}.${locale}.html`,
            source: renderLegalStaticHtml(doc, locale),
          });
        }
      }
    },
  };
}
