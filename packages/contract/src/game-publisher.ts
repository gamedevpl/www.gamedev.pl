// The legal entity a game declares as its publisher, shown on its play page so a
// store or ad network can match the game to the business that verified with it.
// Declared in GAME.json (`publisher`); every field is plain text.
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
