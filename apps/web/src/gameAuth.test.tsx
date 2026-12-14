// @vitest-environment jsdom
import { notifyFrameDocument } from './frameLifecycle.js';
import { documentMessage } from './test-utils/frameMessage.js';
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthModal } from './AuthModal.js';
import type { User } from './AuthContext.js';
import { BRIDGE_NAMESPACE, PROTOCOL_VERSION } from './mp/protocol.js';
import {
  parseGameAuthMessage,
  publicGameAuthHandle,
  useGameAuthBridge,
  type GameAuthBridgeOptions,
} from './gameAuth.js';

const authState = vi.hoisted(() => ({
  user: null as User | null,
  loading: false,
  appleSignIn: false,
}));

vi.mock('./AuthContext.js', () => ({
  useAuth: () => authState,
}));

function frame(payload: Record<string, unknown>) {
  return { ns: BRIDGE_NAMESPACE, v: PROTOCOL_VERSION, ...payload };
}

describe('parseGameAuthMessage', () => {
  it('accepts auth:hello and auth:request with valid providers', () => {
    expect(parseGameAuthMessage(frame({ t: 'auth:hello' }))).toEqual({ t: 'auth:hello' });
    expect(parseGameAuthMessage(frame({ t: 'auth:request' }))).toEqual({ t: 'auth:request' });
    expect(parseGameAuthMessage(frame({ t: 'auth:request', provider: 'google' }))).toEqual({
      t: 'auth:request',
      provider: 'google',
    });
    expect(parseGameAuthMessage(frame({ t: 'auth:request', provider: 'apple' }))).toEqual({
      t: 'auth:request',
      provider: 'apple',
    });
  });

  it('rejects unknown providers, foreign namespaces, and invalid shapes', () => {
    expect(parseGameAuthMessage(frame({ t: 'auth:request', provider: 'github' }))).toBeNull();
    expect(parseGameAuthMessage({ ns: 'other', v: PROTOCOL_VERSION, t: 'auth:hello' })).toBeNull();
    expect(parseGameAuthMessage({ ns: BRIDGE_NAMESPACE, v: 99, t: 'auth:hello' })).toBeNull();
    expect(parseGameAuthMessage(frame({ t: 'auth:state', signedIn: true }))).toBeNull();
    expect(parseGameAuthMessage(null)).toBeNull();
  });
});

describe('publicGameAuthHandle', () => {
  it('uses handle or profileName and never exposes email, uid, or OAuth name', () => {
    const privateOnly: User = {
      uid: 'g:12345',
      email: 'secret@gmail.com',
      name: 'Private Full Name',
      tier: 'standard',
    };
    expect(publicGameAuthHandle(privateOnly)).toBeNull();
    expect(publicGameAuthHandle({ ...privateOnly, profileName: 'PixelCaretaker' })).toBe('PixelCaretaker');
    expect(publicGameAuthHandle({ ...privateOnly, handle: 'grzegorz', profileName: 'PixelCaretaker' })).toBe(
      'grzegorz',
    );
  });
});

function Harness({
  options,
  onBridge,
}: {
  options?: GameAuthBridgeOptions;
  onBridge?: (bridge: ReturnType<typeof useGameAuthBridge>) => void;
}) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const bridge = useGameAuthBridge(frameRef, options);
  onBridge?.(bridge);
  return <iframe ref={frameRef} title="game" />;
}

