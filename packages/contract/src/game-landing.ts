import { LANDING_DEPTHS, type LandingDepth } from './landing-stats.js';
import {
  ALL_RELEASE_STORES,
  RELEASE_STORES,
  type ReleaseChoice,
  type ReleaseStore,
  type StoreListings,
} from './store-releases.js';

// The delivered file, next to index.html.
export const GAME_LANDING_SOURCE_FILE = 'LANDING.html';

// The iframe attribute. No popups: outside links go through an `open` message.
export const GAME_LANDING_SANDBOX = 'allow-scripts';

// Header form: the URL opened directly is sandboxed too.
export const GAME_LANDING_CSP_HEADER =
  `sandbox ${GAME_LANDING_SANDBOX}; ` +
  "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline'; " +
  'img-src data: blob:; media-src data: blob:; font-src data:; ' +
  "connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";

// What Studio shows about a game's landing (members only).
export interface GameLandingStatus {
  // On the ops allowlist: may deliver LANDING.html.
  allowed: boolean;
  // The public page shows the published landing now.
  published: boolean;
  // Newest build that carries LANDING.html.
  latest: { version: string; createdAt: string } | null;
  // Public address under the owner's handle, or null.
  pagePath: string | null;
  listings?: StoreListings;
  canManageStores?: boolean;
  releaseCounts?: Partial<Record<ReleaseStore, number>>;
}

// Ceiling for one landing document.
export const GAME_LANDING_MAX_BYTES = 4 * 1024 * 1024;

// Why a landing never shows; delivery, preview and serving share it.
export function gameLandingProblem(html: string): string | null {
  const bytes = new TextEncoder().encode(html).byteLength;
  if (bytes > GAME_LANDING_MAX_BYTES) {
    const mib = (n: number) => `${(n / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MiB`;
    return `it is ${mib(bytes)} (${bytes} bytes), over the ${mib(GAME_LANDING_MAX_BYTES)} limit`;
  }
  if (!/^\s*<!doctype html\b/i.test(html)) return 'it must start with <!doctype html>';
  return null;
}

// Messages a landing posts to the page around it.
export const GAME_LANDING_MESSAGE_SOURCE = 'gamedev-landing';

// The hash key carrying the per-load nonce: `#gdpl-landing=<nonce>`.
export const GAME_LANDING_NONCE_KEY = 'gdpl-landing';

