import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { StudioManageTab, StudioMode } from '@gamedevpl/contract';
import { StudioIcon, type StudioIconName } from './StudioIcon.js';
import { studioShelfStatusKind, type StudioShelfGame } from '../../studioShelf.js';
import { useModalFocusTrap } from '../../useModalFocusTrap.js';
import { StudioCover } from './StudioCover.js';
import type { StudioCoverOf } from './useStudioCovers.js';
import { canOpenAgentPanel, manageTabItems } from './studioManageTabs.js';
import { studioModeItems } from './studioModes.js';
import './StudioCommandPalette.css';

const MODE_ICONS: Record<StudioMode, StudioIconName> = {
  build: 'wrench',
  edit: 'pencil',
  code: 'code',
  manage: 'panel',
  stats: 'chart',
};

const MANAGE_TAB_ICONS: Record<StudioManageTab, StudioIconName> = {
  overview: 'panel',
  stats: 'chart',
  versions: 'clock',
  landing: 'globe',
  cli: 'code',
  team: 'user',
  settings: 'lock',
};

// "asoki" should find "Aśoki".
function foldForSearch(text: string): string {
  return text.toLowerCase().replaceAll('ł', 'l').normalize('NFD').replace(/\p{M}/gu, '');
}

type PaletteEntry = {
  id: string;
  group: 'action' | 'game';
  icon: StudioIconName;
  label: string;
  hint?: string;
  shortcut?: string;
  cover?: { title: string; src?: string };
  run: () => void;
};

// What only makes sense with a game open.
export type StudioPaletteGameActions = {
  hasSlug: boolean;
  canCode: boolean;
  hasStats: boolean;
  canPlayPublic: boolean;
  isStageMaximized: boolean;
  onModeChange: (mode: StudioMode) => void;
  onOpenManageTab: (tab: StudioManageTab) => void;
  onPlayAndNote: () => void;
  onPlayPublic: () => void;
  onToggleMaximizeStage: () => void;
};