describe('useGameAuthBridge', () => {
  let toGame: Array<Record<string, unknown>>;
  let container: HTMLDivElement;
  let root: Root | null;
  let latest: ReturnType<typeof useGameAuthBridge> | null;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    authState.user = null;
    authState.loading = false;
    authState.appleSignIn = false;
    toGame = [];
    latest = null;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = null;
  });

  afterEach(() => {
    if (root) act(() => root!.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  function mount(options?: GameAuthBridgeOptions) {
    root = createRoot(container);
    const render = (nextOptions = options) => {
      act(() => {
        root!.render(
          <Harness
            options={nextOptions}
            onBridge={(bridge) => {
              latest = bridge;
            }}
          />,
        );
      });
    };
    render();
    const iframe = container.querySelector('iframe') as HTMLIFrameElement;
    const gameWindow = iframe.contentWindow as Window;
    vi.spyOn(gameWindow, 'postMessage').mockImplementation(((message: Record<string, unknown>) => {
      toGame.push(message);
    }) as typeof gameWindow.postMessage);

    const fromGame = (payload: Record<string, unknown>) => {
      act(() => {
        window.dispatchEvent(documentMessage('message', { origin: 'null', data: frame(payload), source: gameWindow }));
      });
    };
    return { fromGame, rerender: render, iframe };
  }

  it('stays quiet until auth:hello and then reports signed-out state', () => {
    const { fromGame } = mount();
    expect(toGame).toHaveLength(0);

    fromGame({ t: 'auth:hello' });
    expect(toGame).toHaveLength(1);
    expect(toGame[0]).toEqual(
      frame({
        t: 'auth:state',
        available: true,
        signedIn: false,
        handle: null,
        appleSignIn: false,
        pending: false,
      }),
    );
  });

  it('opens modal on auth:request, updates pending, and pushes signedIn when auth completes', () => {
    const { fromGame, rerender } = mount();
    fromGame({ t: 'auth:hello' });
    fromGame({ t: 'auth:request', provider: 'google' });

    expect(latest?.modalOpen).toBe(true);
    expect(latest?.requestedProvider).toBe('google');
    expect(toGame[toGame.length - 1]).toEqual(
      frame({
        t: 'auth:state',
        available: true,
        signedIn: false,
        handle: null,
        appleSignIn: false,
        pending: true,
      }),
    );

    // Simulate OAuth sign-in completing on the host.
    authState.user = {
      uid: 'g:42',
      email: 'player@gmail.com',
      name: 'Secret Name',
      handle: 'pixel_pl',
      tier: 'standard',
    };
    rerender();

    expect(latest?.modalOpen).toBe(false);
    const last = toGame[toGame.length - 1];
    expect(last).toEqual(
      frame({
        t: 'auth:state',
        available: true,
        signedIn: true,
        handle: 'pixel_pl',
        appleSignIn: false,
        pending: false,
      }),
    );
    expect(JSON.stringify(last)).not.toContain('player@gmail.com');
    expect(JSON.stringify(last)).not.toContain('Secret Name');
  });

  it('reports appleSignIn true only when both Services ID and server flag are set', () => {
    vi.stubEnv('VITE_APPLE_SERVICES_ID', 'pl.gamedev.web');
    authState.appleSignIn = true;
    const { fromGame } = mount();
    fromGame({ t: 'auth:hello' });
    expect(toGame[0]).toMatchObject({ t: 'auth:state', appleSignIn: true });
  });

  it('ignores auth:request before hello or while non-interactive', () => {
    const { fromGame } = mount({ interactive: false });
    fromGame({ t: 'auth:request', provider: 'google' });
    expect(latest?.modalOpen).toBe(false);

    fromGame({ t: 'auth:hello' });
    fromGame({ t: 'auth:request', provider: 'google' });
    expect(latest?.modalOpen).toBe(false);
  });

  it('delegates to onRequestSignIn when provided and handled', () => {
    const onRequestSignIn = vi.fn(() => true);
    const { fromGame } = mount({ onRequestSignIn });
    fromGame({ t: 'auth:hello' });
    fromGame({ t: 'auth:request', provider: 'apple' });
    expect(onRequestSignIn).toHaveBeenCalledWith('apple');
    expect(latest?.modalOpen).toBe(false);
  });

  it('clears pending state when modal is dismissed', () => {
    const { fromGame } = mount();
    fromGame({ t: 'auth:hello' });
    fromGame({ t: 'auth:request', provider: 'google' });
    expect(latest?.modalOpen).toBe(true);

    act(() => {
      latest!.closeModal();
    });
    expect(latest?.modalOpen).toBe(false);
    expect(toGame[toGame.length - 1]).toMatchObject({ t: 'auth:state', signedIn: false, pending: false });
  });

  it('portals AuthModal into the active fullscreenElement when native fullscreen is open', () => {
    const stage = document.createElement('section');
    document.body.appendChild(stage);
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: stage });
    root = createRoot(container);
    try {
      act(() => {
        root!.render(<AuthModal isOpen onClose={() => undefined} title="Sign in" subtitle="Join queue" />);
      });
      expect(stage.querySelector('.auth-modal-card')).not.toBeNull();
    } finally {
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
      stage.remove();
    }
  });

  it('waits for AuthContext loading and preserves handshake across initial frameDocument notification', () => {
    authState.loading = true;
    const { fromGame, rerender, iframe } = mount();

    fromGame({ t: 'auth:hello' });
    expect(toGame).toHaveLength(0);

    // Simulate GameFrame layout notification arriving right after auth:hello.
    act(() => {
      notifyFrameDocument(iframe, true);
    });

    authState.loading = false;
    authState.user = { uid: 'g:99', handle: 'grzegorz', tier: 'trusted' };
    rerender();

    expect(toGame).toHaveLength(1);
    expect(toGame[0]).toEqual(
      frame({
        t: 'auth:state',
        available: true,
        signedIn: true,
        handle: 'grzegorz',
        appleSignIn: false,
        pending: false,
      }),
    );
  });
});
