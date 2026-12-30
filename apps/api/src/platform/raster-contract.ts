import { DELIVERY_EXTRA_WASM_PATTERN, GAME_LANDING_MAX_BYTES } from '@gamedevpl/contract';

export const RASTER_ASSET_BUDGET_BYTES = 24 * 1024 * 1024;

export const RASTER_ASSET_MAX_FILE_BYTES = 3 * 1024 * 1024;

export const STAGE_TEXT_MAX_FILE_BYTES = 1_000_000;

export const WASM_ASSET_MAX_FILE_BYTES = 4 * 1024 * 1024;

export const WASM_ASSET_MAX_BASE64_CHARS = Math.ceil(WASM_ASSET_MAX_FILE_BYTES / 3) * 4;

export const STAGE_JSON_BODY_LIMIT_BYTES = WASM_ASSET_MAX_BASE64_CHARS + 64 * 1024;

// Covers the largest per-slug delivery budget (10 MiB) base64-encoded.
export const DELIVER_JSON_BODY_LIMIT_BYTES = Math.ceil((10 * 1024 * 1024 * 4) / 3) + 64 * 1024;

// A landing inlines its art, so it gets the landing ceiling.
const LANDING_PATH = 'LANDING.html';

export function maxStagedFileBytes(path: string): number {
  if (path === LANDING_PATH) return GAME_LANDING_MAX_BYTES;
  return DELIVERY_EXTRA_WASM_PATTERN.test(path) ? WASM_ASSET_MAX_FILE_BYTES : STAGE_TEXT_MAX_FILE_BYTES;
}

export function maxStagedContentChars(path: string): number {
  if (path === LANDING_PATH) return GAME_LANDING_MAX_BYTES;
  return DELIVERY_EXTRA_WASM_PATTERN.test(path) ? WASM_ASSET_MAX_BASE64_CHARS : STAGE_TEXT_MAX_FILE_BYTES;
}

export function withinStagedContentLimit(file: { path: string; content: string }): boolean {
  return file.content.length <= maxStagedContentChars(file.path);
}

export const STAGE_LIMITS = {
  maxFileBytes: maxStagedFileBytes,
  maxContentChars: maxStagedContentChars,
  withinLimit: withinStagedContentLimit,
  wasmMaxBytes: WASM_ASSET_MAX_FILE_BYTES,
  wasmMaxBase64Chars: WASM_ASSET_MAX_BASE64_CHARS,
  stageBodyBytes: STAGE_JSON_BODY_LIMIT_BYTES,
  deliverBodyBytes: DELIVER_JSON_BODY_LIMIT_BYTES,
} as const;

export const IMAGES_CONTRACT = {
  manifestField: 'images',
  windowAssetsName: '__GAME_IMAGE_ASSETS__',
  windowElementsName: '__GAME_IMAGE_ELEMENTS__',
  windowProgressName: '__GAME_IMAGE_PROGRESS__',
} as const;

export const WASM_CONTRACT = {
  manifestField: 'wasm',
  windowAssetsName: '__GAME_WASM_ASSETS__',
} as const;

export { DELIVERY_EXTRA_ASSET_PATTERN, DELIVERY_EXTRA_WASM_PATTERN } from '@gamedevpl/contract';
