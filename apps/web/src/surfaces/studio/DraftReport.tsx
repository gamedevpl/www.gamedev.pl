import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MODERATION_FLAG_REASONS, type ModerationFlagReason } from '@gamedevpl/contract';
import { PixelIcon } from '../../PixelIcon.js';
import { REPORT_REASON_KEYS, submitDraftReport, type ReportGameError } from '../../reportApi.js';
import './draft-report.css';

// Reports the creator's own draft, or one AI message.
export function DraftReport({ token, reply, menu = false }: { token: string; reply?: string; menu?: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ModerationFlagReason>('other');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  const trimmed = note.trim();
  const ready = (Boolean(reply) || trimmed.length > 0) && state !== 'sending';
  const label = t(reply ? 'report.draft.message' : 'report.draft.game');

  const send = async () => {
    if (!ready) return;
    setState('sending');
    setError(null);
    try {
      await submitDraftReport(token, { reason, note: trimmed, reply });
      setState('sent');
    } catch (err) {
      setError(t((err as ReportGameError).status === 429 ? 'report.inApp.rateLimited' : 'report.inApp.error'));
      setState('idle');
    }
  };

  return (
    <div className={`draft-report${menu ? '' : ' is-quiet'}`}>
      <button
        type="button"
        className={menu ? 'secondary-btn report-btn' : 'draft-report-toggle'}
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-label={label}
      >
        <PixelIcon name="flag" size={menu ? 13 : 11} />
        <span className="btn-label">{reply ? t('report.inApp.action') : label}</span>
      </button>
      {open && state === 'sent' ? (
        <p className="feedback-sent" role="status">
          <PixelIcon name="check" size={13} /> {t('report.inApp.sent')}
        </p>
      ) : null}
      {open && state !== 'sent' ? (
        <div className="draft-report-form" role="group" aria-label={label}>
          <label className="report-reason-label" htmlFor={`${id}-reason`}>
            {t('report.inApp.reasonLabel')}
          </label>
          <select
            id={`${id}-reason`}
            className="report-reason-select"
            value={reason}
            onChange={(event) => setReason(event.target.value as ModerationFlagReason)}
          >
            {MODERATION_FLAG_REASONS.map((value) => (
              <option key={value} value={value}>
                {t(REPORT_REASON_KEYS[value])}
              </option>
            ))}
          </select>
          <textarea
            className="feedback-input"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={t(reply ? 'report.draft.notePlaceholder' : 'report.inApp.placeholder')}
            aria-label={t(reply ? 'report.draft.notePlaceholder' : 'report.inApp.placeholder')}
            rows={2}
            maxLength={500}
          />
          <div className="feedback-actions">
            <button type="button" className="primary-btn" onClick={() => void send()} disabled={!ready}>
              {state === 'sending' ? t('report.inApp.sending') : t('report.inApp.submit')}
            </button>
          </div>
          {error ? (
            <p className="error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
