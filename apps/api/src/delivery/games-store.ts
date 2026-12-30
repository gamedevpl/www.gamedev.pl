import { runTrashWorkflow } from './purge-game-objects.js';
import { retryStorageRequest, type StorageRetryOptions } from './storage-read-retry.js';
import { retryStorageWrite } from './storage-write-retry.js';
import { listStoredVersions } from './stored-version-history.js';
import { deliveryPathRefusal, isRetiredDeliveryPath, type DeliveryMode } from '@gamedevpl/contract';
import { randomBytes } from 'node:crypto';
import { isPublishableMode } from '../platform/publication-state.js';
import { GameManifestUploadError, InvalidUploadError, type PreflightRefusalKind } from '../platform/upload-error.js';
import { manifestModulesProblem } from './manifest-modules-problem.js';
import { GoogleAuth } from 'google-auth-library';
import {
  DELIVERY_FIXED_FILES,
  DELIVERY_MAX_FILES,
  DELIVERY_MAX_UPLOAD_BYTES,
  SOURCE_GRAPH_BUDGET_BYTES,
  deliveryMaxUploadBytesFor,
  missingModuleDependency,
} from '../platform/games-repo-contract.js';
import type { GateProgress, GateProgressStage } from './gate-progress.js';
import { applyGateVerdict, applyPreviewGateVerdict, applyHealthVerdict } from './version-verdict.js';
import { hasPlayableHowToPlay, howToPlayShapeProblem } from '../platform/how-to-play.js';
import { forbiddenIndexHtmlWriteReason } from '../platform/delivery-path-guard.js';
import { maxStagedFileBytes } from '../platform/raster-contract.js';
import {
  canonicalizeUploadedSource,
  measureUploadedSourceBytes,
  sourceFileContentFromObject,
  sourceFileFromObject,
  sourceObjectBytes,
  sourceObjectContentType,
} from './source-file-bytes.js';
import { parseKitSidecar } from '../platform/kit-registry.js';
import { KIT_REGISTRY_OBJECT, parseKitRegistry, type KitRegistry } from '../platform/kit-window.js';
import {
  findUnresolvedSourceLinks,
  formatSourceLinkError,
  sourceFilesToMap,
  type KitSharedLookup,
} from './source-link-check.js';
import { BANNED_ANY_GUIDANCE, describeBannedAnyFinding, findBannedAnyUsages } from './ts-any-scan.js';
import { missingFreshEditorFile } from './editor-upload-requirements.js';
import { editorUploadProblem } from './editor-upload-validation.js';

export { forbiddenDeliveryPathReason, forbiddenIndexHtmlWriteReason } from '../platform/delivery-path-guard.js';

export type { GateProgress } from './gate-progress.js';

export const ALLOWED_SOURCE_FILES = DELIVERY_FIXED_FILES;

/** Mirrors the games repo's own slug rule, so a name valid here is valid there. */
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

/**
 * Total bytes one upload may carry. Comfortably above a real game's sources (the largest
 * in the catalog is a few hundred KB of TypeScript) and far below anything that would
 * make a rogue upload interesting as a storage attack.
 */
export const MAX_UPLOAD_BYTES = DELIVERY_MAX_UPLOAD_BYTES;
/** Cap on files per delivery. Aligned with the MCP `submit_sources` schema; the
 * byte budget (`MAX_UPLOAD_BYTES`) and filename allowlist still bound abuse. */
export const MAX_UPLOAD_FILES = DELIVERY_MAX_FILES;

// Scan every source tree the bake/play/seed bundlers can accept.
const MAX_SCANNED_DELIVERY_BYTES = SOURCE_GRAPH_BUDGET_BYTES;

export interface SourceFile {
  path: string;
  content: string;
  // Raster content is base64 of file bytes, never UTF-8.
  encoding?: 'utf8' | 'base64';
}

/**
 * Delivery lane. Preview is the vibe-coding loop (typecheck→smoke→build, no TRACE).
 * Publish is the sealed candidate the full gate judges for ready_for_review.
 *
 * `proposal` is a sealed candidate somebody who does not own the game delivered. It runs
 * the same full gate as a publish — the reviewer has to be able to play it — but it is
 * refused by every path that could make a version live, forever: accepting one starts the
 * owner's own round instead. The guard is a stored fact rather than a lookup, so a
 * publish path that forgot to consult the proposal registry would still be safe.
 */
export type { DeliveryMode } from '@gamedevpl/contract';

export { isPublishableMode };

export { InvalidUploadError, type PreflightRefusalKind };

/** Staging manifest lost a race — caller should re-read and retry. */
export class StagingGenerationMismatchError extends Error {
  constructor(message = 'staging manifest generation mismatch') {
    super(message);
    this.name = 'StagingGenerationMismatchError';
  }
}

/** How many times a staging manifest write may retry after a concurrent update. */
export const MAX_STAGING_MANIFEST_RETRIES = 64;

/**
 * Validates one delivery path (shape + allowlist). Used by full uploads and by
 * file-by-file staging — required-set checks (SPEC.md, TRACE, …) stay on finalize.
 */
export function assertDeliverableSourcePath(rawPath: string): string {
  // The rules (and their refusal text) are shared with the CLI via `@gamedevpl/contract`,
  // so it can keep undeliverable files local rather than fail a whole delivery on them.
  const refusal = deliveryPathRefusal(rawPath);
  if (refusal) throw new InvalidUploadError(refusal);
  return rawPath.trim();
}

