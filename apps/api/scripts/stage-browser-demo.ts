// Operator-side only. This command never publishes or changes an active pointer.
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gameLandingProblem, type GameProject } from '@gamedevpl/contract';
import { assemblePublishedGameHtml } from '../src/platform/assemble.js';
import { landingImageBytes } from '../src/platform/landing-image.js';
import { imageSize, carriesPixels } from '../src/platform/image-size.js';
import { createGameArtifactBrowser } from '../src/catalog/game-artifact-browser.js';
import { verifyGameArtifact } from '../src/catalog/game-artifact.js';

const [slug, projectFile, assets, out] = process.argv.slice(2);
if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !projectFile || !assets || !out) {
  throw new Error('Expected slug, GameProject JSON, landing directory and empty output directory');
}
const project = JSON.parse(await readFile(projectFile, 'utf8')) as GameProject;
const html = await assemblePublishedGameHtml(project, { restrictNetwork: true });
const landing = await readFile(join(assets, 'LANDING.html'), 'utf8');
const problem = gameLandingProblem(landing);
if (problem) throw new Error(problem);
const cover = await readFile(join(assets, 'cover.png'));
if (cover.length > 3 * 1024 * 1024 || !imageSize(cover) || !carriesPixels(cover)) throw new Error('Invalid cover');
const files = {
  'bundle.html': Buffer.from(html),
  'LANDING.html': Buffer.from(landing),
  'OG.png': landingImageBytes('OG.png', await readFile(join(assets, 'OG.png'), 'base64')),
  'FAVICON.png': landingImageBytes('FAVICON.png', await readFile(join(assets, 'FAVICON.png'), 'base64')),
  'cover.png': cover,
};
const browser = await createGameArtifactBrowser({ executablePath: process.env.CHROME_PATH ?? '' });
try {
  await verifyGameArtifact({ slug, title: project.title, html, engineRef: 'browser-demo' }, browser.verify);
} finally {
  await browser.close();
}
await mkdir(out);
const hashes: Record<string, string> = {};
for (const [name, bytes] of Object.entries(files)) {
  hashes[name] = createHash('sha256').update(bytes).digest('hex');
  await writeFile(join(out, name), bytes, { flag: 'wx' });
}
console.log(JSON.stringify(hashes, null, 2));
