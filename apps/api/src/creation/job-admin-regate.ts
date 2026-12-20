// Operator verb: put one version of a job through the publish gate.
import { z } from 'zod';
import type { GamesStore, VersionManifest } from '../delivery/games-store.js';
import { isPublishableMode } from '../platform/publication-state.js';
import type { Store, SubmissionRecord } from '../platform/store.js';
import { isTerminal, resolveJobState } from './job-state.js';

export type JobGateTrigger = (input: {
  jobId: number;
  slug: string;
  version: string;
}) => Promise<{ buildId?: string; accepted?: boolean } | void> | void;

export interface JobRegateDeps {
  store: Store;
  gamesStore: GamesStore;
  gateTrigger: JobGateTrigger;
  now: () => number;
  log: { info: (context: object, message: string) => void; error: (context: object, message: string) => void };
}

export type JobRegateResult = { status: number; body: Record<string, unknown> };

export const JOB_REGATE_BODY_HINT =
  'Body: { "version": "<a version of this job, e.g. its green preview>", "reason"?: "<audit note>" }.';

const BodySchema = z.object({
  version: z.string().trim().min(1).max(128),
  reason: z.string().trim().max(500).optional(),
});

// Gate the candidate as is, or copy it into a fresh one.
type Plan = { kind: 'direct' } | { kind: 'copy' };

function planFor(record: SubmissionRecord, version: string, manifest: VersionManifest): Plan | { refusal: string } {
  if (manifest.gate?.green) return { refusal: 'already_gated' };
  const roundGeneration = record.roundGeneration ?? 1;
  const isCurrentCandidate =
    version === record.deliveredVersion &&
    isPublishableMode(manifest.deliveryMode) &&
    (manifest.roundGeneration ?? 1) === roundGeneration;
  // Never judged or crashed: only its gate is missing.
  if (isCurrentCandidate && !manifest.gate) return { kind: 'direct' };

  // Copies only what passed; red or unjudged versions are refused.
  if (manifest.previewGate?.green || manifest.gate?.green) return { kind: 'copy' };
  return { refusal: 'version_not_green' };
}

const REFUSAL_HINTS: Record<string, string> = {
  already_gated:
    'This version already has a green publish verdict. POST /api/admin/jobs/:id/publish with { expectedVersion }.',
  version_not_green:
    'Only a version with a green preview or publish verdict can be promoted. Pick one from GET /api/admin/jobs/:id/timeline.',
  version_not_found: 'No manifest for that version under this job’s slug. GET /api/admin/jobs/:id/timeline lists them.',
  version_of_other_job: 'That version was delivered by another job of the same game; regate it on that job.',
  round_closed: 'The job is finished or mid-publish; nothing to gate.',
  nothing_delivered: 'The job has no slug yet, so it has no versions.',
};

function refuse(status: number, error: string, extra: Record<string, unknown> = {}): JobRegateResult {
  return { status, body: { error, hint: REFUSAL_HINTS[error], ...extra } };
}

async function copyToPublishCandidate(
  deps: JobRegateDeps,
  record: SubmissionRecord,
  slug: string,
  version: string,
  manifest: VersionManifest,
): Promise<string | null> {
  const files: { path: string; content: string }[] = [];
  for (const path of manifest.sourceFiles) {
    const content = await deps.gamesStore.getSourceFile(slug, version, path);
    if (content === null) return null;
    files.push({ path, content });
  }
  // Same floor the owner's seal adds.
  if (!files.some((file) => file.path === 'PLAYTEST.json')) {
    files.push({ path: 'PLAYTEST.json', content: `${JSON.stringify({ expectProgress: ['round-start'] }, null, 2)}\n` });
  }
  const { version: copied } = await deps.gamesStore.putCandidateSources({
    slug,
    jobId: record.jobId,
    roundGeneration: record.roundGeneration ?? 1,
    files,
    backend: record.dispatch?.backend ?? record.builder,
    origin: 'seal',
    mode: 'publish',
    ...(manifest.kitEngineRef ? { kitEngineRef: manifest.kitEngineRef } : {}),
    ...(manifest.engineRef ? { engineRef: manifest.engineRef } : {}),
  });
  return copied;
}

