import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { BuildMediaItem, PriorRoundHistory } from '../../submissionApi.js';
import { studioThreadContentScrollTop, studioThreadNearContentEnd } from './studioThreadScroll.js';
import { StudioPriorRounds } from './StudioPriorRounds.js';
import { BuildHeartbeat } from './BuildHeartbeat.js';
import { PRESENCE_THOUGHT_MS } from './presenceThought.js';
import type { ProposalHandlers } from './ProposalCard.js';
import { ShotLightbox } from './ShotLightbox.js';
import type { ActivityEntry } from './buildActivityFeed.js';
import { foldThread } from './threadFold.js';
import { ThreadTurn } from './ThreadTurn.js';

export type ThreadWorkingState = {
  // Coarse phase — "Writing code" / "Starting agent".
  label: string;
  // Fresh ambient presence thought, when one is flashing.
  thoughtLabel: string | null;
  thoughtKey: string | null;
  thoughtAt: number | null;
  heartbeatAt: number | null;
};

// Agent turns are prose; the creator's turns are quiet bubbles.
export function ThreadStream({
  token,
  entries,
  emptyLabel,
  priorRounds,
  priorSlug,
  after,
  working = null,
  stickNonce = 0,
  proposals,
  dreaming = null,
  dreamsOfferSlug,
}: {
  token: string;
  entries: ActivityEntry[];
  emptyLabel: string;
  // Superseded jobs on this game — collapsed above the live turns.
  priorRounds?: PriorRoundHistory[];
  priorSlug?: string;
  // Renders after the turns — tall surfaces (connect card) belong here.
  after?: ReactNode;
  // Live agent work; the last transcript row, cleared once inactive.
  working?: ThreadWorkingState | null;
  // Bump when `after`/`working` appears, for a stuck-to-bottom reader.
  stickNonce?: number;
  // Concept proposals on studio turns; absent renders them as plain text.
  proposals?: ProposalHandlers;
  // A concept proposal is being drawn; the card replaces this line.
  dreaming?: string | null;
  // The game a sketches offer is about; absent leaves plain text.
  dreamsOfferSlug?: string;
}) {
  const { t } = useTranslation();
  const [zoomed, setZoomed] = useState<BuildMediaItem | null>(null);
  const [broken, setBroken] = useState<string[]>([]);
  const [, setThoughtTick] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  // A muted row is one line; the card is the height landing.
  const showsProposalCard = Boolean(proposals) && !proposals?.muted;

  const onScroll = () => {
    const pane = scrollRef.current;
    if (!pane) return;
    // Content end, not the runway pad.
    stickToBottomRef.current = studioThreadNearContentEnd(pane);
  };

  useEffect(() => {
    const pane = scrollRef.current;
    if (!pane || !stickToBottomRef.current) return;
    // Do not scroll into the Claude/Cursor runway.
    pane.scrollTop = studioThreadContentScrollTop(pane);
  }, [entries.length, stickNonce, showsProposalCard, working?.label, working?.thoughtLabel, dreaming]);

  // One timeout at expiry — no poll needed.
  useEffect(() => {
    if (!working?.thoughtAt || !working.thoughtLabel) return;
    const remaining = working.thoughtAt + PRESENCE_THOUGHT_MS - Date.now();
    if (remaining <= 0) {
      setThoughtTick((n) => n + 1);
      return;
    }
    const id = window.setTimeout(() => setThoughtTick((n) => n + 1), remaining);
    return () => window.clearTimeout(id);
  }, [working?.thoughtAt, working?.thoughtLabel]);

  const thoughtFresh =
    working?.thoughtAt != null &&
    working.thoughtLabel != null &&
    working.thoughtLabel.length > 0 &&
    Date.now() - working.thoughtAt <= PRESENCE_THOUGHT_MS;
  const workingHeadline = thoughtFresh && working?.thoughtLabel ? working.thoughtLabel : working?.label;

  const fold = foldThread(entries, Boolean(working));
  const renderTurn = (entry: ActivityEntry, index: number) => (
    <ThreadTurn
      key={`${entry.kind}-${entry.at}-${index}`}
      token={token}
      entry={entry}
      broken={broken}
      onBroken={(ref) => setBroken((refs) => (refs.includes(ref) ? refs : [...refs, ref]))}
      onZoom={setZoomed}
      proposals={proposals}
      dreamsOfferSlug={dreamsOfferSlug}
    />
  );

  return (
    <div className="studio-thread-scroll" ref={scrollRef} onScroll={onScroll}>
      <div className="studio-thread-scroll-body">
        {priorSlug && priorRounds && priorRounds.length > 0 ? (
          <StudioPriorRounds token={token} slug={priorSlug} rounds={priorRounds} />
        ) : null}
        {entries.length === 0 && !working ? <p className="studio-thread-empty">{emptyLabel}</p> : null}
        <ol className="studio-thread-turns">
          {fold.earlier.length > 0 ? (
            <li className="studio-thread-fold">
              <details>
                <summary>{t('studioUi.thread.earlier', { count: fold.earlier.length })}</summary>
                <ol className="studio-thread-turns">{fold.earlier.map(renderTurn)}</ol>
              </details>
            </li>
          ) : null}
          {fold.shown.map(renderTurn)}
          {fold.steps.length > 0 ? (
            <li className="studio-thread-fold">
              <details>
                <summary>{t('studioUi.thread.steps')}</summary>
                <ol className="studio-thread-turns">{fold.steps.map(renderTurn)}</ol>
              </details>
            </li>
          ) : null}
          {working && workingHeadline ? (
            <li className={`studio-turn is-working${thoughtFresh ? ' is-thought' : ''}`} aria-live="polite">
              <div
                className="studio-turn-working"
                key={
                  thoughtFresh && working.thoughtKey
                    ? `thought:${working.thoughtKey}:${working.thoughtAt}`
                    : `phase:${working.label}`
                }
              >
                <span className="studio-turn-working-pulse" aria-hidden="true" />
                <span className="studio-turn-working-label">{workingHeadline}</span>
              </div>
              {working.heartbeatAt !== null ? (
                <span className="studio-turn-time">
                  <BuildHeartbeat at={working.heartbeatAt} />
                </span>
              ) : null}
            </li>
          ) : null}
          {dreaming ? (
            <li className="studio-turn is-dreaming" aria-live="polite">
              <div className="studio-turn-working">
                <span className="studio-turn-working-pulse" aria-hidden="true" />
                <span className="studio-turn-working-label">{dreaming}</span>
              </div>
            </li>
          ) : null}
        </ol>
        {after}
      </div>
      <div className="studio-thread-scroll-pad" aria-hidden="true" />
      {zoomed ? <ShotLightbox token={token} item={zoomed} onClose={() => setZoomed(null)} /> : null}
    </div>
  );
}
