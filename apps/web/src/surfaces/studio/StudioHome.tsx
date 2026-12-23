import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { studioPath } from '../../core/router.js';
import { usePendingReviews } from '../../pendingReviews.js';
import { formatRelativeTime } from '../../relativeTime.js';
import { isStudioGameShelfLive, type StudioShelfGame } from '../../studioShelf.js';
import { recordStudioHomeStep } from '../../visitTelemetry.js';
import { StudioCover } from './StudioCover.js';
import type { StudioCoverOf } from './useStudioCovers.js';
import { StudioHomeAnswer } from './StudioHomeAnswer.js';
import { StudioHomeQueue } from './StudioHomeQueue.js';
import { StudioIcon } from './StudioIcon.js';
import { StudioNotifyPrompt } from './StudioNotifyPrompt.js';
import { newestActivityFirst, planStudioHome, STUDIO_LIBRARY_PATH, type StudioMatter } from './studioHomeMatters.js';
import { isSetAside, setAside, shelfKey, useStudioShelfPrefs } from './studioShelfPrefs.js';
import { studioAddress } from './studioTabs.js';
import { showStudioToast } from './studioToastStore.js';
import { useMatterDetails, type MatterDetail } from './useMatterDetails.js';
import { useMatterText } from './useMatterText.js';
import './studio-home.css';
import './studio-tile.css';

// Past this many, a page of equal cards stops being a plan.
const QUEUE_FROM = 8;
const SIDE_CARDS = 3;
const WORKING_SHOWN = 4;
const RECENT_SHOWN = 5;

type OpenMatter = (matter: StudioMatter) => void;

function matterPath({ kind, game }: StudioMatter): string {
  const address = studioAddress(game);
  if (kind === 'proposals') return studioPath(address, 'details', 'overview');
  return kind === 'ready_to_submit' ? `/studio/${encodeURIComponent(address)}/playtest` : studioPath(address, 'thread');
}

