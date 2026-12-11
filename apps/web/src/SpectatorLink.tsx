import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

export const endpoint = (import.meta.env.VITE_API_BASE_URL ?? '') + '/api/live/knights';

export function LiveLink() {
  const [id, setId] = useState<string | null>(null);
  const { i18n } = useTranslation();
  useEffect(() => {
    const abort = new AbortController();
    async function check() {
      if (document.hidden) return;
      try {
        const res = await fetch(endpoint, { signal: abort.signal, cache: 'no-store' });
        setId(res.ok ? (await res.json()).id : null);
      } catch {
        setId(null);
      }
    }
    void check();
    const timer = setInterval(() => void check(), 30000);
    document.addEventListener('visibilitychange', check);
    return () => {
      abort.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return id ? (
    <a className="secondary-btn" href={'/watch/knights/' + encodeURIComponent(id)}>
      {i18n.language.startsWith('pl') ? 'Oglądaj na żywo' : 'Watch live'}
    </a>
  ) : null;
}
