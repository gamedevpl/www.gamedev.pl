import type { GameLandingImage } from '@gamedevpl/contract';
import { carriesPixels, imageSize } from './image-size.js';
import { decodeRasterSourceContent } from './raster-source.js';
import { InvalidUploadError } from './upload-error.js';

export function landingImageBytes(path: GameLandingImage, content: unknown): Buffer {
  const [width, height] = path === 'OG.png' ? [1200, 600] : [64, 64];
  if (typeof content === 'string') {
    try {
      const bytes = decodeRasterSourceContent(path, content);
      const size = imageSize(bytes);
      if (size?.width === width && size.height === height && carriesPixels(bytes)) return bytes;
    } catch {
      // Give one actionable error for malformed deliveries.
    }
  }
  throw new InvalidUploadError(`${path} must be a ${width}×${height} PNG (base64, up to 3 MiB).`);
}
