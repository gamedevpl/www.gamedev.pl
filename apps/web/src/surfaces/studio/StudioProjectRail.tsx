import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelIcon } from '../../PixelIcon.js';
import { RAIL_MAX_PX, RAIL_MIN_PX, type useStudioRail } from './useStudioRail.js';
import './studio-panels.css';

function StudioPanelToggle({
  collapsed,
  label,
  testId,
  side,
  onClick,
}: {
  collapsed: boolean;
  label: string;
  testId: string;
  side: 'left' | 'right';
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`studio-panel-toggle is-${side}`}
      data-testid={testId}
      aria-expanded={!collapsed}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <PixelIcon name="panel" size={15} />
    </button>
  );
}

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

export function StudioProjectRail({
  rail,
  inboxes,
  renderShelf,
}: {
  rail: ReturnType<typeof useStudioRail>;
  inboxes: ReactNode;
  renderShelf: (railAction: ReactNode) => ReactNode;
}) {
  const { t } = useTranslation();
  const { railCollapsed, railWidth } = rail;
  const toggle = (
    <StudioPanelToggle
      collapsed={railCollapsed}
      label={t(railCollapsed ? 'studioShell.expandRail' : 'studioShell.collapseRail')}
      testId="studio-rail-toggle"
      side="left"
      onClick={rail.toggleRail}
    />
  );

  if (railCollapsed) {
    return (
      <aside className="studio-rail-strip" data-testid="studio-rail-strip">
        {renderShelf(toggle)}
      </aside>
    );
  }

  return (
    <div className={`studio-rail-frame${rail.railDragging ? ' is-resizing' : ''}`} style={{ width: railWidth }}>
      <aside className="studio-project-rail" data-testid="studio-project-rail">
        {inboxes}
        {renderShelf(toggle)}
      </aside>
      <StudioSplitter
        label={t('studioShell.resizeRail')}
        testId="studio-rail-splitter"
        min={RAIL_MIN_PX}
        max={RAIL_MAX_PX}
        value={railWidth}
        onPointerDown={rail.onRailPointerDown}
        onKeyDown={rail.onRailKeyDown}
        onReset={rail.resetRailWidth}
      />
    </div>
  );
}

export function StudioPanelCollapse({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <StudioPanelToggle
      collapsed={false}
      label={t('studioShell.collapsePanel')}
      testId="studio-panel-collapse"
      side="right"
      onClick={onClick}
    />
  );
}

export function StudioCollapsedPanel({ label, onExpand }: { label: string; onExpand: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="studio-panel-strip"
      data-testid="studio-panel-expand"
      aria-label={`${t('studioShell.restoreStage')}: ${label}`}
      title={t('studioShell.restoreStage')}
      onClick={onExpand}
    >
      <PixelIcon name="panel" size={15} />
      <span>{label}</span>
    </button>
  );
}
