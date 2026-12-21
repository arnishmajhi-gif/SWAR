import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react';
import { useApp } from '../store';
import { artForId, artForTrack, formatTime, tracksById } from '../data/catalog';
import {
  EXPLORE_MOODS,
  searchAllSources,
  searchAudiobooks,
  searchAudius,
  searchYouTube,
  type SearchAllResult,
} from '../services/musicApi';
import type { Art, Playlist, SearchFilter, SearchSource, Track } from '../types';
import { CoverArt } from '../components/CoverArt';
import { CardPlayButton, HeartButton } from '../components/controls';
import { TrackDownloadButton } from '../components/DownloadControls';
import { AudiobookHub } from '../components/AudiobookHub';
import { CollectionCard } from '../components/cards';
import { Shelf } from '../components/Shelf';
import { TrackList } from '../components/TrackList';
import { PlayIcon, PlusIcon, SearchIcon, SparkleIcon } from '../components/icons';

type PillKey =
  | 'all'
  | 'songs'
  | 'albums'
  | 'playlists'
  | 'artists'
  | 'youtube'
  | 'audius'
  | 'audiobooks'
  | 'local';

interface SearchPill {
  key: PillKey;
  label: string;
  source: SearchSource;
  filter: SearchFilter;
}

/** One merged row of source + result-type pills (no double filter boxes). */
const PILLS: SearchPill[] = [
  { key: 'all', label: 'All', source: 'all', filter: 'all' },
  { key: 'songs', label: 'Songs', source: 'all', filter: 'tracks' },
  { key: 'albums', label: 'Albums', source: 'all', filter: 'albums' },
  { key: 'playlists', label: 'Playlists', source: 'all', filter: 'playlists' },
  { key: 'artists', label: 'Artists', source: 'all', filter: 'artists' },
  { key: 'youtube', label: 'YouTube / Viral', source: 'youtube', filter: 'all' },
  { key: 'audius', label: 'Audius', source: 'audius', filter: 'all' },
  { key: 'audiobooks', label: 'Audiobooks', source: 'audiobooks', filter: 'all' },
  { key: 'local', label: 'Local', source: 'local', filter: 'all' },
];

function activePillKey(source: SearchSource, filter: SearchFilter): PillKey {
  if (source !== 'all') return source;
  if (filter === 'tracks') return 'songs';
  return filter;
}

const DEFAULT_YOUTUBE_QUERY = 'slowed reverb viral hits';
const DEFAULT_AUDIUS_QUERY = 'lofi chill';
const SUGGESTIONS = [
  'trending viral songs',
  'arijit singh',
  'slowed + reverb',
  'lofi chill',
  'audiobooks',
  'punjabi hits',
];

interface TopResult {
  kind: 'artist' | 'playlist' | 'album' | 'track';
  kindLabel: string;
  id: string;
  title: string;
  subtitle: string;
  art: Art;
  round: boolean;
  track?: Track;
}

function mergeUniqueTracks(...lists: Track[][]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const list of lists) {
    for (const track of list) {
      if (!track || seen.has(track.id)) continue;
      seen.add(track.id);
      out.push(track);
    }
  }
  return out;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Exact matches beat prefix matches, prefix beats substring, substrings beat token overlap. */
function matchScore(value: string, query: string): number {
  const text = normalizeText(value);
  if (!text || !query) return 0;
  if (text === query) return 1000;
  if (text.startsWith(query)) return 820;
  if (text.includes(query)) return 620;
  const tokens = query.split(' ').filter(Boolean);
  const textTokens = new Set(text.split(' '));
  const hits = tokens.filter((token) => textTokens.has(token)).length;
  return hits > 0 ? 260 + (hits / tokens.length) * 220 : 0;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? '' : '';
  return `${first}${last}`.toUpperCase();
}

/**
 * Picks the top result by relevance. Songs and artists get a small priority
 * bump so an exact/closest song or artist always beats an unrelated playlist.
 */
