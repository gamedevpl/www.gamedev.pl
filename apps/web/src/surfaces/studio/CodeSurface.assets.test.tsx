// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import { CodeSurface } from './CodeSurface.js';
import * as api from './codeSurfaceApi.js';
import { resetCodeSurfaceSessionState } from './codeSurfaceSessionState.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetCodeSurfaceSessionState();
});

it.each([true, false])(
  'opens assets outside the text editor, diff and source search (readOnly %s)',
  async (readOnly) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    await i18n.changeLanguage('en');
    const content = 'SUQzBAAAAAAAIWRlbW8=';
    vi.spyOn(api, 'fetchCodeSurfaceSources').mockResolvedValue({
      slug: 'asset-demo',
      version: 'v1',
      deleted: [],
      readOnly,
      files: [
        { path: 'ion-drive.mp3', content, base: content },
        { path: 'unknown.xyz', content, encoding: 'base64' },
      ],
      staged: { totalBytes: 0, maxBytes: 1_000_000, maxFiles: 60, updatedAt: null },
    });
    vi.spyOn(api, 'fetchCodeSurfaceKitDeclaration').mockResolvedValue(null);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:clip');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<CodeSurface slug="asset-demo" onBack={() => {}} />));
      expect(host.querySelector('audio[controls]')?.getAttribute('src')).toBe('blob:clip');
      expect(host.querySelector('textarea,.code-surface-readonly-view,.code-surface-diff-toggle')).toBeNull();

      await act(async () => {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'F', ctrlKey: true, shiftKey: true, bubbles: true }),
        );
      });
      const input = host.querySelector<HTMLInputElement>('.code-surface-palette-input')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'SUQz');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(host.querySelectorAll('.code-surface-palette-option')).toHaveLength(0);
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      await act(async () =>
        host.querySelector<HTMLButtonElement>('[data-path="unknown.xyz"] .code-surface-rail-item')!.click(),
      );
      expect(host.textContent).toContain('No preview is available');
      expect(host.textContent).not.toContain(content);
      expect(revoke).toHaveBeenCalledWith('blob:clip');
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  },
);
