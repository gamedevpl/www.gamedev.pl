import { DELIVERY_FIXED_FILES, isDeliverablePath, isBinarySourcePath } from '@gamedevpl/contract';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import type { ApiClient } from './api.js';
import {
  changedPaths,
  fetchLatestTree,
  findCheckout,
  readBase,
  readCheckoutSlug,
  readGameContent,
  writeGameFiles,
} from './checkout.js';
import type { SyncResult, TreeFile } from './checkout-sync.js';
import { childEnv } from './delegate.js';
import { CliError, EXIT_INPUT, EXIT_REFUSED } from './exit-codes.js';
import { createIgnoreMatcher, type IgnoredHit, type IgnoreMatch } from './ignore.js';
import { kitPath } from './kit-install.js';
import { extractRelativeSpecifiers } from './publish-slice-imports.js';
import { sourceKitWarnings } from './source-kit-diagnostics.js';
import { gameSourcePath, gameSourceRoot, projectRuntimeRoot, sourceProject } from './source-project.js';
import { sourceSetupArgs } from './source-project-runtime.js';
import { verificationFilesHash, verificationSourceHash } from './verification-source.js';
import { VerificationError, type runLadder } from './verify.js';

const NON_CODE_FIXED = new Set<string>(DELIVERY_FIXED_FILES.filter((file) => file !== 'game.ts' && file !== 'sim.ts'));
const HOT_BEHAVIOR_PATTERN = /^game\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.ts$/;

export function parseEntryFlag(raw: string | boolean | undefined): string | undefined {
  if (raw === undefined || raw === false) return undefined;
  const value = raw === true ? 'publish.ts' : raw.trim();
  if (!value || value.includes('/') || value.includes('\\') || value.includes('..') || !value.endsWith('.ts')) {
    throw new CliError(
      `Invalid --entry file "${value}" — expected a top-level .ts file inside the game (e.g. publish.ts).`,
      EXIT_INPUT,
    );
  }
  return value;
}

type IgnoreFilter = (rel: string, directory?: boolean) => IgnoreMatch | null;

function createSliceIgnoreFilter(dest: string, slug: string): IgnoreFilter {
  const matcher = createIgnoreMatcher(dest);
  const prefix = gameSourcePath(dest, slug);
  const tracked = new Set(Object.keys(readBase(dest)?.files ?? {}).filter((p) => !p.split('/').includes('.git')));
  const isTracked = (rel: string, directory: boolean): boolean => {
    if (tracked.has(rel)) return true;
    if (!directory) return false;
    const dirPrefix = `${rel}/`;
    for (const name of tracked) if (name.startsWith(dirPrefix)) return true;
    return false;
  };
  const check = (rel: string, directory: boolean): IgnoreMatch | null => {
    if (rel.split('/').includes('.git')) return { source: 'git', pattern: '.git' };
    const match = matcher.ignored(`${prefix}/${rel}`, directory);
    return match && !isTracked(rel, directory) ? match : null;
  };
  return (rel: string, directory = false): IgnoreMatch | null => {
    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i += 1) {
      const parent = check(parts.slice(0, i).join('/'), true);
      if (parent) return parent;
    }
    return check(rel, directory);
  };
}

export function resolveDeliveryEntry(
  dest: string,
  slug: string,
  explicitEntry: string | undefined,
  full?: boolean,
): { entry?: string; auto?: boolean } {
  if (full && explicitEntry) {
    throw new CliError('Cannot combine --full with --entry.', EXIT_INPUT);
  }
  if (explicitEntry) return { entry: explicitEntry };
  if (full) return {};
  const sourceRoot = gameSourceRoot(dest, slug);
  if (!existsSync(sourceRoot) || lstatSync(sourceRoot).isSymbolicLink() || !lstatSync(sourceRoot).isDirectory()) {
    return {};
  }
  const abs = join(sourceRoot, 'publish.ts');
  let stat;
  try {
    stat = lstatSync(abs);
  } catch {
    return {};
  }
  if (!stat.isFile()) return {};
  if (createSliceIgnoreFilter(dest, slug)('publish.ts', false)) return {};
  if (!readFileSync(abs, 'utf8').trim()) return {};
  return { entry: 'publish.ts', auto: true };
}

