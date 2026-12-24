// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import { stageNote } from './studioStageNote.js';
import { StudioStageStatusbar, type StudioStageStatusbarProps } from './StudioStageStatusbar.js';

const props = (over: Partial<StudioStageStatusbarProps> = {}): StudioStageStatusbarProps => ({
  title: 'Lantern Depths',
  origin: { kind: 'staged', at: 0, versionLabel: null },
  number: 14,
  stageStatus: { kind: 'ready' },
  deliveryInGate: false,
  newerStageWaiting: false,
  check: 'passed',
  posture: 'watch',
  reviewing: false,
  hasGame: true,
  phonePreview: false,
  onTogglePhonePreview: vi.fn(),
  fullscreen: false,
  onFullscreen: vi.fn(),
  onRestart: vi.fn(),
  onStop: vi.fn(),
  onExit: vi.fn(),
  onPlay: vi.fn(),
  ...over,
});

async function mount(over: Partial<StudioStageStatusbarProps> = {}) {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<StudioStageStatusbar {...props(over)} />));
  const ids = () =>
    Array.from(host.querySelectorAll<HTMLElement>('[data-testid^="studio-stage-"]')).map((el) => el.dataset.testid);
  return { host, ids };
}

describe('StudioStageStatusbar', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('offers play, phone size and full screen while watching, and says nothing when all is well', async () => {
    const { host, ids } = await mount();
    expect(ids()).toEqual([
      'studio-stage-bar',
      'studio-stage-phone',
      'studio-stage-fullscreen',
      'studio-stage-play-note-btn',
    ]);
    expect(host.querySelector('[role="status"]')?.textContent).toBe('');
  });

  it('keeps only restart, full screen and stop while playing', async () => {
    const onStop = vi.fn();
    const onRestart = vi.fn();
    const { host, ids } = await mount({ posture: 'play', onStop, onRestart });
    expect(ids()).toEqual([
      'studio-stage-bar',
      'studio-stage-restart',
      'studio-stage-fullscreen',
      'studio-stage-stop',
      'studio-stage-exit',
    ]);
    expect(host.querySelector('[role="status"]')?.textContent).toContain('14');
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="studio-stage-restart"]')!.click());
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="studio-stage-stop"]')!.click());
    expect(onRestart).toHaveBeenCalledTimes(1);
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('shows the way out of play without rating', async () => {
    const onExit = vi.fn();
    const onStop = vi.fn();
    const { host } = await mount({ posture: 'play', onExit, onStop });
    const exit = host.querySelector<HTMLButtonElement>('[data-testid="studio-stage-exit"]')!;
    expect(exit.textContent).toContain('Esc');
    await act(async () => exit.click());
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onStop).not.toHaveBeenCalled();
  });

  it('names the worst thing only, and never a cause it does not know', () => {
    const all = props({ newerStageWaiting: true, deliveryInGate: true, check: 'failed' });
    expect(stageNote({ ...all, stageStatus: { kind: 'crashed', message: 'boom' } })).toMatch(/crashed$/);
    expect(stageNote(all)).toMatch(/newerStageWaiting$/);
    expect(stageNote({ ...all, newerStageWaiting: false })).toMatch(/deliveryInGate$/);
    expect(stageNote(props({ check: 'failed' }))).toMatch(/failed$/);
    expect(stageNote(props({ origin: { kind: 'none', at: null, versionLabel: null }, check: 'failed' }))).toBeNull();
    for (const lng of ['en', 'pl']) {
      expect(i18n.t('studioPanel.ribbon.newerStageWaiting', { lng }).toLowerCase()).not.toContain('compile');
    }
  });
});
