// Who runs gamedev.pl: UŚUDE art. 5, GDPR art. 13, DSA art. 11–12.

// Registered company name, exactly as entered in the KRS register.
export const OPERATOR_LEGAL_NAME = 'GAMEDEV.PL SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ';

// Must keep receiving mail: GDPR, DSA notices and complaints land here.
export const CONTACT_EMAIL = 'admin@gamedev.pl';

// Registered seat and address of the company.
export const OPERATOR_ADDRESS = 'ul. Wały Piastowskie 1 lok. 1508, 80-855 Gdańsk';

export const OPERATOR_KRS = '0001285959';
export const OPERATOR_NIP = '5833586618';
export const OPERATOR_REGON = '546403212';

type OperatorLocale = 'pl' | 'en';

const REGISTRY_COURT: Record<OperatorLocale, string> = {
  pl: 'Sąd Rejonowy Gdańsk-Północ w Gdańsku, VII Wydział Gospodarczy Krajowego Rejestru Sądowego',
  en: 'District Court Gdańsk-Północ in Gdańsk, 7th Commercial Division of the National Court Register',
};

// KSH art. 206 § 1: name, seat, address, registry court, KRS, NIP, share capital.
export function operatorIdentityLines(locale: OperatorLocale): string[] {
  return locale === 'pl'
    ? [
        `${OPERATOR_ADDRESS}, Polska`,
        REGISTRY_COURT.pl,
        `KRS: ${OPERATOR_KRS} · NIP: ${OPERATOR_NIP} · REGON: ${OPERATOR_REGON}`,
        'Kapitał zakładowy: 5 000,00 zł',
      ]
    : [
        `${OPERATOR_ADDRESS}, Poland`,
        REGISTRY_COURT.en,
        `KRS: ${OPERATOR_KRS} · NIP (tax ID): ${OPERATOR_NIP} · REGON: ${OPERATOR_REGON}`,
        'Share capital: PLN 5,000.00',
      ];
}

// The same identity as one sentence fragment, for the legal documents.
export function operatorIdentitySentence(locale: OperatorLocale): string {
  return locale === 'pl'
    ? `${OPERATOR_LEGAL_NAME} z siedzibą w Gdańsku, ${OPERATOR_ADDRESS}, Polska, wpisana do rejestru ` +
        `przedsiębiorców Krajowego Rejestru Sądowego prowadzonego przez ${REGISTRY_COURT.pl} pod numerem ` +
        `KRS ${OPERATOR_KRS}, NIP ${OPERATOR_NIP}, REGON ${OPERATOR_REGON}, kapitał zakładowy 5 000,00 zł`
    : `${OPERATOR_LEGAL_NAME} (a Polish limited liability company) with its registered office in Gdańsk, ` +
        `${OPERATOR_ADDRESS}, Poland, entered in the register of entrepreneurs of the National Court Register ` +
        `kept by the ${REGISTRY_COURT.en} under KRS number ${OPERATOR_KRS}, NIP (tax ID) ${OPERATOR_NIP}, ` +
        `REGON ${OPERATOR_REGON}, share capital PLN 5,000.00`;
}

// The service these documents govern.
export const SERVICE_DOMAIN = 'www.gamedev.pl';
export const SERVICE_URL = 'https://www.gamedev.pl';

// Bump on substantive change; the terms promise 14 days' notice.
export const LEGAL_EFFECTIVE_DATE = '2026-12-18';