export function validateSourceUpload(
  files: SourceFile[],
  mode: DeliveryMode = 'publish',
  traceDerivedByGate = false,
  requireCompiledEditor = false,
  kitSharedPaths?: KitSharedLookup,
  slug?: string,
): SourceFile[] {
  if (files.length === 0) throw new InvalidUploadError('no files in upload');
  if (files.length > MAX_UPLOAD_FILES) {
    throw new InvalidUploadError(`too many files: ${files.length} > ${MAX_UPLOAD_FILES}`);
  }

  const maxUploadBytes = deliveryMaxUploadBytesFor(slug);
  const seen = new Set<string>();
  let total = 0;

  for (const file of files) {
    const path = assertDeliverableSourcePath(file.path);
    if (seen.has(path)) throw new InvalidUploadError(`duplicate path: ${path}`);

    try {
      total += measureUploadedSourceBytes(path, file.content);
    } catch (error) {
      throw new InvalidUploadError(error instanceof Error ? error.message : `invalid binary source: ${path}`);
    }
    if (total > maxUploadBytes) throw new InvalidUploadError(`upload too large: over ${maxUploadBytes} bytes`);

    seen.add(path);
  }

  if (!seen.has('SPEC.md')) {
    throw new InvalidUploadError('SPEC.md is required — it is the spec of record for the game', undefined, ['SPEC.md']);
  }
  if (!seen.has('game.ts')) {
    throw new InvalidUploadError('game.ts is required — a game must be playable', undefined, ['game.ts']);
  }
  const missingEditorFile = requireCompiledEditor ? missingFreshEditorFile(files) : null;
  if (missingEditorFile) {
    throw new InvalidUploadError(missingEditorFile.message, undefined, [missingEditorFile.path]);
  }
  const editorProblem = editorUploadProblem(files);
  if (editorProblem) throw new InvalidUploadError(editorProblem);
  const gameJson = files.find((file) => file.path.trim() === 'GAME.json');
  // 2026-11-27: the gate refused these after a full build wait.
  const modulesProblem = manifestModulesProblem(gameJson?.content ?? '{}', seen);
  if (modulesProblem) throw new GameManifestUploadError(modulesProblem);

  const indexHtml = files.find((file) => file.path.trim() === 'index.html');
  const hasIndexHtml = !!indexHtml?.content.trim();

  let hasHowToPlay = false;
  let howToPlayProblem: string | null = null;
  if (gameJson) {
    try {
      const manifest = JSON.parse(gameJson.content) as { howToPlay?: unknown };
      hasHowToPlay = hasPlayableHowToPlay(manifest.howToPlay);
      howToPlayProblem = howToPlayShapeProblem(manifest.howToPlay);
    } catch {
      // Unparseable GAME.json was refused above; it cannot supply markup.
    }
  }

  if (!hasIndexHtml && !hasHowToPlay) {
    throw new InvalidUploadError(
      'GAME.json.howToPlay is required — set goal and hint to non-empty {"en":"...","pl":"..."} objects. ' +
        'The platform generates the playable page; do not author index.html because fresh writes are unsupported.',
    );
  }
  if (!hasIndexHtml && howToPlayProblem) {
    throw new InvalidUploadError(howToPlayProblem);
  }
  // Both modes: a publish delivery would fail the same smoke.
  if (gameJson) {
    try {
      const modules = (JSON.parse(gameJson.content) as { engine?: { modules?: unknown } }).engine?.modules;
      const selected = Array.isArray(modules) ? modules.filter((m): m is string => typeof m === 'string') : [];
      const dependencyProblem = missingModuleDependency(selected);
      if (dependencyProblem) throw new InvalidUploadError(dependencyProblem);
    } catch (error) {
      if (error instanceof InvalidUploadError) throw error;
    }
  }
  if (mode === 'preview' && gameJson) {
    try {
      const manifest = JSON.parse(gameJson.content) as {
        engine?: { modules?: unknown };
        audio?: { sounds?: unknown; music?: unknown };
      };
      if (!Array.isArray(manifest.engine?.modules)) {
        throw new InvalidUploadError(
          'GAME.json must include engine.modules as an array — copy the module selection from the Creator Kit template before preview.',
        );
      }
      const modules = manifest.engine.modules;
      const sounds = Array.isArray(manifest.audio?.sounds) ? manifest.audio.sounds : [];
      const music = typeof manifest.audio?.music === 'string' ? manifest.audio.music.trim() : '';
      // Same two rules the assembler enforces, one round trip earlier.
      if (modules.includes('audio') && (sounds.length === 0 || !music)) {
        throw new InvalidUploadError(
          `GAME.json enables audio but ${sounds.length === 0 ? 'selects no audio.sounds' : 'names no audio.music'}. ` +
            'Every legal id is listed in the Audio catalog section of the Creator Kit digest — ' +
            'reuse them as they are; the exemplar GAME.json selects ui-toggle, win and lose. ' +
            'Dropping the audio module only defers the failure: the publish gate requires it, ' +
            'with at least three sounds including ui-toggle and a music track.',
          'audio',
        );
      }
    } catch (error) {
      if (error instanceof InvalidUploadError) throw error;
    }
  }
  if (mode === 'publish') {
    // Refused here rather than stored and failed later. Without the golden the gate cannot
    // reach a verdict at all — it stops at the trace stage having proved nothing — so
    // accepting the upload would mean storing a version that is dead on arrival, and
    // telling the agent it had succeeded. It is still running at this moment and can
    // record the golden and retry; twenty minutes later it is gone.
    //
    // Preview deliveries skip this: they run `check:game --preview` (typecheck→smoke→build)
    // and only produce Studio-playable preview.html — never a publishable green.
    if (!seen.has('TRACE.json') && !traceDerivedByGate) {
      throw new InvalidUploadError(
        'TRACE.json is required for publish — the gate diffs your game against it and cannot ' +
          'verify a publishable delivery without one. Record it with `npm run trace -- <slug> --accept`, ' +
          'or deliver mode=preview first while iterating. Read what TRACE captured, then deliver again.',
      );
    }
    // Same reasoning as TRACE.json, and the same failure without it: the harness's Check
    // 26 refuses a game that does not declare its progress landmarks, so a delivery
    // missing this one is stored, reported as accepted, and then stops at validate having
    // produced no bundle at all. Told now, while the agent still exists to act on it.
    if (!seen.has('PLAYTEST.json')) {
      throw new InvalidUploadError(
        'PLAYTEST.json is required for publish — it declares the progress landmarks your CAPTURE.json ' +
          'run must reach, and the gate refuses a publishable game without one. The minimum is ' +
          '{"expectProgress": ["round-start"]}; list richer landmarks if your capture reaches them. ' +
          'Or deliver mode=preview while iterating without it.',
      );
    }
  }

  // Refuse missing cross-file symbols before the async gate.
  const normalized = files.map((file) => canonicalizeUploadedSource(file));

  // `any` is refused here rather than at the gate, for the reason the gate refuses it at
  // all: it is the difference between a mistake the checker catches and one a player
  // does. Telling the agent now costs it one tool call; telling it at the gate costs a
  // round, and by then it has usually written more code on top of the untyped value.
  // Every file, not the first offending one: an agent that fixes what it was told about
  // and resubmits must not meet the same refusal again for the file after it.
  const MAX_LISTED_ANY_FINDINGS = 20;
  let scannedBytes = 0;
  let anyFindingCount = 0;
  const listedFindings: string[] = [];
  for (const file of normalized) {
    if (!file.path.endsWith('.ts')) continue;
    // Per-file caps cannot bound aggregate parsing on the event loop.
    scannedBytes += Buffer.byteLength(file.content, 'utf8');
    if (scannedBytes > MAX_SCANNED_DELIVERY_BYTES) {
      throw new InvalidUploadError(
        `This delivery carries more than ${MAX_SCANNED_DELIVERY_BYTES} bytes of TypeScript, which is more than ` +
          'can be checked for the `any` type in one pass. Split the work across rounds, or ' +
          'trim what the delivery carries.',
        'any-type',
      );
    }
    for (const finding of findBannedAnyUsages(file.content)) {
      anyFindingCount += 1;
      // Counted always, described only up to the cap: a crafted delivery can carry tens of
      // thousands, and every description is a string held until the message is built.
      if (listedFindings.length < MAX_LISTED_ANY_FINDINGS) {
        listedFindings.push(describeBannedAnyFinding(file.path, finding));
      }
    }
  }
  if (anyFindingCount > 0) {
    const [first, ...rest] = listedFindings;
    const hidden = anyFindingCount - listedFindings.length;
    const more =
      rest.length > 0 ? ` (and ${anyFindingCount - 1} more in this delivery's sources: ${rest.join(', ')}` : '';
    const trailer = more ? `${hidden > 0 ? `, and ${hidden} not listed` : ''})` : '';
    throw new InvalidUploadError(`${first}${more}${trailer}. ${BANNED_ANY_GUIDANCE}`, 'any-type');
  }
  const linkFindings = findUnresolvedSourceLinks(sourceFilesToMap(normalized), kitSharedPaths);
  if (linkFindings.length > 0) {
    throw new InvalidUploadError(formatSourceLinkError(linkFindings), 'symbols');
  }

  // AGENT.json is allowed above but deliberately not required here yet — see the
  // ALLOWED_SOURCE_FILES note. Missing file → Check 28 on the gate, not a 400 at upload.

  return normalized;
}

