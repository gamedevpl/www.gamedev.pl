// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { WasmModuleViewer } from './WasmModuleViewer.js';
import { encodeWasmBytes } from './wasmModuleInfo.js';

const MINIMAL_WASM = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x01, 0x04, 0x01, 0x60, 0x00, 0x00, 0x03, 0x02, 0x01, 0x00, 0x07,
  0x08, 0x01, 0x04, 0x69, 0x6e, 0x69, 0x74, 0x00, 0x00, 0x0a, 0x04, 0x01, 0x02, 0x00, 0x0b,
]);

describe('WasmModuleViewer', () => {
  it('renders parsed metadata, sections, exports, and actions instead of raw base64', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const onReplace = vi.fn();
    try {
      act(() => {
        root.render(
          <WasmModuleViewer
            path="wasm/flight.wasm"
            base64={encodeWasmBytes(MINIMAL_WASM)}
            editable
            onReplace={onReplace}
          />,
        );
      });
      expect(host.querySelector('[data-testid="wasm-module-viewer"]')).not.toBeNull();
      expect(host.textContent).toContain('wasm/flight.wasm');
      expect(host.textContent).toContain('WASM v1');
      expect(host.textContent).toContain('init');
      expect(host.textContent).toContain('Download .wasm');
      expect(host.textContent).toContain('Replace .wasm');
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
