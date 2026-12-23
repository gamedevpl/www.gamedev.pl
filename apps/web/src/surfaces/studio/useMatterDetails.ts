import { versionNumber } from './studioVersions.js';
import { useEffect, useState } from 'react';
import type { StudioShelfGame } from '../../studioShelf.js';
import { getSubmissionStatus, type SubmissionStatus } from '../../submissionApi.js';

export type MatterDetail = {
  // Which delivery of this game the newest one is, from 1.
  number: number | null;
  version: string | null;
  // What the agent changed there, in its own words.
  summary: string | null;
  // The question the agent stopped on.
  question: string | null;
  // The last thing a working agent said, and its step count.
  step: string | null;
  steps: { done: number; total: number } | null;
};

export function matterDetail(status: SubmissionStatus): MatterDetail {
  const build = status.recentBuilds?.[0];
  const events = status.events ?? [];
  const checklist = status.progress?.checklist ?? [];
  const counted = events.find((event) => event.progress && event.progress.total > 0)?.progress;
  return {
    number: build ? versionNumber(status, build.version) : null,
    version: build?.version ?? null,
    summary: build?.summary?.trim() || null,
    question: events.find((event) => event.kind === 'asking' || event.kind === 'blocked')?.text ?? null,
    step: checklist.find((item) => !item.checked)?.text ?? events[0]?.text ?? null,
    steps:
      counted ??
      (checklist.length > 0
        ? { done: checklist.filter((item) => item.checked).length, total: checklist.length }
        : null),
  };
}

// Read once per visit, and only for the few games in view.
export function useMatterDetails(games: readonly StudioShelfGame[], locale: string): ReadonlyMap<string, MatterDetail> {
  const [details, setDetails] = useState<ReadonlyMap<string, MatterDetail>>(() => new Map());
  const wanted = games.map((game) => game.token).join(' ');

  useEffect(() => {
    let cancelled = false;
    for (const token of wanted ? wanted.split(' ') : []) {
      getSubmissionStatus(token, locale)
        .then((status) => {
          if (!cancelled) setDetails((known) => new Map(known).set(token, matterDetail(status)));
        })
        // The card keeps its general text.
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [wanted, locale]);

  return details;
}
