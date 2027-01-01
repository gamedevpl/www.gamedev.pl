import { expect, it } from 'vitest';
import { gameLandingBootstrapScript } from '@gamedevpl/contract';

const nonce = 'n'.repeat(24);

function boot() {
  const overPort: unknown[] = [];
  const overWindow: unknown[] = [];
  const port = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage: (data: unknown) => overPort.push(data),
    close() {},
  };
  const events: Array<{ type: string; detail: unknown }> = [];
  const frame = { addEventListener() {}, dispatchEvent: (event: CustomEvent) => events.push(event) } as unknown as {
    gamedevLanding?: { send: (message: object) => void };
  };
  const page = { addEventListener() {}, querySelector: () => null };
  const code = gameLandingBootstrapScript().slice('<script>'.length, -'</script>'.length);
  new Function('window', 'parent', 'location', 'document', 'MessageChannel', code)(
    frame,
    { postMessage: (data: unknown) => overWindow.push(data) },
    { hash: `#gdpl-landing=${nonce}` },
    page,
    function () {
      return { port1: port, port2: {} };
    },
  );
  overWindow.length = 0;
  return {
    events,
    overPort,
    overWindow,
    send: frame.gamedevLanding!.send,
    host: (data: unknown) => port.onmessage!({ data }),
  };
}

const open = { type: 'open', url: 'https://www.tiktok.com/minis/to8gTQNvLmj' };
const sent = { ...open, source: 'gamedev-landing' };

it('hands a link to the page through the window, where Safari keeps the tap', () => {
  const landing = boot();
  landing.host({ type: 'menu-init', taps: true });
  landing.send(open);
  landing.send({ type: 'play' });
  expect(landing.overWindow).toEqual([{ ...sent, nonce }]);
  expect(landing.overPort).toEqual([{ type: 'play', source: 'gamedev-landing' }]);
});

it('keeps the port for a page that does not know about taps', () => {
  const landing = boot();
  landing.host({ type: 'menu-init' });
  landing.send(open);
  expect(landing.overWindow).toEqual([]);
  expect(landing.overPort).toEqual([sent]);
});

it('lets the page know that a game covers it', () => {
  const landing = boot();
  landing.host({ type: 'cover', on: true });
  landing.host({ type: 'cover', on: false });
  expect(landing.events.map(({ type, detail }) => [type, detail])).toEqual([
    ['gamedev-cover', { on: true }],
    ['gamedev-cover', { on: false }],
  ]);
});
