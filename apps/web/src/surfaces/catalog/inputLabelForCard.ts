import type { TFunction } from 'i18next';
import type { CatalogEntry } from '../../catalog.js';
import { hasVerifiedTouch, inferInputModes } from './catalogCardMeta.js';

export function inputLabelForCard(entry: CatalogEntry, t: TFunction, limit = 2) {
  if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && hasVerifiedTouch(entry)) {
    return t(entry.orientation === 'landscape' ? 'catalog.landscapeTouch' : 'catalog.input.touch');
  }
  return inferInputModes(entry)
    .slice(0, limit)
    .map((mode) => t(`catalog.input.${mode}`))
    .join(' · ');
}
