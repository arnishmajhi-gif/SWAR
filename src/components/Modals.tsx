import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useApp } from '../store';
import { TRACKS, artForTrack, formatTime, tracksById } from '../data/catalog';
import { searchAllSources, sourceName } from '../services/musicApi';
import { BETA_FULL_MESSAGE } from '../services/cloudSync';
import type { Track } from '../types';
import { CoverArt } from './CoverArt';
import {
  CheckIcon,
  GoogleIcon,
  MusicNoteIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from './icons';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      el.getAttribute('aria-hidden') !== 'true' &&
      el.tabIndex !== -1 &&
      (el.offsetWidth > 0 || el.offsetHeight > 0),
  );
}

interface ModalProps {
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
  panelClassName?: string;
}

/**
 * Accessible modal base: scrim click and Escape close it, Tab is trapped inside
 * the panel, focus lands on the first [data-autofocus] element (or the first
 * focusable one), and focus returns to its previous home on unmount.
 */
export function Modal({ labelledBy, onClose, children, panelClassName = '' }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;

    const focusFirst = () => {
      if (!panel) return;
      const target = panel.querySelector<HTMLElement>('[data-autofocus]') ?? getFocusable(panel)[0];
      target?.focus({ preventScroll: true });
    };
    focusFirst();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const items = getFocusable(panel);
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      className="animate-fade-in fixed inset-0 z-[70] flex items-end justify-center bg-night/75 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className={`animate-slide-up relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-line bg-card pb-[env(safe-area-inset-bottom)] shadow-elevated sm:animate-pop sm:rounded-2xl ${panelClassName}`}
      >
        {children}
      </div>
    </div>
  );
}

const fieldClass =
  'mt-1.5 w-full rounded-lg border bg-bg px-3.5 text-sm font-medium text-ink outline-none transition-colors placeholder:text-faint focus:border-accent-soft focus:ring-2 focus:ring-accent/25';

/* ------------------------------ Create playlist ------------------------------ */

export function CreatePlaylistModal() {
  const { createOpen, setCreateOpen, createPlaylist, navigate } = useApp();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const titleRef = useRef<HTMLInputElement>(null);

  // Start from a blank form each time the dialog opens.
  useEffect(() => {
    if (createOpen) {
      setTitle('');
      setDescription('');
      setError('');
    }
  }, [createOpen]);

  if (!createOpen) return null;

  const close = () => setCreateOpen(false);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Give your playlist a name first.');
      titleRef.current?.focus();
      return;
    }
    const id = createPlaylist(cleanTitle, description.trim());
    setCreateOpen(false);
    navigate({ type: 'playlist', id });
  };

  return (
    <Modal labelledBy="create-playlist-title" onClose={close} panelClassName="sm:max-w-[460px]">
      <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-col">
        <div className="flex items-start justify-between gap-4 px-5 pb-2 pt-5 sm:px-6 sm:pt-6">
          <div className="min-w-0">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-accent-soft">
              Your Library
            </p>
            <h2
              id="create-playlist-title"
              className="mt-1 text-xl font-extrabold tracking-tight text-ink sm:text-2xl"
            >
              Create playlist
            </h2>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close create playlist dialog"
            title="Close"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-ink"
          >
            <XIcon className="h-[18px] w-[18px]" />
          </button>
        </div>

        <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-2 sm:px-6">
          <p className="text-[13px] leading-relaxed text-muted">
            Name it, add an optional note, then fill it with real songs from the music catalog,
            YouTube, Audius, Internet Archive or your own files.
          </p>

          <label htmlFor="playlist-title" className="mt-5 block text-xs font-bold text-ink">
            Playlist name
          </label>
          <input
            ref={titleRef}
            id="playlist-title"
            data-autofocus
            type="text"
            value={title}
            maxLength={60}
            placeholder="e.g. 2 AM Overthinking"
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'playlist-title-error' : undefined}
            onChange={(event) => {
              setTitle(event.target.value);
              if (error) setError('');
            }}
            className={`${fieldClass} h-11 ${error ? 'border-red-400/70' : 'border-line hover:border-[#303757]'}`}
          />
          <div className="mt-1.5 flex items-start justify-between gap-3">
            {error ? (
              <p id="playlist-title-error" role="alert" className="text-xs font-semibold text-red-300">
                {error}
              </p>
            ) : (
              <span className="text-xs text-faint">
                Shown in Your Library and at the top of the playlist.
              </span>
            )}
            <span className="shrink-0 text-[11px] tabular-nums text-faint">{title.length}/60</span>
          </div>

          <div className="mt-4 flex items-center justify-between">
            <label htmlFor="playlist-description" className="text-xs font-bold text-ink">
              Description <span className="font-medium text-faint">(optional)</span>
            </label>
            <span className="text-[11px] tabular-nums text-faint">{description.length}/140</span>
          </div>
          <textarea
            id="playlist-description"
            value={description}
            rows={3}
            maxLength={140}
            placeholder="What is this playlist for?"
            onChange={(event) => setDescription(event.target.value)}
            className={`${fieldClass} resize-none border-line py-2.5 leading-relaxed hover:border-[#303757]`}
          />
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-line/70 px-5 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={close}
            className="inline-flex h-11 items-center justify-center rounded-full border border-line px-5 text-sm font-bold text-ink transition-colors duration-150 hover:bg-hover"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-extrabold text-night shadow-glow transition-all duration-200 hover:bg-accent-soft active:scale-[0.98]"
          >
            <PlusIcon className="h-[18px] w-[18px]" />
            Create playlist
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------ Add tracks ------------------------------ */

