import type { Locale } from '@gamedevpl/contract';
import { useTranslation } from 'react-i18next';
import { SUPPORTED_LANGUAGES } from './i18n/index.js';

/** Show both codes so the active one is unambiguous. */
export function LanguageSwitcher({ inMenu = false }: { inMenu?: boolean }) {
  const { t, i18n } = useTranslation();
  const languages: readonly Locale[] = inMenu ? ['pl', 'en'] : SUPPORTED_LANGUAGES;
  const language = i18n.resolvedLanguage ?? i18n.language;
  const current = language?.toLowerCase().startsWith('pl') ? 'pl' : 'en';

  return (
    <div className="language-switcher" role="group" aria-label={t('header.languageAria')}>
      {languages.map((lang) => (
        <button
          key={lang}
          type="button"
          className={lang === current ? 'active' : ''}
          role={inMenu ? 'menuitemradio' : undefined}
          aria-checked={inMenu ? lang === current : undefined}
          aria-pressed={inMenu ? undefined : lang === current}
          aria-label={t(lang === 'en' ? 'header.languageEn' : 'header.languagePl')}
          onClick={() => void i18n.changeLanguage(lang)}
        >
          {lang.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
