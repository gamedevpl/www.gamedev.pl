import type { LegalSection } from './types.js';
import { CONTACT_EMAIL } from './operator.js';

const MAIL = `[${CONTACT_EMAIL}](mailto:${CONTACT_EMAIL})`;

// English translation; the Polish text in store-apps.pl.ts is binding.
export const storeAppsTermsEn: LegalSection = {
  id: 'aplikacje',
  heading: '15. Games in app stores',
  blocks: [
    {
      kind: 'p',
      text:
        'The Provider also publishes games as apps in app stores, in particular Google Play and the Apple App ' +
        'Store (the “Apps”). The Provider is the publisher and seller of the Apps. Using an App does not ' +
        'require an account in the Service. The provisions of these Terms on accounts, game creation, change ' +
        'proposals and moderation of user content apply to the Service only.',
    },
    {
      kind: 'p',
      text:
        'An App may be free, paid once, or offer a one-time purchase that unlocks the full version. The store ' +
        'shows the price including taxes before you buy. Payment, delivery of the App and refunds are handled ' +
        'by the store under its own terms; the licence to use the App is set by that store’s terms. The Apps ' +
        'contain no advertising.',
    },
    {
      kind: 'p',
      text:
        'None of this limits the rights consumers have under mandatory law, including rights arising from a ' +
        `lack of conformity of digital content with the contract. You can send complaints about an App to ${MAIL}; ` +
        'we handle them within 14 days, as described in section 10. Include the name of the App, the store and ' +
        'a description of the problem.',
    },
    {
      kind: 'p',
      text:
        'The age an App is intended for is shown by its rating in the store. The requirement to be 16 or over ' +
        'in section 5 applies to accounts in the Service, not to the Apps. Purchases in Apps intended for ' +
        'children are made by a parent or guardian.',
    },
  ],
};

export const storeAppsPrivacyEn: LegalSection = {
  id: 'aplikacje',
  heading: '13. Games in app stores',
  blocks: [
    {
      kind: 'p',
      text:
        'This section covers the games we publish as apps in app stores, in particular Google Play and the ' +
        'Apple App Store (the “Apps”). The other sections describe the Service and apply to the Apps only ' +
        'where this section says so.',
    },
    {
      kind: 'ul',
      items: [
        'The Apps need no account and run without connecting to our servers. We do not collect personal data ' +
          'through them.',
        'The Apps contain no advertising and no third-party analytics, and do not use the advertising identifier.',
        'Game progress and settings are stored on your device; they are not sent to us. The device’s system ' +
          'may include them in the device backup in your Google or Apple account and restore them after a ' +
          'reinstall. You manage backups in the device settings.',
      ],
    },
    {
      kind: 'p',
      text:
        'Purchases. Payment for an App or an in-app purchase is handled by the store operator (Google or ' +
        'Apple), which processes your data as a separate controller under its own privacy policy. We do not ' +
        'receive your card details or your store account. The store gives us the transaction information we ' +
        'need for accounting and for handling complaints; we process it under Article 6(1)(b) and (c) GDPR for ' +
        'as long as tax and accounting law requires.',
    },
    {
      kind: 'p',
      text:
        'Platform services. Where an App uses a platform’s leaderboards or achievements (for example Apple ' +
        'Game Center), your nickname and scores are processed by that platform’s operator under its own rules. ' +
        'Using these services is optional.',
    },
    {
      kind: 'p',
      text:
        'Children. Some Apps are also intended for children. Those Apps collect no personal data and contain ' +
        'no advertising, and purchases and external links in them sit behind a parental gate. The age limit in ' +
        'section 11 applies to the Service, not to the Apps.',
    },
    {
      kind: 'p',
      text:
        `Contact. If you write to us about an App at ${MAIL}, we process your email address and the content of ` +
        'your message in order to reply, as described in section 2. You have the rights described in section 8.',
    },
  ],
};
