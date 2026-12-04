import { isAudioBankSourcePath, isRasterSourcePath } from '@gamedevpl/contract';
import { decodeCanonicalBase64 } from './canonical-base64.js';
import { decodeRasterSourceContent } from './raster-source.js';

export function sourceObjectBytes(path: string, content: string): Buffer {
  if (isAudioBankSourcePath(path)) {
    const bytes = decodeCanonicalBase64(content);
    if (bytes.length > 640 * 1024) throw new Error(`${path} exceeds 640 KiB per MP3`);
    const frame = bytes[0] === 255 && (bytes[1]! & 224) === 224;
    if (!frame && bytes.toString('latin1', 0, 3) !== 'ID3') throw new Error(`${path} is not an MP3`);
    return bytes;
  }
  if (isRasterSourcePath(path)) return decodeRasterSourceContent(path, content);
  return Buffer.from(content, 'utf8');
}
