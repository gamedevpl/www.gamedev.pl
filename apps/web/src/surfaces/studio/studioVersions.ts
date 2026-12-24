import type { RecentBuild } from '@gamedevpl/contract';
import { buildMediaUrl, type BuildMediaItem, type SubmissionStatus } from '../../submissionApi.js';

type Builds = Pick<SubmissionStatus, 'recentBuilds' | 'totalBuildsCount' | 'media'>;

// Versions are addressed by hash; people count them, so say 14.
export function versionNumber(status: Builds | null, version: string | null | undefined): number | null {
  const index = status?.recentBuilds?.findIndex((build) => build.version === version) ?? -1;
  if (!version || index < 0 || !status?.totalBuildsCount) return null;
  return Math.max(1, status.totalBuildsCount - index);
}

export type StudioVersion = {
  build: RecentBuild;
  number: number | null;
  // A picture taken for this delivery, when one was kept.
  frame?: string;
};

// Our check's own frame first, then a shot sent meanwhile.
export function studioVersions(token: string, status: Builds | null): StudioVersion[] {
  const builds = status?.recentBuilds ?? [];
  const media = (status?.media ?? []).filter((item) => item.createdAt && item.label !== 'creator-reference');
  return builds.map((build, index) => {
    const from = Date.parse(build.createdAt);
    const until = index > 0 ? Date.parse(builds[index - 1]!.createdAt) : Infinity;
    const sent = media.find((item: BuildMediaItem) => {
      const at = Date.parse(item.createdAt!);
      return at >= from && at < until;
    });
    const shot = build.frame ?? sent;
    return {
      build,
      number: versionNumber(status, build.version),
      ...(shot ? { frame: buildMediaUrl(token, shot) } : {}),
    };
  });
}

// Agent notes run long; the first sentence names the change.
export function changeHeadline(summary: string): string {
  return summary.split(/(?<=[.!?])\s+/, 1)[0]!.trim();
}
