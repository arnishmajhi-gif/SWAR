import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../store';
import { artForTrack } from '../data/catalog';
import type { Art } from '../types';
import {
  RECENTLY_OPENED_HIDDEN_KEY,
  readStoredFlag,
  writeStoredFlag,
} from '../utils/uiPrefs';
import { CoverArt } from './CoverArt';
import { PlaylistCover } from './PlaylistCover';
import { PlaylistMenu } from './PlaylistMenu';
import { HeartButton } from './controls';
import { SwarAtmosphereVisualizer } from './SwarAtmosphere';
import { useAtmosphere } from '../hooks/useAtmosphere';
import { atmosphereHalo, atmosphereWash } from '../services/atmosphere';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  DownloadIcon,
  HomeIcon,
  ImportIcon,
  LibraryIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from './icons';
import { useOfflineCount } from '../hooks/useOffline';

const LIKED_ART: Art = { kind: 'liked', palette: 0 };
const PLACEHOLDER_ART: Art = { kind: 'waves', palette: 0 };

interface MobileLibraryRowProps {
  title: string;
  subtitle: string;
  cover: ReactNode;
  active: boolean;
  pinned?: boolean;
  onOpen: () => void;
  /** Optional actions rendered beside the row (for example, the ⋮ menu). */
  trailing?: ReactNode;
}

