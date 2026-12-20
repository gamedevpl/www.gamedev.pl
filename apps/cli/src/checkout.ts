import { bindSourceProject, sourceProject, gameSourcePath, gameSourceRoot } from './source-project.js';
import { isDeliverablePath, isBinarySourcePath, isRawBinarySourcePath } from '@gamedevpl/contract';
import { withCheckoutWriter } from './workbench-lock.js';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync, lstatSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { cliUsage, gitRemoteUrl } from './bin-name.js';
import type { ApiClient } from './api.js';
import { CliError, EXIT_REFUSED } from './exit-codes.js';
import {
  classify,
  hashesOf,
  pathInside,
  readBase,
  writeBase,
  syncRefuse,
  type SyncResult,
  type TreeFile,
} from './checkout-sync.js';
import { createIgnoreMatcher, type IgnoredHit } from './ignore.js';
import { formatCheckoutIncoming, formatPatches, formatPullNotices, ignoredClashMessage } from './working-copy.js';
import { preparePullMerge } from './checkout-pull-merge.js';
import { pendingHistoryRoot } from './history-edit-files.js';
import { hasLocalMerge } from './local-change-store.js';
import { operationSummary, startLocalOperation } from './local-operation.js';
import { localWorkspace } from './local-workspace.js';
import { initializeGitCheckout } from './git-checkout.js';

export type { TreeFile, SyncResult } from './checkout-sync.js';
export type { IgnoredHit } from './ignore.js';
export { unreconciledMessage, formatSyncLines, syncRefuse, writeBase, readBase } from './checkout-sync.js';
export { formatWorkingCopy } from './working-copy.js';

export type DiffReport = SyncResult & {
  ignored: IgnoredHit[];
  patches: string[];
  incoming: IncomingIgnore;
  operation?: ReturnType<typeof operationSummary>;
};

export type IncomingIgnore = { blocked: string[]; absent: string[]; git: string[] };

export type VersionRow = {
  version: string;
  createdAt: string;
  sourceFiles: string[];
};

export function readCheckoutSlug(cwd: string): string | null {
  const path = join(cwd, '.gamedev-slug');
  return existsSync(path) ? readFileSync(path, 'utf8').trim() || null : (sourceProject(cwd)?.slug ?? null);
}

