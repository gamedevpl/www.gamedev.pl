import { useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { isPriorRoundDismissed, setPriorRoundDismissed } from '../../priorRoundDismiss.js';
import type { PriorRoundHistory } from '../../submissionApi.js';
import { formatRelativeTime } from '../../relativeTime.js';
import { PriorRoundTurn } from './PriorRoundTurn.js';
import './status-thread.css';

/**
 * Superseded build jobs for this game, as collapsed blocks above the live thread.
 *
 * Publishing is terminal, so each improve opens a new empty job. Without these, days of
 * Studio chat look deleted even though they still live on the older job ids. Collapsed
 * by default; dismissible per round (local preference only).
 */
export function StudioPriorRounds({
  token,
  slug,
  rounds,
}: {
  token: string;
  slug: string;
  rounds: PriorRoundHistory[];
}) {
  const { t, i18n } = useTranslation();
  // Re-render after dismiss; visibility still reads localStorage so a remount stays honest.
  const [, bump] = useState(0);
  const visible = rounds.filter((round) => !isPriorRoundDismissed(slug, round.id));
  if (visible.length === 0) return null;

  const dismiss = (roundId: string, event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setPriorRoundDismissed(slug, roundId, true);
    bump((n) => n + 1);
  };

  return (
    <div className="studio-prior-rounds" data-testid="studio-prior-rounds">
      {visible.map((round) => (
        <details key={round.id} className="studio-prior-round">
          <summary className="studio-prior-round-summary">
            <span className="studio-prior-round-label">
              {round.publishedAt ? t('statusView.history.summaryPublished') : t('statusView.history.summary')}
              <time dateTime={round.createdAt}>{formatRelativeTime(round.createdAt, i18n.language)}</time>
            </span>
            <button
              type="button"
              className="studio-prior-round-dismiss"
              onClick={(event) => dismiss(round.id, event)}
              aria-label={t('statusView.history.dismissAria')}
            >
              {t('statusView.history.dismiss')}
            </button>
          </summary>
          <ol className="studio-prior-round-turns">
            {round.entries.map((entry, index) => (
              <PriorRoundTurn key={`${entry.kind}-${entry.createdAt}-${index}`} token={token} entry={entry} />
            ))}
          </ol>
        </details>
      ))}
    </div>
  );
}
