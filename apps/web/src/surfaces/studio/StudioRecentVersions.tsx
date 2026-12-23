import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { formatBuildTag } from '../../buildBarModel.js';
import { PixelIcon } from '../../PixelIcon.js';
import { formatRelativeTime } from '../../relativeTime.js';
import { deliveredPreview } from '../../studioPreviewDelivery.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { formatBuildHistoryVerdict } from './studioBuildHistoryModel.js';
import { StudioRestoreBuildAction } from './StudioRestoreBuildAction.js';
import { useRevertBuild, type RevertedBuild } from './useRevertBuild.js';
import './studio-build-history.css';
import './studio-recent-versions.css';

const RECENT_LIMIT = 5;

// The last few versions under the game: look, compare, restore.
export function StudioRecentVersions({
  status,
  publishedVersion,
  previewVersion,
  onSelectPreviewVersion,
  onReverted,
  onOpenAll,
}: {
  status: SubmissionStatus;
  publishedVersion?: string;
  previewVersion: string | null;
  onSelectPreviewVersion: (version: string | null) => void;
  onReverted: (result: RevertedBuild) => void;
  onOpenAll: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [compared, setCompared] = useState<string | null>(null);
  const [maxHeight, setMaxHeight] = useState<number | undefined>();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const { revertingVersion, revertError, revert } = useRevertBuild(status.slug, onReverted);

  useLayoutEffect(() => {
    const bar = wrapRef.current?.closest<HTMLElement>('.studio-stage-statusbar');
    // The stage clips; keep the list inside whatever height it has.
    if (open && bar && bar.offsetTop > 0) setMaxHeight(bar.offsetTop - 16);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const builds = (status.recentBuilds ?? []).slice(0, RECENT_LIMIT);
  const head = builds[0];
  if (!head) return null;

  const older = previewVersion ?? compared;
  const comparing = older !== null && older !== head.version ? older : null;
  const show = (version: string) => {
    setCompared(version === head.version ? null : version);
    onSelectPreviewVersion(version === head.version ? null : version);
    setOpen(false);
  };
  const stopComparing = () => {
    setCompared(null);
    onSelectPreviewVersion(null);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !open) return;
    event.stopPropagation();
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div className="studio-recent" ref={wrapRef} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className="studio-stage-statusbar-btn secondary-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t('studioPanel.recentVersions.title')}
        title={t('studioPanel.recentVersions.title')}
        data-testid="studio-recent-versions-btn"
        onClick={() => setOpen((value) => !value)}
      >
        <PixelIcon name="clock" size={11} />
        <span className="studio-recent-label">{t('studioPanel.recentVersions.button')}</span>
      </button>

      {comparing && !open ? (
        <div className="studio-recent-compare" role="status" data-testid="studio-version-compare">
          <div className="studio-recent-switch" role="group" aria-label={t('studioPanel.recentVersions.compare')}>
            <button type="button" aria-pressed={previewVersion === null} onClick={() => onSelectPreviewVersion(null)}>
              {t('studioPanel.recentVersions.latest')}
            </button>
            <button
              type="button"
              aria-pressed={previewVersion !== null}
              title={comparing}
              onClick={() => {
                setCompared(comparing);
                onSelectPreviewVersion(comparing);
              }}
            >
              {formatBuildTag(comparing)}
            </button>
          </div>
          <StudioRestoreBuildAction
            key={comparing}
            version={comparing}
            disabled={revertingVersion !== null}
            reverting={revertingVersion === comparing}
            onRestore={() => void revert(comparing)}
          />
          <button
            type="button"
            className="studio-build-action-btn"
            aria-label={t('studioPanel.recentVersions.stopComparing')}
            title={t('studioPanel.recentVersions.stopComparing')}
            onClick={stopComparing}
          >
            <PixelIcon name="close" size={11} />
          </button>
          {revertError ? (
            <p className="studio-recent-error" role="alert">
              {revertError}
            </p>
          ) : null}
        </div>
      ) : null}

      {open ? (
        <div
          className="studio-recent-panel"
          role="dialog"
          aria-labelledby={titleId}
          style={{ maxHeight }}
          data-testid="studio-recent-versions"
        >
          <div className="studio-recent-head">
            <h3 id={titleId}>{t('studioPanel.recentVersions.title')}</h3>
            <button type="button" className="studio-recent-all" onClick={onOpenAll}>
              {t('studioPanel.recentVersions.all')}
            </button>
          </div>
          <ul>
            {builds.map((build) => {
              const viewable = build.verdict !== 'pending' || deliveredPreview(status)?.version === build.version;
              const shown = previewVersion ? previewVersion === build.version : build.version === head.version;
              return (
                <li key={build.version}>
                  <button
                    type="button"
                    className={`studio-recent-row is-${build.verdict}`}
                    aria-pressed={shown}
                    disabled={!viewable}
                    title={build.version}
                    onClick={() => show(build.version)}
                  >
                    <span className="studio-recent-dot" aria-hidden="true" />
                    <span className="studio-recent-tag">{formatBuildTag(build.version)}</span>
                    <span className="studio-recent-meta">
                      {formatRelativeTime(build.createdAt, i18n.language)} ·{' '}
                      {build.version === publishedVersion
                        ? t('studioPanel.buildHistory.publicVersion')
                        : formatBuildHistoryVerdict(t, status, build)}
                    </span>
                    {build.summary ? <span className="studio-recent-summary">{build.summary}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
