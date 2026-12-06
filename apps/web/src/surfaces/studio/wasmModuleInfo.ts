export const WASM_MAX_FILE_BYTES = 4 * 1024 * 1024;
export const WASM_PAGE_BYTES = 64 * 1024;

export type WasmExternalKind = 'func' | 'table' | 'memory' | 'global' | 'tag';

export interface WasmSectionInfo {
  id: number;
  name: string;
  bytes: number;
  customName?: string;
}

export interface WasmImportInfo {
  module: string;
  name: string;
  kind: WasmExternalKind;
}

export interface WasmExportInfo {
  name: string;
  kind: WasmExternalKind;
  index: number;
}

export interface WasmMemoryInfo {
  initialPages: number;
  maxPages: number | null;
}

export interface WasmModuleInfo {
  valid: boolean;
  error?: string;
  bytes: number;
  version: number;
  sections: WasmSectionInfo[];
  imports: WasmImportInfo[];
  exports: WasmExportInfo[];
  memories: WasmMemoryInfo[];
  functionCount: number;
  dataSegmentCount: number;
}

const SECTION_NAMES: Record<number, string> = {
  0: 'Custom',
  1: 'Type',
  2: 'Import',
  3: 'Function',
  4: 'Table',
  5: 'Memory',
  6: 'Global',
  7: 'Export',
  8: 'Start',
  9: 'Element',
  10: 'Code',
  11: 'Data',
  12: 'DataCount',
};

const EXTERNAL_KINDS: Record<number, WasmExternalKind> = {
  0: 'func',
  1: 'table',
  2: 'memory',
  3: 'global',
  4: 'tag',
};

export function hasWasmMagic(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x61 &&
    bytes[2] === 0x73 &&
    bytes[3] === 0x6d &&
    bytes[4] === 0x01 &&
    bytes[5] === 0x00 &&
    bytes[6] === 0x00 &&
    bytes[7] === 0x00
  );
}

