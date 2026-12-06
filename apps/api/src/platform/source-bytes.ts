import { decodeBinarySourceContent, isBinarySourcePath } from './raster-source.js';

export function sourceObjectBytes(path: string, content: string): Buffer {
  if (isBinarySourcePath(path)) return decodeBinarySourceContent(path, content);
  return Buffer.from(content, 'utf8');
}