export function StudioCommandPalette({
  isOpen,
  onClose,
  games,
  activeGameToken,
  coverOf,
  game: gameActions,
  onSelectGame,
  onOpenLibrary,
  onOpenSettings,
  onNewGame,
}: {
  isOpen: boolean;
  onClose: () => void;
  games: readonly StudioShelfGame[];
  activeGameToken: string | null;
  coverOf: StudioCoverOf;
  game?: StudioPaletteGameActions;
  onSelectGame: (token: string) => void;
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
  onNewGame: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const listId = useId();
  const optionId = (index: number) => `${listId}-${index}`;

  useModalFocusTrap(isOpen, dialogRef, onClose);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
    // Focus now: a timer drops keys typed right after the shortcut.
    inputRef.current?.focus();
  }, [isOpen]);

  const activeGame = games.find((entry) => entry.token === activeGameToken);
  const entries = useMemo<PaletteEntry[]>(() => {
    const inGame: PaletteEntry[] = gameActions
      ? [
          {
            id: 'action-playtest',
            group: 'action',
            icon: 'play',
            label: t('studioPanel.overview.playtest'),
            run: gameActions.onPlayAndNote,
          },
          ...studioModeItems(gameActions)
            .filter((item) => item.available)
            .map((item) => ({
              id: `mode-${item.mode}`,
              group: 'action' as const,
              icon: MODE_ICONS[item.mode],
              label: t(item.labelKey),
              shortcut: item.shortcut,
              run: () => gameActions.onModeChange(item.mode),
            })),
          ...(gameActions.canPlayPublic
            ? [
                {
                  id: 'action-play-public',
                  group: 'action' as const,
                  icon: 'gamepad' as StudioIconName,
                  label: t('studioShell.playPublic'),
                  run: gameActions.onPlayPublic,
                },
              ]
            : []),
          {
            id: 'action-maximize',
            group: 'action',
            icon: gameActions.isStageMaximized ? 'collapse' : 'expand',
            label: gameActions.isStageMaximized ? t('studioShell.restoreStage') : t('studioShell.maximizeStage'),
            run: gameActions.onToggleMaximizeStage,
          },
          ...(activeGame && canOpenAgentPanel(activeGame)
            ? [
                {
                  id: 'build-agent',
                  group: 'action' as const,
                  icon: 'code' as StudioIconName,
                  label: `${t('studioShell.modeBuild')}: ${t('studioShell.agentPanel.title')}`,
                  run: () => gameActions.onOpenManageTab('cli'),
                },
              ]
            : []),
          ...(activeGame ? manageTabItems(activeGame) : []).map((item) => ({
            id: `manage-${item.id}`,
            group: 'action' as const,
            icon: MANAGE_TAB_ICONS[item.id],
            label: `${t('studioShell.modeManage')}: ${t(item.labelKey)}`,
            run: () => gameActions.onOpenManageTab(item.id),
          })),
        ]
      : [];
    const actions: PaletteEntry[] = [
      ...inGame,
      {
        id: 'action-new-game',
        group: 'action',
        icon: 'sparkle',
        label: t('studioPanel.shelf.newGame'),
        run: onNewGame,
      },
      {
        id: 'action-library',
        group: 'action',
        icon: 'grid',
        label: t('studioUi.rail.all'),
        run: onOpenLibrary,
      },
      {
        id: 'action-settings',
        group: 'action',
        icon: 'user',
        label: t('creatorProfile.accountSettings'),
        run: onOpenSettings,
      },
    ];

    const gameItems: PaletteEntry[] = games
      .filter((entry) => entry.token !== activeGameToken)
      .map((entry) => ({
        id: `game-${entry.token}`,
        group: 'game',
        icon: 'gamepad',
        cover: { title: entry.title, src: coverOf(entry) },
        label: entry.title,
        hint: t(`studioPanel.shelf.status.${studioShelfStatusKind(entry)}`),
        run: () => onSelectGame(entry.token),
      }));

    const q = foldForSearch(query.trim());
    // Unasked: a few games, every action; typing finds the rest.
    if (!q) return [...gameItems.slice(0, 5), ...actions];
    return [...gameItems, ...actions].filter((item) => foldForSearch(`${item.label} ${item.hint ?? ''}`).includes(q));
  }, [
    t,
    games,
    activeGame,
    activeGameToken,
    coverOf,
    gameActions,
    query,
    onOpenLibrary,
    onOpenSettings,
    onNewGame,
    onSelectGame,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  // Focus stays in the box, so the chosen row scrolls itself in.
  useEffect(() => {
    document.getElementById(`${listId}-${activeIndex}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [listId, activeIndex]);

  if (!isOpen) return null;

  const execute = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    onClose();
    entry.run();
  };

  return createPortal(
    <div className="modal-backdrop studio-cmd-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="studio-cmd-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="studio-command-palette"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="studio-sr-only">
          {t('studioShell.commandPaletteTitle')}
        </h2>
        <div className="studio-cmd-input-row">
          <StudioIcon name="search" size={14} />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded={entries.length > 0}
            aria-controls={listId}
            aria-activedescendant={entries[activeIndex] ? optionId(activeIndex) : undefined}
            className="studio-cmd-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActiveIndex((i) => (entries.length ? (i + 1) % entries.length : 0));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveIndex((i) => (entries.length ? (i - 1 + entries.length) % entries.length : 0));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                execute(entries[activeIndex]);
              }
            }}
            placeholder={t('studioShell.commandPalettePlaceholder')}
            aria-label={t('studioShell.commandPalettePlaceholder')}
          />
          <button
            type="button"
            className="studio-cmd-close"
            title={t('studioUi.closeSearch')}
            data-testid="studio-cmd-close"
            onClick={onClose}
          >
            <kbd className="studio-cmd-kbd" aria-hidden="true">
              Esc
            </kbd>
            <span className="studio-sr-only">{t('studioUi.closeSearch')}</span>
            <StudioIcon name="close" size={18} />
          </button>
        </div>

        <ul id={listId} className="studio-cmd-list" role="listbox" aria-labelledby={titleId}>
          {entries.length === 0 ? (
            <li className="studio-cmd-empty" role="presentation">
              {t('studioPanel.shelf.noMatches')}
            </li>
          ) : (
            entries.map((entry, idx) => (
              <li
                key={entry.id}
                id={optionId(idx)}
                role="option"
                aria-selected={idx === activeIndex}
                className={`studio-cmd-item${idx === activeIndex ? ' is-active' : ''}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => execute(entry)}
              >
                {entry.cover ? <StudioCover {...entry.cover} /> : <StudioIcon name={entry.icon} size={18} />}
                <span className="studio-cmd-label">{entry.label}</span>
                {entry.hint ? <span className="studio-cmd-hint">{entry.hint}</span> : null}
                {entry.shortcut ? <kbd className="studio-cmd-kbd">{entry.shortcut}</kbd> : null}
              </li>
            ))
          )}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
