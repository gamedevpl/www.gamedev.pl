import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelIcon } from '../../PixelIcon.js';
import type { StageCheck } from '../../stageCheckVerdict.js';
import type { StageOrigin } from '../../useStageSource.js';
import type { StagePosture, StageStatus } from './StudioStage.js';
import { StudioVersionRibbon } from './StudioVersionRibbon.js';

export type StudioStageStatusbarProps = {
  shownOrigin: StageOrigin;
  publishedAt?: string;
  versionsSlot?: ReactNode;
  stageStatus: StageStatus;
  deliveryInGate?: boolean;
  newerStageWaiting?: boolean;
  check?: StageCheck;
  posture: StagePosture;
  shownHtml: string | null;
  paused: boolean;
  onPause: () => void;
  onResume: () => void;
  onRequestWatch: () => void;
  onPlayAndNote?: () => void;
  isMaximized?: boolean;
  onToggleMaximized?: () => void;
};

export function StudioStageStatusbar({
  shownOrigin,
  publishedAt,
  versionsSlot,
  stageStatus,
  deliveryInGate,
  newerStageWaiting,
  check,
  posture,
  shownHtml,
  paused,
  onPause,
  onResume,
  onRequestWatch,
  onPlayAndNote,
  isMaximized,
  onToggleMaximized,
}: StudioStageStatusbarProps) {
  const { t } = useTranslation();

  return (
    <footer className="studio-stage-statusbar">
      <div className="studio-stage-statusbar-row">
        <div className="studio-stage-statusbar-left">
          <StudioVersionRibbon
            origin={shownOrigin}
            publishedAt={publishedAt}
            stageStatus={stageStatus}
            deliveryInGate={deliveryInGate}
            newerStageWaiting={newerStageWaiting}
            check={check}
          />
        </div>
        <div className="studio-stage-statusbar-right">
          {versionsSlot}
          {posture === 'play' && shownHtml ? (
            <div className="studio-stage-play-bar">
              {paused ? (
                <button type="button" className="studio-stage-statusbar-btn secondary-btn" onClick={onResume}>
                  <PixelIcon name="play" size={11} />{' '}
                  <span className="btn-label">{t('studioPanel.playtest.resume')}</span>
                </button>
              ) : (
                <button type="button" className="studio-stage-statusbar-btn primary-btn" onClick={onPause}>
                  <PixelIcon name="pause" size={11} />{' '}
                  <span className="btn-label">{t('studioPanel.playtest.pause')}</span>
                </button>
              )}
              <button type="button" className="studio-stage-statusbar-btn secondary-btn" onClick={onRequestWatch}>
                <PixelIcon name="close" size={11} />{' '}
                <span className="btn-label">{t('studioPanel.stage.stopPlaying')}</span>
              </button>
            </div>
          ) : posture === 'watch' && shownHtml && onPlayAndNote ? (
            <button
              type="button"
              className="studio-stage-statusbar-btn primary-btn"
              data-testid="studio-stage-play-note-btn"
              title={t('studioShell.playAndNoteHint')}
              onClick={onPlayAndNote}
            >
              <PixelIcon name="play" size={11} />{' '}
              <span className="btn-label">{t('studioPanel.overview.playtest')}</span>
            </button>
          ) : null}
          {onToggleMaximized ? (
            <button
              type="button"
              className="studio-stage-statusbar-btn secondary-btn"
              data-testid="studio-stage-maximize-btn"
              aria-pressed={Boolean(isMaximized)}
              aria-label={isMaximized ? t('studioShell.restoreStage') : t('studioShell.maximizeStage')}
              title={isMaximized ? t('studioShell.restoreStage') : t('studioShell.maximizeStage')}
              onClick={onToggleMaximized}
            >
              <PixelIcon name={isMaximized ? 'collapse' : 'expand'} size={11} />
            </button>
          ) : null}
        </div>
      </div>
    </footer>
  );
}
