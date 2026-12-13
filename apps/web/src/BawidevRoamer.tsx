import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext.js';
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
import './BawidevRoamer.css';

export type RoamerPerch = 'prompt-rim' | 'edge-left' | 'edge-right' | 'bottom-left' | 'edge-left-low';
export type RoamerCharacterId = 'founder' | 'gatherer' | 'builder' | 'elder' | 'mystic' | 'egg';

type CharacterSprite = {
  readonly id: RoamerCharacterId;
  readonly idle: string;
  readonly active: string;
};

const ALL_PERCHES: readonly RoamerPerch[] = ['prompt-rim', 'edge-left', 'edge-right', 'bottom-left', 'edge-left-low'];
const CHARACTERS: readonly CharacterSprite[] = [
  { id: 'founder', idle: founderIdle, active: founderHop },
  { id: 'builder', idle: builderIdle, active: builderHop },
  { id: 'gatherer', idle: gathererIdle, active: gathererHop },
  { id: 'elder', idle: elderIdle, active: elderHop },
  { id: 'mystic', idle: mysticIdle, active: mysticHop },
  { id: 'egg', idle: eggPeek, active: eggWobble },
];
const WHISPER_KEYS = ['bawidevRoamer.whisperPeek', 'bawidevRoamer.whisperPssst', 'bawidevRoamer.whisperHere'] as const;
const BOTTOM_BARS_SELECTOR = '.install-prompt, .app-update';

type BawidevRoamerProps = {
  slug?: string;
  paused?: boolean;
  onOpen: (path: string) => void;
  initialDelayMs?: number;
  initialPerch?: RoamerPerch;
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function hasBottomBar(): boolean {
  return typeof document !== 'undefined' && document.querySelector(BOTTOM_BARS_SELECTOR) !== null;
}

function pickNextPerch(previous: RoamerPerch | null, preferred?: RoamerPerch): RoamerPerch {
  const allowed = hasBottomBar() ? ALL_PERCHES.filter((p) => p !== 'bottom-left') : ALL_PERCHES;
  if (preferred && allowed.includes(preferred)) return preferred;
  const pool = previous ? allowed.filter((p) => p !== previous) : allowed;
  const list = pool.length > 0 ? pool : allowed;
  return list[Math.floor(Math.random() * list.length)] ?? 'prompt-rim';
}

function pickNextCharacter(previous: RoamerCharacterId | null, perch: RoamerPerch): CharacterSprite {
  // Cracked egg sits upright best on horizontal ledges.
  const uprightOnly = perch === 'prompt-rim' || perch === 'bottom-left';
  const eligible = uprightOnly ? CHARACTERS : CHARACTERS.filter((c) => c.id !== 'egg');
  const pool = previous ? eligible.filter((c) => c.id !== previous) : eligible;
  const list = pool.length > 0 ? pool : eligible;
  return list[Math.floor(Math.random() * list.length)] ?? CHARACTERS[0]!;
}

function randomBetween(min: number, max: number): number {
  return Math.round(min + Math.random() * (max - min));
}

// Peeking 3D-pixel Bawidev visitor on home inviting players to the valley.
export function BawidevRoamer({
  slug,
  paused = false,
  onOpen,
  initialDelayMs = 2400,
  initialPerch,
}: BawidevRoamerProps) {
  const { t } = useTranslation();
  const { splashGameSlug } = useAuth();
  const activeSlug = slug ?? splashGameSlug;

  const [perch, setPerch] = useState<RoamerPerch>(() => initialPerch ?? 'prompt-rim');
  const [character, setCharacter] = useState<CharacterSprite>(() => CHARACTERS[0]!);
  const [visible, setVisible] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [typingBusy, setTypingBusy] = useState(false);
  const [tabHidden, setTabHidden] = useState(
    () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
  );
  const [visitIndex, setVisitIndex] = useState(0);

  const lastPerchRef = useRef<RoamerPerch | null>(null);
  const lastCharRef = useRef<RoamerCharacterId | null>(null);
  const hasShownOnceRef = useRef(false);
  const suppressed = paused || typingBusy || tabHidden;

  // Duck away when the visitor clicks or types in a field.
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

  // Cycle peek visits and pauses; hold steady while hovered.
  useEffect(() => {
    if (!activeSlug || suppressed) return;
    if (!visible) {
      const delay = hasShownOnceRef.current ? randomBetween(13000, 22000) : initialDelayMs;
      const timer = window.setTimeout(() => {
        const nextPerch = pickNextPerch(lastPerchRef.current, hasShownOnceRef.current ? undefined : initialPerch);
        const nextChar = pickNextCharacter(lastCharRef.current, nextPerch);
        lastPerchRef.current = nextPerch;
        lastCharRef.current = nextChar.id;
        hasShownOnceRef.current = true;
        setPerch(nextPerch);
        setCharacter(nextChar);
        setVisitIndex((n) => n + 1);
        setVisible(true);
      }, delay);
      return () => window.clearTimeout(timer);
    }
    if (engaged) return;
    const hideAfter = randomBetween(13000, 18000);
    const timer = window.setTimeout(() => {
      setVisible(false);
    }, hideAfter);
    return () => window.clearTimeout(timer);
  }, [activeSlug, suppressed, visible, engaged, initialDelayMs, initialPerch]);

  if (!activeSlug) return null;

  const href = playPath(activeSlug);
  const whisperKey = WHISPER_KEYS[visitIndex % WHISPER_KEYS.length] ?? WHISPER_KEYS[0];
  const whisperText = t(whisperKey);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen(href);
  };

  const classes = [
    'bawidev-roamer',
    `bawidev-roamer--${perch}`,
    `bawidev-roamer--char-${character.id}`,
    visible ? 'bawidev-roamer--visible' : '',
    engaged ? 'bawidev-roamer--engaged' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} aria-hidden={!visible || undefined}>
      <a
        href={href}
        className="bawidev-roamer__trigger"
        tabIndex={visible ? 0 : -1}
        aria-label={t('bawidevRoamer.aria', { whisper: whisperText })}
        onClick={handleClick}
        onMouseEnter={() => setEngaged(true)}
        onMouseLeave={() => setEngaged(false)}
        onFocus={() => setEngaged(true)}
        onBlur={() => setEngaged(false)}
      >
        <span className="bawidev-roamer__bubble" aria-hidden="true">
          <span className="bawidev-roamer__bang">!</span>
          <span className="bawidev-roamer__whisper">{whisperText}</span>
        </span>
        <span className="bawidev-roamer__body" aria-hidden="true">
          <img
            className="bawidev-roamer__sprite"
            src={engaged ? character.active : character.idle}
            width={64}
            height={64}
            alt=""
            draggable={false}
          />
        </span>
      </a>
    </div>
  );
}