export function deliveryVerificationHash(
  dest: string,
  slug: string,
  explicitEntry: string | undefined,
  full: boolean | undefined,
  expected?: { entry: string | undefined },
): string | null {
  const resolved = resolveDeliveryEntry(dest, slug, explicitEntry, full).entry;
  if (expected && resolved !== expected.entry) return null;
  return resolved
    ? verificationFilesHash(buildPublishSlice(dest, slug, resolved).files)
    : verificationSourceHash(dest, slug);
}

export function resolvePushTarget(
  requestedArg: string | undefined,
  cwd: string,
  flagSlug: string | null,
): { dest: string; slug: string } | null {
  const target = requestedArg ? resolve(cwd, requestedArg) : cwd;
  const sourceRoot = dirname(dirname(target));
  const generated = target === join(sourceRoot, '.gamedev/local') ? sourceProject(sourceRoot) : null;
  if (generated) {
    return { dest: sourceRoot, slug: flagSlug ?? generated.slug };
  }
  const directSlug = readCheckoutSlug(target);
  if (directSlug) {
    return { dest: target, slug: flagSlug ?? directSlug };
  }
  if (flagSlug && existsSync(join(target, 'games', flagSlug, 'SPEC.md'))) {
    return { dest: target, slug: flagSlug };
  }
  const project = sourceProject(target);
  if (project) {
    return { dest: target, slug: flagSlug ?? project.slug };
  }
  const here = findCheckout(target);
  const dest = here?.root ?? target;
  const slug = flagSlug ?? here?.slug ?? readCheckoutSlug(dest);
  return slug ? { dest, slug } : null;
}

function resolveLocalModule(
  sourceRoot: string,
  fromRel: string,
  specifier: string,
  overrides?: Map<string, TreeFile>,
  isIgnored?: IgnoreFilter,
): string | null {
  const joined = posix.normalize(posix.join(posix.dirname(fromRel), specifier));
  if (joined.startsWith('../') || joined === '..') {
    if (joined.includes('/shared/sim/')) return null;
    throw new CliError(`Import "${specifier}" from ${fromRel} escapes the game directory.`, EXIT_REFUSED);
  }
  const candidates: string[] = [];
  if (/\.(?:mjs|cjs|js)$/.test(joined)) {
    candidates.push(joined.replace(/\.(?:mjs|cjs|js)$/, '.ts'));
  } else if (joined.endsWith('.ts') || joined.endsWith('.json')) {
    candidates.push(joined);
  } else {
    candidates.push(`${joined}.ts`, `${joined}/index.ts`, `${joined}.json`);
  }
  for (const candidate of candidates) {
    if (overrides?.has(candidate)) return candidate;
    const abs = kitPath(sourceRoot, candidate);
    if (existsSync(abs) && lstatSync(abs).isFile()) {
      const ignored = isIgnored?.(candidate, false);
      if (ignored) {
        throw new CliError(
          `Module "${candidate}" imported by ${fromRel} is ignored (${ignored.pattern}). Unignore it or pass --full.`,
          EXIT_REFUSED,
        );
      }
      return candidate;
    }
  }
  throw new CliError(`Module "${specifier}" imported by ${fromRel} was not found.`, EXIT_REFUSED);
}

