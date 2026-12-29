import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { DraftReport } from './DraftReport.js';
import { StudioIcon } from './StudioIcon.js';
import { JournalAttachmentControl } from './StudioPlayJournal.js';
import type { useJournalAttachment } from './studioPlayJournalHooks.js';
import { useReviewSlot } from './studioReviewSlotContext.js';
import type { useStageFeedback } from './useStageFeedback.js';
import './studio-review.css';

const HINTS = ['tooHard', 'broken', 'controls'] as const;
const MIN_NOTE_LENGTH = 10;

// One question after playing: does this version stay?
export function StudioPlayReview({
  token,
  number,
  askToKeep,
  feedback,
  journalAttachment,
  journalEnabled,
  onKeep,
  onResume,
  onClose,
}: {
  token: string;
  number: number | null;
  // A public version was kept already; only notes make sense.
  askToKeep: boolean;
  feedback: ReturnType<typeof useStageFeedback>;
  journalAttachment: ReturnType<typeof useJournalAttachment>;
  journalEnabled: boolean;
  onKeep: () => void;
  onResume: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const slot = useReviewSlot();
  const [notYet, setNotYet] = useState(!askToKeep);
  const { noteText, setNoteText, sendState, setSendState, sendError, attachedPng, trimmedNote, sendNote } = feedback;

  const body = (
    <section className="studio-review" data-testid="studio-play-review" aria-live="polite">
      <h3>
        {t(notYet ? 'studioUi.review.what' : number ? 'studioUi.review.keepNumber' : 'studioUi.review.keep', {
          number,
        })}
      </h3>
      {notYet ? (
        <>
          <div className="studio-review-hints">
            {HINTS.map((id) => (
              <button
                key={id}
                type="button"
                className="studio-cta"
                onClick={() => setNoteText(t(`studioUi.review.hint.${id}.text`))}
              >
                {t(`studioUi.review.hint.${id}.label`)}
              </button>
            ))}
          </div>
          <div className="studio-review-note">
            {attachedPng ? (
              <img
                className="studio-review-shot"
                src={`data:image/png;base64,${attachedPng}`}
                alt={t('studioUi.review.shot')}
              />
            ) : null}
            <textarea
              value={noteText}
              rows={3}
              maxLength={2000}
              aria-label={t('studioUi.review.what')}
              placeholder={t('studioPanel.playtest.placeholder')}
              onChange={(event) => {
                setNoteText(event.target.value);
                if (sendState === 'sent') setSendState('idle');
              }}
            />
          </div>
          {journalEnabled ? (
            <JournalAttachmentControl attachment={journalAttachment} disabled={sendState === 'sending'} />
          ) : null}
          {sendError ? (
            <p className="studio-error" role="alert">
              {sendError}
            </p>
          ) : null}
          {trimmedNote.length > 0 && trimmedNote.length < MIN_NOTE_LENGTH ? (
            <p className="studio-review-more">{t('studioUi.review.more')}</p>
          ) : null}
          <div className="studio-review-actions">
            <button
              type="button"
              className="studio-cta is-main"
              data-testid="studio-review-send"
              disabled={sendState === 'sending' || trimmedNote.length < MIN_NOTE_LENGTH}
              onClick={() => void sendNote()}
            >
              {sendState === 'sending' ? t('studioPanel.improve.sending') : t('studioUi.review.send')}
            </button>
            <button
              type="button"
              className="studio-cta is-muted"
              onClick={() => (askToKeep ? setNotYet(false) : onClose())}
            >
              {t(askToKeep ? 'studioUi.back' : 'studioUi.review.nothing')}
            </button>
          </div>
        </>
      ) : (
        <div className="studio-review-actions is-equal">
          <button type="button" className="studio-cta is-main" data-testid="studio-review-keep" onClick={onKeep}>
            {t('studioUi.review.yes')}
          </button>
          <button
            type="button"
            className="studio-cta"
            data-testid="studio-review-not-yet"
            onClick={() => setNotYet(true)}
          >
            {t('studioUi.review.no')}
          </button>
        </div>
      )}
      <div className="studio-review-ways">
        <button type="button" className="studio-cta is-muted" onClick={onResume}>
          <StudioIcon name="play" size={15} /> {t('studioUi.review.again')}
        </button>
        {askToKeep ? (
          <button type="button" className="studio-cta is-muted" data-testid="studio-review-not-now" onClick={onClose}>
            {t('studioUi.review.notNow')}
          </button>
        ) : null}
      </div>
      <DraftReport token={token} />
    </section>
  );
  // Without a panel the question sits over the game.
  return slot ? createPortal(body, slot) : <div className="studio-review-sheet">{body}</div>;
}
