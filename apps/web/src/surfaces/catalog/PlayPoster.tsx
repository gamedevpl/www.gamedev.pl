import { useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CatalogEntry } from '../../catalog.js';
import { playPath } from '../../core/router.js';
import { useInView } from '../../useInView.js';
import { recordPlayShelf, type PlayVia } from '../../visitTelemetry.js';
import './play-poster.css';

type Props = {
  className: string;
  entry: CatalogEntry;
  via: PlayVia;
  onPlay: (entry: CatalogEntry, via: PlayVia) => void;
  children?: ReactNode;
};

export function PlayPoster({ className, entry, via, onPlay, children }: Props) {
  const { t } = useTranslation();
  const { ref, inView } = useInView<HTMLAnchorElement>({ rootMargin: '0px', once: false });
  useEffect(() => {
    if (!inView) return;
    const seen = () => {
      if (document.visibilityState === 'visible') recordPlayShelf(via);
    };
    if (document.visibilityState === 'visible') return seen();
    document.addEventListener('visibilitychange', seen, { once: true });
    return () => document.removeEventListener('visibilitychange', seen);
  }, [inView, via]);
  const label = `${t('catalog.play')} — ${entry.title}`;
  return (
    <a
      ref={ref}
      className={className}
      href={`${playPath(entry.slug)}?via=${via}`}
      aria-label={label}
      title={label}
      onClick={(event) => {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          event.shiftKey
        )
          return;
        event.preventDefault();
        onPlay(entry, via);
      }}
    >
      {children}
    </a>
  );
}