const RECENT_LIMIT = 80;

export function AddTracksModal() {
  const {
    addTracksPlaylistId,
    customPlaylists,
    closeAddTracks,
    addTrackToPlaylist,
    notify,
    catalogVersion,
  } = useApp();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchedFor, setSearchedFor] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    setQuery('');
    setResults([]);
    setSearching(false);
    setSearchedFor('');
    seqRef.current += 1;
  }, [addTracksPlaylistId]);

  const needle = query.trim();

  // Debounced live search across every source whenever the modal is open.
  useEffect(() => {
    if (!addTracksPlaylistId) return undefined;
    seqRef.current += 1;
    const seq = seqRef.current;
    if (!needle) {
      setResults([]);
      setSearching(false);
      setSearchedFor('');
      return undefined;
    }
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchAllSources(needle)
        .then((data) => {
          if (seqRef.current !== seq) return;
          const merged: Track[] = [];
          const seen = new Set<string>();
          for (const track of [...data.tracks, ...data.youtube, ...data.audius]) {
            if (!track || seen.has(track.id)) continue;
            seen.add(track.id);
            merged.push(track);
          }
          setResults(merged);
          setSearchedFor(needle);
          setSearching(false);
        })
        .catch(() => {
          if (seqRef.current !== seq) return;
          setResults([]);
          setSearchedFor(needle);
          setSearching(false);
        });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [addTracksPlaylistId, needle]);

  const playlist = addTracksPlaylistId
    ? customPlaylists.find((item) => item.id === addTracksPlaylistId)
    : undefined;

  // Latest catalog entries first for the empty-query browse list.
  const recent = useMemo(() => {
    void catalogVersion;
    return [...TRACKS].reverse().slice(0, RECENT_LIMIT);
  }, [catalogVersion]);

  const shown = useMemo(() => {
    if (!needle) return recent;
    return results.map((track) => tracksById[track.id] ?? track).slice(0, 60);
  }, [needle, recent, results]);

  if (!addTracksPlaylistId || !playlist) return null;

  const playlistTrackIds = Array.isArray(playlist.trackIds) ? playlist.trackIds : [];
  const inPlaylist = new Set(playlistTrackIds);
  const count = playlistTrackIds.length;
  const waiting = Boolean(needle) && (searching || searchedFor !== needle);

  return (
    <Modal labelledBy="add-tracks-title" onClose={closeAddTracks} panelClassName="sm:max-w-lg">
      <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-5 sm:px-6 sm:pt-6">
        <div className="min-w-0">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-accent-soft">
            Add tracks to
          </p>
          <h2
            id="add-tracks-title"
            className="mt-1 truncate text-xl font-extrabold tracking-tight text-ink"
          >
            {playlist.title}
          </h2>
        </div>
        <button
          type="button"
          onClick={closeAddTracks}
          aria-label="Close add tracks dialog"
          title="Close"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-ink"
        >
          <XIcon className="h-[18px] w-[18px]" />
        </button>
      </div>

      <div className="px-5 sm:px-6">
        <div className="flex h-11 items-center gap-2.5 rounded-full border border-line bg-bg px-4 transition-colors duration-150 focus-within:border-accent-soft/70">
          <SearchIcon className="h-[18px] w-[18px] shrink-0 text-muted" />
          <input
            ref={searchRef}
            data-autofocus
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search live songs, artists or albums"
            aria-label="Search live songs, artists or albums"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent text-sm font-medium text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                searchRef.current?.focus();
              }}
              aria-label="Clear search"
              title="Clear search"
              className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-white/10 hover:text-ink"
            >
              <XIcon className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      <p className="px-5 pb-1 pt-2.5 text-[11px] font-medium text-faint sm:px-6" aria-live="polite">
        {needle
          ? waiting
            ? `Searching live sources for “${needle}”…`
            : `${shown.length} ${shown.length === 1 ? 'song' : 'songs'} found for “${needle}”`
          : `Browse ${recent.length === 0 ? 'the catalog' : `the latest ${recent.length}`} songs from every source`}
      </p>

      <div
        role="list"
        aria-label="Songs you can add"
        aria-busy={waiting}
        className="scroll-area max-h-[min(48dvh,400px)] min-h-0 flex-1 overflow-y-auto px-3 py-1.5 sm:px-4"
      >
        {waiting ? (
          <div className="flex flex-col items-center px-4 py-10 text-center">
            <span
              aria-hidden="true"
              className="h-7 w-7 animate-spin rounded-full border-2 border-line border-t-accent-soft"
            />
            <p className="mt-3 text-sm font-bold text-ink">Searching every source…</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              The music catalog, YouTube, Audius and Internet Archive
            </p>
          </div>
        ) : shown.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-10 text-center">
            <span className="grid h-12 w-12 place-items-center rounded-full border border-line bg-bg text-muted">
              <MusicNoteIcon className="h-5 w-5" />
            </span>
            <p className="mt-3 text-sm font-bold text-ink">
              {needle ? `No songs match “${needle}”` : 'No songs registered yet'}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {needle
                ? 'Try another title, artist or album — or a different spelling.'
                : 'Search for a song above, or play something from Home and Search first.'}
            </p>
            {needle ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  searchRef.current?.focus();
                }}
                className="mt-4 inline-flex h-9 items-center justify-center rounded-full border border-line px-4 text-[13px] font-bold text-ink transition-colors hover:bg-hover"
              >
                Clear search
              </button>
            ) : null}
          </div>
        ) : (
          shown.map((track, index) => {
            const added = inPlaylist.has(track.id);
            return (
              <div
                key={track.id}
                role="listitem"
                className="flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors duration-150 hover:bg-hover/70"
              >
                <span className="h-10 w-10 shrink-0 overflow-hidden rounded-md bg-bg shadow-card">
                  <CoverArt art={artForTrack(track, index)} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold leading-snug text-ink">
                    {track.title}
                  </span>
                  <span className="mt-0.5 block truncate text-xs leading-snug text-muted">
                    {track.artist} · {sourceName(track.source) || track.album}
                  </span>
                </span>
                <span className="hidden shrink-0 text-[11px] tabular-nums text-faint sm:block">
                  {track.duration > 0 ? formatTime(track.duration) : '—'}
                </span>
                <button
                  type="button"
                  disabled={added}
                  onClick={() => {
                    addTrackToPlaylist(playlist.id, track.id);
                    notify(`Added “${track.title}” to ${playlist.title}`);
                  }}
                  aria-label={
                    added
                      ? `${track.title} is already in ${playlist.title}`
                      : `Add ${track.title} to ${playlist.title}`
                  }
                  className={`inline-flex h-8 w-[78px] shrink-0 items-center justify-center gap-1 rounded-full border text-xs font-bold transition-colors duration-150 ${
                    added
                      ? 'cursor-default border-line/70 bg-transparent text-muted'
                      : 'border-accent/45 bg-accent/15 text-accent-soft hover:border-accent hover:bg-accent hover:text-night'
                  }`}
                >
                  {added ? (
                    <>
                      <CheckIcon className="h-3.5 w-3.5" />
                      Added
                    </>
                  ) : (
                    <>
                      <PlusIcon className="h-3.5 w-3.5" />
                      Add
                    </>
                  )}
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="mt-1 flex items-center justify-between gap-3 border-t border-line/70 px-5 py-3.5 sm:px-6">
        <p className="min-w-0 truncate text-xs text-muted">
          <span className="font-bold text-ink">{count}</span> {count === 1 ? 'song' : 'songs'} in
          this playlist
        </p>
        <button
          type="button"
          onClick={closeAddTracks}
          className="inline-flex h-10 shrink-0 items-center justify-center rounded-full bg-accent px-6 text-sm font-extrabold text-night shadow-glow transition-all duration-200 hover:bg-accent-soft active:scale-[0.98]"
        >
          Done
        </button>
      </div>
    </Modal>
  );
}

/* ------------------------------ Account / sign-in gate ------------------------------ */

const PERKS = [
  'Stream every song, album, audiobook chapter and Quick Pick',
  'Like songs and build custom playlists that stay saved',
  'Cloud sync your library and last 100 plays across devices',
] as const;

export function AuthModal() {
  const {
    authModal,
    authBusy,
    authError,
    authUser,
    signInWithGoogle,
    closeAuthModal,
  } = useApp();

  if (!authModal) return null;
  // Already signed in — the modal closes itself right after registration.
  if (authModal === 'signin' && authUser) return null;

  const betaFull = authModal === 'beta-full';

  // Exact `[error.code] - error.message` from Google/Firebase/Firestore.
  const errorBanner = authError ? (
    <p
      role="alert"
      className="mt-3 break-words rounded-lg border border-red-400/40 bg-red-500/10 px-3.5 py-2.5 text-xs font-semibold leading-relaxed text-red-200"
    >
      {authError}
    </p>
  ) : null;

  return (
    <Modal
      labelledBy={betaFull ? 'beta-full-title' : 'auth-modal-title'}
      onClose={closeAuthModal}
      panelClassName="sm:max-w-[440px]"
    >
      <div className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-20 -top-24 h-56 w-56 rounded-full bg-accent/25 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-16 h-52 w-52 rounded-full bg-highlight/25 blur-3xl"
        />

        <div className="relative flex items-start justify-between gap-4 px-5 pb-2 pt-5 sm:px-6 sm:pt-6">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/swar-logo.png"
              alt="SWAR"
              className="h-11 w-11 shrink-0 rounded-full object-cover shadow-[0_0_16px_rgba(59,130,246,0.28)]"
            />
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-accent-soft">
                {betaFull ? 'SWAR Private Beta' : 'SWAR · Free account'}
              </p>
              <h2
                id={betaFull ? 'beta-full-title' : 'auth-modal-title'}
                className="mt-0.5 text-xl font-extrabold tracking-tight text-ink sm:text-[22px]"
              >
                {betaFull ? 'Private Beta Full' : 'Continue with Google'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label={betaFull ? 'Close beta full dialog' : 'Close sign in dialog'}
            title="Close"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-ink"
          >
            <XIcon className="h-[18px] w-[18px]" />
          </button>
        </div>

        <div className="relative px-5 pb-5 pt-1 sm:px-6 sm:pb-6">
          {betaFull ? (
            <>
              <p
                role="alert"
                className="mt-2 rounded-xl border border-highlight/35 bg-highlight/10 px-4 py-3 text-sm font-bold leading-relaxed text-ink"
              >
                {BETA_FULL_MESSAGE}
              </p>
              <p className="mt-3 text-[13px] leading-relaxed text-muted">
                The free beta is capped at 700 members, and every spot is now taken. Already a
                member? Sign in with the same Google account you used before and you&apos;ll go
                straight to your library.
              </p>
              {errorBanner}
              <div className="mt-5 flex flex-col gap-2.5">
                <button
                  type="button"
                  data-autofocus
                  onClick={() => void signInWithGoogle()}
                  disabled={authBusy}
                  className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-full border border-line bg-bg px-5 text-sm font-extrabold text-ink transition-colors duration-150 hover:border-accent-soft/60 hover:bg-hover disabled:cursor-wait disabled:opacity-70"
                >
                  <GoogleIcon className="h-[18px] w-[18px]" />
                  {authBusy ? 'Checking your account…' : 'I already have an account'}
                </button>
                <button
                  type="button"
                  onClick={closeAuthModal}
                  className="inline-flex h-10 w-full items-center justify-center rounded-full px-5 text-[13px] font-bold text-muted transition-colors hover:bg-hover hover:text-ink"
                >
                  Back to browsing
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                Free sign-in is required to stream and save playlists. You can browse Home, Search
                and audiobooks freely — sign in with Google to press play.
              </p>

              <ul className="mt-4 space-y-2.5 rounded-xl border border-line bg-bg/70 p-4">
                {PERKS.map((perk) => (
                  <li key={perk} className="flex items-start gap-2.5 text-[13px] font-semibold text-ink">
                    <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent/15 text-accent-soft">
                      <CheckIcon className="h-3.5 w-3.5" />
                    </span>
                    <span className="leading-snug">{perk}</span>
                  </li>
                ))}
              </ul>

              {errorBanner}

              <div className="mt-5 flex flex-col gap-2.5">
                <button
                  type="button"
                  data-autofocus
                  onClick={() => void signInWithGoogle()}
                  disabled={authBusy}
                  className="inline-flex h-12 w-full items-center justify-center gap-3 rounded-full bg-ink px-5 text-sm font-extrabold text-night shadow-elevated transition-all duration-200 hover:bg-white active:scale-[0.98] disabled:cursor-wait disabled:opacity-80"
                >
                  {authBusy ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="h-4 w-4 animate-spin rounded-full border-2 border-night/25 border-t-night"
                      />
                      Signing you in…
                    </>
                  ) : (
                    <>
                      <GoogleIcon className="h-5 w-5" />
                      Continue with Google
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={closeAuthModal}
                  className="inline-flex h-10 w-full items-center justify-center rounded-full px-5 text-[13px] font-bold text-muted transition-colors hover:bg-hover hover:text-ink"
                >
                  Maybe later
                </button>
              </div>

              <p className="mt-3 text-center text-[11px] leading-relaxed text-faint">
                Free while the private beta is open — 700 member spots. We only read your Google
                name, email and avatar.
              </p>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