// `/studio` with several games: what waits, across all of them.
export function StudioHome({
  games,
  totalGames,
  hasMore,
  coverOf,
  invites,
  hasInvites,
  onNavigate,
}: {
  games: StudioShelfGame[];
  totalGames: number;
  hasMore: boolean;
  coverOf: StudioCoverOf;
  invites: ReactNode;
  hasInvites: boolean;
  onNavigate: (path: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const pendingReviews = usePendingReviews();
  const prefs = useStudioShelfPrefs();
  const plan = useMemo(
    () => planStudioHome(games, pendingReviews, (game) => isSetAside(prefs, game)),
    [games, pendingReviews, prefs],
  );
  const { waiting, working, drafts } = plan;
  const [skipped, setSkipped] = useState(0);
  const queue = waiting.length > QUEUE_FROM;
  const lead = waiting[queue ? skipped % waiting.length : 0];
  const side = queue ? [] : waiting.slice(1, 1 + SIDE_CARDS);
  const rest = queue ? [] : waiting.slice(1 + SIDE_CARDS);
  const calmDrafts = waiting.length === 0 && working.length === 0 && drafts.length > 0;
  const shownWorking = working.slice(0, WORKING_SHOWN);
  const details = useMatterDetails(
    [...(lead ? [lead.game] : []), ...side.map((matter) => matter.game), ...shownWorking],
    i18n.language,
  );
  const textOf = useMatterText();

  useEffect(() => recordStudioHomeStep('opened'), []);

  const open: OpenMatter = (matter) => {
    recordStudioHomeStep(matter.kind);
    onNavigate(matterPath(matter));
  };
  const openGame = (game: StudioShelfGame, step: 'recent' | 'idle' | 'in_progress') => {
    recordStudioHomeStep(step);
    onNavigate(studioPath(studioAddress(game), 'thread'));
  };
  const putAside = (list: readonly StudioShelfGame[]) => {
    setAside(list, true);
    showStudioToast(
      list.length === 1
        ? t('studioUi.later.done', { title: list[0]!.title })
        : t('studioUi.later.doneMany', { count: list.length }),
      () => setAside(list, false),
    );
  };

  // Big shelves hide yesterday's game; quiet ones have nothing else.
  const recent = useMemo(() => {
    if (games.length <= RECENT_SHOWN && waiting.length > 0) return [];
    const taken = new Set([...waiting.slice(0, 1 + SIDE_CARDS).map(({ game }) => game), ...working]);
    const byKey = new Map(games.map((game) => [shelfKey(game), game]));
    const opened = prefs.opened.flatMap((key) => byKey.get(key) ?? []);
    const rows = [...new Set([...opened, ...newestActivityFirst(games)])];
    return rows.filter((game) => !taken.has(game)).slice(0, RECENT_SHOWN);
  }, [games, waiting, working, prefs.opened]);

  const title = lead
    ? t('studioUi.start.waiting', { count: waiting.length })
    : t(calmDrafts ? 'studioUi.start.drafts' : 'studioUi.start.calm');
  const subtitle = queue
    ? t('studioUi.start.queueHint')
    : calmDrafts
      ? t(plan.anyLive ? 'studioUi.start.draftsHint' : 'studioUi.start.draftsNoneLive', { count: drafts.length })
      : lead
        ? null
        : t(working.length > 0 ? 'studioUi.start.calmWorking' : 'studioUi.start.calmHint');

  const lone = calmDrafts ? drafts[0] : undefined;
  const wide = queue || side.length === 0;

  return (
    <div className="studio-home" data-testid="studio-home">
      <header className="studio-home-head">
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </header>

      <div className={`studio-home-invites${hasInvites ? '' : ' is-empty'}`}>{invites}</div>

      {lead ? (
        <section className="studio-home-now" aria-label={t('studioUi.turn')} data-testid="studio-home-now">
          <article className={`studio-home-hero${wide ? ' is-wide' : ''}`} data-kind={lead.kind}>
            <button
              type="button"
              className="studio-home-hero-shot"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => open(lead)}
            >
              <StudioCover title={lead.game.title} src={coverOf(lead.game, 'large')} />
            </button>
            <div className="studio-home-hero-copy">
              {queue ? (
                <span className="studio-your-turn">
                  {t('studioUi.start.now', { index: (skipped % waiting.length) + 1, total: waiting.length })}
                </span>
              ) : null}
              <div>
                <h2>{lead.game.title}</h2>
                <p>{textOf(lead, details.get(lead.game.token)).text}</p>
              </div>
              {lead.kind === 'asks' ? (
                <StudioHomeAnswer game={lead.game} onOpen={() => open(lead)} />
              ) : (
                <div className="studio-home-hero-actions">
                  <button
                    type="button"
                    className="studio-cta is-main is-big"
                    data-testid="studio-home-main"
                    onClick={() => open(lead)}
                  >
                    {lead.kind === 'ready_to_submit' ? <StudioIcon name="play" size={17} /> : null}
                    {textOf(lead, details.get(lead.game.token)).action}
                  </button>
                  {queue ? (
                    <button type="button" className="studio-cta is-quiet" onClick={() => setSkipped(skipped + 1)}>
                      {t('studioUi.later.action')}
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          </article>
          {side.length > 0 ? (
            <ul className="studio-home-side">
              {side.map((matter) => (
                <MatterCard
                  key={matter.game.token}
                  matter={matter}
                  detail={details.get(matter.game.token)}
                  coverOf={coverOf}
                  onOpen={() => open(matter)}
                />
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {lone ? (
        <section className="studio-home-now" data-testid="studio-home-draft">
          <article className="studio-home-hero is-wide">
            <button
              type="button"
              className="studio-home-hero-shot"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => openGame(lone, 'idle')}
            >
              <StudioCover title={lone.title} src={coverOf(lone, 'large')} />
            </button>
            <div className="studio-home-hero-copy">
              <div>
                <h2>{lone.title}</h2>
                <p>
                  {t('studioUi.start.lastMoved', {
                    when: formatRelativeTime(lone.lastActivityAt ?? lone.createdAt, i18n.language),
                  })}
                </p>
              </div>
              <div className="studio-home-hero-actions">
                <button
                  type="button"
                  className="studio-cta is-main is-big"
                  data-testid="studio-home-main"
                  onClick={() => openGame(lone, 'idle')}
                >
                  {t('studioUi.start.continue')}
                </button>
                <button type="button" className="studio-cta is-quiet" onClick={() => putAside([lone])}>
                  {t('studioUi.later.aside')}
                </button>
              </div>
            </div>
          </article>
        </section>
      ) : null}

      {!lead && working.length > 0 ? <StudioNotifyPrompt /> : null}

      <StudioHomeQueue
        waiting={queue ? waiting.filter((matter) => matter !== lead) : rest}
        drafts={calmDrafts ? drafts.slice(1) : drafts}
        openDrafts={calmDrafts}
        coverOf={coverOf}
        onOpen={open}
        onOpenDraft={(game) => openGame(game, 'idle')}
        onSetAside={putAside}
      />

      {working.length > 0 ? (
        <section className="studio-home-section" data-testid="studio-home-working">
          <h2>{t('studioUi.start.working')}</h2>
          <ul className="studio-home-working">
            {shownWorking.map((game) => (
              <WorkingRow
                key={game.token}
                game={game}
                detail={details.get(game.token)}
                src={coverOf(game)}
                onOpen={() => openGame(game, 'in_progress')}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {recent.length > 0 ? (
        <section className="studio-home-section" data-kind="recent">
          <div className="studio-home-section-head">
            <h2>{t('studioUi.start.recent')}</h2>
            <button
              type="button"
              className="studio-cta is-muted"
              data-testid="studio-home-all"
              onClick={() => onNavigate(STUDIO_LIBRARY_PATH)}
            >
              {t('studioUi.start.all', { count: Math.max(totalGames, games.length) })}
            </button>
          </div>
          <ul className="studio-home-recent">
            {recent.map((game) => (
              <li key={game.token}>
                <button type="button" className="studio-tile studio-home-row" onClick={() => openGame(game, 'recent')}>
                  <StudioCover title={game.title} src={coverOf(game, 'large')} />
                  <strong>{game.title}</strong>
                  <small>{isStudioGameShelfLive(game) ? t('studioUi.state.live') : t('studioUi.state.draft')}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {hasMore ? <p className="studio-home-partial">{t('studioPanel.home.partial', { count: games.length })}</p> : null}

      <button type="button" className="studio-cta is-big studio-home-new" onClick={() => onNavigate('/create')}>
        <StudioIcon name="plus" size={18} /> {t('studioPanel.shelf.newGame')}
      </button>
    </div>
  );
}

function MatterCard({
  matter,
  detail,
  coverOf,
  onOpen,
}: {
  matter: StudioMatter;
  detail?: MatterDetail;
  coverOf: StudioCoverOf;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const [answering, setAnswering] = useState(false);
  const { text } = useMatterText()(matter, detail);
  const asks = matter.kind === 'asks';
  return (
    <li className="studio-home-card" data-kind={matter.kind}>
      <button
        type="button"
        className="studio-home-card-main"
        aria-expanded={asks ? answering : undefined}
        onClick={() => (asks ? setAnswering(!answering) : onOpen())}
      >
        <StudioCover title={matter.game.title} src={coverOf(matter.game, 'large')} />
        <span className="studio-home-copy">
          <strong>{matter.game.title}</strong>
          <span>{text}</span>
        </span>
        <span className="studio-home-go">
          <span>{t(`studioUi.start.action.${matter.kind}`)}</span>
          <StudioIcon name="arrowRight" size={18} />
        </span>
      </button>
      {asks && answering ? <StudioHomeAnswer game={matter.game} onOpen={onOpen} /> : null}
    </li>
  );
}

function WorkingRow({
  game,
  detail,
  src,
  onOpen,
}: {
  game: StudioShelfGame;
  detail?: MatterDetail;
  src?: string;
  onOpen: () => void;
}) {
  const steps = detail?.steps;
  const parts = steps ? Math.min(steps.total, 8) : 0;
  const done = steps ? Math.round((steps.done / steps.total) * parts) : 0;
  return (
    <li>
      <button type="button" className="studio-home-work" onClick={onOpen}>
        <StudioCover title={game.title} src={src} />
        <span className="studio-home-copy">
          <span className="studio-home-work-line">
            <strong>{game.title}</strong>
            <span>{detail?.step}</span>
          </span>
          <span className={`studio-steps${parts ? '' : ' is-unknown'}`} aria-hidden="true">
            {Array.from({ length: parts || 1 }, (_, index) => (
              <i key={index} className={index < done ? 'is-done' : ''} />
            ))}
          </span>
        </span>
      </button>
    </li>
  );
}
