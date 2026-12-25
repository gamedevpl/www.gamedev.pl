import { useTranslation } from 'react-i18next';
import type { CatalogEntry } from '../../catalog.js';
import { gamePath, GAMES_PATH_SEGMENT, playPath } from '../../core/router.js';
import { StudioCover } from './StudioCover.js';
import { StudioIcon } from './StudioIcon.js';
import { StudioLandingPanel } from './StudioLandingPanel.js';
import { StudioMembersPanel } from './StudioMembersPanel.js';
import { StudioTransferPanel } from './StudioTransferPanel.js';
import './studio-manage.css';

// A game built outside Studio: everything ownership allows, nothing that needs rounds.
export function StudioReleaseView({
  release,
  cover,
  onNavigate,
}: {
  release: CatalogEntry;
  cover?: string;
  onNavigate: (path: string) => void;
}) {
  const { t } = useTranslation();
  const { slug, title } = release;
  return (
    <div className="studio-library" data-testid="studio-release">
      <section className="studio-manage-hero">
        <StudioCover title={title} src={cover} />
        <div className="studio-manage-hero-copy">
          <h2>{title}</h2>
          <p>{t('studioUi.release.note')}</p>
          <div className="studio-actions">
            <button type="button" className="studio-cta is-main" onClick={() => onNavigate(playPath(slug))}>
              <StudioIcon name="play" size={15} /> {t('studioUi.play')}
            </button>
            <button
              type="button"
              className="studio-cta is-quiet"
              onClick={() => onNavigate(gamePath(GAMES_PATH_SEGMENT, slug))}
            >
              {t('studioUi.header.gamePage')}
            </button>
          </div>
        </div>
      </section>
      <section className="studio-manage-card">
        <StudioLandingPanel slug={slug} title={title} live onNavigate={onNavigate} />
      </section>
      <section className="studio-manage-card">
        <StudioMembersPanel slug={slug} />
      </section>
      <section className="studio-manage-card">
        <StudioTransferPanel slug={slug} />
      </section>
    </div>
  );
}
