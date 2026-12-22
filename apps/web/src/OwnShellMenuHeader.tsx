import './own-shell.css';
import { useTranslation } from 'react-i18next';
import { PixelIcon, type PixelIconName } from './PixelIcon.js';
import { VoteWidget } from './VoteWidget.js';

// What the hidden bar would say, on top of the open menu.
export function OwnShellMenuHeader({
  title,
  author,
  badge,
  slug,
}: {
  title: string;
  author: string;
  badge?: { icon: PixelIconName; label: string };
  slug?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="own-shell-header">
      <strong className="own-shell-title">{title}</strong>
      <span className="own-shell-author">{t('player.byAuthor', { author })}</span>
      <div className="own-shell-row">
        <span className="own-shell-badge" title={t('ai.generatedTooltip')}>
          <PixelIcon name={badge?.icon ?? 'sparkle'} size={12} /> {badge?.label ?? t('ai.generatedBadge')}
        </span>
        {slug ? <VoteWidget slug={slug} /> : null}
      </div>
    </div>
  );
}