// Copied origins skip Kit membership; agent delivery stays fail-closed.
function copiedCandidateKitLookup(
  origin: 'editor' | 'seal' | undefined,
  mode: DeliveryMode,
): KitSharedLookup | undefined {
  return origin === 'editor' || origin === 'seal' || mode === 'proposal' ? 'defer' : undefined;
}

/** Provenance for one stored version. Answers "where did this come from?" years later. */
export interface VersionManifest {
  slug: string;
  version: string;
  createdAt: string;
  /** The job that produced it. */
  jobId: number;
  // Producing round, used to reject stale verdicts.
  roundGeneration?: number;
  /** Which backend and model built it — unattributable cost is how budgets get lost. */
  backend?: string;
  model?: string;
  /**
   * The engine commit this version was built and validated against.
   *
   * Pinned rather than floating: a game that passed the gate did so against a specific
   * GameKit, and "it worked when we accepted it" has to remain checkable after the engine
   * moves on. Distinct from {@link kitEngineRef}: that is what the agent *claimed* at
   * delivery; this is what the gate *resolved* when it checked.
   */
  engineRef?: string;
  /**
   * The Creator Kit engineRef the sources were built against (from the delivery's
   * `kitEngineRef`). Compared by the gate to `kits/current.json`'s N/N−1 window.
   */
  kitEngineRef?: string;
  /**
   * How this version came to exist, when not an ordinary agent delivery.
   *
   * `'editor'` marks a content-only publish from the Creator Studio: the previous
   * version's sources with new editor content (EDITOR.json defaults + regenerated
   * `game/editor-content.ts`), no agent involved. The gate reads it to know the
   * committed TRACE.json golden predates this content and must be re-derived
   * (`npm run trace -- --accept`) before `check:game` replays it.
   *
   * `'seal'` marks a green preview promoted to a publish candidate without an agent:
   * the same sources, re-delivered so the full gate judges them. It carries no
   * TRACE.json because no agent could record one — the gate derives it, the same way
   * it does for `'editor'`.
   */
  origin?: 'editor' | 'seal';
  /**
   * Which lane produced this version. Absent on legacy manifests (= publish).
   * Preview versions must never carry a publishable {@link gate}.green.
   */
  deliveryMode?: DeliveryMode;
  /**
   * Set when this version was delivered as a proposal against a game the deliverer does
   * not own. Provenance that outlives the proposal record: years later, "who wrote this
   * and under what proposal" is answerable from the manifest alone.
   */
  proposal?: { id: string; proposerUid: string };
  // Legacy: versions adopted verbatim before accept became an owner round.
  adopted?: { proposalId: string; byUid: string | null; at: string };
  /** Verdict of our own gate. A version without a green one is never publishable. */
  gate?: GateVerdict;
  gateCrash?: GateCrash;
  gateAutoRetried?: { failedBuildId: string; at: string };
  gateRetriedAt?: string;
  /** Mid-gate milestone; cleared on verdict. */
  gateProgress?: GateProgress;
  /**
   * Preview-lane check (`check:game --preview`). Separate from {@link gate} so a
   * typecheck/smoke/build pass never looks publishable to reconciliation or the catalog.
   * `status: 'kit_outdated'` is preserved so agents refresh the kit instead of retrying
   * typecheck/smoke/build against an unsupported engine pin.
   */
  previewGate?: {
    green: boolean;
    ranAt: string;
    report?: string;
    status?: 'kit_outdated';
    /** First stills frame, when the preview run captured any (BY-28a). */
    screenshot?: string;
    // Stage a red run died on.
    failedStage?: GateProgressStage;
  };
  /**
   * The most recent *health* verdict: the same check re-run later against the current
   * engine, asking "does this game still work on today's GameKit".
   *
   * A separate field from `gate` on purpose. The gate verdict is provenance — "it worked
   * when we accepted it" — and a red health run overwriting it would erase the one fact
   * that justified the publication. Health is the opposite kind of record: always the
   * latest run, expected to change as the engine moves, and never consulted by
   * publishing.
   */
  health?: { green: boolean; ranAt: string; engineRef?: string; report?: string };
  sourceFiles: string[];
  /**
   * Who wrote this delivery (CE-20), derived from the staging buffer's `stagedBy` set
   * (CE-04) at the moment it delivered. `'mixed'` means the buffer held both an agent's
   * and an owner's staged files at delivery — a manual round on a game an agent had
   * already been partway through. Absent on every version delivered before this field
   * existed, and on any delivery path that does not pass it (every lane stamps it now,
   * but a legacy manifest is not backfilled). The user-visible marking this enables is
   * counsel-gated (§4); this field exists so the data is not lost waiting for that.
   */
  authorship?: 'agent' | 'owner' | 'mixed';
  summary?: string;
}

export type GateCrash = {
  buildId: string;
  ranAt: string;
  status: 'crashed' | 'timed_out';
  failedStage?: GateProgressStage;
};

/** What the gate wrote onto a candidate — green, red, or a kit-window refusal. */
export type GateVerdict = {
  green: boolean;
  ranAt: string;
  report?: string;
  /**
   * Machine-readable outcome. Absent means ordinary green/red from `check:game`.
   * `kit_outdated` means the delivery's kitEngineRef is outside the supported window.
   */
  status?: 'kit_outdated';
  /** First capture PNG under the version prefix, when the run produced one. */
  screenshot?: string;
  /**
   * The candidate changes a committed behavioural golden — set only by the proposal lane,
   * and only beside a green verdict. A finding for whoever reviews it, never a refusal.
   */
  behaviouralDiff?: boolean;
  // Stage a red run died on; gateProgress is cleared.
  failedStage?: GateProgressStage;
};

export type PublicationState = 'published' | 'archived' | 'disabled';

/**
 * One health re-gate of a published game, requested by the operator and resolved by the
 * sweep (the gate runs remotely, writes to the manifest and exits — same read-back
 * pattern as the acceptance verdict, for the same reason).
 *
 * Kept on the publication rather than the job: the job that built this game is terminal
 * and its state machine must stay finished. Health is a property of what is *live*.
 */
