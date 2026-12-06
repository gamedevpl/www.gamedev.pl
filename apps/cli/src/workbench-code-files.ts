import { gameSourcePath, projectRuntimeRoot } from './source-project.js';
import { createHash, randomUUID } from 'node:crypto';
import {
  constants,
  closeSync,
  createReadStream,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  isDeliverablePath,
  isBinarySourcePath,
  isWasmSourcePath,
  previewMediaType,
  DELIVERY_RESERVED_SEGMENTS,
} from '@gamedevpl/contract';
import { withCheckoutWriter } from './workbench-lock.js';
import { pathInside } from './checkout-sync.js';

export type CodeCheckout = { root: string; slug: string };
export type CodeFile = { path: string; content: string; version: string; revision: string; readOnly: boolean };
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const MAX_FILE_BYTES = 1_000_000;
export const MAX_WASM_CODE_BYTES = 4 * 1024 * 1024;
export const MAX_WASM_CODE_BASE64_CHARS = Math.ceil(MAX_WASM_CODE_BYTES / 3) * 4;

export function isWasmCodePath(checkout: CodeCheckout, path: string): boolean {
  const projectPrefix = `${gameSourcePath(checkout.root, checkout.slug)}/`;
  return path.startsWith(projectPrefix) && isWasmSourcePath(path.slice(projectPrefix.length));
}

export function codeProjectId(checkout: CodeCheckout): string {
  return digest(`${realpathSync(checkout.root)}\0${checkout.slug}`);
}

export function codeFileAllowed(checkout: CodeCheckout, path: string): boolean {
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(checkout.slug)) throw Error('Invalid project');
  const projectPrefix = `${gameSourcePath(checkout.root, checkout.slug)}/`;
  const rel = path.slice(projectPrefix.length);
  const own =
    path.startsWith(projectPrefix) && isDeliverablePath(rel) && (!isBinarySourcePath(rel) || isWasmSourcePath(rel));
  const kit = /^shared\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.ts$/.test(path);
  return own || kit;
}

export function codeAssetListed(relative: string): boolean {
  const segments = relative.split('/');
  if (segments.some((part) => !/^[\p{L}\p{N}_-][\p{L}\p{M}\p{N}_. -]*$/u.test(part))) return false;
  if (segments.some((part) => DELIVERY_RESERVED_SEGMENTS.some((reserved) => reserved === part))) return false;
  return (
    Boolean(previewMediaType(relative)) ||
    /\.(?:bin|glb|gltf|fbx|obj|ktx2?|dds|ttf|woff2?|zip)$/i.test(relative) ||
    /^(?:assets|audio|cast|fonts|images|media|models|scenes|video|wasm)\//i.test(relative)
  );
}

function safePath(checkout: CodeCheckout, path: string): string {
  const root = realpathSync(checkout.root);
  const storagePath = codeStoragePath(root, path);
  const absolute = pathInside(root, storagePath);
  let current = root;
  for (const part of storagePath.split('/')) {
    current = join(current, part);
    if (lstatSync(current).isSymbolicLink()) throw Error('Symbolic links are unavailable');
  }
  return absolute;
}

export function codeStoragePath(root: string, path: string): string {
  const runtime = projectRuntimeRoot(root);
  const kit = runtime === root ? 'node_modules/@gamedevpl/gamekit' : '.gamedev/local/node_modules/@gamedevpl/gamekit';
  return (path === 'shared' || path.startsWith('shared/')) && existsSync(join(root, kit, 'shared'))
    ? `${kit}/${path}`
    : runtime !== root && (path === 'shared' || path.startsWith('shared/'))
      ? `.gamedev/local/${path}`
      : path;
}

