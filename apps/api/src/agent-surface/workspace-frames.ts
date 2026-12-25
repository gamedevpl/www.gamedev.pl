// The latest delivery's gate frames, mounted beside the kit.
import type { GamesStore } from '../delivery/games-store.js';
import { parseGameMedia } from '../platform/game-media.js';
import type { SubmissionRecord } from '../platform/store.js';
import type { ReferenceArchive } from './workspace-references.js';

const MAX_FRAMES = 4;

// Empty when nothing was gated; get_gate_media stays available.
export async function loadLastFrames(
  gamesStore: Pick<GamesStore, 'getManifest' | 'getDerivedArtifact'>,
  record: Pick<SubmissionRecord, 'jobId' | 'slug' | 'previewVersion' | 'deliveredVersion'>,
): Promise<ReferenceArchive[]> {
  const { slug } = record;
  const version = record.previewVersion ?? record.deliveredVersion;
  if (!slug || !version) return [];
  const manifest = await gamesStore.getManifest(slug, version);
  if (manifest?.jobId !== record.jobId) return [];
  const metadata = await gamesStore.getDerivedArtifact(slug, version, 'media/metadata.json');
  const shots = parseGameMedia(metadata?.toString('utf8') ?? null)?.screenshots.slice(0, MAX_FRAMES) ?? [];
  const frames = await Promise.all(
    shots.map(async (shot) => ({
      name: `last-${shot.name}.png`,
      type: 'image/png',
      bytes: await gamesStore.getDerivedArtifact(slug, version, `media/${shot.file}`),
    })),
  );
  return frames.flatMap(({ bytes, ...frame }) => (bytes ? [{ ...frame, bytes }] : []));
}

export function frameKickoffLines(dir: string, names: readonly string[]): string[] {
  if (!names.length) return [];
  const paths = names.map((name) => `\`${dir}/${name}\``).join(', ');
  return [
    `What the creator last saw, as the gate captured it: ${paths}. \`read\` them together when the request is about looks; no \`get_gate_media\` call is needed.`,
  ];
}

// Sizes up front, so the agent opens only what it needs.
export function fileMapLine(files: ReadonlyArray<{ path: string; content: string }>): string {
  const listed = files
    .filter((file) => file.path.endsWith('.ts'))
    .map((file) => `${file.path} ${file.content.split('\n').length}`);
  return `Its code, in lines: ${listed.join(', ')}. Open what the request touches and \`grep\` the rest: every line you print is paid for again at each later step.`;
}
