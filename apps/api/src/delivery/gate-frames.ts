import type { RecentBuild } from '@gamedevpl/contract';
import { readGateFrameRef } from '../platform/game-media.js';
import type { GamesStore } from './games-store.js';

type FrameReader = Pick<GamesStore, 'getDerivedArtifact'>;

const MAX_CACHED = 5_000;
// Frames may land after the verdict, so a miss expires.
const MISS_TTL_MS = 5 * 60_000;

// A failed read only costs the picture.
export function createBuildFrames(store: FrameReader | undefined, now: () => number) {
  const cache = new Map<string, { ref: string | null; expiresAt: number }>();

  async function refOf(slug: string, version: string): Promise<string | null> {
    if (!store) return null;
    const key = `${slug}/${version}`;
    const cached = cache.get(key);
    if (cached && cached.expiresAt > now()) return cached.ref;
    const ref = await readGateFrameRef(store, slug, version);
    if (cache.size >= MAX_CACHED) cache.clear();
    cache.set(key, { ref, expiresAt: ref ? Infinity : now() + MISS_TTL_MS });
    return ref;
  }

  return (slug: string, jobId: number, builds: readonly RecentBuild[]): Promise<RecentBuild[]> =>
    Promise.all(
      builds.map(async (build) => {
        // The frame route serves only this job's versions.
        if (build.jobId !== jobId || build.verdict === 'pending') return build;
        const ref = await refOf(slug, build.version).catch(() => null);
        return ref ? { ...build, frame: { source: 'gate' as const, ref } } : build;
      }),
    );
}
