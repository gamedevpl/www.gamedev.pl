import { embedPath } from './core/router.js';

function escapeHtmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function buildEmbedSnippet(origin: string, slug: string, title: string): string {
  const src = `${origin}${embedPath(slug)}`;
  const safeTitle = escapeHtmlAttr(title);
  return `<iframe src="${src}" width="640" height="400" style="border:0;border-radius:12px;" allow="fullscreen; autoplay" loading="lazy" title="${safeTitle}"></iframe>`;
}
