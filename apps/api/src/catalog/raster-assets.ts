// Same shape as games-repo tools/lib/raster-assets.ts.
const HANDLE = /^[a-z][a-z0-9-]*$/;
const REL_PATH = /^(?:scenes|cast|images)\/[a-z0-9][a-z0-9/_-]*\.(?:png|webp)$/i;
const WASM_PATH = /^wasm\/[a-z0-9][a-z0-9/_-]*\.wasm$/i;
const MAX_WASM_ENTRIES = 8;

export type ImageManifest = Record<string, string>;
export type WasmManifest = Record<string, string>;

export function parseGameWasm(wasm: unknown): WasmManifest {
  if (wasm == null) return {};
  if (typeof wasm !== 'object' || Array.isArray(wasm)) {
    throw new Error('game manifest wasm must be an object of name → path');
  }
  const entries = Object.entries(wasm as Record<string, unknown>);
  if (entries.length > MAX_WASM_ENTRIES) {
    throw new Error(`game manifest wasm lists ${entries.length} modules; the cap is ${MAX_WASM_ENTRIES}`);
  }
  const out: WasmManifest = Object.create(null);
  for (const [name, relPath] of entries) {
    if (!HANDLE.test(name)) {
      throw new Error(`game wasm name "${name}" must be kebab-case`);
    }
    if (typeof relPath !== 'string' || !relPath) {
      throw new Error(`game declares wasm "${name}" with a non-string path`);
    }
    if (!WASM_PATH.test(relPath) || relPath.includes('..') || relPath.includes('//')) {
      throw new Error(`game wasm "${name}" path must be under wasm/ as a .wasm`);
    }
    out[name] = relPath;
  }
  return out;
}

export function parseGameImages(images: unknown): ImageManifest {
  if (images == null) return {};
  if (typeof images !== 'object' || Array.isArray(images)) {
    throw new Error('game manifest images must be an object of name → path');
  }
  const out: ImageManifest = {};
  for (const [name, relPath] of Object.entries(images as Record<string, unknown>)) {
    if (!HANDLE.test(name)) {
      throw new Error(`game image name "${name}" must be kebab-case`);
    }
    if (typeof relPath !== 'string' || !relPath) {
      throw new Error(`game declares image "${name}" with a non-string path`);
    }
    if (!REL_PATH.test(relPath) || relPath.includes('..') || relPath.includes('//')) {
      throw new Error(`game image "${name}" path must be under scenes/, cast/, or images/ as a .png or .webp`);
    }
    out[name] = relPath;
  }
  return out;
}

// Loader chrome while embedded bitmaps decode.
export function imageLoaderHtml(): string {
  return `    <style>
      .gk-load{position:fixed;inset:0;z-index:1100;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;margin:0;background:#0a0e12;color:#e6edf3;font:600 15px system-ui,sans-serif}
      .gk-load[hidden]{display:none}
      .gk-load-track{position:relative;width:min(220px,68vw);height:5px;border-radius:99px;background:rgba(255,255,255,.1);overflow:hidden}
      .gk-load-fill{width:38%;height:100%;border-radius:99px;background:#00e4ac;transition:width .2s linear;animation:gk-load-sweep 1.2s ease-in-out infinite}
      .gk-load-fill.is-det{animation:none}
      @keyframes gk-load-sweep{0%{transform:translateX(-110%)}100%{transform:translateX(280%)}}
      @media (prefers-reduced-motion:reduce){.gk-load-fill{transition:none;animation:none}}
    </style>
    <div id="gk-load" class="gk-load" role="status" aria-live="polite">
      <div class="gk-load-track"><div id="gk-load-fill" class="gk-load-fill"></div></div>
      <p data-i18n-en="Loading…" data-i18n-pl="Wczytywanie…">Loading…</p>
    </div>
`;
}

export function imageLoaderBootJs(names: string[]): string {
  return `(function(){
  var names = ${JSON.stringify(names)};
  var assets = window.__GAME_IMAGE_ASSETS__ || {};
  var els = window.__GAME_IMAGE_ELEMENTS__ = Object.create(null);
  var progress = window.__GAME_IMAGE_PROGRESS__ = { done: 0, total: names.length };
  function hide() {
    var node = document.getElementById('gk-load');
    if (node) node.hidden = true;
  }
  function tick() {
    var fill = document.getElementById('gk-load-fill');
    if (fill && progress.total && progress.done > 0) {
      fill.classList.add('is-det');
      fill.style.width = (100 * progress.done / progress.total) + '%';
    }
    if (progress.done >= progress.total) hide();
  }
  try {
    if (/[?&]capture=1(?:&|$)/.test(String(location.search || ''))) hide();
  } catch (e) {}
  if (!names.length) { hide(); return; }
  for (var i = 0; i < names.length; i++) {
    (function(name) {
      var img = new Image();
      img.setAttribute('data-gk-image', name);
      img.__gkHandle = name;
      img.onload = img.onerror = function() { progress.done++; tick(); };
      els[name] = img;
      img.src = assets[name];
    })(names[i]);
  }
  tick();
})();`;
}
