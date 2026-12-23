export type StudioToast = { id: number; text: string; undo?: () => void };

let current: StudioToast | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

export function setStudioToast(toast: StudioToast | null) {
  current = toast;
  listeners.forEach((listener) => listener());
}

// Says what just happened and offers a way back.
export function showStudioToast(text: string, undo?: () => void) {
  setStudioToast({ id: nextId++, text, undo });
}

export function subscribeStudioToast(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const currentStudioToast = () => current;
