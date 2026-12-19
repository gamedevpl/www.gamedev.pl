import { GAME_LANDING_SOURCE_FILE as LANDING_SOURCE_FILE } from '@gamedevpl/contract';
import type { Store } from '../platform/store.js';
import { InvalidUploadError } from '../platform/upload-error.js';

// A landing is delivered only by games an operator allowed.
export async function assertLandingDeliverable(
  store: Pick<Store, 'getLandingPagesConfig'>,
  slug: string,
  files: ReadonlyArray<{ path: string }>,
): Promise<void> {
  if (!files.some((file) => file.path.trim() === LANDING_SOURCE_FILE)) return;
  const config = await store.getLandingPagesConfig();
  if (config?.pages?.[slug]) return;
  throw new InvalidUploadError(
    `${LANDING_SOURCE_FILE}: ${slug} is not on the custom landing allowlist. ` +
      'Remove the file, or ask an operator to allow the game in the ops console.',
  );
}