// Served first: one nonce-bound port per load; docs/game-landings.md.
export function gameLandingBootstrapScript() {
  return `<script>(function(){
  var m=/[#&]gdpl-landing=([A-Za-z0-9_-]{16,64})(?:&|$)/.exec(location.hash);
  if(!m||parent===window)return;
  var channel=new MessageChannel(),port=channel.port1,post=port.postMessage.bind(port),assign=Object.assign,taps=false;
  function tap(data){if(taps)parent.postMessage(assign({},data,{nonce:m[1]}),'*');else post(data);}
  Object.defineProperty(window,'gamedevLanding',{value:Object.freeze({send:function(message){
    var data=assign({},message,{source:'gamedev-landing'});
    if(data.type!=='scroll-depth'&&data.type!=='menu'&&data.type!=='menu-trigger'&&data.type!=='release-alert')(data.type==='open'?tap:post)(data);
  }}),writable:false,configurable:false});
  var button,heartbeat,releaseButton;
  var depth=0,scheduled=false,steps=${JSON.stringify(LANDING_DEPTHS)};
  document.addEventListener('scroll',function(){
    if(scheduled||depth===100||document.hidden)return;
    scheduled=true;
    requestAnimationFrame(function(){
      scheduled=false;
      var root=document.scrollingElement,range=root&&root.scrollHeight-root.clientHeight;
      if(!root||range<=0||root.scrollTop<=0)return;
      var percent=root.scrollTop>=range-1?100:100*root.scrollTop/range;
      for(var i=steps.length-1;i>=0;i--){
        if(percent>=steps[i]&&steps[i]>depth){
          depth=steps[i];
          post({source:'gamedev-landing',type:'scroll-depth',depth:depth});
          break;
        }
      }
    });
  },{passive:true});
  function setSaved(b,saved){
    var label=b.querySelector('[data-release-label]');
    if(label){
      if(label.dataset.original===undefined)label.dataset.original=label.textContent;
      label.textContent=saved?label.dataset.releaseLabel:label.dataset.original;
      if(b.dataset.storeName)b.setAttribute('aria-label',label.textContent+' · '+b.dataset.storeName);
    }
    b.toggleAttribute('data-saved',saved);
  }
  var alerts=[],upcoming=[],choices={};
  function enableAlerts(stores,live,openLabel,data){
    var missing=stores.slice(),groups=[];
    upcoming=stores.filter(function(x){return live.indexOf(x)<0;});
    var offered=data.allStores&&upcoming.length?stores.concat('${ALL_RELEASE_STORES}'):stores;
    document.querySelectorAll('button[data-gamedev-release]').forEach(function(b){
      var store=b.getAttribute('data-gamedev-release');
      var card=b.closest('[data-gamedev-store-card],.where-soon,.telegram.soon')||b;
      var group=card.closest('[data-gamedev-stores],.where-upcoming,.telegrams .upcoming,#telegrams .upcoming,.markets');
      if(group&&groups.indexOf(group)<0)groups.push(group);
      if(offered.indexOf(store)<0){card.style.setProperty('display','none','important');b.hidden=true;return;}
      missing=missing.filter(function(x){return x!==store;});
    });
    function make(tag,text){
      var el=document.createElement(tag);el.textContent=text;return el;
    }
    function secondary(b,store){
      var link=make('button',data.names[store]+' ↗');
      link.type='button';
      link.style.cssText='display:block;background:transparent;color:inherit;text-decoration:underline;border:none;font:inherit;font-weight:bold;cursor:pointer;min-height:44px;padding:4px 0';
      link.addEventListener('click',function(e){
        if(e.isTrusted)tap({source:'gamedev-landing',type:'release-alert',store:store,wishlist:true});
      });
      var name=document.getElementById('market-'+store);
      if(name&&name.parentElement){name.textContent='';name.appendChild(link);}
      else if(b.closest('.markets')){
        var row=make('div','');
        row.style.cssText='display:flex;align-items:stretch;border:1px solid #42616b;background:var(--ink);padding-left:12px;gap:8px;justify-content:space-between';
        var title=b.querySelector('span:not([data-release-label])');
        if(title)title.remove();
        b.dataset.storeName=data.names[store];b.setAttribute('aria-label',data.notify+' · '+data.names[store]);
        link.style.fontSize='14px';b.style.padding='10px';
        b.replaceWith(row);row.append(link,b);
      }else b.insertAdjacentElement('afterend',link);
    }
    if(missing.length&&data.names){
      var host=document.querySelector('[data-gamedev-stores]');
      if(!host){
        host=make('div','');
        host.style.cssText='display:flex;flex-wrap:wrap;justify-content:center;gap:12px;padding:20px;position:relative;';
        var footer=document.querySelector('footer');
        if(footer)footer.insertAdjacentElement('beforebegin',host);
        else document.body.appendChild(host);
      }
      missing.forEach(function(store){
        var b=make('button',data.names[store]+' · '), label=make('span',data.notify);
        b.type='button';b.dataset.gamedevRelease=store;
        b.style.cssText='font:inherit;font-weight:bold;color:inherit;cursor:pointer;background:transparent;border:2px solid currentColor;border-radius:8px;min-height:44px;padding:8px 14px';
        label.dataset.releaseLabel=data.savedLabel;b.appendChild(label);host.appendChild(b);
      });
    }
    groups.forEach(function(group){
      var enabled=Array.from(group.querySelectorAll('[data-gamedev-release]')).filter(function(b){
        return offered.indexOf(b.dataset.gamedevRelease)>=0;
      });
      if(!enabled.length){
        var block=group.matches('.markets')?group.closest('section'):null;
        (block||group).style.setProperty('display','none','important');
      }else if(enabled.some(function(b){return live.indexOf(b.dataset.gamedevRelease)>=0;})){
        var title=group.querySelector(':scope > h3,:scope > .act');
        if(title)title.textContent=data.storesLabel;
      }
    });
    document.querySelectorAll('button[data-gamedev-release]').forEach(function(b){
      var store=b.getAttribute('data-gamedev-release');
      if(offered.indexOf(store)<0)return;
      b.hidden=false;
      if(live&&live.indexOf(store)>=0){
        var label=b.querySelector('[data-release-label]');
        if(label)label.textContent=openLabel;
        var icon=b.querySelector('svg');
        if(icon)icon.remove();
      }else{
        if(data.wishlist&&data.wishlist.indexOf(store)>=0)secondary(b,store);
        alerts.push({button:b,store:store});
        b.setAttribute('aria-haspopup','dialog');
      }
      b.addEventListener('click',function(e){
        if(!e.isTrusted||b.disabled)return;
        releaseButton=b;
        (live.indexOf(store)>=0?tap:post)({source:'gamedev-landing',type:'release-alert',store:store});
      });
    });
  }
  function report(){
    var r=button.getBoundingClientRect(),style=getComputedStyle(button);
    var visible=button.isConnected&&!button.matches(':disabled')&&button.tabIndex>=0&&
      r.width>=44&&r.height>=44&&r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&
      style.visibility==='visible'&&Number(style.opacity)>0&&
      button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    post({source:'gamedev-landing',type:'menu-trigger',visible:visible});
    return visible;
  }
  port.onmessage=function(event){
    var data=event.data;
    if(data.type==='menu-init'&&data.taps===true)taps=true;
    if(data.type==='release-init'){
      enableAlerts(data.stores,data.live||[],data.openLabel,data);
    }else if(data.type==='release-state'){
      assign(choices,data.saved);
      choices['${ALL_RELEASE_STORES}']=upcoming.every(function(x){return choices[x]===true;});
      alerts.forEach(function(a){
        if(typeof choices[a.store]==='boolean')setSaved(a.button,choices[a.store]);
      });
    }else if(data.type==='release-close'&&releaseButton){
      if(typeof data.saved==='boolean')setSaved(releaseButton,data.saved);
      releaseButton.focus({preventScroll:true});
      releaseButton=null;
    }else if(data.type==='menu-init'&&!button){
      button=document.querySelector('button[type="button"][data-gamedev-menu]');
      if(!button)return;
      button.addEventListener('click',function(e){
        if(e.isTrusted&&report())post({source:'gamedev-landing',type:'menu'});
      });
      button.setAttribute('aria-expanded','false');
      button.setAttribute('aria-haspopup','menu');
      button.hidden=false;
      report();
      new IntersectionObserver(report,{threshold:1}).observe(button);
      new MutationObserver(report).observe(button,{attributes:true,attributeFilter:['disabled','hidden','style','class']});
      heartbeat=setInterval(report,2000);
    }else if(data.type==='visit'){
      var visit={};
      ['utmSource','utmMedium','utmCampaign'].forEach(function(k){if(typeof data[k]==='string')visit[k]=data[k];});
      window.dispatchEvent(new CustomEvent('gamedev-visit',{detail:Object.freeze(visit)}));
    }else if(data.type==='cover'){
      window.dispatchEvent(new CustomEvent('gamedev-cover',{detail:Object.freeze({on:data.on===true})}));
    }else if(data.type==='menu-state'&&button){
      button.setAttribute('aria-expanded',String(data.open));
      if(data.focus)button.focus({preventScroll:true});
    }
  };
  window.addEventListener('pagehide',function(){clearInterval(heartbeat);port.close();},true);
  parent.postMessage({source:'gamedev-landing',type:'port',nonce:m[1]},'*',[channel.port2]);
  if(document.currentScript)document.currentScript.remove();
})();</script>`;
}

