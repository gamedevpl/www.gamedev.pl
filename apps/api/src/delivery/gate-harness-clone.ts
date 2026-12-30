import type { HarnessRun } from './gate-sandbox.js';

export const HARNESS_SPARSE_DIRS = ['shared', 'tools', 'docs', 'references'] as const;

export interface CloneHarnessOptions {
  repo: string;
  token: string;
  engineRef: string;
  dir: string;
  cwd?: string;
}

// Shallow sparse clone skips unrelated games/, then scrubs PAT (BY-11).
export async function cloneHarnessRepo(run: HarnessRun, opts: CloneHarnessOptions): Promise<void> {
  const url = `https://x-access-token:${opts.token}@github.com/${opts.repo}.git`;
  const clone = await run(
    'git',
    ['clone', '--depth', '1', '--filter=blob:none', '--sparse', '--branch', opts.engineRef, url, opts.dir],
    opts.cwd ?? process.cwd(),
  );
  if (clone.code !== 0) throw new Error(`could not fetch harness at ${opts.engineRef}`);

  const sparse = await run('git', ['sparse-checkout', 'set', '--cone', ...HARNESS_SPARSE_DIRS], opts.dir);
  if (sparse.code !== 0) throw new Error(`could not sparse-checkout harness at ${opts.engineRef}`);

  const scrub = await run('git', ['remote', 'set-url', 'origin', `https://github.com/${opts.repo}.git`], opts.dir);
  if (scrub.code !== 0) throw new Error('could not scrub harness git credentials');
}
