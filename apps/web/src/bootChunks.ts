import { LOCALES } from '@gamedevpl/contract';

interface EmittedFile {
  type: string;
  code?: string;
  moduleIds?: readonly string[];
  imports?: readonly string[];
  viteMetadata?: { importedCss: ReadonlySet<string> };
}

const FRAME_ADAPTER = /\/src\/frameAdapterWorkerClient\.ts$/;

// Loaded lazily, yet no page or game renders without them.
const BOOT_MODULES = [
  /\/src\/App\.tsx$/,
  FRAME_ADAPTER,
  // The fallback when the worker cannot start.
  /\/src\/frameBootstrap\.ts$/,
  ...LOCALES.map((locale) => new RegExp(`/i18n/locales/${locale}\\.json$`)),
];

// Static imports only; App's text also names every lazy route.
export function withBootChunks(bundle: Record<string, EmittedFile>, reachable: ReadonlySet<string>): Set<string> {
  const chunkOf = (pattern: RegExp): string => {
    const found = Object.keys(bundle).find((name) => bundle[name]?.moduleIds?.some((id) => pattern.test(id)));
    // Otherwise a cached page breaks once a deploy drops the file.
    if (!found) throw new Error(`shell precache: no chunk holds ${pattern}`);
    return found;
  };
  // Vite emits a worker as an asset, named only in text.
  const adapterCode = bundle[chunkOf(FRAME_ADAPTER)]?.code ?? '';
  const worker = Object.keys(bundle).find(
    (name) => bundle[name]?.type === 'asset' && name.endsWith('.js') && adapterCode.includes(name.split('/').pop()!),
  );
  if (!worker) throw new Error('shell precache: the frame adapter worker is missing');

  const added = new Set<string>([worker]);
  const queue = BOOT_MODULES.map(chunkOf);
  while (queue.length > 0) {
    const name = queue.pop();
    if (name === undefined || added.has(name)) continue;
    added.add(name);
    bundle[name]?.viteMetadata?.importedCss.forEach((css) => added.add(css));
    queue.push(...(bundle[name]?.imports ?? []));
  }
  return new Set([...reachable, ...added]);
}
