export type StudioEditSubTab = 'params' | 'board' | 'code';

export type StudioV3FlushOutcome = 'ok' | 'error' | 'conflict';

export type StudioV3PublishResult = { ok: true } | { ok: false; error: string };

export interface StudioV3EditHandle {
  flushBeforeLeave: () => Promise<StudioV3FlushOutcome>;
  publish: () => Promise<StudioV3PublishResult>;
  reloadLatest?: () => Promise<void>;
  forceKeepMine?: () => Promise<boolean>;
  canPublish: () => boolean;
}
