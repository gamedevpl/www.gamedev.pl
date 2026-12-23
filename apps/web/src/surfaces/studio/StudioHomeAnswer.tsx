import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { StudioShelfGame } from '../../studioShelf.js';
import { submitFeedback, type SubmissionApiError } from '../../submissionApi.js';
import { recordStudioHomeStep } from '../../visitTelemetry.js';

// Answers the agent's question without opening the game.
export function StudioHomeAnswer({ game, onOpen }: { game: StudioShelfGame; onOpen: () => void }) {
  const { t } = useTranslation();
  const inputId = useId();
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  const send = async (message: string) => {
    if (state === 'sending') return;
    setState('sending');
    setError(null);
    try {
      await submitFeedback(game.token, message);
      recordStudioHomeStep('asks');
      setState('sent');
    } catch (err) {
      const rejected = err instanceof Error && err.message === 'content_rejected';
      const limited = (err as SubmissionApiError).status === 429;
      setError(
        t(
          rejected
            ? 'errors.contentRejected.other'
            : limited
              ? 'studioPanel.improve.rateLimit'
              : 'studioPanel.improve.error',
        ),
      );
      setState('idle');
    }
  };

  if (state === 'sent') {
    return (
      <p className="studio-home-answer-sent" role="status">
        {t('studioUi.answer.sent')}{' '}
        <button type="button" className="studio-cta is-quiet" onClick={onOpen}>
          {t('studioUi.answer.open')}
        </button>
      </p>
    );
  }

  const answer = text.trim();
  return (
    <form
      className="studio-home-answer"
      data-testid="studio-home-answer"
      onSubmit={(event) => {
        event.preventDefault();
        // Short answers are fine, so the message says what it is.
        if (answer) void send(t('studioUi.answer.message', { answer }));
      }}
    >
      <label className="studio-sr-only" htmlFor={inputId}>
        {t('studioUi.answer.label', { title: game.title })}
      </label>
      <input
        id={inputId}
        value={text}
        maxLength={1800}
        autoComplete="off"
        placeholder={t('studioUi.answer.placeholder')}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" className="studio-cta is-main" disabled={!answer || state === 'sending'}>
        {t('studioUi.answer.send')}
      </button>
      <button
        type="button"
        className="studio-cta"
        disabled={state === 'sending'}
        onClick={() => void send(t('studioUi.answer.letAiMessage'))}
      >
        {t('studioUi.answer.letAi')}
      </button>
      {error ? (
        <p className="studio-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
