import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { StageCheck } from '../../stageCheckVerdict.js';
import type { StageOrigin } from '../../useStageSource.js';
import { StudioIcon } from './StudioIcon.js';
import { stageNote } from './studioStageNote.js';
import type { StagePosture, StageStatus } from './StudioStage.js';

export type StudioStageStatusbarProps = {
  origin: StageOrigin;
  number: number | null;
  stageStatus: StageStatus;
  deliveryInGate: boolean;
  newerStageWaiting: boolean;
  check: StageCheck;
  posture: StagePosture;
  // Play stopped; its question is on screen.
  reviewing: boolean;
  hasGame: boolean;
  phonePreview: boolean;
  onTogglePhonePreview?: () => void;
  onFullscreen?: () => void;
  onRestart: () => void;
  onStop: () => void;
  onExit: () => void;
  onPlay?: () => void;
  versionTools?: ReactNode;
};

export function StudioStageStatusbar(props: StudioStageStatusbarProps) {
  const { t } = useTranslation();
  const { number, posture, hasGame, reviewing, phonePreview } = props;
  const playing = posture === 'play' && hasGame && !reviewing;
  const noteKey = stageNote(props);
  const failed =
    props.stageStatus.kind === 'crashed' || props.stageStatus.kind === 'drew-nothing' || props.check === 'failed';

  return (
    <footer className={`studio-stage-bar${playing ? ' is-playing' : ''}`} data-testid="studio-stage-bar">
      {playing ? (
        <button
          type="button"
          className="studio-cta studio-stage-exit"
          aria-keyshortcuts="Escape"
          data-testid="studio-stage-exit"
          onClick={props.onExit}
        >
          <StudioIcon name="arrowLeft" size={18} /> {t('studioUi.stage.exit')}
          <kbd aria-hidden="true">Esc</kbd>
        </button>
      ) : null}
      {playing ? (
        <button
          type="button"
          className="studio-icon-btn"
          aria-label={t('studioUi.stage.restart')}
          title={t('studioUi.stage.restart')}
          data-testid="studio-stage-restart"
          onClick={props.onRestart}
        >
          <StudioIcon name="restart" size={20} />
        </button>
      ) : hasGame && props.onTogglePhonePreview ? (
        <button
          type="button"
          className="studio-icon-btn"
          aria-pressed={phonePreview}
          aria-label={t('studioUi.stage.phone')}
          title={t('studioUi.stage.phone')}
          data-testid="studio-stage-phone"
          onClick={props.onTogglePhonePreview}
        >
          <StudioIcon name="phone" size={20} />
        </button>
      ) : null}
      {hasGame && props.onFullscreen ? (
        <button
          type="button"
          className="studio-icon-btn"
          aria-label={t('studioUi.stage.fullscreen')}
          title={t('studioUi.stage.fullscreen')}
          data-testid="studio-stage-fullscreen"
          onClick={props.onFullscreen}
        >
          <StudioIcon name="expand" size={20} />
        </button>
      ) : null}
      <span className={`studio-stage-note${failed ? ' is-failed' : ''}`} role="status" aria-live="polite">
        {[
          playing ? t(number ? 'studioUi.stage.playingNumber' : 'studioUi.stage.playing', { number }) : null,
          noteKey ? t(noteKey) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
      {playing ? (
        <button
          type="button"
          className="studio-cta is-light"
          data-testid="studio-stage-stop"
          title={t('studioShell.playAndNoteHint')}
          onClick={props.onStop}
        >
          {t('studioUi.stage.stop')}
        </button>
      ) : (
        <>
          {hasGame && props.onPlay ? (
            <button
              type="button"
              className="studio-cta"
              data-testid="studio-stage-play-note-btn"
              title={t('studioShell.playAndNoteHint')}
              onClick={props.onPlay}
            >
              <StudioIcon name="play" size={15} /> {t('studioUi.play')}
            </button>
          ) : null}
          {props.versionTools}
        </>
      )}
    </footer>
  );
}
