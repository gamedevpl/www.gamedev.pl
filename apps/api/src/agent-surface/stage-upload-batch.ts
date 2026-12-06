// One upload contract per stage_upload_url batch, for every session.
import { AGENT_CHANNEL_ROUTES, isBinarySourcePath } from '@gamedevpl/contract';
import { canonicalAppBaseUrl } from '../platform/canonical-app-url.js';
import { maxStagedFileBytes, STAGE_TEXT_MAX_FILE_BYTES } from '../platform/raster-contract.js';
import { uploadRequest, UPLOAD_REQUEST_PROPS } from './upload-request.js';

// Paths hold no newline, so one token binds the list.
export const BATCH_PATH_SEPARATOR = '\n';

export const STAGE_UPLOAD_DESCRIPTION =
  'Stage new or fully rewritten source file(s) when you can make HTTP uploads yourself. ' +
  'Mints ONE upload contract for every path in `paths` (up to 50 per call), as data: `batch.url`, ' +
  '`batch.method`, `batch.headers` and `batch.paths`. Put the Authorization header in a shell variable or ' +
  'file once, then PUT each file to `batch.url` with `?path=<its path>` appended and exactly `batch.headers`; ' +
  'the same headers serve every listed path until expiresAt. The URL alone is not a credential, the ' +
  'Authorization header is. Each PUT applies the same validation as stage_source_file and returns the staging ' +
  'receipt only. `path` alone returns a single-file contract as `url`, `method` and `headers`. Then ' +
  'submit_sources({ fromStaged: true, … }). Use stage_source_file / patch_source_file when you have no shell.';

export const STAGE_UPLOAD_OUTPUT = {
  type: 'object',
  properties: {
    url: { type: 'string' },
    path: { type: 'string' },
    ...UPLOAD_REQUEST_PROPS,
    maxBytes: { type: 'number' },
    batch: {
      type: 'object',
      description: 'One contract for every listed path: PUT to url?path=<path> with headers.',
      properties: {
        url: { type: 'string' },
        ...UPLOAD_REQUEST_PROPS,
        paths: { type: 'array', items: { type: 'string' } },
        maxBytes: { type: 'number' },
      },
      required: ['url', 'method', 'headers', 'paths', 'maxBytes'],
    },
    expiresAt: { type: 'string' },
    expiresInSeconds: { type: 'number' },
    rejected: {
      type: 'array',
      description: 'Paths in this batch that were refused, with why. The rest are in batch.paths.',
      items: {
        type: 'object',
        properties: { path: { type: 'string' }, reason: { type: 'string' } },
        required: ['path', 'reason'],
      },
    },
  },
} as const;

export function stageUploadContract(token: string, paths: string[]) {
  return {
    url: `${canonicalAppBaseUrl()}${AGENT_CHANNEL_ROUTES.SOURCES_STAGE_UPLOAD}`,
    ...uploadRequest(token, paths.some(isBinarySourcePath) ? 'application/octet-stream' : 'text/plain; charset=utf-8'),
    paths,
    maxBytes: Math.max(STAGE_TEXT_MAX_FILE_BYTES, ...paths.map(maxStagedFileBytes)),
  };
}

// The PUT's path: the token's own, or a listed ?path=.
export function stagePutPath(bound: string, queried: string): string | null {
  const allowed = bound.split(BATCH_PATH_SEPARATOR).filter(Boolean);
  if (!queried) return allowed.length === 1 ? allowed[0]! : null;
  return allowed.includes(queried) ? queried : null;
}
