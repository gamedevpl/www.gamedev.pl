import { useEffect } from 'react';
import type { StudioMode } from '@gamedevpl/contract';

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
  disabled,
  stageMaximized,
  onToggleCommandPalette,
  onModeChange,
  onRestoreStage,
}: {
  hasSlug: boolean;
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
      if (event.key === '1') {
        event.preventDefault();
        onModeChange('build');
      } else if (event.key === '2' && hasSlug) {
        event.preventDefault();
        onModeChange('edit');
      } else if (event.key === '3') {
        event.preventDefault();
        onModeChange('manage');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasSlug, disabled, stageMaximized, onToggleCommandPalette, onModeChange, onRestoreStage]);
}