export function collectReachableModules(
  sourceRoot: string,
  entry: string,
  overrides?: Map<string, TreeFile>,
  extraRoots: string[] = [],
  isIgnored?: IgnoreFilter,
): string[] {
  const entryAbs = kitPath(sourceRoot, entry);
  if (!overrides?.has('game.ts')) {
    if (!existsSync(entryAbs) || !lstatSync(entryAbs).isFile()) {
      throw new CliError(`Entry file "${entry}" was not found in ${sourceRoot}.`, EXIT_INPUT);
    }
    const ignoredEntry = isIgnored?.(entry, false);
    if (ignoredEntry) {
      throw new CliError(`Entry file "${entry}" is ignored (${ignoredEntry.pattern}).`, EXIT_REFUSED);
    }
  }
  const visited = new Set<string>([entry]);
  const queue = [entry];
  for (const root of extraRoots) {
    if (!overrides?.has(root)) {
      const abs = kitPath(sourceRoot, root);
      if (!existsSync(abs) || !lstatSync(abs).isFile()) {
        throw new CliError(`Manifest module "${root}" was not found in ${sourceRoot}.`, EXIT_REFUSED);
      }
      const ignoredRoot = isIgnored?.(root, false);
      if (ignoredRoot) {
        throw new CliError(
          `Manifest module "${root}" is ignored (${ignoredRoot.pattern}). Unignore it or pass --full.`,
          EXIT_REFUSED,
        );
      }
    }
    if (!visited.has(root)) {
      visited.add(root);
      queue.push(root);
    }
  }
  if (overrides) {
    for (const rel of overrides.keys()) {
      if (rel.endsWith('.ts') && rel !== 'game.ts' && !visited.has(rel)) {
        visited.add(rel);
        queue.push(rel);
      }
    }
  }
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (!current.endsWith('.ts')) continue;
    const content =
      current === entry
        ? (overrides?.get('game.ts')?.content ?? readFileSync(entryAbs, 'utf8'))
        : (overrides?.get(current)?.content ?? readFileSync(kitPath(sourceRoot, current), 'utf8'));
    for (const specifier of extractRelativeSpecifiers(content)) {
      const target = resolveLocalModule(sourceRoot, current, specifier, overrides, isIgnored);
      if ((target === 'game.ts' || target === entry) && entry !== 'game.ts') {
        throw new CliError(
          `Module "${current}" imports ${target}, which collides with mapping --entry ${entry} onto game.ts — move shared code into a module under game/.`,
          EXIT_REFUSED,
        );
      }
      if (target && !visited.has(target)) {
        visited.add(target);
        queue.push(target);
      }
    }
  }
  visited.delete(entry);
  return [...visited].sort();
}

function collectOverrideFiles(
  sourceRoot: string,
  stem: string,
  binaryRasters: boolean,
  isIgnored: IgnoreFilter,
  ignoredHits: IgnoredHit[],
): TreeFile[] {
  const overrideRoot = kitPath(sourceRoot, stem);
  const files: TreeFile[] = [];
  if (!existsSync(overrideRoot) || !lstatSync(overrideRoot).isDirectory()) return files;
  const rootIgnored = isIgnored(stem, true);
  if (rootIgnored) {
    ignoredHits.push({ path: stem, source: rootIgnored.source, pattern: rootIgnored.pattern, directory: true });
    return files;
  }
  const visit = (rel: string): void => {
    const dir = rel ? join(overrideRoot, rel) : overrideRoot;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      const sourceRel = `${stem}/${next}`;
      const abs = join(overrideRoot, next);
      if (entry.isSymbolicLink()) continue;
      const match = isIgnored(sourceRel, entry.isDirectory());
      if (match) {
        ignoredHits.push({
          path: sourceRel,
          source: match.source,
          pattern: match.pattern,
          directory: entry.isDirectory(),
        });
        continue;
      }
      if (entry.isDirectory()) visit(next);
      else if (entry.isFile() && isDeliverablePath(next)) {
        files.push({ path: next, content: readGameContent(abs, next, binaryRasters) });
      }
    }
  };
  visit('');
  return files;
}

