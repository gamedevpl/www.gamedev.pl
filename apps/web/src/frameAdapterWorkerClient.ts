import type { AdaptedFrameDocument } from './frameBootstrapScript.js';

type Waiter = { resolve: (value: AdaptedFrameDocument) => void; reject: (error: Error) => void };
let worker: Worker | null = null;
export const WORKER_ANSWER_TIMEOUT_MS = 10_000;
let sequence = 0;
const waiters = new Map<number, Waiter>();

function startWorker(): Worker {
  const started = new Worker(new URL('./frameAdapter.worker.ts', import.meta.url), { type: 'module' });
  started.onmessage = (event: MessageEvent<{ id: number; result?: AdaptedFrameDocument; error?: string }>) => {
    const waiter = waiters.get(event.data.id);
    if (!waiter) return;
    waiters.delete(event.data.id);
    if (event.data.result) waiter.resolve(event.data.result);
    else waiter.reject(new Error(event.data.error ?? 'frame adapter failed'));
  };
  started.onerror = (event) => {
    // A worker that cannot start fails every waiter; callers fall back inline.
    event.preventDefault();
    abandon(started, 'frame adapter worker failed');
  };
  return started;
}

function abandon(target: Worker, reason: string): void {
  target.terminate();
  if (worker === target) worker = null;
  for (const waiter of waiters.values()) waiter.reject(new Error(reason));
  waiters.clear();
}

export function adaptInWorker(html: string): Promise<AdaptedFrameDocument> {
  worker ??= startWorker();
  const id = ++sequence;
  const target = worker;
  return new Promise((resolve, reject) => {
    // A script load dropped mid worker swap neither answers nor errors.
    const timer = setTimeout(() => {
      if (waiters.has(id)) abandon(target, 'frame adapter worker timed out');
    }, WORKER_ANSWER_TIMEOUT_MS);
    const settle = () => clearTimeout(timer);
    waiters.set(id, {
      resolve: (value) => (settle(), resolve(value)),
      reject: (error) => (settle(), reject(error)),
    });
    target.postMessage({ id, html });
  });
}
