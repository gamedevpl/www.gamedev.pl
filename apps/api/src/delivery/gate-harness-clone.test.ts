import { describe, expect, it, vi } from 'vitest';
import { cloneHarnessRepo, HARNESS_SPARSE_DIRS } from './gate-harness-clone.js';
import type { HarnessRun } from './gate-sandbox.js';

const baseOpts = {
  repo: 'gamedevpl/www.gamedev.pl-games',
  token: 'ghp_testtoken',
  engineRef: 'main',
  dir: '/tmp/gate-harness-abc',
  cwd: '/work',
};

describe('cloneHarnessRepo', () => {
  it('runs shallow sparse clone, sets cone dirs, and scrubs origin credentials in order', async () => {
    const run = vi.fn<HarnessRun>().mockResolvedValue({ code: 0, output: '' });

    await cloneHarnessRepo(run, baseOpts);

    expect(run.mock.calls).toEqual([
      [
        'git',
        [
          'clone',
          '--depth',
          '1',
          '--filter=blob:none',
          '--sparse',
          '--branch',
          'main',
          'https://x-access-token:ghp_testtoken@github.com/gamedevpl/www.gamedev.pl-games.git',
          '/tmp/gate-harness-abc',
        ],
        '/work',
      ],
      ['git', ['sparse-checkout', 'set', '--cone', ...HARNESS_SPARSE_DIRS], '/tmp/gate-harness-abc'],
      [
        'git',
        ['remote', 'set-url', 'origin', 'https://github.com/gamedevpl/www.gamedev.pl-games.git'],
        '/tmp/gate-harness-abc',
      ],
    ]);
  });

  it('throws and stops when git clone fails', async () => {
    const run = vi.fn<HarnessRun>().mockResolvedValueOnce({ code: 128, output: 'clone failed' });

    await expect(cloneHarnessRepo(run, baseOpts)).rejects.toThrow('could not fetch harness at main');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('throws and stops when sparse-checkout fails', async () => {
    const run = vi
      .fn<HarnessRun>()
      .mockResolvedValueOnce({ code: 0, output: '' })
      .mockResolvedValueOnce({ code: 1, output: 'sparse failed' });

    await expect(cloneHarnessRepo(run, baseOpts)).rejects.toThrow('could not sparse-checkout harness at main');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('throws when scrubbing origin credentials fails', async () => {
    const run = vi
      .fn<HarnessRun>()
      .mockResolvedValueOnce({ code: 0, output: '' })
      .mockResolvedValueOnce({ code: 0, output: '' })
      .mockResolvedValueOnce({ code: 1, output: 'scrub failed' });

    await expect(cloneHarnessRepo(run, baseOpts)).rejects.toThrow('could not scrub harness git credentials');
    expect(run).toHaveBeenCalledTimes(3);
  });
});
