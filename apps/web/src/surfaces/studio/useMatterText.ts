import { useTranslation } from 'react-i18next';
import { usePendingReviews } from '../../pendingReviews.js';
import type { StudioMatter } from './studioHomeMatters.js';
import type { MatterDetail } from './useMatterDetails.js';

export function useMatterText() {
  const { t } = useTranslation();
  const pendingReviews = usePendingReviews();
  return (matter: StudioMatter, detail?: MatterDetail) => {
    const count = (matter.game.slug && pendingReviews.get(matter.game.slug)) || 1;
    return {
      text:
        (matter.kind === 'asks' && detail?.question) ||
        (matter.kind === 'ready_to_submit' && detail?.summary) ||
        t(`studioUi.start.text.${matter.kind}`, { count }),
      action:
        matter.kind === 'ready_to_submit' && detail?.number
          ? t('studioUi.playVersion', { number: detail.number })
          : t(`studioUi.start.action.${matter.kind}`),
    };
  };
}