function buildTopResult(result: SearchAllResult, query: string): TopResult | null {
  const q = normalizeText(query);
  const tracks = mergeUniqueTracks(
    result.tracks ?? [],
    result.youtube ?? [],
    result.audius ?? [],
  );
  const artists = Array.isArray(result.artists) ? result.artists : [];
  const albums = Array.isArray(result.albums) ? result.albums : [];
  const playlists = Array.isArray(result.playlists) ? result.playlists : [];
  const candidates: { score: number; top: TopResult }[] = [];

  if (q) {
    for (const track of tracks) {
      const raw = Math.max(
        matchScore(track.title, q),
        matchScore(track.artist, q) * 0.78,
        matchScore(track.album, q) * 0.5,
      );
      if (raw <= 0) continue;
      candidates.push({
        score: raw + 40,
        top: {
          kind: 'track',
          kindLabel: 'Song',
          id: track.id,
          title: track.title,
          subtitle: track.artist,
          art: artForTrack(track),
          round: false,
          track,
        },
      });
    }
    for (const artist of artists) {
      const raw = matchScore(artist.name, q);
      if (raw <= 0) continue;
      candidates.push({
        score: raw + 30,
        top: {
          kind: 'artist',
          kindLabel: 'Artist',
          id: artist.id,
          title: artist.name,
          subtitle: artist.listeners || 'Artist',
          art: artist.art,
          round: true,
        },
      });
    }
    for (const album of albums) {
      const raw = Math.max(matchScore(album.title, q), matchScore(album.artist, q) * 0.55);
      if (raw <= 0) continue;
      candidates.push({
        score: raw + 12,
        top: {
          kind: 'album',
          kindLabel: 'Album',
          id: album.id,
          title: album.title,
          subtitle: album.artist || 'Album',
          art: album.art,
          round: false,
        },
      });
    }
    for (const playlist of playlists) {
      const raw = Math.max(
        matchScore(playlist.title, q),
        matchScore(playlist.description ?? '', q) * 0.45,
      );
      if (raw <= 0) continue;
      candidates.push({
        score: raw + 8,
        top: {
          kind: 'playlist',
          kindLabel: 'Playlist',
          id: playlist.id,
          title: playlist.title,
          subtitle: playlist.creator || 'Playlist',
          art: playlist.art,
          round: false,
        },
      });
    }
    candidates.sort((a, b) => b.score - a.score);
    if (candidates[0]) return candidates[0].top;
  }

  // No textual match at all — still surface the first playable result.
  const track = tracks[0];
  if (track) {
    return {
      kind: 'track',
      kindLabel: 'Song',
      id: track.id,
      title: track.title,
      subtitle: track.artist,
      art: artForTrack(track),
      round: false,
      track,
    };
  }
  const artist = artists[0];
  if (artist) {
    return {
      kind: 'artist',
      kindLabel: 'Artist',
      id: artist.id,
      title: artist.name,
      subtitle: artist.listeners || 'Artist',
      art: artist.art,
      round: true,
    };
  }
  const album = albums[0];
  if (album) {
    return {
      kind: 'album',
      kindLabel: 'Album',
      id: album.id,
      title: album.title,
      subtitle: album.artist || 'Album',
      art: album.art,
      round: false,
    };
  }
  const playlist = playlists[0];
  if (playlist) {
    return {
      kind: 'playlist',
      kindLabel: 'Playlist',
      id: playlist.id,
      title: playlist.title,
      subtitle: playlist.creator || 'Playlist',
      art: playlist.art,
      round: false,
    };
  }
  return null;
}

function SectionHeader({
  title,
  hint,
  onShowAll,
}: {
  title: string;
  hint?: string;
  onShowAll?: () => void;
}) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-4">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-xl font-extrabold tracking-[-0.02em] text-ink sm:text-[22px]">
          {title}
        </h2>
        {hint ? <span className="text-xs font-semibold text-faint">{hint}</span> : null}
      </div>
      {onShowAll ? (
        <button
          type="button"
          onClick={onShowAll}
          className="shrink-0 rounded-full px-2 py-1 text-xs font-bold text-muted transition-colors hover:bg-hover hover:text-ink"
        >
          Show all
        </button>
      ) : null}
    </div>
  );
}

/** Borderless, header-free song rows used beside the Top result and in result lists. */
function CompactSongs({ tracks, label }: { tracks: Track[]; label: string }) {
  const { playTrackInList, navigate } = useApp();
  const ids = tracks.map((track) => track.id);
  if (tracks.length === 0) return null;

  return (
    <div role="list" aria-label={label} className="flex flex-col">
      {tracks.map((track) => (
        <div
          key={track.id}
          role="listitem"
          onClick={(event) => {
            const target = event.target as HTMLElement;
            if (target.closest('button, a, input, [role="button"]')) return;
            playTrackInList(ids, track.id, label);
          }}
          className="group flex cursor-pointer touch-manipulation items-center gap-3 rounded-md px-2 py-1.5 transition-colors duration-150 hover:bg-white/[0.055]"
        >
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              playTrackInList(ids, track.id, label);
            }}
            aria-label={`Play ${track.title} by ${track.artist}`}
            title={`Play ${track.title}`}
            className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md bg-bg shadow-card"
          >
            <CoverArt art={artForTrack(track)} />
            <span
              aria-hidden="true"
              className="absolute inset-0 grid place-items-center bg-black/45 text-ink opacity-0 transition-opacity duration-150 group-hover:opacity-100"
            >
              <PlayIcon className="h-4 w-4 translate-x-[1px]" />
            </span>
          </button>

          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                playTrackInList(ids, track.id, label);
              }}
              className="block max-w-full truncate text-left text-sm font-semibold leading-snug text-ink transition-colors hover:underline"
            >
              {track.title}
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                navigate({ type: 'artist', id: track.artistId });
              }}
              className="mt-0.5 block max-w-full truncate text-left text-xs text-muted transition-colors hover:text-ink hover:underline"
            >
              {track.artist}
            </button>
          </div>

          <TrackDownloadButton
            track={track}
            size="sm"
            className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          />
          <HeartButton
            trackId={track.id}
            size="sm"
            labelMode="short"
            className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          />
          <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted">
            {track.duration > 0 ? formatTime(track.duration) : '—'}
          </span>
        </div>
      ))}
    </div>
  );
}

