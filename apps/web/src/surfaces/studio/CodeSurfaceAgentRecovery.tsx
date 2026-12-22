import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { diffLines } from './diffLines.js';

export function CodeSurfaceAgentRecovery({
  mode,
  filePath,
  heldContent,
  serverContent,
  onTakeAgentVersion,
  onRestoreMyChange,
}: {
  mode: 'locked' | 'diff' | 'self_warning';
  filePath?: string;
  heldContent?: string;
  serverContent?: string;
  onTakeAgentVersion?: () => void;
  onRestoreMyChange?: () => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  if (mode === 'self_warning') {
    return (
      <div className="code-surface-self-warning" role="status" data-testid="code-self-agent-warning">
        <span>{t('studioShell.codeSelfAgentWarning')}</span>
      </div>
    );
  }

  if (mode === 'locked' && heldContent !== undefined) {
    const copyChange = () => {
      void navigator.clipboard
        ?.writeText(heldContent)
        .then(() => setCopied(true))
        .catch(() => {});
    };
    return (
      <div className="code-surface-agent-held" role="alert" data-testid="code-agent-held-banner">
        <p>{t('studioShell.codeAgentTookOver')}</p>
        <button type="button" className="secondary-btn" onClick={copyChange}>
          {copied ? t('studioShell.codeCopiedMyChange') : t('studioShell.codeCopyMyChange')}
        </button>
      </div>
    );
  }

  if (mode === 'diff' && heldContent !== undefined && serverContent !== undefined) {
    const lines = diffLines(serverContent, heldContent);
    return (
      <div
        className="code-surface-agent-diff"
        role="region"
        aria-label={t('studioShell.codeAgentDiffTitle')}
        data-testid="code-agent-diff-banner"
      >
        <div className="code-surface-agent-diff-head">
          <strong>{t('studioShell.codeAgentDiffTitle', { path: filePath ?? '' })}</strong>
          <div className="code-surface-agent-diff-actions">
            <button type="button" className="secondary-btn" onClick={onTakeAgentVersion}>
              {t('studioShell.codeTakeAgentVersion')}
            </button>
            <button type="button" className="primary-btn" onClick={onRestoreMyChange}>
              {t('studioShell.codeRestoreMyChange')}
            </button>
          </div>
        </div>
        <pre className="code-surface-agent-diff-pre">
          {lines.slice(0, 60).map((line, idx) => (
            <div key={idx} className={`code-surface-diff-line code-surface-diff-line-${line.kind}`}>
              <span>{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}</span> {line.text}
            </div>
          ))}
        </pre>
      </div>
    );
  }

  return null;
}
