import { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useModalFocusTrap } from '../../useModalFocusTrap.js';
import { StudioCover } from './StudioCover.js';
import { StudioIcon } from './StudioIcon.js';
import type { StudioNextStep } from './studioNextStep.js';
import type { StudioSubmitTarget } from './studioPublishState.js';
import './studio-publish.css';

const MAX_SHOWN_CHANGES = 4;
const ALREADY_SENT: ReadonlySet<StudioNextStep['id']> = new Set(['full_gate', 'final_check', 'publishing']);

// Everything about sending a version, on one page.
export function StudioPublishView({
  isOpen,
  gameTitle,
  cover,
  target,
  tag,
  number,
  changes = [],
  // Why it cannot go yet; null means it can.
  blocker,
  alsoWaits = null,
  needsHandle = false,
  nextStep,
  played,
  busy,
  waiting,
  error,
  sent,
  onPlay,
  onEditPage,
  fix,
  onConfirm,
  onClose,
}: {
  isOpen: boolean;
  gameTitle: string;
  cover?: string;
  target: StudioSubmitTarget;
  tag?: string | null;
  number?: number | null;
  changes?: readonly string[];
  blocker: string | null;
  alsoWaits?: string | null;
  needsHandle?: boolean;
  nextStep: StudioNextStep;
  played: boolean;
  busy: boolean;
  waiting?: string | null;
  error?: string | null;
  sent: boolean;
  onPlay: () => void;
  onEditPage?: () => void;
  // One button that removes the blocker.
  fix?: { label: string; run: () => void };
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const close = () => {
    if (!busy) onClose();
  };
  // Claiming a handle opens settings on top.
  useModalFocusTrap(isOpen, ref, close, '.account-settings-modal-card');
  if (!isOpen) return null;

  const done = sent || (target === 'preview' && ALREADY_SENT.has(nextStep.id));
  const key = target === 'code' ? 'Code' : target === 'editor' ? 'Editor' : 'Preview';
  const what = tag ? t(`studioShell.submitTarget${key}Tag`, { tag }) : t(`studioShell.submitTarget${key}`);
  const shown = changes.slice(0, MAX_SHOWN_CHANGES);

  return createPortal(
    <div
      ref={ref}
      className="studio-publish"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="studio-publish-view"
    >
      <header className="studio-publish-head">
        <button
          type="button"
          className="studio-icon-btn"
          aria-label={t('studioUi.publish.back')}
          disabled={busy}
          onClick={close}
        >
          <StudioIcon name="arrowLeft" size={22} />
        </button>
        <h2 id={titleId}>{t(done ? 'studioUi.publish.sentTitle' : 'studioUi.publish.title')}</h2>
      </header>

      <div className="studio-publish-body">
        <div className="studio-publish-card">
          <StudioCover title={gameTitle} src={cover} />
          <div data-testid="studio-submit-game-meta">
            <strong>{gameTitle}</strong>
            {number ? <span>{t('studioUi.versions.name', { number })}</span> : tag ? <span>{tag}</span> : null}
          </div>
          {onEditPage && !done ? (
            <button type="button" className="studio-cta is-muted" disabled={busy} onClick={onEditPage}>
              {t('studioUi.publish.editPage')}
            </button>
          ) : null}
        </div>

        {done ? (
          <div className="studio-publish-main" data-testid="studio-publish-sent">
            <ol className="studio-publish-steps">
              <li className="is-done">{t('studioUi.publish.step.sent')}</li>
              <li className={nextStep.id === 'final_check' || nextStep.id === 'publishing' ? 'is-done' : 'is-now'}>
                {t('studioUi.publish.step.gate')}
              </li>
              <li
                className={
                  nextStep.id === 'final_check' ? 'is-now' : nextStep.id === 'publishing' ? 'is-done' : undefined
                }
              >
                {t('studioUi.publish.step.operator')}
              </li>
              <li className={nextStep.id === 'publishing' ? 'is-now' : undefined}>{t('studioUi.publish.step.live')}</li>
            </ol>
            <p>{t('studioUi.publish.sentHint')}</p>
            {needsHandle && fix ? (
              <section className="studio-publish-missing" data-testid="studio-publish-missing">
                <p>{t('studioUi.publish.needsHandle')}</p>
                <button type="button" className="studio-cta" onClick={fix.run}>
                  {fix.label}
                </button>
              </section>
            ) : null}
            <button type="button" className="studio-cta is-main is-big" onClick={onClose}>
              {t('studioUi.publish.backToGame')}
            </button>
          </div>
        ) : (
          <div className="studio-publish-main">
            {shown.length > 0 ? (
              <section data-testid="studio-submit-changes">
                <h3>{t('studioUi.publish.news')}</h3>
                <ul>
                  {shown.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                  {changes.length > shown.length ? (
                    <li>{t('studioShell.submitChangesMore', { count: changes.length - shown.length })}</li>
                  ) : null}
                </ul>
              </section>
            ) : null}

            {blocker ? (
              <section className="studio-publish-missing" data-testid="studio-publish-missing">
                <h3>{t('studioUi.publish.missing')}</h3>
                <p>{blocker}</p>
                {fix ? (
                  <button type="button" className="studio-cta" onClick={fix.run}>
                    {fix.label}
                  </button>
                ) : null}
                {alsoWaits ? <p>{alsoWaits}</p> : null}
              </section>
            ) : (
              <>
                {played ? null : (
                  <section className="studio-publish-missing">
                    <h3>{t('studioUi.publish.notPlayed')}</h3>
                    <button
                      type="button"
                      className="studio-cta"
                      data-testid="studio-publish-play"
                      disabled={busy}
                      onClick={onPlay}
                    >
                      <StudioIcon name="play" size={15} /> {t('studioUi.play')}
                    </button>
                  </section>
                )}
                <p data-testid="studio-submit-target">{what}</p>
                <p>{t('studioShell.submitRightsAndOperator')}</p>
              </>
            )}

            {waiting ? (
              <p role="status" data-testid="studio-submit-waiting">
                {waiting}
              </p>
            ) : null}
            {error ? (
              <p className="studio-error" role="alert">
                {error}
              </p>
            ) : null}
            <button
              type="button"
              className="studio-cta is-main is-big"
              data-testid="studio-submit-confirm"
              disabled={busy || Boolean(waiting) || blocker !== null}
              onClick={onConfirm}
            >
              {busy || waiting ? t('statusView.seal.sending') : t('studioUi.publish.send')}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
