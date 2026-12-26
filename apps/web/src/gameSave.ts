import { MAX_GAME_SAVE_BYTES } from '@gamedevpl/contract';
import { useEffect, type MutableRefObject } from 'react';
import { BRIDGE_NAMESPACE, PROTOCOL_VERSION } from './mp/protocol.js';
import { deleteGameSave, fetchGameSave, putGameSave, SIGNED_OUT } from './gameSaveApi.js';
import { accountSaveState, deviceSaveState, retireDeviceSave, writeDeviceSave } from './gameSaveDevice.js';
import { bindGameFrameReply, isFromGameFrame } from './frameMessage.js';

/**
 * The shell half of durable per-player progress (docs/persistent-world-plan.md P1).
 *
 * A game cannot reach the network — it runs in an opaque-origin iframe whose CSP has no
 * `connect-src` — so the arrangement is the same one multiplayer uses: the game's
 * GameKit `save` module posts a request over the bridge, and this code, which is
 * ordinary app code on the real origin holding the session cookie, makes the call.
 *
 * The bridge is turned on for **every** published game rather than only for games the
 * catalog flags as saving. Nothing happens until a game announces itself with
 * `save:hello`, and only a game that selected the module ever does — so the capability
 * is derived from what the game actually does, not from a declaration that could have
 * drifted from it. That is the same reasoning behind deriving touch support from source.
 *
 * Everything arriving from the frame is hostile input: types are checked, the payload is
 * size-capped before it is ever forwarded, and nothing from the game is rendered,
 * evaluated, or sent anywhere except this one API for this one slug.
 */

/** Mirrors MAX_GAME_SAVE_BYTES in the API. Checked here so a runaway game is stopped at
 *  the bridge rather than being handed to the network to reject. */
const MAX_SAVE_BYTES = MAX_GAME_SAVE_BYTES;

export type SaveRequest =
  | { t: 'save:hello'; version: number }
  /** An explicit re-read, answered with the same `save:state` frame as the handshake. */
  | { t: 'save:load' }
  | { t: 'save:put'; data: string; version: number }
  | { t: 'save:clear' };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toVersion(value: unknown): number {
  const version = typeof value === 'number' ? Math.trunc(value) : NaN;
  return Number.isFinite(version) && version >= 0 && version <= 1_000_000 ? version : 1;
}

/** Narrows one message out of the game frame. Returns null for anything else. */
export function parseGameSaveMessage(raw: unknown): SaveRequest | null {
  if (!isObject(raw) || raw.ns !== BRIDGE_NAMESPACE || raw.v !== PROTOCOL_VERSION) return null;
  if (raw.t === 'save:hello') return { t: 'save:hello', version: toVersion(raw.version) };
  if (raw.t === 'save:load') return { t: 'save:load' };
  if (raw.t === 'save:put') {
    // A game that posts a non-string, or something enormous, is buggy or hostile. Drop
    // it here: forwarding would spend a request to be told what we already know.
    if (typeof raw.data !== 'string' || raw.data.length === 0) return null;
    if (new Blob([raw.data]).size > MAX_SAVE_BYTES) return null;
    return { t: 'save:put', data: raw.data, version: toVersion(raw.version) };
  }
  if (raw.t === 'save:clear') return { t: 'save:clear' };
  return null;
}

/**
 * Serves save requests from the game running in `frameRef` for the published `slug`.
 *
 * Writes are serialized: at most one request is in flight, and while it is, only the
 * newest queued value survives. Without that, the module's own coalescing could still
 * race two writes past each other on a slow connection and land the older one last —
 * which is the one failure mode of a save system nobody forgives.
 */
