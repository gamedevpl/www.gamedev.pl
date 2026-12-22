import { useTranslation } from 'react-i18next';
import { gameLanguageName } from './gameLanguage.js';
import { PixelIcon } from './PixelIcon.js';
import type { GameLanguage } from './useGameLanguage.js';

export function GameLanguageMenuItem({ language, onChosen }: { language: GameLanguage; onChosen: () => void }) {
  const { t } = useTranslation();
  const { options, current, choose } = language;
  if (options.length < 2) return null;
  return (
    <label className="theater-menu-item theater-language">
      <PixelIcon name="globe" size={13} />
      <span className="btn-label">{t('player.gameLanguage')}</span>
      <select
        value={current && options.includes(current) ? current : ''}
        onChange={(event) => {
          choose(event.target.value);
          onChosen();
        }}
      >
        {current && options.includes(current) ? null : <option value="" disabled />}
        {options.map((code) => (
          <option key={code} value={code} lang={code}>
            {gameLanguageName(code)}
          </option>
        ))}
      </select>
    </label>
  );
}
