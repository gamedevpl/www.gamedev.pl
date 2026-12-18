import { useTranslation } from 'react-i18next';
import { FooterProjectLinks } from './FooterProjectLinks.js';
import { bugReportUrl } from './github.js';
import { resolveLegalLocale } from './legal/index.js';
import { OPERATOR_LEGAL_NAME, operatorIdentityLines } from './legal/operator.js';
import { contactPath, legalPath } from './core/router.js';
import { currentVisitId } from './visitTelemetry.js';

/**
 * The site footer, and the one legally load-bearing piece of chrome on the page.
 *
 * It carries the provider identity UŚUDE art. 5 requires to be published, the links
 * to both legal documents, and the AI-generation disclosure from AI Act art. 50. It
 * renders on every route including the closed-beta splash, because an anonymous
 * visitor is exactly the person these disclosures are written for.
 *
 * Contact opens the in-app form. The company lines are the KSH art. 206 disclosure.
 */
export function SiteFooter() {
  const { t, i18n } = useTranslation();
  const year = new Date().getFullYear();
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__identity">
          {/* The published operator identity, not decoration. */}
          <p className="site-footer__brand">{OPERATOR_LEGAL_NAME}</p>
          {operatorIdentityLines(resolveLegalLocale(i18n.language)).map((line) => (
            <p key={line} className="site-footer__operator">
              {line}
            </p>
          ))}
        </div>

        <nav className="site-footer__links" aria-label={t('footer.legalNav')}>
          <a href={legalPath('terms')}>{t('legal.terms')}</a>
          <a href={legalPath('privacy')}>{t('legal.privacy')}</a>
          <a href={legalPath('terms', 'zglaszanie')}>{t('footer.reportIllegal')}</a>
          <a href={contactPath()}>{t('footer.contact')}</a>
        </nav>
      </div>

      {/* The project half of the footer. Read at render time rather than in an effect so
          the link always carries the id of the visit the reporter is actually in. */}
      <nav className="site-footer__links site-footer__project" aria-label={t('footer.projectNav')}>
        <FooterProjectLinks />
        <a
          href={bugReportUrl({ where: window.location.pathname, visitId: currentVisitId() })}
          target="_blank"
          rel="noreferrer noopener"
        >
          {t('footer.reportBug')}
        </a>
      </nav>

      <p className="site-footer__ai">{t('footer.aiDisclosure')}</p>
      <p className="site-footer__copy">© {year} gamedev.pl</p>
    </footer>
  );
}
