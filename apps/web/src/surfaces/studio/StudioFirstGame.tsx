import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { catalogMediaUrl, defaultScreenshotIndex, type CatalogEntry } from '../../catalog.js';
import { StudioIcon, type StudioIconName } from './StudioIcon.js';
import './studio-home.css';
import './studio-first.css';

const EXAMPLES: ReadonlyArray<{ id: string; icon: StudioIconName; hue: number; genre: RegExp }> = [
  { id: 'race', icon: 'flag', hue: 24, genre: /rac/i },
  { id: 'platformer', icon: 'gamepad', hue: 188, genre: /platform/i },
  { id: 'reflex', icon: 'bolt', hue: 130, genre: /arcade|action/i },
  { id: 'adventure', icon: 'globe', hue: 222, genre: /adventure|rpg|puzzle/i },
];

// A real game of that kind shows what the word means.
function posterFor(genre: RegExp, entries: readonly CatalogEntry[] = []): string | undefined {
  const entry = entries.find((item) => genre.test(item.genre) && item.media?.screenshots.length);
  const shots = entry?.media?.screenshots ?? [];
  const file = shots[defaultScreenshotIndex(shots)]?.file;
  return entry && file ? catalogMediaUrl(entry.slug, file, 640) : undefined;
}

// An empty shelf asks one thing: what the game is about.
export function StudioFirstGame({
  catalogEntries,
  onCreate,
  onConnectAgent,
  onPlayOthers,
  invites,
}: {
  catalogEntries?: readonly CatalogEntry[];
  onCreate: (idea: string) => void;
  onConnectAgent: () => void;
  onPlayOthers: () => void;
  invites?: ReactNode;
}) {
  const { t } = useTranslation();
  const inputId = useId();
  const [idea, setIdea] = useState('');
  return (
    <main className="studio-first" data-testid="studio-first-game">
      <header>
        <h1>{t('studioUi.first.title')}</h1>
        <p>{t('studioUi.first.hint')}</p>
      </header>
      {invites}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onCreate(idea.trim());
        }}
      >
        <label className="studio-sr-only" htmlFor={inputId}>
          {t('studioUi.first.label')}
        </label>
        <textarea
          id={inputId}
          rows={3}
          value={idea}
          maxLength={2000}
          placeholder={t('studioUi.first.placeholder')}
          onChange={(event) => setIdea(event.target.value)}
        />
        <button
          type="submit"
          className={`studio-cta${idea.trim() ? ' is-main' : ''}`}
          data-testid="studio-first-create"
          disabled={!idea.trim()}
        >
          {t('studioUi.first.build')}
        </button>
      </form>
      <section>
        <h2>{t('studioUi.first.examples')}</h2>
        <ul>
          {EXAMPLES.map(({ id, icon, hue, genre }) => (
            <li key={id}>
              <button type="button" onClick={() => setIdea(t(`studioUi.first.example.${id}.idea`))}>
                <span
                  className="studio-first-tile"
                  style={{ background: `linear-gradient(140deg, hsl(${hue} 42% 30%), hsl(${hue} 46% 15%))` }}
                  aria-hidden="true"
                >
                  {posterFor(genre, catalogEntries) ? (
                    <img src={posterFor(genre, catalogEntries)} alt="" loading="lazy" />
                  ) : (
                    <StudioIcon name={icon} size={28} />
                  )}
                </span>
                <strong>{t(`studioUi.first.example.${id}.title`)}</strong>
                <small>{t(`studioUi.first.example.${id}.hint`)}</small>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <footer>
        <button type="button" className="studio-cta is-muted" onClick={onConnectAgent}>
          <StudioIcon name="code" size={18} /> {t('studioUi.first.ownAgent')}
        </button>
        <button type="button" className="studio-cta is-muted" onClick={onPlayOthers}>
          <StudioIcon name="play" size={16} /> {t('studioUi.first.playOthers')}
        </button>
      </footer>
    </main>
  );
}
