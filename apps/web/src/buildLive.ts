import type { RecentBuild, SubmissionStatus } from './submissionApi.js';

const CURRENTLY_MOVING_STATUSES = new Set<SubmissionStatus['status']>(['building', 'publishing']);

// The gate owning a delivery outranks an agent stall.
export function isBuildLive(status: SubmissionStatus): boolean {
  if (status.phase === 'failed' || status.status === 'needs_changes' || status.status === 'abandoned') return false;
  if (status.gateProgress) return true;
  if (status.phase === 'submitted') return status.stall !== 'gate_not_started';
  if (status.stall) return false;
  // A delivered build waits on its gate before the first stage reports.
  const newest = status.recentBuilds?.[0];
  if (newest?.verdict === 'pending' && newestBuildIsCurrentRound(status.recentBuilds ?? [], status)) return true;
  return CURRENTLY_MOVING_STATUSES.has(status.status);
}

export function isCurrentBuild(status: SubmissionStatus, build: RecentBuild | undefined): boolean {
  return Boolean(
    build && build.version === status.recentBuilds?.[0]?.version && newestBuildIsCurrentRound([build], status),
  );
}

// A delivered version still waits for our verdict, started or not.
export function gateOwesVerdict(status: SubmissionStatus | null): boolean {
  if (status?.gateProgress) return true;
  const builds = status?.recentBuilds ?? [];
  if (!status || status.failure || status.stall === 'gate_not_started') return false;
  return builds[0]?.verdict === 'pending' && newestBuildIsCurrentRound(builds, status);
}

export function isAwaitingVerification(status: SubmissionStatus, build = status.recentBuilds?.[0]): boolean {
  return build?.verdict === 'pending' && isCurrentBuild(status, build) && !isBuildLive(status);
}

// recentBuilds is slug history — its newest entry may be an older round.
export function newestBuildIsCurrentRound(builds: RecentBuild[], status: SubmissionStatus): boolean {
  if (builds.length === 0) return false;
  if (typeof status.jobId !== 'number') return true;
  if (typeof builds[0]?.jobId !== 'number') return true;
  return builds[0].jobId === status.jobId;
}
