import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelIcon } from '../../PixelIcon.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { deliverCodeSurface } from './codeSurfaceApi.js';

type Outcome = 'sent' | 'notStarted' | 'stillHeld' | 'error';

interface GateHoldNoticeProps {
  hold: NonNullable<SubmissionStatus['gateHold']>;
  // Absent when this viewer cannot deliver from Studio.
  slug?: string;
  onSettled: () => void;
}

// A finished build the platform would not check yet: why, when, retry.
export function GateHoldNotice({ hold, slug, onSettled }: GateHoldNoticeProps) {
  const { t, i18n } = useTranslation();
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const accepted = outcome === 'sent' || outcome === 'notStarted';

  async function send() {
    if (!slug || !hold.mode) return;
    setSending(true);
    setOutcome(null);
    try {
      const result = await deliverCodeSurface(slug, hold.mode);
      if (result.accepted) setOutcome(result.gateStarted ? 'sent' : 'notStarted');
      else setOutcome(result.rejected === 'gate_capacity' ? 'stillHeld' : 'error');
    } catch {
      setOutcome('error');
    } finally {
      setSending(false);
      onSettled();
    }
  }

  const time = hold.resetsAt
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(hold.resetsAt),
      )
    : '';

  return (
    <div className="studio-status-chip status-warning studio-gate-hold" data-hold-state={hold.state}>
      <div role="status">
        {accepted ? null : <p>{t(`statusView.gateHold.${hold.state}`, { time })}</p>}
        {outcome ? <p>{t(`statusView.gateHold.${outcome}`)}</p> : null}
      </div>
      {slug && hold.mode && !accepted ? (
        <button type="button" className="secondary-btn" disabled={sending} onClick={() => void send()}>
          <PixelIcon name={hold.state === 'ready' ? 'rocket' : 'undo'} size={13} />{' '}
          {t(`statusView.gateHold.${sending ? 'sending' : hold.state === 'ready' ? 'send' : 'retry'}`)}
        </button>
      ) : null}
    </div>
  );
}
