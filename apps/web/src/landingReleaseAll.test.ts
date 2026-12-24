// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { gameLandingBootstrapScript } from '@gamedevpl/contract';

let port: { onmessage: ((event: { data: unknown }) => void) | null };
const NAMES = { steam: 'Steam', epic: 'Epic' };

// Runs the real bootstrap; only the browser channel is faked.
beforeEach(() => {
  document.body.innerHTML =
    '<button id="all" hidden data-gamedev-release="all"><span data-release-label="Saved">Notify</span></button>' +
    '<div data-gamedev-stores>' +
    '<button id="steam" hidden data-gamedev-release="steam"><span data-release-label="Saved">Steam</span></button>' +
    '<button id="epic" hidden data-gamedev-release="epic"><span data-release-label="Saved">Epic</span></button>' +
    '</div>';
  port = { onmessage: null };
  const channel = { port1: Object.assign(port, { postMessage() {}, close() {} }), port2: {} };
  const code = gameLandingBootstrapScript().slice('<script>'.length, -'</script>'.length);
  const frame = { addEventListener() {}, innerWidth: 0, innerHeight: 0 };
  new Function('window', 'parent', 'location', 'MessageChannel', code)(
    frame,
    { postMessage() {} },
    { hash: '#gdpl-landing=' + 'n'.repeat(24) },
    function () {
      return channel;
    },
  );
});
const send = (data: unknown) => port.onmessage!({ data });
const init = (live: string[], extra: object = { allStores: true }) =>
  send({ type: 'release-init', stores: ['steam', 'epic'], live, names: NAMES, openLabel: 'Open', ...extra });
const button = (id: string) => document.getElementById(id) as HTMLButtonElement;

it('marks the common button only when every upcoming store is saved', () => {
  init([]);
  expect(button('all').hidden).toBe(false);
  send({ type: 'release-state', saved: { steam: true, epic: false } });
  expect(button('all').hasAttribute('data-saved')).toBe(false);
  send({ type: 'release-state', saved: { epic: true } });
  expect(button('all').textContent).toBe('Saved');
  send({ type: 'release-state', saved: { steam: false } });
  expect(button('all').textContent).toBe('Notify');
  expect(button('epic').textContent).toBe('Saved');
});
it('ignores live stores and disappears once nothing is upcoming', () => {
  init(['steam']);
  send({ type: 'release-state', saved: { steam: false, epic: true } });
  expect(button('all').hasAttribute('data-saved')).toBe(true);
});
it.each([
  ['every store is live', ['steam', 'epic'], undefined],
  ['the site around it is older', [], {}],
])('stays hidden when %s', (_, live, extra) => {
  init(live, extra);
  expect(button('all').hidden).toBe(true);
  expect(button('steam').hidden).toBe(false);
});