// The stored document with the bootstrap ahead of its own scripts.
export function withGameLandingBootstrap(html: string): string {
  const head = /<head\b[^>]*>/i.exec(html);
  const at = head ? head.index + head[0].length : (/^<!doctype html[^>]*>/i.exec(html)?.[0].length ?? 0);
  return html.slice(0, at) + gameLandingBootstrapScript() + html.slice(at);
}

// The offered port, only when it carries the expected nonce.
export function gameLandingPortOffer(data: unknown, ports: readonly MessagePort[], nonce: string): MessagePort | null {
  if (typeof data !== 'object' || data === null || ports.length !== 1) return null;
  const raw = data as Record<string, unknown>;
  if (raw.source !== GAME_LANDING_MESSAGE_SOURCE || raw.type !== 'port') return null;
  return typeof raw.nonce === 'string' && raw.nonce === nonce ? ports[0]! : null;
}

export type GameLandingMessage =
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'scroll-depth'; depth: LandingDepth }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'ready' }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'menu-trigger'; visible: boolean }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'menu' }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'release-alert'; store: ReleaseChoice; wishlist?: boolean }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'play' }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'play-together' }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'navigate'; path: string }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'open'; url: string };

// Hosts a landing may open in a new tab: the game stores.
export const GAME_LANDING_OPEN_HOSTS: readonly string[] = ['apps.apple.com', 'play.google.com', 'store.epicgames.com'];

