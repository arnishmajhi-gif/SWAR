import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../store';
import { artForId, tracksById } from '../data/catalog';
import {
  EXPLORE_MOODS,
  getExplorePlaylists,
  getHomeData,
  getHomeExtras,
  getMoreAudiobooks,
  getMoreHomeAlbums,
  getMoreHomeArtists,
  getRadioMixTrackIds,
  type HomeData,
  type HomeExtras,
  type RadioMix,
} from '../services/musicApi';
import type { Album, Art, Artist, Playlist, Track } from '../types';
import { CollectionCard, QuickPill } from '../components/cards';
import { CardPlayButton } from '../components/controls';
import { AudiobookHub } from '../components/AudiobookHub';
import { BookDownloadButton } from '../components/DownloadControls';
import { PlaylistCover } from '../components/PlaylistCover';
import { SoundStoryBanner } from '../components/SoundStoryEntry';
import { Shelf } from '../components/Shelf';
import { TrackCard } from '../components/TrackCard';
import {
  activateRecommendations,
  generateRecommendations,
  hasTasteSeed,
  peekCachedRecommendations,
  type PersonalizedShelf,
  type RecommendationInput,
  type SwarMix,
  type SwarRecommendations,
} from '../services/recommendations';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  ExpandIcon,
  MusicNoteIcon,
  PlusIcon,
  SparkleIcon,
} from '../components/icons';
import {
  LISTENING_HISTORY_HIDDEN_KEY,
  readStoredFlag,
  writeStoredFlag,
} from '../utils/uiPrefs';

const LIKED_ART: Art = { kind: 'liked', palette: 0 };
const LOCAL_ART: Art = artForId('local-album');
const DEFAULT_MOOD = 'Romantic';

type HomeFocus = 'all' | 'music' | 'audiobooks';
type MoreKind = 'artists' | 'albums' | 'books';

const FOCUS_PILLS: { key: HomeFocus; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'music', label: 'Music' },
  { key: 'audiobooks', label: 'Audiobooks' },
];

interface ExploreState {
  label: string;
  playlists: Playlist[];
  loading: boolean;
}

interface QuickItem {
  key: string;
  title: string;
  art: Art;
  /** Optional custom artwork node (playlist collage / custom cover). */
  cover?: ReactNode;
  onOpen: () => void;
  onPlay: () => void;
}

