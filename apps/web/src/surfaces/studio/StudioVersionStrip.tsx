import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { gateOwesVerdict } from '../../buildLive.js';
import { formatRelativeTime } from '../../relativeTime.js';
import { deliveredPreview } from '../../studioPreviewDelivery.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { StudioCover } from './StudioCover.js';
import { StudioIcon } from './StudioIcon.js';
import { StudioRestoreBuildAction } from './StudioRestoreBuildAction.js';
import type { StudioVersion } from './studioVersions.js';
import { useRevertBuild, type RevertedBuild } from './useRevertBuild.js';
import './studio-versions.css';

const SHOWN = 5;

function useVersionNote(status: SubmissionStatus | null, publishedVersion?: string, accepted?: string | null) {
  const { t, i18n } = useTranslation();
  return ({ build }: StudioVersion, index: number): { text: string; turn?: boolean } => {
    if (build.version === publishedVersion) return { text: t('studioUi.versions.public') };
    if (build.verdict === 'red') return { text: t('studioUi.versions.failed') };
    if (build.verdict === 'pending' && index === 0 && gateOwesVerdict(status)) {
      return { text: t('studioUi.versions.checking') };
    }
    if (build.version === accepted) return { text: t('studioUi.versions.accepted') };
    if (index === 0 && build.verdict === 'green' && status?.canSeal) {
      return { text: t('studioUi.versions.yourTurn'), turn: true };
    }
    return { text: formatRelativeTime(build.createdAt, i18n.language) };
  };
}

// The game's last versions as pictures; a click only looks.
export function StudioVersionStrip({
  title,
  status,
  versions,
  publishedVersion,
  accepted,
  previewVersion,
  onSelect,
  onOpenAll,
}: {
  title: string;
  status: SubmissionStatus | null;
  versions: readonly StudioVersion[];
  publishedVersion?: string;
  accepted?: string | null;
  previewVersion: string | null;
  onSelect: (version: string | null) => void;
  onOpenAll: () => void;
}) {
  const { t } = useTranslation();
  const noteOf = useVersionNote(status, publishedVersion, accepted);
  if (versions.length < 2) return null;
  const head = versions[0]!.build.version;
  const total = status?.totalBuildsCount ?? versions.length;
  // Without a single picture, text alone says more than empty tiles.
  const pictured = versions.slice(0, SHOWN).some((version) => version.frame);

  return (
    <div className={`studio-versions${pictured ? '' : ' is-text'}`} data-testid="studio-versions">
      <ul aria-label={t('studioPanel.recentVersions.title')}>
        {versions.slice(0, SHOWN).map((version, index) => {
          const { build, number, frame } = version;
          const viewable = build.verdict !== 'pending' || deliveredPreview(status)?.version === build.version;
          const note = noteOf(version, index);
          return (
            <li key={build.version}>
              <button
                type="button"
                className="studio-version"
                aria-pressed={(previewVersion ?? head) === build.version}
                disabled={!viewable}
                title={build.summary ?? build.version}
                onClick={() => onSelect(build.version === head ? null : build.version)}
              >
                {pictured ? <StudioCover title={title} src={frame} /> : null}
                <strong>
                  {build.summary || (number ? t('studioUi.versions.name', { number }) : t('studioUi.versions.unnamed'))}
                </strong>
                <small className={note.turn ? 'studio-your-turn' : undefined}>
                  {[number, note.text].filter(Boolean).join(' · ')}
                </small>
              </button>
            </li>
          );
        })}
      </ul>
      {total > SHOWN ? (
        <button type="button" className="studio-cta is-muted studio-versions-all" onClick={onOpenAll}>
          {t('studioUi.versions.all', { count: total })}
        </button>
      ) : null}
    </div>
  );
}