export function useGameSaveBridge(frameRef: MutableRefObject<HTMLIFrameElement | null>, slug: string | undefined) {
  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    let writing = false;
    let onDevice = false;
    let latestRead = 0;
    let adoptedSnapshot: string | null = null;
    // Keep only the newest queued write for this effect's slug.
    type AccountWrite =
      | { data: string; version: number; snapshot: string | null; reply: (payload: Record<string, unknown>) => void }
      | { data: null; reply: (payload: Record<string, unknown>) => void };
    let pending: AccountWrite | null = null;

    async function persist(write: AccountWrite) {
      if (write.data === null) return deleteGameSave(slug!);
      await putGameSave(slug!, write.data, write.version);
      if (write.snapshot === null) return;
      retireDeviceSave(slug!, write.snapshot);
      if (adoptedSnapshot === write.snapshot) adoptedSnapshot = null;
    }

    function replyToDocument() {
      const reply = bindGameFrameReply(frameRef.current);
      return (payload: Record<string, unknown>) => {
        if (!cancelled) reply({ ns: BRIDGE_NAMESPACE, v: PROTOCOL_VERSION, ...payload });
      };
    }

    async function drainWrites() {
      if (writing) return;
      writing = true;
      try {
        // Drains past unmount: stopping would race cleanup's write against this one.
        while (pending) {
          const next = pending;
          pending = null;
          try {
            await persist(next);
            next.reply({ t: 'save:ack', ok: true });
          } catch (error) {
            if (next.data === null) {
              next.reply({ t: 'save:ack', ok: false, error: 'clear failed' });
              continue;
            }
            // Reported, never thrown at the game: a failed save must not be able to
            // break a round that is otherwise going fine. The module surfaces it as
            // `save.lastError` for an author to notice.
            next.reply({ t: 'save:ack', ok: false, error: error instanceof Error ? error.message : 'save failed' });
          }
        }
      } finally {
        writing = false;
      }
    }

    async function onMessage(event: MessageEvent) {
      // Pin to this theater's frame: any other window posting `gdp` traffic is not the
      // game we are serving, and must not read or write this player's save.
      if (!isFromGameFrame(event, frameRef.current)) return;
      const message = parseGameSaveMessage(event.data);
      if (!message) return;
      const postToGame = replyToDocument();

      if (message.t === 'save:hello' || message.t === 'save:load') {
        // A late empty response must not adopt a guest save over a newer account load.
        const read = ++latestRead;
        try {
          const save = await fetchGameSave(slug!);
          if (cancelled || read !== latestRead) return;
          onDevice = save === SIGNED_OUT;
          adoptedSnapshot = null;
          if (save === SIGNED_OUT) return postToGame(deviceSaveState(slug!));
          if (!save) return postToGame({ t: 'save:state', available: false, retryable: false });
          const { state, snapshot } = accountSaveState(slug!, save);
          adoptedSnapshot = snapshot;
          postToGame(state);
        } catch {
          // A read that failed is also "no slot" as far as the game is concerned —
          // guessing optimistically here would let it write over a save we simply could
          // not read. But it is a *different* no: `retryable` tells the module this one
          // is worth one more attempt, so a blip at boot does not silently cost the
          // player their save for the rest of the session.
          if (!cancelled && read === latestRead) postToGame({ t: 'save:state', available: false, retryable: true });
        }
        return;
      }

      if (onDevice) return writeDeviceSave(slug!, message, postToGame);

      if (message.t === 'save:put') {
        pending = { data: message.data, version: message.version, snapshot: adoptedSnapshot, reply: postToGame };
        void drainWrites();
        return;
      }

      if (message.t === 'save:clear') {
        adoptedSnapshot = null;
        pending = { data: null, reply: postToGame };
        void drainWrites();
      }
    }

    window.addEventListener('message', onMessage);
    return () => {
      cancelled = true;
      window.removeEventListener('message', onMessage);
      // A running drain owns the pending write and preserves ordering.
      const last = pending;
      if (last && !writing) {
        pending = null;
        void persist(last).catch(() => undefined);
      }
    };
  }, [frameRef, slug]);
}
