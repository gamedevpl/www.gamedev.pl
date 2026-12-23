import type { Firestore } from '@google-cloud/firestore';
import { filterLandingSignals, type LandingView, type ReplayFilter } from './landing-replay.js';
import {
  LANDING_SIGNALS,
  type LandingCampaign,
  type LandingReport,
  type LandingSignal,
  type LandingTags,
  type LandingTotals,
} from '@gamedevpl/contract';

const CAMPAIGN_SIGNALS = ['views', 'visits', 'plays', 'stores'] as const;

interface Daily {
  totals: LandingTotals;
  campaigns: LandingCampaign[];
  recent?: ReplayFilter;
}
function empty(): Daily {
  return {
    totals: {
      views: 0,
      visits: 0,
      plays: 0,
      stores: 0,
      notify: 0,
      scroll25: 0,
      scroll50: 0,
      scroll75: 0,
      scroll90: 0,
      scroll100: 0,
    },
    campaigns: [],
  };
}

const campaignKey = (row: LandingCampaign | LandingTags) =>
  JSON.stringify([row.utmSource, row.utmMedium, row.utmCampaign, 'other' in row && row.other]);

function group(rows: LandingCampaign[], tags: LandingTags, limit: number, other = false) {
  const key = campaignKey(tags);
  const known = other ? rows.find((row) => row.other) : rows.find((row) => campaignKey(row) === key);
  if (known) return known;
  const tagged = tags.utmSource || tags.utmMedium || tags.utmCampaign;
  if (other || (tagged && rows.length >= limit)) {
    const rest = rows.find((row) => row.other);
    if (rest) return rest;
    const merged = { other: true, views: 0, visits: 0, plays: 0, stores: 0 };
    rows.push(merged);
    return merged;
  }
  const created = { ...tags, views: 0, visits: 0, plays: 0, stores: 0 };
  rows.push(created);
  return created;
}

function apply(data: Daily, tags: LandingTags | null, signals: LandingSignal[]) {
  for (const key of signals) data.totals[key]++;
  if (CAMPAIGN_SIGNALS.some((key) => signals.includes(key))) {
    const row = group(data.campaigns, tags ?? {}, 34, tags === null);
    for (const key of CAMPAIGN_SIGNALS) if (signals.includes(key)) row[key] = (row[key] ?? 0) + 1;
  }
  return data;
}

export class LandingStatsStore {
  private days = new Map<string, Daily>();
  constructor(private readonly db?: Firestore) {}
  private approved = new Map<string, LandingTags[]>();
  async campaigns(slug: string): Promise<LandingTags[]> {
    if (!this.db) return this.approved.get(slug) ?? [];
    return (await this.db.collection('landingCampaigns').doc(slug).get()).data()?.items ?? [];
  }
  async configure(slug: string, action: 'add' | 'remove', tags: LandingTags): Promise<LandingTags[] | null> {
    const update = (items: LandingTags[]) => {
      const match = (row: LandingTags) => campaignKey(row) === campaignKey(tags);
      if (action === 'remove') return items.filter((item) => !match(item));
      if (items.some(match)) return items;
      return items.length >= 32 ? null : [...items, tags];
    };
    if (!this.db) {
      const items = update(this.approved.get(slug) ?? []);
      if (items) this.approved.set(slug, items);
      return items;
    }
    const ref = this.db.collection('landingCampaigns').doc(slug);
    return this.db.runTransaction(async (tx) => {
      const items = update((await tx.get(ref)).data()?.items ?? []);
      if (items) tx.set(ref, { items });
      return items;
    });
  }
  async record(slug: string, view: LandingView, input: LandingTags | null, signals: LandingSignal[]) {
    const day = new Date(view.issued).toISOString().slice(0, 10);
    // Only copy labels from this game's owner-maintained list.
    let tags: LandingTags | null = null;
    if (input && !input.utmSource && !input.utmMedium && !input.utmCampaign) tags = {};
    else if (input) {
      const key = campaignKey(input);
      tags = (await this.campaigns(slug)).find((candidate) => campaignKey(candidate) === key) ?? null;
    }
    const key = slug + '.' + day;
    const update = (data: Daily) => {
      const recent = data.recent ?? {};
      const fresh = filterLandingSignals(recent, view, tags ? campaignKey(tags) : 'other', signals);
      if (fresh.length) {
        data.recent = recent;
        apply(data, tags, fresh);
      }
      return fresh.length;
    };
    if (!this.db) {
      const data = this.days.get(key) ?? empty();
      const count = update(data);
      if (count) this.days.set(key, data);
      return count;
    }
    const ref = this.db.collection('landingDaily').doc(key);
    return this.db.runTransaction(async (tx) => {
      const data = ((await tx.get(ref)).data() as Daily | undefined) ?? empty();
      const count = update(data);
      if (count) tx.set(ref, data);
      return count;
    });
  }
  async report(slug: string, days: 1 | 7 | 30, now: number): Promise<LandingReport> {
    const dates = Array.from({ length: days }, (_, i) =>
      new Date(now - (days - 1 - i) * 86400000).toISOString().slice(0, 10),
    );
    const keys = dates.map((day) => slug + '.' + day);
    const db = this.db;
    const records = db
      ? (await db.getAll(...keys.map((k) => db.collection('landingDaily').doc(k)))).map(
          (s) => s.data() as Daily | undefined,
        )
      : keys.map((k) => this.days.get(k));
    const report: LandingReport = { ...empty(), daily: [] };
    const byCampaign = new Map<string, LandingCampaign>();
    for (const [i, day] of dates.entries()) {
      const data = records[i] ?? empty();
      const { views, visits } = data.totals;
      report.daily.push({ day, views, visits });
      for (const field of LANDING_SIGNALS) report.totals[field] += data.totals[field];
      for (const row of data.campaigns) {
        const id = campaignKey(row);
        const total = byCampaign.get(id) ?? { ...row, views: 0, visits: 0, plays: 0, stores: 0 };
        for (const key of CAMPAIGN_SIGNALS) total[key] = (total[key] ?? 0) + (row[key] ?? 0);
        byCampaign.set(id, total);
      }
    }
    const sorted = [...byCampaign.values()].sort((a, b) => b.views - a.views);
    for (const row of sorted) {
      const combined = group(report.campaigns, row, 12, row.other);
      for (const key of CAMPAIGN_SIGNALS) combined[key] = (combined[key] ?? 0) + (row[key] ?? 0);
    }
    return report;
  }
}
