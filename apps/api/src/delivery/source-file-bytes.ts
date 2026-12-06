import {
  decodeBinarySourceContent,
  encodeRasterSourceContent,
  isBinarySourcePath,
  isWasmSourcePath,
  mimeForImagePath,
} from '../platform/raster-source.js';

export function sourceObjectBytes(path: string, content: string): Buffer {
  if (isBinarySourcePath(path)) return decodeBinarySourceContent(path, content);
  return Buffer.from(content, 'utf8');
}

export function sourceObjectContentType(path: string): string {
  if (isWasmSourcePath(path)) return 'application/wasm';
  return isBinarySourcePath(path) ? mimeForImagePath(path) : 'text/plain; charset=utf-8';
}

export function sourceFileContentFromObject(path: string, body: Buffer): string {
  return isBinarySourcePath(path) ? encodeRasterSourceContent(body) : body.toString('utf8');
}

export function sourceFileFromObject(
  path: string,
  body: Buffer,
): { path: string; content: string; encoding?: 'utf8' | 'base64' } {
  if (isBinarySourcePath(path)) {
    return { path, content: encodeRasterSourceContent(body), encoding: 'base64' };
  }
  return { path, content: body.toString('utf8') };
}

export function measureUploadedSourceBytes(path: string, content: string): number {
  if (isBinarySourcePath(path)) return decodeBinarySourceContent(path, content).byteLength;
  return Buffer.byteLength(content, 'utf8');
}

export function canonicalizeUploadedSource(file: { path: string; content: string }): {
  path: string;
  content: string;
  encoding?: 'utf8' | 'base64';
} {
  const path = file.path.trim();
  if (!isBinarySourcePath(path)) return { path, content: file.content };
  const bytes = decodeBinarySourceContent(path, file.content);
  return { path, content: encodeRasterSourceContent(bytes), encoding: 'base64' };
}