// YouTube Shorts a landing may open, pinned per game.
export const embeddedVideos: Readonly<Record<string, readonly string[]>> = {
  knights: ['https://www.youtube.com/shorts/yMgdR-wvRX4'],
  'neon-strike-cell': ['https://www.youtube.com/shorts/dhitpXjjNJA'],
  'trenchline-command': [
    'https://www.youtube.com/shorts/5UFV-vsfvqE',
    'https://www.youtube.com/shorts/zoMHy7OXfdY',
    'https://www.youtube.com/shorts/xJ1cjATYDZ4',
    'https://www.youtube.com/shorts/tR0ChEwun9U',
    'https://www.youtube.com/shorts/gv58H9rqja0',
    'https://www.youtube.com/shorts/clKmLbcVRuc',
    'https://www.youtube.com/shorts/EDjQCTh8JAw',
    'https://www.youtube.com/shorts/K38rWUw5YQc',
    'https://www.youtube.com/shorts/DAyeIYhMT5A',
    'https://www.youtube.com/shorts/gICgCIA1wOA',
    'https://www.youtube.com/shorts/0Zt6GtzhlnQ',
    'https://www.youtube.com/shorts/Nyw4tKq-M48',
    'https://www.youtube.com/shorts/FYWXqcW7Bc8',
    'https://www.youtube.com/shorts/M34o6HXtbPQ',
    'https://www.youtube.com/shorts/-wA_f3dcAjM',
    'https://www.youtube.com/shorts/8QzDxgcQmoA',
    'https://www.youtube.com/shorts/fu_kVwr-ry8',
    'https://www.youtube.com/shorts/4P_QiedQJqo',
    'https://www.youtube.com/shorts/ayok2elp9lM',
    'https://www.youtube.com/shorts/pknOnZd1ifk',
    'https://www.youtube.com/shorts/-N7Gf6T-bEM',
    'https://www.youtube.com/shorts/1zia4tGBlTc',
    'https://www.youtube.com/shorts/9bif4baYqDY',
    'https://www.youtube.com/shorts/4ousHGOsdMY',
    'https://www.youtube.com/shorts/jEZP64jOcqY',
    'https://www.youtube.com/shorts/jAFLOHhP4IY',
    'https://www.youtube.com/shorts/U5r9qN-A29M',
  ],
};

