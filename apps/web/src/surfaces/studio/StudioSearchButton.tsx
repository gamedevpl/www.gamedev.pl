import { useTranslation } from 'react-i18next';
import { StudioIcon } from './StudioIcon.js';
import './studio-search.css';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

// Looks like a search box; opens the search over everything.
export function StudioSearchButton({ wide, onSearch }: { wide?: boolean; onSearch: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className={`studio-search${wide ? ' is-wide' : ''}`}
      aria-label={t('studioUi.rail.search')}
      aria-keyshortcuts="Control+K Meta+K"
      title={t('studioUi.rail.search')}
      data-testid="studio-search"
      onClick={onSearch}
    >
      <StudioIcon name="search" size={18} />
      <span>{t(wide ? 'studioUi.rail.search' : 'studioUi.rail.searchShort')}</span>
      <kbd aria-hidden="true">{MAC ? '⌘K' : 'Ctrl K'}</kbd>
    </button>
  );
}
