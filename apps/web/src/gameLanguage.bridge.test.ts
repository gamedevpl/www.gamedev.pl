import { afterEach, describe, expect, it, vi } from 'vitest';
import { embedGameHtml, withGameLocale } from './gamePlayer.js';

type FrameWindow = Record<string, unknown> & {
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  close(): void;
};
type JsdomLike = { window: FrameWindow };
type JsdomOptions = { runScripts: 'dangerously'; pretendToBeVisual: boolean; beforeParse(win: FrameWindow): void };
// @ts-expect-error - jsdom ships no types here.
const { JSDOM } = (await import('jsdom')) as { JSDOM: new (html: string, options: JsdomOptions) => JsdomLike };

type Posted = { type?: string; current?: unknown };

let dom: JsdomLike | null = null;

async function runBridge(bodyHtml: string, gameKit?: Record<string, unknown>): Promise<Posted[]> {
  const posted: Posted[] = [];
  dom = new JSDOM(embedGameHtml(`<html><head></head><body>${bodyHtml}</body></html>`), {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(win: FrameWindow) {
      if (gameKit) win.GameKit = gameKit;
      win.addEventListener('message', (event: MessageEvent) => {
        if (event.data?.source === 'gdpl-player') posted.push(event.data as Posted);
      });
    },
  });
  for (let waited = 0; waited < 2000 && !posted.some((m) => m.type === 'controls'); waited += 5) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return posted;
}

afterEach(() => {
  dom?.window.close();
  dom = null;
});

describe('withGameLocale with a chosen game language', () => {
  it('lets the language chosen for the game win over the site language', () => {
    const html = '<html lang="en"></html>';
    expect(withGameLocale(html, 'pl', 'zh-hans')).toBe('<html lang="zh-hans"></html>');
    expect(withGameLocale(html, 'pl', null)).toContain('lang="pl"');
    expect(withGameLocale(html, 'pl', '"><script>')).toContain('lang="pl"');
  });
});

describe('the bridge language report', () => {
  const languagesFrom = (posted: Posted[]) => posted.filter((message) => message.type === 'languages').at(-1);

  it('lists the languages the kit says the game has', async () => {
    const posted = await runBridge('', {
      t: () => '',
      languages: ['en', 'pl', 'de'],
      locale: 'de',
      setLocale: () => undefined,
    });
    await vi.waitFor(() =>
      expect(languagesFrom(posted)).toMatchObject({ languages: ['en', 'pl', 'de'], current: 'de', live: true }),
    );
  });

  it('assumes the required en and pl on a kit that cannot list or switch', async () => {
    const posted = await runBridge('', { t: () => '', locale: 'pl' });
    await vi.waitFor(() =>
      expect(languagesFrom(posted)).toMatchObject({ languages: ['en', 'pl'], current: 'pl', live: false }),
    );
  });

  it('says nothing for a document without GameKit', async () => {
    const posted = await runBridge('');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(languagesFrom(posted)).toBeUndefined();
  });

  it('switches the kit on request, and reports a change made inside the game', async () => {
    const kit = {
      t: () => '',
      locale: 'en',
      setLocale(next: string) {
        kit.locale = next;
        (dom!.window.document as Document).documentElement.lang = next;
      },
    };
    const posted = await runBridge('', kit);
    (dom!.window as unknown as Window).postMessage({ source: 'gdpl-host', type: 'setLanguage', language: 'pl' }, '*');
    await vi.waitFor(() => expect(languagesFrom(posted)?.current).toBe('pl'));
    kit.setLocale('en');
    await vi.waitFor(() => expect(languagesFrom(posted)?.current).toBe('en'));
  });
});
