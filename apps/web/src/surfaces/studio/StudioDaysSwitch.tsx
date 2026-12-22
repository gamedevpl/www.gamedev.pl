import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

const DEFAULT_WINDOWS = [1, 7, 30] as const;

export function StudioDaysSwitch({
  value,
  options = DEFAULT_WINDOWS,
  onChange,
  ariaLabel,
  className,
  hidden,
  trailingSlot,
}: {
  value: number;
  options?: readonly number[];
  onChange: (days: number) => void;
  ariaLabel: string;
  className?: string;
  hidden?: boolean;
  trailingSlot?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div
      className={className ? `studio-days-switch ${className}` : 'studio-days-switch'}
      role="group"
      aria-label={ariaLabel}
      hidden={hidden}
    >
      {options.map((win) => (
        <button
          key={win}
          type="button"
          className={win === value ? 'studio-days-btn health-window is-active' : 'studio-days-btn health-window'}
          aria-pressed={win === value}
          onClick={() => onChange(win)}
        >
          {t('studioManage.windowDays', { count: win, defaultValue: `${win}d` })}
        </button>
      ))}
      {trailingSlot}
    </div>
  );
}
