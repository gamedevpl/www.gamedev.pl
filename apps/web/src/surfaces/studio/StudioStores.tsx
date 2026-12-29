import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  releaseMarkets,
  RELEASE_STORES,
  storeProductUrl,
  type GameLandingStatus,
  type ListingMode,
  type ReleaseStore,
  type StoreListing,
} from '@gamedevpl/contract';
import { fetchLandingStatus } from '../../landingMessage.js';
import './studio-stores.css';

type Props = { slug: string; status: GameLandingStatus; onChange: (status: GameLandingStatus) => void };
const modes: ListingMode[] = ['hidden', 'upcoming', 'available'];
const examples: Record<ReleaseStore, string> = {
  appStore: 'https://apps.apple.com/app/id12345678',
  googlePlay: 'https://play.google.com/store/apps/details?id=com.example.game',
  tiktok: 'https://www.tiktok.com/minis/mgexample',
  epic: 'https://store.epicgames.com/p/game',
  steam: 'https://store.steampowered.com/app/1234/',
};

export function StudioStores({ slug, status, onChange }: Props) {
  const { t } = useTranslation();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const reload = async () => {
    setLoading(true);
    try {
      onChange(await fetchLandingStatus(slug));
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="studio-stores">
      <div className="studio-stores-title">
        <strong>{t('listing.heading')}</strong>
        <button type="button" disabled={loading} onClick={() => void reload()}>
          {t('listing.refresh')}
        </button>
      </div>
      {error ? <p role="alert">{t('listing.error')}</p> : null}
      <p>{status.canManageStores ? t('listing.hint') : t('listing.access')}</p>
      <div className="studio-store-list">
        <div className="studio-store-caption">{t('release.counts')}</div>
        {releaseMarkets.map((market) => {
          const listing = status.listings?.[market];
          if (!listing) return null;
          const count = status.releaseCounts?.[market] ?? 0;
          return (
            <details key={market} name={'store-' + slug} className="studio-store">
              <summary>
                <span>
                  {RELEASE_STORES[market]}
                  <small data-mode={listing.mode}>
                    {t('listing.' + listing.mode)}
                    {listing.proposal ? ' · ' + t('listing.review') : ''}
                  </small>
                </span>
                <span
                  className="studio-store-count"
                  title={t('release.counts')}
                  aria-label={t('release.counts') + ' ' + count}
                >
                  {count}
                </span>
              </summary>
              <div className="studio-store-body">
                <strong>
                  {t('release.counts')} · {count}
                </strong>
                {listing.url ? (
                  <a href={listing.url} target="_blank" rel="noopener noreferrer">
                    {t('listing.live')} ↗
                  </a>
                ) : null}
                {status.canManageStores && listing.mode !== 'available' ? (
                  <StoreForm
                    key={listing.revision}
                    listing={listing}
                    market={market}
                    count={count}
                    slug={slug}
                    saved={(next) => onChange({ ...status, listings: { ...status.listings, [market]: next } })}
                  />
                ) : null}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}

function StoreForm({
  listing,
  market,
  slug,
  count,
  saved,
}: {
  listing: StoreListing;
  market: ReleaseStore;
  slug: string;
  count: number;
  saved: (next: StoreListing) => void;
}) {
  const { t } = useTranslation();
  const initial = listing.proposal ?? listing;
  const [mode, setMode] = useState<ListingMode>(initial.mode);
  const [url, setUrl] = useState(initial.url ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = mode === 'hidden' ? '' : url.trim();
  const canonical = input ? storeProductUrl(market, input) : null;
  const invalid = !!input && !canonical;
  const changed = mode !== initial.mode || canonical !== initial.url;
  const submit = async () => {
    if (busy || invalid || !changed || (mode === 'available' && !canonical)) return;
    setBusy(true);
    setError('');
    try {
      const base = import.meta.env.VITE_API_BASE_URL ?? '';
      const response = await fetch(base + '/api/games/' + encodeURIComponent(slug) + '/landing/stores', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: market, mode, url: canonical, revision: listing.revision }),
      });
      if (!response.ok) {
        setError(t(response.status === 409 ? 'listing.stale' : 'listing.error'));
        return;
      }
      saved((await response.json()) as StoreListing);
    } catch {
      setError(t('listing.error'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <fieldset disabled={busy}>
        <legend>{RELEASE_STORES[market]}</legend>
        {modes.map((option) => (
          <label key={option}>
            <input
              type="radio"
              name={'display-' + market}
              value={option}
              checked={mode === option}
              disabled={option === 'hidden' && count > 0}
              onChange={() => {
                setMode(option);
                setError('');
              }}
            />
            {t('listing.' + option)}
          </label>
        ))}
      </fieldset>
      {count > 0 ? <p>{t('listing.pending')}</p> : null}
      {mode !== 'hidden' ? (
        <label>
          {t(mode === 'available' ? 'listing.url' : 'listing.optional')}
          <input
            type="url"
            required={mode === 'available'}
            maxLength={512}
            placeholder={examples[market]}
            value={url}
            aria-invalid={invalid}
            disabled={busy}
            onChange={(event) => {
              setUrl(event.target.value);
              setError('');
            }}
          />
        </label>
      ) : null}
      {invalid || error ? <p role="alert">{invalid ? t('listing.invalid') : error}</p> : null}
      {!changed && listing.revision > 0 ? (
        <p role="status">{t(listing.proposal ? 'listing.sent' : 'listing.updated')}</p>
      ) : null}
      <button
        className="primary-btn"
        type="submit"
        disabled={busy || !changed || invalid || (mode === 'available' && !canonical)}
      >
        {t(busy ? 'release.saving' : canonical ? 'listing.submit' : 'listing.save')}
      </button>
    </form>
  );
}
