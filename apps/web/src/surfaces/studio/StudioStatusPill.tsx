import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { StudioIcon } from './StudioIcon.js';
import type { StudioNextAction, StudioNextStep } from './studioNextStep.js';
import type { StudioPublishSnapshot } from './studioPublishState.js';
import './studio-status-pill.css';

// Steps somebody other than the creator works on right now.
const MOVING: ReadonlySet<StudioNextStep['id']> = new Set(['building', 'preview_gate', 'full_gate', 'publishing']);

export function StudioStatusPill({
  tone,
  label,
  step,
  actionDisabled = false,
  actionLabel,
  onAction,
}: {
  tone: StudioPublishSnapshot['tone'];
  label: string;
  step: StudioNextStep;
  actionDisabled?: boolean;
  actionLabel?: string;
  onAction: (action: StudioNextAction) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return undefined;
    panelRef.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !open) return;
    event.stopPropagation();
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div className="studio-status" ref={wrapRef} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className={`studio-status-pill is-${tone}`}
        title={label}
        aria-label={t('studioShell.nextStep.trigger', { status: label })}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="studio-status-pill"
        onClick={() => setOpen((value) => !value)}
      >
        {MOVING.has(step.id) ? <i className="studio-status-live" aria-hidden="true" /> : null}
        <span>{label}</span>
        <StudioIcon name="chevronDown" size={14} />
      </button>
      {open ? (
        <div
          ref={panelRef}
          className="studio-status-panel"
          role="dialog"
          aria-labelledby={titleId}
          tabIndex={-1}
          data-testid="studio-status-panel"
        >
          <h2 id={titleId} className="studio-status-panel-title">
            {label}
          </h2>
          <p className={`studio-status-waiting is-${step.waitingOn}`}>
            {t(`studioShell.nextStep.waiting.${step.waitingOn}`)}
          </p>
          <p className="studio-status-panel-text">{t(`studioShell.nextStep.text.${step.id}`)}</p>
          {step.action ? (
            <button
              type="button"
              className="primary-btn"
              data-testid="studio-status-action"
              disabled={actionDisabled}
              onClick={() => {
                if (step.action !== 'ask_owner') setOpen(false);
                onAction(step.action!);
              }}
            >
              {actionLabel ?? t(`studioShell.nextStep.action.${step.action}`)}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
