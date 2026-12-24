import type { BuildMediaItem } from './submission-status.js';

// What a shelf row shows without opening its game.
export interface StudioShelfGlance {
  // Catalog publish time when this row is an improvement tip.
  livePublishedAt?: string;
  // Newest picture of this build; drafts have no catalog cover.
  cover?: BuildMediaItem;
  // The agent stopped and waits for the creator's reply.
  awaitsReply?: true;
  // An agent or our check is on this game right now.
  working?: true;
}