export interface PublicationHealthCheck {
  /** The stored version the check ran against — current at request time. */
  version: string;
  requestedAt: string;
  /** Cloud Build's id for the run, when the trigger reported one. */
  buildId?: string;
  /** Set once the sweep reads the verdict off the manifest. */
  green?: boolean;
  verdictAt?: string;
  /** Set once a red verdict has nudged the creator, so sweep re-runs stay quiet. */
  notifiedAt?: string;
  /**
   * When this *version* first came back red. Carried forward by `startHealthCheck`
   * across every re-request for the same version, even though the rest of the record is
   * replaced wholesale — otherwise a game stuck red for months looks, to the escalation
   * check, exactly like one that just failed for the first time, forever. Cleared the
   * moment a new version is published, because that is a different game health story.
   */
  unhealthySinceAt?: string;
}

/**
 * What is live, decided here rather than by what exists in the bucket.
 *
 * Keeping publication out of storage is what makes withdrawal fast and total: a takedown
 * flips this and re-bakes, with no merge, no revert, and no possibility that an object
 * left behind somewhere quietly keeps serving.
 */
export interface PublicationRecord {
  slug: string;
  state: PublicationState;
  currentVersion: string;
  publishedAt: string;
  takedownAt?: string;
  takedownReason?: string;
  /** The latest health re-gate, when one has been requested. See the type's own doc. */
  healthCheck?: PublicationHealthCheck;
}

/** One path in a job's pre-delivery staging buffer (file-by-file MCP uploads). */
export type StagedSourceEntry = {
  path: string;
  bytes: number;
  deleted?: true;
  /**
   * Who wrote this staged file (CE-04). Absent means `'agent'` — the backfill rule for
   * every entry staged before this field existed, and the default for the agent
   * channel's own writes, which do not pass it explicitly.
   */
  stagedBy?: 'agent' | 'owner';
  // CE-20: tool-authored 'owner' write; authorship only, not discard.
  agentAssisted?: boolean;
};

/** Summary of a job's staging buffer — paths only, no contents. */
export type StagedSourcesSummary = {
  files: StagedSourceEntry[];
  totalBytes: number;
  maxBytes: number;
  maxFiles: number;
  updatedAt: string | null;
};

type StagingManifest = {
  slug: string;
  jobId: number;
  roundGeneration: number;
  updatedAt: string;
  files: StagedSourceEntry[];
  totalBytes: number;
};

export interface GamesStore {
  purgeGame?(slug: string): Promise<void>;
  /** Writes a candidate version's sources. Returns the version id assigned. */
  putCandidateSources(input: {
    slug: string;
    jobId: number;
    // Producing round, persisted with the candidate manifest.
    roundGeneration?: number;
    files: SourceFile[];
    requireCompiledEditor?: boolean;
    backend?: string;
    model?: string;
    engineRef?: string;
    /** Creator Kit engineRef the sources were built against (BY-06). */
    kitEngineRef?: string;
    /** Content-only Studio publish or sealed preview — see {@link VersionManifest.origin}. */
    origin?: 'editor' | 'seal';
    /** Preview skips TRACE/PLAYTEST; default publish. */
    mode?: DeliveryMode;
    /** Marks the version as somebody else's proposed change — see {@link DeliveryMode}. */
    proposal?: { id: string; proposerUid: string };
    authorship?: 'agent' | 'owner' | 'mixed';
    summary?: string;
    // Agent delivery supplies a Set; copies may defer.
    kitSharedPaths?: KitSharedLookup;
  }): Promise<{ version: string; manifest: VersionManifest }>;
  /**
   * Upserts one file into the job's staging buffer (does not run the gate).
   * Scoped by roundGeneration so a retired key cannot clobber a newer round's buffer.
   */
  putStagedSourceFile(input: {
    slug: string;
    jobId: number;
    roundGeneration: number;
    path: string;
    content: string;
    /** Who is writing this file (CE-04). Defaults to `'agent'` when omitted. */
    stagedBy?: 'agent' | 'owner';
    agentAssisted?: boolean;
  }): Promise<StagedSourcesSummary & { path: string; bytes: number }>;
  deleteStagedSourceFile(input: {
    slug: string;
    jobId: number;
    roundGeneration: number;
    path: string;
    stagedBy?: 'agent' | 'owner';
  }): Promise<StagedSourcesSummary & { path: string }>;
  /** Lists staged paths + byte totals (no contents). */
  listStagedSources(input: { slug: string; jobId: number; roundGeneration: number }): Promise<StagedSourcesSummary>;
  /** Reads staged contents for finalize. */
  getStagedSourceFiles(input: {
    slug: string;
    jobId: number;
    roundGeneration: number;
  }): Promise<Array<SourceFile & { deleted?: true }>>;
  /** Reads one staged path (null when not in the buffer). Used by patch_source_file. */
  getStagedSourceFile(input: {
    slug: string;
    jobId: number;
    roundGeneration: number;
    path: string;
  }): Promise<string | null>;
  /** Clears the staging buffer (all paths, or a named subset). */
  clearStagedSources(input: {
    slug: string;
    jobId: number;
    roundGeneration: number;
    paths?: string[];
  }): Promise<{ cleared: number }>;
  getManifest(slug: string, version: string): Promise<VersionManifest | null>;
  putGateCrash?(slug: string, version: string, crash: GateCrash): Promise<boolean>;
  claimGateAutoRetry?(slug: string, version: string, failedBuildId: string): Promise<boolean>;
  clearGateCrash?(slug: string, version: string): Promise<VersionManifest | null>;
  // Fills or replaces the changelog sentence on a version.
  setVersionSummary?(slug: string, version: string, summary: string): Promise<void>;
  /**
   * Version history for one game, newest first — the manifests under
   * `games/<slug>/versions/`. Version ids are sortable timestamps (see
   * {@link defaultVersionId}), so bucket listing order *is* delivery order.
   *
   * `limit` bounds both the listing and the manifest reads: this exists for the
   * public game page's release history, which is a paged read, not an audit.
   */
  listVersions(slug: string, opts?: { limit?: number; before?: string }): Promise<VersionManifest[]>;
  countVersions?(slug: string): Promise<number>;
  getSourceFile(slug: string, version: string, path: string): Promise<string | null>;
  /**
   * Records our gate's verdict against a version. Only a green one may publish.
   *
   * `engineRef` is the commit the run actually checked against, resolved from the
   * harness itself. Stamped only when the manifest carries none: deliveries do not pin
   * an engine yet, and the gate run is the first moment anything knows the concrete sha
   * a green verdict is reproducible against.
   */
  putGateResult(
    slug: string,
    version: string,
    result: {
      green: boolean;
      report?: string;
      engineRef?: string;
      status?: 'kit_outdated';
      screenshot?: string;
      /** Proposal lane only — see {@link GateVerdict.behaviouralDiff}. */
      behaviouralDiff?: boolean;
      /** Golden the gate derived itself (editor/seal lanes) — merged into sourceFiles. */
      derivedSourceFiles?: string[];
    },
  ): Promise<void>;
  /** Mid-gate milestone overwrite. */
  putGateProgress(slug: string, version: string, progress: GateProgress): Promise<void>;
  /**
   * Records a preview-lane check. Never touches {@link VersionManifest.gate} — a preview
   * pass must not make the version publishable.
   */
  putPreviewGateResult(
    slug: string,
    version: string,
    result: { green: boolean; report?: string; status?: 'kit_outdated'; screenshot?: string },
  ): Promise<void>;
  /**
   * Records a *health* verdict — the check re-run against the current engine, long
   * after acceptance. Never touches `gate` or `engineRef`: health answers "does it
   * still work", and must not rewrite the record of what was accepted.
   */
  putHealthResult(
    slug: string,
    version: string,
    result: { green: boolean; report?: string; engineRef?: string },
  ): Promise<void>;
  /** Stores an artifact the gate produced — bundle or media. Agents never write these. */
  putDerivedArtifact(slug: string, version: string, name: string, body: Buffer, contentType: string): Promise<void>;
  getDerivedArtifact(slug: string, version: string, name: string): Promise<Buffer | null>;
  /**
   * The Creator Kit support window (`kits/current.json`). Null when the registry has
   * not been published yet — callers must not invent a window from listing order.
   */
  getKitRegistry(): Promise<KitRegistry | null>;
  /**
   * The semver a given kit was packed at, from `kits/<engineRef>.json`.
   *
   * Null when the sidecar is missing, unreadable, or predates versioning — all of
   * which mean "fall back to the N/N−1 window", never "refuse".
   */
  getKitVersion(engineRef: string): Promise<string | null>;
}

