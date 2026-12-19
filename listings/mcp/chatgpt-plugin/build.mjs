#!/usr/bin/env node
// Builds the ZIP for the OpenAI Platform's "Create draft from ZIP".
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
const PLACEHOLDER = 'REPLACE_WITH_DEMO_RECORDING_URL';

function fail(message) {
  console.error(`build failed: ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const demoIndex = args.indexOf('--demo-url');
const demoUrl = demoIndex >= 0 ? args[demoIndex + 1] : undefined;
if (demoIndex >= 0 && !/^https:\/\//.test(demoUrl ?? '')) fail('--demo-url must be an https link');

const manifest = JSON.parse(readFileSync(join(here, 'plugin.json'), 'utf8'));
const openai = manifest.extensions['com.openai'];
if (demoUrl) openai.review.demo_recording_url = demoUrl;
else delete openai.review.demo_recording_url;

// Limits from the OpenAI plugin submission docs.
const ui = openai.interface;
const limits = { displayName: 30, shortDescription: 30, longDescription: 4000, developerName: 80 };
for (const [field, max] of Object.entries(limits)) {
  if (!ui[field] || ui[field].length > max) fail(`interface.${field} must be 1-${max} characters`);
}
const cases = openai.review.test_cases;
if (cases.positive.length !== 5 || cases.negative.length !== 3) fail('need 5 positive and 3 negative test cases');
if (JSON.stringify(manifest).includes(PLACEHOLDER)) fail('a placeholder is still in plugin.json');

const stage = mkdtempSync(join(tmpdir(), 'gamedev-chatgpt-plugin-'));
try {
  writeFileSync(join(stage, 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  cpSync(join(here, 'mcp.json'), join(stage, 'mcp.json'));
  cpSync(join(here, 'assets'), join(stage, 'assets'), { recursive: true });
  // The skill comes from skills/gamedevpl, the repo's one source copy.
  mkdirSync(join(stage, 'skills', 'gamedevpl'), { recursive: true });
  cpSync(join(repoRoot, 'skills', 'gamedevpl', 'SKILL.md'), join(stage, 'skills', 'gamedevpl', 'SKILL.md'));

  const outDir = join(here, 'dist');
  mkdirSync(outDir, { recursive: true });
  const out = join(outDir, `gamedev-pl-chatgpt-${manifest.version}.zip`);
  rmSync(out, { force: true });
  execFileSync('zip', ['-r', '-X', out, 'plugin.json', 'mcp.json', 'assets', 'skills'], {
    cwd: stage,
    stdio: 'ignore',
  });
  console.log(out);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