// Walk up, so any subdirectory of a checkout finds it.
export function findCheckout(cwd: string): { slug: string; root: string } | null {
  let dir = resolve(cwd);
  for (let depth = 0; depth < 40; depth += 1) {
    const sourceRoot = dirname(dirname(dir));
    const project = dir === join(sourceRoot, '.gamedev/local') ? sourceProject(sourceRoot) : null;
    if (project) return { slug: project.slug, root: sourceRoot };
    const slug = readCheckoutSlug(dir);
    if (slug) return { slug, root: dir };
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

function defaultRun(cmd: string, args: string[], cwd: string): void {
  const result = spawnSync(cmd, args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new CliError(result.stderr || `${cmd} failed`, EXIT_REFUSED);
}

function trackedPaths(dest: string): Set<string> {
  const tracked = new Set<string>();
  for (const path of Object.keys(readBase(dest)?.files ?? {})) {
    if (!path.split('/').includes('.git')) tracked.add(path);
  }
  return tracked;
}

function coversTracked(path: string, tracked: Set<string>): boolean {
  if (tracked.has(path)) return true;
  const prefix = `${path}/`;
  for (const name of tracked) {
    if (name.startsWith(prefix)) return true;
  }
  return false;
}

export function isRawDiskBinary(relativePath: string, binaryRasters: boolean): boolean {
  return isRawBinarySourcePath(relativePath) || (binaryRasters && isBinarySourcePath(relativePath));
}

export function readGameContent(path: string, relativePath: string, binaryRasters: boolean): string {
  return isRawDiskBinary(relativePath, binaryRasters)
    ? readFileSync(path).toString('base64')
    : readFileSync(path, 'utf8');
}

export function binarySourceBytes(file: TreeFile): Buffer {
  const compact = file.content.replace(/\s+/g, '');
  const bytes = Buffer.from(compact, 'base64');
  if (!compact || bytes.toString('base64') !== compact)
    throw new CliError(`Invalid base64 binary content: ${file.path}.`, EXIT_REFUSED);
  return bytes;
}

function scanGame(dest: string, slug: string): { files: TreeFile[]; ignored: IgnoredHit[] } {
  const root = gameSourceRoot(dest, slug);
  const files: TreeFile[] = [];
  const ignored: IgnoredHit[] = [];
  if (!existsSync(root)) return { files, ignored };
  const rootStat = lstatSync(root);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return { files, ignored };
  const matcher = createIgnoreMatcher(dest);
  const tracked = trackedPaths(dest);
  const prefix = gameSourcePath(dest, slug);
  const visit = (rel: string): void => {
    const dir = rel ? join(root, rel) : root;
    const dirStat = lstatSync(dir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return;
    for (const entry of readdirSync(dir)) {
      const nextRel = rel ? `${rel}/${entry}` : entry;
      const abs = join(dir, entry);
      const stat = lstatSync(abs);
      const directory = !stat.isSymbolicLink() && stat.isDirectory();
      // A link is recorded, never followed, so a later delete cannot escape.
      if (nextRel.split('/').includes('.git')) {
        ignored.push({ path: nextRel, source: 'git', pattern: '.git', directory: directory || entry === '.git' });
        continue;
      }
      const match = matcher.ignored(`${prefix}/${nextRel}`, directory);
      if (match && !coversTracked(nextRel, tracked)) {
        ignored.push({ path: nextRel, source: match.source, pattern: match.pattern, directory });
        continue;
      }
      // Undeliverable paths stay local: never staged, diffed or deleted.
      if (!directory && !isDeliverablePath(nextRel)) {
        ignored.push({ path: nextRel, source: 'not-game', pattern: '', directory: false });
        continue;
      }
      if (stat.isSymbolicLink()) {
        files.push({ path: nextRel, content: '' });
        continue;
      }
      if (directory) visit(nextRel);
      else if (stat.isFile()) files.push({ path: nextRel, content: readGameContent(abs, nextRel, prefix === 'src') });
    }
  };
  visit('');
  return { files, ignored };
}

export function localGameFiles(dest: string, slug: string): TreeFile[] {
  return scanGame(dest, slug).files;
}

export function ignoredGameFiles(dest: string, slug: string): IgnoredHit[] {
  return scanGame(dest, slug).ignored;
}

function ignoredUntracked(
  dest: string,
  slug: string,
  rel: string,
  tracked: Set<string>,
  matcher = createIgnoreMatcher(dest),
  isDirectory = false,
): boolean {
  if (rel.split('/').includes('.git')) return true;
  // Mirrors scanGame's not-game skip on the platform side.
  if (!isDirectory && !isDeliverablePath(rel)) return true;
  const match = matcher.ignored(`${gameSourcePath(dest, slug)}/${rel}`, isDirectory);
  return match !== null && !coversTracked(rel, tracked);
}

export function trackedTree(dest: string, slug: string, files: TreeFile[]): TreeFile[] {
  const tracked = trackedPaths(dest);
  const matcher = createIgnoreMatcher(dest);
  return files.filter((file) => !ignoredUntracked(dest, slug, file.path, tracked, matcher));
}

export function classifyIncoming(dest: string, slug: string, files: TreeFile[]): IncomingIgnore {
  const tracked = trackedPaths(dest);
  const matcher = createIgnoreMatcher(dest);
  const blocked: string[] = [];
  const absent: string[] = [];
  const git: string[] = [];
  const root = gameSourceRoot(dest, slug);
  const binaryRasters = gameSourcePath(dest, slug) === 'src';
  for (const file of files) {
    if (file.path.split('/').includes('.git')) {
      git.push(file.path);
      continue;
    }
    let abs: string;
    try {
      abs = pathInside(root, file.path);
    } catch {
      blocked.push(file.path);
      continue;
    }
    const parts = file.path.split('/');
    let parentBlocked = false;
    let acc = '';
    for (let p = 0; p < parts.length - 1; p += 1) {
      acc = acc ? `${acc}/${parts[p]}` : parts[p]!;
      const parentAbs = pathInside(root, acc);
      if (existsSync(parentAbs)) {
        const parentStat = lstatSync(parentAbs);
        if (parentStat.isSymbolicLink() || !parentStat.isDirectory()) {
          if (ignoredUntracked(dest, slug, acc, tracked, matcher, false)) {
            blocked.push(file.path);
            parentBlocked = true;
            break;
          }
        }
      }
    }
    if (parentBlocked) continue;

    const stat = existsSync(abs) ? lstatSync(abs) : null;
    const directory = stat !== null && !stat.isSymbolicLink() && stat.isDirectory();
    // Directories at file paths hold only not-game files; scanGame hid them.
    if (!directory && !ignoredUntracked(dest, slug, file.path, tracked, matcher, directory)) continue;
    if (!stat) {
      absent.push(file.path);
      continue;
    }
    if (stat.isSymbolicLink() || !stat.isFile() || readGameContent(abs, file.path, binaryRasters) !== file.content)
      blocked.push(file.path);
  }
  return {
    blocked: [...new Set(blocked)].sort(),
    absent: [...new Set(absent)].sort(),
    git: [...new Set(git)].sort(),
  };
}

export function changedPaths(local: TreeFile[], remote: TreeFile[]): string[] {
  const left = hashesOf(local);
  const right = hashesOf(remote);
  const names = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...names].filter((path) => left[path] !== right[path]).sort();
}

export async function fetchLatestTree(api: ApiClient, slug: string): Promise<{ version: string; files: TreeFile[] }> {
  const listed = await api.request<{ versions: VersionRow[] }>('GET', `/api/me/studio/games/${slug}/versions`);
  const latest = listed.versions[0];
  if (!latest) return { version: 'undelivered', files: [] };
  const tree = await api.request<{ version: string; files: TreeFile[] }>(
    'GET',
    `/api/me/studio/games/${slug}/versions/${latest.version}/tree`,
  );
  return { version: tree.version, files: tree.files };
}

export function writeGameFiles(
  dest: string,
  slug: string,
  files: TreeFile[],
  options?: { force?: boolean; binaryRasters?: boolean },
): void {
  const keep = new Set(files.map((file) => file.path));
  const root = gameSourceRoot(dest, slug);
  const binaryRasters = options?.binaryRasters || gameSourcePath(dest, slug) === 'src';
  const contents = files.map((file) =>
    isRawDiskBinary(file.path, binaryRasters) ? binarySourceBytes(file) : file.content,
  );
  for (const stale of localGameFiles(dest, slug)) {
    if (!keep.has(stale.path)) rmSync(pathInside(root, stale.path));
  }
  for (const [index, file] of files.entries()) {
    if (file.path.split('/').includes('.git')) continue;
    const abs = pathInside(root, file.path);
    if (options?.force) {
      let ancestor = root;
      for (const segment of file.path.split('/').slice(0, -1)) {
        ancestor = join(ancestor, segment);
        if (existsSync(ancestor)) {
          const stat = lstatSync(ancestor);
          if (stat.isSymbolicLink() || !stat.isDirectory()) {
            rmSync(ancestor, { force: true });
          }
        }
      }
    }
    mkdirSync(dirname(abs), { recursive: true });
    if (existsSync(abs)) {
      const stat = lstatSync(abs);
      if (stat.isSymbolicLink() || (options?.force && stat.isDirectory())) {
        rmSync(abs, { recursive: true, force: true });
      }
    }
    writeFileSync(abs, contents[index]!);
  }
}

export function assertCheckoutDestination(dest: string, slug: string): void {
  if (
    existsSync(dest) &&
    (lstatSync(dest).isSymbolicLink() ||
      !lstatSync(dest).isDirectory() ||
      readdirSync(dest).some((entry) => entry !== '.git'))
  ) {
    throw new CliError(
      'Checkout destination is not empty; your files were left untouched.',
      EXIT_REFUSED,
      `Choose another directory: ${cliUsage('checkout', `${slug} <new-directory>`)}`,
    );
  }
}

export async function checkoutGame(input: {
  api: ApiClient;
  slug: string;
  dest: string;
  fetchBuffer?: (url: string) => Promise<Buffer>;
  run?: (cmd: string, args: string[], cwd: string) => void;
  allowUndelivered?: boolean;
  git?: boolean;
}): Promise<{ dest: string; remote: string; notices: string[] }> {
  const run = input.run ?? defaultRun;
  assertCheckoutDestination(input.dest, input.slug);
  mkdirSync(input.dest, { recursive: true });
  const archive = input.fetchBuffer
    ? await input.fetchBuffer(`${input.api.origin}/api/me/studio/games/${input.slug}/workspace`)
    : await input.api.requestBytes(
        `/api/me/studio/games/${input.slug}/workspace${input.allowUndelivered ? '?allowUndelivered=true' : ''}`,
      );
  const tgz = join(input.dest, '.gamedev-workspace.tgz');
  writeFileSync(tgz, archive);
  try {
    run('tar', ['-xzf', '.gamedev-workspace.tgz'], input.dest);
    writeFileSync(join(input.dest, '.gamedev-slug'), input.slug);
  } finally {
    rmSync(tgz, { force: true });
  }
  const notices: string[] = [];
  try {
    const tree = await fetchLatestTree(input.api, input.slug);
    if (tree.version !== 'undelivered') {
      const incoming = classifyIncoming(input.dest, input.slug, tree.files);
      writeGameFiles(input.dest, input.slug, tree.files, { force: true });
      notices.push(...formatCheckoutIncoming(incoming));
    }
    writeBase(input.dest, tree.version, trackedTree(input.dest, input.slug, tree.files));
  } catch {
    const local = localGameFiles(input.dest, input.slug);
    if (local.length) writeBase(input.dest, 'archive', local);
  }
  const instructions = join(input.dest, 'AGENTS.md');
  const note =
    '\n## Playing this game\n\nWhen the creator asks to play, run `gamedevpl play` from this checkout. It opens a sandboxed local preview with automatic reload after successful builds. Repeating it reuses the server. `--no-open` prints the URL; `--stop` stops it. Errors preserve the last playable build. Playing never submits or publishes.\n';
  const previous = existsSync(instructions) ? readFileSync(instructions, 'utf8') : '';
  if (!previous.includes('## Playing this game')) writeFileSync(instructions, previous + note);
  if (input.git) await initializeGitCheckout({ api: input.api, root: input.dest });
  return { dest: input.dest, remote: gitRemoteUrl(input.slug), notices };
}

export async function inspectGame(input: { api: ApiClient; slug: string; dest: string }): Promise<{
  sync: SyncResult;
  tree: { version: string; files: TreeFile[] };
  ignored: IgnoredHit[];
}> {
  bindSourceProject(input.dest, input.slug);
  const tree = await fetchLatestTree(input.api, input.slug);
  const base = readBase(input.dest);
  const ignored = ignoredGameFiles(input.dest, input.slug);
  const local = localGameFiles(input.dest, input.slug);
  const remote = trackedTree(input.dest, input.slug, tree.files);
  const sync = classify({ local, remote, remoteVersion: tree.version, base });
  const incoming = classifyIncoming(input.dest, input.slug, tree.files);
  if (sync.kind === 'clean' && !incoming.blocked.length && !hasLocalMerge(input.dest)) {
    writeBase(input.dest, tree.version, remote);
  }
  const seen = new Set(ignored.map((hit) => hit.path));
  const remoteGit = tree.files
    .filter((file) => file.path.split('/').includes('.git') && !seen.has(file.path))
    .map((file) => ({ path: file.path, source: 'git' as const, pattern: '.git', directory: false }));
  return { sync, tree, ignored: [...ignored, ...remoteGit] };
}

async function pullGameUnlocked(input: {
  api: ApiClient;
  slug: string;
  dest: string;
  force?: boolean;
}): Promise<{ version: string; sync: SyncResult; kept: string[]; notices: string[] }> {
  if (pendingHistoryRoot(input.dest))
    throw new CliError('An interrupted history edit needs recovery: gamedevpl restore --recover', EXIT_REFUSED);
  const { sync, tree } = await inspectGame(input);
  const incoming = classifyIncoming(input.dest, input.slug, tree.files);
  if (incoming.blocked.length && !input.force) {
    throw new CliError(ignoredClashMessage(incoming.blocked), EXIT_REFUSED, cliUsage('pull', '--force'));
  }
  const notices = formatPullNotices(incoming, input.force === true);
  const kept: string[] = [];
  const tracked = trackedTree(input.dest, input.slug, tree.files);
  if (input.force) {
    writeGameFiles(input.dest, input.slug, tree.files, { force: true });
    writeBase(input.dest, tree.version, tree.files);
    return { version: tree.version, sync, kept: [], notices };
  }
  if (sync.kind === 'clean' || sync.kind === 'platform_only') {
    writeGameFiles(input.dest, input.slug, tracked);
    writeBase(input.dest, tree.version, tracked);
    return { version: tree.version, sync, kept, notices };
  }
  if (sync.kind === 'local_only') {
    writeBase(input.dest, tree.version, tracked);
    return { version: tree.version, sync, kept: sync.local, notices };
  }
  if (sync.kind === 'conflict') {
    const result = await preparePullMerge({
      ...input,
      version: tree.version,
      local: localGameFiles(input.dest, input.slug),
      remote: tracked,
      conflicts: sync.conflict,
    });
    if (result.conflicts.length) {
      const ws = localWorkspace(input.dest);
      if (ws.before.digest !== result.snapshot.digest || ws.identity !== result.identity)
        throw new CliError('Sources changed before conflict setup. Retry pull.', EXIT_REFUSED);
      startLocalOperation({
        ws,
        api: input.api,
        kind: 'pull',
        target: tracked,
        result: result.files,
        conflicts: result.conflicts,
        version: tree.version,
      });
      throw new CliError(
        'Pull conflicts are saved locally. Run gamedevpl resolve; then pull --continue or pull --abort.',
        EXIT_REFUSED,
      );
    }
    writeGameFiles(input.dest, input.slug, result.files);
    writeBase(input.dest, tree.version, tracked);
    if (result.merged.length) notices.push(`Auto-merged: ${result.merged.join(', ')}`);
    const reconciled = classify({
      local: result.files,
      remote: tracked,
      remoteVersion: tree.version,
      base: { version: tree.version, files: hashesOf(tracked) },
    });
    return { version: tree.version, sync: reconciled, kept: result.kept, notices };
  }
  if (sync.kind === 'both') {
    const localMap = new Map(localGameFiles(input.dest, input.slug).map((file) => [file.path, file]));
    const remoteMap = new Map(tracked.map((file) => [file.path, file]));
    const merged: TreeFile[] = [];
    const names = new Set([...localMap.keys(), ...remoteMap.keys()]);
    for (const path of names) {
      if (sync.local.includes(path)) {
        const file = localMap.get(path);
        if (file) merged.push(file);
        kept.push(path);
      } else if (remoteMap.has(path)) {
        merged.push(remoteMap.get(path)!);
      }
    }
    writeGameFiles(input.dest, input.slug, merged);
    writeBase(input.dest, tree.version, tracked);
    return { version: tree.version, sync, kept, notices };
  }
  const refused = syncRefuse(sync, 'pull');
  throw new CliError(refused.message, EXIT_REFUSED, refused.next);
}

export async function diffGame(input: { api: ApiClient; slug: string; dest: string }): Promise<DiffReport> {
  const { sync, tree, ignored } = await inspectGame(input);
  const patches = formatPatches(sync, localGameFiles(input.dest, input.slug), tree.files);
  const incoming = classifyIncoming(input.dest, input.slug, tree.files);
  return {
    ...sync,
    ignored,
    patches,
    incoming,
    ...(hasLocalMerge(input.dest) ? { operation: operationSummary(input.dest) } : {}),
  };
}

export function pullGame(input: Parameters<typeof pullGameUnlocked>[0]): ReturnType<typeof pullGameUnlocked> {
  return withCheckoutWriter(input.dest, () => pullGameUnlocked(input), { history: true });
}
