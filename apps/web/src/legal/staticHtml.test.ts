import { describe, expect, it } from 'vitest';
import { privacyEn } from './privacy.en.js';
import { privacyPl } from './privacy.pl.js';
import { renderLegalStaticHtml } from './staticHtml.js';
import { termsEn } from './terms.en.js';
import type { LegalDocument } from './types.js';

const doc: LegalDocument = {
  id: 'privacy',
  title: 'Privacy <policy>',
  effectiveDate: '2026-01-02',
  intro: 'Intro & [contact](/contact).',
  sections: [
    {
      id: 'data',
      heading: 'What we "hold"',
      blocks: [
        { kind: 'p', text: 'Write to [us](mailto:admin@gamedev.pl) <now>.' },
        { kind: 'ul', items: ['one', '[two](https://example.com/?a=1&b=2)'] },
        { kind: 'table', head: ['Purpose'], rows: [['[Play](/play)']] },
      ],
    },
  ],
};

describe('renderLegalStaticHtml', () => {
  it('renders every block kind as escaped HTML with links', () => {
    const html = renderLegalStaticHtml(doc, 'en');
    expect(html).toContain('<article id="legal-static" lang="en">');
    expect(html).toContain('<h1>Privacy &lt;policy&gt;</h1>');
    expect(html).toContain('<time datetime="2026-01-02">');
    expect(html).toContain('Intro &amp; <a href="/contact">contact</a>.');
    expect(html).toContain('<section id="data"><h2>What we &quot;hold&quot;</h2>');
    expect(html).toContain('<a href="mailto:admin@gamedev.pl">us</a> &lt;now&gt;.');
    expect(html).toContain('<li><a href="https://example.com/?a=1&amp;b=2">two</a></li>');
    expect(html).toContain('<th scope="col">Purpose</th>');
    expect(html).toContain('<td><a href="/play">Play</a></td>');
  });

  it('carries every section of the real documents', () => {
    for (const real of [privacyEn, privacyPl, termsEn]) {
      const html = renderLegalStaticHtml(real, 'en');
      for (const section of real.sections) {
        expect(html).toContain(`<section id="${section.id}">`);
      }
      // No markdown link survives unrendered.
      expect(html).not.toMatch(/\]\((?:\/|https?:|mailto:|#)/);
    }
  });
});
