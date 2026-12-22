import { useTranslation } from 'react-i18next';
import { PixelIcon } from '../../PixelIcon.js';

export function StudioStageLoadingCover({
  title,
  coverUrl,
  visible,
}: {
  title: string;
  coverUrl?: string | null;
  visible: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div
      className={`studio-stage-cover${visible ? ' is-visible' : ''}`}
      data-testid="studio-stage-loading-cover"
      aria-hidden={!visible}
    >
      {coverUrl ? <img className="studio-stage-cover-bg" src={coverUrl} alt="" /> : null}
      <div className="studio-stage-cover-inner">
        <span className="studio-stage-cover-title">{title}</span>
        <div className="studio-stage-cover-bar" role="progressbar" aria-label={t('studioShell.loadingGame', { title })}>
          <span className="studio-stage-cover-bar-fill" />
        </div>
        <span className="studio-stage-cover-label">{t('studioShell.loadingGame', { title })}</span>
      </div>
    </div>
  );
}

export function StudioStageVersionReadyPill({ visible, label }: { visible: boolean; label: string }) {
  if (!visible) return null;
  return (
    <div className="studio-stage-ready-toast" role="status" aria-live="polite" data-testid="studio-version-ready-toast">
      <PixelIcon name="check" size={12} />
      <span>{label}</span>
    </div>
  );
}