function parseManifestObject(gameJsonContent: string | undefined): Record<string, unknown> | null {
  if (!gameJsonContent) return null;
  try {
    const parsed: unknown = JSON.parse(gameJsonContent);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function manifestBinaryPaths(manifest: Record<string, unknown> | null): [string, string][] {
  return (['images', 'wasm'] as const).flatMap((field) => {
    const entries = manifest?.[field];
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return [];
    const kind = field === 'wasm' ? 'WASM' : 'Image';
    return Object.values(entries as Record<string, unknown>)
      .filter((v): v is string => typeof v === 'string' && isBinarySourcePath(v))
      .map((v): [string, string] => [kind, v]);
  });
}

function manifestHotBehavior(manifest: Record<string, unknown> | null): string | null {
  const behavior = (manifest?.hot as { behavior?: unknown } | undefined)?.behavior;
  return typeof behavior === 'string' && HOT_BEHAVIOR_PATTERN.test(behavior) ? behavior : null;
}

export function buildPublishSlice(
  dest: string,
  slug: string,
  entry: string,
): { files: TreeFile[]; entry: string; ignored: IgnoredHit[]; overrideDir?: string } {
  const sourceRoot = gameSourceRoot(dest, slug);
  const binaryRasters = gameSourcePath(dest, slug) === 'src';
  const isIgnored = createSliceIgnoreFilter(dest, slug);
  const ignored: IgnoredHit[] = [];
  const stem = entry.replace(/\.ts$/, '');
  const overrides = stem === 'game' ? [] : collectOverrideFiles(sourceRoot, stem, binaryRasters, isIgnored, ignored);
  const overrideMap = new Map(overrides.map((file) => [file.path, file]));

  const gameJsonAbs = kitPath(sourceRoot, 'GAME.json');
  const effectiveGameJson =
    overrideMap.get('GAME.json')?.content ??
    (!isIgnored('GAME.json', false) && existsSync(gameJsonAbs) && lstatSync(gameJsonAbs).isFile()
      ? readFileSync(gameJsonAbs, 'utf8')
      : undefined);
  const manifest = parseManifestObject(effectiveGameJson);
  const hotBehavior = manifestHotBehavior(manifest);

  const reachable = collectReachableModules(
    sourceRoot,
    entry,
    overrideMap,
    hotBehavior ? [hotBehavior] : [],
    isIgnored,
  );
  const map = new Map<string, TreeFile>();

  for (const fixed of NON_CODE_FIXED) {
    const abs = kitPath(sourceRoot, fixed);
    if (!existsSync(abs) || !lstatSync(abs).isFile()) continue;
    const match = isIgnored(fixed, false);
    if (match) {
      if (!overrideMap.has(fixed))
        ignored.push({ path: fixed, source: match.source, pattern: match.pattern, directory: false });
      continue;
    }
    map.set(fixed, { path: fixed, content: readGameContent(abs, fixed, binaryRasters) });
  }

  const entryContent = overrideMap.get('game.ts')?.content ?? readFileSync(kitPath(sourceRoot, entry), 'utf8');
  map.set('game.ts', { path: 'game.ts', content: entryContent });

  for (const mod of reachable) {
    if (mod === 'game.ts' || mod === entry) continue;
    if (!isDeliverablePath(mod)) continue;
    const override = overrideMap.get(mod);
    map.set(mod, override ?? { path: mod, content: readGameContent(kitPath(sourceRoot, mod), mod, binaryRasters) });
  }

  for (const file of overrides) {
    map.set(file.path, file);
  }

  for (const [kind, relPath] of manifestBinaryPaths(manifest)) {
    if (map.has(relPath)) continue;
    const abs = kitPath(sourceRoot, relPath);
    if (!existsSync(abs) || !lstatSync(abs).isFile()) continue;
    const match = isIgnored(relPath, false);
    if (match)
      throw new CliError(`${kind} "${relPath}" declared in GAME.json is ignored (${match.pattern}).`, EXIT_REFUSED);
    map.set(relPath, { path: relPath, content: readGameContent(abs, relPath, binaryRasters) });
  }

  const files = [...map.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files, entry, ignored, ...(overrides.length > 0 ? { overrideDir: stem } : {}) };
}

export async function inspectPublishSlice(
  api: ApiClient,
  slug: string,
  sliced: TreeFile[],
): Promise<{ sync: SyncResult; tree: { version: string; files: TreeFile[] }; ignored: [] }> {
  const tree = await fetchLatestTree(api, slug);
  const diff = changedPaths(sliced, tree.files);
  const sync: SyncResult =
    diff.length === 0
      ? { kind: 'clean', version: tree.version, local: [], platform: [], conflict: [] }
      : { kind: 'local_only', version: tree.version, local: diff, platform: [], conflict: [] };
  return { sync, tree, ignored: [] };
}

export async function preparePublishSlice(input: {
  dest: string;
  slug: string;
  files: TreeFile[];
  run?: Parameters<typeof runLadder>[0]['run'];
  onStage?: (message: string) => void;
  abort?: AbortSignal;
}): Promise<string> {
  const setup = sourceSetupArgs(input.dest);
  if (setup) {
    if (input.run) {
      input.onStage?.('Preparing repository sources for verification');
      const prepared = input.run('npm', setup, input.dest, childEnv(process.env, ''));
      if ((prepared.status ?? 1) !== 0) {
        const detail = [prepared.stderr, prepared.stdout].filter(Boolean).join('\n');
        throw new VerificationError({ stage: 'typecheck', detail }, input.dest, undefined, input.slug);
      }
    } else if (input.abort || input.onStage) {
      const { prepareWorkspace } = await import('./prepare-workspace.js');
      await prepareWorkspace({
        cwd: input.dest,
        env: process.env,
        abort: input.abort ?? new AbortController().signal,
        write: input.onStage ?? (() => {}),
      });
    } else {
      const prepared = spawnSync('npm', setup, { cwd: input.dest, env: childEnv(process.env, ''), encoding: 'utf8' });
      if ((prepared.status ?? 1) !== 0) {
        const detail = [prepared.stderr, prepared.stdout].filter(Boolean).join('\n');
        throw new VerificationError({ stage: 'typecheck', detail }, input.dest, undefined, input.slug);
      }
    }
    sourceKitWarnings(input.dest).forEach((warning) => input.onStage?.(warning));
  }
  return stagePublishSlice(input.dest, input.slug, input.files);
}

const STAGE_SKIP = new Set([
  'games',
  'src',
  'dist',
  'artifacts',
  'gamedev.lock',
  'gamedev-kit.json',
  '.git',
  '.gamedev',
  '.gate-task-cache',
  '.gate-run',
  '.DS_Store',
]);

export function stagePublishSlice(dest: string, slug: string, files: TreeFile[]): string {
  const stageRoot = resolve(kitPath(dest, '.gamedev/publish-slice'));
  rmSync(stageRoot, { recursive: true, force: true });
  mkdirSync(join(stageRoot, 'games', slug), { recursive: true });

  const runtime = resolve(projectRuntimeRoot(dest));
  if (existsSync(runtime) && lstatSync(runtime).isDirectory()) {
    for (const entry of readdirSync(runtime, { withFileTypes: true })) {
      if (STAGE_SKIP.has(entry.name) || entry.name.startsWith('.gamedev-')) continue;
      const src = join(runtime, entry.name);
      const dst = join(stageRoot, entry.name);
      if (entry.isDirectory() || entry.isSymbolicLink()) {
        if (!existsSync(src)) continue;
        mkdirSync(dirname(dst), { recursive: true });
        symlinkSync(src, dst, statSync(src).isDirectory() ? 'dir' : undefined);
      } else if (entry.isFile()) {
        copyFileSync(src, dst);
      }
    }
  }

  writeGameFiles(stageRoot, slug, files, { binaryRasters: gameSourcePath(dest, slug) === 'src' });
  return stageRoot;
}

export function cleanupPublishSlice(dest: string, slug: string): void {
  rmSync(join(kitPath(dest, '.gamedev/publish-slice'), 'games', slug), { recursive: true, force: true });
}

export function formatDryRunLines(slug: string, files: TreeFile[], entry?: string, autoEntry?: boolean): string[] {
  const bytes = files.reduce((sum, file) => sum + Buffer.byteLength(file.content, 'utf8'), 0);
  const tag = entry ? ` (entry: ${entry}${autoEntry ? ', default — pass --full for all files' : ''})` : '';
  return [
    `dry-run ${slug}${tag}: ${files.length} file${files.length === 1 ? '' : 's'}, ${(bytes / 1024).toFixed(1)} KB`,
    ...files.map((file) => `  ${file.path}`),
  ];
}
