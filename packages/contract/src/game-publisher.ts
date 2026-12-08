// A game's declared legal publisher, shown on its play page.
export interface GamePublisherIdentity {
  // Full legal business name in the local language.
  legalName: string;
  // Full legal business name in English.
  legalNameEn: string;
  // Business registration number (e.g. a Polish NIP).
  registrationNumber: string;
  // Registered business address, as one line.
  registeredAddress: string;
}
