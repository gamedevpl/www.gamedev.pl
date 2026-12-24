import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './theater-rotate-prompt.css';
import type { CatalogOrientation } from './catalog.js';
import { PixelIcon } from './PixelIcon.js';

type TheaterRotatePromptProps = {
  rotateHint: boolean;
  effectiveOrientation: CatalogOrientation;
  canLock: boolean;
  onLock: () => void;
  /** Player chose portrait; the theater letterboxes the game. */
  onDismiss?: () => void;
};

// Tasteful frosted-glass rotation card for landscape-only games held in portrait.
export function TheaterRotatePrompt({
  rotateHint,
  effectiveOrientation,
  canLock,
  onLock,
  onDismiss,
}: TheaterRotatePromptProps) {
  const { t } = useTranslation();
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!rotateHint) setDismissed(false);
  }, [rotateHint]);

  if (!rotateHint || dismissed) return null;

  if (effectiveOrientation === 'landscape') {
    return (
      <div className="theater-rotate-backdrop" role="region" aria-label={t('player.rotateCardTitle')}>
        <div className="theater-rotate-card">
          <span className="theater-rotate-glyph" aria-hidden="true">
            <PixelIcon name="phone" size={30} />
          </span>
          <h3 className="theater-rotate-card-title">{t('player.rotateCardTitle')}</h3>
          <p className="theater-rotate-card-hint">{t('player.rotateCardHint')}</p>
          <div className="theater-rotate-card-actions">
            {canLock ? (
              <button type="button" className="theater-rotate-hint is-action" onClick={onLock}>
                <PixelIcon name="expand" size={16} />
                <span>{t('player.lockLandscape')}</span>
              </button>
            ) : (
              <div className="theater-rotate-hint" role="status">
                <PixelIcon name="phone" size={18} />
                <span>{t('player.rotateLandscape')}</span>
              </div>
            )}
            <button
              type="button"
              className="theater-rotate-dismiss"
              onClick={() => {
                setDismissed(true);
                onDismiss?.();
              }}
            >
              {t('player.playPortraitAnyway')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return canLock ? (
    <button type="button" className="theater-rotate-hint is-action" onClick={onLock}>
      <PixelIcon name="expand" size={16} />
      <span>{t('player.lockPortrait')}</span>
    </button>
  ) : (
    <div className="theater-rotate-hint" role="status">
      <PixelIcon name="phone" size={20} />
      <span>{t('player.rotatePortrait')}</span>
    </div>
  );
}