export async function regateJobVersion(
  deps: JobRegateDeps,
  jobId: number,
  operatorUid: string,
  rawBody: unknown,
): Promise<JobRegateResult> {
  const parsed = BodySchema.safeParse(rawBody ?? {});
  if (!parsed.success) return { status: 400, body: { error: 'version_required', hint: JOB_REGATE_BODY_HINT } };
  const { version, reason } = parsed.data;

  const record = await deps.store.getSubmission(jobId);
  if (!record) return { status: 404, body: { error: 'not_found' } };
  const slug = record.slug;
  if (!slug) return refuse(409, 'nothing_delivered');
  const state = resolveJobState(record);
  if (!state || isTerminal(state) || state === 'publishing') return refuse(409, 'round_closed', { state });

  const manifest = await deps.gamesStore.getManifest(slug, version);
  if (!manifest) return refuse(404, 'version_not_found');
  if (manifest.jobId !== undefined && manifest.jobId !== jobId) {
    return refuse(409, 'version_of_other_job', { versionJobId: manifest.jobId });
  }
  const plan = planFor(record, version, manifest);
  if ('refusal' in plan) return refuse(409, plan.refusal, { state, deliveryMode: manifest.deliveryMode ?? 'publish' });

  const at = new Date(deps.now()).toISOString();
  const roundGeneration = record.roundGeneration ?? 1;
  let candidate = version;
  if (plan.kind === 'copy') {
    let copied: string | null;
    try {
      copied = await copyToPublishCandidate(deps, record, slug, version, manifest);
    } catch (error) {
      deps.log.error({ err: error, jobId, version }, 'operator regate could not copy the version');
      return { status: 502, body: { error: 'copy_failed' } };
    }
    if (!copied) return { status: 409, body: { error: 'version_incomplete' } };
    candidate = copied;
    await deps.store.setSubmissionDeliveredVersion(jobId, candidate, roundGeneration);
  } else if (manifest.gateCrash) {
    await deps.gamesStore.clearGateCrash?.(slug, version);
  }

  // Transitions are the audit trail: who, when, which version.
  const auditReason = `operator_regate:${version}${candidate !== version ? `->${candidate}` : ''}`;
  if (state === 'ready_for_review') {
    await deps.store.recordJobTransition(jobId, {
      to: 'building',
      at,
      by: 'operator',
      reason: 'operator_regate_claimed',
    });
  }
  await deps.store.recordJobTransition(jobId, { to: 'submitted', at, by: 'operator', reason: auditReason });

  const gate = await deps.gateTrigger({ jobId, slug, version: candidate });
  const buildId = gate && typeof gate === 'object' && typeof gate.buildId === 'string' ? gate.buildId : undefined;
  const started = Boolean(buildId || (gate && typeof gate === 'object' && gate.accepted === true));
  if (buildId) {
    // Stamped after the copy: earlier than the candidate reads as never started.
    const startedAt = new Date(deps.now()).toISOString();
    await deps.store
      .recordJobCost(jobId, { kind: 'gate_run', at: startedAt, by: 'cloud-build', ref: buildId, version: candidate })
      .catch(() => {});
  }
  deps.log.info(
    { operatorUid, jobId, slug, fromVersion: version, version: candidate, plan: plan.kind, buildId, started, reason },
    'operator job regate',
  );
  return {
    status: started ? 200 : 503,
    body: {
      ok: started,
      ...(started
        ? {}
        : { error: 'gate_unavailable', hint: 'The candidate is stored; the reconciler retries the start.' }),
      jobId,
      fromVersion: version,
      version: candidate,
      copied: plan.kind === 'copy',
      ...(buildId ? { buildId } : {}),
      next: 'When the verdict is green, POST /api/admin/jobs/:id/publish with { expectedVersion: version }.',
    },
  };
}
