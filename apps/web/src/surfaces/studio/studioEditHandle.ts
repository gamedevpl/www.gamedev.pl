export type StudioEditSubTab = 'params' | 'board' | 'code';

export type StudioFlushOutcome = 'ok' | 'error' | 'conflict';

export type StudioPublishResult = { ok: true } | { ok: false; error: string; waiting?: boolean };

export type StudioPublishStateUpdate =
  { kind: 'waiting'; message: string } | { kind: 'published' } | { kind: 'error'; message: string };

export type StudioEditChangeSummary = {
  versionTag?: string | null;
  items: string[];
};

export interface StudioEditHandle {
  flushBeforeLeave: () => Promise<StudioFlushOutcome>;
  publish: () => Promise<StudioPublishResult>;
  reloadLatest?: () => Promise<void>;
  forceKeepMine?: () => Promise<boolean>;
  canPublish: () => boolean;
  disabledReason?: () => string | null;
  describeChanges?: () => StudioEditChangeSummary;
}
