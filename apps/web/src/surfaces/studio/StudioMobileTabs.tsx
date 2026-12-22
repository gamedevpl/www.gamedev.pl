import { useTranslation } from 'react-i18next';
import type { StudioMode } from '@gamedevpl/contract';
import { PixelIcon } from '../../PixelIcon.js';

export function StudioAbandonNotice({ title, onDismiss }: { title: string; onDismiss?: () => void }) {
  const { t } = useTranslation();
  return (
    <aside className="studio-abandon-notice" role="status" aria-live="polite">
      <PixelIcon name="trash" size={16} className="studio-abandon-notice__icon" />
      <p className="studio-abandon-notice__text">{t('studioPanel.overview.abandonNotice', { title })}</p>
      <button
        type="button"
        className="studio-abandon-notice__close"
        onClick={onDismiss}
        aria-label={t('studioPanel.overview.abandonNoticeDismiss')}
        title={t('studioPanel.overview.abandonNoticeDismiss')}
      >
        <PixelIcon name="close" size={12} />
      </button>
    </aside>
  );
}

export function StudioMobileTabs({
  mode,
  hasSlug,
  onModeChange,
}: {
  mode: StudioMode;
  hasSlug: boolean;
  onModeChange: (next: StudioMode) => void;
}) {
  const { t } = useTranslation();
  return (
    <nav className="studio-mobile-tabs" role="tablist" aria-label={t('studioShell.modesAria')}>
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'build'}
        data-testid="studio-mobile-tab-build"
        className={`studio-mobile-tab${mode === 'build' ? ' is-active' : ''}`}
        onClick={() => onModeChange('build')}
      >
        {t('studioShell.modeBuild')}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'edit'}
        disabled={!hasSlug}
        data-testid="studio-mobile-tab-edit"
        className={`studio-mobile-tab${mode === 'edit' ? ' is-active' : ''}`}
        onClick={() => onModeChange('edit')}
      >
        {t('studioShell.modeEdit')}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'manage'}
        data-testid="studio-mobile-tab-manage"
        className={`studio-mobile-tab${mode === 'manage' ? ' is-active' : ''}`}
        onClick={() => onModeChange('manage')}
      >
        {t('studioShell.modeManage')}
      </button>
    </nav>
  );
}
