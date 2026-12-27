import { IMAGES_CONTRACT, WASM_CONTRACT } from '../platform/raster-contract.js';
import {
  assertImageFileSize,
  assertImageSignature,
  assertWasmBinary,
  decodeRasterSourceContent,
  decodeWasmSourceContent,
  mimeForImagePath,
} from '../platform/raster-source.js';
import { lateImagesBootJs, lateImagesHtml } from './late-images.js';
import { imageLoaderBootJs, imageLoaderHtml, type ImageManifest, type WasmManifest } from './raster-assets.js';

export async function resolveGameImageBytes(
  relative: string,
  name: string,
  overrides: Record<string, string> | undefined,
  noRefFallback: boolean | undefined,
  readRefBytes: () => Promise<Uint8Array | null>,
): Promise<Uint8Array | null> {
  if (overrides && Object.hasOwn(overrides, relative)) {
    try {
      return decodeRasterSourceContent(relative, overrides[relative]);
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'invalid raster';
      throw new Error(`game image "${name}" (${relative}): ${detail}`, { cause: error });
    }
  }
  if (noRefFallback) return null;
  return await readRefBytes();
}

export async function bakeGameImageAssets(
  images: ImageManifest,
  readBytes: (relPath: string, name: string) => Promise<Uint8Array | null>,
  lateNames: readonly string[] = [],
): Promise<{ assetChunk: string; bootJs: string; loaderHtml: string } | null> {
  const imageNames = Object.keys(images);
  if (imageNames.length === 0) return null;
  const imageAssets: Record<string, string> = {};
  for (const name of imageNames) {
    const relPath = images[name];
    const bytes = await readBytes(relPath, name);
    if (!bytes) {
      throw new Error(`game image "${name}" not found: ${relPath}`);
    }
    assertImageFileSize(name, bytes.byteLength);
    assertImageSignature(name, relPath, bytes);
    imageAssets[name] = `data:${mimeForImagePath(relPath)};base64,${Buffer.from(bytes).toString('base64')}`;
  }
  const late = lateNames.filter((name) => Object.hasOwn(imageAssets, name));
  const lateImages = Object.fromEntries(late.map((name) => [name, imageAssets[name]]));
  // The name stays listed, so GameKit.images still knows it.
  for (const name of late) imageAssets[name] = '';
  const early = imageNames.filter((name) => !late.includes(name));
  return {
    assetChunk: `window.${IMAGES_CONTRACT.windowAssetsName} = Object.freeze(${JSON.stringify(imageAssets)});`,
    bootJs: late.length ? `${imageLoaderBootJs(early)}\n${lateImagesBootJs(late)}` : imageLoaderBootJs(early),
    loaderHtml: imageLoaderHtml() + (late.length ? lateImagesHtml(lateImages) : ''),
  };
}

export async function resolveGameWasmBytes(
  relative: string,
  name: string,
  overrides: Record<string, string> | undefined,
  noRefFallback: boolean | undefined,
  readRefBytes: () => Promise<Uint8Array | null>,
): Promise<Uint8Array | null> {
  if (overrides && Object.hasOwn(overrides, relative)) {
    try {
      return decodeWasmSourceContent(relative, overrides[relative]);
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'invalid wasm';
      throw new Error(`game wasm "${name}" (${relative}): ${detail}`, { cause: error });
    }
  }
  if (noRefFallback) return null;
  return await readRefBytes();
}

export async function bakeGameWasmAssets(
  wasm: WasmManifest,
  readBytes: (relPath: string, name: string) => Promise<Uint8Array | null>,
): Promise<{ assetChunk: string } | null> {
  const names = Object.keys(wasm);
  if (names.length === 0) return null;
  const wasmAssets: Record<string, string> = {};
  for (const name of names) {
    const relPath = wasm[name];
    const bytes = await readBytes(relPath, name);
    if (!bytes) {
      throw new Error(`game wasm "${name}" not found: ${relPath}`);
    }
    assertWasmBinary(name, bytes);
    wasmAssets[name] = Buffer.from(bytes).toString('base64');
  }
  return {
    assetChunk: `window.${WASM_CONTRACT.windowAssetsName} = Object.freeze(${JSON.stringify(wasmAssets)});`,
  };
}
