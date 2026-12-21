import { useState, type ReactNode } from 'react';
import { useApp } from '../store';
import type { Art, View } from '../types';
import {
  RECENTLY_OPENED_HIDDEN_KEY,
  readStoredFlag,
  writeStoredFlag,
} from '../utils/uiPrefs';
import { PlaylistCover } from './PlaylistCover';
import { PlaylistMenu } from './PlaylistMenu';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  DownloadIcon,
  HeartIcon,
  HomeIcon,
  ImportIcon,
  PlusIcon,
  SearchIcon,
} from './icons';
import { useOfflineCount } from '../hooks/useOffline';

const LIKED_ART: Art = { kind: 'liked', palette: 0 };

interface LibraryRowProps {
  title: string;
  subtitle: string;
  cover: ReactNode;
  active: boolean;
  pinned?: boolean;
  /** Slimmer single-line rows for the Settings compact library layout. */
  compact?: boolean;
  onOpen: () => void;
  /** Optional actions rendered beside the row (for example, the ⋮ menu). */
  trailing?: ReactNode;
}

function LibraryRow({
  title,
  subtitle,
  cover,
  active,
  pinned = false,
  compact = false,
  onOpen,
  trailing,
}: LibraryRowProps) {
  return (
    <div
      className={`group flex w-full items-center gap-1 rounded-lg border pr-1 transition-colors duration-150 ${
        compact ? 'p-1' : 'p-1.5'
      } ${
        active
          ? 'border-line bg-hover'
          : pinned
            ? 'border-accent/20 bg-gradient-to-r from-accent/[0.14] via-highlight/[0.09] to-transparent hover:border-accent/35 hover:from-accent/20'
            : 'border-transparent hover:bg-hover/70'
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-current={active ? 'page' : undefined}
        className={`flex min-w-0 flex-1 items-center rounded-md px-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70 ${
          compact ? 'gap-2.5 py-0.5' : 'gap-3 py-1'
        }`}
      >
        <span
          className={`relative shrink-0 overflow-hidden rounded-md bg-bg shadow-card ${
            compact ? 'h-9 w-9' : 'h-12 w-12'
          }`}
        >
          {cover}
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={`block truncate font-bold leading-snug text-ink ${
              compact ? 'text-[13px]' : 'text-sm'
            }`}
          >
            {title}
          </span>
          {compact ? null : (
            <span className="mt-0.5 block truncate text-xs leading-snug text-muted">{subtitle}</span>
          )}
        </span>
      </button>
      {trailing}
    </div>
  );
}

export function Sidebar() {
  const {
    view,
    navigate,
    setCreateOpen,
    openImportModal,
    likedIds,
    customPlaylists,
    deletePlaylist,
    recentPlaylists,
    settings,
  } = useApp();
  const compact = settings.compactLibrary;
  const offlineCount = useOfflineCount();
  const [recentsHidden, setRecentsHidden] = useState<boolean>(() =>
    readStoredFlag(RECENTLY_OPENED_HIDDEN_KEY),
  );

  const isView = (type: View['type'], id?: string) => {
    if (view.type !== type) return false;
    if (id === undefined) return true;
    return 'id' in view && view.id === id;
  };

  const toggleRecents = () => {
    const next = !recentsHidden;
    setRecentsHidden(next);
    writeStoredFlag(RECENTLY_OPENED_HIDDEN_KEY, next);
  };

  const navItemClass = (active: boolean) =>
    `flex h-12 w-full items-center gap-4 rounded-lg px-3 text-left text-[15px] font-bold transition-colors duration-150 ${
      active
        ? 'border border-accent/25 bg-gradient-to-r from-accent/15 via-accent/[0.07] to-highlight/[0.08] text-ink'
        : 'border border-transparent text-muted hover:bg-hover/60 hover:text-ink'
    }`;

  return (
    <aside
      aria-label="Sidebar"
      className="hidden w-[288px] shrink-0 flex-col gap-2 md:flex lg:w-[320px] xl:w-[340px]"
    >
      {/* Brand + primary navigation */}
      <nav
        aria-label="Primary"
        className="rounded-lg border border-line bg-card px-3 pb-3 pt-3"
      >
        <button
          type="button"
          onClick={() => navigate({ type: 'home' })}
          aria-label="SWAR — Home"
          className="mb-2 flex w-full items-center gap-3.5 rounded-lg px-2 py-1.5 text-left"
        >
          <img
            src="/swar-logo.png"
            alt="SWAR"
            className="h-14 w-14 shrink-0 rounded-full object-contain drop-shadow-[0_0_12px_rgba(59,130,246,0.45)]"
          />
          <span className="text-2xl font-extrabold tracking-[0.16em] text-[#F1F5F9]">SWAR</span>
        </button>

        <ul className="flex flex-col gap-1">
          <li>
            <button
              type="button"
              onClick={() => navigate({ type: 'home' })}
              aria-current={isView('home') ? 'page' : undefined}
              className={navItemClass(isView('home'))}
            >
              <HomeIcon filled={isView('home')} className="h-[22px] w-[22px] shrink-0" />
              <span>Home</span>
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() => navigate({ type: 'search' })}
              aria-current={isView('search') ? 'page' : undefined}
              className={navItemClass(isView('search'))}
            >
              <SearchIcon className="h-[22px] w-[22px] shrink-0" />
              <span>Search</span>
            </button>
          </li>
        </ul>
      </nav>

      {/* Library */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-card">
        <div className="flex items-center justify-between px-4 pb-2 pt-4">
          <h2 className="text-base font-extrabold tracking-tight text-ink">Your Library</h2>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            aria-label="Create playlist"
            title="Create playlist"
            className="grid h-8 w-8 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-hover hover:text-ink"
          >
            <PlusIcon className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col gap-1.5 px-3 pb-2">
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="flex w-full items-center gap-3 rounded-lg border border-dashed border-line px-3 py-2 text-left text-[13px] font-bold text-ink transition-colors duration-150 hover:border-accent-soft/50 hover:bg-hover"
          >
            <span className="accent-gradient grid h-7 w-7 shrink-0 place-items-center rounded-full text-white shadow-glow">
              <PlusIcon className="h-4 w-4" />
            </span>
            <span className="truncate">Create Playlist</span>
            <span className="ml-auto text-[11px] font-medium text-faint">New</span>
          </button>
          <button
            type="button"
            onClick={() => openImportModal()}
            className="flex w-full items-center gap-3 rounded-lg border border-dashed border-line px-3 py-2 text-left text-[13px] font-bold text-ink transition-colors duration-150 hover:border-accent-soft/50 hover:bg-hover"
          >
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-accent-soft/40 bg-accent/15 text-accent-soft">
              <ImportIcon className="h-4 w-4" />
            </span>
            <span className="truncate">Import Playlist</span>
            <span className="ml-auto text-[11px] font-medium text-faint">Link · CSV</span>
          </button>
        </div>

        <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          <LibraryRow
            title="Liked Songs"
            subtitle={`Playlist · ${likedIds.length} ${likedIds.length === 1 ? 'song' : 'songs'}`}
            cover={<PlaylistCover art={LIKED_ART} label="Liked Songs cover" />}
            active={isView('playlist', 'liked')}
            pinned
            compact={compact}
            onOpen={() => navigate({ type: 'playlist', id: 'liked' })}
          />

          <LibraryRow
            title="Offline Downloads"
            subtitle={`On this device · ${offlineCount} ${offlineCount === 1 ? 'item' : 'items'}`}
            cover={
              <span className="grid h-full w-full place-items-center bg-gradient-to-br from-[#3B82F6]/30 via-[#121521] to-[#7C3AED]/35 text-[#93C5FD]">
                <DownloadIcon className="h-5 w-5" />
              </span>
            }
            active={isView('offline')}
            compact={compact}
            onOpen={() => navigate({ type: 'offline' })}
          />

          {/* Your Playlists */}
          <p className="px-2 pb-1.5 pt-4 text-xs font-extrabold tracking-tight text-ink">
            Your Playlists
          </p>
          {customPlaylists.length > 0 ? (
            <ul className="flex flex-col gap-0.5">
              {customPlaylists.map((playlist) => {
                const ids = Array.isArray(playlist.trackIds) ? playlist.trackIds : [];
                return (
                  <li key={playlist.id}>
                    <LibraryRow
                      title={playlist.title}
                      subtitle={`By you · ${ids.length} ${ids.length === 1 ? 'song' : 'songs'}`}
                      cover={
                        <PlaylistCover
                          art={playlist.art}
                          trackIds={ids}
                          customCover={playlist.customCover}
                          label={`${playlist.title} cover`}
                        />
                      }
                      active={isView('playlist', playlist.id)}
                      compact={compact}
                      onOpen={() => navigate({ type: 'playlist', id: playlist.id })}
                      trailing={
                        <PlaylistMenu
                          playlistTitle={playlist.title}
                          onDelete={() => deletePlaylist(playlist.id)}
                          revealOnHover
                          triggerClassName="h-8 w-8 rounded-full text-muted hover:bg-hover hover:text-ink"
                        />
                      }
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mx-1 rounded-lg border border-dashed border-line px-3 py-2.5 text-[11px] leading-relaxed text-faint">
              Create a playlist or import one above and it will live here.
            </p>
          )}

          {/* Recently opened */}
          {recentPlaylists.length > 0 ? (
            <>
              <div className="flex items-center justify-between gap-2 px-2 pb-1.5 pt-4">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-faint">
                  Recently opened
                </p>
                <button
                  type="button"
                  onClick={toggleRecents}
                  aria-expanded={!recentsHidden}
                  aria-label={
                    recentsHidden
                      ? 'Show recently opened playlists'
                      : 'Hide recently opened playlists'
                  }
                  title={recentsHidden ? 'Show recently opened' : 'Hide recently opened'}
                  className="inline-flex h-6 items-center gap-1 rounded-full border border-line/80 bg-bg/40 px-2 text-[10px] font-bold text-muted transition-colors duration-150 hover:border-accent-soft/50 hover:bg-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70"
                >
                  {recentsHidden ? (
                    <ChevronDownIcon className="h-3 w-3" />
                  ) : (
                    <ChevronUpIcon className="h-3 w-3" />
                  )}
                  {recentsHidden ? 'Show' : 'Hide'}
                </button>
              </div>
              <div
                aria-hidden={recentsHidden || undefined}
                className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                  recentsHidden ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100'
                }`}
              >
                <div
                  className={`min-h-0 ${recentsHidden ? 'overflow-hidden' : ''}`}
                  inert={recentsHidden || undefined}
                >
                  <ul className="flex flex-col gap-0.5">
                    {recentPlaylists.map((playlist) => (
                      <li key={playlist.id}>
                        <LibraryRow
                          title={playlist.title}
                          subtitle={`Playlist · ${playlist.creator}`}
                          cover={
                            <PlaylistCover
                              art={playlist.art}
                              trackIds={playlist.trackIds}
                              customCover={playlist.art.src}
                              label={`${playlist.title} cover`}
                            />
                          }
                          active={isView('playlist', playlist.id)}
                          compact={compact}
                          onOpen={() => navigate({ type: 'playlist', id: playlist.id })}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          ) : null}

          <div className="mx-2 mt-4 flex items-center gap-2 rounded-lg border border-line/70 px-3 py-2.5 text-[11px] leading-relaxed text-faint">
            <HeartIcon filled className="h-3.5 w-3.5 shrink-0 text-accent-soft" />
            <span>
              Tap the heart on any track to keep it in{' '}
              <button
                type="button"
                onClick={() => navigate({ type: 'playlist', id: 'liked' })}
                className="font-semibold text-muted underline decoration-line underline-offset-2 hover:text-ink"
              >
                Liked Songs
              </button>
              .
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}
