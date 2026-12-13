import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext.js';
import { BREACH_GEOMETRIES, type BreachSpot } from './bawidevBreachShapes.js';
import { playPath } from './core/router.js';
import builderHop from './assets/bawidev/builder-hop.png';
import builderIdle from './assets/bawidev/builder-idle.png';
import eggPeek from './assets/bawidev/egg-peek.png';
import eggWobble from './assets/bawidev/egg-wobble.png';
import elderHop from './assets/bawidev/elder-hop.png';
import elderIdle from './assets/bawidev/elder-idle.png';
import founderHop from './assets/bawidev/founder-hop.png';
import founderIdle from './assets/bawidev/founder-idle.png';
import gathererHop from './assets/bawidev/gatherer-hop.png';
import gathererIdle from './assets/bawidev/gatherer-idle.png';
import mysticHop from './assets/bawidev/mystic-hop.png';
import mysticIdle from './assets/bawidev/mystic-idle.png';
import riftCottage from './assets/bawidev/rift-cottage.png';
import riftMeadow from './assets/bawidev/rift-meadow.png';
import riftRiver from './assets/bawidev/rift-river.png';
import './BawidevBreach.css';

export type { BreachSpot } from './bawidevBreachShapes.js';
export type BreachCharacterId = 'founder' | 'gatherer' | 'builder' | 'elder' | 'mystic' | 'egg';

type CharacterSprite = {
  readonly id: BreachCharacterId;
  readonly idle: string;
  readonly active: string;
};

const WIDE_VIEWPORT_PX = 1160;
const HERO_SCROLLED_PX = 120;
const WIDE_HERO_SPOTS: readonly BreachSpot[] = ['hero-left', 'hero-right'];
const WIDE_SCROLLED_SPOTS: readonly BreachSpot[] = ['bottom-left', 'edge-left', 'edge-right'];
const COMPACT_SPOTS: readonly BreachSpot[] = ['bottom-left', 'edge-left', 'edge-right'];
const RIFT_SCENES: readonly string[] = [riftCottage, riftRiver, riftMeadow];

const CHARACTERS: readonly CharacterSprite[] = [
  { id: 'founder', idle: founderIdle, active: founderHop },
  { id: 'builder', idle: builderIdle, active: builderHop },
  { id: 'gatherer', idle: gathererIdle, active: gathererHop },
  { id: 'elder', idle: elderIdle, active: elderHop },
  { id: 'mystic', idle: mysticIdle, active: mysticHop },
  { id: 'egg', idle: eggPeek, active: eggWobble },
];

const WHISPER_KEYS = ['bawidevBreach.whisperSignal', 'bawidevBreach.whisperPeek', 'bawidevBreach.whisperHere'] as const;
const BOTTOM_BARS_SELECTOR = '.install-prompt, .app-update';