export interface GcsGamesStoreOptions {
  bucket: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  getAccessToken?: () => Promise<string>;
  readRetry?: StorageRetryOptions;
  /** Injectable so version ids are deterministic under test. */
  versionId?: (at: Date) => string;
}

/**
 * Version ids are timestamps, not counters.
 *
 * A counter needs a read-modify-write against a shared value, which is a race between
 * concurrent builds of the same game and a lock nobody wants to own. A timestamp sorts
 * the same way, needs no coordination, and reads correctly in a bucket listing.
 *
 * It keeps milliseconds and carries a random suffix because seconds are not unique
 * enough to be an identity. Two deliveries inside the same second — a retried upload,
 * or two builds of one game running at once — would otherwise compute the same id and
 * overwrite each other's objects. Versions are supposed to be immutable, and an id that
 * can collide makes them silently not: the loser's sources vanish under the winner's,
 * and the manifest that survives describes a mixture of both. The suffix costs nothing
 * and the timestamp still sorts.
 *
 * Six bytes rather than three: at three, 200 ids drawn from one instant collide about
 * once in 850 draws, which is rare enough to look like a passing test and common enough
 * to fail CI on an unrelated branch. The suffix is fixed-width either way, so listing
 * order is unchanged.
 */
export function defaultVersionId(at: Date): string {
  const stamp = at.toISOString().replace(/[-:.]/g, '');
  return `v${stamp}-${randomBytes(6).toString('hex')}`;
}

function assertSlug(slug: string): void {
  if (!SLUG_PATTERN.test(slug)) throw new InvalidUploadError(`invalid slug: ${slug}`);
}

