import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../store';
import { artForTrack } from '../data/catalog';
import { searchAllSources, sourceName, type SearchAllResult } from '../services/musicApi';
import type { Art, Track } from '../types';
import { CoverArt } from './CoverArt';
import { CardPlayButton } from './controls';
import { ProfileMenu } from './ProfileMenu';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  GoogleIcon,
  SearchIcon,
  XIcon,
} from './icons';

const historyButton =
  'grid h-9 w-9 shrink-0 place-items-center rounded-full border border-transparent bg-card text-ink transition-colors duration-150 hover:bg-hover disabled:pointer-events-none disabled:text-faint disabled:opacity-50';

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? '' : '';
  return `${first}${last}`.toUpperCase();
}

function DropdownGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-0.5 last:mb-0">
      <p className="px-2 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.14em] text-faint">
        {label}
      </p>
      <div className="flex flex-col">{children}</div>
    </div>
  );
}

function DropdownRow({
  title,
  subtitle,
  art,
  round = false,
  onOpen,
  onPlay,
  playLabel,
}: {
  title: string;
  subtitle: string;
  art: Art;
  round?: boolean;
  onOpen: () => void;
  onPlay: () => void;
  playLabel: string;
}) {
  return (
    <div className="group flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors duration-100 hover:bg-hover">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${title}`}
        className={`block h-10 w-10 shrink-0 overflow-hidden bg-bg shadow-card ${
          round ? 'rounded-full' : 'rounded-md'
        }`}
      >
        <CoverArt art={art} fallbackInitials={round ? initialsOf(title) : undefined} />
      </button>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[13px] font-bold leading-snug text-ink">{title}</span>
        <span className="mt-0.5 block truncate text-[11px] leading-snug text-muted">{subtitle}</span>
      </button>
      <CardPlayButton
        onClick={onPlay}
        label={playLabel}
        size="sm"
        className="shrink-0 opacity-100 transition-opacity focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
      />
    </div>
  );
}

export function TopBar() {
  const {
    query,
    setQuery,
    clearQuery,
    submitSearch,
    goBack,
    goForward,
    canGoBack,
    canGoForward,
    navigate,
    playCollection,
    playPlaylist,
    playArtist,
    playAlbum,
    authUser,
    authReady,
    authBusy,
    signInWithGoogle,
  } = useApp();
  const inputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLFormElement>(null);

  /* ----------------------------- Instant search dropdown ----------------------------- */
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchAllResult | null>(null);
  const searchCacheRef = useRef(new Map<string, SearchAllResult>());
  const searchSeqRef = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      searchSeqRef.current += 1;
      setResults(null);
      setSearching(false);
      setSearchOpen(false);
      return undefined;
    }
    const key = q.toLowerCase();
    const cached = searchCacheRef.current.get(key);
    if (cached) {
      searchSeqRef.current += 1;
      setResults(cached);
      setSearching(false);
      return undefined;
    }
    const seq = searchSeqRef.current + 1;
    searchSeqRef.current = seq;
    setResults(null);
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchAllSources(q)
        .then((res) => {
          if (searchSeqRef.current !== seq) return;
          if (searchCacheRef.current.size >= 40) {
            const oldest = searchCacheRef.current.keys().next().value;
            if (oldest) searchCacheRef.current.delete(oldest);
          }
          searchCacheRef.current.set(key, res);
          setResults(res);
          setSearching(false);
        })
        .catch(() => {
          if (searchSeqRef.current !== seq) return;
          setResults(null);
          setSearching(false);
        });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Close the instant dropdown on outside click or Escape.
  useEffect(() => {
    if (!searchOpen) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setSearchOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSearchOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [searchOpen]);

  const closeSearch = () => {
    setSearchOpen(false);
    inputRef.current?.blur();
  };

  const quickTracks = useMemo<Track[]>(() => {
    if (!results) return [];
    const seen = new Set<string>();
    const out: Track[] = [];
    const lists = [results.tracks ?? [], results.youtube ?? [], results.audius ?? []];
    for (const list of lists) {
      for (const track of list) {
        if (!track || seen.has(track.id)) continue;
        seen.add(track.id);
        out.push(track);
        if (out.length >= 4) break;
      }
      if (out.length >= 4) break;
    }
    return out;
  }, [results]);

  const quickArtists = useMemo(() => (results?.artists ?? []).slice(0, 3), [results]);
  const quickAlbums = useMemo(() => (results?.albums ?? []).slice(0, 3), [results]);
  const quickPlaylists = useMemo(() => (results?.playlists ?? []).slice(0, 3), [results]);
  const quickTotal =
    quickTracks.length + quickArtists.length + quickAlbums.length + quickPlaylists.length;

  // Press "/" anywhere outside a text field to jump into search.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center gap-1.5 px-2 md:grid md:h-16 md:grid-cols-[1fr_minmax(240px,460px)_1fr] md:items-center md:gap-4 md:px-4">
      {/* Left: brand (mobile), history arrows */}
      <div className="flex min-w-0 items-center gap-1 md:gap-2">
        <button
          type="button"
          onClick={() => navigate({ type: 'home' })}
          aria-label="SWAR — go to Home"
          className="mr-0.5 flex h-9 shrink-0 items-center gap-1.5 rounded-lg md:hidden"
        >
          <img
            src="/swar-logo.png"
            alt=""
            className="h-9 w-9 shrink-0 rounded-full object-cover shadow-[0_0_12px_rgba(59,130,246,0.28)]"
          />
          <span className="text-[13px] font-extrabold tracking-wider text-[#F1F5F9]">SWAR</span>
        </button>
        <button
          type="button"
          onClick={goBack}
          disabled={!canGoBack}
          aria-label="Go back"
          title="Go back"
          className={historyButton}
        >
          <ChevronLeftIcon className="h-[18px] w-[18px]" />
        </button>
        <button
          type="button"
          onClick={goForward}
          disabled={!canGoForward}
          aria-label="Go forward"
          title="Go forward"
          className={historyButton}
        >
          <ChevronRightIcon className="h-[18px] w-[18px]" />
        </button>
      </div>

      {/* Center: global instant search */}
      <form
        ref={searchRef}
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          submitSearch();
          setSearchOpen(false);
          inputRef.current?.blur();
        }}
        className="relative min-w-0 flex-1 md:flex-none"
      >
        <div className="flex h-9 items-center gap-2 rounded-full border border-line bg-card px-2.5 transition-colors duration-150 focus-within:border-accent-soft/70 focus-within:bg-hover hover:border-[#303757] md:h-12 md:gap-3 md:px-4">
          <SearchIcon className="h-[18px] w-[18px] shrink-0 text-muted" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => {
              const value = event.target.value;
              setQuery(value);
              setSearchOpen(Boolean(value.trim()));
            }}
            onFocus={() => {
              if (query.trim()) setSearchOpen(true);
            }}
            placeholder="What do you want to play?"
            aria-label="Search songs, artists, albums and playlists"
            aria-expanded={searchOpen}
            aria-controls="instant-search-results"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            className="h-full min-w-0 flex-1 bg-transparent text-[13px] font-medium text-ink outline-none placeholder:text-faint md:text-sm [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                clearQuery();
                setSearchOpen(false);
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              title="Clear search"
              className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-white/10 hover:text-ink"
            >
              <XIcon className="h-4 w-4" />
            </button>
          ) : (
            <kbd className="hidden shrink-0 rounded border border-line bg-bg/60 px-1.5 py-0.5 text-[11px] font-semibold text-faint lg:inline-block">
              /
            </kbd>
          )}
        </div>

        {searchOpen && query.trim() ? (
          <div
            id="instant-search-results"
            aria-label="Instant search results"
            className="animate-pop absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-xl border border-line bg-card shadow-elevated"
          >
            <div className="max-h-[min(68vh,480px)] overflow-y-auto p-1.5">
              {searching && !results ? (
                <div className="flex items-center gap-2.5 px-3 py-4 text-xs font-semibold text-muted">
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-accent-soft"
                  />
                  Searching songs, artists, albums and playlists…
                </div>
              ) : results ? (
                <>
                  {quickTotal === 0 ? (
                    <div className="px-3 py-4 text-xs leading-relaxed text-muted">
                      No quick matches for “{query.trim()}”. Press Enter to search every source,
                      including YouTube, Audius and audiobooks.
                    </div>
                  ) : null}

                  {quickTracks.length > 0 ? (
                    <DropdownGroup label="Songs">
                      {quickTracks.map((track) => (
                        <DropdownRow
                          key={track.id}
                          title={track.title}
                          subtitle={`${track.artist} · ${sourceName(track.source)}`}
                          art={artForTrack(track)}
                          onOpen={() => {
                            closeSearch();
                            playCollection([track.id], {
                              label: `${track.title} — ${track.artist}`,
                            });
                          }}
                          onPlay={() => {
                            closeSearch();
                            playCollection([track.id], {
                              label: `${track.title} — ${track.artist}`,
                            });
                          }}
                          playLabel={`Play ${track.title}`}
                        />
                      ))}
                    </DropdownGroup>
                  ) : null}

                  {quickArtists.length > 0 ? (
                    <DropdownGroup label="Artists">
                      {quickArtists.map((artist) => (
                        <DropdownRow
                          key={artist.id}
                          title={artist.name}
                          subtitle={artist.listeners || 'Artist'}
                          art={artist.art}
                          round
                          onOpen={() => {
                            closeSearch();
                            navigate({ type: 'artist', id: artist.id });
                          }}
                          onPlay={() => {
                            closeSearch();
                            void playArtist(artist.id, { label: artist.name });
                          }}
                          playLabel={`Play songs by ${artist.name}`}
                        />
                      ))}
                    </DropdownGroup>
                  ) : null}

                  {quickAlbums.length > 0 ? (
                    <DropdownGroup label="Albums">
                      {quickAlbums.map((album) => (
                        <DropdownRow
                          key={album.id}
                          title={album.title}
                          subtitle={`${album.year || 'Album'} · ${album.artist}`}
                          art={album.art}
                          onOpen={() => {
                            closeSearch();
                            navigate({ type: 'album', id: album.id });
                          }}
                          onPlay={() => {
                            closeSearch();
                            void playAlbum(album.id, { label: album.title });
                          }}
                          playLabel={`Play ${album.title}`}
                        />
                      ))}
                    </DropdownGroup>
                  ) : null}

                  {quickPlaylists.length > 0 ? (
                    <DropdownGroup label="Playlists">
                      {quickPlaylists.map((playlist) => (
                        <DropdownRow
                          key={playlist.id}
                          title={playlist.title}
                          subtitle={playlist.description || `By ${playlist.creator}`}
                          art={playlist.art}
                          onOpen={() => {
                            closeSearch();
                            navigate({ type: 'playlist', id: playlist.id });
                          }}
                          onPlay={() => {
                            closeSearch();
                            void playPlaylist(playlist.id, { label: playlist.title });
                          }}
                          playLabel={`Play ${playlist.title}`}
                        />
                      ))}
                    </DropdownGroup>
                  ) : null}
                </>
              ) : (
                <div className="px-3 py-4 text-xs text-muted">
                  Keep typing to search every source.
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-line/70 px-3 py-2 text-[11px] text-faint">
              <span className="truncate">Live from the music catalog, YouTube, Audius & Internet Archive</span>
              <span className="hidden shrink-0 items-center gap-1.5 sm:inline-flex">
                Press
                <kbd className="rounded border border-line bg-bg/60 px-1 py-px font-semibold">↵</kbd>
                to search all
              </span>
            </div>
          </div>
        ) : null}
      </form>

      {/* Right: account — Google sign-in or the signed-in member's menu */}
      <div className="flex shrink-0 items-center justify-end">
        {authUser ? (
          <ProfileMenu />
        ) : (
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={!authReady || authBusy}
            aria-label="Sign in with Google"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-ink px-2.5 text-[11px] font-extrabold text-night shadow-card transition-all duration-150 hover:bg-white active:scale-[0.97] disabled:cursor-wait disabled:opacity-70 sm:h-10 sm:gap-2.5 sm:px-4 sm:text-[13px]"
          >
            {authBusy ? (
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-night/25 border-t-night"
              />
            ) : (
              <GoogleIcon className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            )}
            <span className="whitespace-nowrap">{authBusy ? 'Signing in…' : 'Sign in with Google'}</span>
          </button>
        )}
      </div>
    </header>
  );
}
