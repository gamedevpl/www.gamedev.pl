import './Spectator.css';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GameFrame } from './GameFrame.js';
import { isFromGameFrame, postToGameFrame } from './frameMessage.js';

const endpoint = (import.meta.env.VITE_API_BASE_URL ?? '') + '/api/live/knights';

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

export default function Spectator({ id }: { id: string }) {
  const ref = useRef<HTMLIFrameElement | null>(null);
  const [html, setHtml] = useState('');
  const [notice, setNotice] = useState('connecting');
  const { i18n } = useTranslation();
  const pl = i18n.language.startsWith('pl');
  const messages: Record<string, string> = pl
    ? {
        connecting: 'Łączenie z bitwą…',
        paused: 'Przerwa w połączeniu. Wznawiam…',
        ended: 'Oglądanie tej bitwy dobiegło końca.',
        full: 'Wszystkie miejsca są zajęte.',
        budget: 'Wyczerpano limit transferu dla widzów.',
        error: 'Nie udało się połączyć z bitwą.',
      }
    : {
        connecting: 'Joining battle…',
        paused: 'Connection interrupted. Reconnecting…',
        ended: 'This session has ended.',
        full: 'All seats are taken.',
        budget: 'Spectator transfer limit reached.',
        error: 'Could not connect to this battle.',
      };
  useEffect(() => {
    const url = endpoint + '/' + encodeURIComponent(id);
    let stopped = false,
      loaded = false,
      joined = false,
      ever = false,
      attempt = 0;
    let socket: WebSocket | undefined, timer: ReturnType<typeof setTimeout>, watchdog: ReturnType<typeof setTimeout>;
    const abort = new AbortController();
    function stop() {
      stopped = true;
      abort.abort();
      clearTimeout(timer);
      clearTimeout(watchdog);
      socket?.close();
    }
    function finish(reason: string) {
      stop();
      setNotice(reason);
      setHtml('');
    }
    function retry() {
      if (stopped) return;
      clearTimeout(watchdog);
      if (++attempt > 15) return finish('error');
      setNotice('paused');
      timer = setTimeout(() => void connect(), Math.min(5000, 500 * attempt) + Math.random() * 600);
    }
    function reset() {
      if (socket) socket.close();
      else retry();
    }
    function received(e: MessageEvent) {
      if (stopped || !isFromGameFrame(e, ref.current)) return;
      switch (e.data?.type) {
        case 'spectator-ready':
          if (!joined && e.data.format === 'knights-field-v1') {
            joined = true;
            clearTimeout(watchdog);
            void connect();
          }
          break;
        case 'spectator-painted':
          if (socket?.readyState === WebSocket.OPEN && Number.isInteger(e.data.seq)) socket.send('ack:' + e.data.seq);
          ever = true;
          attempt = 0;
          setNotice('');
          break;
        case 'spectator-incompatible':
          return finish('error');
        case 'spectator-resync':
          reset();
          break;
      }
    }
    async function connect() {
      try {
        const response = await fetch(url + (loaded ? '' : '/renderer'), {
          cache: 'no-store',
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10000)]),
        });
        if (stopped) return;
        // A new host waits up to 30s for the old lease, then discovery may cache a miss for 1.5s.
        if (response.status === 404 && (!ever || attempt > 13)) return finish('ended');
        if (response.status === 409) return finish('full');
        if (!response.ok) return retry();
        const data = await response.json();
        if (stopped) return;
        if (data.format !== 'knights-field-v1') return finish('error');
        if (!loaded) {
          loaded = true;
          setHtml(data.html);
          watchdog = setTimeout(() => finish('error'), 15000);
          return;
        }
        const ws = new WebSocket(data.socketUrl);
        socket = ws;
        ws.binaryType = 'arraybuffer';
        watchdog = setTimeout(reset, 10000);
        ws.onopen = () => ws.send(data.ticket);
        ws.onmessage = (e) => {
          if (stopped || socket !== ws) return;
          clearTimeout(watchdog);
          watchdog = setTimeout(reset, 10000);
          if (typeof e.data === 'string') {
            setNotice('paused');
            return;
          }
          if (!postToGameFrame(ref.current, { type: 'spectator-frame', bytes: e.data })) reset();
        };
        ws.onclose = (e) => {
          if (stopped || ws !== socket) return;
          socket = undefined;
          if (['budget', 'full'].includes(e.reason)) return finish(e.reason);
          if (['ended', 'expired', 'disabled'].includes(e.reason)) return finish('ended');
          retry();
        };
      } catch {
        retry();
      }
    }
    window.addEventListener('message', received);
    void connect();
    return () => {
      stop();
      window.removeEventListener('message', received);
    };
  }, [id]);
  return (
    <main className="spectator">
      <header>
        <a href="/">gamedev.pl</a>
        <strong>KNIGHTS</strong>
        <span role="status">
          {messages[notice] ?? (pl ? 'Na żywo · kliknij postać, aby ją śledzić' : 'Live · click a fighter to follow')}
        </span>
        {['error', 'full'].includes(notice) && (
          <button type="button" className="secondary-btn" onClick={() => location.reload()}>
            {pl ? 'Ponów' : 'Retry'}
          </button>
        )}
      </header>
      {html && <GameFrame frameRef={ref} title="KNIGHTS" html={html} />}
    </main>
  );
}
