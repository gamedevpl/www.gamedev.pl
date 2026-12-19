import type { LegalBlock, LegalDocument } from './types.js';

// Legal texts as plain HTML, for readers that never run the SPA.

// The documents' only inline markup: `[label](href)`.
const LINK_PATTERN = /\[([^\]]+)\]\(([^)]+)\)/g;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Same link rule as renderInline; everything else is text.
function inlineHtml(text: string): string {
  let html = '';
  let lastIndex = 0;
  for (const match of text.matchAll(LINK_PATTERN)) {
    const [full, label, href] = match as unknown as [string, string, string];
    html += escapeHtml(text.slice(lastIndex, match.index));
    html += `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
    lastIndex = match.index + full.length;
  }
  return html + escapeHtml(text.slice(lastIndex));
}

function blockHtml(block: LegalBlock): string {
  if (block.kind === 'p') return `<p>${inlineHtml(block.text)}</p>`;
  if (block.kind === 'ul') return `<ul>${block.items.map((item) => `<li>${inlineHtml(item)}</li>`).join('')}</ul>`;
  const head = block.head.map((cell) => `<th scope="col">${escapeHtml(cell)}</th>`).join('');
  const rows = block.rows
    .map((row) => `<tr>${row.map((cell) => `<td>${inlineHtml(cell)}</td>`).join('')}</tr>`)
    .join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

// One article; the API places it inside the shell's #root.
export function renderLegalStaticHtml(doc: LegalDocument, lang: string): string {
  const sections = doc.sections
    .map(
      (section) =>
        `<section id="${escapeHtml(section.id)}"><h2>${escapeHtml(section.heading)}</h2>` +
        `${section.blocks.map(blockHtml).join('')}</section>`,
    )
    .join('\n');
  return (
    `<article id="legal-static" lang="${escapeHtml(lang)}">` +
    `<h1>${escapeHtml(doc.title)}</h1>` +
    `<p><time datetime="${escapeHtml(doc.effectiveDate)}">${escapeHtml(doc.effectiveDate)}</time></p>` +
    `<p>${inlineHtml(doc.intro)}</p>\n${sections}</article>\n`
  );
}
