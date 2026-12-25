import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelIcon } from './PixelIcon.js';
import './connect-film.css';

// Outside /assets/: the service worker treats aborted asset loads as rot.
const FILM = '/media/connect/workspace-v1.mp4';
const POSTER = '/media/connect/workspace-v1.webp';
const DURATION = 17.53;

// Chapter starts, in seconds.
const CHAPTERS = [
  { id: 'run', at: 0 },
  { id: 'ask', at: 4.75 },
  { id: 'play', at: 10.65 },
] as const;

function chapterAt(time: number): number {
  return CHAPTERS.reduce((found, chapter, index) => (time >= chapter.at ? index : found), 0);
}

export function ConnectFilm() {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const bars = useRef<Array<HTMLSpanElement | null>>([]);
  const stopped = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [active, setActive] = useState(0);

  const play = () => void video.current?.play()?.catch(() => undefined);

  // Plays only while on screen, and never by itself under reduced motion.
  useEffect(() => {
    const element = video.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    stopped.current = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) element.pause();
        else if (!stopped.current) void element.play()?.catch(() => undefined);
      },
      { threshold: 0.25 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function tick() {
      const time = video.current?.currentTime ?? 0;
      setActive(chapterAt(time));
      CHAPTERS.forEach(({ at }, index) => {
        const end = CHAPTERS[index + 1]?.at ?? DURATION;
        const part = Math.min(1, Math.max(0, (time - at) / (end - at)));
        const bar = bars.current[index];
        if (bar) bar.style.transform = `scaleX(${part})`;
      });
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const toggle = () => {
    stopped.current = playing;
    if (playing) video.current?.pause();
    else play();
  };

  const seek = (index: number) => {
    if (!video.current) return;
    video.current.currentTime = CHAPTERS[index]!.at;
    setActive(index);
    stopped.current = false;
    play();
  };

  return (
    <figure className="connect-film">
      <div className="connect-film-frame">
        <video
          ref={video}
          src={FILM}
          poster={POSTER}
          width={1280}
          height={720}
          muted
          loop
          playsInline
          preload="metadata"
          aria-label={t('connectAgents.film.alt')}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
        <button
          type="button"
          className={`connect-film-toggle${playing ? '' : ' is-paused'}`}
          onClick={toggle}
          aria-label={t(playing ? 'connectAgents.film.pause' : 'connectAgents.film.play')}
        >
          <PixelIcon name={playing ? 'pause' : 'play'} size={playing ? 14 : 24} />
        </button>
      </div>
      <ol className="connect-chapters">
        {CHAPTERS.map(({ id }, index) => (
          <li key={id}>
            <button
              type="button"
              className="connect-chapter"
              aria-current={active === index ? 'step' : undefined}
              onClick={() => seek(index)}
            >
              <span className="connect-chapter-track" aria-hidden="true">
                <span
                  ref={(node) => {
                    bars.current[index] = node;
                  }}
                />
              </span>
              <strong>{t(`connectAgents.film.${id}Title`)}</strong>
              <span className="connect-chapter-text">{t(`connectAgents.film.${id}Text`)}</span>
            </button>
          </li>
        ))}
      </ol>
      <figcaption className="connect-note">{t('connectAgents.film.note')}</figcaption>
    </figure>
  );
}
