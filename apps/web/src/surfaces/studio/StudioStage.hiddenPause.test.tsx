// @vitest-environment jsdom
import { dispatchFromFrame } from '../../test-utils/frameMessage.js';

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import { postGameHostMessage } from '../../gamePlayer.js';
import { StudioStage, type StudioStageProps } from './StudioStage.js';

vi.mock('../../gamePlayer.js', async () => {
  const actual = await vi.importActual<typeof import('../../gamePlayer.js')>('../../gamePlayer.js');
  return { ...actual, postGameHostMessage: vi.fn() };
});

const posted = vi.mocked(postGameHostMessage);
const game = (body: string) =>
  `<!doctype html><html><head></head><body><canvas id="game">${body}</canvas></body></html>`;

describe('StudioStage hidden behind Manage', () => {
  let host: HTMLDivElement;
  let root: Root;
  const onStatusChange = vi.fn();

  const render = (body: string, stageHidden: boolean) => {
    const html = game(body);
    const props: StudioStageProps = {
      token: 'tok',
      title: 'Sky Dodge',
      published: false,
      source: { html, rawHtml: html, origin: { kind: 'staged', at: 1, versionLabel: null } },
      posture: 'watch',
      onPostureChange: vi.fn(),
      covered: false,
      stageHidden,
      onStatusChange,
    };
    return act(async () => root.render(<StudioStage {...props} />));
  };
  const frame = () => host.querySelector('iframe')!;
  const sent = (type: string) => posted.mock.calls.filter(([, message]) => message.type === type).length;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    posted.mockReset();
    onStatusChange.mockReset();
  });

  it('pauses a build that loads while hidden, then resumes it once shown', async () => {
    await render('A', true);
    await render('B', true);
    posted.mockClear();

    await act(async () => void frame().dispatchEvent(new Event('load')));
    expect(sent('pause')).toBe(1);

    const ready = new MessageEvent('message', { data: { type: 'gdpl-document-ready' } });
    Object.defineProperty(ready, 'source', { value: frame().contentWindow });
    await act(async () => void window.dispatchEvent(ready));
    expect(sent('pause')).toBe(2);

    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect(sent('resume')).toBe(0);

    await render('B', false);
    expect(sent('resume')).toBe(1);
  });

  it('does not pause a build that loads while visible', async () => {
    await render('A', false);
    posted.mockClear();
    await act(async () => void frame().dispatchEvent(new Event('load')));
    expect(sent('pause')).toBe(0);
  });

  it('does not call a paused hidden game blank', async () => {
    await render('A', true);
    await render('B', true);
    const alive = { source: 'gdpl-player', type: 'alive', frames: 0 };
    await act(async () => dispatchFromFrame(frame().contentWindow!, alive));
    expect(onStatusChange).not.toHaveBeenCalledWith({ kind: 'drew-nothing' });

    await render('B', false);
    await act(async () => dispatchFromFrame(frame().contentWindow!, alive));
    expect(onStatusChange).toHaveBeenCalledWith({ kind: 'drew-nothing' });
  });
});
