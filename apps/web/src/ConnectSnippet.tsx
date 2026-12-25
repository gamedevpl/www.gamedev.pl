import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelIcon } from './PixelIcon.js';

// Command block with one-tap copy.
export function ConnectSnippet({ text, prompt = false }: { text: string; prompt?: boolean }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className={`connect-code${prompt ? ' connect-code--prompt' : ''}`}>
      <pre className="connect-snippet" tabIndex={0}>
        {text}
      </pre>
      <button
        type="button"
        className={`connect-copy${copied ? ' is-copied' : ''}`}
        onClick={() => void copy()}
        aria-label={`${t('connectAgents.copy')}: ${text}`}
      >
        {copied && <PixelIcon name="check" size={12} />}
        <span aria-live="polite">{t(copied ? 'connectAgents.copied' : 'connectAgents.copy')}</span>
      </button>
    </div>
  );
}
