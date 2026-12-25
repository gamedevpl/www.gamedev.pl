import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { RoundStopRefusal } from '@gamedevpl/contract';
import type { SubmissionApiError } from '../../submissionApi.js';
import { stopRound } from './roundStopApi.js';
import './round-stop.css';

type Outcome = 'stopped' | 'retry' | 'publishing' | 'error';

// Refusals that clear up on their own within seconds.
const TRANSIENT = new Set<RoundStopRefusal>([
  'round_starting',
  'gate_pending',
  'builder_handoff_in_progress',
  'round_changed',
]);
// Round already over or not ours: just refresh.
const STALE = new Set<RoundStopRefusal>(['no_running_round', 'not_platform_round']);

function outcomeFor(error: unknown): Outcome | null {
  const code = (error as SubmissionApiError | undefined)?.message as RoundStopRefusal | undefined;
  if ((error as SubmissionApiError | undefined)?.status !== 409 || !code) return 'error';
  if (TRANSIENT.has(code)) return 'retry';
  if (code === 'publishing') return 'publishing';
  if (STALE.has(code)) return null;
  return 'error';
}

// Stops a running platform-AI round, after a confirm.
export function RoundStopControl({
  token,
  running,
  onSettled,
}: {
  token: string;
  running: boolean;
  onSettled: () => void;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const [armed, setArmed] = useState(false);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  // A new round clears the last note.
  useEffect(() => {
    if (running) setOutcome((current) => (current === 'stopped' ? null : current));
    else setArmed(false);
  }, [running]);

  const stop = async () => {
    setSending(true);
    setOutcome(null);
    try {
      await stopRound(token);
      setOutcome('stopped');
    } catch (error) {
      setOutcome(outcomeFor(error));
    } finally {
      setSending(false);
      setArmed(false);
      onSettled();
    }
  };

  const note =
    outcome === null ? null : (
      <p
        className={outcome === 'stopped' ? 'status-round-stop-note' : 'status-round-stop-note is-warning'}
        role="status"
      >
        {t(`statusView.roundStop.${outcome}`)}
      </p>
    );

  if (!running) return note;

  if (armed) {
    return (
      <div className="status-round-stop-confirm" role="group" aria-labelledby={titleId}>
        <p className="status-round-stop-title" id={titleId}>
          {t('statusView.roundStop.confirmTitle')}
        </p>
        <p className="status-round-stop-body">{t('statusView.roundStop.confirmBody')}</p>
        <div className="status-round-stop-actions">
          <button type="button" className="status-round-stop-yes" disabled={sending} onClick={() => void stop()}>
            {sending ? t('statusView.roundStop.sending') : t('statusView.roundStop.yes')}
          </button>
          <button type="button" className="status-round-stop-no" disabled={sending} onClick={() => setArmed(false)}>
            {t('statusView.roundStop.no')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="status-round-stop">
      {note}
      <button
        type="button"
        className="status-round-stop-arm"
        onClick={() => {
          setOutcome(null);
          setArmed(true);
        }}
      >
        {t('statusView.roundStop.start')}
      </button>
    </div>
  );
}