function LoadingState({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center rounded-xl border border-line/70 bg-card/50 px-6 py-14 text-center"
    >
      <span
        aria-hidden="true"
        className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent-soft"
      />
      <p className="mt-4 text-sm font-bold text-ink">{label}</p>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted">
        Results stream live from the music catalog, YouTube, Audius and Internet Archive.
      </p>
    </div>
  );
}

function ResultEmpty({
  title,
  message,
  actionLabel,
  onAction,
  children,
}: {
  title: string;
  message: string;
  actionLabel: string;
  onAction: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line bg-card/50 px-6 py-12 text-center">
      <span className="accent-gradient grid h-12 w-12 place-items-center rounded-full text-white shadow-glow">
        <SearchIcon className="h-5 w-5" />
      </span>
      <h3 className="mt-4 break-words text-lg font-extrabold text-ink">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{message}</p>
      <button
        type="button"
        onClick={onAction}
        className="mt-5 inline-flex h-10 items-center justify-center rounded-full border border-line bg-white/[0.03] px-5 text-sm font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
      >
        {actionLabel}
      </button>
      {children ? (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{children}</div>
      ) : null}
    </div>
  );
}

function SuggestionChips({ onPick }: { onPick: (value: string) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <span className="text-xs font-semibold text-faint">Try:</span>
      {SUGGESTIONS.map((value) => (
        <button
          key={value}
          type="button"
          onClick={() => onPick(value)}
          className="inline-flex h-8 items-center rounded-full border border-line bg-card px-3.5 text-xs font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
        >
          {value}
        </button>
      ))}
    </div>
  );
}

