export type StudioEditSubTab = 'params' | 'board' | 'code';

export type StudioV3FlushOutcome = 'ok' | 'error' | 'conflict';

export interface StudioV3EditHandle {
  flushBeforeLeave: () => Promise<StudioV3FlushOutcome>;
  publish: () => Promise<void>;
  reloadLatest?: () => Promise<void>;
  forceKeepMine?: () => Promise<boolean>;
  canPublish: () => boolean;
}
