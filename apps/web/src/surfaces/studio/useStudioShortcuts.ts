import { useEffect } from 'react';
import type { StudioMode } from '@gamedevpl/contract';
import { studioModeItems } from './studioModes.js';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.closest('.cm-editor, [contenteditable="true"]')) return true;
  return false;
}

export function useStudioShortcuts({
  hasSlug,
  canCode,
  hasStats,
  disabled,
  stageMaximized,
  onToggleCommandPalette,
  onModeChange,
  onRestoreStage,
}: {
  hasSlug: boolean;
  canCode: boolean;
  hasStats: boolean;
  disabled: boolean;
  stageMaximized: boolean;
  onToggleCommandPalette: () => void;
  onModeChange: (mode: StudioMode) => void;
  onRestoreStage: () => void;
}) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onToggleCommandPalette();
        return;
      }
      if (disabled) return;
      if (event.key === 'Escape' && stageMaximized) {
        event.preventDefault();
        onRestoreStage();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (isTypingTarget(event.target)) return;
      const item = studioModeItems({ hasSlug, canCode, hasStats }).find((entry) => entry.shortcut === event.key);
      if (!item?.available) return;
      event.preventDefault();
      onModeChange(item.mode);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasSlug, canCode, hasStats, disabled, stageMaximized, onToggleCommandPalette, onModeChange, onRestoreStage]);
}
