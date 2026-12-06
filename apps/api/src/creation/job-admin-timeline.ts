// Operator read: one job's versions, gate runs and publish readiness.
import type { GamesStore, VersionManifest } from '../delivery/games-store.js';
import { isPublishableMode } from '../platform/publication-state.js';
import type { Store, SubmissionRecord } from '../platform/store.js';
import { reviewedPublishError } from './job-admin-publish.js';
import { isTerminal, resolveJobState } from './job-state.js';

const VERSIONS_READ = 30;

export const PUBLISH_HINTS: Record<string, string> = {
  expected_version_required:
    'Body: { "expectedVersion": "<deliveredVersion from GET /api/admin/jobs/:id/timeline>" }; optional override, overrideReason.',
  nothing_delivered:
    'No publish delivery on this job (a preview-only round). Promote its green preview with POST /api/admin/jobs/:id/regate { version }.',
  not_ready_for_review:
    'The job is not waiting for review. If its publish gate never ran or a newer preview passed, POST /api/admin/jobs/:id/regate { version }.',
  review_version_changed:
    'expectedVersion is not the delivered version. Re-read the timeline and send its deliveredVersion.',
  preview_superseded_delivery:
    'A newer preview replaced the delivered version. Promote that preview with POST /api/admin/jobs/:id/regate { version }.',
  not_gated:
    'The delivered version has no publish verdict yet. Wait for it, or POST /api/admin/jobs/:id/regate { version }.',
  gate_red: 'The publish gate failed this version. Read the report in the timeline.',
  not_publishable: 'The version is a preview or proposal, never publishable as is. Promote it with regate.',
  profile_required: 'The game owner has no publishable creator profile.',
  owner_changed: 'The game changed owner during the request. Retry.',
};

// Refusal with next step and the state it was judged on.
export function publishRefusal(error: string, record?: SubmissionRecord) {
  return {
    error,
    ...(PUBLISH_HINTS[error] ? { hint: PUBLISH_HINTS[error] } : {}),
    ...(record
      ? {
          state: resolveJobState(record),
          deliveredVersion: record.deliveredVersion,
          previewVersion: record.previewVersion,
        }
      : {}),
  };
}

export interface PublishReadiness {
  ok: boolean;
  expectedVersion?: string;
  error?: string;
  hint?: string;
}

export async function publishReadiness(record: SubmissionRecord, gamesStore: GamesStore): Promise<PublishReadiness> {
  const refuse = (error: string): PublishReadiness => ({ ok: false, error, hint: PUBLISH_HINTS[error] });
  if (!record.slug || !record.deliveredVersion) return refuse('nothing_delivered');
  const reviewError = reviewedPublishError(record, record.deliveredVersion);
  if (reviewError) return refuse(reviewError);
  const manifest = await gamesStore.getManifest(record.slug, record.deliveredVersion);
  if (!manifest?.gate) return refuse('not_gated');
  if (!manifest.gate.green) return refuse('gate_red');
  if (!isPublishableMode(manifest.deliveryMode)) return refuse('not_publishable');
  return { ok: true, expectedVersion: record.deliveredVersion };
}

function versionEntry(record: SubmissionRecord, manifest: VersionManifest) {
  return {
    version: manifest.version,
    createdAt: manifest.createdAt,
    mode: manifest.deliveryMode ?? 'publish',
    roundGeneration: manifest.roundGeneration ?? 1,
    ...(manifest.origin ? { origin: manifest.origin } : {}),
    delivered: manifest.version === record.deliveredVersion,
    preview: manifest.version === record.previewVersion,
    ...(manifest.gate
      ? { gate: { green: manifest.gate.green, ranAt: manifest.gate.ranAt, status: manifest.gate.status } }
      : {}),
    ...(manifest.previewGate
      ? { previewGate: { green: manifest.previewGate.green, ranAt: manifest.previewGate.ranAt } }
      : {}),
    ...(manifest.gateCrash ? { gateCrash: manifest.gateCrash } : {}),
    ...(manifest.gateAutoRetried ? { gateAutoRetried: manifest.gateAutoRetried } : {}),
    ...(manifest.gateProgress ? { gateStage: manifest.gateProgress.stage } : {}),
  };
}

type Warning = { code: string; message: string };

function warningsFor(record: SubmissionRecord, versions: ReturnType<typeof versionEntry>[]): Warning[] {
  const warnings: Warning[] = [];
  const state = resolveJobState(record);
  const delivered = versions.find((entry) => entry.delivered);
  const gateRuns = (record.costs ?? []).filter((cost) => cost.kind === 'gate_run');
  if (delivered && delivered.mode === 'publish' && !delivered.gate && !delivered.gateCrash) {
    const started = gateRuns.some((run) => run.version === delivered.version);
    warnings.push({
      code: started ? 'publish_gate_pending' : 'publish_gate_not_started',
      message: started
        ? `Publish gate for ${delivered.version} started, no verdict yet.`
        : `No gate run recorded for publish delivery ${delivered.version}. The reconciler restarts it once after 10 min; regate starts it now.`,
    });
  }
  if (record.previewVersion && record.deliveredVersion && record.previewVersion !== record.deliveredVersion) {
    warnings.push({
      code: 'preview_supersedes_delivery',
      message: `Preview ${record.previewVersion} is newer than delivery ${record.deliveredVersion}; publish refuses until it is promoted.`,
    });
  }
  if (state === 'ready_for_review' && !record.deliveredVersion) {
    warnings.push({
      code: 'preview_only_round',
      message: 'Round sealed on a green preview; nothing publishable until it is promoted (regate).',
    });
  }
  return warnings;
}

export async function loadJobTimeline(
  store: Store,
  gamesStore: GamesStore,
  jobId: number,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const record = await store.getSubmission(jobId);
  if (!record) return { status: 404, body: { error: 'not_found' } };
  const state = resolveJobState(record);
  const manifests = record.slug ? await gamesStore.listVersions(record.slug, { limit: VERSIONS_READ }) : [];
  const versions = manifests
    .filter((manifest) => manifest.jobId === undefined || manifest.jobId === jobId)
    .map((manifest) => versionEntry(record, manifest))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  const siblings = record.slug
    ? (await store.listActiveSubmissions())
        .filter((other) => other.slug === record.slug)
        .map((other) => ({ jobId: other.jobId, state: resolveJobState(other), createdAt: other.createdAt }))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    : [];
  const newestSibling = siblings.find((other) => other.state && !isTerminal(other.state));

  return {
    status: 200,
    body: {
      jobId,
      slug: record.slug,
      title: record.title,
      state,
      stateSince: record.stateSince,
      roundGeneration: record.roundGeneration ?? 1,
      deliveredVersion: record.deliveredVersion,
      previewVersion: record.previewVersion,
      agentState: record.agentState,
      agentEndedAt: record.agentEndedAt,
      transitions: record.transitions ?? [],
      gateRuns: (record.costs ?? []).filter((cost) => cost.kind === 'gate_run'),
      versions,
      warnings: warningsFor(record, versions),
      publish: await publishReadiness(record, gamesStore),
      sameGame: {
        jobs: siblings,
        ...(newestSibling && newestSibling.jobId !== jobId ? { supersededBy: newestSibling.jobId } : {}),
      },
      logsHint: `Cloud Logging: jsonPayload.jobId=${jobId} OR jsonPayload.delivery.jobId=${jobId}`,
    },
  };
}
