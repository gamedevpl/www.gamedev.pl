import type { SpectatorTrip } from './spectator-brake.js';
import { Firestore } from '@google-cloud/firestore';

export const SESSION_BYTES = 8 * 1024 ** 3;
export const DAY_BYTES = 16 * 1024 ** 3;
export const GRACE = 30_000;

type RecordState = {
  enabled: boolean;
  brake?: SpectatorTrip;
  incidents?: string[];
  day: string;
  daily: number;
  session?: { id: string; owner: string; until: number; lease: number; used: number; ended: boolean };
};
export const UNCHANGED = Symbol('unchanged');
export type Update = (state: RecordState) => void | typeof UNCHANGED;
export type Ledger = (change?: Update) => Promise<RecordState>;

export function configuredSpectatorHost(env: NodeJS.ProcessEnv = process.env) {
  if (env.ZONE_SPECTATORS !== '1') return;
  return { ledger: env.ZONE_STORE === 'memory' ? memoryLedger() : firestoreLedger() };
}

export function memoryLedger(enabled = false): Ledger {
  let state: RecordState = { enabled, day: '', daily: 0 };
  return async (change) => {
    const draft = structuredClone(state);
    if (change && change(draft) !== UNCHANGED) state = draft;
    return structuredClone(state);
  };
}

export function firestoreLedger(firestore = new Firestore()): Ledger {
  const doc = firestore.collection('spectators').doc('pilot');
  return (change) =>
    firestore.runTransaction(async (tx) => {
      const snapshot = await tx.get(doc);
      const state = (snapshot.data() as RecordState | undefined) ?? { enabled: false, day: '', daily: 0 };
      if (change && change(state) !== UNCHANGED) tx.set(doc, state);
      return state;
    });
}

// Credit is prepaid. A crashed process loses its remaining block.
export class Allowance {
  private remaining = 0;
  private day = '';
  private refreshed = 0;
  used = 0;
  daily = 0;
  constructor(
    private ledger: Ledger,
    readonly id: string,
    readonly until: number,
    private owner: string,
    readonly limit = SESSION_BYTES,
    readonly dailyLimit = DAY_BYTES,
  ) {}

  async take(bytes: number, now = Date.now()) {
    if (now >= this.until) throw Error('expired');
    const day = new Date(now).toISOString().slice(0, 10);
    if (day !== this.day) this.remaining = 0;
    if (this.remaining < bytes || now - this.refreshed >= 5000 || day !== this.day) {
      const need = bytes - this.remaining;
      let reserved = 0;
      const next = await this.ledger((state) => {
        if (!state.enabled) throw Error(state.brake ? 'brake' : 'disabled');
        if (state.day !== day) {
          state.day = day;
          state.daily = 0;
        }
        let s = state.session;
        if (!s || s.id !== this.id) {
          if (s && ((!s.ended && s.lease > now && s.until > now) || s.until >= this.until)) throw Error('busy');
          s = state.session = { id: this.id, owner: this.owner, until: this.until, lease: 0, used: 0, ended: false };
        }
        if (s.ended || s.until !== this.until) throw Error('expired');
        if (s.owner !== this.owner && s.lease > now) throw Error('busy');
        s.owner = this.owner;
        s.lease = now + GRACE;
        if (need <= 0) return;
        reserved = Math.min(Math.max(8 * 1024 * 1024, need), this.limit - s.used, this.dailyLimit - state.daily);
        if (reserved < need) throw Error('budget');
        s.used += reserved;
        state.daily += reserved;
      });
      this.refreshed = now;
      this.day = day;
      this.remaining += reserved;
      this.used = next.session!.used - this.remaining;
      this.daily = next.daily - this.remaining;
    }
    this.remaining -= bytes;
    this.used += bytes;
    this.daily += bytes;
  }
  async end() {
    await this.ledger((state) => {
      if (state.session?.id === this.id && state.session.owner === this.owner) state.session.ended = true;
    });
  }
}
