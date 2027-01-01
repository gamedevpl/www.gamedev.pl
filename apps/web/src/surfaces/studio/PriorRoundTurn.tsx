import { useTranslation } from 'react-i18next';
import { formatRelativeTime } from '../../relativeTime.js';
import type { PriorRoundEntry } from '../../submissionApi.js';
import { DraftReport } from './DraftReport.js';

// The report goes under the live round's token.
export function PriorRoundTurn({ token, entry }: { token: string; entry: PriorRoundEntry }) {
  const { t, i18n } = useTranslation();
  const isStudioVoice = entry.kind === 'revision' && entry.origin === 'studio';
  const mine = entry.kind === 'revision' && !isStudioVoice;
  return (
    <li className={`studio-turn studio-prior-turn${mine ? ' is-mine' : ''}${isStudioVoice ? ' is-studio-voice' : ''}`}>
      <div className="studio-turn-body">
        {!mine && !isStudioVoice && entry.step ? (
          <span className="studio-turn-kicker">{t(`statusView.progress.steps.${entry.step}`)}</span>
        ) : null}
        {mine && entry.origin === 'agent' ? (
          <span className="studio-turn-kicker">{t('statusView.progress.relayedRequest')}</span>
        ) : null}
        {isStudioVoice ? (
          <span className="studio-turn-kicker studio-turn-kicker-studio">{t('statusView.progress.studioVoice')}</span>
        ) : null}
        <p className="studio-turn-text">{entry.text}</p>
      </div>
      <div className="studio-turn-meta">
        <time className="studio-turn-time" dateTime={entry.createdAt}>
          {formatRelativeTime(entry.createdAt, i18n.language)}
        </time>
        {!mine && entry.text.trim() ? <DraftReport token={token} reply={entry.text} /> : null}
      </div>
    </li>
  );
}
