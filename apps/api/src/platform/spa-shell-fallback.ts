import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { CREATOR_NOT_FOUND, createCreatorShellStatus } from './creator-shell-status.js';
import { createLegalShell, type LegalShellOptions } from './legal-shell.js';
import { GAME_NOT_FOUND, GAME_WALLED, createSharePreviewShell, type SharePreviewShellOptions } from './share-meta.js';
import { isPrivateWorkspacePath } from './spa-path-kinds.js';
import { isKnownSpaShellPath, looksLikeStaticAsset } from './spa-paths.js';
import { STALE_ASSET_SCRIPT, wantsStaleAssetScript } from './stale-asset-recovery.js';

// The built shell and its legal fragments, read from the web build.
export function shellFileReaders(webDistDir: string): Pick<LegalShellOptions, 'readIndexHtml' | 'readLegalFragment'> {
  return {
    readIndexHtml: () => readFile(path.join(webDistDir, 'index.html'), 'utf8'),
    // Absent in an older build: the plain shell is served.
    readLegalFragment: (doc, locale) =>
      readFile(path.join(webDistDir, 'legal', `${doc}.${locale}.html`), 'utf8').catch(() => null),
  };
}

// Deep links boot with 200; unknown paths, missing games and creators, 404.
export function registerSpaShellFallback(
  app: FastifyInstance,
  options: SharePreviewShellOptions & { spectatorRoutes?: boolean } & Partial<
      Pick<LegalShellOptions, 'readLegalFragment'>
    >,
): void {
  const previewShell = createSharePreviewShell(options);
  const { readLegalFragment } = options;
  const legalShell = readLegalFragment
    ? createLegalShell({ readIndexHtml: options.readIndexHtml, readLegalFragment })
    : async () => null;
  const { store } = options;
  const creatorStatus = store ? createCreatorShellStatus(store) : async () => null;
  app.setNotFoundHandler(async (request, reply) => {
    if ((request.method !== 'GET' && request.method !== 'HEAD') || request.url.startsWith('/api')) {
      return reply.status(404).send({ error: 'not found' });
    }
    // A cached months-old shell asks for chunks we no longer keep.
    if (wantsStaleAssetScript(request)) {
      return reply.type('text/javascript; charset=utf-8').header('cache-control', 'no-store').send(STALE_ASSET_SCRIPT);
    }
    if (looksLikeStaticAsset(request.url)) {
      return reply.status(404).send({ error: 'not found' });
    }
    if (!isKnownSpaShellPath(request.url, options.spectatorRoutes)) {
      return reply.status(404).type('text/html').sendFile('index.html');
    }
    if (isPrivateWorkspacePath(request.url)) {
      return reply.status(200).type('text/html').header('x-robots-tag', 'noindex').sendFile('index.html');
    }
    // The SPA still boots its not-found panel; only the status differs.
    if ((await creatorStatus(request)) === CREATOR_NOT_FOUND) {
      return reply.status(404).type('text/html').sendFile('index.html');
    }
    // sendFile handles HEAD itself. Match GET headers for rendered HTML.
    const sendHtml = (html: string) => {
      reply.status(200).type('text/html; charset=utf-8').header('cache-control', 'no-cache');
      if (request.method === 'HEAD') return reply.header('content-length', Buffer.byteLength(html)).send();
      return reply.send(html);
    };
    // Policy and terms carry their text for script-less readers.
    const legal = await legalShell(request);
    if (legal) {
      reply.header('vary', 'Accept-Language');
      return sendHtml(legal);
    }
    const preview = await previewShell(request);
    if (preview === GAME_NOT_FOUND) {
      return reply.status(404).type('text/html').sendFile('index.html');
    }
    if (preview === GAME_WALLED) {
      return reply.status(200).type('text/html').header('x-robots-tag', 'noindex').sendFile('index.html');
    }
    if (preview) return sendHtml(preview);
    return reply.status(200).type('text/html').sendFile('index.html');
  });
}
