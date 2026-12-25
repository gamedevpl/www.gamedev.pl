// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectAgentsPage } from './ConnectAgentsPage.js';
import i18n from './i18n/index.js';

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container.remove();
  vi.unstubAllGlobals();
});

async function draw(cliOn: boolean, onStudio: () => void = () => undefined): Promise<void> {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes('/api/cli/enabled')) {
        return cliOn
          ? new Response(JSON.stringify({ enabled: true }), { status: 200 })
          : new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
      }
      return new Response('{}', { status: 404 });
    }),
  );
  root = createRoot(container);
  await act(async () => {
    root!.render(<ConnectAgentsPage onBack={() => undefined} onStudio={onStudio} />);
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('ConnectAgentsPage', () => {
  it('always shows the MCP endpoint and never a create-funnel CTA', async () => {
    await draw(false);
    expect(container.textContent).toMatch(/\/api\/mcp/);
    expect(container.querySelector('a[href="#mcp"]')).not.toBeNull();
    expect(container.querySelector('a[href="#cli"]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/Build My Game/i);
    expect(container.querySelector('a[href="/create"]')).toBeNull();
    expect(container.querySelector('a[href="/studio"]')).toBeNull();
  });

  it('opens Studio through in-app navigation, not a full reload', async () => {
    const onStudio = vi.fn();
    await draw(false, onStudio);
    const studio = [...container.querySelectorAll('button')].find((btn) => /studio/i.test(btn.textContent ?? ''));
    expect(studio).toBeDefined();
    act(() => {
      studio?.click();
    });
    expect(onStudio).toHaveBeenCalledTimes(1);
  });

  it('hides the installer one-liner while the CLI surface is off', async () => {
    await draw(false);
    expect(container.textContent).not.toMatch(/install\.sh/);
    expect(container.textContent).toMatch(/not public yet/i);
    expect(container.querySelector('.connect-start.is-off')).not.toBeNull();
    expect(container.querySelector('#cli pre')).toBeNull();
  });

  it('shows the checksummed installer when the CLI surface is on', async () => {
    await draw(true);
    expect(container.textContent).toMatch(/install\.sh/);
    expect(container.textContent).toMatch(/Node 22\.5/);
    expect(container.textContent).toMatch(/login opens your browser/i);
  });

  it.each(['en', 'pl'])('separates a new idea from an existing game in %s', async (language) => {
    await i18n.changeLanguage(language);
    await draw(true);
    const headings = Array.from(container.querySelectorAll('#cli .connect-card h3'));
    expect(headings.map((node) => node.textContent)).toEqual([
      i18n.t('connectAgents.cli.newTitle'),
      i18n.t('connectAgents.cli.existingTitle'),
    ]);
    const snippets = Array.from(container.querySelectorAll('#cli pre')).map((node) => node.textContent);
    expect(snippets[0]).toMatch(/^npx gamedevpl create "/);
    expect(snippets[1]).toBe('npx gamedevpl games\nnpx gamedevpl connect <slug>');
    expect(container.textContent).toContain(i18n.t('connectAgents.cli.existingDraft'));
  });

  it.each(['en', 'pl'])('shows all plugin clients and their distinct setup in %s', async (language) => {
    await i18n.changeLanguage(language);
    await draw(true);
    const section = container.querySelector('#plugins')!;
    const pick = (name: string) =>
      act(() => [...section.querySelectorAll('button')].find((button) => button.textContent === name)!.click());
    expect(section.querySelectorAll('.connect-chips button')).toHaveLength(9);
    expect(section.textContent).toContain('gamedevpl plugins install claude');
    pick('Mistral Vibe');
    expect(section.textContent).toContain('gamedevpl plugins install vibe');
    expect(section.textContent).toContain('gamedevpl plugins configure vibe');
    expect(section.textContent).toContain(i18n.t('connectAgents.plugins.update'));
    pick('Muse Code');
    expect(section.textContent).toContain(i18n.t('connectAgents.plugins.muse'));
    expect(section.textContent).not.toContain('gamedevpl plugins configure vibe');
    expect(section.textContent).toContain('gamedevpl plugins uninstall muse');
  });

  it('leads with the recording and jumps to a chapter on click', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    await draw(true);
    const video = container.querySelector('video')!;
    expect(video.muted).toBe(true);
    expect(video.getAttribute('aria-label')).toBeTruthy();
    const chapters = container.querySelectorAll<HTMLButtonElement>('.connect-chapter');
    expect(chapters).toHaveLength(3);
    act(() => chapters[2]!.click());
    expect(video.currentTime).toBeGreaterThan(10);
    expect(chapters[2]!.getAttribute('aria-current')).toBe('step');
    expect(play).toHaveBeenCalled();
    play.mockRestore();
  });

  it('copies exactly the command it shows', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText } });
    await draw(true);
    const button = container.querySelector<HTMLButtonElement>('.connect-start .connect-copy')!;
    await act(async () => button.click());
    expect(writeText).toHaveBeenCalledWith('npx gamedevpl');
    expect(button.textContent).toBe('Copied');
  });

  it('switches the installer to the chosen system', async () => {
    await draw(true);
    const windows = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Windows')!;
    act(() => windows.click());
    expect(container.querySelector('.connect-install pre')!.textContent).toMatch(/^irm .*install\.ps1 \| iex$/);
  });

  it('scrolls the hashed section into view on mount', async () => {
    if (!Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')) {
      Object.defineProperty(Element.prototype, 'scrollIntoView', {
        value: () => {},
        writable: true,
        configurable: true,
      });
    }
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    window.location.hash = '#cli';
    try {
      await draw(false);
      expect(spy.mock.instances).toContain(container.querySelector('#cli'));
    } finally {
      window.location.hash = '';
      spy.mockRestore();
    }
  });
});
