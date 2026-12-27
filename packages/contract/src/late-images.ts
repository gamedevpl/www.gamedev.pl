// Accepting this asks for the document line, then one per image.
export const LATE_IMAGES_TYPE = 'application/x-ndjson';
// Bytes of the first line, which the site loader covers.
export const LATE_DOCUMENT_LENGTH_HEADER = 'x-gdp-document-length';
// The script element that carries late images inside a whole document.
export const LATE_IMAGES_ELEMENT_ID = 'gk-late-images';
export type LateImageLine = { name: string; src: string };