const YOUTUBE_SHORT_PATH = /^\/shorts\/[A-Za-z0-9_-]{11}$/;

// TikTok Minis a landing may open, pinned per game.
export const embeddedMinis: Readonly<Record<string, readonly string[]>> = {
  cozycraft: ['https://www.tiktok.com/minis/y332Sg20Nmj', 'https://www.tiktok.com/minis/to8gTQNvLmj'],
  'neon-grand-prix': ['https://www.tiktok.com/minis/4p99Ncw9Mmj', 'https://www.tiktok.com/minis/lz8jE5gqEmj'],
};

const TIKTOK_MINI_PATH = /^\/minis\/[A-Za-z0-9_-]{6,32}$/;

// A pinned Short of this game.
export function gameLandingVideoAllowed(slug: string, url: string): boolean {
  return embeddedVideos[slug]?.includes(url) ?? false;
}

// A pinned TikTok Mini of this game.
export function gameLandingMiniAllowed(slug: string, url: string): boolean {
  return embeddedMinis[slug]?.includes(url) ?? false;
}

// An https URL on an allowed host, normalized; else null.
export function gameLandingOpenUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 512) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (url.hostname === 'www.youtube.com') {
    return YOUTUBE_SHORT_PATH.test(url.pathname) && !url.search && !url.hash ? url.href : null;
  }
  if (url.hostname === 'www.tiktok.com') {
    return TIKTOK_MINI_PATH.test(url.pathname) && !url.search && !url.hash ? url.href : null;
  }
  return GAME_LANDING_OPEN_HOSTS.includes(url.hostname) ? url.href : null;
}

// Same-site paths only: one leading slash, no scheme or host.
const LANDING_NAVIGATE_PATH = /^\/(?![/\\])[A-Za-z0-9\-._~/%]*(?:\?[A-Za-z0-9\-._~=&%]*)?(?:#[A-Za-z0-9\-._~]*)?$/;

// The message, or null for anything else a frame might post.
export function parseGameLandingMessage(data: unknown): GameLandingMessage | null {
  if (typeof data !== 'object' || data === null) return null;
  const raw = data as Record<string, unknown>;
  if (raw.source !== GAME_LANDING_MESSAGE_SOURCE) return null;
  switch (raw.type) {
    case 'scroll-depth':
      return LANDING_DEPTHS.some((step) => raw.depth === step)
        ? { source: GAME_LANDING_MESSAGE_SOURCE, type: raw.type, depth: raw.depth as LandingDepth }
        : null;
    case 'release-alert':
      if (raw.store === ALL_RELEASE_STORES) {
        return { source: GAME_LANDING_MESSAGE_SOURCE, type: raw.type, store: ALL_RELEASE_STORES };
      }
      return typeof raw.store === 'string' && Object.hasOwn(RELEASE_STORES, raw.store)
        ? {
            source: GAME_LANDING_MESSAGE_SOURCE,
            type: raw.type,
            store: raw.store as ReleaseStore,
            ...(raw.wishlist === true ? { wishlist: true } : {}),
          }
        : null;
    case 'menu-trigger':
      return typeof raw.visible === 'boolean'
        ? { source: GAME_LANDING_MESSAGE_SOURCE, type: 'menu-trigger', visible: raw.visible }
        : null;
    case 'menu':
    case 'ready':
    case 'play':
    case 'play-together':
      return { source: GAME_LANDING_MESSAGE_SOURCE, type: raw.type };
    case 'navigate':
      return typeof raw.path === 'string' && raw.path.length <= 512 && LANDING_NAVIGATE_PATH.test(raw.path)
        ? { source: GAME_LANDING_MESSAGE_SOURCE, type: 'navigate', path: raw.path }
        : null;
    case 'open': {
      const url = gameLandingOpenUrl(raw.url);
      return url ? { source: GAME_LANDING_MESSAGE_SOURCE, type: 'open', url } : null;
    }
    default:
      return null;
  }
}

export * from './game-slug-alias.js';
