import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { StudioManageTab, StudioMode } from '@gamedevpl/contract';
import { PixelIcon, type PixelIconName } from '../../PixelIcon.js';
import { studioShelfStatusKind, type StudioShelfGame } from '../../studioShelf.js';
import { useModalFocusTrap } from '../../useModalFocusTrap.js';
import { canOpenAgentPanel, manageTabItems } from './studioManageTabs.js';
import { studioModeItems } from './studioModes.js';
import './StudioCommandPalette.css';

const MODE_ICONS: Record<StudioMode, PixelIconName> = {
  build: 'wrench',
  edit: 'pencil',
  code: 'code',
  manage: 'panel',
};

const MANAGE_TAB_ICONS: Record<StudioManageTab, PixelIconName> = {
  overview: 'panel',
  stats: 'signal',
  versions: 'clock',
  landing: 'globe',
  cli: 'code',
  team: 'user',
  settings: 'lock',
};

type PaletteEntry = {
  id: string;
  group: 'action' | 'game';
  icon: PixelIconName;
  label: string;
  hint?: string;
  shortcut?: string;
  run: () => void;
};

export function StudioCommandPalette({
  isOpen,
  onClose,
  games,
  activeGameToken,
  hasSlug,
  canCode,
  canPlayPublic,
  isStageMaximized,
  isRailCollapsed,
  showProjectRail,
  onSelectGame,
  onModeChange,
  onOpenManageTab,
  onPlayAndNote,
  onPlayPublic,
  onToggleMaximizeStage,
  onToggleRail,
  onOpenSettings,
  onNewGame,
}: {
  isOpen: boolean;
  onClose: () => void;
  games: readonly StudioShelfGame[];
  activeGameToken: string;
  hasSlug: boolean;
  canCode: boolean;
  canPlayPublic: boolean;
  isStageMaximized: boolean;
  isRailCollapsed: boolean;
  showProjectRail: boolean;
  onSelectGame: (token: string) => void;
  onModeChange: (mode: StudioMode) => void;
  onOpenManageTab: (tab: StudioManageTab) => void;
  onPlayAndNote: () => void;
  onPlayPublic: () => void;
  onToggleMaximizeStage: () => void;
  onToggleRail: () => void;
  onOpenSettings: () => void;
  onNewGame: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();

  useModalFocusTrap(isOpen, dialogRef, onClose);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [isOpen]);

  const activeGame = games.find((entry) => entry.token === activeGameToken);
  const entries = useMemo<PaletteEntry[]>(() => {
    const actions: PaletteEntry[] = [
      ...studioModeItems({ hasSlug, canCode })
        .filter((item) => item.available)
        .map((item) => ({
          id: `mode-${item.mode}`,
          group: 'action' as const,
          icon: MODE_ICONS[item.mode],
          label: t(item.labelKey),
          shortcut: item.shortcut,
          run: () => onModeChange(item.mode),
        })),
      {
        id: 'action-playtest',
        group: 'action',
        icon: 'play',
        label: t('studioPanel.overview.playtest'),
        run: onPlayAndNote,
      },
      ...(canPlayPublic
        ? [
            {
              id: 'action-play-public',
              group: 'action' as const,
              icon: 'gamepad' as PixelIconName,
              label: t('studioShell.playPublic'),
              run: onPlayPublic,
            },
          ]
        : []),
      {
        id: 'action-maximize',
        group: 'action',
        icon: isStageMaximized ? 'collapse' : 'expand',
        label: isStageMaximized ? t('studioShell.restoreStage') : t('studioShell.maximizeStage'),
        run: onToggleMaximizeStage,
      },
      ...(showProjectRail
        ? [
            {
              id: 'action-rail',
              group: 'action' as const,
              icon: 'panel' as PixelIconName,
              label: isRailCollapsed ? t('studioShell.expandRail') : t('studioShell.collapseRail'),
              run: onToggleRail,
            },
          ]
        : []),
      ...(activeGame && canOpenAgentPanel(activeGame)
        ? [
            {
              id: 'build-agent',
              group: 'action' as const,
              icon: 'code' as PixelIconName,
              label: `${t('studioShell.modeBuild')} → ${t('studioShell.agentPanel.title')}`,
              run: () => onOpenManageTab('cli'),
            },
          ]
        : []),
      ...(activeGame ? manageTabItems(activeGame) : []).map((item) => ({
        id: `manage-${item.id}`,
        group: 'action' as const,
        icon: MANAGE_TAB_ICONS[item.id],
        label: `${t('studioShell.modeManage')} → ${t(item.labelKey)}`,
        run: () => onOpenManageTab(item.id),
      })),
      {
        id: 'action-new-game',
        group: 'action',
        icon: 'sparkle',
        label: t('studioPanel.shelf.newGame'),
        run: onNewGame,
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
        label: entry.title,
        hint: t(`studioPanel.shelf.status.${studioShelfStatusKind(entry)}`),
        run: () => onSelectGame(entry.token),
      }));

    const q = query.trim().toLowerCase();
    const combined = [...gameItems, ...actions];
    if (!q) return combined.slice(0, 14);
    return combined.filter(
      (item) => item.label.toLowerCase().includes(q) || (item.hint?.toLowerCase().includes(q) ?? false),
    );
  }, [
    t,
    games,
    activeGame,
    activeGameToken,
    hasSlug,
    canCode,
    canPlayPublic,
    isStageMaximized,
    isRailCollapsed,
    showProjectRail,
    query,
    onModeChange,
    onOpenManageTab,
    onPlayAndNote,
    onPlayPublic,
    onToggleMaximizeStage,
    onToggleRail,
    onOpenSettings,
    onNewGame,
    onSelectGame,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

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
          <PixelIcon name="search" size={14} />
          <input
            ref={inputRef}
            type="search"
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
          <kbd className="studio-cmd-kbd">ESC</kbd>
        </div>

        <ul className="studio-cmd-list" role="listbox">
          {entries.length === 0 ? (
            <li className="studio-cmd-empty">{t('studioPanel.shelf.noMatches')}</li>
          ) : (
            entries.map((entry, idx) => (
              <li key={entry.id} role="option" aria-selected={idx === activeIndex}>
                <button
                  type="button"
                  className={`studio-cmd-item${idx === activeIndex ? ' is-active' : ''}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => execute(entry)}
                >
                  <PixelIcon name={entry.icon} size={13} />
                  <span className="studio-cmd-label">{entry.label}</span>
                  {entry.hint ? <span className="studio-cmd-hint">{entry.hint}</span> : null}
                  {entry.shortcut ? <kbd className="studio-cmd-kbd">{entry.shortcut}</kbd> : null}
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