// Right side of the bar: compare, or leave an older version.
export function StudioVersionTools({
  slug,
  versions,
  previewVersion,
  onSelect,
  onOpenAll,
  onReverted,
  leaveEdit,
  collapsed,
  expandLabel,
  onExpand,
}: {
  slug?: string;
  versions: readonly StudioVersion[];
  previewVersion: string | null;
  onSelect: (version: string | null) => void;
  onOpenAll: () => void;
  onReverted: (result: RevertedBuild) => void;
  // Restoring ends in Build, so unsaved edits are asked about first.
  leaveEdit: (action: () => void) => void;
  collapsed: boolean;
  expandLabel: string;
  onExpand: () => void;
}) {
  const { t } = useTranslation();
  const [comparing, setComparing] = useState(false);
  const { revertingVersion, revertError, revert } = useRevertBuild(slug, onReverted);
  const [head, previous] = versions;
  const older = previewVersion && previewVersion !== head?.build.version ? previewVersion : null;
  const olderEntry = versions.find((entry) => entry.build.version === older);
  const nameOf = (entry?: StudioVersion) =>
    entry?.number ? t('studioUi.versions.name', { number: entry.number }) : t('studioUi.versions.unnamed');

  return (
    <>
      {older ? (
        <>
          <span className="studio-version-old" role="status" data-testid="studio-version-old">
            {olderEntry?.number && head?.number
              ? t('studioUi.versions.looking', { number: olderEntry.number, head: head.number })
              : t('studioUi.versions.lookingOlder')}
          </span>
          <button type="button" className="studio-cta is-quiet" onClick={() => onSelect(null)}>
            {t('studioUi.versions.toNewest')}
          </button>
          <StudioRestoreBuildAction
            key={older}
            version={older}
            disabled={revertingVersion !== null}
            reverting={revertingVersion === older}
            onRestore={() => leaveEdit(() => void revert(older))}
          />
          {revertError ? (
            <span className="studio-error" role="alert">
              {revertError}
            </span>
          ) : null}
        </>
      ) : head?.frame && previous?.frame ? (
        <button
          type="button"
          className="studio-cta is-muted"
          data-testid="studio-version-compare-btn"
          onClick={() => setComparing(true)}
        >
          {previous.number
            ? t('studioUi.versions.compare', { number: previous.number })
            : t('studioUi.versions.comparePrevious')}
        </button>
      ) : null}
      {versions.length > 1 ? (
        <button
          type="button"
          className="studio-cta is-muted studio-versions-list"
          data-testid="studio-versions-list"
          onClick={onOpenAll}
        >
          {t('studioUi.versions.list')}
        </button>
      ) : null}
      {collapsed ? (
        <button type="button" className="studio-cta" data-testid="studio-panel-expand" onClick={onExpand}>
          <StudioIcon name="panel" size={18} /> {expandLabel}
        </button>
      ) : null}
      {comparing && head?.frame && previous?.frame ? (
        <StudioCompare
          before={{ src: previous.frame, label: nameOf(previous) }}
          after={{ src: head.frame, label: nameOf(head) }}
          onClose={() => setComparing(false)}
        />
      ) : null}
    </>
  );
}

function StudioCompare({
  before,
  after,
  onClose,
}: {
  before: { src: string; label: string };
  after: { src: string; label: string };
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [split, setSplit] = useState(50);
  return (
    <div
      className="studio-compare"
      role="group"
      aria-label={t('studioPanel.recentVersions.compare')}
      data-testid="studio-compare"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
      }}
    >
      <img src={after.src} alt={after.label} />
      <img src={before.src} alt={before.label} style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
      <span className="studio-compare-line" style={{ left: `${split}%` }} aria-hidden="true">
        <StudioIcon name="slide" size={20} />
      </span>
      <span className="studio-compare-tag">{before.label}</span>
      <span className="studio-compare-tag is-after">{after.label}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={split}
        autoFocus
        aria-label={t('studioUi.versions.slide')}
        onChange={(event) => setSplit(Number(event.target.value))}
      />
      <button type="button" className="studio-cta" onClick={onClose}>
        {t('studioUi.versions.stopComparing')}
      </button>
    </div>
  );
}