function MobileLibraryRow({
  title,
  subtitle,
  cover,
  active,
  pinned = false,
  onOpen,
  trailing,
}: MobileLibraryRowProps) {
  return (
    <div
      className={`group flex w-full items-center gap-1 rounded-lg border p-1.5 transition-colors duration-150 ${
        active
          ? 'border-line bg-hover'
          : pinned
            ? 'border-accent/20 bg-gradient-to-r from-accent/[0.14] via-highlight/[0.09] to-transparent hover:border-accent/35'
            : 'border-transparent hover:bg-hover/70'
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-current={active ? 'page' : undefined}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md p-0.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70"
      >
        <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md bg-bg shadow-card">
          {cover}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold leading-snug text-ink">{title}</span>
          <span className="mt-0.5 block truncate text-xs leading-snug text-muted">{subtitle}</span>
        </span>
        {trailing ? null : <ChevronRightIcon className="h-4 w-4 shrink-0 text-faint" />}
      </button>
      {trailing}
    </div>
  );
}

/**
 * Mobile-only navigation: compact mini player plus the four-tab bottom bar
 * (Home, Search, Library sheet, Create). Hidden from md upwards.
 */
export function MobileDock() {
  const {
    view,
    navigate,
    currentTrack,
    queueIndex,
    isPlaying,
    currentTime,
    duration,
    buffering,
    togglePlay,
    mobilePlayerOpen,
    setMobilePlayerOpen,
    createOpen,
    setCreateOpen,
    importOpen,
    openImportModal,
    likedIds,
    customPlaylists,
    deletePlaylist,
    recentPlaylists,
    queueOpen,
    settings,
    readAtmosphereLevels,
  } = useApp();
  const miniArt = currentTrack ? artForTrack(currentTrack, queueIndex) : PLACEHOLDER_ART;
  const { palette: atmospherePalette, mood: atmosphereMood } = useAtmosphere(
    currentTrack,
    miniArt.src,
  );
  const [libraryOpen, setLibraryOpen] = useState(false);
  const offlineCount = useOfflineCount();
  const [recentsHidden, setRecentsHidden] = useState<boolean>(() =>
    readStoredFlag(RECENTLY_OPENED_HIDDEN_KEY),
  );
  const closeLibraryRef = useRef<HTMLButtonElement>(null);

  // Any page change, or an overlay taking over, dismisses the library sheet.
  useEffect(() => {
    setLibraryOpen(false);
  }, [view, mobilePlayerOpen, queueOpen, createOpen, importOpen]);

  useEffect(() => {
    if (!libraryOpen) return undefined;
    closeLibraryRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLibraryOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [libraryOpen]);

  const openSheet = () => {
    setLibraryOpen(false);
    setMobilePlayerOpen(true);
  };

  const toggleRecents = () => {
    const next = !recentsHidden;
    setRecentsHidden(next);
    writeStoredFlag(RECENTLY_OPENED_HIDDEN_KEY, next);
  };

  const safeDuration = Math.max(1, duration);
  const progress = currentTrack
    ? Math.min(100, Math.max(0, (currentTime / safeDuration) * 100))
    : 0;
  const atmosphereOn = settings.swarAtmosphere && Boolean(currentTrack);
  const atmosphereAnimated = !settings.batteryFriendlyAtmosphere;

  const onHome = view.type === 'home';
  const onSearch = view.type === 'search';
  const inLibrary =
    libraryOpen ||
    view.type === 'playlist' ||
    view.type === 'album' ||
    view.type === 'artist' ||
    view.type === 'author' ||
    view.type === 'offline';

  const tabClass = (active: boolean) =>
    `relative flex h-full flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors duration-150 ${
      active ? 'text-ink' : 'text-muted hover:text-ink'
    }`;
  const TopIndicator = () => (
    <span
      aria-hidden="true"
      className="absolute top-0 h-[2px] w-8 rounded-full bg-gradient-to-r from-accent to-highlight"
    />
  );

  return (
    <>
      {/* Library bottom sheet */}
      {libraryOpen ? (
        <>
          <div
            aria-hidden="true"
            onClick={() => setLibraryOpen(false)}
            className="fixed inset-x-0 top-0 bottom-[calc(118px_+_env(safe-area-inset-bottom))] z-40 bg-night/55 md:hidden"
          />
          <section
            id="mobile-library-sheet"
            aria-label="Your Library"
            className="animate-slide-up fixed inset-x-2 bottom-[calc(126px_+_env(safe-area-inset-bottom))] z-50 flex max-h-[min(64dvh,580px)] flex-col overflow-hidden rounded-xl border border-line bg-card shadow-elevated md:hidden"
          >
            <div className="flex items-center justify-between gap-2 border-b border-line/70 px-4 py-3">
              <h2 className="text-base font-extrabold tracking-tight text-ink">Your Library</h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setLibraryOpen(false);
                    openImportModal();
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-accent/35 bg-gradient-to-r from-accent/20 to-highlight/20 px-3 text-xs font-extrabold text-ink transition-colors hover:border-accent-soft/60"
                >
                  <ImportIcon className="h-4 w-4 text-accent-soft" />
                  Import
                </button>
                <button
                  ref={closeLibraryRef}
                  type="button"
                  onClick={() => setLibraryOpen(false)}
                  aria-label="Close library"
                  title="Close library"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-ink"
                >
                  <XIcon className="h-[18px] w-[18px]" />
                </button>
              </div>
            </div>

            <div className="scroll-area min-h-0 flex-1 overflow-y-auto p-2">
              <button
                type="button"
                onClick={() => {
                  setLibraryOpen(false);
                  openImportModal();
                }}
                className="mb-2 flex w-full items-center gap-3 rounded-lg border border-accent/30 bg-gradient-to-r from-accent/15 via-card to-highlight/15 p-2 text-left transition-colors duration-150 hover:border-accent-soft/55 hover:from-accent/20"
              >
                <span className="accent-gradient grid h-11 w-11 shrink-0 place-items-center rounded-md text-white shadow-glow">
                  <ImportIcon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold leading-snug text-ink">
                    Import Playlist
                  </span>
                  <span className="mt-0.5 block truncate text-xs leading-snug text-muted">
                    Links, lists &amp; CSV
                  </span>
                </span>
                <ChevronRightIcon className="h-4 w-4 shrink-0 text-muted" />
              </button>

              <MobileLibraryRow
                title="Liked Songs"
                subtitle={`Playlist · ${likedIds.length} ${likedIds.length === 1 ? 'song' : 'songs'}`}
                cover={<PlaylistCover art={LIKED_ART} label="Liked Songs cover" />}
                active={view.type === 'playlist' && view.id === 'liked'}
                pinned
                onOpen={() => {
                  setLibraryOpen(false);
                  navigate({ type: 'playlist', id: 'liked' });
                }}
              />

              <MobileLibraryRow
                title="Offline Downloads"
                subtitle={`On this device · ${offlineCount} ${offlineCount === 1 ? 'item' : 'items'}`}
                cover={
                  <span className="grid h-full w-full place-items-center bg-gradient-to-br from-[#3B82F6]/30 via-[#121521] to-[#7C3AED]/35 text-[#93C5FD]">
                    <DownloadIcon className="h-5 w-5" />
                  </span>
                }
                active={view.type === 'offline'}
                onOpen={() => {
                  setLibraryOpen(false);
                  navigate({ type: 'offline' });
                }}
              />

              {/* Your Playlists */}
              <p className="px-2 pb-1 pt-3 text-xs font-extrabold tracking-tight text-ink">
                Your Playlists
              </p>
              {customPlaylists.length > 0 ? (
                <ul className="flex flex-col gap-0.5">
                  {customPlaylists.map((playlist) => {
                    const ids = Array.isArray(playlist.trackIds) ? playlist.trackIds : [];
                    return (
                      <li key={playlist.id}>
                        <MobileLibraryRow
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
                          active={view.type === 'playlist' && view.id === playlist.id}
                          onOpen={() => {
                            setLibraryOpen(false);
                            navigate({ type: 'playlist', id: playlist.id });
                          }}
                          trailing={
                            <PlaylistMenu
                              playlistTitle={playlist.title}
                              onDelete={() => deletePlaylist(playlist.id)}
                              revealOnHover={false}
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
                  Create a playlist or import one and it will live here.
                </p>
              )}

              {/* Recently opened */}
              {recentPlaylists.length > 0 ? (
                <>
                  <div className="flex items-center justify-between gap-2 px-2 pb-1 pt-3">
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
                            <MobileLibraryRow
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
                              active={view.type === 'playlist' && view.id === playlist.id}
                              onOpen={() => {
                                setLibraryOpen(false);
                                navigate({ type: 'playlist', id: playlist.id });
                              }}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </section>
        </>
      ) : null}

      {/* Mini player + bottom tabs */}
      <div
        inert={mobilePlayerOpen || undefined}
        aria-hidden={mobilePlayerOpen || undefined}
        className={`fixed inset-x-0 bottom-0 z-50 border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden ${
          mobilePlayerOpen ? 'pointer-events-none' : ''
        }`}
      >
        <div
          className="relative"
          style={
            atmosphereOn
              ? { backgroundImage: atmosphereWash(atmospherePalette, atmosphereMood) }
              : undefined
          }
        >
          {/* Live progress line */}
          <div aria-hidden="true" className="absolute left-0 top-0 h-[2px] w-full bg-line/50">
            <div
              className="h-full bg-gradient-to-r from-accent to-highlight transition-[width] duration-300 ease-linear"
              style={{ width: `${progress}%` }}
            />
          </div>

          {atmosphereOn ? (
            <SwarAtmosphereVisualizer
              mood={atmosphereMood}
              palette={atmospherePalette}
              isPlaying={isPlaying}
              animated={atmosphereAnimated}
              readLevels={readAtmosphereLevels}
              className="pointer-events-none absolute right-16 top-1/2 z-0 h-9 w-24 -translate-y-1/2 opacity-40"
            />
          ) : null}

          <div className="relative z-10 flex h-[60px] items-center gap-2.5 px-3">
            <button
              type="button"
              onClick={openSheet}
              aria-label={
                currentTrack
                  ? `Open now playing: ${currentTrack.title} by ${currentTrack.artist}`
                  : 'Open now playing'
              }
              className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left"
            >
              <span
                style={atmosphereOn ? { filter: atmosphereHalo(atmospherePalette) } : undefined}
                className="h-10 w-10 shrink-0 overflow-hidden rounded-md bg-bg shadow-card"
              >
                <CoverArt art={miniArt} />
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={`block truncate text-[13px] font-bold leading-tight ${
                    currentTrack ? 'text-ink' : 'text-ink/80'
                  }`}
                >
                  {currentTrack ? currentTrack.title : 'Nothing playing'}
                </span>
                <span className="mt-0.5 block truncate text-[11px] leading-tight text-muted">
                  {currentTrack ? currentTrack.artist : 'Pick a song from Home or Search'}
                </span>
              </span>
            </button>

            {currentTrack ? <HeartButton trackId={currentTrack.id} size="sm" /> : null}

            <button
              type="button"
              onClick={togglePlay}
              aria-label={
                currentTrack
                  ? isPlaying
                    ? `Pause ${currentTrack.title}`
                    : `Play ${currentTrack.title}`
                  : 'Play'
              }
              title={isPlaying ? 'Pause' : 'Play'}
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent text-night shadow-glow transition-transform duration-150 active:scale-95 ${
                currentTrack ? '' : 'opacity-60'
              }`}
            >
              {isPlaying && buffering ? (
                <span
                  aria-hidden="true"
                  className="h-[18px] w-[18px] animate-spin rounded-full border-2 border-night/25 border-t-night"
                />
              ) : isPlaying ? (
                <PauseIcon className="h-[18px] w-[18px]" />
              ) : (
                <PlayIcon className="h-[18px] w-[18px] translate-x-[1px]" />
              )}
            </button>

            <button
              type="button"
              onClick={openSheet}
              aria-label="Open full player"
              title="Open full player"
              className="grid h-10 w-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:text-ink"
            >
              <ChevronUpIcon className="h-5 w-5" />
            </button>
          </div>
        </div>

        <nav aria-label="Mobile primary" className="grid h-[56px] grid-cols-4 border-t border-line/70">
          <button
            type="button"
            onClick={() => navigate({ type: 'home' })}
            aria-current={onHome ? 'page' : undefined}
            className={tabClass(onHome)}
          >
            {onHome ? <TopIndicator /> : null}
            <HomeIcon filled={onHome} className="h-[21px] w-[21px]" />
            Home
          </button>
          <button
            type="button"
            onClick={() => {
              setLibraryOpen(false);
              navigate({ type: 'search' });
            }}
            aria-current={onSearch ? 'page' : undefined}
            className={tabClass(onSearch)}
          >
            {onSearch ? <TopIndicator /> : null}
            <SearchIcon className="h-[21px] w-[21px]" />
            Search
          </button>
          <button
            type="button"
            onClick={() => setLibraryOpen((open) => !open)}
            aria-expanded={libraryOpen}
            aria-controls="mobile-library-sheet"
            className={tabClass(inLibrary)}
          >
            {inLibrary ? <TopIndicator /> : null}
            <LibraryIcon className="h-[21px] w-[21px]" />
            Library
          </button>
          <button
            type="button"
            onClick={() => {
              setLibraryOpen(false);
              setCreateOpen(true);
            }}
            className={tabClass(false)}
          >
            <span className="accent-gradient grid h-[21px] w-[21px] place-items-center rounded-full text-white shadow-glow">
              <PlusIcon className="h-3.5 w-3.5" />
            </span>
            Create
          </button>
        </nav>
      </div>
    </>
  );
}
