import { gameSourcePath } from './source-project.js';
import { kitPath } from './kit-install.js';
import { withCheckoutWriter } from './workbench-lock.js';
import {
  isRecoveryReady,
  clearRecoveryReady,
  markRecoveryDelivery,
  reconcileRecoveryDelivery,
  matchingStaged,
  guardRecoverySession,
  recoveryPaths,
} from './recovery-state.js';
import { prepareDeliverySession, type DeliverySession } from './submit-session.js';
import type { ApiClient } from './api.js';
import { mkdirSync, existsSync, lstatSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { warnIfKitStale } from './submit-kit-warning.js';
import {
  inspectGame,
  ignoredGameFiles,
  localGameFiles,
  trackedTree,
  writeBase,
  fetchLatestTree,
  readGameContent,
  binarySourceBytes,
  isRawDiskBinary,
} from './checkout.js';
import { hashesOf, hashContent, CheckoutSyncError, type SyncResult, type TreeFile } from './checkout-sync.js';
import type { IgnoredHit } from './ignore.js';
import { formatIgnoredNotice } from './working-copy.js';
import { cliUsage } from './bin-name.js';
import { CliError, EXIT_REFUSED, EXIT_RED } from './exit-codes.js';
import { assertLadderGreen, runLadder, runLadderAsync } from './verify.js';
import { verificationFilesHash, verificationSourceHash } from './verification-source.js';
import {
  buildPublishSlice,
  cleanupPublishSlice,
  deliveryVerificationHash,
  formatDryRunLines,
  inspectPublishSlice,
  preparePublishSlice,
  resolveDeliveryEntry,
} from './publish-slice.js';
import { deliveryProgress } from './delivery-progress.js';
import { deliverySummary } from './delivery-summary.js';
import { deliveryValidationError, rejectedStagedPaths, type RejectedUpload } from './delivery-validation.js';

export type DeliverMode = 'preview' | 'publish';
type EntryMeta = { entry?: string; autoEntry?: boolean };

export type SubmitResult =
  | ({ kind: 'dry-run'; files: TreeFile[]; ignored: IgnoredHit[] } & EntryMeta)
  | ({ kind: 'nothing'; sync: SyncResult; ignored: IgnoredHit[] } & EntryMeta)
  | ({
      kind: 'delivered';
      sync: SyncResult;
      version: string;
      mode: DeliverMode;
      gateStarted: boolean;
      buildId?: string;
      staged: string[];
      files: TreeFile[];
      ignored: IgnoredHit[];
    } & EntryMeta);

type StageReply = { accepted?: boolean; error?: string; message?: string };

type DeliverReply = {
  accepted?: boolean;
  version?: string;
  mode?: DeliverMode;
  gateStarted?: boolean;
  buildId?: string;
  rejected?: string;
  category?: string;
  retryAfterSeconds?: number;
  error?: string;
  message?: string;
};

// Moderation reads SPEC.md and GAME.json, never your code.
function refusalError(delivered: DeliverReply): CliError | null {
  if (delivered.rejected === 'content_rejected') {
    return new CliError(
      `Delivery refused: the text in SPEC.md or GAME.json is not publishable here${
        delivered.category ? ` (${delivered.category})` : ''
      }.`,
      EXIT_REFUSED,
      'Rewrite the title, description or how-to-play, then push again. Your code was not read.',
    );
  }
  if (delivered.rejected === 'moderation_unavailable') {
    const wait =
      typeof delivered.retryAfterSeconds === 'number' && delivered.retryAfterSeconds > 0
        ? ` Retry in about ${delivered.retryAfterSeconds} seconds.`
        : '';
    return new CliError(
      'Delivery paused: the platform content check is down, not your game. Local files are unchanged.',
      EXIT_REFUSED,
      `Staged files are kept.${wait || ' Retry in a moment.'}`,
    );
  }
  return null;
}

async function stagePath(api: ApiClient, slug: string, file: TreeFile): Promise<void> {
  const body = await api.request<StageReply>('PUT', `/api/me/studio/games/${slug}/sources/stage`, {
    path: file.path,
    content: file.content,
  });
  if (body.accepted === false) {
    throw new CliError(body.error ?? body.message ?? 'stage was refused', EXIT_REFUSED);
  }
}

async function deletePath(api: ApiClient, slug: string, path: string): Promise<void> {
  const body = await api.request<StageReply>('POST', `/api/me/studio/games/${slug}/sources/stage/delete`, { path });
  if (body.accepted === false) {
    throw new CliError(body.error ?? body.message ?? 'delete was refused', EXIT_REFUSED);
  }
}

function mapHttpError(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  if (/Source storage is temporarily busy|storage_busy/.test(message))
    throw new CliError(
      'Upload paused because source storage is busy. Local files are unchanged.',
      EXIT_REFUSED,
      'Retry /push in this session, or gamedevpl push in your shell. Already staged files can be sent again.',
    );
  if (/agent_round|actively building/.test(message))
    throw new CliError(
      'Delivery is blocked by an open agent session. Local files are unchanged.',
      EXIT_REFUSED,
      'Use /submit --takeover to disconnect your own agent, or finish the active platform agent in Studio.',
    );
  if (/base_changed|newest build is no longer/.test(message))
    throw new CliError(
      'Delivery refused: the platform has a newer version than the one you compared against. Local files are unchanged.',
      EXIT_REFUSED,
      `Run ${cliUsage('pull')}, then deliver again.`,
    );
  if (/no_active_round|no round open/.test(message)) {
    throw new CliError('no round is open to deliver into — start one from Studio or the REPL', EXIT_REFUSED);
  }
  throw error instanceof CliError ? error : new CliError(message, EXIT_REFUSED);
}

async function submitGameUnlocked(input: {
  api: ApiClient;
  slug: string;
  dest: string;
  force?: boolean;
  publish?: boolean;
  takeover?: boolean;
  entry?: string;
  full?: boolean;
  dryRun?: boolean;
  summary?: string;
  expectedSession?: DeliverySession;
  rejectedUpload?: RejectedUpload;
  interactive?: boolean;
  run?: Parameters<typeof runLadder>[0]['run'];
  onProgress?: (message: string) => void;
  // Spinner overwrites its row, so warnings use this.
  warn?: (line: string) => void;
  abort?: AbortSignal;
}): Promise<SubmitResult> {
  const { entry, auto } = resolveDeliveryEntry(input.dest, input.slug, input.entry, input.full);
  const entryMeta: EntryMeta = { ...(entry ? { entry } : {}), ...(auto ? { autoEntry: true } : {}) };
  const sliced = entry ? buildPublishSlice(input.dest, input.slug, entry) : null;
  const ignored = () => (sliced ? sliced.ignored : ignoredGameFiles(input.dest, input.slug));
  if (input.dryRun) {
    const files = sliced ? sliced.files : localGameFiles(input.dest, input.slug);
    return { kind: 'dry-run', files, ...entryMeta, ignored: ignored() };
  }
  const inspect = () => (sliced ? inspectPublishSlice(input.api, input.slug, sliced.files) : inspectGame(input));
  const summary = deliverySummary(input.summary);
  const progress = deliveryProgress(input.onProgress);
  progress(
    'sources',
    auto ? 'Using publish.ts (pass --full for all files) — checking sources' : 'Checking platform sources',
  );
  let recovered = sliced ? false : isRecoveryReady(input.dest, input.slug);
  let first = await inspect();
  if (recovered && (await reconcileRecoveryDelivery(input.api, input.dest, input.slug, first.tree))) {
    writeBase(input.dest, first.tree.version, trackedTree(input.dest, input.slug, first.tree.files));
    clearRecoveryReady(input.dest);
    recovered = false;
    first = await inspect();
  }
  if (recovered) await guardRecoverySession(input.api, input.dest, input.slug, first.tree.version);
  if (
    first.sync.kind === 'clean' &&
    !recovered &&
    !input.rejectedUpload &&
    !input.publish &&
    !input.force &&
    !input.takeover
  ) {
    return {
      kind: 'nothing',
      sync: first.sync,
      ...entryMeta,
      ignored: ignored(),
    };
  }
  if (
    !input.force &&
    (first.sync.kind === 'conflict' || first.sync.kind === 'legacy' || first.sync.kind === 'platform_only')
  ) {
    throw new CheckoutSyncError(first.sync);
  }
  await warnIfKitStale(input);
  const onStage = (message: string) => progress('verify', message);
  const verifyCwd = sliced
    ? await preparePublishSlice({ ...input, files: sliced.files, onStage: input.onProgress ? onStage : undefined })
    : input.dest;
  const sourceHash = sliced ? verificationFilesHash(sliced.files) : verificationSourceHash(input.dest, input.slug);
  const verification = {
    cwd: verifyCwd,
    slug: input.slug,
    publish: input.publish === true,
    run: input.run,
    onStage,
  };
  const verify =
    input.onProgress || input.abort
      ? await runLadderAsync({ ...verification, abort: input.abort ?? new AbortController().signal })
      : runLadder(verification);
  input.abort?.throwIfAborted();
  assertLadderGreen(verify, verifyCwd, sourceHash, input.slug);
  if (deliveryVerificationHash(input.dest, input.slug, input.entry, input.full, { entry }) !== sourceHash)
    throw new CliError(
      'Sources changed during verification; result is stale. Nothing was sent.',
      EXIT_RED,
      'Run /verify or retry /push for the current files.',
    );

  progress('recheck', 'Rechecking platform sources after local checks');
  const latest = await inspect();
  if (!input.force && (latest.sync.kind === 'conflict' || (sliced && latest.tree.version !== first.tree.version))) {
    const conflict =
      latest.sync.kind === 'conflict'
        ? latest.sync
        : { ...latest.sync, kind: 'conflict' as const, conflict: latest.sync.local };
    throw new CheckoutSyncError(conflict, 'platform changed during verify — ');
  }
  if (
    latest.sync.kind === 'clean' &&
    !recovered &&
    !input.rejectedUpload &&
    !input.publish &&
    !input.force &&
    !input.takeover
  ) {
    return {
      kind: 'nothing',
      sync: latest.sync,
      ...entryMeta,
      ignored: ignored(),
    };
  }
  if (!input.force && latest.sync.kind === 'platform_only') {
    throw new CheckoutSyncError(latest.sync);
  }

  if (recovered) await guardRecoverySession(input.api, input.dest, input.slug, latest.tree.version);
  progress('session', 'Preparing delivery session');
  const takenOver = await prepareDeliverySession(input.api, input.slug, input.takeover, input.expectedSession);
  const uploaded = sliced ? sliced.files : localGameFiles(input.dest, input.slug);
  const remoteFiles = sliced ? latest.tree.files : trackedTree(input.dest, input.slug, latest.tree.files);
  const changedPaths =
    takenOver || recovered
      ? [
          ...new Set(
            [
              ...uploaded,
              ...remoteFiles,
              ...(recovered ? recoveryPaths(input.dest).map((path) => ({ path })) : []),
            ].map((file) => file.path),
          ),
        ].sort()
      : input.force
        ? changedPathsForced(uploaded, remoteFiles)
        : latest.sync.local;
  const retryPaths = await rejectedStagedPaths(input.api, input.slug, input.rejectedUpload);
  const paths = [...new Set([...changedPaths, ...retryPaths])].sort();
  let extra: string[] = [];
  progress('staged', 'Checking staged files');
  try {
    extra = await extraStagedPaths(input.api, input.slug, paths);
  } catch (error) {
    mapHttpError(error);
  }
  if (extra.length && !input.force) {
    throw new CliError(
      `Studio has unsent staged files (${extra.join(', ')}) — discard them in Studio, or pass --force`,
      EXIT_REFUSED,
    );
  }
  if (extra.length) {
    try {
      await input.api.request('POST', `/api/me/studio/games/${input.slug}/sources/stage/discard`, {});
      extra = await extraStagedPaths(input.api, input.slug, paths);
    } catch (error) {
      mapHttpError(error);
    }
    if (extra.length) {
      throw new CliError(
        `staged files remain after discard (${extra.join(', ')}) — drop them in Studio, then submit`,
        EXIT_REFUSED,
      );
    }
  }
  const snapshot = hashesOf(uploaded);
  const localMap = new Map(uploaded.map((file) => [file.path, file]));
  const staged: string[] = [];
  const matching = recovered ? await matchingStaged(input.api, input.slug, uploaded) : new Set<string>();
  progress('upload', paths.length ? `Uploading files 0/${paths.length}` : 'No changed files to upload');
  try {
    for (const [index, path] of paths.entries()) {
      const file = localMap.get(path);
      if (matching.has(path)) continue;
      progress('upload', `${file ? 'Uploading' : 'Deleting'} file ${index + 1}/${paths.length}: ${path}`);
      if (file) await stagePath(input.api, input.slug, file);
      else await deletePath(input.api, input.slug, path);
      staged.push(path);
    }
  } catch (error) {
    mapHttpError(error);
  }
  const mode: DeliverMode = input.publish ? 'publish' : 'preview';
  if (recovered) markRecoveryDelivery(input.dest, uploaded);
  let delivered: DeliverReply;
  try {
    progress('send', `Sending ${mode} — waiting for platform acceptance`);
    delivered = await input.api.request<DeliverReply>('POST', `/api/me/studio/games/${input.slug}/sources/deliver`, {
      mode,
      attestation: true,
      // Uploads are a diff against this version.
      ...(latest.tree.version === 'undelivered' ? {} : { baseVersion: latest.tree.version }),
      ...(summary ? { summary } : {}),
    });
  } catch (error) {
    const validation = deliveryValidationError(error, { files: uploaded, paths: staged }, input);
    if (validation) throw validation;
    mapHttpError(error);
  }
  if (!delivered.accepted) {
    const refusal = refusalError(delivered);
    if (refusal) throw refusal;
    throw new CliError(
      delivered.error ?? delivered.message ?? `delivery refused${delivered.rejected ? ` (${delivered.rejected})` : ''}`,
      EXIT_REFUSED,
    );
  }
  if (recovered) clearRecoveryReady(input.dest);
  const version = delivered.version ?? latest.sync.version;
  let files = uploaded;
  if (sliced) {
    cleanupPublishSlice(input.dest, input.slug);
  } else {
    try {
      progress('checkout', 'Delivery accepted — updating local checkout');
      const tree = await fetchLatestTree(input.api, input.slug);
      mergeDeliveredFiles(input.dest, input.slug, snapshot, tree.files);
      files = trackedTree(input.dest, input.slug, tree.files);
      writeBase(input.dest, tree.version, files);
    } catch {
      writeBase(input.dest, version, uploaded);
    }
  }
  return {
    kind: 'delivered',
    sync: latest.sync,
    version,
    mode,
    gateStarted: delivered.gateStarted === true,
    ...(delivered.buildId ? { buildId: delivered.buildId } : {}),
    ...entryMeta,
    staged,
    files,
    ignored: ignored(),
  };
}

function mergeDeliveredFiles(dest: string, slug: string, snapshot: Record<string, string>, fetched: TreeFile[]): void {
  const root = kitPath(dest, gameSourcePath(dest, slug));
  const binaryRasters = gameSourcePath(dest, slug) === 'src';
  const keep = new Set(trackedTree(dest, slug, fetched).map((file) => file.path));
  for (const file of fetched) {
    if (!keep.has(file.path) && !(file.path in snapshot)) continue;
    const abs = kitPath(root, file.path);
    const stat = existsSync(abs) ? lstatSync(abs) : undefined;
    if (stat && !stat.isFile()) continue;
    const now = stat ? hashContent(readGameContent(abs, file.path, binaryRasters)) : undefined;
    if (now !== snapshot[file.path]) continue;
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, isRawDiskBinary(file.path, binaryRasters) ? binarySourceBytes(file) : file.content);
  }
}

