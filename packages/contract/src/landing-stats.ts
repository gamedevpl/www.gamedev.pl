export const LANDING_DEPTHS = [25, 50, 75, 90, 100] as const;
export type LandingDepth = (typeof LANDING_DEPTHS)[number];
export const LANDING_SIGNALS = [
  'views',
  'visits',
  'plays',
  'stores',
  'notify',
  'scroll25',
  'scroll50',
  'scroll75',
  'scroll90',
  'scroll100',
] as const;
export type LandingSignal = (typeof LANDING_SIGNALS)[number];
export type LandingTotals = Record<LandingSignal, number>;
export interface LandingTags {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
}

export const LANDING_TAG = /^[a-z][a-z0-9_-]{0,39}$/;
export function gameEntryTags(tags: {
  utmSource?: string | undefined;
  utmMedium?: string | undefined;
  utmCampaign?: string | undefined;
}): LandingTags {
  const sources = [
    'x',
    'twitter',
    'instagram',
    'facebook',
    'youtube',
    'tiktok',
    'linkedin',
    'reddit',
    'embed',
    'js13k',
    'discord',
    'newsletter',
    'hn',
    'google',
  ];
  const media = ['social', 'email', 'post', 'link', 'paid', 'cpc', 'organic', 'iframe', 'embed', 'video'];
  const { utmSource, utmMedium, utmCampaign } = tags;
  if (!utmSource && !utmMedium && !utmCampaign) return {};
  return {
    utmSource: sources.find((x) => x === utmSource) ?? 'other',
    ...(utmMedium ? { utmMedium: media.find((x) => x === utmMedium) ?? 'other' } : {}),
  };
}
export type LandingCampaign = LandingTags & {
  views: number;
  visits: number;
  plays: number;
  // Absent on days before the split.
  stores?: number;
  other?: boolean;
};
export interface LandingReport {
  totals: LandingTotals;
  daily: { day: string; views: number; visits: number }[];
  campaigns: LandingCampaign[];
}
