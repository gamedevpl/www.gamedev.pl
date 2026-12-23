import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ProposalReviewCard } from './ProposalReviewCard.js';
import { loadPendingReviews, noteReviewChanged } from '../../pendingReviews.js';
import { platformProposals, type Proposal } from '../../proposalsApi.js';

/**
 * The reviewer's queue — proposals waiting on a decision. One component, two seats, chosen by `scope`: a creator's own games or the platform's.
 * On the platform seat accepting means "noted", no PR. Decided proposals stay listed.
 */
export function ProposalReviewPanel(props: {
  scope: 'mine' | 'platform';
  /** Filters to one game, for the Studio thread where a card belongs to its game. */
  slug?: string;
  onPlay?: (proposal: Proposal) => void;
}) {
  const { t } = useTranslation();
  const [proposals, setProposals] = useState<Proposal[] | null>(null);

  const load = useCallback(() => {
    const fetcher = props.scope === 'platform' ? platformProposals : loadPendingReviews;
    fetcher()
      .then((all) => setProposals(props.slug ? all.filter((one) => one.targetSlug === props.slug) : all))
      // An operator without admin rights gets a 404 here, which is the intended answer —
      // the queue does not confirm its own existence. Empty is the honest rendering.
      .catch(() => setProposals([]));
  }, [props.scope, props.slug]);

  useEffect(load, [load]);

  const replace = useCallback((updated: Proposal) => {
    noteReviewChanged(updated);
    setProposals((current) => (current ? current.map((one) => (one.id === updated.id ? updated : one)) : current));
  }, []);

  if (proposals === null) return null;
  if (proposals.length === 0) {
    // Silent inside a Studio thread; the standalone queue says so.
    return props.slug ? null : <p className="proposals-empty">{t('reviews.empty')}</p>;
  }

  return (
    <section className="proposal-review-list" aria-label={t('reviews.navTitle')}>
      {proposals.map((proposal) => (
        <ProposalReviewCard
          key={proposal.id}
          proposal={proposal}
          scope={props.scope}
          onChanged={replace}
          onPlay={props.onPlay}
        />
      ))}
    </section>
  );
}
