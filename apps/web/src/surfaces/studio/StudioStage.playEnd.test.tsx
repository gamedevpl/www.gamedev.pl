// @vitest-environment jsdom
import { documentMessage } from '../../test-utils/frameMessage.js';

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { postGameHostMessage } from '../../gamePlayer.js';
import i18n from '../../i18n/index.js';
import { StudioStage, type StudioStageProps } from './StudioStage.js';

const GAME_A = '<!doctype html><html><head></head><body><canvas id="game">A</canvas></body></html>';

function baseProps(overrides: Partial<StudioStageProps> = {}): StudioStageProps {
  return {
    token: 'tok',
    title: 'Sky Dodge',
    published: false,
    source: { html: GAME_A, rawHtml: GAME_A, origin: { kind: 'staged', at: Date.now(), versionLabel: null } },
    posture: 'watch',
    onPostureChange: vi.fn(),
    covered: false,
    ...overrides,
  };
}

async function mount(props: StudioStageProps) {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const rerender = async (next: StudioStageProps) => {
    await act(async () => {
      root.render(<StudioStage {...next} />);
    });
  };
  await rerender(props);
  return { host, rerender, unmount: () => root.unmount() };
}

vi.mock('../../gamePlayer.js', async (original) => ({
  ...(await original<typeof import('../../gamePlayer.js')>()),
  postGameHostMessage: vi.fn(),
}));
const mockedPostGameHostMessage = vi.mocked(postGameHostMessage);

describe('StudioStage while playing and after', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('resumes a game stopped for rating when play ends, so the preview is not left blank', async () => {
    const props = baseProps({ posture: 'play' });
    const { host, rerender, unmount } = await mount(props);
    const iframe = host.querySelector('iframe')!;
    const snapshot = { source: 'gdpl-player', type: 'snapshot', png: 'AAAA', paused: true };
    await act(async () => {
      window.dispatchEvent(
        documentMessage('message', { source: iframe.contentWindow, origin: 'null', data: snapshot }),
      );
    });
    expect(host.querySelector('.studio-stage-freeze')).not.toBeNull();
    // The played draft can be reported from here.
    expect(host.querySelector('.draft-report-toggle')).not.toBeNull();
    mockedPostGameHostMessage.mockClear();

    await rerender({ ...props, posture: 'watch' });
    expect(mockedPostGameHostMessage.mock.calls.map(([, message]) => message)).toContainEqual({ type: 'resume' });
    expect(host.querySelector('.studio-stage-freeze')).toBeNull();
    // Moving the bar must not reload the game.
    expect(host.querySelector('iframe')).toBe(iframe);
    unmount();
  });

  it('keeps the game paused when leaving play also hides the stage', async () => {
    const props = baseProps({ posture: 'play' });
    const { rerender, unmount } = await mount(props);
    mockedPostGameHostMessage.mockClear();
    const sent = () =>
      mockedPostGameHostMessage.mock.calls
        .map(([, message]) => message.type)
        .filter((type) => type === 'pause' || type === 'resume');

    await rerender({ ...props, posture: 'watch', stageHidden: true });
    expect(sent().at(-1)).toBe('pause');
    await rerender({ ...props, posture: 'watch', stageHidden: false });
    expect(sent().at(-1)).toBe('resume');
    unmount();
  });

  it('leaves play when the game says Quit, and drops the Esc hint the game took over', async () => {
    const onPostureChange = vi.fn();
    const { host, unmount } = await mount(baseProps({ posture: 'play', onPostureChange }));
    const iframe = host.querySelector('iframe')!;
    const send = (type: string) =>
      act(async () => {
        const data = { source: 'gdpl-player', type };
        window.dispatchEvent(documentMessage('message', { source: iframe.contentWindow, origin: 'null', data }));
      });
    const exit = host.querySelector('[data-testid="studio-stage-exit"]')!;
    expect(exit.querySelector('kbd')).not.toBeNull();
    await send('shell-menu');
    expect(exit.querySelector('kbd')).toBeNull();
    expect(onPostureChange).not.toHaveBeenCalled();
    await send('exit-game');
    expect(onPostureChange).toHaveBeenCalledWith('watch');
    unmount();
  });

  it('puts the bar with the way out above the game while playing', async () => {
    const props = baseProps({ posture: 'play' });
    const { host, rerender, unmount } = await mount(props);
    const order = () =>
      Array.from(host.querySelectorAll('[data-testid="studio-stage-bar"], .studio-stage-screen')).map((el) =>
        el.classList.contains('studio-stage-bar') ? 'bar' : 'game',
      );
    expect(order()).toEqual(['bar', 'game']);
    await rerender({ ...props, posture: 'watch' });
    expect(order()).toEqual(['game', 'bar']);
    unmount();
  });
});
