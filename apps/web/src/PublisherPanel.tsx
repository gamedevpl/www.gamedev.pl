import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { PixelIcon } from './PixelIcon.js';
import type { PublisherCard } from './usePublisherCard.js';

// The byline naming the publisher; opens the card.
export function PublisherByline({ card }: { card: PublisherCard }) {
  const { t } = useTranslation();
  if (!card.publisher) return null;
  return (
    <>
      {t('player.byAuthorPrefix')}
      <button
        type="button"
        className="theater-author-button"
        onClick={card.show}
        aria-haspopup="dialog"
        aria-expanded={card.open}
        title={t('player.publisher.open')}
      >
        {card.publisher.legalNameEn}
      </button>
    </>
  );
}

// The More menu entry for the card.
export function PublisherMenuItem({ card }: { card: PublisherCard }) {
  const { t } = useTranslation();
  if (!card.publisher) return null;
  return (
    <button type="button" className="theater-menu-item" role="menuitem" aria-haspopup="dialog" onClick={card.show}>
      <PixelIcon name="folder" size={13} />
      <span className="btn-label">{t('player.publisher.menu')}</span>
    </button>
  );
}

// The player's Publisher card; portalled like HowToPlayPanel.
export function PublisherPanel({ card, gameTitle }: { card: PublisherCard; gameTitle: string }) {
  const { t } = useTranslation();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const { open, publisher, close } = card;

  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  if (!open || !publisher) return null;

  const rows: Array<[label: string, value: string]> = [
    [t('player.publisher.legalName'), publisher.legalName],
    [t('player.publisher.legalNameEn'), publisher.legalNameEn],
    [t('player.publisher.registrationNumber'), publisher.registrationNumber],
    [t('player.publisher.registeredAddress'), publisher.registeredAddress],
  ];

  return createPortal(
    <div className="howto-backdrop" onClick={close}>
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
            onClick={close}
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