export function decodeWasmBase64(base64: string): Uint8Array | null {
  const compact = base64.replace(/\s+/g, '');
  if (!compact || compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return null;
  try {
    const raw = atob(compact);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function encodeWasmBytes(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return btoa(chunks.join(''));
}

export function isWasmPath(path: string): boolean {
  return /\.wasm$/i.test(path);
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

class WasmCursor {
  offset: number;
  private readonly view: Uint8Array;
  private readonly end: number;
  private readonly utf8 = new TextDecoder('utf-8', { fatal: false });

  constructor(view: Uint8Array, start = 0, end = view.byteLength) {
    this.view = view;
    this.offset = start;
    this.end = end;
  }

  get remaining(): number {
    return this.end - this.offset;
  }

  u8(): number {
    if (this.offset >= this.end) throw new Error('Unexpected end of WASM section');
    return this.view[this.offset++]!;
  }

  u32(): number {
    let value = 0;
    let shift = 0;
    for (let i = 0; i < 5; i++) {
      const byte = this.u8();
      value |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return value >>> 0;
      shift += 7;
    }
    throw new Error('Invalid LEB128 integer');
  }

  str(): string {
    const length = this.u32();
    if (length > this.remaining) throw new Error('String exceeds WASM section');
    const slice = this.view.subarray(this.offset, this.offset + length);
    this.offset += length;
    return this.utf8.decode(slice);
  }

  limits(): WasmMemoryInfo {
    const flags = this.u8();
    const initialPages = this.u32();
    const hasMax = (flags & 0x01) !== 0;
    const maxPages = hasMax ? this.u32() : null;
    return { initialPages, maxPages };
  }
}

function readImportDescriptor(cursor: WasmCursor, kindByte: number, memories: WasmMemoryInfo[]): void {
  if (kindByte === 0) {
    cursor.u32();
  } else if (kindByte === 1) {
    cursor.u8();
    cursor.limits();
  } else if (kindByte === 2) {
    memories.push(cursor.limits());
  } else if (kindByte === 3) {
    cursor.u8();
    cursor.u8();
  } else if (kindByte === 4) {
    cursor.u8();
    cursor.u32();
  }
}

export function inspectWasmBytes(bytes: Uint8Array): WasmModuleInfo {
  const empty: WasmModuleInfo = {
    valid: false,
    bytes: bytes.byteLength,
    version: 0,
    sections: [],
    imports: [],
    exports: [],
    memories: [],
    functionCount: 0,
    dataSegmentCount: 0,
  };
  if (bytes.byteLength < 8) return { ...empty, error: 'Binary too short for WebAssembly header' };
  if (bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    return { ...empty, error: 'Missing WebAssembly \\0asm magic header' };
  }
  const version = (bytes[4]! | (bytes[5]! << 8) | (bytes[6]! << 16) | (bytes[7]! << 24)) >>> 0;
  if (version !== 1) return { ...empty, version, error: `Unsupported WebAssembly version ${version}` };

  const sections: WasmSectionInfo[] = [];
  const imports: WasmImportInfo[] = [];
  const exports: WasmExportInfo[] = [];
  const memories: WasmMemoryInfo[] = [];
  let functionCount = 0;
  let dataSegmentCount = 0;

  try {
    const root = new WasmCursor(bytes, 8, bytes.byteLength);
    while (root.remaining > 0) {
      const id = root.u8();
      const size = root.u32();
      if (size > root.remaining) throw new Error('Truncated WebAssembly section');
      const sectionStart = root.offset;
      const sectionEnd = sectionStart + size;
      const sub = new WasmCursor(bytes, sectionStart, sectionEnd);
      const entry: WasmSectionInfo = { id, name: SECTION_NAMES[id] ?? `Section #${id}`, bytes: size };

      if (id === 0) {
        try {
          entry.customName = sub.str();
        } catch {
          entry.customName = undefined;
        }
      } else if (id === 2) {
        const count = sub.u32();
        for (let i = 0; i < count; i++) {
          const module = sub.str();
          const name = sub.str();
          const kindByte = sub.u8();
          readImportDescriptor(sub, kindByte, memories);
          imports.push({ module, name, kind: EXTERNAL_KINDS[kindByte] ?? 'func' });
        }
      } else if (id === 3) {
        functionCount = sub.u32();
      } else if (id === 5) {
        const count = sub.u32();
        for (let i = 0; i < count; i++) memories.push(sub.limits());
      } else if (id === 7) {
        const count = sub.u32();
        for (let i = 0; i < count; i++) {
          const name = sub.str();
          const kindByte = sub.u8();
          const index = sub.u32();
          exports.push({ name, kind: EXTERNAL_KINDS[kindByte] ?? 'func', index });
        }
      } else if (id === 11) {
        dataSegmentCount = sub.u32();
      }

      sections.push(entry);
      root.offset = sectionEnd;
    }
  } catch (error) {
    return {
      valid: false,
      error: error instanceof Error ? error.message : 'Failed to parse WebAssembly binary',
      bytes: bytes.byteLength,
      version,
      sections,
      imports,
      exports,
      memories,
      functionCount,
      dataSegmentCount,
    };
  }

  return {
    valid: true,
    bytes: bytes.byteLength,
    version,
    sections,
    imports,
    exports,
    memories,
    functionCount,
    dataSegmentCount,
  };
}

export function inspectWasmBase64(base64: string): WasmModuleInfo {
  const bytes = decodeWasmBase64(base64);
  if (!bytes) {
    return {
      valid: false,
      error: 'Invalid base64 payload',
      bytes: 0,
      version: 0,
      sections: [],
      imports: [],
      exports: [],
      memories: [],
      functionCount: 0,
      dataSegmentCount: 0,
    };
  }
  return inspectWasmBytes(bytes);
}

export interface WasmViewerLabels {
  subtitle: string;
  download: string;
  replace: string;
  size: string;
  functions: string;
  memory: string;
  exports: string;
  imports: string;
  sections: string;
  none: string;
  invalidBanner: string;
  replaceTooLarge: string;
  replaceInvalid: string;
  pagesUnit: string;
}

export const DEFAULT_WASM_VIEWER_LABELS: WasmViewerLabels = {
  subtitle: 'Compiled WebAssembly binary module (read-only inspector)',
  download: 'Download .wasm',
  replace: 'Replace .wasm',
  size: 'Binary size',
  functions: 'Functions',
  memory: 'Linear memory',
  exports: 'Exports',
  imports: 'Imports',
  sections: 'Binary sections',
  none: 'None',
  invalidBanner: 'Invalid WebAssembly binary',
  replaceTooLarge: 'File exceeds the 4 MiB WebAssembly module cap.',
  replaceInvalid: 'Selected file is not a valid WebAssembly v1 binary (\\0asm header missing).',
  pagesUnit: 'pages',
};

export function wasmViewerLabels(t: (key: string) => string): WasmViewerLabels {
  return {
    subtitle: t('studioPanel.code.wasm.subtitle'),
    download: t('studioPanel.code.wasm.download'),
    replace: t('studioPanel.code.wasm.replace'),
    size: t('studioPanel.code.wasm.size'),
    functions: t('studioPanel.code.wasm.functions'),
    memory: t('studioPanel.code.wasm.memory'),
    exports: t('studioPanel.code.wasm.exports'),
    imports: t('studioPanel.code.wasm.imports'),
    sections: t('studioPanel.code.wasm.sections'),
    none: t('studioPanel.code.wasm.none'),
    invalidBanner: t('studioPanel.code.wasm.invalidBanner'),
    replaceTooLarge: t('studioPanel.code.wasm.replaceTooLarge'),
    replaceInvalid: t('studioPanel.code.wasm.replaceInvalid'),
    pagesUnit: t('studioPanel.code.wasm.pagesUnit'),
  };
}
