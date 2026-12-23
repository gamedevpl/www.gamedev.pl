import type { KeyboardEvent, PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { StudioIcon } from './StudioIcon.js';
import './studio-panels.css';

export function StudioSplitter({
  label,
  testId,
  min,
  max,
  value,
  onPointerDown,
  onKeyDown,
  onReset,
}: {
  label: string;
  testId: string;
  min?: number;
  max?: number;
  value?: number;
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onReset: () => void;
}) {
  return (
    <div
      className="studio-splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      title={label}
      tabIndex={0}
      data-testid={testId}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={onReset}
    />
  );
}

export function StudioPanelCollapse({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="studio-icon-btn"
      data-testid="studio-panel-collapse"
      aria-expanded="true"
      aria-label={t('studioShell.collapsePanel')}
      title={t('studioShell.collapsePanel')}
      onClick={onClick}
    >
      <StudioIcon name="panel" size={20} />
    </button>
  );
}
