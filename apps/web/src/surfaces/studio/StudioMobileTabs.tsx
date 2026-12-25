import { useTranslation } from 'react-i18next';
import type { StudioMode } from '@gamedevpl/contract';
import { StudioIcon } from './StudioIcon.js';
import { StudioMenuBadge } from './StudioMenuBadge.js';
import type { StudioMenuSignals } from './studioMenuSignals.js';
import { studioModeItems } from './studioModes.js';

export function StudioAbandonNotice({ title, onDismiss }: { title: string; onDismiss?: () => void }) {
  const { t } = useTranslation();
  return (
    <aside className="studio-abandon-notice" role="status" aria-live="polite">
      <StudioIcon name="trash" size={16} className="studio-abandon-notice__icon" />
      <p className="studio-abandon-notice__text">{t('studioPanel.overview.abandonNotice', { title })}</p>
      <button
        type="button"
        className="studio-abandon-notice__close"
        onClick={onDismiss}
        aria-label={t('studioPanel.overview.abandonNoticeDismiss')}
        title={t('studioPanel.overview.abandonNoticeDismiss')}
      >
        <StudioIcon name="close" size={12} />
      </button>
    </aside>
  );
}

export function StudioMobileTabs({
  mode,
  signals = {},
  hasSlug,
  canCode,
  hasStats,
  onModeChange,
}: {
  mode: StudioMode;
  signals?: StudioMenuSignals['modes'];
  hasSlug: boolean;
  canCode: boolean;
  hasStats: boolean;
  onModeChange: (next: StudioMode) => void;
}) {
  const { t } = useTranslation();
  return (
    <nav className="studio-mobile-tabs" role="tablist" aria-label={t('studioShell.modesAria')}>
      {studioModeItems({ hasSlug, canCode, hasStats }).map((item) => (
        <button
          key={item.mode}
          type="button"
          role="tab"
          aria-selected={mode === item.mode}
          disabled={!item.available}
          data-testid={`studio-mobile-tab-${item.mode}`}
          className={`studio-mobile-tab${mode === item.mode ? ' is-active' : ''}`}
          onClick={() => onModeChange(item.mode)}
        >
          {t(item.labelKey)}
          <StudioMenuBadge signal={signals[item.mode]} />
        </button>
      ))}
    </nav>
  );
}
