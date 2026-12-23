import {
  SETTINGS_MODAL_KINDS,
  SETTINGS_SECTIONS,
  STUDIO_DETAILS_PANES,
  STUDIO_HOME_STEPS,
  STUDIO_MODES,
  STUDIO_PUBLISH_CTA_VIAS,
} from '@gamedevpl/contract';
import { z } from 'zod';
import type { VisitEvent } from '../platform/store.js';

export function studioUiEventSchemas(offsetField: { msSinceStart: z.ZodNumber }) {
  return [
    z.object({
      type: z.literal('studio_details_pane_opened'),
      pane: z.enum(STUDIO_DETAILS_PANES),
      ...offsetField,
    }),
    z.object({
      type: z.literal('studio_publish_cta_clicked'),
      via: z.enum(STUDIO_PUBLISH_CTA_VIAS),
      ...offsetField,
    }),
    z.object({
      type: z.literal('settings_modal_opened'),
      modal: z.enum(SETTINGS_MODAL_KINDS),
      ...offsetField,
    }),
    z.object({
      type: z.literal('settings_section_opened'),
      section: z.enum(SETTINGS_SECTIONS),
      ...offsetField,
    }),
    z.object({
      type: z.literal('studio_mode_opened'),
      mode: z.enum(STUDIO_MODES),
      ...offsetField,
    }),
    z.object({
      type: z.literal('studio_home_step'),
      step: z.enum(STUDIO_HOME_STEPS),
      ...offsetField,
    }),
  ] as const;
}

export type StudioUiWireEvent = z.infer<ReturnType<typeof studioUiEventSchemas>[number]>;

export function toStudioUiVisitEvent(
  base: Pick<VisitEvent, 'visitId' | 'at' | 'msSinceStart' | 'signedIn' | 'reviewer'>,
  event: StudioUiWireEvent,
): VisitEvent {
  switch (event.type) {
    case 'studio_details_pane_opened':
      return { ...base, type: event.type, pane: event.pane };
    case 'studio_publish_cta_clicked':
      return { ...base, type: event.type, via: event.via };
    case 'settings_modal_opened':
      return { ...base, type: event.type, modal: event.modal };
    case 'settings_section_opened':
      return { ...base, type: event.type, section: event.section };
    case 'studio_mode_opened':
      return { ...base, type: event.type, mode: event.mode };
    case 'studio_home_step':
      return { ...base, type: event.type, step: event.step };
  }
}