/** Cached or partial payloads must never crash a shelf on a missing list. */
function listOf<T>(value: T[] | undefined): T[] {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

function dedupeById<T extends { id: string }>(...lists: T[][]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const list of lists) {
    for (const item of list) {
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

/** Normalized display title so re-releases / duplicate editions never repeat in one row. */
function titleKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function dedupeByTitle<T extends { title?: string; name?: string }>(list: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of list) {
    if (!item) continue;
    const key = titleKey(item.title ?? item.name ?? '');
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push(item);
  }
  return out;
}

/** One shelf row: unique by id first, then by normalized title. */
function uniqueRow<T extends { id: string; title?: string; name?: string }>(...lists: T[][]): T[] {
  return dedupeByTitle(dedupeById(...lists));
}

function normalizeHome(raw: HomeData | null | undefined): HomeData {
  return {
    trending: listOf(raw?.trending),
    albums: listOf(raw?.albums),
    radioMixes: listOf(raw?.radioMixes),
    artists: listOf(raw?.artists),
    bengali: listOf(raw?.bengali),
    bengaliTracks: listOf(raw?.bengaliTracks),
    heartbreak: listOf(raw?.heartbreak),
    viral: listOf(raw?.viral),
    updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : Date.now(),
  };
}

function normalizeExtras(raw: HomeExtras | null | undefined): HomeExtras {
  return {
    lateNight: listOf(raw?.lateNight),
    charts: listOf(raw?.charts),
    punjabi: listOf(raw?.punjabi),
    goldenEra: listOf(raw?.goldenEra),
    fresh: listOf(raw?.fresh),
    audiobooks: listOf(raw?.audiobooks),
    updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : Date.now(),
  };
}

function getGreeting(): { title: string; line: string } {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) {
    return {
      title: 'Good morning',
      line: 'Fresh viral playlists, trending tracks and free audiobooks — fetched live from around the web.',
    };
  }
  if (hour >= 12 && hour < 17) {
    return {
      title: 'Good afternoon',
      line: 'Real songs from the live music catalog plus YouTube, Audius and Internet Archive. Pick anything and it starts streaming.',
    };
  }
  if (hour >= 17 && hour < 22) {
    return {
      title: 'Good evening',
      line: 'The city is winding down. Turn the volume up on what is trending right now.',
    };
  }
  return {
    title: 'Good evening',
    line: 'Late hours, live music. Explore viral hits, artists you love and chapters of classic audiobooks.',
  };
}

/** Pulsing placeholder rows for the initial load and the progressive second stage. */
function ShelfSkeleton({ rows = 1 }: { rows?: number }) {
  return (
    <div aria-hidden="true" className="flex flex-col gap-10">
      {Array.from({ length: rows }, (_, row) => (
        <div key={row}>
          <div className="mb-4 h-6 w-56 animate-pulse rounded-md bg-hover" />
          <div className="flex gap-4 overflow-hidden sm:gap-5">
            {Array.from({ length: 6 }, (_, i) => (
              <div
                key={i}
                className="w-[142px] shrink-0 xs:w-[150px] sm:w-[162px] lg:w-[172px] xl:w-[180px]"
              >
                <div className="mb-3 aspect-square w-full animate-pulse rounded-lg bg-hover" />
                <div className="h-4 w-4/5 animate-pulse rounded bg-hover" />
                <div className="mt-2 h-3 w-3/5 animate-pulse rounded bg-hover/80" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Compact refresh glyph used by the Swar Mixes shelf header. */
function RefreshGlyph({ spinning = false }: { spinning?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-3.5 w-3.5 ${spinning ? 'animate-spin' : ''}`}
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Editorial Swar Mix card: 4-song collage with a subtle dark bottom vignette,
 * a quiet blue/violet SWAR MIX pill, single-line title, 2-line artist line and
 * a floating sapphire Play button. Lifts onto #1A1E2E on hover/focus.
 */
function SwarMixCard({
  mix,
  fluid = false,
  onOpen,
  onPlay,
}: {
  mix: SwarMix;
  fluid?: boolean;
  onOpen: () => void;
  onPlay: () => void;
}) {
  const title = mix.title;
  return (
    <div
      className={`group relative flex flex-col rounded-xl border border-transparent bg-card/40 p-2.5 transition-[background-color,border-color,box-shadow] duration-300 ease-out hover:border-white/[0.07] hover:bg-hover hover:shadow-elevated focus-within:border-white/[0.07] focus-within:bg-hover focus-within:shadow-elevated ${
        fluid
          ? 'w-full min-w-0'
          : 'w-[158px] shrink-0 snap-start xs:w-[166px] sm:w-[178px] lg:w-[188px] xl:w-[196px]'
      }`}
    >
      <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-lg bg-card shadow-card">
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open ${title}`}
          className="block h-full w-full overflow-hidden rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/80"
        >
          <PlaylistCover
            art={mix.playlist.art}
            trackIds={mix.trackIds}
            label={`${title} cover`}
            className="transition-transform duration-500 ease-out group-hover:scale-[1.045]"
          />
        </button>
        {/* Soft bottom vignette keeps the artwork grounded without hiding the collage. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-[52%] bg-gradient-to-t from-[#070A12]/85 via-[#070A12]/30 to-transparent"
        />
        <span className="pointer-events-none absolute left-2 top-2 z-10 inline-flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-full border border-white/10 bg-[linear-gradient(120deg,rgba(59,130,246,0.24),rgba(124,58,237,0.22))] px-2.5 py-1 text-[9px] font-extrabold uppercase leading-none tracking-[0.16em] text-[#E2E8F0] shadow-card backdrop-blur-md">
          <span
            aria-hidden="true"
            className="h-1 w-1 rounded-full bg-[#93C5FD] shadow-[0_0_6px_rgba(96,165,250,0.9)]"
          />
          {mix.badge}
        </span>
        <CardPlayButton
          onClick={onPlay}
          label={`Play ${title}`}
          className="absolute bottom-2.5 right-2.5 z-10 opacity-100 ring-2 ring-[#0B0D14]/55 md:translate-y-2 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100 md:group-focus-within:translate-y-0 md:group-focus-within:opacity-100 md:focus-visible:translate-y-0 md:focus-visible:opacity-100"
        />
      </div>
      <button
        type="button"
        onClick={onOpen}
        tabIndex={-1}
        className="block w-full rounded-md px-0.5 pb-0.5 text-left"
      >
        <span className="block truncate text-[14px] font-extrabold leading-snug tracking-[-0.01em] text-[#F1F5F9]">
          {title}
        </span>
        <span className="mt-1 line-clamp-2 block min-h-[2.45em] text-[11.5px] font-medium leading-[1.45] text-[#94A3B8]">
          {mix.description}
        </span>
      </button>
    </div>
  );
}

const ERROR_BUTTON =
  'inline-flex h-9 items-center rounded-full border border-line bg-bg px-4 text-xs font-bold text-ink transition-colors duration-150 hover:border-accent-soft/50 hover:bg-hover';

export function HomeView() {
  const {
    navigate,
    playCollection,
    playPlaylist,
    playAlbum,
    playArtist,
    likedIds,
    localTracks,
    customPlaylists,
    recentPlaylists,
    recentHistory,
    settings,
    authUser,
    catalogVersion,
    setCreateOpen,
    notify,
  } = useApp();
  const [greeting] = useState(getGreeting);
  const [focus, setFocus] = useState<HomeFocus>('all');
  const [historyHidden, setHistoryHidden] = useState<boolean>(() =>
    readStoredFlag(LISTENING_HISTORY_HIDDEN_KEY),
  );

  const toggleHistoryHidden = () => {
    const next = !historyHidden;
    setHistoryHidden(next);
    writeStoredFlag(LISTENING_HISTORY_HIDDEN_KEY, next);
  };

  /* ----------------------------- Stage 1: core home data ----------------------------- */
  const [data, setData] = useState<HomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadNonce, setLoadNonce] = useState(0);
  const forceRef = useRef(false);

  useEffect(() => {
    let alive = true;
    const force = forceRef.current;
    forceRef.current = false;
    setLoading(true);
    setError(null);
    getHomeData(force)
      .then((next) => {
        if (!alive) return;
        setData(normalizeHome(next));
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : 'Live music sources are unreachable right now');
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [loadNonce]);

  /* ----------------------------- Stage 2: progressive extras ----------------------------- */
  const [extras, setExtras] = useState<HomeExtras | null>(null);
  const [extrasLoading, setExtrasLoading] = useState(false);
  const [extrasError, setExtrasError] = useState<string | null>(null);
  const [extrasNonce, setExtrasNonce] = useState(0);
  const extrasForceRef = useRef(false);

  useEffect(() => {
    if (!data) return undefined;
    let alive = true;
    const force = extrasForceRef.current;
    extrasForceRef.current = false;
    setExtrasLoading(true);
    setExtrasError(null);
    getHomeExtras(force)
      .then((next) => {
        if (!alive) return;
        setExtras(normalizeExtras(next));
        setExtrasLoading(false);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setExtrasError(err instanceof Error ? err.message : 'More shelves could not be loaded');
        setExtrasLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [data, extrasNonce]);

  /* ----------------------------- Mood & genre explorer ----------------------------- */
  const [explore, setExplore] = useState<ExploreState | null>(null);
  const exploreSeq = useRef(0);
  const moodBootRef = useRef(false);

  const loadMood = (label: string) => {
    const seq = exploreSeq.current + 1;
    exploreSeq.current = seq;
    setExplore({ label, playlists: [], loading: true });
    getExplorePlaylists(label)
      .then((playlists) => {
        if (exploreSeq.current !== seq) return;
        setExplore({ label, playlists: uniqueRow(playlists), loading: false });
      })
      .catch(() => {
        if (exploreSeq.current !== seq) return;
        setExplore({ label, playlists: [], loading: false });
      });
  };

  const chooseMood = (label: string) => {
    // Clicking the open mood again keeps its shelf; an empty failed shelf can be retried.
    if (explore?.label === label && (explore.loading || explore.playlists.length > 0)) return;
    loadMood(label);
  };

  useEffect(() => {
    if (!data || !extras || moodBootRef.current) return;
    moodBootRef.current = true;
    // Build the first live mood shelf once the rest of Home has painted.
    loadMood(DEFAULT_MOOD);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, extras]);

  useEffect(
    () => () => {
      exploreSeq.current += 1;
    },
    [],
  );

  /* ----------------------------- Audiobook hub reload trigger ----------------------------- */
  const [booksNonce, setBooksNonce] = useState(0);

  const refresh = () => {
    forceRef.current = true;
    extrasForceRef.current = true;
    if (focus === 'audiobooks') setBooksNonce((n) => n + 1);
    setLoadNonce((n) => n + 1);
  };

  /* ----------------------------- Show all: extra items ----------------------------- */
  const [moreArtists, setMoreArtists] = useState<Artist[]>([]);
  const [moreAlbums, setMoreAlbums] = useState<Album[]>([]);
  const [moreBooks, setMoreBooks] = useState<Playlist[]>([]);
  const [moreLoading, setMoreLoading] = useState<Partial<Record<MoreKind, boolean>>>({});
  const [moreDone, setMoreDone] = useState<Partial<Record<MoreKind, boolean>>>({});
  const morePageRef = useRef<Partial<Record<MoreKind, number>>>({});

  useEffect(() => {
    setMoreArtists([]);
    setMoreAlbums([]);
    setMoreBooks([]);
    setMoreLoading({});
    setMoreDone({});
    morePageRef.current = {};
  }, [data?.updatedAt]);

  const loadMore = async (kind: MoreKind) => {
    if (moreLoading[kind] || moreDone[kind]) return;
    setMoreLoading((prev) => ({ ...prev, [kind]: true }));
    const page = morePageRef.current[kind] ?? 0;
    try {
      if (kind === 'artists') {
        const exclude = [...(data?.artists ?? []), ...moreArtists].map((artist) => artist.id);
        const list = await getMoreHomeArtists(exclude);
        setMoreArtists((prev) => dedupeById(prev, list));
        morePageRef.current[kind] = page + 1;
        setMoreDone((prev) => ({ ...prev, [kind]: true }));
      } else if (kind === 'albums') {
        const list = await getMoreHomeAlbums(page);
        setMoreAlbums((prev) => dedupeById(prev, list));
        morePageRef.current[kind] = page + 1;
        if (list.length === 0 || page >= 2) {
          setMoreDone((prev) => ({ ...prev, [kind]: true }));
        }
      } else {
        const list = await getMoreAudiobooks();
        setMoreBooks((prev) => dedupeById(prev, list));
        morePageRef.current[kind] = page + 1;
        setMoreDone((prev) => ({ ...prev, [kind]: true }));
      }
    } catch {
      setMoreDone((prev) => ({ ...prev, [kind]: true }));
    } finally {
      setMoreLoading((prev) => ({ ...prev, [kind]: false }));
    }
  };

  /* ----------------------------- Deduped rows ----------------------------- */
  const allTrending = useMemo(() => uniqueRow(data?.trending ?? []), [data?.trending]);
  const allAlbums = useMemo(
    () => uniqueRow(data?.albums ?? [], moreAlbums),
    [data?.albums, moreAlbums],
  );
  const allRadio = useMemo(() => uniqueRow(data?.radioMixes ?? []), [data?.radioMixes]);
  const allArtists = useMemo(
    () => uniqueRow(data?.artists ?? [], moreArtists),
    [data?.artists, moreArtists],
  );
  const allBengali = useMemo(() => uniqueRow(data?.bengali ?? []), [data?.bengali]);
  const allBengaliTracks = useMemo(() => {
    const playlistTitles = new Set(allBengali.map((playlist) => titleKey(playlist.title)));
    return uniqueRow(data?.bengaliTracks ?? []).filter(
      (track) => !playlistTitles.has(titleKey(track.title)),
    );
  }, [data?.bengaliTracks, allBengali]);
  const allHeartbreak = useMemo(() => uniqueRow(data?.heartbreak ?? []), [data?.heartbreak]);
  const allViral = useMemo(() => uniqueRow(data?.viral ?? []), [data?.viral]);

  const allLateNight = useMemo(() => uniqueRow(extras?.lateNight ?? []), [extras?.lateNight]);
  const allCharts = useMemo(() => uniqueRow(extras?.charts ?? []), [extras?.charts]);
  const allPunjabi = useMemo(() => uniqueRow(extras?.punjabi ?? []), [extras?.punjabi]);
  const allGolden = useMemo(() => uniqueRow(extras?.goldenEra ?? []), [extras?.goldenEra]);
  const allFresh = useMemo(() => {
    const list = uniqueRow(extras?.fresh ?? []);
    const coreAlbumTitles = new Set((data?.albums ?? []).map((album) => titleKey(album.title)));
    const freshOnly = list.filter((album) => !coreAlbumTitles.has(titleKey(album.title)));
    return freshOnly.length >= 5 ? freshOnly : list;
  }, [extras?.fresh, data?.albums]);
  const allBooks = useMemo(
    () => uniqueRow(extras?.audiobooks ?? [], moreBooks),
    [extras?.audiobooks, moreBooks],
  );

  const explorePlaylists = useMemo(() => uniqueRow(explore?.playlists ?? []), [explore?.playlists]);

  const trendingIds = useMemo(() => allTrending.map((track) => track.id), [allTrending]);
  const bengaliTrackIds = useMemo(
    () => allBengaliTracks.map((track) => track.id),
    [allBengaliTracks],
  );

  /* ----------------------------- Swar Mixes & personalised rows ----------------------------- */
  const firstName = useMemo(() => {
    const raw = (authUser?.displayName ?? '').trim();
    return raw ? raw.split(/\s+/)[0] : '';
  }, [authUser?.displayName]);
  const recScope = authUser?.uid ?? 'guest';

  const recInput: RecommendationInput = useMemo(
    () => ({
      history: recentHistory.map((entry) => ({
        id: entry.id,
        title: entry.title,
        artist: entry.artist,
        playedAt: entry.playedAt,
        artwork: entry.artwork,
      })),
      likedIds,
      playlists: customPlaylists.map((playlist) => ({
        id: playlist.id,
        title: playlist.title,
        trackIds: playlist.trackIds,
      })),
      listenerName: firstName || undefined,
      discoveryLanguage: settings.discoveryLanguage,
      scope: recScope,
    }),
    // Catalog updates (fresh API tracks / registration) must never re-trigger generation.
    [recentHistory, likedIds, customPlaylists, firstName, recScope, settings.discoveryLanguage],
  );

  const recUnlocked = hasTasteSeed(recInput);

  const [recs, setRecs] = useState<SwarRecommendations | null>(() =>
    recUnlocked ? peekCachedRecommendations(recInput) : null,
  );
  const [recLoading, setRecLoading] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [recNonce, setRecNonce] = useState(0);
  const recSeqRef = useRef(0);
  const recForceRef = useRef(false);

  useEffect(() => {
    const seq = recSeqRef.current + 1;
    recSeqRef.current = seq;
    const force = recForceRef.current;
    recForceRef.current = false;

    if (!recUnlocked) {
      setRecs(null);
      setRecError(null);
      setRecLoading(false);
      return undefined;
    }

    // Valid cache means Home paints instantly with no network work.
    const cached = peekCachedRecommendations(recInput);
    if (cached && !force) {
      setRecs(cached);
      setRecError(null);
      setRecLoading(false);
      return undefined;
    }

    let alive = true;
    setRecLoading(true);
    setRecError(null);
    generateRecommendations(recInput, { force })
      .then((next) => {
        if (!alive || recSeqRef.current !== seq) return;
        setRecs(next);
        setRecLoading(false);
        if (next.complete) {
          setRecError(null);
          if (force) notify('Refreshed your Swar Mixes');
        } else {
          setRecError('Some fresh picks could not be fetched right now.');
        }
      })
      .catch((err: unknown) => {
        if (!alive || recSeqRef.current !== seq) return;
        setRecLoading(false);
        setRecError(
          err instanceof Error && err.message
            ? err.message
            : 'Could not build your Swar Mixes right now',
        );
      });
    return () => {
      alive = false;
    };
    // recInput covers history / likes / playlists / listener; recNonce forces manual refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recInput, recNonce, recUnlocked]);

  // Register generated mixes + audiobook picks in the live catalog (idempotent).
  useEffect(() => {
    if (!recs?.unlocked) return;
    activateRecommendations(recs);
  }, [recs]);

  const refreshRecs = () => {
    if (!recUnlocked) return;
    recForceRef.current = true;
    setRecNonce((n) => n + 1);
  };

  /* ----------------------------- Quick Pick items ----------------------------- */
  const likedOrder = [...likedIds].reverse().filter((id) => Boolean(tracksById[id]));
  const localIds = localTracks.map((track) => track.id);

  const playLiked = () => {
    if (likedOrder.length === 0) {
      navigate({ type: 'playlist', id: 'liked' });
      return;
    }
    playCollection(likedOrder, { label: 'Liked Songs' });
  };

  const playLocal = () => {
    if (localIds.length === 0) {
      navigate({ type: 'playlist', id: 'local' });
      return;
    }
    playCollection(localIds, { label: 'Local Files' });
  };

  // Six picks fill two clean rows of three. Liked Songs leads, then at most two
  // user / recently opened playlists, then Bengali, viral and album picks.
  const quickItems: QuickItem[] = [];
  const addQuick = (item: QuickItem | null) => {
    if (!item || quickItems.length >= 6) return;
    if (
      quickItems.some(
        (existing) =>
          existing.key === item.key || titleKey(existing.title) === titleKey(item.title),
      )
    ) {
      return;
    }
    quickItems.push(item);
  };

  addQuick({
    key: 'quick-liked',
    title: 'Liked Songs',
    art: LIKED_ART,
    cover: <PlaylistCover art={LIKED_ART} label="Liked Songs cover" />,
    onOpen: () => navigate({ type: 'playlist', id: 'liked' }),
    onPlay: playLiked,
  });

  // Playlists the user made first, then recently opened live playlists.
  const quickUserPicks = [
    ...[...customPlaylists].reverse().map((playlist) => ({ playlist, custom: true })),
    ...recentPlaylists.map((playlist) => ({ playlist, custom: false })),
  ].slice(0, 2);
  for (const { playlist, custom } of quickUserPicks) {
    const ids = custom && Array.isArray(playlist.trackIds) ? playlist.trackIds : [];
    const customCover = custom
      ? 'customCover' in playlist
        ? playlist.customCover
        : undefined
      : playlist.art.src;
    addQuick({
      key: `quick-${playlist.id}`,
      title: playlist.title,
      art: playlist.art,
      cover: (
        <PlaylistCover
          art={playlist.art}
          trackIds={playlist.trackIds}
          customCover={customCover}
          label={`${playlist.title} cover`}
        />
      ),
      onOpen: () => navigate({ type: 'playlist', id: playlist.id }),
      onPlay: () => {
        if (ids.length > 0) playCollection(ids, { label: playlist.title });
        else if (custom) navigate({ type: 'playlist', id: playlist.id });
        else void playPlaylist(playlist.id, { label: playlist.title });
      },
    });
  }

  const quickFromPlaylist = (playlist: Playlist | undefined) => {
    if (!playlist) return;
    addQuick({
      key: `quick-${playlist.id}`,
      title: playlist.title,
      art: playlist.art,
      cover: (
        <PlaylistCover
          art={playlist.art}
          trackIds={playlist.trackIds}
          customCover={playlist.art.src}
          label={`${playlist.title} cover`}
        />
      ),
      onOpen: () => navigate({ type: 'playlist', id: playlist.id }),
      onPlay: () => void playPlaylist(playlist.id, { label: playlist.title }),
    });
  };
  const quickFromAlbum = (album: Album | undefined) => {
    if (!album) return;
    addQuick({
      key: `quick-${album.id}`,
      title: album.title,
      art: album.art,
      onOpen: () => navigate({ type: 'album', id: album.id }),
      onPlay: () => void playAlbum(album.id, { label: album.title }),
    });
  };
  quickFromPlaylist(allBengali[0]);
  quickFromPlaylist(allViral[0]);
  quickFromAlbum(allAlbums[0]);
  quickFromAlbum(allAlbums[1]);
  quickFromPlaylist(allHeartbreak[0]);

  // Local Files is the filler: only shown when the picks above left a slot open.
  if (quickItems.length < 6) {
    addQuick({
      key: 'quick-local',
      title: 'Local Files',
      art: LOCAL_ART,
      cover: <PlaylistCover art={LOCAL_ART} trackIds={localIds} label="Local Files cover" />,
      onOpen: () => navigate({ type: 'playlist', id: 'local' }),
      onPlay: playLocal,
    });
  }

  /* ----------------------------- Radio mixes ----------------------------- */
  const playRadioMix = async (mix: RadioMix) => {
    try {
      const ids = await getRadioMixTrackIds(mix.name);
      if (ids.length === 0) {
        notify(`Could not load ${mix.name} radio right now`);
        return;
      }
      playCollection(ids, { label: `${mix.name} Radio` });
    } catch {
      notify(`Could not load ${mix.name} radio right now`);
    }
  };

  /* ----------------------------- Card renderers ----------------------------- */
  const playlistCard = (playlist: Playlist, fluid = false, prefix = 'pl') => (
    <CollectionCard
      key={`${prefix}-${fluid ? 'grid' : 'shelf'}-${playlist.id}`}
      fluid={fluid}
      title={playlist.title}
      subtitle={playlist.description || `By ${playlist.creator || 'Curated'}`}
      art={playlist.art}
      cover={
        <PlaylistCover
          art={playlist.art}
          trackIds={playlist.trackIds}
          customCover={playlist.art.src}
          label={`${playlist.title} cover`}
          className="transition-transform duration-500 ease-out group-hover:scale-[1.045]"
        />
      }
      onOpen={() => navigate({ type: 'playlist', id: playlist.id })}
      onPlay={() => void playPlaylist(playlist.id, { label: playlist.title })}
      playLabel={`Play ${playlist.title}`}
    />
  );

  const artistCard = (artist: Artist, fluid = false) => (
    <CollectionCard
      key={`artist-${fluid ? 'grid' : 'shelf'}-${artist.id}`}
      fluid={fluid}
      title={artist.name}
      subtitle={artist.listeners || 'Artist'}
      art={artist.art}
      round
      onOpen={() => navigate({ type: 'artist', id: artist.id })}
      onPlay={() => void playArtist(artist.id, { label: artist.name })}
      playLabel={`Play songs by ${artist.name}`}
    />
  );

  const albumCard = (album: Album, fluid = false, prefix = 'album') => (
    <CollectionCard
      key={`${prefix}-${fluid ? 'grid' : 'shelf'}-${album.id}`}
      fluid={fluid}
      title={album.title}
      subtitle={`${album.year || 'Album'} · ${album.artist}`}
      art={album.art}
      onOpen={() => navigate({ type: 'album', id: album.id })}
      onPlay={() => void playAlbum(album.id, { label: album.title })}
      playLabel={`Play ${album.title}`}
    />
  );

  const bookCard = (book: Playlist, fluid = false, prefix = 'book') => (
    <CollectionCard
      key={`${prefix}-${fluid ? 'grid' : 'shelf'}-${book.id}`}
      fluid={fluid}
      title={book.title}
      subtitle={`${book.creator || 'LibriVox'} · Audiobook`}
      art={book.art}
      onOpen={() => navigate({ type: 'playlist', id: book.id })}
      onPlay={() => void playPlaylist(book.id, { label: book.title })}
      playLabel={`Play audiobook ${book.title}`}
      actions={<BookDownloadButton book={book} compact />}
    />
  );

  const trackCard = (
    track: Track,
    contextIds: string[],
    label: string,
    fluid = false,
    prefix = 'song',
  ) => (
    <TrackCard
      key={`${prefix}-${fluid ? 'grid' : 'shelf'}-${track.id}`}
      track={track}
      contextIds={contextIds}
      label={label}
      fluid={fluid}
    />
  );

  /** Editorial Swar Mix card fed by the curated 5-mix lineup. */
  const swarMixCard = (mix: SwarMix, fluid = false) => (
    <SwarMixCard
      key={`swar-${fluid ? 'grid' : 'shelf'}-${mix.id}`}
      mix={mix}
      fluid={fluid}
      onOpen={() => navigate({ type: 'playlist', id: mix.playlist.id })}
      onPlay={() => void playPlaylist(mix.playlist.id, { label: mix.title })}
    />
  );

  const radioCard = (mix: RadioMix, fluid = false) => {
    const open = () => {
      if (mix.artistId) navigate({ type: 'artist', id: mix.artistId });
      else void playRadioMix(mix);
    };
    const play = () => {
      if (mix.artistId) void playArtist(mix.artistId, { label: `${mix.name} Radio` });
      else void playRadioMix(mix);
    };
    return (
      <CollectionCard
        key={`radio-${fluid ? 'grid' : 'shelf'}-${mix.id}`}
        fluid={fluid}
        title={mix.name}
        subtitle={mix.listeners ? `Artist Radio · ${mix.listeners}` : 'Artist Radio · Non-stop mix'}
        art={mix.art}
        onOpen={open}
        onPlay={play}
        playLabel={`Play ${mix.name} radio`}
      />
    );
  };

  const newPlaylistTile = (fluid = false) => (
    <button
      key={fluid ? 'grid-new-playlist' : 'shelf-new-playlist'}
      type="button"
      onClick={() => setCreateOpen(true)}
      className={`group flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-line bg-card/40 text-muted transition-colors hover:border-accent-soft/50 hover:bg-hover hover:text-ink ${
        fluid
          ? 'aspect-square w-full'
          : 'w-[142px] shrink-0 snap-start xs:w-[150px] sm:w-[162px] lg:w-[172px] xl:w-[180px]'
      }`}
    >
      <span className="grid h-12 w-12 place-items-center rounded-full bg-gradient-to-br from-accent to-highlight text-white shadow-glow transition-transform duration-200 group-hover:scale-105">
        <PlusIcon className="h-5 w-5" />
      </span>
      <span className="text-sm font-bold">New playlist</span>
    </button>
  );

  const customPlaylistCard = (playlist: (typeof customPlaylists)[number], fluid = false) => {
    const ids = Array.isArray(playlist.trackIds) ? playlist.trackIds : [];
    return (
      <CollectionCard
        key={`custom-${fluid ? 'grid' : 'shelf'}-${playlist.id}`}
        fluid={fluid}
        title={playlist.title}
        subtitle={
          playlist.description || `By you · ${ids.length} ${ids.length === 1 ? 'song' : 'songs'}`
        }
        art={playlist.art}
        cover={
          <PlaylistCover
            art={playlist.art}
            trackIds={ids}
            customCover={playlist.customCover}
            label={`${playlist.title} cover`}
            className="transition-transform duration-500 ease-out group-hover:scale-[1.045]"
          />
        }
        onOpen={() => navigate({ type: 'playlist', id: playlist.id })}
        onPlay={() => {
          if (ids.length > 0) {
            playCollection(ids, { label: playlist.title });
          } else {
            navigate({ type: 'playlist', id: playlist.id });
          }
        }}
      />
    );
  };

  // Listening History: newest first, resolved against the local catalog so
  // every card is playable on this device.
  const historyTracks = useMemo(() => {
    void catalogVersion;
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const entry of recentHistory) {
      if (seen.has(entry.id)) continue;
      const track = tracksById[entry.id];
      if (!track) continue;
      seen.add(entry.id);
      out.push(track);
      if (out.length >= 12) break;
    }
    return out;
  }, [recentHistory, catalogVersion]);
  const historyIds = historyTracks.map((track) => track.id);

  /* Recent plays (last 10) are hidden from personalised recommendation rows. */
  const recentRecExclude = useMemo(
    () => new Set(recentHistory.slice(0, 10).map((entry) => entry.id).filter(Boolean)),
    [recentHistory],
  );

  const swarMixes = useMemo(() => {
    if (!recUnlocked || !recs) return [] as SwarMix[];
    return recs.mixes.filter((mix) => Boolean(mix?.playlist) && mix.trackIds.length > 0);
  }, [recUnlocked, recs]);

  const recShelves = useMemo(() => {
    void catalogVersion;
    if (!recUnlocked || !recs) return [] as PersonalizedShelf[];
    const out: PersonalizedShelf[] = [];
    for (const shelf of recs.shelves) {
      if (shelf.kind === 'audiobook') {
        const books = (shelf.playlists ?? []).filter((book) => Boolean(book?.id));
        if (books.length > 0) {
          out.push({ ...shelf, playlists: books, playlistIds: books.map((book) => book.id) });
        }
        continue;
      }
      const ids = (shelf.trackIds ?? []).filter(
        (id) => Boolean(tracksById[id]) && !recentRecExclude.has(id),
      );
      if (ids.length >= 6) out.push({ ...shelf, trackIds: ids });
    }
    return out;
  }, [recUnlocked, recs, recentRecExclude, catalogVersion]);

  const extrasKey = String(extras?.updatedAt ?? data?.updatedAt ?? 0);
  const catalogKey = String(data?.updatedAt ?? 0);
  const recResetKey = `${recs?.generatedAt ?? 0}-${catalogKey}`;
  const madeForShelf = recShelves.find((shelf) => shelf.kind === 'made-for-you');
  const artistRecShelves = recShelves.filter((shelf) => shelf.kind === 'artist');
  const audiobookRecShelf = recShelves.find((shelf) => shelf.kind === 'audiobook');

  /** Renders one personalised shelf (song, artist or audiobook) for spaced placement on Home. */
  const renderRecShelf = (shelf: PersonalizedShelf | undefined) => {
    if (!shelf) return null;
    if (shelf.kind === 'audiobook') {
      const books = shelf.playlists ?? [];
      if (books.length === 0) return null;
      return (
        <Shelf
          key={shelf.id}
          title={shelf.title}
          hint={shelf.hint}
          resetKey={recResetKey}
          allContent={books.map((book) => bookCard(book, true, `rec-${shelf.id}`))}
        >
          {books.map((book) => bookCard(book, false, `rec-${shelf.id}`))}
        </Shelf>
      );
    }
    const ids = shelf.trackIds ?? [];
    const tracks = ids
      .map((trackId) => tracksById[trackId])
      .filter((track): track is Track => Boolean(track));
    if (tracks.length < 6) return null;
    return (
      <Shelf
        key={shelf.id}
        title={shelf.title}
        hint={shelf.hint}
        resetKey={recResetKey}
        allContent={tracks.map((track) =>
          trackCard(track, ids, shelf.title, true, `rec-${shelf.id}`),
        )}
      >
        {tracks.map((track) => trackCard(track, ids, shelf.title, false, `rec-${shelf.id}`))}
      </Shelf>
    );
  };

  const showMusic = focus !== 'audiobooks';
  const showBooksShelf = focus === 'all';
  const customReversed = [...customPlaylists].reverse();
  const summaryPlaylistCount =
    allViral.length +
    allBengali.length +
    allHeartbreak.length +
    allLateNight.length +
    allCharts.length +
    allPunjabi.length +
    allGolden.length;

  return (
    <div className="animate-fade-in px-4 pb-14 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-7 xl:px-10">
      {/* Greeting hero */}
      <section className="relative overflow-hidden rounded-xl border border-line/70 bg-card/70 px-5 py-6 sm:px-7 sm:py-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_140%_at_0%_0%,rgba(59,130,246,0.22),transparent_56%),radial-gradient(90%_120%_at_100%_0%,rgba(124,58,237,0.20),transparent_56%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-28 h-72 w-72 rounded-full border border-white/[0.07]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-8 -top-16 h-48 w-48 rounded-full border border-white/[0.06]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 right-24 h-56 w-56 rounded-full bg-highlight/20 blur-3xl"
        />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="mb-2.5 inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-accent-soft">
              <SparkleIcon className="h-3.5 w-3.5" />
              Live Music · Streaming Now
            </p>
            <h1 className="text-gradient text-[28px] font-extrabold leading-tight tracking-[-0.035em] sm:text-[34px] lg:text-[38px]">
              {greeting.title}
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">{greeting.line}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            {data ? (
              <span className="hidden rounded-full border border-line/80 bg-bg/50 px-3 py-1.5 text-[11px] font-semibold text-faint sm:inline-flex">
                Updated {new Date(data.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            ) : null}
            <button
              type="button"
              onClick={refresh}
              disabled={loading}
              aria-label="Refresh live music"
              title="Refresh live music"
              className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-bg/60 px-3.5 text-xs font-bold text-ink transition-colors duration-150 hover:border-accent-soft/50 hover:bg-hover disabled:cursor-wait disabled:opacity-60"
            >
              <span
                aria-hidden="true"
                className={`h-3.5 w-3.5 rounded-full border-2 border-line border-t-accent-soft ${
                  loading ? 'animate-spin' : ''
                }`}
              />
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>
      </section>

      {/* Minimal focus pills */}
      <div
        role="tablist"
        aria-label="Home focus"
        className="mt-4 flex flex-wrap items-center gap-2"
      >
        {FOCUS_PILLS.map((pill) => {
          const active = focus === pill.key;
          return (
            <button
              key={pill.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFocus(pill.key)}
              className={`inline-flex h-8 items-center rounded-full px-4 text-xs font-bold transition-colors duration-150 ${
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

      {/* Quick Pick — compact two-row grid directly under the focus pills */}
      {focus !== 'audiobooks' ? (
        <section aria-label="Quick Pick" className="@container mt-5">
          <div className="mb-2.5 flex items-baseline justify-between gap-3">
            <h2 className="text-[13px] font-extrabold uppercase tracking-[0.14em] text-muted">
              Quick Pick
            </h2>
            <span className="hidden text-[11px] font-semibold text-faint sm:inline">
              Jump straight into a mood, mix or album
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2 @min-[540px]:grid-cols-3">
            {quickItems.map((item) => (
              <QuickPill
                key={item.key}
                title={item.title}
                art={item.art}
                cover={item.cover}
                onOpen={item.onOpen}
                onPlay={item.onPlay}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Loading / error states before the core shelves exist */}
      {showMusic && !data && loading ? (
        <div className="mt-9 flex flex-col gap-10 sm:mt-10" aria-live="polite" aria-busy="true">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="h-6 w-6 animate-spin rounded-full border-2 border-line border-t-accent-soft"
            />
            <div>
              <p className="text-sm font-bold text-ink">Tuning into live music sources…</p>
              <p className="mt-0.5 text-xs text-muted">
                Fetching trending songs, popular albums, radio mixes, artists and regional playlists
                from the music catalog, YouTube, Audius and Internet Archive.
              </p>
            </div>
          </div>
          <ShelfSkeleton rows={2} />
        </div>
      ) : null}

      {showMusic && !data && !loading && error ? (
        <div className="mt-9 flex flex-col items-center rounded-xl border border-dashed border-line bg-card/50 px-6 py-14 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full border border-line bg-bg text-muted">
            <MusicNoteIcon className="h-6 w-6" />
          </span>
          <h2 className="mt-4 text-xl font-extrabold tracking-tight text-ink">
            Live music sources are not answering
          </h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">
            {error}. Check your internet connection, then try again — the music catalog, YouTube,
            Audius and Internet Archive are all fetched live in your browser.
          </p>
          <button
            type="button"
            onClick={refresh}
            className="mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-extrabold text-night shadow-glow transition-colors duration-150 hover:bg-accent-soft"
          >
            Try again
          </button>
        </div>
      ) : null}

      {/* Audiobooks focus: 12-row genre & author hub, loaded progressively */}
      {!showMusic ? (
        <div className="mt-8 sm:mt-9">
          <AudiobookHub reloadToken={booksNonce} onBackToAll={() => setFocus('all')} />
        </div>
      ) : null}

      {showMusic && data ? (
        <div className="mt-8 flex flex-col gap-11 sm:mt-9">
          {showMusic ? (
            <>
              {/* 0 — Listening History (signed-in listeners, synced to the cloud) */}
              {historyTracks.length > 0 ? (
                <Shelf
                  title="Listening History"
                  hint={
                    historyHidden
                      ? undefined
                      : 'Pick up where you left off · synced to your account'
                  }
                  resetKey={catalogKey}
                  contentId="listening-history-row"
                  collapsed={historyHidden}
                  headerAction={
                    <button
                      type="button"
                      onClick={toggleHistoryHidden}
                      aria-expanded={!historyHidden}
                      aria-controls="listening-history-row"
                      aria-label={
                        historyHidden ? 'Show listening history' : 'Hide listening history'
                      }
                      title={historyHidden ? 'Show listening history' : 'Hide listening history'}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-[11px] font-bold text-muted transition-colors duration-150 hover:border-accent-soft/50 hover:bg-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70"
                    >
                      {historyHidden ? (
                        <ChevronDownIcon className="h-4 w-4" />
                      ) : (
                        <ChevronUpIcon className="h-4 w-4" />
                      )}
                      {historyHidden ? 'Show' : 'Hide'}
                    </button>
                  }
                  allContent={historyTracks.map((track) =>
                    trackCard(track, historyIds, 'Listening History', true, 'history'),
                  )}
                >
                  {historyTracks.map((track) =>
                    trackCard(track, historyIds, 'Listening History', false, 'history'),
                  )}
                </Shelf>
              ) : null}

              {/* 0.5 — Swar Mixes & personalised rows (auto-curated from plays, likes, playlists) */}
              {!recUnlocked ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-card/50 px-4 py-3.5 sm:px-5">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-accent/30 bg-accent/10 text-accent-soft">
                      <SparkleIcon className="h-4 w-4" />
                    </span>
                    <p className="text-[13px] font-bold text-ink sm:text-sm">
                      Play or like a few songs to unlock your custom Swar Mixes
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  {recLoading && swarMixes.length === 0 ? <ShelfSkeleton rows={2} /> : null}

                  {!recLoading && swarMixes.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-card/50 px-4 py-4 sm:px-5">
                      <p className="text-[13px] font-bold text-ink sm:text-sm">
                        {recError ?? 'Your Swar Mixes could not be built right now.'}
                      </p>
                      <button type="button" onClick={refreshRecs} className={ERROR_BUTTON}>
                        Try again
                      </button>
                    </div>
                  ) : null}

                  {swarMixes.length > 0 ? (
                    <Shelf
                      title="Swar Mixes"
                      hint="Auto-curated from your plays, likes and playlists · fresh songs mixed in"
                      resetKey={`${recs?.generatedAt ?? 0}-${catalogKey}`}
                      headerAction={
                        <button
                          type="button"
                          onClick={refreshRecs}
                          disabled={recLoading}
                          aria-label="Refresh Swar Mixes"
                          title="Refresh Swar Mixes"
                          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-[11px] font-bold text-muted transition-colors duration-150 hover:border-accent-soft/50 hover:bg-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70 disabled:cursor-wait disabled:opacity-60"
                        >
                          <RefreshGlyph spinning={recLoading} />
                          {recLoading ? 'Refreshing…' : 'Refresh'}
                        </button>
                      }
                      allContent={swarMixes.map((mix) => swarMixCard(mix, true))}
                    >
                      {swarMixes.map((mix) => swarMixCard(mix))}
                    </Shelf>
                  ) : null}
                </>
              )}

              {/* Sound Story — live listening recap companion beside Swar Mixes */}
              <SoundStoryBanner />

              {/* 1 — Trending Now Across India */}
              {allTrending.length > 0 ? (
                <Shelf
                  title="Trending Now Across India"
                  hint="Live viral songs · one click plays instantly"
                  resetKey={catalogKey}
                  allContent={allTrending.map((track) =>
                    trackCard(track, trendingIds, 'Trending Now Across India', true, 'trending'),
                  )}
                >
                  {allTrending.map((track) =>
                    trackCard(track, trendingIds, 'Trending Now Across India', false, 'trending'),
                  )}
                </Shelf>
              ) : null}

              {/* 2 — Popular Albums & Singles */}
              {allAlbums.length > 0 ? (
                <Shelf
                  title="Popular Albums & Singles"
                  hint="Aashiqui 2, Sanam Teri Kasam, Raanjhan and trending singles"
                  resetKey={catalogKey}
                  allContent={allAlbums.map((album) => albumCard(album, true, 'popular'))}
                  onLoadMore={() => void loadMore('albums')}
                  hasMore={!moreDone.albums}
                  loadingMore={Boolean(moreLoading.albums)}
                >
                  {allAlbums.map((album) => albumCard(album, false, 'popular'))}
                </Shelf>
              ) : null}

              {/* 1st personalised shelf — Made For [First Name] */}
              {renderRecShelf(madeForShelf)}

              {/* 3 — Artist Radio & Non-Stop Mixes */}
              {allRadio.length > 0 ? (
                <Shelf
                  title="Artist Radio & Non-Stop Mixes"
                  hint="Arijit Singh, Shreya Ghoshal, Atif Aslam, KK, Pritam, Diljit Dosanjh, A.R. Rahman, Kishore Kumar"
                  resetKey={catalogKey}
                  allContent={allRadio.map((mix) => radioCard(mix, true))}
                >
                  {allRadio.map((mix) => radioCard(mix))}
                </Shelf>
              ) : null}

              {/* 4 — Artists Everyone Is Streaming */}
              {allArtists.length > 0 ? (
                <Shelf
                  title="Artists Everyone Is Streaming"
                  hint={`${allArtists.length} artists · tap to open, play to shuffle`}
                  resetKey={catalogKey}
                  allContent={allArtists.map((artist) => artistCard(artist, true))}
                  onLoadMore={() => void loadMore('artists')}
                  hasMore={!moreDone.artists}
                  loadingMore={Boolean(moreLoading.artists)}
                >
                  {allArtists.map((artist) => artistCard(artist))}
                </Shelf>
              ) : null}

              {/* 2nd personalised shelf — Because You Listened To [Top Artist #1] */}
              {renderRecShelf(artistRecShelves[0])}

              {/* 5 — Bengali & Regional Soul */}
              {allBengali.length + allBengaliTracks.length > 0 ? (
                <Shelf
                  title="Bengali & Regional Soul"
                  hint={`${allBengali.length} Bengali playlists · ${allBengaliTracks.length} Bangla tracks`}
                  resetKey={catalogKey}
                  allContent={
                    <>
                      {allBengali.map((playlist) => playlistCard(playlist, true, 'bengali'))}
                      {allBengaliTracks.map((track) =>
                        trackCard(
                          track,
                          bengaliTrackIds,
                          'Bengali & Regional Soul',
                          true,
                          'bengali-song',
                        ),
                      )}
                    </>
                  }
                >
                  {allBengali.map((playlist) => playlistCard(playlist, false, 'bengali'))}
                  {allBengaliTracks.map((track) =>
                    trackCard(
                      track,
                      bengaliTrackIds,
                      'Bengali & Regional Soul',
                      false,
                      'bengali-song',
                    ),
                  )}
                </Shelf>
              ) : null}

              {/* 6 — One-Sided Love & Heartbreak */}
              {allHeartbreak.length > 0 ? (
                <Shelf
                  title="One-Sided Love & Heartbreak"
                  hint="Unrequited feelings, slow burns and healing anthems"
                  resetKey={catalogKey}
                  allContent={allHeartbreak.map((playlist) =>
                    playlistCard(playlist, true, 'heartbreak'),
                  )}
                >
                  {allHeartbreak.map((playlist) => playlistCard(playlist, false, 'heartbreak'))}
                </Shelf>
              ) : null}

              {/* 3rd personalised shelf — Because You Listened To [Top Artist #2] */}
              {renderRecShelf(artistRecShelves[1])}

              {/* Stage 2: shelves 7–13 load progressively right after the first six paint */}
              {!extras && (extrasLoading || !extrasError) ? (
                <div aria-live="polite" aria-busy="true">
                  <div className="mb-4 flex items-center gap-2.5 text-xs font-semibold text-muted">
                    <span
                      aria-hidden="true"
                      className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent-soft"
                    />
                    Loading more shelves — late-night, charts, Punjabi, golden era, fresh 2026 and
                    audiobooks…
                  </div>
                  <ShelfSkeleton rows={2} />
                </div>
              ) : null}

              {!extras && extrasError ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-card/50 px-5 py-6">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-ink">The next shelves could not be loaded</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">
                      {extrasError}. The first six shelves are still ready to play.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExtrasNonce((n) => n + 1)}
                    className={ERROR_BUTTON}
                  >
                    Try again
                  </button>
                </div>
              ) : null}

              {extras ? (
                <>
                  {/* 7 — Late Night & 1 AM Feels */}
                  {allLateNight.length > 0 ? (
                    <Shelf
                      title="Late Night & 1 AM Feels"
                      hint="Lo-fi, acoustic, slow romantic and midnight chill"
                      resetKey={extrasKey}
                      allContent={allLateNight.map((playlist) =>
                        playlistCard(playlist, true, 'latenight'),
                      )}
                    >
                      {allLateNight.map((playlist) =>
                        playlistCard(playlist, false, 'latenight'),
                      )}
                    </Shelf>
                  ) : null}

                  {/* 8 — Top Charts & Viral Reels */}
                  {allCharts.length > 0 ? (
                    <Shelf
                      title="Top Charts & Viral Reels"
                      hint={`${allCharts.length} chart and reels playlists · updated live`}
                      resetKey={extrasKey}
                      allContent={allCharts.map((playlist) => playlistCard(playlist, true, 'charts'))}
                    >
                      {allCharts.map((playlist) => playlistCard(playlist, false, 'charts'))}
                    </Shelf>
                  ) : null}

                  {/* 9 — Punjabi Beats & High Energy */}
                  {allPunjabi.length > 0 ? (
                    <Shelf
                      title="Punjabi Beats & High Energy"
                      hint="AP Dhillon, Diljit, Sidhu and party starters"
                      resetKey={extrasKey}
                      allContent={allPunjabi.map((playlist) =>
                        playlistCard(playlist, true, 'punjabi'),
                      )}
                    >
                      {allPunjabi.map((playlist) => playlistCard(playlist, false, 'punjabi'))}
                    </Shelf>
                  ) : null}

                  {/* 10 — Golden Era: 90s & 2000s Evergreen */}
                  {allGolden.length > 0 ? (
                    <Shelf
                      title="Golden Era: 90s & 2000s Evergreen"
                      hint="Nostalgic Bollywood love and sad classics"
                      resetKey={extrasKey}
                      allContent={allGolden.map((playlist) => playlistCard(playlist, true, 'golden'))}
                    >
                      {allGolden.map((playlist) => playlistCard(playlist, false, 'golden'))}
                    </Shelf>
                  ) : null}

                  {/* 11 — Fresh 2026 Releases */}
                  {allFresh.length > 0 ? (
                    <Shelf
                      title="Fresh 2026 Releases"
                      hint="Newly released albums and singles"
                      resetKey={extrasKey}
                      allContent={allFresh.map((album) => albumCard(album, true, 'fresh'))}
                    >
                      {allFresh.map((album) => albumCard(album, false, 'fresh'))}
                    </Shelf>
                  ) : null}

                  {/* 12 — Interactive Mood & Genre Explorer */}
                  <div className="rounded-xl border border-line/70 bg-card/50 p-4 sm:p-5">
                    <div className="min-w-0">
                      <h2
                        className="flex items-center gap-2 text-[21px] font-extrabold leading-tight tracking-[-0.02em] text-ink sm:text-[24px]"
                      >
                        <ExpandIcon className="h-5 w-5 shrink-0 text-accent-soft" />
                        Interactive Mood &amp; Genre Explorer
                      </h2>
                      <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
                        Tap a mood or genre to rebuild the live shelf below instantly — every chip
                        pulls up to 40 fresh playlists from the music catalog.
                      </p>
                    </div>

                    <div
                      className="mt-4 flex flex-wrap gap-2"
                      role="group"
                      aria-label="Mood and genre explorer"
                    >
                      {EXPLORE_MOODS.map((mood) => {
                        const active = explore?.label === mood.label;
                        return (
                          <button
                            key={mood.label}
                            type="button"
                            aria-pressed={active}
                            onClick={() => chooseMood(mood.label)}
                            className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-4 text-[13px] font-bold transition-colors duration-150 ${
                              active
                                ? 'border-accent bg-accent text-night shadow-glow'
                                : 'border-line bg-bg text-ink hover:border-accent-soft/50 hover:bg-hover'
                            }`}
                          >
                            {mood.label}
                            {active && explore?.loading ? (
                              <span
                                aria-hidden="true"
                                className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-night/25 border-t-night"
                              />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-5" aria-live="polite">
                      {explore ? (
                        explore.loading ? (
                          <div className="flex items-center gap-2.5 rounded-lg border border-line/60 bg-bg/50 px-4 py-4 text-sm font-semibold text-muted">
                            <span
                              aria-hidden="true"
                              className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent-soft"
                            />
                            Loading {explore.label} playlists live…
                          </div>
                        ) : explorePlaylists.length === 0 ? (
                          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-line bg-bg/40 px-4 py-4 text-sm text-muted">
                            <span>
                              No {explore.label} playlists came back right now. Try another mood or
                              refresh.
                            </span>
                            <button
                              type="button"
                              onClick={() => loadMood(explore.label)}
                              className={ERROR_BUTTON}
                            >
                              Retry
                            </button>
                          </div>
                        ) : (
                          <Shelf
                            title={`${explore.label} · Live Playlist Mix`}
                            hint={`${explorePlaylists.length} playlists fetched live`}
                            resetKey={`${explore.label}:${explorePlaylists.length}`}
                            allContent={explorePlaylists.map((playlist) =>
                              playlistCard(playlist, true, 'mood'),
                            )}
                          >
                            {explorePlaylists.map((playlist) =>
                              playlistCard(playlist, false, 'mood'),
                            )}
                          </Shelf>
                        )
                      ) : (
                        <div className="rounded-lg border border-dashed border-line bg-bg/40 px-4 py-4 text-sm text-muted">
                          Pick a mood above to build a live playlist shelf.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 13 — Full-Length Audiobooks */}
                  {showBooksShelf && allBooks.length > 0 ? (
                    <Shelf
                      title="Full-Length Audiobooks"
                      hint="Free complete LibriVox books from Internet Archive"
                      resetKey={extrasKey}
                      allContent={allBooks.map((book) => bookCard(book, true, 'books'))}
                      onLoadMore={() => void loadMore('books')}
                      hasMore={!moreDone.books}
                      loadingMore={Boolean(moreLoading.books)}
                    >
                      {allBooks.map((book) => bookCard(book, false, 'books'))}
                    </Shelf>
                  ) : null}
                </>
              ) : null}

              {/* Conditional personalised audiobook pick, placed further down with the books */}
              {renderRecShelf(audiobookRecShelf)}
            </>
          ) : null}

          {/* User-created playlists */}
          {showMusic && customReversed.length > 0 ? (
            <Shelf
              title="Your Playlists"
              hint={`${customReversed.length} created by you`}
              resetKey={String(customReversed.length)}
              allContent={[
                ...customReversed.map((playlist) => customPlaylistCard(playlist, true)),
                newPlaylistTile(true),
              ]}
            >
              {customReversed.map((playlist) => customPlaylistCard(playlist))}
              {newPlaylistTile()}
            </Shelf>
          ) : null}

          {showMusic && localIds.length === 0 ? (
            <p className="text-xs leading-relaxed text-faint">
              Got music of your own? Open{' '}
              <button
                type="button"
                onClick={() => navigate({ type: 'playlist', id: 'local' })}
                className="font-semibold text-muted underline decoration-line underline-offset-2 hover:text-ink"
              >
                Local Files
              </button>{' '}
              to add MP3, WAV, OGG or FLAC songs straight from this device — they play from local
              object URLs and never leave your browser.
            </p>
          ) : null}

          <p className="text-xs leading-relaxed text-faint">
            {allTrending.length + allBengaliTracks.length} playable songs ·{' '}
            {allAlbums.length + allFresh.length} albums · {allArtists.length} artists ·{' '}
            {summaryPlaylistCount} live playlists · {allBooks.length} audiobooks. Metadata and
            streams are fetched live from the music catalog, YouTube, Audius and Internet Archive;
            artwork loads straight from each source.
          </p>
        </div>
      ) : null}
    </div>
  );
}