export function SearchView() {
  const {
    query,
    setQuery,
    clearQuery,
    searchFilter,
    setSearchFilter,
    navigate,
    playCollection,
    playPlaylist,
    playAlbum,
    playArtist,
    localTracks,
    addLocalFiles,
  } = useApp();

  const [source, setSource] = useState<SearchSource>('all');
  const [allData, setAllData] = useState<SearchAllResult | null>(null);
  const [ytTracks, setYtTracks] = useState<Track[]>([]);
  const [audiusTracks, setAudiusTracks] = useState<Track[]>([]);
  const [books, setBooks] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchedKey, setSearchedKey] = useState('');
  const [searchNonce, setSearchNonce] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const trimmed = query.trim();
  const lower = trimmed.toLowerCase();

  const activeQuery =
    source === 'youtube'
      ? trimmed || DEFAULT_YOUTUBE_QUERY
      : source === 'audius'
        ? trimmed || DEFAULT_AUDIUS_QUERY
        : trimmed;

  const currentKey = `${source}|${source === 'local' ? '' : activeQuery.toLowerCase()}`;
  const ready = searchedKey === currentKey && !loading;

  /* Keep the browse screen on "All" whenever the query is empty. */
  useEffect(() => {
    if (!trimmed && source === 'all' && searchFilter !== 'all') {
      setSearchFilter('all');
    }
  }, [trimmed, source, searchFilter, setSearchFilter]);

  /* ----------------------------- Debounced live search ----------------------------- */
  useEffect(() => {
    if ((source === 'all' || source === 'audiobooks') && !trimmed) {
      setLoading(false);
      // Audiobooks browse mode renders the 12-shelf hub instead of search results.
      setSearchedKey(source === 'all' ? '' : currentKey);
      return undefined;
    }
    if (source === 'local') {
      setLoading(false);
      setSearchedKey(currentKey);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      const run = async () => {
        if (source === 'all') {
          const result = await searchAllSources(trimmed);
          if (cancelled) return;
          setAllData(result);
        } else if (source === 'youtube') {
          const list = await searchYouTube(trimmed || DEFAULT_YOUTUBE_QUERY, 24);
          if (cancelled) return;
          setYtTracks(list);
        } else if (source === 'audius') {
          const list = await searchAudius(trimmed || DEFAULT_AUDIUS_QUERY, 24);
          if (cancelled) return;
          setAudiusTracks(list);
        } else {
          const list = await searchAudiobooks(trimmed, 16);
          if (cancelled) return;
          setBooks(list);
        }
        if (cancelled) return;
        setSearchedKey(currentKey);
        setLoading(false);
      };
      run().catch(() => {
        if (cancelled) return;
        if (source === 'all') setAllData(null);
        else if (source === 'youtube') setYtTracks([]);
        else if (source === 'audius') setAudiusTracks([]);
        else setBooks([]);
        setSearchedKey(currentKey);
        setLoading(false);
      });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [source, trimmed, currentKey, searchNonce]);

  /* ----------------------------- Derived result sets ----------------------------- */
  const result = ready && source === 'all' ? allData : null;
  const saavnTracks = result?.tracks ?? [];
  const youtube = result?.youtube ?? [];
  const audius = result?.audius ?? [];
  const mergedTracks = useMemo(
    () => mergeUniqueTracks(saavnTracks, youtube, audius),
    [saavnTracks, youtube, audius],
  );
  const playlists = result?.playlists ?? [];
  const artists = result?.artists ?? [];
  const albums = result?.albums ?? [];
  const total = mergedTracks.length + playlists.length + artists.length + albums.length;
  const top = result ? buildTopResult(result, trimmed) : null;

  const localFiltered = useMemo(() => {
    if (source !== 'local') return [];
    if (!lower) return localTracks;
    return localTracks.filter((track) =>
      `${track.title} ${track.artist} ${track.album}`.toLowerCase().includes(lower),
    );
  }, [source, lower, localTracks]);

  const openTop = () => {
    if (!top) return;
    if (top.kind === 'artist') {
      navigate({ type: 'artist', id: top.id });
    } else if (top.kind === 'playlist') {
      navigate({ type: 'playlist', id: top.id });
    } else if (top.kind === 'album') {
      navigate({ type: 'album', id: top.id });
    } else {
      const track = top.track ?? tracksById[top.id];
      if (track) playCollection([track.id], { label: `${track.title} — ${track.artist}` });
    }
  };

  const playTop = () => {
    if (!top) return;
    if (top.kind === 'artist') {
      void playArtist(top.id, { label: top.title });
    } else if (top.kind === 'playlist') {
      void playPlaylist(top.id, { label: top.title });
    } else if (top.kind === 'album') {
      void playAlbum(top.id, { label: top.title });
    } else {
      const track = top.track ?? tracksById[top.id];
      if (track) playCollection([track.id], { label: `${track.title} — ${track.artist}` });
    }
  };

  const openPlaylist = (playlist: Playlist) => navigate({ type: 'playlist', id: playlist.id });
  const playPlaylistCard = (playlist: Playlist) =>
    void playPlaylist(playlist.id, { label: playlist.title });

  const priorityPlaylists = useMemo(() => {
    if (!result) return [] as Playlist[];
    const all = Array.isArray(result.playlists) ? result.playlists : [];
    // Keep the most relevant playlist for the typed query at the front.
    const exact = all.filter(
      (p) =>
        (p.title ?? '').toLowerCase().includes(lower) ||
        (p.description ?? '').toLowerCase().includes(lower),
    );
    const rest = all.filter((p) => !exact.includes(p));
    return [...exact, ...rest];
  }, [result, lower]);

  const onPickSuggestion = (value: string) => {
    setQuery(value);
    if (source === 'local') setSource('all');
  };

  const onPickLocalFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files && files.length > 0) addLocalFiles(files);
    event.target.value = '';
  };

  /* ----------------------------- Single merged pill row ----------------------------- */
  const activePill = activePillKey(source, searchFilter);

  const selectPill = (pill: SearchPill) => {
    if (!trimmed && pill.source === 'all') {
      setSource('all');
      setSearchFilter('all');
      return;
    }
    setSource(pill.source);
    setSearchFilter(pill.filter);
  };

  const pills = (
    <div
      role="tablist"
      aria-label="Search filters and sources"
      className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
    >
      {PILLS.map((pill) => {
        const active = activePill === pill.key;
        return (
          <button
            key={pill.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => selectPill(pill)}
            className={`inline-flex h-9 shrink-0 items-center rounded-full px-4 text-xs font-bold transition-colors duration-150 ${
              active
                ? 'bg-accent text-night shadow-glow'
                : 'border border-line bg-card text-muted hover:border-accent-soft/40 hover:bg-hover hover:text-ink'
            }`}
          >
            {pill.label}
          </button>
        );
      })}
    </div>
  );

  /* ----------------------------- Browse (empty query, All tab) ----------------------------- */
  if (!trimmed && source === 'all') {
    return (
      <div className="animate-fade-in px-4 pb-14 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-7 xl:px-10">
        <div className="mb-4">
          <h1 className="text-[26px] font-extrabold tracking-[-0.03em] text-ink sm:text-[32px]">
            Search
          </h1>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted">
            Type in the search bar to pull real songs, albums, artists, playlists and audiobooks
            live — or jump straight into a source or mood below.
          </p>
        </div>
        {pills}

        <h2 className="mb-4 mt-7 flex items-center gap-2 text-xl font-extrabold tracking-[-0.02em] text-ink">
          <SparkleIcon className="h-5 w-5 text-accent-soft" />
          Browse all
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {EXPLORE_MOODS.map((mood) => (
            <button
              key={mood.label}
              type="button"
              onClick={() => setQuery(mood.query)}
              aria-label={`Search ${mood.label} playlists`}
              className="group relative aspect-[16/10] overflow-hidden rounded-xl border border-line text-left shadow-card transition duration-200 hover:border-accent-soft/40 hover:shadow-elevated sm:aspect-[16/9]"
            >
              <CoverArt
                art={artForId(`explore:${mood.label}`)}
                className="absolute inset-0 h-full w-full opacity-80 transition-transform duration-500 group-hover:scale-105"
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-tr from-bg/90 via-bg/35 to-transparent"
              />
              <span className="absolute inset-x-3 bottom-3 sm:inset-x-4 sm:bottom-4">
                <span className="block text-[10px] font-bold uppercase tracking-[0.18em] text-accent-soft">
                  Mood
                </span>
                <span className="mt-0.5 block text-lg font-extrabold text-ink sm:text-xl">
                  {mood.label}
                </span>
              </span>
              <span
                aria-hidden="true"
                className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-bg/40 text-ink opacity-0 backdrop-blur transition-opacity group-hover:opacity-100"
              >
                <SearchIcon className="h-4 w-4" />
              </span>
            </button>
          ))}
        </div>

        <div className="mt-7 flex justify-center sm:justify-start">
          <SuggestionChips onPick={onPickSuggestion} />
        </div>

        <div className="mt-8 rounded-xl border border-line/70 bg-card/50 p-5 sm:p-6">
          <h2 className="text-base font-extrabold text-ink">Every pill streams something real</h2>
          <ul className="mt-2 grid gap-1.5 text-sm leading-relaxed text-muted sm:grid-cols-2">
            <li>
              <span className="font-bold text-ink">All</span> — music catalog songs, albums, artists
              and playlists, with automatic YouTube and Audius results when relevant.
            </li>
            <li>
              <span className="font-bold text-ink">Songs / Albums / Playlists / Artists</span> —
              narrows the unified search to that exact kind of result.
            </li>
            <li>
              <span className="font-bold text-ink">YouTube / Viral</span> — slowed + reverb,
              mashups, remixes and video-only tracks via public Piped / Invidious mirrors.
            </li>
            <li>
              <span className="font-bold text-ink">Audius</span> — independent electronic, lo-fi,
              house, hip-hop and ambient releases streaming from the Audius network.
            </li>
            <li>
              <span className="font-bold text-ink">Audiobooks</span> — 12 curated shelves and famous
              author spotlights with free public-domain books from Internet Archive, chapter by
              chapter.
            </li>
            <li>
              <span className="font-bold text-ink">Local</span> — MP3, WAV, OGG and FLAC files from
              this device. They never leave your browser.
            </li>
          </ul>
        </div>
      </div>
    );
  }

  /* ----------------------------- Header text ----------------------------- */
  const displayQuery =
    source === 'audiobooks' && !trimmed
      ? 'Audiobooks'
      : source === 'local' && !trimmed
        ? 'All local files'
        : activeQuery;
  const showQuotes = !(source === 'audiobooks' && !trimmed) && !(source === 'local' && !trimmed);

  let statusLine = '';
  if (source === 'all' && ready) {
    statusLine = `${total} ${total === 1 ? 'result' : 'results'} across songs, albums, artists and playlists`;
  } else if (source === 'youtube' && ready) {
    statusLine = `${ytTracks.length} YouTube ${ytTracks.length === 1 ? 'result' : 'results'}`;
  } else if (source === 'audius' && ready) {
    statusLine = `${audiusTracks.length} Audius ${audiusTracks.length === 1 ? 'track' : 'tracks'}`;
  } else if (source === 'audiobooks') {
    statusLine = !trimmed
      ? '12 curated shelves'
      : ready
        ? `${books.length} ${books.length === 1 ? 'audiobook' : 'audiobooks'}`
        : '';
  } else if (source === 'local') {
    statusLine =
      localTracks.length === 0
        ? 'No local files yet'
        : `${localFiltered.length} of ${localTracks.length} local ${localTracks.length === 1 ? 'file' : 'files'}`;
  }

  const cardsGrid = (children: ReactNode) => (
    <div className="flex flex-wrap gap-x-4 gap-y-6 sm:gap-x-5">{children}</div>
  );

  /* ----------------------------- Body ----------------------------- */
  let body: ReactNode = null;

  if (source === 'local') {
    body = (
      <section aria-label="Local files">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm leading-relaxed text-muted">
            Songs added from this device stream straight from local object URLs — nothing is
            uploaded anywhere.
          </p>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-extrabold text-night shadow-glow transition-colors duration-150 hover:bg-accent-soft"
          >
            <PlusIcon className="h-[18px] w-[18px]" />
            Add Local Songs
          </button>
        </div>

        {localTracks.length === 0 ? (
          <div className="flex flex-col items-center rounded-xl border border-dashed border-line bg-card/50 px-6 py-12 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-full border border-accent/30 bg-gradient-to-br from-accent/25 to-highlight/25 text-accent-soft">
              <PlusIcon className="h-6 w-6" />
            </span>
            <h3 className="mt-4 text-xl font-extrabold tracking-tight text-ink">
              Add music from this device
            </h3>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">
              Pick any number of MP3, WAV, OGG or FLAC files. Name them like “Artist - Title” and
              the artist and song title are filled in for you automatically.
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-extrabold text-night shadow-glow transition-colors duration-150 hover:bg-accent-soft"
            >
              <PlusIcon className="h-[18px] w-[18px]" />
              Choose audio files
            </button>
          </div>
        ) : localFiltered.length === 0 ? (
          <ResultEmpty
            title={`No local files match “${trimmed}”`}
            message="Try another title or artist, clear the search, or add more files from this device."
            actionLabel="Clear search"
            onAction={clearQuery}
          />
        ) : (
          <TrackList
            trackIds={localFiltered.map((t) => t.id)}
            label="Local Files"
            ariaLabel="Local file search results"
          />
        )}
      </section>
    );
  } else if (source === 'audiobooks' && !trimmed) {
    body = (
      <section aria-label="Audiobooks">
        <AudiobookHub compact />
      </section>
    );
  } else if (loading || !ready) {
    const loadingLabel =
      source === 'all'
        ? `Searching every source for “${trimmed}”…`
        : source === 'youtube'
          ? `Searching YouTube for “${activeQuery}”…`
          : source === 'audius'
            ? `Searching Audius for “${activeQuery}”…`
            : `Finding audiobooks${trimmed ? ` for “${trimmed}”` : ''}…`;
    body = <LoadingState label={loadingLabel} />;
  } else if (source === 'youtube') {
    body = (
      <section aria-label="YouTube results">
        <p className="mb-3 text-xs leading-relaxed text-muted">
          <span className="font-bold text-ink">YouTube / Viral Edits</span> — streams are resolved
          on demand from public Piped and Invidious mirrors when you press play.{' '}
          {!trimmed
            ? `No search yet, so here are viral picks for “${DEFAULT_YOUTUBE_QUERY}”. Type above to search YouTube directly.`
            : 'Slowed + reverb, mashups, remixes and video-only songs live here.'}
        </p>
        {ytTracks.length === 0 ? (
          <ResultEmpty
            title={`No YouTube results for “${activeQuery}”`}
            message="The public YouTube mirrors returned nothing for that query. Check the spelling, try a broader phrase, or retry in a moment."
            actionLabel="Retry YouTube search"
            onAction={() => setSearchNonce((n) => n + 1)}
          >
            <button
              type="button"
              onClick={() => setQuery('slowed + reverb mashup')}
              className="inline-flex h-8 items-center rounded-full border border-line bg-card px-3.5 text-xs font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
            >
              Try “slowed + reverb mashup”
            </button>
            <button
              type="button"
              onClick={() => setQuery('viral remix')}
              className="inline-flex h-8 items-center rounded-full border border-line bg-card px-3.5 text-xs font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
            >
              Try “viral remix”
            </button>
          </ResultEmpty>
        ) : (
          <CompactSongs tracks={ytTracks} label={`YouTube: ${activeQuery}`} />
        )}
      </section>
    );
  } else if (source === 'audius') {
    body = (
      <section aria-label="Audius results">
        <p className="mb-3 text-xs leading-relaxed text-muted">
          <span className="font-bold text-ink">Audius</span> — independent electronic, lo-fi, house,
          hip-hop and ambient music streaming directly from the Audius network.
          {!trimmed ? ` No search yet, so here are picks for “${DEFAULT_AUDIUS_QUERY}”.` : ''}
        </p>
        {audiusTracks.length === 0 ? (
          <ResultEmpty
            title={`No Audius tracks for “${activeQuery}”`}
            message="Audius came back empty for that query. Try a genre or mood such as lofi, house, electronic or hip-hop."
            actionLabel="Retry Audius search"
            onAction={() => setSearchNonce((n) => n + 1)}
          >
            <button
              type="button"
              onClick={() => setQuery('lofi chill')}
              className="inline-flex h-8 items-center rounded-full border border-line bg-card px-3.5 text-xs font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
            >
              Try “lofi chill”
            </button>
            <button
              type="button"
              onClick={() => setQuery('electronic')}
              className="inline-flex h-8 items-center rounded-full border border-line bg-card px-3.5 text-xs font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
            >
              Try “electronic”
            </button>
          </ResultEmpty>
        ) : (
          <CompactSongs tracks={audiusTracks} label={`Audius: ${activeQuery}`} />
        )}
      </section>
    );
  } else if (source === 'audiobooks') {
    body = (
      <section aria-label="Audiobooks">
        <p className="mb-4 text-xs leading-relaxed text-muted">
          <span className="font-bold text-ink">Audiobooks</span> —{' '}
          {books.length > 0
            ? `${books.length} matching ${books.length === 1 ? 'title' : 'titles'} from Internet Archive.`
            : 'free public-domain books from Internet Archive.'}{' '}
          Clear the search to browse 12 curated shelves and famous author spotlights, or open a book
          to see its chapters.
        </p>
        {books.length === 0 ? (
          <ResultEmpty
            title={
              trimmed ? `No audiobooks found for “${trimmed}”` : 'No audiobooks available right now'
            }
            message="Internet Archive returned no matching books. Try a title, author or subject such as Sherlock Holmes, Pride and Prejudice or poetry."
            actionLabel="Retry audiobook search"
            onAction={() => setSearchNonce((n) => n + 1)}
          >
            <button
              type="button"
              onClick={() => setQuery('Sherlock Holmes')}
              className="inline-flex h-8 items-center rounded-full border border-line bg-card px-3.5 text-xs font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
            >
              Try “Sherlock Holmes”
            </button>
            <button
              type="button"
              onClick={clearQuery}
              className="inline-flex h-8 items-center rounded-full border border-line bg-card px-3.5 text-xs font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
            >
              Show popular books
            </button>
          </ResultEmpty>
        ) : (
          cardsGrid(
            books.map((book) => (
              <CollectionCard
                key={book.id}
                title={book.title}
                subtitle={`${book.creator} · Audiobook`}
                art={book.art}
                onOpen={() => openPlaylist(book)}
                onPlay={() => playPlaylistCard(book)}
                playLabel={`Play audiobook ${book.title}`}
              />
            )),
          )
        )}
      </section>
    );
  } else if (result && total === 0) {
    body = (
      <div className="flex flex-col gap-6">
        <ResultEmpty
          title={`No results for “${trimmed}”`}
          message="The music catalog, YouTube and Audius had nothing for that query. Check the spelling, try a broader phrase, or search another source pill."
          actionLabel="Clear search"
          onAction={clearQuery}
        >
          <button
            type="button"
            onClick={() => setSource('youtube')}
            className="inline-flex h-8 items-center rounded-full border border-line bg-card px-3.5 text-xs font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
          >
            Search YouTube / Viral
          </button>
          <button
            type="button"
            onClick={() => setSource('audius')}
            className="inline-flex h-8 items-center rounded-full border border-line bg-card px-3.5 text-xs font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
          >
            Search Audius
          </button>
          <button
            type="button"
            onClick={() => setSource('audiobooks')}
            className="inline-flex h-8 items-center rounded-full border border-line bg-card px-3.5 text-xs font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
          >
            Search Audiobooks
          </button>
        </ResultEmpty>
        <SuggestionChips onPick={onPickSuggestion} />
      </div>
    );
  } else if (result && searchFilter === 'all') {
    const topSongs = mergedTracks.slice(0, 5);
    const layoutClass =
      top && topSongs.length > 0
        ? 'lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)]'
        : top
          ? 'max-w-[420px]'
          : '';
    body = (
      <div className="flex flex-col gap-9">
        {/* Top result + borderless song list */}
        {top || topSongs.length > 0 ? (
          <div className={`grid gap-6 ${layoutClass}`}>
            {top ? (
              <section aria-label="Top result" className="min-w-0">
                <SectionHeader title="Top result" />
                <div className="group relative flex items-center gap-4 overflow-hidden rounded-xl border border-line/70 bg-card/70 p-4 transition-colors duration-200 hover:border-line hover:bg-card">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-14 -top-16 h-40 w-40 rounded-full bg-highlight/20 blur-3xl"
                  />
                  <button
                    type="button"
                    onClick={openTop}
                    aria-label={`Open ${top.title}`}
                    className={`relative block h-[88px] w-[88px] shrink-0 overflow-hidden bg-bg shadow-elevated transition-transform duration-300 group-hover:scale-[1.02] ${
                      top.round ? 'rounded-full' : 'rounded-lg'
                    }`}
                  >
                    <CoverArt
                      art={top.art}
                      fallbackInitials={top.round ? initialsOf(top.title) : undefined}
                    />
                  </button>
                  <div className="relative min-w-0 flex-1 pr-12">
                    <span className="inline-flex items-center rounded-full bg-white/[0.07] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                      {top.kindLabel}
                    </span>
                    <button
                      type="button"
                      onClick={openTop}
                      className="mt-1.5 line-clamp-2 max-w-full break-words rounded-sm text-left text-xl font-extrabold leading-tight tracking-[-0.02em] text-ink hover:underline"
                    >
                      {top.title}
                    </button>
                    <p className="mt-1 max-w-full truncate text-[13px] text-muted">{top.subtitle}</p>
                  </div>
                  <CardPlayButton
                    onClick={playTop}
                    size="lg"
                    label={`Play ${top.title}`}
                    className="absolute bottom-3 right-3"
                  />
                </div>
              </section>
            ) : null}

            {topSongs.length > 0 ? (
              <section aria-label="Songs" className="min-w-0">
                <SectionHeader
                  title="Songs"
                  hint={`${mergedTracks.length} ${mergedTracks.length === 1 ? 'match' : 'matches'}`}
                  onShowAll={
                    mergedTracks.length > topSongs.length
                      ? () => setSearchFilter('tracks')
                      : undefined
                  }
                />
                <CompactSongs tracks={topSongs} label={`Search: ${trimmed}`} />
              </section>
            ) : null}
          </div>
        ) : null}

        {youtube.length > 0 ? (
          <section aria-label="YouTube / Viral Edits">
            <SectionHeader
              title="YouTube / Viral Edits"
              hint="Slowed + reverb, mashups, remixes and video-only finds"
              onShowAll={youtube.length > 5 ? () => setSource('youtube') : undefined}
            />
            <CompactSongs tracks={youtube.slice(0, 5)} label={`YouTube: ${trimmed}`} />
          </section>
        ) : null}

        {audius.length > 0 ? (
          <section aria-label="Audius">
            <SectionHeader
              title="Audius"
              hint="Independent releases on the Audius network"
              onShowAll={audius.length > 5 ? () => setSource('audius') : undefined}
            />
            <CompactSongs tracks={audius.slice(0, 5)} label={`Audius: ${trimmed}`} />
          </section>
        ) : null}

        {artists.length > 0 ? (
          <Shelf
            title="Artists"
            hint={`${artists.length} matching ${artists.length === 1 ? 'artist' : 'artists'}`}
            resetKey={trimmed}
            onShowAll={() => setSearchFilter('artists')}
          >
            {artists.slice(0, 8).map((artist) => (
              <CollectionCard
                key={artist.id}
                title={artist.name}
                subtitle={artist.listeners || 'Artist'}
                art={artist.art}
                round
                onOpen={() => navigate({ type: 'artist', id: artist.id })}
                onPlay={() => void playArtist(artist.id, { label: artist.name })}
                playLabel={`Play songs by ${artist.name}`}
              />
            ))}
          </Shelf>
        ) : null}

        {albums.length > 0 ? (
          <Shelf
            title="Albums"
            hint={`${albums.length} matching ${albums.length === 1 ? 'album' : 'albums'}`}
            resetKey={trimmed}
            onShowAll={() => setSearchFilter('albums')}
          >
            {albums.slice(0, 8).map((album) => (
              <CollectionCard
                key={album.id}
                title={album.title}
                subtitle={`${album.year || 'Album'} · ${album.artist}`}
                art={album.art}
                onOpen={() => navigate({ type: 'album', id: album.id })}
                onPlay={() => void playAlbum(album.id, { label: album.title })}
              />
            ))}
          </Shelf>
        ) : null}

        {priorityPlaylists.length > 0 ? (
          <Shelf
            title="Playlists"
            hint={`${priorityPlaylists.length} matching ${priorityPlaylists.length === 1 ? 'playlist' : 'playlists'}`}
            resetKey={trimmed}
            onShowAll={() => setSearchFilter('playlists')}
          >
            {priorityPlaylists.slice(0, 8).map((playlist) => (
              <CollectionCard
                key={playlist.id}
                title={playlist.title}
                subtitle={playlist.description || `By ${playlist.creator}`}
                art={playlist.art}
                onOpen={() => openPlaylist(playlist)}
                onPlay={() => playPlaylistCard(playlist)}
              />
            ))}
          </Shelf>
        ) : null}
      </div>
    );
  } else if (searchFilter === 'tracks') {
    body = (
      <section aria-label="Tracks">
        {mergedTracks.length > 0 ? (
          <>
            <SectionHeader title="All songs" hint={`${mergedTracks.length} playable tracks`} />
            <CompactSongs tracks={mergedTracks} label={`Search: ${trimmed}`} />
          </>
        ) : (
          <ResultEmpty
            title={`No tracks match “${trimmed}”`}
            message="Other kinds of results matched your search. Jump back to everything or search another source pill."
            actionLabel={`View all ${total} results`}
            onAction={() => setSearchFilter('all')}
          />
        )}
      </section>
    );
  } else if (searchFilter === 'artists') {
    body = (
      <section aria-label="Artists">
        {artists.length > 0 ? (
          cardsGrid(
            artists.map((artist) => (
              <CollectionCard
                key={artist.id}
                title={artist.name}
                subtitle={artist.listeners || 'Artist'}
                art={artist.art}
                round
                onOpen={() => navigate({ type: 'artist', id: artist.id })}
                onPlay={() => void playArtist(artist.id, { label: artist.name })}
                playLabel={`Play songs by ${artist.name}`}
              />
            )),
          )
        ) : (
          <ResultEmpty
            title={`No artists match “${trimmed}”`}
            message="Other kinds of results matched your search. Jump back to everything or search another source pill."
            actionLabel={`View all ${total} results`}
            onAction={() => setSearchFilter('all')}
          />
        )}
      </section>
    );
  } else if (searchFilter === 'albums') {
    body = (
      <section aria-label="Albums">
        {albums.length > 0 ? (
          cardsGrid(
            albums.map((album) => (
              <CollectionCard
                key={album.id}
                title={album.title}
                subtitle={`${album.year || 'Album'} · ${album.artist}`}
                art={album.art}
                onOpen={() => navigate({ type: 'album', id: album.id })}
                onPlay={() => void playAlbum(album.id, { label: album.title })}
              />
            )),
          )
        ) : (
          <ResultEmpty
            title={`No albums match “${trimmed}”`}
            message="Other kinds of results matched your search. Jump back to everything or search another source pill."
            actionLabel={`View all ${total} results`}
            onAction={() => setSearchFilter('all')}
          />
        )}
      </section>
    );
  } else {
    body = (
      <section aria-label="Playlists">
        {priorityPlaylists.length > 0 ? (
          cardsGrid(
            priorityPlaylists.map((playlist) => (
              <CollectionCard
                key={playlist.id}
                title={playlist.title}
                subtitle={playlist.description || `By ${playlist.creator}`}
                art={playlist.art}
                onOpen={() => openPlaylist(playlist)}
                onPlay={() => playPlaylistCard(playlist)}
              />
            )),
          )
        ) : (
          <ResultEmpty
            title={`No playlists match “${trimmed}”`}
            message="Other kinds of results matched your search. Jump back to everything or search another source pill."
            actionLabel={`View all ${total} results`}
            onAction={() => setSearchFilter('all')}
          />
        )}
      </section>
    );
  }

  return (
    <div className="animate-fade-in px-4 pb-14 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-7 xl:px-10">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac,.opus,.webm"
        multiple
        className="sr-only"
        aria-label="Add local audio files"
        tabIndex={-1}
        onChange={onPickLocalFiles}
      />

      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <h1 className="min-w-0 break-words text-[22px] font-extrabold leading-tight tracking-[-0.03em] text-ink sm:text-[28px]">
          {showQuotes ? `“${displayQuery}”` : displayQuery}
        </h1>
        {statusLine ? (
          <p className="pb-1 text-xs font-medium text-muted" aria-live="polite">
            {statusLine}
          </p>
        ) : null}
      </div>

      {pills}

      <div className="mt-6">{body}</div>
    </div>
  );
}
