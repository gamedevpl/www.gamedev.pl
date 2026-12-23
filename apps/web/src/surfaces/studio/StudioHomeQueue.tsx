import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatRelativeTime } from '../../relativeTime.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { StudioCover } from './StudioCover.js';
import type { StudioCoverOf } from './useStudioCovers.js';
import type { StudioMatter, StudioMatterKind } from './studioHomeMatters.js';

const KINDS: readonly StudioMatterKind[] = ['asks', 'proposals', 'ready_to_submit', 'needs_fixes'];

type Group = { kind: StudioMatterKind | 'idle'; games: StudioShelfGame[] };

// Everything past the first cards, grouped by what it takes.
export function StudioHomeQueue({
  waiting,
  drafts,
  openDrafts,
  coverOf,
  onOpen,
  onOpenDraft,
  onSetAside,
}: {
  waiting: readonly StudioMatter[];
  drafts: readonly StudioShelfGame[];
  openDrafts: boolean;
  coverOf: StudioCoverOf;
  onOpen: (matter: StudioMatter) => void;
  onOpenDraft: (game: StudioShelfGame) => void;
  onSetAside: (games: readonly StudioShelfGame[]) => void;
}) {
  const { t } = useTranslation();
  const groups: Group[] = KINDS.map((kind) => ({
    kind,
    games: waiting.filter((matter) => matter.kind === kind).map((matter) => matter.game),
  }));
  groups.push({ kind: 'idle', games: [...drafts] });
  const shown = groups.filter((group) => group.games.length > 0);
  if (shown.length === 0) return null;

  return (
    <section className="studio-home-section" data-testid="studio-home-queue">
      <h2>{t(openDrafts ? 'studioUi.start.moreDrafts' : 'studioUi.start.rest')}</h2>
      <ul className="studio-home-queue">
        {shown.map((group) => (
          <QueueGroup
            key={group.kind}
            group={group}
            startOpen={openDrafts && group.kind === 'idle'}
            coverOf={coverOf}
            onOpen={(game) => (group.kind === 'idle' ? onOpenDraft(game) : onOpen({ kind: group.kind, game }))}
            onSetAside={onSetAside}
          />
        ))}
      </ul>
    </section>
  );
}

function QueueGroup({
  group: { kind, games },
  startOpen,
  coverOf,
  onOpen,
  onSetAside,
}: {
  group: Group;
  startOpen: boolean;
  coverOf: StudioCoverOf;
  onOpen: (game: StudioShelfGame) => void;
  onSetAside: (games: readonly StudioShelfGame[]) => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(startOpen);
  const single = games.length === 1;
  const only = games[0]!;

  return (
    <li className="studio-home-group" data-kind={kind}>
      {startOpen ? null : (
        <div className="studio-home-group-head">
          <span className="studio-home-group-shots" aria-hidden="true">
            {games.slice(0, 3).map((game) => (
              <StudioCover key={game.token} title={game.title} src={coverOf(game)} />
            ))}
          </span>
          <span className="studio-home-copy">
            <strong>{single ? only.title : t(`studioUi.queue.title.${kind}`, { count: games.length })}</strong>
            <span>{t(`studioUi.queue.hint.${kind}`)}</span>
          </span>
          {kind === 'idle' ? (
            <button type="button" className="studio-cta is-muted" onClick={() => onSetAside(games)}>
              {t(single ? 'studioUi.later.aside' : 'studioUi.later.asideAll')}
            </button>
          ) : null}
          <button
            type="button"
            className="studio-cta"
            aria-expanded={single ? undefined : open}
            onClick={() => (single ? onOpen(only) : setOpen(!open))}
          >
            {single
              ? t(kind === 'idle' ? 'studioUi.start.continue' : `studioUi.start.action.${kind}`)
              : t(open ? 'studioUi.queue.hide' : 'studioUi.queue.show')}
          </button>
        </div>
      )}
      {open && (startOpen || !single) ? (
        <ul className="studio-home-group-list">
          {games.map((game) => (
            <li key={game.token}>
              <button type="button" className="studio-home-card-main" onClick={() => onOpen(game)}>
                <StudioCover title={game.title} src={coverOf(game)} />
                <span className="studio-home-copy">
                  <strong>{game.title}</strong>
                  <span>
                    {t('studioUi.start.lastMoved', {
                      when: formatRelativeTime(game.lastActivityAt ?? game.createdAt, i18n.language),
                    })}
                  </span>
                </span>
              </button>
              <button type="button" className="studio-cta is-muted" onClick={() => onSetAside([game])}>
                {t('studioUi.later.aside')}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
