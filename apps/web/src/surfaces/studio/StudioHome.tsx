import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { studioPath } from '../../core/router.js';
import { usePendingReviews } from '../../pendingReviews.js';
import { PixelIcon } from '../../PixelIcon.js';
import { formatRelativeTime } from '../../relativeTime.js';
import { isStudioGameShelfLive, type StudioShelfGame } from '../../studioShelf.js';
import { recordStudioHomeStep } from '../../visitTelemetry.js';
import { StudioShelfThumb } from './StudioShelf.js';
import {
  countPressingMatters,
  newestActivityFirst,
  studioMatters,
  type StudioMatterGroup,
  type StudioMatterKind,
} from './studioHomeMatters.js';
import { studioAddress } from './studioTabs.js';
import './studio-home.css';

const GROUP_PREVIEW = 4;

function matterPath(kind: StudioMatterKind, game: StudioShelfGame): string {
  const address = studioAddress(game);
  return kind === 'proposals' ? studioPath(address, 'details', 'overview') : studioPath(address, 'thread');
}

// `/studio` with several games: what waits, across all of them.
export function StudioHome({
  games,
  hasMore,
  posterBySlug,
  thumbByToken,
  invites,
  hasInvites,
  onNavigate,
}: {
  games: StudioShelfGame[];
  hasMore: boolean;
  posterBySlug?: ReadonlyMap<string, string>;
  thumbByToken?: ReadonlyMap<string, string>;
  invites: ReactNode;
  hasInvites: boolean;
  onNavigate: (path: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const pendingReviews = usePendingReviews();
  const groups = useMemo(() => studioMatters(games, pendingReviews), [games, pendingReviews]);
  const pressing = countPressingMatters(groups);
  const last = newestActivityFirst(games)[0];

  useEffect(() => recordStudioHomeStep('opened'), []);

  const rowDetail = (kind: StudioMatterKind, game: StudioShelfGame) => {
    const when = formatRelativeTime(Date.parse(game.lastActivityAt ?? game.createdAt), i18n.language);
    const count = (kind === 'proposals' && game.slug && pendingReviews.get(game.slug)) || 0;
    const parts = [
      count ? t('studioPanel.shelf.pendingReviews', { count }) : when,
      game.viewerRole === 'editor'
        ? t('studioPanel.shelf.editorRole', {
            name: game.ownerProfileName ?? t('studioPanel.members.ownerUnknown'),
          })
        : null,
    ];
    return parts.filter(Boolean).join(' · ');
  };

  return (
    <div className="studio-home" data-testid="studio-home">
      <header className="studio-home-head">
        <div>
          <h1>{t('studioPanel.home.title')}</h1>
          <p>
            {pressing > 0
              ? t('studioPanel.home.pressing', { count: pressing })
              : t(hasInvites ? 'studioPanel.home.onlyInvites' : 'studioPanel.home.nothing')}
          </p>
        </div>
        <div className="studio-home-actions">
          {last ? (
            <button
              type="button"
              className="secondary-btn"
              data-testid="studio-home-resume"
              onClick={() => {
                recordStudioHomeStep('resume');
                onNavigate(studioPath(studioAddress(last), 'thread'));
              }}
            >
              <PixelIcon name="wrench" size={12} />
              <span>{t('studioPanel.home.resume', { title: last.title })}</span>
            </button>
          ) : null}
          <button type="button" className="primary-btn" onClick={() => onNavigate('/create')}>
            <PixelIcon name="sparkle" size={12} /> {t('studioPanel.shelf.newGame')}
          </button>
        </div>
      </header>

      <div className="studio-home-invites">{invites}</div>

      <div className="studio-home-groups">
        {groups.map((group) => (
          <MatterGroup
            key={group.kind}
            group={group}
            detail={(game) => rowDetail(group.kind, game)}
            thumb={(game) => (game.slug ? posterBySlug?.get(game.slug) : undefined) ?? thumbByToken?.get(game.token)}
            onOpen={(game) => {
              recordStudioHomeStep(group.kind);
              onNavigate(matterPath(group.kind, game));
            }}
          />
        ))}
      </div>

      {hasMore ? <p className="studio-home-partial">{t('studioPanel.home.partial', { count: games.length })}</p> : null}
    </div>
  );
}

function MatterGroup({
  group,
  detail,
  thumb,
  onOpen,
}: {
  group: StudioMatterGroup;
  detail: (game: StudioShelfGame) => string;
  thumb: (game: StudioShelfGame) => string | undefined;
  onOpen: (game: StudioShelfGame) => void;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const { kind, games } = group;
  const shown = expanded ? games : games.slice(0, GROUP_PREVIEW);
  const headingId = `studio-home-${kind}`;

  return (
    <section className="studio-home-group" data-kind={kind} aria-labelledby={headingId}>
      <h2 id={headingId}>
        {t(`studioPanel.home.groups.${kind}.title`)} <span className="studio-home-count">{games.length}</span>
      </h2>
      <p className="studio-home-hint">{t(`studioPanel.home.groups.${kind}.hint`)}</p>
      <ul>
        {shown.map((game) => (
          <li key={game.token}>
            <button type="button" className="studio-home-row" onClick={() => onOpen(game)}>
              <StudioShelfThumb
                title={game.title}
                src={thumb(game)}
                building={kind === 'in_progress'}
                live={kind !== 'in_progress' && isStudioGameShelfLive(game)}
              />
              <span className="studio-home-copy">
                <strong>{game.title}</strong>
                <small>{detail(game)}</small>
              </span>
              <span className="studio-home-go">{t(`studioPanel.home.groups.${kind}.action`)}</span>
            </button>
          </li>
        ))}
      </ul>
      {games.length > GROUP_PREVIEW ? (
        <button
          type="button"
          className="studio-home-more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? t('studioPanel.home.less') : t('studioPanel.home.more', { count: games.length - GROUP_PREVIEW })}
        </button>
      ) : null}
    </section>
  );
}
