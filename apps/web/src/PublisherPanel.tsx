import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { GamePublisherIdentity } from '@gamedevpl/contract';
import { PixelIcon } from './PixelIcon.js';

type PublisherPanelProps = {
  open: boolean;
  publisher: GamePublisherIdentity;
  gameTitle: string;
  onClose: () => void;
};

/**
 * The player's "Publisher" card: the legal entity a game declares in its
 * GAME.json. Shaped like the How-to-play card and portalled for the same reason (the
 * bar's backdrop-filter would otherwise clamp it). Every value renders as text.
 */
export function PublisherPanel({ open, publisher, gameTitle, onClose }: PublisherPanelProps) {
  const { t } = useTranslation();
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  if (!open) return null;

  const rows: Array<[label: string, value: string]> = [
    [t('player.publisher.legalName'), publisher.legalName],
    [t('player.publisher.legalNameEn'), publisher.legalNameEn],
    [t('player.publisher.registrationNumber'), publisher.registrationNumber],
    [t('player.publisher.registeredAddress'), publisher.registeredAddress],
  ];

  return createPortal(
    <div className="howto-backdrop" onClick={onClose}>
      <div
        className="howto-card publisher-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="publisher-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="howto-head">
          <h2 className="howto-title" id="publisher-title">
            {t('player.publisher.title')}
          </h2>
          <button
            type="button"
            className="howto-close"
            onClick={onClose}
            ref={closeRef}
            aria-label={t('player.publisher.close', { game: gameTitle })}
          >
            <PixelIcon name="close" size={14} />
          </button>
        </div>
        <p className="howto-note publisher-lead">{t('player.publisher.lead', { game: gameTitle })}</p>
        <dl className="publisher-rows">
          {rows.map(([label, value]) => (
            <div className="publisher-row" key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>,
    document.body,
  );
}