function extraStagedPaths(api: ApiClient, slug: string, planned: string[]): Promise<string[]> {
  return api
    .request<{ files?: Array<{ path: string; stagedBy?: string }>; deleted?: string[] }>(
      'GET',
      `/api/me/studio/games/${slug}/sources`,
    )
    .then((body) => {
      const overlay = [
        ...(body.files ?? []).filter((file) => file.stagedBy).map((file) => file.path),
        ...(body.deleted ?? []),
      ];
      return [...new Set(overlay)].filter((path) => !planned.includes(path)).sort();
    });
}

function changedPathsForced(local: TreeFile[], remote: TreeFile[]): string[] {
  const names = new Set([...local.map((file) => file.path), ...remote.map((file) => file.path)]);
  const left = new Map(local.map((file) => [file.path, file.content]));
  const right = new Map(remote.map((file) => [file.path, file.content]));
  return [...names].filter((path) => left.get(path) !== right.get(path)).sort();
}

export function formatSubmitLines(result: SubmitResult, slug: string): string[] {
  const ignored = formatIgnoredNotice(result.ignored);
  if (result.kind === 'dry-run') {
    return [...formatDryRunLines(slug, result.files, result.entry, result.autoEntry), ...ignored];
  }
  const entryNote = result.autoEntry ? ['using publish.ts (pass --full to upload all files)'] : [];
  if (result.kind === 'nothing') {
    return [...entryNote, `nothing to deliver — working copy matches ${result.sync.version}`, ...ignored];
  }
  const lines = [
    ...entryNote,
    `static ladder green`,
    `staged ${result.staged.length} file${result.staged.length === 1 ? '' : 's'}`,
    `delivery accepted ${slug} @ ${result.version} (${result.mode})`,
  ];
  if (result.gateStarted) {
    lines.push(
      result.buildId
        ? `gate started (${result.buildId}) — not published; an operator publishes`
        : 'gate started — not published; an operator publishes',
    );
  } else {
    lines.push('sources accepted but the gate did not start — a preview is not assembling');
  }
  return [...lines, ...ignored];
}

export function submitGame(input: Parameters<typeof submitGameUnlocked>[0]): ReturnType<typeof submitGameUnlocked> {
  const api = input.api;
  const delivery: typeof input = input.abort
    ? {
        ...input,
        api: {
          ...api,
          request: (method, path, body, signal) => api.request(method, path, body, signal ?? input.abort),
        },
      }
    : input;
  if (input.dryRun) return submitGameUnlocked(delivery);
  return withCheckoutWriter(input.dest, () => submitGameUnlocked(delivery));
}
