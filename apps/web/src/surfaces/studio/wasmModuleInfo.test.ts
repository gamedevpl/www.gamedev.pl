import { describe, expect, it } from 'vitest';
import {
  decodeWasmBase64,
  encodeWasmBytes,
  formatByteSize,
  hasWasmMagic,
  inspectWasmBase64,
  isWasmPath,
} from './wasmModuleInfo.js';

function buildSampleWasm(): Uint8Array {
  const utf8 = (s: string) => [...Buffer.from(s, 'utf8')];
  const str = (s: string) => {
    const b = utf8(s);
    return [b.length, ...b];
  };
  const section = (id: number, body: number[]) => [id, body.length, ...body];
  const typeSec = section(1, [1, 0x60, 0, 0]);
  const importSec = section(2, [1, ...str('wasi_snapshot_preview1'), ...str('proc_exit'), 0x00, 0]);
  const funcSec = section(3, [1, 0]);
  const memSec = section(5, [1, 0x01, 4, 16]);
  const exportSec = section(7, [2, ...str('memory'), 0x02, 0, ...str('step'), 0x00, 1]);
  const codeSec = section(10, [1, 2, 0, 0x0b]);
  const customSec = section(0, [...str('producers'), 0x00]);
  return new Uint8Array([
    0x00,
    0x61,
    0x73,
    0x6d,
    0x01,
    0x00,
    0x00,
    0x00,
    ...typeSec,
    ...importSec,
    ...funcSec,
    ...memSec,
    ...exportSec,
    ...codeSec,
    ...customSec,
  ]);
}

describe('wasmModuleInfo', () => {
  it('parses sections, imports, exports, memory, and custom sections', () => {
    const raw = buildSampleWasm();
    const b64 = encodeWasmBytes(raw);
    expect(hasWasmMagic(raw)).toBe(true);
    expect(decodeWasmBase64(b64)).toEqual(raw);

    const info = inspectWasmBase64(b64);
    expect(info.valid).toBe(true);
    expect(info.version).toBe(1);
    expect(info.bytes).toBe(raw.byteLength);
    expect(info.functionCount).toBe(1);
    expect(info.memories).toEqual([{ initialPages: 4, maxPages: 16 }]);
    expect(info.imports).toEqual([{ module: 'wasi_snapshot_preview1', name: 'proc_exit', kind: 'func' }]);
    expect(info.exports).toEqual([
      { name: 'memory', kind: 'memory', index: 0 },
      { name: 'step', kind: 'func', index: 1 },
    ]);
    expect(info.sections.map((s) => s.customName ?? s.name)).toEqual([
      'Type',
      'Import',
      'Function',
      'Memory',
      'Export',
      'Code',
      'producers',
    ]);
  });

  it('includes imported memory limits in the memory summary', () => {
    const str = (s: string) => {
      const b = [...Buffer.from(s, 'utf8')];
      return [b.length, ...b];
    };
    const importBody = [1, ...str('env'), ...str('memory'), 0x02, 0x01, 2, 4];
    const raw = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 2, importBody.length, ...importBody]);
    const info = inspectWasmBase64(encodeWasmBytes(raw));
    expect(info.valid).toBe(true);
    expect(info.imports).toEqual([{ module: 'env', name: 'memory', kind: 'memory' }]);
    expect(info.memories).toEqual([{ initialPages: 2, maxPages: 4 }]);
  });

  it('rejects corrupt base64 or non-WASM binaries gracefully', () => {
    expect(inspectWasmBase64('not valid base64!').valid).toBe(false);
    const bad = inspectWasmBase64(Buffer.from('hello world').toString('base64'));
    expect(bad.valid).toBe(false);
    expect(bad.error).toContain('magic');
    expect(formatByteSize(512)).toBe('512 B');
    expect(formatByteSize(2048)).toBe('2.0 KB');
    expect(isWasmPath('wasm/flight.wasm')).toBe(true);
    expect(isWasmPath('games/demo/wasm/flight.WASM')).toBe(true);
    expect(isWasmPath('game.ts')).toBe(false);
  });
});
