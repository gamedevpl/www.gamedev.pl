// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmbedCodeButton } from './EmbedCodeButton.js';
import { buildEmbedSnippet } from './embedSnippet.js';
import i18n from './i18n/index.js';
import { setVisitSessionForTesting, VisitSession } from './visitTelemetry.js';

describe('EmbedCodeButton', () => {
  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
  });

  afterEach(() => {
    document.body.innerHTML = '';
    setVisitSessionForTesting(null);
    vi.restoreAllMocks();
  });

  it('escapes HTML attribute characters in buildEmbedSnippet', () => {
    const html = buildEmbedSnippet('https://www.gamedev.pl', 'bawidev', 'Bawi "Dev" <1> & Friends');
    expect(html).toContain('src="https://www.gamedev.pl/embed/bawidev"');
    expect(html).toContain('title="Bawi &quot;Dev&quot; &lt;1&gt; &amp; Friends"');
    expect(html).toContain('allow="fullscreen; autoplay"');
  });

  it('opens the modal, copies the iframe snippet, records copy_code, and closes on Escape', async () => {
    const sent: unknown[] = [];
    const session = new VisitSession('55555555-5555-4555-8555-555555555555', 0, (body) => sent.push(body));
    setVisitSessionForTesting(session);

    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(EmbedCodeButton, { slug: 'bawidev', title: 'Bawidev' }));
    });

    const trigger = container.querySelector<HTMLButtonElement>('button.embed-btn');
    expect(trigger?.textContent).toContain('Embed');

    await act(async () => {
      trigger?.click();
    });

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const textarea = dialog?.querySelector<HTMLTextAreaElement>('textarea.embed-modal-code');
    expect(textarea?.value).toContain('/embed/bawidev');

    const copyBtn = dialog?.querySelector<HTMLButtonElement>('button.primary-btn');
    await act(async () => {
      copyBtn?.click();
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledWith(textarea?.value);
    expect(copyBtn?.textContent).toMatch(/copied/i);

    session.flush();
    const events = sent.flatMap((body) => (body as { events: Array<{ type: string; step?: string }> }).events);
    expect(events).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'embed_step', step: 'copy_code' })]),
    );

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => root.unmount());
  });
});
