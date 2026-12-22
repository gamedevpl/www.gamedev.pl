import type { Firestore } from '@google-cloud/firestore';
import type { LandingPagesChange, LandingPagesConfig } from '../records/landing-pages.js';
import { applyLandingPagesChange, normalizeLandingPagesConfig } from './landing-pages.js';

// Games allowed to draw the player chrome themselves; written by operators.
export class OwnShellGames {
  // Used without a database, by tests and local development.
  private local: LandingPagesConfig | null = null;

  constructor(private db: Firestore | null = null) {}

  // The landing allowlist's document shape, in a document of its own.
  async get(): Promise<LandingPagesConfig | null> {
    if (!this.db) return structuredClone(this.local);
    const snap = await this.db.collection('opsConfig').doc('ownShellGames').get();
    return snap.exists ? normalizeLandingPagesConfig(snap.data()) : null;
  }

  async update(change: LandingPagesChange, updatedBy: string): Promise<LandingPagesConfig> {
    if (!this.db) {
      this.local = applyLandingPagesChange(normalizeLandingPagesConfig(this.local), change, updatedBy);
      return structuredClone(this.local);
    }
    const ref = this.db.collection('opsConfig').doc('ownShellGames');
    return this.db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      const config = applyLandingPagesChange(normalizeLandingPagesConfig(snap.data()), change, updatedBy);
      transaction.set(ref, config);
      return config;
    });
  }
}
