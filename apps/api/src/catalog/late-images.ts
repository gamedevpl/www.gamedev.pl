import { LATE_IMAGES_ELEMENT_ID } from '@gamedevpl/contract';

const OPEN = `<script type="application/json" id="${LATE_IMAGES_ELEMENT_ID}">`;
const CLOSE = '</script>';

// Data URIs hold no `<`, so the element cannot close early.
export function lateImagesHtml(images: Record<string, string>): string {
  return `    ${OPEN}${JSON.stringify(images)}${CLOSE}\n`;
}

// Runs after the image loader; fills late images from element or host.
export function lateImagesBootJs(names: string[]): string {
  return `(function(){
  var names = ${JSON.stringify(names)}, waiting = Object.create(null), host = window.parent;
  var state = window.__GAME_LATE_IMAGES__ = { loaded: 0, total: 0, done: 0, count: names.length };
  names.forEach(function(name) {
    var img = waiting[name] = window.__GAME_IMAGE_ELEMENTS__[name] = new Image();
    img.setAttribute('data-gk-image', name);
    img.__gkHandle = name;
    // Without a src it reads as complete, which GameKit takes as broken.
    Object.defineProperty(img, 'complete', { value: false, configurable: true });
  });
  function give(name, src) {
    var img = waiting[name];
    if (!img) return;
    delete waiting[name];
    delete img.complete;
    state.done++;
    img.src = typeof src === 'string' && src.indexOf('data:image/') === 0 ? src : 'data:,';
  }
  var node = document.getElementById('${LATE_IMAGES_ELEMENT_ID}'), text = node ? node.textContent.trim() : '';
  if (node) node.remove();
  if (text) {
    var all = JSON.parse(text);
    names.forEach(function(name) { give(name, all[name]); });
    return;
  }
  window.addEventListener('message', function(event) {
    var data = event.data;
    if (event.source !== host || !data || data.ns !== 'gdp') return;
    if (data.t === 'media:image') give(data.name, data.src);
    if (data.t === 'media:progress') { state.loaded = data.loaded; state.total = data.total; }
  });
  window.parent.postMessage({ ns: 'gdp', v: 1, t: 'media:hello' }, '*');
})();`;
}

// Cuts late images out of a document; null without any.
export function splitLateImages(html: string): { html: string; images: Array<[string, string]> } | null {
  const open = html.indexOf(OPEN);
  if (open < 0) return null;
  const from = open + OPEN.length;
  const to = html.indexOf(CLOSE, from);
  if (to < 0) return null;
  try {
    const parsed: unknown = JSON.parse(html.slice(from, to));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const images = Object.entries(parsed);
    if (images.length === 0 || !images.every((entry): entry is [string, string] => typeof entry[1] === 'string')) {
      return null;
    }
    return { html: html.slice(0, from) + html.slice(to), images };
  } catch {
    return null;
  }
}
