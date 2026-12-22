export type StudioEditSubTab = 'params' | 'board' | 'code';

export type StudioFlushOutcome = 'ok' | 'error' | 'conflict';

export type StudioPublishResult = { ok: true } | { ok: false; error: string };

export interface StudioEditHandle {
  flushBeforeLeave: () => Promise<StudioFlushOutcome>;
  publish: () => Promise<StudioPublishResult>;
  reloadLatest?: () => Promise<void>;
  forceKeepMine?: () => Promise<boolean>;
  canPublish: () => boolean;
}
