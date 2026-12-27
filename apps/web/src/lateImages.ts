import type { LateImageLine } from '@gamedevpl/contract';
import type { FetchProgress } from './fetchProgress.js';

type Listener = { image: (line: LateImageLine) => void; progress: (progress: FetchProgress) => void };

// Images still downloading after their document; late listeners get a replay.
export class LateImages {
  private readonly images = new Map<string, string>();
  private readonly listeners = new Set<Listener>();
  private progress: FetchProgress = { loaded: 0, total: null };

  add(line: LateImageLine): void {
    if (this.images.has(line.name)) return;
    this.images.set(line.name, line.src);
    for (const listener of this.listeners) listener.image(line);
  }

  // A retry starts over; the player should not see it shrink.
  report(progress: FetchProgress): void {
    if (progress.loaded < this.progress.loaded) return;
    this.progress = progress;
    for (const listener of this.listeners) listener.progress(progress);
  }

  subscribe(listener: Listener): () => void {
    listener.progress(this.progress);
    for (const [name, src] of this.images) listener.image({ name, src });
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