export function createGcsGamesStore(options: GcsGamesStoreOptions): GamesStore {
  const { bucket } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const versionId = options.versionId ?? defaultVersionId;

  let auth: GoogleAuth | null = null;
  const getAccessToken =
    options.getAccessToken ??
    (async () => {
      auth ??= new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/devstorage.read_write'] });
      const token = await auth.getAccessToken();
      if (!token) throw new Error('could not obtain a Google access token for the games store');
      return token;
    });

  async function readObject(name: string): Promise<Buffer | null> {
    const got = await readObjectWithGeneration(name);
    return got?.body ?? null;
  }

  async function readObjectWithGeneration(name: string): Promise<{ body: Buffer; generation: number } | null> {
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(name)}?alt=media`;
    const response = await retryStorageRequest(
      `games store read of ${name}`,
      async () => fetchImpl(url, { headers: { authorization: `Bearer ${await getAccessToken()}` } }),
      options.readRetry,
    );
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`games store read of ${name} failed: ${response.status}`);
    const generationHeader = response.headers.get('x-goog-generation');
    const generation = generationHeader !== null ? Number(generationHeader) : 0;
    return {
      body: Buffer.from(await response.arrayBuffer()),
      generation: Number.isFinite(generation) ? generation : 0,
    };
  }

  async function writeObject(
    name: string,
    body: Buffer,
    contentType: string,
    opts?: { ifGenerationMatch?: number },
  ): Promise<void> {
    let url =
      `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o` +
      `?uploadType=media&name=${encodeURIComponent(name)}`;
    if (opts?.ifGenerationMatch !== undefined) {
      url += `&ifGenerationMatch=${opts.ifGenerationMatch}`;
    }
    const response = await retryStorageWrite(async () =>
      fetchImpl(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await getAccessToken()}`,
          'content-type': contentType,
          // Versions are immutable, so their objects are safe to cache indefinitely —
          // which is what lets a CDN sit in front of this later without a redesign.
          'cache-control': 'public, max-age=31536000, immutable',
        },
        body: new Uint8Array(body),
      }),
    );
    if (response.status === 412) {
      throw new StagingGenerationMismatchError(`games store write of ${name} lost a race (412)`);
    }
    if (!response.ok) throw new Error(`games store write of ${name} failed: ${response.status}`);
  }

  async function deleteObject(name: string): Promise<void> {
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(name)}`;
    const response = await retryStorageRequest(
      `games store delete of ${name}`,
      async () =>
        fetchImpl(url, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${await getAccessToken()}` },
        }),
      options.readRetry,
    );
    // 404 is fine — clear is idempotent.
    if (!response.ok && response.status !== 404) {
      throw new Error(`games store delete of ${name} failed: ${response.status}`);
    }
  }

  const versionPrefix = (slug: string, version: string) => `games/${slug}/versions/${version}`;
  const stagingPrefix = (slug: string, jobId: number, roundGeneration: number) =>
    `games/${slug}/staging/${jobId}/g${roundGeneration}`;

  // A manifest written before the field was renamed still carries `issueNumber`
  // instead of `jobId` — GCS is schemaless, so the TS rename alone leaves every
  // already-stored manifest unreadable under the new name.
  function parseVersionManifest(body: Buffer): VersionManifest {
    const manifest = JSON.parse(body.toString('utf8')) as VersionManifest & { issueNumber?: number };
    if (manifest.jobId === undefined && manifest.issueNumber !== undefined) {
      manifest.jobId = manifest.issueNumber;
    }
    return manifest;
  }

  async function readStagingManifest(
    slug: string,
    jobId: number,
    roundGeneration: number,
  ): Promise<{ manifest: StagingManifest; generation: number } | null> {
    const got = await readObjectWithGeneration(`${stagingPrefix(slug, jobId, roundGeneration)}/manifest.json`);
    if (!got) return null;
    return {
      manifest: JSON.parse(got.body.toString('utf8')) as StagingManifest,
      generation: got.generation,
    };
  }

  function emptyStagingSummary(slug?: string): StagedSourcesSummary {
    return {
      files: [],
      totalBytes: 0,
      maxBytes: deliveryMaxUploadBytesFor(slug),
      maxFiles: MAX_UPLOAD_FILES,
      updatedAt: null,
    };
  }

  function summaryFromManifest(manifest: StagingManifest | null, slug?: string): StagedSourcesSummary {
    if (!manifest) return emptyStagingSummary(slug);
    return {
      files: [...manifest.files].sort((a, b) => a.path.localeCompare(b.path)),
      totalBytes: manifest.totalBytes,
      maxBytes: deliveryMaxUploadBytesFor(manifest.slug),
      maxFiles: MAX_UPLOAD_FILES,
      updatedAt: manifest.updatedAt,
    };
  }

  return {
    async putCandidateSources(input) {
      assertSlug(input.slug);
      const mode: DeliveryMode =
        input.mode === 'preview' ? 'preview' : input.mode === 'proposal' ? 'proposal' : 'publish';
      // Server-side copies drop retired legacy paths.
      const candidateFiles = input.origin
        ? input.files.filter((file) => !isRetiredDeliveryPath(file.path.trim()))
        : input.files;
      // A proposal is a sealed candidate — it must carry everything a publish carries,
      // because the reviewer judges a full gate run, not a compile.
      const files = validateSourceUpload(
        candidateFiles,
        mode === 'proposal' ? 'publish' : mode,
        input.origin === 'seal' || input.authorship === 'owner' || input.authorship === 'mixed',
        input.requireCompiledEditor === true,
        input.kitSharedPaths ?? copiedCandidateKitLookup(input.origin, mode),
        input.slug,
      );
      const at = new Date(now());
      const version = versionId(at);
      const prefix = versionPrefix(input.slug, version);

      await Promise.all(
        files.map((file) =>
          writeObject(
            `${prefix}/source/${file.path}`,
            sourceObjectBytes(file.path, file.content),
            sourceObjectContentType(file.path),
          ),
        ),
      );

      const manifest: VersionManifest = {
        slug: input.slug,
        version,
        createdAt: at.toISOString(),
        jobId: input.jobId,
        ...(input.roundGeneration !== undefined ? { roundGeneration: input.roundGeneration } : {}),
        backend: input.backend,
        model: input.model,
        engineRef: input.engineRef,
        deliveryMode: mode,
        ...(input.kitEngineRef ? { kitEngineRef: input.kitEngineRef } : {}),
        ...(input.origin ? { origin: input.origin } : {}),
        ...(input.proposal ? { proposal: input.proposal } : {}),
        ...(input.authorship ? { authorship: input.authorship } : {}),
        ...(input.summary ? { summary: input.summary } : {}),
        sourceFiles: files.map((file) => file.path),
      };
      // Written last: a manifest is what makes a version real, so a run that dies
      // mid-upload leaves orphaned objects rather than a version claiming files that
      // were never stored.
      //
      // Dual-write the pre-rename key too: a rollback to the previous revision (traffic
      // reassignment, seconds, no rebuild — runbooks/rollback-deploy.md) runs code
      // that only reads `issueNumber`. Drop once that revision is no longer a rollback
      // target. Kept off the returned/typed `manifest` on purpose — only the stored bytes
      // carry it.
      const stored = { ...manifest, issueNumber: manifest.jobId };
      await writeObject(`${prefix}/manifest.json`, Buffer.from(JSON.stringify(stored, null, 2)), 'application/json');

      return { version, manifest };
    },

    async putStagedSourceFile(input) {
      assertSlug(input.slug);
      const path = assertDeliverableSourcePath(input.path);
      const indexHtmlReason = forbiddenIndexHtmlWriteReason(path, input.content);
      if (indexHtmlReason) throw new InvalidUploadError(indexHtmlReason);
      let stored: Buffer;
      try {
        stored = sourceObjectBytes(path, input.content);
      } catch (error) {
        throw new InvalidUploadError(error instanceof Error ? error.message : `invalid file: ${path}`);
      }
      const bytes = stored.byteLength;
      const maxFileBytes = maxStagedFileBytes(path);
      if (bytes > maxFileBytes) {
        throw new InvalidUploadError(`file too large: ${path} is ${bytes} bytes (max ${maxFileBytes} per file)`);
      }

      const prefix = stagingPrefix(input.slug, input.jobId, input.roundGeneration);
      // Source bytes first — orphaned sources without a manifest entry are harmless;
      // a lost race on the manifest is retried below.
      await writeObject(`${prefix}/source/${path}`, stored, sourceObjectContentType(path));

      for (let attempt = 0; attempt < MAX_STAGING_MANIFEST_RETRIES; attempt++) {
        const existing = await readStagingManifest(input.slug, input.jobId, input.roundGeneration);
        const base = existing?.manifest ?? {
          slug: input.slug,
          jobId: input.jobId,
          roundGeneration: input.roundGeneration,
          updatedAt: new Date(now()).toISOString(),
          files: [],
          totalBytes: 0,
        };
        const generation = existing?.generation ?? 0;

        const previous = base.files.find((file) => file.path === path);
        const entry: StagedSourceEntry = {
          path,
          bytes,
          stagedBy: input.stagedBy ?? 'agent',
          ...(input.agentAssisted ? { agentAssisted: true } : {}),
        };
        const nextFiles = previous
          ? base.files.map((file) => (file.path === path ? entry : file))
          : [...base.files, entry];
        if (nextFiles.length > MAX_UPLOAD_FILES) {
          throw new InvalidUploadError(`too many staged files: ${nextFiles.length} > ${MAX_UPLOAD_FILES}`);
        }
        const maxUploadBytes = deliveryMaxUploadBytesFor(input.slug);
        const totalBytes = base.totalBytes - (previous?.bytes ?? 0) + bytes;
        if (totalBytes > maxUploadBytes) {
          throw new InvalidUploadError(`staged upload too large: over ${maxUploadBytes} bytes`);
        }

        const manifest: StagingManifest = {
          slug: input.slug,
          jobId: input.jobId,
          roundGeneration: input.roundGeneration,
          updatedAt: new Date(now()).toISOString(),
          files: nextFiles,
          totalBytes,
        };
        try {
          await writeObject(
            `${prefix}/manifest.json`,
            Buffer.from(JSON.stringify(manifest, null, 2)),
            'application/json',
            { ifGenerationMatch: generation },
          );
          return { path, bytes, ...summaryFromManifest(manifest) };
        } catch (error) {
          if (error instanceof StagingGenerationMismatchError) continue;
          throw error;
        }
      }
      throw new InvalidUploadError(
        'could not update staging manifest — too many concurrent stage_source_file calls; retry',
      );
    },

    async deleteStagedSourceFile(input) {
      assertSlug(input.slug);
      const path = isRetiredDeliveryPath(input.path.trim())
        ? input.path.trim()
        : assertDeliverableSourcePath(input.path);
      const prefix = stagingPrefix(input.slug, input.jobId, input.roundGeneration);
      await deleteObject(`${prefix}/source/${path}`).catch(() => undefined);

      for (let attempt = 0; attempt < MAX_STAGING_MANIFEST_RETRIES; attempt++) {
        const existing = await readStagingManifest(input.slug, input.jobId, input.roundGeneration);
        const base = existing?.manifest ?? {
          slug: input.slug,
          jobId: input.jobId,
          roundGeneration: input.roundGeneration,
          updatedAt: new Date(now()).toISOString(),
          files: [],
          totalBytes: 0,
        };
        const generation = existing?.generation ?? 0;

        const previous = base.files.find((file) => file.path === path);
        const entry: StagedSourceEntry = { path, bytes: 0, deleted: true, stagedBy: input.stagedBy ?? 'agent' };
        const nextFiles = previous
          ? base.files.map((file) => (file.path === path ? entry : file))
          : [...base.files, entry];
        if (nextFiles.length > MAX_UPLOAD_FILES) {
          throw new InvalidUploadError(`too many staged files: ${nextFiles.length} > ${MAX_UPLOAD_FILES}`);
        }

        const manifest: StagingManifest = {
          slug: input.slug,
          jobId: input.jobId,
          roundGeneration: input.roundGeneration,
          updatedAt: new Date(now()).toISOString(),
          files: nextFiles,
          totalBytes: base.totalBytes - (previous?.bytes ?? 0),
        };
        try {
          await writeObject(
            `${prefix}/manifest.json`,
            Buffer.from(JSON.stringify(manifest, null, 2)),
            'application/json',
            { ifGenerationMatch: generation },
          );
          return { path, ...summaryFromManifest(manifest) };
        } catch (error) {
          if (error instanceof StagingGenerationMismatchError) continue;
          throw error;
        }
      }
      throw new InvalidUploadError('could not update staging manifest — too many concurrent staging calls; retry');
    },

    async listStagedSources(input) {
      assertSlug(input.slug);
      const existing = await readStagingManifest(input.slug, input.jobId, input.roundGeneration);
      return summaryFromManifest(existing?.manifest ?? null, input.slug);
    },

    async getStagedSourceFiles(input) {
      assertSlug(input.slug);
      const existing = await readStagingManifest(input.slug, input.jobId, input.roundGeneration);
      const manifest = existing?.manifest;
      if (!manifest || manifest.files.length === 0) return [];
      const prefix = stagingPrefix(input.slug, input.jobId, input.roundGeneration);
      const files = await Promise.all(
        manifest.files.map(async (entry) => {
          if (entry.deleted) return { path: entry.path, content: '', deleted: true as const };
          const body = await readObject(`${prefix}/source/${entry.path}`);
          if (!body) {
            throw new InvalidUploadError(
              `staged file missing: ${entry.path} — stage it again, then submit_sources with fromStaged=true`,
            );
          }
          return sourceFileFromObject(entry.path, body);
        }),
      );
      return files;
    },

    async getStagedSourceFile(input) {
      assertSlug(input.slug);
      const path = assertDeliverableSourcePath(input.path);
      const existing = await readStagingManifest(input.slug, input.jobId, input.roundGeneration);
      if (!existing?.manifest.files.some((file) => file.path === path)) return null;
      const body = await readObject(`${stagingPrefix(input.slug, input.jobId, input.roundGeneration)}/source/${path}`);
      return body ? sourceFileContentFromObject(path, body) : null;
    },

    async clearStagedSources(input) {
      assertSlug(input.slug);
      const prefix = stagingPrefix(input.slug, input.jobId, input.roundGeneration);

      for (let attempt = 0; attempt < MAX_STAGING_MANIFEST_RETRIES; attempt++) {
        const existing = await readStagingManifest(input.slug, input.jobId, input.roundGeneration);
        if (!existing || existing.manifest.files.length === 0) return { cleared: 0 };

        const removePaths = input.paths?.length
          ? new Set(input.paths.map((path) => assertDeliverableSourcePath(path)))
          : null;
        const toClear = removePaths
          ? existing.manifest.files.filter((file) => removePaths.has(file.path))
          : existing.manifest.files;

        await Promise.all(toClear.map((file) => deleteObject(`${prefix}/source/${file.path}`)));

        if (!removePaths || toClear.length === existing.manifest.files.length) {
          await deleteObject(`${prefix}/manifest.json`);
          return { cleared: toClear.length };
        }

        const remaining = existing.manifest.files.filter((file) => !removePaths.has(file.path));
        const manifest: StagingManifest = {
          ...existing.manifest,
          updatedAt: new Date(now()).toISOString(),
          files: remaining,
          totalBytes: remaining.reduce((sum, file) => sum + file.bytes, 0),
        };
        try {
          await writeObject(
            `${prefix}/manifest.json`,
            Buffer.from(JSON.stringify(manifest, null, 2)),
            'application/json',
            { ifGenerationMatch: existing.generation },
          );
          return { cleared: toClear.length };
        } catch (error) {
          if (error instanceof StagingGenerationMismatchError) continue;
          throw error;
        }
      }
      throw new InvalidUploadError('could not clear staging manifest — too many concurrent updates; retry');
    },

    async getManifest(slug, version) {
      const body = await readObject(`${versionPrefix(slug, version)}/manifest.json`);
      if (!body) return null;
      // Readers copy sourceFiles forward; retired legacy paths never reach them.
      const manifest = parseVersionManifest(body);
      if (!Array.isArray(manifest.sourceFiles)) return manifest;
      return { ...manifest, sourceFiles: manifest.sourceFiles.filter((file) => !isRetiredDeliveryPath(file)) };
    },

    async setVersionSummary(slug, version, summary) {
      assertSlug(slug);
      const trimmed = summary.trim();
      if (!trimmed) return;
      const prefix = versionPrefix(slug, version);
      const existing = await readObject(`${prefix}/manifest.json`);
      if (!existing) return;
      const manifest = parseVersionManifest(existing);
      if (manifest.summary === trimmed) return;
      manifest.summary = trimmed.slice(0, 1024);
      await writeObject(`${prefix}/manifest.json`, Buffer.from(JSON.stringify(manifest, null, 2)), 'application/json');
    },

    async getSourceFile(slug, version, path) {
      const body = await readObject(`${versionPrefix(slug, version)}/source/${path}`);
      return body ? sourceFileContentFromObject(path, body) : null;
    },

    async purgeGame(slug) {
      assertSlug(slug);
      await runTrashWorkflow(bucket, slug);
    },
    async listVersions(slug, opts) {
      assertSlug(slug);
      return listStoredVersions({
        slug,
        bucket,
        fetchImpl,
        getAccessToken,
        readObject,
        parse: parseVersionManifest,
        readRetry: options.readRetry,
        ...opts,
      });
    },

    async countVersions(slug) {
      assertSlug(slug);
      const prefix = `games/${slug}/versions/`;
      const url =
        `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o` +
        `?prefix=${encodeURIComponent(prefix)}&delimiter=${encodeURIComponent('/')}&fields=prefixes`;
      const response = await retryStorageRequest(
        `games store count of ${prefix}`,
        async () => fetchImpl(url, { headers: { authorization: `Bearer ${await getAccessToken()}` } }),
        options.readRetry,
      );
      if (response.status === 404) return 0;
      if (!response.ok) return 0;
      const listing = (await response.json()) as { prefixes?: string[] };
      return (listing.prefixes ?? []).length;
    },

    async claimGateAutoRetry(slug, version, failedBuildId) {
      const name = `${versionPrefix(slug, version)}/manifest.json`;
      for (let attempt = 0; attempt < MAX_STAGING_MANIFEST_RETRIES; attempt++) {
        const got = await readObjectWithGeneration(name);
        if (!got) return false;
        const manifest = parseVersionManifest(got.body);
        if (manifest.gate || manifest.previewGate || manifest.gateCrash || manifest.gateAutoRetried) return false;
        manifest.gateAutoRetried = { failedBuildId, at: new Date(now()).toISOString() };
        delete manifest.gateProgress;
        try {
          await writeObject(name, Buffer.from(JSON.stringify(manifest, null, 2)), 'application/json', {
            ifGenerationMatch: got.generation,
          });
          return true;
        } catch (error) {
          if (error instanceof StagingGenerationMismatchError) continue;
          throw error;
        }
      }
      return false;
    },

    async clearGateCrash(slug, version) {
      const name = `${versionPrefix(slug, version)}/manifest.json`;
      for (let attempt = 0; attempt < MAX_STAGING_MANIFEST_RETRIES; attempt++) {
        const got = await readObjectWithGeneration(name);
        if (!got) return null;
        const manifest = parseVersionManifest(got.body);
        if (manifest.gate || manifest.previewGate || !manifest.gateCrash) return null;
        delete manifest.gateCrash;
        delete manifest.gateProgress;
        manifest.gateRetriedAt = new Date(now()).toISOString();
        try {
          await writeObject(name, Buffer.from(JSON.stringify(manifest, null, 2)), 'application/json', {
            ifGenerationMatch: got.generation,
          });
          return manifest;
        } catch (error) {
          if (error instanceof StagingGenerationMismatchError) continue;
          throw error;
        }
      }
      return null;
    },

    async putGateCrash(slug, version, crash) {
      const name = `${versionPrefix(slug, version)}/manifest.json`;
      for (let attempt = 0; attempt < MAX_STAGING_MANIFEST_RETRIES; attempt++) {
        const got = await readObjectWithGeneration(name);
        if (!got) throw new Error(`no manifest for ${slug}@${version}`);
        const manifest = parseVersionManifest(got.body);
        if (manifest.gate || manifest.previewGate) return false;
        if (manifest.gateCrash) return true;
        manifest.gateCrash = {
          ...crash,
          ...(manifest.gateProgress ? { failedStage: manifest.gateProgress.stage } : {}),
        };
        delete manifest.gateProgress;
        try {
          await writeObject(name, Buffer.from(JSON.stringify(manifest, null, 2)), 'application/json', {
            ifGenerationMatch: got.generation,
          });
          return true;
        } catch (error) {
          if (error instanceof StagingGenerationMismatchError) continue;
          throw error;
        }
      }
      throw new Error(`could not record gate crash for ${slug}@${version}`);
    },

    async putGateResult(slug, version, result) {
      const prefix = versionPrefix(slug, version);
      const existing = await readObject(`${prefix}/manifest.json`);
      if (!existing) throw new Error(`no manifest for ${slug}@${version}`);
      const manifest = parseVersionManifest(existing);
      applyGateVerdict(manifest, result, new Date(now()).toISOString());
      // First writer wins: the ref the *first* gate run checked against is the one the
      // verdict is reproducible against, and a re-run must not quietly repin it.
      if (result.engineRef && !manifest.engineRef) manifest.engineRef = result.engineRef;
      if (result.derivedSourceFiles) {
        const known = new Set(manifest.sourceFiles);
        for (const path of result.derivedSourceFiles) {
          if (!known.has(path)) manifest.sourceFiles.push(path);
        }
      }
      await writeObject(`${prefix}/manifest.json`, Buffer.from(JSON.stringify(manifest, null, 2)), 'application/json');
    },

    async putGateProgress(slug, version, progress) {
      const prefix = versionPrefix(slug, version);
      const name = `${prefix}/manifest.json`;
      // Generation-match retries: never overwrite a concurrent verdict.
      for (let attempt = 0; attempt < MAX_STAGING_MANIFEST_RETRIES; attempt++) {
        const got = await readObjectWithGeneration(name);
        if (!got) throw new Error(`no manifest for ${slug}@${version}`);
        const manifest = parseVersionManifest(got.body);
        if (manifest.gate || manifest.previewGate || manifest.health || manifest.gateCrash) return;
        manifest.gateProgress = progress;
        try {
          await writeObject(name, Buffer.from(JSON.stringify(manifest, null, 2)), 'application/json', {
            ifGenerationMatch: got.generation,
          });
          return;
        } catch (error) {
          if (error instanceof StagingGenerationMismatchError) continue;
          throw error;
        }
      }
      // Retries exhausted — drop advisory progress if still open.
      const final = await readObject(name);
      if (!final) throw new Error(`no manifest for ${slug}@${version}`);
      const finalManifest = parseVersionManifest(final);
      if (finalManifest.gate || finalManifest.previewGate || finalManifest.health || finalManifest.gateCrash) return;
    },

    async putPreviewGateResult(slug, version, result) {
      const prefix = versionPrefix(slug, version);
      const existing = await readObject(`${prefix}/manifest.json`);
      if (!existing) throw new Error(`no manifest for ${slug}@${version}`);
      const manifest = parseVersionManifest(existing);
      applyPreviewGateVerdict(manifest, result, new Date(now()).toISOString());
      await writeObject(`${prefix}/manifest.json`, Buffer.from(JSON.stringify(manifest, null, 2)), 'application/json');
    },

    async putHealthResult(slug, version, result) {
      const prefix = versionPrefix(slug, version);
      const existing = await readObject(`${prefix}/manifest.json`);
      if (!existing) throw new Error(`no manifest for ${slug}@${version}`);
      const manifest = parseVersionManifest(existing);
      applyHealthVerdict(manifest, result, new Date(now()).toISOString());
      await writeObject(`${prefix}/manifest.json`, Buffer.from(JSON.stringify(manifest, null, 2)), 'application/json');
    },

    async putDerivedArtifact(slug, version, name, body, contentType) {
      await writeObject(`${versionPrefix(slug, version)}/${name}`, body, contentType);
    },

    async getDerivedArtifact(slug, version, name) {
      return readObject(`${versionPrefix(slug, version)}/${name}`);
    },

    async getKitRegistry() {
      const body = await readObject(KIT_REGISTRY_OBJECT);
      if (!body) return null;
      return parseKitRegistry(body.toString('utf8'));
    },

    async getKitVersion(engineRef) {
      // The ref reaches here from a delivery manifest, so it is interpolated into an
      // object path only after a shape check — never trust a claim to be a commit sha.
      if (!/^[A-Za-z0-9-]+$/.test(engineRef)) return null;
      const body = await readObject(`kits/${engineRef}.json`);
      if (!body) return null;
      try {
        return parseKitSidecar(body.toString('utf8')).version ?? null;
      } catch {
        return null;
      }
    },
  };
}
