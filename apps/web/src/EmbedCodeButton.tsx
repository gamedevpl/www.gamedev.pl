import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { embedPath } from './core/router.js';
import { buildEmbedSnippet } from './embedSnippet.js';
import { PixelIcon } from './PixelIcon.js';
import { recordEmbedStep } from './visitTelemetry.js';
import './EmbedCodeButton.css';

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback below.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function EmbedCodeButton({ slug, title }: { slug: string; title: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const titleId = useId();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  const previewHref = embedPath(slug);
  const snippet = buildEmbedSnippet(window.location.origin, slug, title);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    const ok = await copyText(snippet);
    if (!ok) return;
    recordEmbedStep('copy_code');
    setCopied(true);
    if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <>
      <button
        type="button"
        className="secondary-btn embed-btn"
        onClick={() => setOpen(true)}
        aria-label={t('embed.button')}
        title={t('embed.button')}
      >
        <PixelIcon name="code" size={13} />
        <span className="btn-label">{t('embed.button')}</span>
      </button>

      {open &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setOpen(false)}>
            <div
              className="embed-modal-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setOpen(false)}
                aria-label={t('embed.close')}
              >
                &times;
              </button>

              <div className="embed-modal-header">
                <h2 id={titleId}>
                  <PixelIcon name="code" size={16} /> {t('embed.dialogTitle', { title })}
                </h2>
                <p>{t('embed.dialogHint')}</p>
              </div>

              <textarea
                ref={textareaRef}
                className="embed-modal-code"
                readOnly
                rows={4}
                value={snippet}
                aria-label={t('embed.dialogTitle', { title })}
                onFocus={(event) => event.currentTarget.select()}
                onClick={(event) => event.currentTarget.select()}
              />

              <div className="embed-modal-actions">
                <button type="button" className="primary-btn" onClick={() => void handleCopy()}>
                  <PixelIcon name={copied ? 'check' : 'code'} size={13} />{' '}
                  {copied ? t('embed.copied') : t('embed.copyCode')}
                </button>
                <a className="secondary-btn" href={previewHref} target="_blank" rel="noopener">
                  <PixelIcon name="play" size={13} /> {t('embed.preview')}
                </a>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
