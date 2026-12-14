import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { useAuth, type User } from './AuthContext.js';
import { useFrameDocument } from './frameLifecycle.js';
import { bindGameFrameReply, isFromGameFrame, isGameFrameNavigatedAway } from './frameMessage.js';
import { BRIDGE_NAMESPACE, PROTOCOL_VERSION } from './mp/protocol.js';

export type GameAuthProvider = 'google' | 'apple';

export type GameAuthMessage =
  | { t: 'auth:hello' }
  | { t: 'auth:request'; provider?: GameAuthProvider };

export interface GameAuthBridgeOptions {
  onRequestSignIn?: (provider?: GameAuthProvider) => boolean;
  interactive?: boolean;
}

const REQUEST_COOLDOWN_MS = 600;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Narrow one auth message out of the sandboxed game iframe.
export function parseGameAuthMessage(raw: unknown): GameAuthMessage | null {
  if (!isObject(raw) || raw.ns !== BRIDGE_NAMESPACE || raw.v !== PROTOCOL_VERSION) return null;
  if (raw.t === 'auth:hello') return { t: 'auth:hello' };
  if (raw.t === 'auth:request') {
    if (raw.provider === undefined) return { t: 'auth:request' };
    if (raw.provider === 'google' || raw.provider === 'apple') {
      return { t: 'auth:request', provider: raw.provider };
    }
    return null;
  }
  return null;
}

// Expose only public handle or profileName; never email, uid, or OAuth name.
export function publicGameAuthHandle(user: User | null | undefined): string | null {
  const handle = user?.handle?.trim();
  if (handle) return handle;
  const profileName = user?.profileName?.trim();
  if (profileName) return profileName;
  return null;
}

function appleButtonConfigured(appleSignIn: boolean): boolean {
  const servicesId = (import.meta.env.VITE_APPLE_SERVICES_ID as string) || '';
  return servicesId !== '' && appleSignIn;
}

export function useGameAuthBridge(
  frameRef: MutableRefObject<HTMLIFrameElement | null>,
  options?: GameAuthBridgeOptions,
) {
  const auth = useAuth();
  const user = auth?.user ?? null;
  const loading = Boolean(auth?.loading);
  const appleEnabled = appleButtonConfigured(Boolean(auth?.appleSignIn));
  const frameDocument = useFrameDocument(frameRef);
  const interactive = options?.interactive ?? true;

  const [modalOpen, setModalOpen] = useState(false);
  const [requestedProvider, setRequestedProvider] = useState<GameAuthProvider | null>(null);

  const replyRef = useRef<((payload: unknown) => void) | null>(null);
  const engagedNonceRef = useRef<unknown>(null);
  const lastRequestAtRef = useRef(-Infinity);
  const userRef = useRef<User | null>(user);
  userRef.current = user;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const appleEnabledRef = useRef(appleEnabled);
  appleEnabledRef.current = appleEnabled;
  const modalOpenRef = useRef(modalOpen);
  modalOpenRef.current = modalOpen;
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  const onRequestRef = useRef(options?.onRequestSignIn);
  onRequestRef.current = options?.onRequestSignIn;

  const publishState = useCallback((overridePending?: boolean) => {
    const reply = replyRef.current;
    if (!reply) return;
    const currentUser = userRef.current;
    // Wait for /api/auth/me before reporting signed-out on initial load.
    if (loadingRef.current && !currentUser) return;
    const pending = overridePending ?? (modalOpenRef.current && !currentUser);
    reply({
      ns: BRIDGE_NAMESPACE,
      v: PROTOCOL_VERSION,
      t: 'auth:state',
      available: true,
      signedIn: Boolean(currentUser),
      handle: publicGameAuthHandle(currentUser),
      appleSignIn: appleEnabledRef.current,
      pending,
    });
  }, []);

  const closeModal = useCallback(() => {
    modalOpenRef.current = false;
    setModalOpen(false);
    setRequestedProvider(null);
    publishState(false);
    frameRef.current?.contentWindow?.focus();
  }, [frameRef, publishState]);

  useEffect(() => {
    if (user && modalOpenRef.current) {
      modalOpenRef.current = false;
      setModalOpen(false);
      setRequestedProvider(null);
      frameRef.current?.contentWindow?.focus();
    }
    publishState();
  }, [user, loading, appleEnabled, modalOpen, publishState, frameRef]);

  useEffect(() => {
    if (frameDocument > 1 || isGameFrameNavigatedAway(frameRef.current)) {
      if (isGameFrameNavigatedAway(frameRef.current)) {
        replyRef.current = null;
        engagedNonceRef.current = null;
      }
      if (modalOpenRef.current) {
        modalOpenRef.current = false;
        setModalOpen(false);
        setRequestedProvider(null);
      }
    }
  }, [frameDocument, frameRef]);

  useEffect(() => {
    let cancelled = false;

    function onMessage(event: MessageEvent) {
      if (cancelled) return;
      if (!isFromGameFrame(event, frameRef.current)) return;
      const message = parseGameAuthMessage(event.data);
      if (!message) return;

      if (message.t === 'auth:hello') {
        replyRef.current = bindGameFrameReply(frameRef.current);
        engagedNonceRef.current = (event.data as { documentNonce?: unknown } | null)?.documentNonce ?? null;
        publishState();
        return;
      }

      const nonce = (event.data as { documentNonce?: unknown } | null)?.documentNonce ?? null;
      if (!replyRef.current || nonce !== engagedNonceRef.current) return;
      if (isGameFrameNavigatedAway(frameRef.current)) return;

      if (loadingRef.current && !userRef.current) return;

      if (userRef.current) {
        publishState(false);
        return;
      }

      if (!interactiveRef.current || document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastRequestAtRef.current < REQUEST_COOLDOWN_MS) return;
      lastRequestAtRef.current = now;

      if (onRequestRef.current?.(message.provider)) {
        publishState(false);
        return;
      }

      modalOpenRef.current = true;
      setRequestedProvider(message.provider ?? null);
      setModalOpen(true);
      publishState(true);
    }

    window.addEventListener('message', onMessage);
    return () => {
      cancelled = true;
      replyRef.current = null;
      engagedNonceRef.current = null;
      window.removeEventListener('message', onMessage);
    };
  }, [frameRef, publishState]);

  return {
    modalOpen,
    requestedProvider,
    closeModal,
  };
}
