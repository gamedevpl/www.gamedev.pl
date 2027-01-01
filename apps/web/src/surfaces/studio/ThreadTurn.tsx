import { useTranslation } from 'react-i18next';
import { formatRelativeTime } from '../../relativeTime.js';
import { buildMediaUrl, type BuildMediaItem } from '../../submissionApi.js';
import type { ActivityEntry } from './buildActivityFeed.js';
import { DraftReport } from './DraftReport.js';
import { DreamsOfferCard } from './DreamsOfferCard.js';
import { ProposalCard, type ProposalHandlers } from './ProposalCard.js';

export function ThreadTurn({
  token,
  entry,
  broken,
  onBroken,
  onZoom,
  proposals,
  dreamsOfferSlug,
}: {
  token: string;
  entry: ActivityEntry;
  broken: readonly string[];
  onBroken: (ref: string) => void;
  onZoom: (item: BuildMediaItem) => void;
  proposals?: ProposalHandlers;
  dreamsOfferSlug?: string;
}) {
  const { t, i18n } = useTranslation();
  const mine = entry.kind === 'revision';
  const isStudioVoice = entry.kind === 'studio';
  const media = entry.media?.filter((item) => !broken.includes(item.ref)) ?? [];
  // A media turn is a picture of the build, not a message.
  const reportable = !mine && entry.kind !== 'media' && !entry.pending && entry.text.trim().length > 0;
  return (
    <li
      className={`studio-turn${mine ? ' is-mine' : ''}${isStudioVoice ? ' is-studio-voice' : ''}${entry.pending ? ' is-pending' : ''}`}
    >
      <div className="studio-turn-body">
        {!mine && entry.step ? (
          <span className="studio-turn-kicker">{t(`statusView.progress.steps.${entry.step}`)}</span>
        ) : null}
        {mine && entry.relayed ? (
          <span className="studio-turn-kicker">{t('statusView.progress.relayedRequest')}</span>
        ) : null}
        {entry.kind === 'studio' ? (
          <span className="studio-turn-kicker studio-turn-kicker-studio">{t('statusView.progress.studioVoice')}</span>
        ) : null}
        <p className="studio-turn-text">{entry.text}</p>
        {entry.proposal && proposals ? (
          <ProposalCard token={token} proposal={entry.proposal} handlers={proposals} />
        ) : null}
        {entry.dreamsOffer && dreamsOfferSlug ? <DreamsOfferCard slug={dreamsOfferSlug} /> : null}
        {media.length > 0 ? (
          <span className="studio-turn-shots">
            {media.map((item) => (
              <button
                key={item.ref}
                type="button"
                className="build-activity-shot"
                onClick={() => onZoom(item)}
                title={t('statusView.gallery.expand')}
              >
                <img
                  src={buildMediaUrl(token, item)}
                  alt={item.label || t('statusView.gallery.alt')}
                  loading="lazy"
                  onError={() => onBroken(item.ref)}
                />
              </button>
            ))}
          </span>
        ) : null}
      </div>
      <div className="studio-turn-meta">
        <time className="studio-turn-time" dateTime={new Date(entry.at).toISOString()}>
          {entry.pending ? (
            t('statusView.progress.yourRequestSending')
          ) : mine && entry.delivered !== undefined ? (
            <>
              <span className={`studio-turn-delivery${entry.delivered ? ' is-delivered' : ' is-queued'}`}>
                {t(
                  entry.delivered
                    ? 'statusView.progress.yourRequestDelivered'
                    : 'statusView.progress.yourRequestQueued',
                )}
              </span>
              {' · '}
              {formatRelativeTime(entry.at, i18n.language)}
            </>
          ) : (
            formatRelativeTime(entry.at, i18n.language)
          )}
        </time>
        {reportable ? <DraftReport token={token} reply={entry.text} /> : null}
      </div>
    </li>
  );
}
