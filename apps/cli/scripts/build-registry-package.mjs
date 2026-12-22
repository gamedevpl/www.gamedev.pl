// Packs an already built CLI bundle as the public `gamedevpl` npm package.
//   node build-registry-package.mjs <bundle> <version> <out-dir>
// The release archive stays `@gamedevpl/cli`: Creator Kits and `gamedevpl update` pin that name.
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [bundle, version, out] = process.argv.slice(2);
if (!bundle || !version || !out) throw new Error('usage: build-registry-package.mjs <bundle> <version> <out-dir>');

const cli = join(dirname(fileURLToPath(import.meta.url)), '..');
const printed = execFileSync(process.execPath, [resolve(bundle), '--version'], { encoding: 'utf8' }).trim();
if (printed !== version) throw new Error(`bundle prints ${printed}, expected ${version}`);

const stage = mkdtempSync(join(tmpdir(), 'gamedevpl-registry-'));
try {
  mkdirSync(join(stage, 'bin'));
  copyFileSync(resolve(bundle), join(stage, 'bin/gamedevpl.mjs'));
  chmodSync(join(stage, 'bin/gamedevpl.mjs'), 0o755);
  copyFileSync(join(cli, 'npm/README.md'), join(stage, 'README.md'));
  copyFileSync(join(cli, '../../LICENSE'), join(stage, 'LICENSE'));
  const manifest = {
    name: 'gamedevpl',
    version,
    description: 'Build browser games on gamedev.pl from your terminal, with your own coding agent.',
    keywords: ['gamedev', 'game', 'browser-game', 'cli', 'ai', 'coding-agent'],
    homepage: 'https://www.gamedev.pl/connect',
    bugs: 'https://github.com/gamedevpl/www.gamedev.pl/issues',
    // npm provenance requires this to match the publishing repository.
    repository: {
      type: 'git',
      url: 'git+https://github.com/gamedevpl/www.gamedev.pl.git',
      directory: 'apps/cli',
    },
    license: 'GPL-3.0-only',
    type: 'module',
    bin: { gamedevpl: 'bin/gamedevpl.mjs', 'git-remote-gamedevpl': 'bin/gamedevpl.mjs' },
    engines: { node: '>=22.5' },
  };
  writeFileSync(join(stage, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  mkdirSync(resolve(out), { recursive: true });
  const name = execFileSync(
    'npm',
    ['pack', stage, '--pack-destination', resolve(out), '--ignore-scripts', '--silent'],
    {
      encoding: 'utf8',
    },
  ).trim();
  console.log(join(resolve(out), name));
} finally {
  rmSync(stage, { recursive: true, force: true });
}
