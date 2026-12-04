import { decodeCanonicalBase64, InvalidBase64Error } from './canonical-base64.js';
import { RASTER_ASSET_MAX_FILE_BYTES, WASM_ASSET_MAX_FILE_BYTES } from './raster-contract.js';

export { isAudioBankSourcePath, isBinarySourcePath, isRasterSourcePath, isWasmSourcePath } from '@gamedevpl/contract';

export function mimeForImagePath(relPath: string): string {
  return relPath.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/png';
}

// Decode staged raster; content is canonical base64.
export function decodeRasterSourceContent(path: string, content: string): Buffer {
  let bytes: Buffer;
  try {
    bytes = decodeCanonicalBase64(content);
  } catch (error) {
    if (error instanceof InvalidBase64Error) {
      throw new Error(`${path} is not valid base64 — PNG/WebP must be sent as encoding=base64`, { cause: error });
    }
    throw error;
  }
  const name =
    path
      .split('/')
      .pop()
      ?.replace(/\.(?:png|webp)$/i, '') || 'image';
  assertImageFileSize(name, bytes.byteLength);
  assertImageSignature(name, path, bytes);
  return bytes;
}

export function encodeRasterSourceContent(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

function isPng(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function isWebp(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

// Reject junk or extension-mismatched image bytes.
export function assertImageSignature(name: string, relPath: string, bytes: Uint8Array): void {
  const prefix = `game image "${name}"`;
  if (relPath.toLowerCase().endsWith('.webp')) {
    if (!isWebp(bytes)) {
      throw new Error(`${prefix} is not a WebP (missing RIFF/WEBP signature)`);
    }
    return;
  }
  if (isJpeg(bytes)) {
    throw new Error(`${prefix} is a JPEG, not a PNG`);
  }
  if (!isPng(bytes)) {
    throw new Error(`${prefix} is not a PNG (missing signature)`);
  }
}

export function assertImageFileSize(name: string, bytes: number): void {
  if (bytes > RASTER_ASSET_MAX_FILE_BYTES) {
    throw new Error(
      `game image "${name}" is ${bytes} bytes; quantized PNG/WebP must stay under ${RASTER_ASSET_MAX_FILE_BYTES}`,
    );
  }
}

function isWasmBinary(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x61 &&
    bytes[2] === 0x73 &&
    bytes[3] === 0x6d &&
    bytes[4] === 0x01 &&
    bytes[5] === 0x00 &&
    bytes[6] === 0x00 &&
    bytes[7] === 0x00
  );
}

export function assertWasmBinary(name: string, bytes: Uint8Array): void {
  if (bytes.byteLength > WASM_ASSET_MAX_FILE_BYTES) {
    throw new Error(
      `game wasm "${name}" is ${bytes.byteLength} bytes; WebAssembly modules must stay under ${WASM_ASSET_MAX_FILE_BYTES}`,
    );
  }
  if (!isWasmBinary(bytes)) {
    throw new Error(`game wasm "${name}" is not a valid WebAssembly v1 binary (missing \\0asm header)`);
  }
}

export function decodeWasmSourceContent(path: string, content: string): Buffer {
  let bytes: Buffer;
  try {
    bytes = decodeCanonicalBase64(content);
  } catch (error) {
    if (error instanceof InvalidBase64Error) {
      throw new Error(`${path} is not valid base64 — WebAssembly binaries must be sent as encoding=base64`, {
        cause: error,
      });
    }
    throw error;
  }
  const name =
    path
      .split('/')
      .pop()
      ?.replace(/\.wasm$/i, '') || 'module';
  assertWasmBinary(name, bytes);
  return bytes;
}

export const AUDIO_BANK_MAX_FILE_BYTES = 640 * 1024;

// audio.bank clip: MPEG frame sync or ID3 tag must lead.
export function decodeAudioBankSourceContent(path: string, content: string): Buffer {
  let bytes: Buffer;
  try {
    bytes = decodeCanonicalBase64(content);
  } catch (error) {
    if (error instanceof InvalidBase64Error) {
      throw new Error(`${path} is not valid base64 — MP3 clips must be sent as encoding=base64`, { cause: error });
    }
    throw error;
  }
  if (bytes.length > AUDIO_BANK_MAX_FILE_BYTES) throw new Error(`${path} exceeds 640 KiB per MP3`);
  const frame = bytes[0] === 255 && (bytes[1]! & 224) === 224;
  if (!frame && bytes.toString('latin1', 0, 3) !== 'ID3') throw new Error(`${path} is not an MP3`);
  return bytes;
}

export function decodeBinarySourceContent(path: string, content: string): Buffer {
  const lower = path.toLowerCase();
  if (lower.endsWith('.wasm')) return decodeWasmSourceContent(path, content);
  if (lower.endsWith('.mp3')) return decodeAudioBankSourceContent(path, content);
  return decodeRasterSourceContent(path, content);
}
