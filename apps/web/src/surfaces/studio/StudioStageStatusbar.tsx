import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { StageCheck } from '../../stageCheckVerdict.js';
import type { StageOrigin } from '../../useStageSource.js';
import { StudioIcon } from './StudioIcon.js';
import { stageNote } from './studioStageNote.js';
import type { StagePosture, StageStatus } from './StudioStage.js';
import './studio-stage-bar.css';

export type StudioStageStatusbarProps = {
  title: string;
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
  fullscreen: boolean;
  onFullscreen?: () => void;
  onRestart: () => void;
  onStop: () => void;
  onExit: () => void;
  // The game opens its own pause menu on Escape.
  gameTakesEscape?: boolean;
  onPlay?: () => void;
  versionTools?: ReactNode;
};

export function StudioStageStatusbar(props: StudioStageStatusbarProps) {
  const { t } = useTranslation();
  const { number, posture, hasGame, reviewing, phonePreview } = props;
  const playing = posture === 'play' && hasGame && !reviewing;
  const escapeExits = !props.gameTakesEscape && !props.fullscreen;
  const noteKey = stageNote(props);
  const failed =
    props.stageStatus.kind === 'crashed' || props.stageStatus.kind === 'drew-nothing' || props.check === 'failed';

  const phoneButton =
    hasGame && props.onTogglePhonePreview ? (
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
    ) : null;
  const fullscreenLabel = t(props.fullscreen ? 'player.exitFullscreen' : 'studioUi.stage.fullscreen');
  const fullscreenButton =
    hasGame && props.onFullscreen ? (
      <button
        type="button"
        className="studio-icon-btn"
        aria-label={fullscreenLabel}
        title={fullscreenLabel}
        data-testid="studio-stage-fullscreen"
        onClick={props.onFullscreen}
      >
        <StudioIcon name={props.fullscreen ? 'collapse' : 'expand'} size={20} />
      </button>
    ) : null;

  return (
    <div
      role="group"
      aria-label={props.title}
      className={`studio-stage-bar${playing ? ' is-playing' : ''}`}
      data-testid="studio-stage-bar"
    >
      {playing ? null : phoneButton}
      {playing ? null : fullscreenButton}
      <span className={`studio-stage-note${failed ? ' is-failed' : ''}`} role="status" aria-live="polite">
        {playing ? <strong>{props.title}</strong> : null}
        <span>
          {[
            playing ? t(number ? 'studioUi.stage.playingNumber' : 'studioUi.stage.playing', { number }) : null,
            noteKey ? t(noteKey) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      {playing ? (
        <>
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
          {fullscreenButton}
          <button
            type="button"
            className="studio-cta"
            data-testid="studio-stage-stop"
            title={t('studioShell.playAndNoteHint')}
            onClick={props.onStop}
          >
            {t('studioUi.stage.stop')}
          </button>
          <button
            type="button"
            className="studio-cta is-light studio-stage-exit"
            aria-keyshortcuts={escapeExits ? 'Escape' : undefined}
            data-testid="studio-stage-exit"
            onClick={props.onExit}
          >
            <StudioIcon name="close" size={18} /> {t('studioUi.stage.exit')}
            {escapeExits ? <kbd aria-hidden="true">Esc</kbd> : null}
          </button>
        </>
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
    </div>
  );
}
