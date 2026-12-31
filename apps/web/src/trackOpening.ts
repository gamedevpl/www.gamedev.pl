import { recordVisitEvent, type PlayVia } from './visitTelemetry.js';

const WINDOW_MS = 30_000;
const RECENT_MS = 10_000;

// Count foreground time from the first input in a published frame.
export function trackOpening(via: PlayVia | undefined, foreground: () => boolean) {
  const source = via ? { via } : {};
  let engaged = false;
  let finished = false;
  let timer: number | undefined;
  let previous: number | undefined;
  let elapsed = 0;
  let lastInput = 0;
  let held = false;

  function stop() {
    finished = true;
    if (timer !== undefined) window.clearInterval(timer);
  }

  function sync() {
    if (finished || !engaged) return;
    if (!foreground()) {
      previous = undefined;
      held = false;
      return;
    }
    const now = performance.now();
    // Discard suspended timers instead of claiming the gap as play.
    if (previous !== undefined && now - previous < 2500) elapsed += now - previous;
    previous = now;
    if (held) lastInput = elapsed;
    if (elapsed < WINDOW_MS) return;
    if (elapsed - lastInput <= RECENT_MS) recordVisitEvent({ type: 'play_retained_30s', ...source });
    stop();
  }

  function input() {
    if (finished || !foreground()) return;
    if (!engaged) {
      engaged = true;
      recordVisitEvent({ type: 'play_engaged', ...source });
      timer = window.setInterval(sync, 1000);
    }
    sync();
    lastInput = elapsed;
  }

  return {
    input,
    sync,
    stop,
    hold(down: boolean) {
      sync();
      held = down && engaged && foreground();
    },
  };
}