export function readCodeFile(checkout: CodeCheckout, path: string): CodeFile {
  if (!codeFileAllowed(checkout, path)) throw Error('File outside this project');
  const absolute = safePath(checkout, path);
  const fd = openSync(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd, { bigint: true });
    const wasm = isWasmCodePath(checkout, path);
    const maxBytes = wasm ? MAX_WASM_CODE_BYTES : MAX_FILE_BYTES;
    if (!stat.isFile() || stat.nlink !== 1n || stat.size > BigInt(maxBytes))
      throw Error('File too large or unavailable');
    const bytes = readFileSync(fd);
    const revision = codeFileRevision(stat);
    if (revision !== codeFileRevision(fstatSync(fd, { bigint: true }))) throw Error('File changed while reading');
    // Older checkouts may already contain the encoded module.
    const legacyWasm = wasm && bytes.subarray(0, 6).toString('ascii') === 'AGFzbQ';
    const content = wasm && !legacyWasm ? bytes.toString('base64') : bytes.toString('utf8');
    if (!wasm && (content.includes('\0') || !Buffer.from(content).equals(bytes)))
      throw Error('Only UTF-8 text is available');
    const version = digest(`${revision}:${digest(content)}`);
    return {
      path,
      content,
      version,
      revision,
      readOnly: path.startsWith('shared/'),
    };
  } finally {
    closeSync(fd);
  }
}

export function openCodeAsset(checkout: CodeCheckout, path: string, revision: string) {
  const prefix = gameSourcePath(checkout.root, checkout.slug) + '/';
  const mime = previewMediaType(path);
  if (!mime || !path.startsWith(prefix) || !codeAssetListed(path.slice(prefix.length)))
    throw Error('File outside this project');
  const absolute = safePath(checkout, path);
  const fd = openSync(absolute, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd, { bigint: true });
    if (!stat.isFile() || stat.nlink !== 1n || codeFileRevision(stat) !== revision)
      throw Error('Asset changed or unavailable');
    const size = Number(stat.size);
    return { mime, size, stream: createReadStream(absolute, { fd, end: Math.max(0, size - 1) }) };
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

export function codeFileRevision(stat: {
  dev: bigint;
  ino: bigint;
  size: bigint;
  mtimeNs: bigint;
  ctimeNs: bigint;
}): string {
  return digest(`${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`);
}

export async function saveCodeFile(
  checkout: CodeCheckout,
  request: { projectId: string; path: string; version: string; content: string },
  isCurrent: () => boolean,
): Promise<{ status: 'saved'; file: CodeFile } | { status: 'conflict'; file?: CodeFile }> {
  return withCheckoutWriter(checkout.root, async () => {
    if (!isCurrent() || codeProjectId(checkout) !== request.projectId) return { status: 'conflict' };
    if (!codeFileAllowed(checkout, request.path)) throw Error('File outside this project');
    const absolute = safePath(checkout, request.path);
    if (request.path.startsWith('shared/')) throw Error('Creator Kit is read-only');
    const wasm = isWasmCodePath(checkout, request.path);
    let payload: string | Buffer = request.content;
    if (wasm) {
      const compact = request.content.replace(/\s+/g, '');
      const decoded = Buffer.from(compact, 'base64');
      if (
        !compact ||
        decoded.toString('base64') !== compact ||
        decoded.byteLength > MAX_WASM_CODE_BYTES ||
        decoded.byteLength < 8 ||
        decoded[0] !== 0x00 ||
        decoded[1] !== 0x61 ||
        decoded[2] !== 0x73 ||
        decoded[3] !== 0x6d ||
        decoded[4] !== 0x01 ||
        decoded[5] !== 0x00 ||
        decoded[6] !== 0x00 ||
        decoded[7] !== 0x00
      ) {
        throw Error('Invalid WebAssembly binary');
      }
      payload = decoded;
    } else if (Buffer.byteLength(request.content) > MAX_FILE_BYTES || request.content.includes('\0')) {
      throw Error('Invalid text');
    }
    const current = readCodeFile(checkout, request.path);
    if (current.version !== request.version) return { status: 'conflict', file: current };
    const temp = `${absolute}.play-${randomUUID()}`;
    try {
      writeFileSync(temp, payload, { flag: 'wx', mode: lstatSync(absolute).mode & 0o777 });
      const latest = readCodeFile(checkout, request.path);
      if (!isCurrent() || latest.version !== request.version) return { status: 'conflict', file: latest };
      renameSync(temp, absolute);
      return { status: 'saved', file: readCodeFile(checkout, request.path) };
    } finally {
      rmSync(temp, { force: true });
    }
  });
}
