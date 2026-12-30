interface EmittedFile {
  type: string;
  moduleIds?: readonly string[];
  imports?: readonly string[];
}

// Loaded lazily, yet no page renders without them.
const BOOT_MODULES = [/\/src\/App\.tsx$/, /\/i18n\/locales\/en\.json$/, /\/i18n\/locales\/pl\.json$/];

// Static imports only; App's text also names every lazy route.
export function withBootChunks(bundle: Record<string, EmittedFile>, reachable: ReadonlySet<string>): Set<string> {
  const all = new Set(reachable);
  const queue = BOOT_MODULES.map((pattern) => {
    const found = Object.keys(bundle).find((name) => bundle[name]?.moduleIds?.some((id) => pattern.test(id)));
    // Otherwise a cached page breaks once a deploy drops the file.
    if (!found) throw new Error(`shell precache: no chunk holds ${pattern}`);
    return found;
  });
  while (queue.length > 0) {
    const name = queue.pop();
    if (name === undefined || all.has(name)) continue;
    all.add(name);
    queue.push(...(bundle[name]?.imports ?? []));
  }
  return all;
}
