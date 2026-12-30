import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { GamesStore } from './games-store.js';
import type { GateRunnerDeps } from './gate-runner.js';

const MAX_CACHE_VERSIONS = 8;
const LIST_VERSION_LIMIT = 20;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const SAFE_PNG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.png$/i;
const SAFE_MP4 = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.mp4$/i;
const OPTIONAL_OBJECT_SHEET = 'objects.png';
const HASH_SCRIPT = 'import { captureSourceHash } from "./tools/lib/media.ts"; console.log(captureSourceHash(process.argv[1]));';

export interface ReusableCaptureMetadata {
  sourceHash: string;
  requiredFiles: string[];
}

export type CaptureCacheResult =
  | { hit: true; reusedVersion: string; sourceHash: string; files: number }
  | { hit: false; reason: string };

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Accepts only complete video-bearing metadata matching capture freshness rules.
export function parseReusableCaptureMetadata(raw: Buffer): ReusableCaptureMetadata | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch {
    return null;
  }
  if (!isPlainRecord(parsed)) return null;
  if (parsed.formatVersion !== 1) return null;
  if (typeof parsed.sourceHash !== 'string' || !SHA256_HEX.test(parsed.sourceHash)) return null;
  if (!isPlainRecord(parsed.browser) || parsed.browser.errors !== 0) return null;
  if (!isPlainRecord(parsed.video) || typeof parsed.video.file !== 'string' || !SAFE_MP4.test(parsed.video.file)) {
    return null;
  }
  if (!isPlainRecord(parsed.captures)) return null;

  const entries = Object.values(parsed.captures);
  if (entries.length === 0) return null;
  const pngFiles: string[] = [];
  for (const entry of entries) {
    if (!isPlainRecord(entry) || typeof entry.file !== 'string' || !SAFE_PNG.test(entry.file)) return null;
    pngFiles.push(entry.file);
  }
  return { sourceHash: parsed.sourceHash, requiredFiles: [...new Set([...pngFiles, parsed.video.file])] };
}

function lastNonEmptyLine(output: string): string {
  const lines = output.split('\n').map((line) => line.trim());
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i]) return lines[i];
  }
  return '';
}

async function listCandidateVersions(store: GamesStore, slug: string, version: string): Promise<string[]> {
  const candidates: string[] = [version];
  const seen = new Set<string>(candidates);
  const versions = await store.listVersions(slug, { limit: LIST_VERSION_LIMIT }).catch(() => []);
  for (const manifest of versions) {
    if (candidates.length >= MAX_CACHE_VERSIONS) break;
    if (manifest.deliveryMode === 'preview' || seen.has(manifest.version)) continue;
    seen.add(manifest.version);
    candidates.push(manifest.version);
  }
  return candidates;
}

export async function seedCachedCaptureMedia(input: {
  store: GamesStore;
  run: GateRunnerDeps['run'];
  afterMaterialize?: GateRunnerDeps['afterMaterialize'];
  slug: string;
  version: string;
  harness: string;
  mediaRelPath: string;
  log?: (message: string) => void;
}): Promise<CaptureCacheResult> {
  try {
    const { store, run, afterMaterialize, slug, version, harness, mediaRelPath, log } = input;
    if (typeof store.listVersions !== 'function' || typeof store.getDerivedArtifact !== 'function') {
      return { hit: false, reason: 'store-unsupported' };
    }

    const candidates = await listCandidateVersions(store, slug, version);
    const metaBuffers = await Promise.all(
      candidates.map((candidate) =>
        store.getDerivedArtifact(slug, candidate, 'media/metadata.json').catch(() => null),
      ),
    );
    const validCandidates: Array<{ version: string; rawMetadata: Buffer; parsed: ReusableCaptureMetadata }> = [];
    for (let i = 0; i < candidates.length; i++) {
      const rawMetadata = metaBuffers[i];
      if (!rawMetadata) continue;
      const parsed = parseReusableCaptureMetadata(rawMetadata);
      if (parsed) validCandidates.push({ version: candidates[i], rawMetadata, parsed });
    }
    if (validCandidates.length === 0) return { hit: false, reason: 'no-candidates' };

    const hashResult = await run('node', ['--input-type=module', '--import', 'tsx', '-e', HASH_SCRIPT, slug], harness);
    const expectedHash = lastNonEmptyLine(hashResult.output);
    if (hashResult.code !== 0 || !SHA256_HEX.test(expectedHash)) {
      return { hit: false, reason: 'hash-failed' };
    }

    const match = validCandidates.find((candidate) => candidate.parsed.sourceHash === expectedHash);
    if (!match) {
      log?.(`capture cache miss for ${slug}@${version} (hash ${expectedHash.slice(0, 12)}, checked ${validCandidates.length})`);
      return { hit: false, reason: 'hash-mismatch' };
    }

    const wantsObjectSheet = !match.parsed.requiredFiles.includes(OPTIONAL_OBJECT_SHEET);
    const [requiredBodies, objectSheet] = await Promise.all([
      Promise.all(
        match.parsed.requiredFiles.map((file) =>
          store.getDerivedArtifact(slug, match.version, `media/${file}`).catch(() => null),
        ),
      ),
      wantsObjectSheet
        ? store.getDerivedArtifact(slug, match.version, `media/${OPTIONAL_OBJECT_SHEET}`).catch(() => null)
        : Promise.resolve(null),
    ]);

    const fileEntries: Array<[string, Buffer]> = [['metadata.json', match.rawMetadata]];
    for (let i = 0; i < match.parsed.requiredFiles.length; i++) {
      const body = requiredBodies[i];
      if (!body || body.length === 0) return { hit: false, reason: 'artifact-missing' };
      fileEntries.push([match.parsed.requiredFiles[i], body]);
    }
    if (objectSheet && objectSheet.length > 0) {
      fileEntries.push([OPTIONAL_OBJECT_SHEET, objectSheet]);
    }

    const mediaDir = path.join(harness, mediaRelPath);
    try {
      await mkdir(mediaDir, { recursive: true });
      await Promise.all(fileEntries.map(([name, body]) => writeFile(path.join(mediaDir, name), body)));
      await afterMaterialize?.(mediaDir);
    } catch {
      await rm(mediaDir, { recursive: true, force: true }).catch(() => {});
      return { hit: false, reason: 'write-failed' };
    }

    log?.(
      `capture cache hit for ${slug}@${version} (reused ${match.version}, ${fileEntries.length} files, hash ${expectedHash.slice(0, 12)})`,
    );
    return { hit: true, reusedVersion: match.version, sourceHash: expectedHash, files: fileEntries.length };
  } catch {
    return { hit: false, reason: 'error' };
  }
}
