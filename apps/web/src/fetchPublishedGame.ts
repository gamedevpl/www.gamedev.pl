import {
  CATALOG_ORIENTATIONS,
  LATE_DOCUMENT_LENGTH_HEADER,
  LATE_IMAGES_TYPE,
  type CatalogOrientation,
  type LateImageLine,
} from '@gamedevpl/contract';
import { readResponseBody, type FetchProgress } from './fetchProgress.js';
import { LateImages } from './lateImages.js';
import type { PublishedGame } from './catalog.js';
import { draftPlayHeaders } from './draftPlayLink.js';

export type { FetchProgress };
export type GameFetchError = Error & { status?: number };

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

async function readApiErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.clone().json()) as { error?: unknown };
    if (typeof body?.error === 'string' && body.error.trim()) return body.error;
  } catch {
    // Non-JSON error bodies fall through to the status-based fallback.
  }
  return fallback;
}

function parseGame(text: string): PublishedGame {
  let body: PublishedGame;
  try {
    body = JSON.parse(text) as PublishedGame;
  } catch {
    throw new Error('Game response was malformed');
  }
  if (typeof body?.html !== 'string' || typeof body?.title !== 'string') {
    throw new Error('Game response was malformed');
  }
  const orientation = (CATALOG_ORIENTATIONS as readonly unknown[]).includes(body.orientation)
    ? (body.orientation as CatalogOrientation)
    : undefined;
  return orientation ? { ...body, orientation } : body;
}

async function requestGame(path: string, headers: Record<string, string>, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    const error = new Error(
      await readApiErrorMessage(response, `Game request failed (${response.status})`),
    ) as GameFetchError;
    error.status = response.status;
    throw error;
  }
  return response;
}

type FetchOptions = {
  onProgress?: (progress: FetchProgress) => void;
  signal?: AbortSignal;
  reviewVersion?: string;
  // Opts in to late images; called when they cannot be completed.
  onLateFailure?: (error: Error) => void;
};

const LATE_RETRIES = 3;
const LATE_RETRY_MS = 1_000;

// First line: the document. Each later line: one image.
async function readLines(
  response: Response,
  late: LateImages,
  onGame: (game: PublishedGame) => void,
  onProgress?: (progress: FetchProgress) => void,
): Promise<void> {
  const declared = Number(response.headers.get(LATE_DOCUMENT_LENGTH_HEADER));
  let documentEnd = 0;
  const rest = await readResponseBody(
    response,
    ({ loaded, total }) => {
      if (documentEnd === 0) onProgress?.({ loaded, total: declared > 0 ? declared : null });
      else late.report({ loaded: loaded - documentEnd, total: total === null ? null : total - documentEnd });
    },
    (line, end) => {
      if (documentEnd > 0) return late.add(JSON.parse(line) as LateImageLine);
      documentEnd = end;
      onGame(parseGame(line));
    },
  );
  if (rest || documentEnd === 0) throw new Error('Game response was malformed');
}

export async function fetchPublishedGame(slug: string, options?: FetchOptions): Promise<PublishedGame> {
  const { onProgress, signal, reviewVersion, onLateFailure } = options ?? {};
  const wantsLate = onLateFailure !== undefined && !reviewVersion;
  const path = reviewVersion
    ? `/api/review/games/${encodeURIComponent(slug)}?version=${encodeURIComponent(reviewVersion)}`
    : `/api/games/${encodeURIComponent(slug)}`;
  const headers = {
    ...(reviewVersion ? {} : draftPlayHeaders(slug)),
    ...(wantsLate ? { accept: `${LATE_IMAGES_TYPE}, application/json` } : {}),
  };
  const response = await requestGame(path, headers, signal);
  if (!wantsLate || !response.headers.get('content-type')?.startsWith(LATE_IMAGES_TYPE)) {
    return parseGame(await readResponseBody(response, onProgress));
  }

  const late = new LateImages();
  return new Promise<PublishedGame>((resolve, reject) => {
    let first: PublishedGame | null = null;
    const onGame = (game: PublishedGame) => {
      if (first && first.artifactVersion !== game.artifactVersion) throw new Error('The game changed while loading');
      first ??= game;
      resolve({ ...first, late });
    };
    const read = async () => {
      for (let tries = 0; ; tries += 1) {
        try {
          const next = tries === 0 ? response : await requestGame(path, headers, signal);
          return await readLines(next, late, onGame, first ? undefined : onProgress);
        } catch (error) {
          // Before the document the caller retries; after it, we do.
          if (!first || signal?.aborted || tries >= LATE_RETRIES) throw error;
          await new Promise((wake) => setTimeout(wake, LATE_RETRY_MS * 2 ** tries));
        }
      }
    };
    read().catch((error: Error) => {
      if (!first) reject(error);
      else if (!signal?.aborted) onLateFailure?.(error);
    });
  });
}