type BawidevBreachProps = {
  slug?: string;
  paused?: boolean;
  onOpen: (path: string) => void;
  initialDelayMs?: number;
  initialSpot?: BreachSpot;
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function hasBottomBar(): boolean {
  return typeof document !== 'undefined' && document.querySelector(BOTTOM_BARS_SELECTOR) !== null;
}

function isWideViewport(): boolean {
  return typeof window === 'undefined' || window.innerWidth >= WIDE_VIEWPORT_PX;
}

function isHeroInView(): boolean {
  return typeof window === 'undefined' || window.scrollY < HERO_SCROLLED_PX;
}

function pickNextSpot(previous: BreachSpot | null, preferred?: BreachSpot): BreachSpot {
  const base = isWideViewport() ? (isHeroInView() ? WIDE_HERO_SPOTS : WIDE_SCROLLED_SPOTS) : COMPACT_SPOTS;
  const allowed = hasBottomBar() ? base.filter((spot) => spot !== 'bottom-left') : base;
  const safePool = allowed.length > 0 ? allowed : (['edge-left', 'edge-right'] as const);
  if (preferred && !(preferred === 'bottom-left' && hasBottomBar())) {
    return preferred;
  }
  const withoutPrev = previous ? safePool.filter((spot) => spot !== previous) : safePool;
  const list = withoutPrev.length > 0 ? withoutPrev : safePool;
  return list[Math.floor(Math.random() * list.length)] ?? safePool[0]!;
}

function pickNextCharacter(previous: BreachCharacterId | null): CharacterSprite {
  const pool = previous ? CHARACTERS.filter((c) => c.id !== previous) : CHARACTERS;
  const list = pool.length > 0 ? pool : CHARACTERS;
  return list[Math.floor(Math.random() * list.length)] ?? CHARACTERS[0]!;
}

function pickNextScene(previous: number): number {
  const next = Math.floor(Math.random() * RIFT_SCENES.length);
  return next === previous ? (next + 1) % RIFT_SCENES.length : next;
}

function randomBetween(min: number, max: number): number {
  return Math.round(min + Math.random() * (max - min));
}

// Pixel-breach rift tearing through the home backdrop into Bawidev.
export function BawidevBreach({
  slug,
  paused = false,
  onOpen,
  initialDelayMs = 2200,
  initialSpot,
}: BawidevBreachProps) {
  const { t } = useTranslation();
  const { splashGameSlug } = useAuth();
  const activeSlug = slug ?? splashGameSlug;
  const maskId = `bawidev-breach-shadow-${useId().replace(/:/g, '')}`;

  const [spot, setSpot] = useState<BreachSpot>(() => initialSpot ?? (isWideViewport() ? 'hero-left' : 'bottom-left'));
  const [character, setCharacter] = useState<CharacterSprite>(() => CHARACTERS[0]!);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [visible, setVisible] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [typingBusy, setTypingBusy] = useState(false);
  const [tabHidden, setTabHidden] = useState(
    () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
  );
  const [visitIndex, setVisitIndex] = useState(0);

  const triggerRef = useRef<HTMLAnchorElement | null>(null);
  const lastSpotRef = useRef<BreachSpot | null>(null);
  const lastCharRef = useRef<BreachCharacterId | null>(null);
  const lastSceneRef = useRef(0);
  const hasShownOnceRef = useRef(false);
  const suppressed = paused || typingBusy || tabHidden;

  // Seal the breach immediately whenever the visitor interacts with an input.
  useEffect(() => {
    let resumeTimer: number | null = null;
    const clearResume = () => {
      if (resumeTimer !== null) {
        window.clearTimeout(resumeTimer);
        resumeTimer = null;
      }
    };
    const markBusy = (event: Event) => {
      if (!isEditableElement(event.target)) return;
      clearResume();
      setTypingBusy(true);
    };
    const handleFocusOut = (event: FocusEvent) => {
      if (!isEditableElement(event.target)) return;
      if (isEditableElement(event.relatedTarget)) return;
      clearResume();
      resumeTimer = window.setTimeout(() => setTypingBusy(false), 5000);
    };
    const handleVisibility = () => {
      setTabHidden(document.visibilityState === 'hidden');
    };
    document.addEventListener('input', markBusy, true);
    document.addEventListener('pointerdown', markBusy, true);
    document.addEventListener('keydown', markBusy, true);
    document.addEventListener('focusout', handleFocusOut, true);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearResume();
      document.removeEventListener('input', markBusy, true);
      document.removeEventListener('pointerdown', markBusy, true);
      document.removeEventListener('keydown', markBusy, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (suppressed && visible) {
      setVisible(false);
      setEngaged(false);
    }
  }, [suppressed, visible]);

  // Tear open periodically in fresh locations; stay open while hovered or focused.
  useEffect(() => {
    if (!activeSlug || suppressed) return;
    if (!visible) {
      const delay = hasShownOnceRef.current ? randomBetween(12000, 20000) : initialDelayMs;
      const timer = window.setTimeout(() => {
        const nextSpot = pickNextSpot(lastSpotRef.current, hasShownOnceRef.current ? undefined : initialSpot);
        const nextChar = pickNextCharacter(lastCharRef.current);
        const nextScene = pickNextScene(lastSceneRef.current);
        lastSpotRef.current = nextSpot;
        lastCharRef.current = nextChar.id;
        lastSceneRef.current = nextScene;
        hasShownOnceRef.current = true;
        setSpot(nextSpot);
        setCharacter(nextChar);
        setSceneIndex(nextScene);
        setVisitIndex((n) => n + 1);
        setVisible(true);
      }, delay);
      return () => window.clearTimeout(timer);
    }
    if (engaged) return;
    const hideAfter = randomBetween(14000, 19000);
    const timer = window.setTimeout(() => {
      setVisible(false);
    }, hideAfter);
    return () => window.clearTimeout(timer);
  }, [activeSlug, suppressed, visible, engaged, initialDelayMs, initialSpot]);

  if (!activeSlug) return null;

  const href = playPath(activeSlug);
  const geometry = BREACH_GEOMETRIES[spot];
  const sceneSrc = RIFT_SCENES[sceneIndex] ?? riftCottage;
  const whisperKey = WHISPER_KEYS[visitIndex % WHISPER_KEYS.length] ?? WHISPER_KEYS[0];
  const whisperText = t(whisperKey);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen(href);
  };

  const handleMouseMove = (event: MouseEvent<HTMLAnchorElement>) => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
    const py = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    el.style.setProperty('--breach-px', px.toFixed(3));
    el.style.setProperty('--breach-py', py.toFixed(3));
  };

  const resetParallax = () => {
    const el = triggerRef.current;
    if (!el) return;
    el.style.setProperty('--breach-px', '0');
    el.style.setProperty('--breach-py', '0');
  };

  const classes = [
    'bawidev-breach',
    `bawidev-breach--${spot}`,
    visible ? 'bawidev-breach--visible' : '',
    engaged ? 'bawidev-breach--engaged' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} aria-hidden={!visible || undefined}>
      <a
        ref={triggerRef}
        href={href}
        className="bawidev-breach__trigger"
        tabIndex={visible ? 0 : -1}
        aria-label={t('bawidevBreach.aria', { whisper: whisperText })}
        onClick={handleClick}
        onMouseEnter={() => setEngaged(true)}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => {
          setEngaged(false);
          resetParallax();
        }}
        onFocus={() => setEngaged(true)}
        onBlur={() => {
          setEngaged(false);
          resetParallax();
        }}
      >
        <span
          className="bawidev-breach__portal"
          style={{ width: `${geometry.width}px`, height: `${geometry.height}px` }}
          aria-hidden="true"
        >
          <span className="bawidev-breach__window" style={{ clipPath: geometry.cssClipPath }}>
            <img className="bawidev-breach__scene" src={sceneSrc} alt="" draggable={false} />
            <span className="bawidev-breach__actor">
              <span className="bawidev-breach__ground-shadow" />
              <img
                className="bawidev-breach__sprite"
                src={engaged ? character.active : character.idle}
                width={58}
                height={58}
                alt=""
                draggable={false}
              />
            </span>
            <span className="bawidev-breach__mote bawidev-breach__mote--a" />
            <span className="bawidev-breach__mote bawidev-breach__mote--b" />
            <span className="bawidev-breach__scanlines" />
          </span>

          <svg
            className="bawidev-breach__frame"
            viewBox={`0 0 ${geometry.width} ${geometry.height}`}
            width={geometry.width}
            height={geometry.height}
            shapeRendering="crispEdges"
          >
            <defs>
              <mask id={maskId}>
                <path d={geometry.svgPath} fill="#ffffff" />
                <path
                  d={geometry.svgPath}
                  fill="#000000"
                  transform={`translate(${geometry.shadowDx} ${geometry.shadowDy})`}
                />
              </mask>
            </defs>
            <path d={geometry.svgPath} fill="rgba(5, 9, 13, 0.72)" mask={`url(#${maskId})`} />
            <path d={geometry.rimPath} fill="none" stroke="#060b0f" strokeWidth="2" />
            {geometry.fracture.map((shard, index) => (
              <rect
                key={`f-${index}`}
                className="bawidev-breach__fracture"
                x={shard.x}
                y={shard.y}
                width={shard.w}
                height={shard.h}
                fill={shard.fill}
              />
            ))}
            {geometry.debris.map((shard, index) => (
              <rect
                key={`d-${index}`}
                className={`bawidev-breach__debris bawidev-breach__debris--p${shard.pulse ?? 1}`}
                x={shard.x}
                y={shard.y}
                width={shard.w}
                height={shard.h}
                fill={shard.fill}
              />
            ))}
          </svg>
        </span>

        <span className="bawidev-breach__tag" aria-hidden="true">
          <span className="bawidev-breach__bang">!</span>
          <span className="bawidev-breach__whisper">{whisperText}</span>
        </span>
      </a>
    </div>
  );
}
