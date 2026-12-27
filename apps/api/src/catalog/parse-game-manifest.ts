import { parseAudioBank } from '../platform/audio-bank-manifest.js';
import { GAME_KIT_MODULES, type GameKitModuleName } from '../platform/games-repo-contract.js';
import { parseGameImages, parseGameWasm, type ImageManifest, type WasmManifest } from './raster-assets.js';

interface GameManifest {
  engine?: { modules?: unknown };
  audio?: { sounds?: unknown; music?: unknown; musicTracks?: unknown; bank?: unknown };
  images?: unknown;
  lateImages?: unknown;
  wasm?: unknown;
}

export interface ParsedGameManifest {
  modules: GameKitModuleName[];
  sounds: string[];
  music: string | null;
  musicTracks: string[];
  // Per-game clips; mirrors games-repo tools/lib/audio-bank.ts.
  bank: Record<string, string>;
  images: ImageManifest;
  lateImages: string[];
  wasm: WasmManifest;
}

function isKebabCaseName(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(value);
}

// Images a demo can start without, in the order they should arrive.
function parseLateImages(names: unknown, images: Record<string, string>): string[] {
  if (names === undefined) return [];
  if (!Array.isArray(names) || new Set(names).size !== names.length || !names.every(isKebabCaseName)) {
    throw new Error('game manifest contains invalid lateImages');
  }
  const unknown = names.find((name) => !Object.hasOwn(images, name));
  if (unknown) throw new Error(`game manifest lateImages names an undeclared image: ${unknown}`);
  return names;
}

export function parseGameManifest(source: string): ParsedGameManifest {
  const manifest = JSON.parse(source) as GameManifest;
  const modules = manifest.engine?.modules;
  if (
    !Array.isArray(modules) ||
    modules.some(
      (moduleName) =>
        typeof moduleName !== 'string' || !GAME_KIT_MODULES.some((allowedModule) => allowedModule === moduleName),
    )
  ) {
    throw new Error('game manifest contains invalid engine modules');
  }

  const expectedOrder = GAME_KIT_MODULES.filter((moduleName) => modules.includes(moduleName));
  if (new Set(modules).size !== modules.length || modules.join(',') !== expectedOrder.join(',')) {
    throw new Error('game manifest engine modules are duplicated or out of order');
  }

  const images = parseGameImages(manifest.images);
  const lateImages = parseLateImages(manifest.lateImages, images);
  const wasm = parseGameWasm(manifest.wasm);

  if (!modules.includes('audio')) {
    return {
      modules: modules as GameKitModuleName[],
      sounds: [],
      music: null,
      musicTracks: [],
      bank: {},
      images,
      lateImages,
      wasm,
    };
  }

  const sounds = manifest.audio?.sounds;
  if (
    !Array.isArray(sounds) ||
    sounds.length === 0 ||
    new Set(sounds).size !== sounds.length ||
    !sounds.every(isKebabCaseName)
  ) {
    throw new Error('game manifest contains invalid audio sounds');
  }

  const music = manifest.audio?.music;
  if (!isKebabCaseName(music)) {
    throw new Error('game manifest contains invalid audio music');
  }

  const rawTracks = manifest.audio?.musicTracks;
  let musicTracks: string[] = [];
  if (rawTracks !== undefined) {
    if (
      !Array.isArray(rawTracks) ||
      rawTracks.length === 0 ||
      new Set(rawTracks).size !== rawTracks.length ||
      !rawTracks.every(isKebabCaseName) ||
      rawTracks.includes(music)
    ) {
      throw new Error('game manifest contains invalid audio musicTracks');
    }
    musicTracks = rawTracks;
  }

  return {
    modules: modules as GameKitModuleName[],
    sounds,
    music,
    musicTracks,
    bank: parseAudioBank(manifest.audio?.bank),
    images,
    lateImages,
    wasm,
  };
}
