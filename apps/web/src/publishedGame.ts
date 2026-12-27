import type { CatalogOrientation, GamePublisherIdentity } from '@gamedevpl/contract';
import type { LateImages } from './lateImages.js';

// Assembled by the API, ready for the sandboxed iframe srcDoc.
export interface PublishedGame {
  artifactVersion?: string;
  slug: string;
  title: string;
  html: string;
  orientation?: CatalogOrientation;
  publisher?: GamePublisherIdentity;
  // The game draws its own menu button; see docs/own-shell.md.
  ownShell?: true;
  // Images still arriving; the document starts without them.
  late?: LateImages;
}
