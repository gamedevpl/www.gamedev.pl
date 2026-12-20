import {
  GAME_LANDING_SOURCE_FILE as LANDING_SOURCE_FILE,
  gameLandingProblem,
  isLandingImagePath,
} from '@gamedevpl/contract';
import { landingImageBytes } from '../platform/landing-image.js';
import type { Store } from '../platform/store.js';
import { InvalidUploadError } from '../platform/upload-error.js';

// Only allowed games deliver a landing, and only a showable one.
export async function assertLandingDeliverable(
  store: Pick<Store, 'getLandingPagesConfig'>,
  slug: string,
  files: ReadonlyArray<{ path: string; content?: unknown; encoding?: 'utf8' | 'base64' }>,
): Promise<void> {
  const landing = files.find((file) => file.path.trim() === LANDING_SOURCE_FILE);
  const images = files.flatMap((file) => {
    const path = file.path.trim();
    return isLandingImagePath(path) ? [{ path, content: file.content }] : [];
  });
  if (!landing) {
    if (images.length) throw new InvalidUploadError('OG.png and FAVICON.png require LANDING.html.');
    return;
  }
  const config = await store.getLandingPagesConfig();
  if (!config?.pages?.[slug]) {
    throw new InvalidUploadError(
      `${LANDING_SOURCE_FILE}: ${slug} is not on the custom landing allowlist. ` +
        'Remove the file, or ask an operator to allow the game in the ops console.',
    );
  }
  for (const { path, content } of images) landingImageBytes(path, content);
  const html = landingText(landing);
  const problem = html === null ? 'it must be a UTF-8 text file' : gameLandingProblem(html);
  if (problem) throw new InvalidUploadError(`${LANDING_SOURCE_FILE} would never show: ${problem}.`);
}

function landingText(file: { content?: unknown; encoding?: 'utf8' | 'base64' }): string | null {
  if (typeof file.content !== 'string') return null;
  if (file.encoding !== 'base64') return file.content;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(file.content, 'base64'));
  } catch {
    return null;
  }
}
