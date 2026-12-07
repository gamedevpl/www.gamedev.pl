import { withGamePreviewCsp } from '@gamedevpl/contract';
import Fastify from 'fastify';
import { readFile } from 'node:fs/promises';
import { buildContext, interpretBuildCommand } from '../../src/platform/build-command.js';

const gamePath = process.argv[2];
if (!gamePath) throw new Error('Pass the built budujemy-razem-z-tata index.html');
const readAsset = (name: string) => readFile(new URL(name, import.meta.url), 'utf8');
const [game, bridge, host, client] = await Promise.all([
  readFile(gamePath, 'utf8'),
  readAsset('bridge.js'),
  readAsset('index.html'),
  readAsset('host.js'),
]);
if (!/<\/body>/i.test(game)) throw new Error('Expected a standalone game document');
const html = game.replace(/<\/body>/i, () => '<script>' + bridge + '</script></body>');
const app = Fastify({ logger: false, bodyLimit: 32768 });
const address = '127.0.0.1:4189';
const origin = 'http://' + address;
app.addHook('onRequest', async (request, reply) => {
  reply
    .header('Cache-Control', 'no-store')
    .header('X-Content-Type-Options', 'nosniff')
    .header('X-Frame-Options', 'DENY');
  if (request.headers.host !== address) return reply.code(403).send();
});
app.get('/', async (_, reply) => reply.type('text/html').send(host));
app.get('/host.js', async (_, reply) => reply.type('text/javascript').send(client));
app.get('/game-document', async () => ({ html: withGamePreviewCsp(html) }));
let remaining = 48;
let active = false;
app.post('/command', async (request, reply) => {
  if (request.headers.origin !== origin || request.headers['content-type']?.split(';')[0] !== 'application/json')
    return reply.code(403).send();
  const text = (request.body as { text?: unknown } | null)?.text;
  if (typeof text !== 'string' || !text.trim() || text.length > 200) return reply.code(400).send();
  const objects = buildContext.safeParse((request.body as { objects?: unknown }).objects ?? []);
  if (!objects.success) return reply.code(400).send();
  if (active || remaining <= 0) return reply.code(429).send();
  active = true;
  remaining--;
  try {
    return await interpretBuildCommand(text.trim(), objects.data);
  } catch {
    return reply.code(503).send({ error: 'interpreter_unavailable' });
  } finally {
    active = false;
  }
});
await app.listen({ host: '127.0.0.1', port: 4189 });
console.log('Podgląd gry: ' + origin);
