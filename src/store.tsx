import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  TRACKS,
  albumsById,
  artForId,
  artistsById,
  artForNewPlaylist,
  getAlbumTrackIds,
  getArtistTrackIds,
  getCatalogVersion,
  playlistsById,
  registerBundle,
  registerTracks,
  subscribeCatalog,
  tracksById,
} from './data/catalog';
import {
  getAlbumPage,
  getArtistPage,
  getPlaylistDetails,
  getSimilarTracks,
  resolveTrackStreams,
  slugify,
} from './services/musicApi';
import type {
  ImportPlaylistDraft,
  ImportPlaylistPrefill,
} from './services/playlistImporter';
import {
  EQ_PRESETS,
  FLAT_EQ_BANDS,
  attachAudioFx,
  probeStreamCors,
  type AudioFxHandle,
  type AudioFxStatus,
  type EqPresetId,
  type EqPresetKey,
} from './services/audioFx';
import { clearRecommendationCache } from './services/recommendations';
import { getOfflineAudioUrl } from './services/offlineStorage';
import {
  registerMediaSessionHandlers,
  updateMediaSessionMetadata,
  updateMediaSessionPlaybackState,
} from './services/mediaSession';
import {
  createEmptyListeningStats,
  readStoredListeningStats,
  recordListeningSeconds,
  recordTrackPlay,
  storySongToTrack,
  writeStoredListeningStats,
  type ListeningStats,
  type StoryTimeframe,
  type StoryTrack,
} from './services/listeningStats';
import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
import { auth, googleProvider, signOutFirebase } from './services/firebase';
import {
  BetaFullError,
  HISTORY_LIMIT,
  createCloudLibraryWriter,
  deleteCloudLibraryData,
  formatFirebaseError,
  isSignInCancelledError,
  libraryFingerprint,
  loadCloudLibrary,
  mergeLibraries,
  normalizeCloudLibrary,
  normalizeHistoryEntries,
  registerOrVerifyUser,
  saveCloudLibrary,
  shouldFallbackToRedirect,
  toCloudUser,
  type CloudLibrary,
  type CloudLibraryWriter,
  type CloudSyncStatus,
  type CloudUser,
  type HistoryEntry,
} from './services/cloudSync';
import type {
  Album,
  AppSettings,
  Art,
  Artist,
  CustomPlaylist,
  DeletedPlaylist,
  Playlist,
  PlaylistActivityEntry,
  PlaylistActivityTrack,
  RepeatMode,
  SearchFilter,
  StreamingQuality,
  StreamSource,
  Track,
  UserProfileInfo,
  View,
} from './types';

const STORAGE_KEY = 'midnight-villain-player-v2';
const RECENTS_KEY = 'midnight-villain-recents-v1';
const MAX_CONSECUTIVE_FAILURES = 3;
const ACTIVITY_LIMIT = 80;
const DELETED_PLAYLISTS_LIMIT = 50;

export const DEFAULT_SETTINGS: AppSettings = {
  discoveryLanguage: 'auto',
  streamingQuality: 'automatic',
  normalizeVolume: false,
  compactLibrary: false,
  showQueueOnPlay: false,
  keyboardShortcuts: true,
  trackListeningActivity: true,
  showCreatedPlaylists: true,
  swarAtmosphere: true,
  batteryFriendlyAtmosphere: false,
};
const ART_KINDS = [
  'eclipse',
  'monolith',
  'waves',
  'rings',
  'grid',
  'prism',
  'aurora',
  'skyline',
  'orbit',
  'bloom',
  'liked',
] as const;

interface PersistedState {
  likedIds?: string[];
  customPlaylists?: CustomPlaylist[];
  recentHistory?: HistoryEntry[];
  volume?: number;
  muted?: boolean;
  autoRadio?: boolean;
  shuffle?: boolean;
  repeat?: RepeatMode;
  playbackRate?: number;
  crossfadeSeconds?: number;
  eqBands?: number[];
  eqPreset?: EqPresetKey;
  spatial?: boolean;
  settings?: Partial<AppSettings>;
  profile?: UserProfileInfo;
  deletedPlaylists?: DeletedPlaylist[];
  recentActivity?: PlaylistActivityEntry[];
}

export type AuthModalKind = 'signin' | 'beta-full';
export type SleepTimerPreset = 'off' | 15 | 30 | 45 | 60 | 'track';
export type SleepTimerState =
  | { mode: 'off' }
  | { mode: 'time'; endsAt: number; minutes: number }
  | { mode: 'track' };

export type SuiteSection = 'speed' | 'sleep' | 'effects';

export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export const CROSSFADE_OPTIONS = [0, 3, 5, 8, 12] as const;

const EQ_PRESET_IDS: readonly EqPresetKey[] = ['flat', 'bass', 'vocal', 'warm', 'spatial', 'custom'];

function isArt(value: unknown): value is Art {
  if (!value || typeof value !== 'object') return false;
  const v = value as { kind?: unknown; palette?: unknown };
  return (
    typeof v.kind === 'string' &&
    (ART_KINDS as readonly string[]).includes(v.kind) &&
    typeof v.palette === 'number'
  );
}

function readPersisted(): PersistedState {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw) as PersistedState;
    const likedIds = Array.isArray(data.likedIds)
      ? data.likedIds.filter((id): id is string => typeof id === 'string')
      : undefined;
    const customPlaylists = Array.isArray(data.customPlaylists)
      ? data.customPlaylists
          .filter(
            (p): p is CustomPlaylist =>
              Boolean(p) &&
              typeof p.id === 'string' &&
              typeof p.title === 'string' &&
              typeof p.description === 'string' &&
              isArt(p.art) &&
              Array.isArray(p.trackIds),
          )
          .map((p) => ({
            ...p,
            customCover:
              typeof p.customCover === 'string' && p.customCover ? p.customCover : undefined,
            trackIds: p.trackIds.filter((id) => typeof id === 'string'),
            createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
          }))
      : undefined;
    const recentHistory = Array.isArray(data.recentHistory)
      ? normalizeHistoryEntries(data.recentHistory)
      : undefined;
    const volume =
      typeof data.volume === 'number' && Number.isFinite(data.volume)
        ? Math.min(1, Math.max(0, data.volume))
        : undefined;
    const repeat: RepeatMode | undefined =
      data.repeat === 'off' || data.repeat === 'all' || data.repeat === 'one' ? data.repeat : undefined;
    const playbackRate =
      typeof data.playbackRate === 'number' && Number.isFinite(data.playbackRate)
        ? Math.min(2, Math.max(0.5, data.playbackRate))
        : undefined;
    const crossfadeSeconds =
      typeof data.crossfadeSeconds === 'number' && Number.isFinite(data.crossfadeSeconds)
        ? Math.min(20, Math.max(0, data.crossfadeSeconds))
        : undefined;
    const eqBands = Array.isArray(data.eqBands)
      ? FLAT_EQ_BANDS.map((_, index) => {
          const value = data.eqBands?.[index];
          return typeof value === 'number' && Number.isFinite(value)
            ? Math.min(12, Math.max(-12, value))
            : 0;
        })
      : undefined;
    const eqPreset =
      typeof data.eqPreset === 'string' && EQ_PRESET_IDS.includes(data.eqPreset as EqPresetKey)
        ? (data.eqPreset as EqPresetKey)
        : undefined;
    const extra = normalizeCloudLibrary({
      profile: data.profile,
      settings: data.settings,
      deletedPlaylists: data.deletedPlaylists,
      recentActivity: data.recentActivity,
    });
    return {
      likedIds,
      customPlaylists,
      recentHistory,
      volume,
      muted: typeof data.muted === 'boolean' ? data.muted : undefined,
      autoRadio: typeof data.autoRadio === 'boolean' ? data.autoRadio : undefined,
      shuffle: typeof data.shuffle === 'boolean' ? data.shuffle : undefined,
      repeat,
      playbackRate,
      crossfadeSeconds,
      eqBands,
      eqPreset,
      spatial: typeof data.spatial === 'boolean' ? data.spatial : undefined,
      settings: extra.settings,
      profile: extra.profile,
      deletedPlaylists: extra.deletedPlaylists,
      recentActivity: extra.recentActivity,
    };
  } catch {
    return {};
  }
}

function readRecents(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENTS_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw) as unknown;
    return Array.isArray(data) ? data.filter((id): id is string => typeof id === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function streamKbps(quality?: string): number {
  const text = quality ?? '';
  const match = text.match(/(\d{2,3})\s*k/i);
  if (match) return Number(match[1]);
  if (/high|320/i.test(text)) return 320;
  if (/normal|standard|160/i.test(text)) return 160;
  if (/low|\b96\b/i.test(text)) return 96;
  return 0;
}

/** Reorders stream candidates according to the listener's quality preference. */
function orderStreamsForQuality(
  streams: StreamSource[],
  quality: StreamingQuality,
): StreamSource[] {
  if (quality === 'automatic' || streams.length < 2) return streams;
  const ranked = streams
    .map((stream, index) => ({ stream, index, kbps: streamKbps(stream.quality) }))
    .sort((a, b) => {
      if (a.kbps === 0 && b.kbps === 0) return a.index - b.index;
      if (a.kbps === 0) return 1;
      if (b.kbps === 0) return -1;
      const diff =
        quality === 'normal' ? Math.abs(a.kbps - 160) - Math.abs(b.kbps - 160) : b.kbps - a.kbps;
      return diff || a.index - b.index;
    });
  return ranked.map((entry) => entry.stream);
}

function dedupeStreamList(streams: StreamSource[]): StreamSource[] {
  const seen = new Set<string>();
  const out: StreamSource[] = [];
  for (const stream of streams) {
    if (!stream || typeof stream.url !== 'string' || !/^(https?:\/\/|blob:)/i.test(stream.url)) continue;
    if (seen.has(stream.url)) continue;
    seen.add(stream.url);
    out.push(stream);
  }
  return out;
}

function viewKey(view: View): string {
  if (
    view.type === 'home' ||
    view.type === 'search' ||
    view.type === 'profile' ||
    view.type === 'account' ||
    view.type === 'recents' ||
    view.type === 'offline' ||
    view.type === 'settings'
  ) {
    return view.type;
  }
  if (view.type === 'author') return `author:${view.name}`;
  return `${view.type}:${view.id}`;
}

interface HistoryState {
  entries: View[];
  index: number;
}

export interface PlayCollectionOptions {
  startTrackId?: string;
  label?: string;
  shuffle?: boolean;
}

export interface PlayEntityOptions {
  startTrackId?: string;
  shuffle?: boolean;
  label?: string;
}

export interface AppContextValue {
  // Navigation & search
  view: View;
  navigate: (view: View) => void;
  goBack: () => void;
  goForward: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  query: string;
  setQuery: (q: string) => void;
  clearQuery: () => void;
  submitSearch: () => void;
  searchFilter: SearchFilter;
  setSearchFilter: (f: SearchFilter) => void;

  // Library
  likedIds: string[];
  isLiked: (trackId: string) => boolean;
  toggleLike: (trackId: string) => void;
  customPlaylists: CustomPlaylist[];
  createPlaylist: (title: string, description: string) => string;
  addTrackToPlaylist: (playlistId: string, trackId: string) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  /** Permanently removes a user-created/imported playlist (synced to Firestore). */
  deletePlaylist: (playlistId: string) => void;
  /** Saves a compressed cover data URL, or clears it when passed null. */
  setPlaylistCover: (playlistId: string, coverDataUrl: string | null) => void;
  localTracks: Track[];
  addLocalFiles: (files: FileList | File[]) => number;
  recentPlaylists: Playlist[];
  recentHistory: HistoryEntry[];

  // Profile, preferences & recovery
  profile: UserProfileInfo;
  updateProfile: (patch: Partial<UserProfileInfo>) => void;
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
  deletedPlaylists: DeletedPlaylist[];
  restorePlaylist: (playlistId: string) => void;
  recentActivity: PlaylistActivityEntry[];
  clearRecents: () => void;
  removeRecentEntries: (trackIds: string[]) => void;
  removeActivityEntry: (activityId: string) => void;

  // Account & cloud sync
  authUser: CloudUser | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  authModal: AuthModalKind | null;
  cloudStatus: CloudSyncStatus;
  cloudError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  signOutEverywhere: () => Promise<void>;
  syncNow: () => Promise<void>;
  deleteAccountData: () => Promise<void>;
  openAuthModal: () => void;
  closeAuthModal: () => void;

  // Playback
  queue: string[];
  queueIndex: number;
  currentTrack: Track | null;
  sourceLabel: string;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  buffering: boolean;
  streamQuality: string | null;
  playbackError: string | null;
  shuffle: boolean;
  repeat: RepeatMode;
  volume: number;
  muted: boolean;
  autoRadio: boolean;
  radioLoading: boolean;
  catalogVersion: number;
  playCollection: (ids: string[], options?: PlayCollectionOptions) => void;
  playTrackInList: (ids: string[], trackId: string, label?: string) => void;
  playPlaylist: (id: string, options?: PlayEntityOptions) => Promise<void>;
  playAlbum: (id: string, options?: PlayEntityOptions) => Promise<void>;
  playArtist: (id: string, options?: PlayEntityOptions) => Promise<void>;
  togglePlay: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setVolume: (value: number) => void;
  toggleMute: () => void;
  jumpToQueueIndex: (index: number) => void;
  /** Appends a track to the end of the play queue (or starts playing it when the queue is empty). */
  addToQueue: (trackId: string) => void;
  toggleAutoRadio: () => void;

  // Advanced playback suite
  playbackRate: number;
  setPlaybackRate: (rate: number) => void;
  cyclePlaybackRate: () => void;
  sleepTimer: SleepTimerState;
  sleepRemaining: number | null;
  setSleepTimer: (preset: SleepTimerPreset) => void;
  crossfadeSeconds: number;
  setCrossfadeSeconds: (seconds: number) => void;
  eqBands: number[];
  eqPreset: EqPresetKey;
  eqSpatial: boolean;
  fxStatus: AudioFxStatus;
  fxEnabled: boolean;
  karaokeMode: boolean;
  toggleKaraokeMode: () => void;
  /** Live 0..1 spectrum for Swar Atmosphere; null when Web Audio is unavailable. */
  readAtmosphereLevels: (count: number) => number[] | null;
  setEqBand: (index: number, gain: number) => void;
  selectEqPreset: (id: EqPresetId) => void;
  toggleSpatial: () => void;
  resetEq: () => void;

  // Overlays
  queueOpen: boolean;
  toggleQueue: () => void;
  closeQueue: () => void;
  lyricsOpen: boolean;
  toggleLyrics: () => void;
  closeLyrics: () => void;
  suiteOpen: boolean;
  suiteSection: SuiteSection;
  setSuiteSection: (section: SuiteSection) => void;
  openSuite: (section: SuiteSection) => void;
  closeSuite: () => void;
  mobilePlayerOpen: boolean;
  setMobilePlayerOpen: (open: boolean) => void;
  createOpen: boolean;
  setCreateOpen: (open: boolean) => void;
  addTracksPlaylistId: string | null;
  openAddTracks: (playlistId: string) => void;
  closeAddTracks: () => void;
  importOpen: boolean;
  importPrefill: ImportPlaylistPrefill | null;
  openImportModal: (prefill?: ImportPlaylistPrefill) => void;
  closeImportModal: () => void;
  /** Adds the imported playlist to the library now, or after Google sign-in. Returns its new id. */
  saveImportedPlaylist: (draft: ImportPlaylistDraft) => string | null;

  // Listening stats & "Your Sound Story"
  listeningStats: ListeningStats;
  storyOpen: boolean;
  storyTimeframe: StoryTimeframe;
  openSoundStory: (timeframe?: StoryTimeframe) => void;
  closeSoundStory: () => void;
  /** Plays a chart entry from the story (registers its stream metadata if the catalog trimmed it). */
  playStorySong: (song: StoryTrack) => void;
  /** Saves top tracks as a real library playlist. Returns the new playlist id. */
  saveStoryMix: (songs: StoryTrack[], title: string, description: string) => string | null;
  /** Pauses main playback for a Sound Story snippet; remembers to resume it afterwards. */
  pauseMainForPreview: () => void;
  resumeMainAfterPreview: () => void;
  /** Forgets a preview pause without resuming (used when starting a new track). */
  clearPreviewPause: () => void;

  // Toast
  toast: string | null;
  notify: (message: string, durationMs?: number) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [persisted] = useState<PersistedState>(() => readPersisted());

  /* ---------------- Overlay state ---------------- */
  const [queueOpen, setQueueOpen] = useState(false);
  const [mobilePlayerOpen, setMobilePlayerOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [addTracksPlaylistId, setAddTracksPlaylistId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importPrefill, setImportPrefill] = useState<ImportPlaylistPrefill | null>(null);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [suiteOpen, setSuiteOpen] = useState(false);
  const [suiteSection, setSuiteSection] = useState<SuiteSection>('speed');
  const [authUser, setAuthUser] = useState<CloudUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authModal, setAuthModal] = useState<AuthModalKind | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>('offline');
  const [cloudError, setCloudError] = useState<string | null>(null);

  /* ---------------- Navigation history ---------------- */
  const [history, setHistory] = useState<HistoryState>({
    entries: [{ type: 'home' }],
    index: 0,
  });
  const view = history.entries[history.index] ?? { type: 'home' };
  const [query, setQueryState] = useState('');
  const [searchFilter, setSearchFilter] = useState<SearchFilter>('all');
  const [recentPlaylistIds, setRecentPlaylistIds] = useState<string[]>(() => readRecents());

  const pushView = useCallback((next: View) => {
    setHistory((h) => {
      const current = h.entries[h.index];
      if (current && viewKey(current) === viewKey(next)) return h;
      const entries = [...h.entries.slice(0, h.index + 1), next].slice(-60);
      return { entries, index: entries.length - 1 };
    });
  }, []);

  const navigate = useCallback(
    (next: View) => {
      if (viewKey(view) !== viewKey(next)) {
        pushView(next);
      }
      if (next.type === 'playlist') {
        setRecentPlaylistIds((prev) => [next.id, ...prev.filter((id) => id !== next.id)].slice(0, 6));
      }
      if (next.type !== 'search') setQueryState('');
      setSearchFilter('all');
      setQueueOpen(false);
    },
    [pushView, view],
  );

  const goBack = useCallback(() => {
    setHistory((h) => (h.index > 0 ? { ...h, index: h.index - 1 } : h));
    setQueueOpen(false);
  }, []);

  const goForward = useCallback(() => {
    setHistory((h) => (h.index < h.entries.length - 1 ? { ...h, index: h.index + 1 } : h));
    setQueueOpen(false);
  }, []);

  const submitSearch = useCallback(() => {
    if (view.type !== 'search') pushView({ type: 'search' });
    setQueueOpen(false);
  }, [pushView, view.type]);

  const setQuery = useCallback(
    (value: string) => {
      setQueryState(value);
      if (value.trim().length > 0 && view.type !== 'search') {
        pushView({ type: 'search' });
        setSearchFilter('all');
        setQueueOpen(false);
      }
    },
    [pushView, view.type],
  );

  const clearQuery = useCallback(() => setQueryState(''), []);

  /* ---------------- Library ---------------- */
  const [likedIds, setLikedIds] = useState<string[]>(() => persisted.likedIds ?? []);
  const [customPlaylists, setCustomPlaylists] = useState<CustomPlaylist[]>(
    () => persisted.customPlaylists ?? [],
  );
  const [recentHistory, setRecentHistory] = useState<HistoryEntry[]>(
    () => persisted.recentHistory ?? [],
  );
  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...(persisted.settings ?? {}),
  }));
  const [profile, setProfile] = useState<UserProfileInfo>(() => persisted.profile ?? {});
  const [deletedPlaylists, setDeletedPlaylists] = useState<DeletedPlaylist[]>(
    () => persisted.deletedPlaylists ?? [],
  );
  const [recentActivity, setRecentActivity] = useState<PlaylistActivityEntry[]>(
    () => persisted.recentActivity ?? [],
  );
  const [listeningStats, setListeningStats] = useState<ListeningStats>(() =>
    readStoredListeningStats(),
  );
  const [storyOpen, setStoryOpen] = useState(false);
  const [storyTimeframe, setStoryTimeframe] = useState<StoryTimeframe>('week');
  const [statsCloudRevision, setStatsCloudRevision] = useState(0);
  const listeningStatsRef = useRef(listeningStats);
  listeningStatsRef.current = listeningStats;
  const statsPersistTimerRef = useRef<number | null>(null);
  const lastStatsCloudPushRef = useRef(0);
  const likedSet = useMemo(() => new Set(likedIds), [likedIds]);
  const likedIdsRef = useRef(likedIds);
  likedIdsRef.current = likedIds;
  const customPlaylistsRef = useRef(customPlaylists);
  customPlaylistsRef.current = customPlaylists;
  const recentHistoryRef = useRef(recentHistory);
  recentHistoryRef.current = recentHistory;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const profileInfoRef = useRef(profile);
  profileInfoRef.current = profile;
  const deletedPlaylistsRef = useRef(deletedPlaylists);
  deletedPlaylistsRef.current = deletedPlaylists;
  const recentActivityRef = useRef(recentActivity);
  recentActivityRef.current = recentActivity;

  const recentPlaylists = useMemo(
    () =>
      recentPlaylistIds
        .filter((id) => !customPlaylists.some((p) => p.id === id))
        .map((id) => playlistsById[id])
        .filter((p): p is Playlist => Boolean(p)),
    [recentPlaylistIds, customPlaylists],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(RECENTS_KEY, JSON.stringify(recentPlaylistIds));
    } catch {
      /* ignore */
    }
  }, [recentPlaylistIds]);

  /* ---------------- Toast ---------------- */
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const notify = useCallback((message: string, durationMs = 2600) => {
    setToast(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(
      () => setToast(null),
      Math.max(600, Number.isFinite(durationMs) ? durationMs : 2600),
    );
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  /* ---------------- Listening stats persistence (throttled) ---------------- */
  // Writes at most once every ~1.5s while a track is playing, and always
  // flushes on page hide so a refresh never loses more than a second.
  useEffect(() => {
    if (statsPersistTimerRef.current !== null) return undefined;
    statsPersistTimerRef.current = window.setTimeout(() => {
      statsPersistTimerRef.current = null;
      writeStoredListeningStats(listeningStatsRef.current);
    }, 1500);
    return undefined;
  }, [listeningStats]);

  useEffect(() => {
    const flush = () => {
      if (statsPersistTimerRef.current !== null) {
        window.clearTimeout(statsPersistTimerRef.current);
        statsPersistTimerRef.current = null;
      }
      writeStoredListeningStats(listeningStatsRef.current);
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  /* ---------------- Catalog reactivity ---------------- */
  const catalogVersion = useSyncExternalStore(subscribeCatalog, getCatalogVersion, getCatalogVersion);

  /* ---------------- Real HTML5 audio playback ---------------- */
  // A fresh HTMLAudioElement is created per playback session so a non-CORS
  // stream can never be trapped inside a tainted Web Audio graph.
  const [queue, setQueue] = useState<string[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [sessionNonce, setSessionNonce] = useState(0);
  const [source, setSource] = useState<{ ids: string[]; label: string }>({ ids: [], label: '' });
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [mediaDuration, setMediaDuration] = useState(0);
  const [buffering, setBuffering] = useState(false);
  const [streamQuality, setStreamQuality] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [shuffle, setShuffle] = useState<boolean>(() => persisted.shuffle ?? false);
  const [repeat, setRepeat] = useState<RepeatMode>(() => persisted.repeat ?? 'off');
  const [volume, setVolumeState] = useState<number>(() => persisted.volume ?? 0.72);
  const [muted, setMuted] = useState<boolean>(() => persisted.muted ?? false);
  const [autoRadio, setAutoRadio] = useState<boolean>(() => persisted.autoRadio ?? true);
  const [radioLoading, setRadioLoading] = useState(false);
  const lastVolumeRef = useRef(0.72);

  /* ---------------- Advanced playback suite ---------------- */
  const [playbackRate, setPlaybackRateState] = useState<number>(() =>
    Math.min(2, Math.max(0.5, persisted.playbackRate ?? 1)),
  );
  const [crossfadeSeconds, setCrossfadeSecondsState] = useState<number>(() =>
    Math.min(20, Math.max(0, persisted.crossfadeSeconds ?? 0)),
  );
  const [eqBands, setEqBands] = useState<number[]>(() => [
    ...(persisted.eqBands ?? FLAT_EQ_BANDS),
  ]);
  const [eqPreset, setEqPreset] = useState<EqPresetKey>(() => persisted.eqPreset ?? 'flat');
  const [eqSpatial, setEqSpatial] = useState<boolean>(() => persisted.spatial ?? false);
  const [fxStatus, setFxStatus] = useState<AudioFxStatus>('idle');
  const [karaokeMode, setKaraokeMode] = useState<boolean>(false);
  const [sleepTimer, setSleepTimerState] = useState<SleepTimerState>({ mode: 'off' });
  const [sleepRemaining, setSleepRemaining] = useState<number | null>(null);

  const fxEnabled = useMemo(
    () => eqSpatial || eqBands.some((value) => Math.abs(value) > 0.01),
    [eqBands, eqSpatial],
  );

  const safeIndex = queue.length > 0 ? Math.min(Math.max(queueIndex, 0), queue.length - 1) : 0;
  const currentTrackId = queue[safeIndex];
  const currentTrack: Track | null = currentTrackId ? tracksById[currentTrackId] ?? null : null;
  const duration = currentTrack
    ? mediaDuration > 0
      ? mediaDuration
      : Math.max(0, currentTrack.duration || 0)
    : 0;

  // Latest-value refs used by imperative audio callbacks.
  const desiredPlayingRef = useRef(false);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const queueIndexRef = useRef(safeIndex);
  queueIndexRef.current = safeIndex;
  const repeatRef = useRef(repeat);
  repeatRef.current = repeat;
  const autoRadioRef = useRef(autoRadio);
  autoRadioRef.current = autoRadio;
  const shuffleRef = useRef(shuffle);
  shuffleRef.current = shuffle;
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const currentTrackRef = useRef<Track | null>(currentTrack);
  currentTrackRef.current = currentTrack;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  // Auth, cloud-library and sign-in-gated playback refs.
  const authUserRef = useRef<CloudUser | null>(null);
  authUserRef.current = authUser;
  const authReadyRef = useRef(false);
  authReadyRef.current = authReady;
  const authBusyRef = useRef(false);
  authBusyRef.current = authBusy;
  const pendingPlayRef = useRef<(() => void) | null>(null);
  const pendingImportRef = useRef<(() => void) | null>(null);
  const playCollectionRef = useRef<(ids: string[], options?: PlayCollectionOptions) => void>(() => {});
  const playPlaylistRef = useRef<(id: string, options?: PlayEntityOptions) => Promise<void>>(
    async () => {},
  );
  const playAlbumRef = useRef<(id: string, options?: PlayEntityOptions) => Promise<void>>(
    async () => {},
  );
  const playArtistRef = useRef<(id: string, options?: PlayEntityOptions) => Promise<void>>(
    async () => {},
  );
  const togglePlayRef = useRef<() => void>(() => {});
  const nextRef = useRef<() => void>(() => {});
  const previousRef = useRef<() => void>(() => {});
  const seekRef = useRef<(seconds: number) => void>(() => {});
  const recordHistoryRef = useRef<(track: Track) => void>(() => {});
  const recordPlayRef = useRef<(track: Track) => void>(() => {});
  const previewPauseRef = useRef(false);
  const authFlowSeqRef = useRef(0);
  const cloudWriterRef = useRef<CloudLibraryWriter | null>(null);
  const cloudLoadedUidRef = useRef<string | null>(null);
  const lastSyncedLibraryRef = useRef('');
  const wasSignedInRef = useRef(false);

  // Per-session stream failover state.
  const candidatesRef = useRef<StreamSource[]>([]);
  const triedUrlsRef = useRef<Set<string>>(new Set());
  const failedUrlsRef = useRef<Set<string>>(new Set());
  const currentUrlRef = useRef<string | null>(null);
  const resolvedRef = useRef(false);
  const loadSeqRef = useRef(0);
  const failStreakRef = useRef(0);
  const radioBusyRef = useRef(false);
  const playNextRef = useRef<(track: Track, autoplay: boolean, seq: number) => void>(() => {});
  const failUrlRef = useRef<(url: string, seq?: number) => void>(() => {});
  const handleEndedRef = useRef<() => void>(() => {});
  const maybeTimedRef = useRef<(el: HTMLAudioElement, seq: number) => void>(() => {});

  // Advanced playback suite refs (mirrored so imperative audio callbacks read
  // the latest values without re-subscribing on every render).
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeFxRef = useRef<AudioFxHandle | null>(null);
  const fxWantedRef = useRef(fxEnabled || karaokeMode);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  const rateRef = useRef(playbackRate);
  const eqBandsRef = useRef(eqBands);
  const eqSpatialRef = useRef(eqSpatial);
  const karaokeRef = useRef(karaokeMode);
  const normalizeRef = useRef(settings.normalizeVolume);
  const crossfadeRef = useRef(crossfadeSeconds);
  const sleepRef = useRef(sleepTimer);
  const advancingRef = useRef(false);
  const crossfadeStartedRef = useRef(false);
  const crossfadeArmedRef = useRef(false);
  const crossfadeInRef = useRef(false);
  const sleepFadeStartedRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const fadingRef = useRef(false);
  const fadeTimerRef = useRef<number | null>(null);
  const rampTimerRef = useRef<number | null>(null);
  fxWantedRef.current = fxEnabled || karaokeMode;
  volumeRef.current = volume;
  mutedRef.current = muted;
  rateRef.current = playbackRate;
  eqBandsRef.current = eqBands;
  eqSpatialRef.current = eqSpatial;
  karaokeRef.current = karaokeMode;
  normalizeRef.current = settings.normalizeVolume;
  crossfadeRef.current = crossfadeSeconds;
  sleepRef.current = sleepTimer;

  // Fades and ramps are stepped with timers rather than requestAnimationFrame:
  // background tabs pause rAF entirely, which would stall crossfades and the
  // sleep-timer fade before they could finish.
  const cancelFade = useCallback(() => {
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    fadingRef.current = false;
  }, []);

  const cancelRamp = useCallback(() => {
    if (rampTimerRef.current !== null) {
      window.clearTimeout(rampTimerRef.current);
      rampTimerRef.current = null;
    }
  }, []);

  /** Tears down the active element + its Web Audio graph before a new session. */
  const teardownAudio = useCallback(() => {
    cancelFade();
    cancelRamp();
    pendingSeekRef.current = null;
    const fx = activeFxRef.current;
    activeFxRef.current = null;
    if (fx) {
      try {
        fx.dispose();
      } catch {
        /* already disposed */
      }
    }
    const el = activeAudioRef.current;
    activeAudioRef.current = null;
    if (el) {
      try {
        el.pause();
      } catch {
        /* ignore */
      }
      try {
        el.removeAttribute('src');
        el.load();
      } catch {
        /* ignore */
      }
    }
  }, [cancelFade, cancelRamp]);

  /**
   * Smoothly ramps the active element's volume down over `seconds`, then
   * invokes `onDone`. `restore` returns the element to its normal volume after
   * the fade (not wanted when advancing to a new track or pausing).
   */
  const startFadeOut = useCallback(
    (seconds: number, onDone?: () => void, restore = true) => {
      const el = activeAudioRef.current;
      if (!el) {
        onDone?.();
        return;
      }
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current);
        fadeTimerRef.current = null;
      }
      const startVolume = el.volume;
      const startAt = performance.now();
      const durationMs = Math.max(0, seconds) * 1000;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        fadeTimerRef.current = null;
        fadingRef.current = false;
        if (restore) {
          try {
            el.volume = mutedRef.current ? 0 : volumeRef.current;
          } catch {
            /* ignore */
          }
        }
        onDone?.();
      };
      if (durationMs <= 0) {
        try {
          el.volume = 0;
        } catch {
          /* ignore */
        }
        finish();
        return;
      }
      fadingRef.current = true;
      const step = () => {
        if (done) return;
        const t = Math.min(1, (performance.now() - startAt) / durationMs);
        try {
          el.volume = startVolume * (1 - t);
        } catch {
          /* ignore */
        }
        if (t < 1) {
          fadeTimerRef.current = window.setTimeout(step, 40);
        } else {
          finish();
        }
      };
      fadeTimerRef.current = window.setTimeout(step, 40);
    },
    [],
  );

  /** Smoothly ramps a freshly started element from silence to the target volume. */
  const rampVolumeIn = useCallback(
    (el: HTMLAudioElement, target: number, ms: number) => {
      cancelRamp();
      const startAt = performance.now();
      const durationMs = Math.max(120, ms);
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        rampTimerRef.current = null;
        try {
          el.volume = target;
        } catch {
          /* ignore */
        }
      };
      try {
        el.volume = 0;
      } catch {
        /* ignore */
      }
      const step = () => {
        if (done) return;
        const t = Math.min(1, (performance.now() - startAt) / durationMs);
        try {
          el.volume = target * t;
        } catch {
          /* ignore */
        }
        if (t < 1) {
          rampTimerRef.current = window.setTimeout(step, 40);
        } else {
          finish();
        }
      };
      rampTimerRef.current = window.setTimeout(step, 40);
    },
    [cancelRamp],
  );

  /**
   * Karaoke safety guard: a stream that can't be routed through Web Audio
   * must never be attached to a silent graph. Revert karaoke mode and surface
   * a brief toast while the normal HTMLAudioElement path keeps playing.
   */
  const notifyKaraokeUnavailable = useCallback(() => {
    if (!karaokeRef.current) return;
    karaokeRef.current = false;
    setKaraokeMode(false);
    setFxStatus('unavailable');
    notify('Vocal reduction not supported on this stream');
  }, [notify]);

  const readAtmosphereLevels = useCallback((count: number): number[] | null => {
    return activeFxRef.current?.readSpectrum(count) ?? null;
  }, []);

  /** Builds the Web Audio graph for an element and applies current settings. */
  const createFxForElement = useCallback((el: HTMLAudioElement): AudioFxHandle | null => {
    const fx = attachAudioFx(el);
    if (!fx) return null;
    activeFxRef.current = fx;
    fx.setBands(eqBandsRef.current);
    fx.setSpatial(eqSpatialRef.current);
    fx.setNormalize(normalizeRef.current);
    fx.setKaraoke(karaokeRef.current);
    void fx.resume();
    setFxStatus('active');
    return fx;
  }, []);

  /**
   * Reloads an element that is already playing in CORS mode, keeping its
   * position and play state. Web Audio only passes sound through when the
   * media was fetched with crossOrigin="anonymous" set before `src`; without
   * this reload the browser would taint the graph and output silence.
   */
  const reloadInCorsMode = useCallback(
    (el: HTMLAudioElement, url: string) => {
      const at = Number.isFinite(el.currentTime) && el.currentTime > 0 ? el.currentTime : 0;
      const shouldPlay = desiredPlayingRef.current;
      cancelFade();
      try {
        el.crossOrigin = 'anonymous';
      } catch {
        /* ignore */
      }
      pendingSeekRef.current = at > 0 ? at : null;
      try {
        el.src = url;
        el.load();
        if (at > 0) {
          try {
            // Before metadata this only stores the default start position.
            el.currentTime = at;
          } catch {
            /* applied again on loadedmetadata */
          }
        }
        if (shouldPlay) {
          const attempt = el.play();
          if (attempt && typeof attempt.catch === 'function') attempt.catch(() => undefined);
        }
      } catch {
        pendingSeekRef.current = null;
      }
    },
    [cancelFade],
  );

  /**
   * Turns Web Audio on for the active element. CORS is always probed first:
   *  - safe stream: attach the 5-band EQ + spatial graph and, if the element
   *    was loaded in normal cross-origin mode, reload it in CORS mode in
   *    place so the graph actually carries sound;
   *  - restricted stream: leave the element untouched on the plain dry path
   *    and report FX as unavailable for this stream.
   */
  const enableFxOnElement = useCallback(
    (el: HTMLAudioElement, url: string, seq: number) => {
      if (activeFxRef.current) {
        setFxStatus('active');
        return;
      }
      setFxStatus('checking');
      probeStreamCors(url)
        .then((safe) => {
          if (seq !== loadSeqRef.current || activeAudioRef.current !== el) return;
          if (activeFxRef.current) return;
          if (!fxWantedRef.current) {
            setFxStatus('idle');
            return;
          }
          if (!safe) {
            setFxStatus('unavailable');
            notifyKaraokeUnavailable();
            return;
          }
          const fx = createFxForElement(el);
          if (!fx) {
            setFxStatus('unavailable');
            notifyKaraokeUnavailable();
            return;
          }
          if (el.crossOrigin !== 'anonymous') reloadInCorsMode(el, url);
          else void fx.resume();
        })
        .catch(() => {
          if (seq === loadSeqRef.current && activeAudioRef.current === el) {
            setFxStatus('unavailable');
            notifyKaraokeUnavailable();
          }
        });
    },
    [createFxForElement, notifyKaraokeUnavailable, reloadInCorsMode],
  );

  const applyPlaying = useCallback((playing: boolean) => {
    desiredPlayingRef.current = playing;
    setIsPlaying(playing);
  }, []);

  /**
   * Stops any audio immediately and pauses the UI. Used when a signed-out
   * listener tries to play something or when a session ends.
   */
  const pauseForAuthGate = useCallback(() => {
    desiredPlayingRef.current = false;
    setIsPlaying(false);
    setBuffering(false);
    cancelFade();
    try {
      activeAudioRef.current?.pause();
    } catch {
      /* ignore */
    }
  }, [cancelFade]);

  /**
   * Sign-in gate for every playback entry point. Returns true when the
   * listener is signed in; otherwise it pauses playback, remembers the action
   * to resume after a successful Google sign-in and opens the sign-in modal
   * (once Firebase Auth has finished restoring any saved session).
   */
  const ensureSignedInForPlay = useCallback(
    (intent: () => void): boolean => {
      if (authUserRef.current) return true;
      pendingPlayRef.current = intent;
      pauseForAuthGate();
      if (authReadyRef.current) {
        setAuthError(null);
        setAuthModal('signin');
      }
      return false;
    },
    [pauseForAuthGate],
  );

  const handleUnplayable = useCallback(
    (track: Track, seq: number) => {
      if (seq !== loadSeqRef.current) return;
      currentUrlRef.current = null;
      setBuffering(false);
      setStreamQuality(null);
      cancelFade();
      try {
        activeAudioRef.current?.pause();
      } catch {
        /* ignore */
      }
      failStreakRef.current += 1;
      if (failStreakRef.current >= MAX_CONSECUTIVE_FAILURES) {
        advancingRef.current = false;
        applyPlaying(false);
        setPlaybackError(`Couldn't play “${track.title}” from any source.`);
        notify('Streams are unavailable right now — playback stopped');
        return;
      }
      const q = queueRef.current;
      const idx = queueIndexRef.current;
      if (idx + 1 < q.length) {
        notify(`Couldn't play “${track.title}” — trying the next track`);
        loadSeqRef.current += 1;
        queueIndexRef.current = idx + 1;
        setQueueIndex(idx + 1);
        setSessionNonce((n) => n + 1);
        return;
      }
      advancingRef.current = false;
      applyPlaying(false);
      loadSeqRef.current += 1;
      setPlaybackError(`Couldn't play “${track.title}”. No working stream was found.`);
      notify('Stream unavailable — try another track');
    },
    [applyPlaying, cancelFade, notify],
  );

  const resolveAndRetry = useCallback(
    (track: Track, autoplay: boolean, seq: number) => {
      if (resolvedRef.current || seq !== loadSeqRef.current) return;
      resolvedRef.current = true;
      setBuffering(true);
      resolveTrackStreams(track)
        .then((fresh) => {
          if (seq !== loadSeqRef.current) return;
          const known = new Set(candidatesRef.current.map((c) => c.url));
          const additions = dedupeStreamList(fresh).filter(
            (c) => !known.has(c.url) && !failedUrlsRef.current.has(c.url),
          );
          candidatesRef.current = orderStreamsForQuality(
            [...candidatesRef.current, ...additions],
            settingsRef.current.streamingQuality,
          );
          if (additions.length === 0) {
            handleUnplayable(track, seq);
            return;
          }
          playNextRef.current(track, autoplay && desiredPlayingRef.current, seq);
        })
        .catch(() => {
          if (seq !== loadSeqRef.current) return;
          handleUnplayable(track, seq);
        });
    },
    [handleUnplayable],
  );

  const playNext = useCallback(
    (track: Track, autoplay: boolean, seq: number) => {
      if (seq !== loadSeqRef.current) return;
      const next = candidatesRef.current.find(
        (c) => !triedUrlsRef.current.has(c.url) && !failedUrlsRef.current.has(c.url),
      );
      if (!next) {
        if (!resolvedRef.current) {
          resolveAndRetry(track, autoplay, seq);
          return;
        }
        handleUnplayable(track, seq);
        return;
      }
      triedUrlsRef.current.add(next.url);
      currentUrlRef.current = next.url;
      setStreamQuality(next.quality ?? null);
      setBuffering(true);
      setPlaybackError(null);

      // Each stream URL gets a fresh HTMLAudioElement. That way a stream
      // without CORS headers is never routed through a tainted Web Audio graph.
      teardownAudio();
      const shouldRampIn = crossfadeArmedRef.current;
      crossfadeArmedRef.current = false;
      crossfadeInRef.current = shouldRampIn;

      const el = new Audio();
      el.preload = 'auto';
      el.muted = mutedRef.current;
      el.volume = shouldRampIn || mutedRef.current ? 0 : volumeRef.current;
      try {
        el.playbackRate = rateRef.current;
      } catch {
        /* ignore */
      }
      activeAudioRef.current = el;

      const isCurrent = () => seq === loadSeqRef.current && activeAudioRef.current === el;
      const syncMediaSession = () => {
        if (!isCurrent()) return;
        const total =
          Number.isFinite(el.duration) && el.duration > 0
            ? el.duration
            : Math.max(0, track.duration || 0);
        const rate =
          Number.isFinite(el.playbackRate) && el.playbackRate > 0
            ? el.playbackRate
            : rateRef.current;
        updateMediaSessionPlaybackState(
          !el.paused && !el.ended,
          Number.isFinite(el.currentTime) ? el.currentTime : 0,
          total,
          rate,
        );
      };
      const onTimeUpdate = () => {
        if (!isCurrent()) return;
        // A pending CORS reload is restoring the position — hold the UI steady.
        if (pendingSeekRef.current !== null) return;
        setCurrentTime(el.currentTime || 0);
        maybeTimedRef.current(el, seq);
        syncMediaSession();
      };
      const onLoadedMetadata = () => {
        if (!isCurrent()) return;
        if (Number.isFinite(el.duration) && el.duration > 0) setMediaDuration(el.duration);
        setBuffering(false);
        const pending = pendingSeekRef.current;
        if (pending !== null) {
          pendingSeekRef.current = null;
          const upper = Number.isFinite(el.duration) && el.duration > 0 ? el.duration - 0.25 : pending;
          const at = Math.min(pending, Math.max(0, upper));
          try {
            el.currentTime = at;
            setCurrentTime(at);
          } catch {
            /* ignore */
          }
        }
        syncMediaSession();
      };
      const onDurationChange = () => {
        if (!isCurrent()) return;
        if (Number.isFinite(el.duration) && el.duration > 0) setMediaDuration(el.duration);
        syncMediaSession();
      };
      const onPlay = () => {
        if (!isCurrent()) return;
        syncMediaSession();
      };
      const onPause = () => {
        if (!isCurrent()) return;
        syncMediaSession();
      };
      const onRateChange = () => {
        if (!isCurrent()) return;
        syncMediaSession();
      };
      const onSeeked = () => {
        if (!isCurrent()) return;
        syncMediaSession();
      };
      let historyRecorded = false;
      const onPlaying = () => {
        if (!isCurrent()) return;
        failStreakRef.current = 0;
        setBuffering(false);
        setPlaybackError(null);
        void activeFxRef.current?.resume();
        if (!historyRecorded) {
          historyRecorded = true;
          recordHistoryRef.current(track);
          recordPlayRef.current(track);
        }
        if (crossfadeInRef.current) {
          crossfadeInRef.current = false;
          if (!fadingRef.current) {
            const target = mutedRef.current ? 0 : volumeRef.current;
            const ms = Math.min(1200, Math.max(450, (crossfadeRef.current || 3) * 140));
            rampVolumeIn(el, target, ms);
          }
        }
      };
      const onWaiting = () => {
        if (!isCurrent()) return;
        if (desiredPlayingRef.current) setBuffering(true);
      };
      const onCanPlay = () => {
        if (!isCurrent()) return;
        setBuffering(false);
      };
      const onEnded = () => {
        if (!isCurrent()) return;
        handleEndedRef.current();
      };
      const onError = () => {
        if (!isCurrent()) return;
        failUrlRef.current(next.url, seq);
      };
      el.addEventListener('timeupdate', onTimeUpdate);
      el.addEventListener('loadedmetadata', onLoadedMetadata);
      el.addEventListener('durationchange', onDurationChange);
      el.addEventListener('play', onPlay);
      el.addEventListener('pause', onPause);
      el.addEventListener('ratechange', onRateChange);
      el.addEventListener('seeked', onSeeked);
      el.addEventListener('playing', onPlaying);
      el.addEventListener('waiting', onWaiting);
      el.addEventListener('canplay', onCanPlay);
      el.addEventListener('ended', onEnded);
      el.addEventListener('error', onError);

      // Assigns the source, starts playback and reports errors. `beginLoad`
      // runs at most once, after any CORS probe needed for Web Audio.
      const beginLoad = () => {
        if (seq !== loadSeqRef.current || activeAudioRef.current !== el) return;
        el.src = next.url;
        el.load();
        if (autoplay) {
          void activeFxRef.current?.resume();
          let attempt: Promise<void> | undefined;
          try {
            attempt = el.play();
          } catch {
            attempt = undefined;
          }
          if (attempt && typeof attempt.catch === 'function') {
            attempt.catch((err: unknown) => {
              if (seq !== loadSeqRef.current || activeAudioRef.current !== el) return;
              const name = (err as { name?: string } | null)?.name;
              if (name === 'AbortError') return;
              if (name === 'NotAllowedError') {
                desiredPlayingRef.current = false;
                setIsPlaying(false);
                setBuffering(false);
                notify('Tap play to start the stream');
                return;
              }
              failUrlRef.current(next.url, seq);
            });
          }
        }
      };

      if (!fxWantedRef.current) {
        setFxStatus('idle');
        beginLoad();
      } else {
        // Effects are wanted: confirm the stream is CORS-safe before loading.
        // Safe streams are fetched in CORS mode so Web Audio actually outputs
        // sound; restricted streams load normally (dry) with FX reported off.
        setFxStatus('checking');
        probeStreamCors(next.url)
          .then((safe) => {
            if (seq !== loadSeqRef.current || activeAudioRef.current !== el) return;
            if (!fxWantedRef.current) {
              setFxStatus('idle');
              beginLoad();
              return;
            }
            if (safe) {
              const fx = createFxForElement(el);
              if (fx) {
                try {
                  el.crossOrigin = 'anonymous';
                } catch {
                  /* ignore */
                }
              } else {
                setFxStatus('unavailable');
                notifyKaraokeUnavailable();
              }
            } else {
              setFxStatus('unavailable');
              notifyKaraokeUnavailable();
            }
            beginLoad();
          })
          .catch(() => {
            if (seq !== loadSeqRef.current || activeAudioRef.current !== el) return;
            setFxStatus('unavailable');
            notifyKaraokeUnavailable();
            beginLoad();
          });
      }
    },
    [
      createFxForElement,
      handleUnplayable,
      notify,
      notifyKaraokeUnavailable,
      probeStreamCors,
      rampVolumeIn,
      resolveAndRetry,
      teardownAudio,
    ],
  );

  const failUrl = useCallback((url: string, seq?: number) => {
    const activeSeq = loadSeqRef.current;
    if (seq !== undefined && seq !== activeSeq) return;
    if (failedUrlsRef.current.has(url)) return;
    if (currentUrlRef.current !== url) return;
    const track = currentTrackRef.current;
    if (!track) return;
    failedUrlsRef.current.add(url);
    setBuffering(false);
    playNextRef.current(track, desiredPlayingRef.current, activeSeq);
  }, []);

  playNextRef.current = playNext;
  failUrlRef.current = failUrl;

  const startTrackSession = useCallback(
    (track: Track, autoplay: boolean) => {
      const seq = loadSeqRef.current + 1;
      loadSeqRef.current = seq;
      candidatesRef.current = orderStreamsForQuality(
        dedupeStreamList(track.streams ?? []),
        settingsRef.current.streamingQuality,
      );
      triedUrlsRef.current = new Set();
      failedUrlsRef.current = new Set();
      resolvedRef.current = false;
      currentUrlRef.current = null;
      // Stop whatever was previously playing so a slow or failed switch can never
      // leave old audio running under the new track's title.
      cancelFade();
      teardownAudio();
      advancingRef.current = false;
      crossfadeStartedRef.current = false;
      sleepFadeStartedRef.current = false;
      setMediaDuration(0);
      setCurrentTime(0);
      setStreamQuality(null);
      setPlaybackError(null);

      // Offline-first: a downloaded track/chapter plays straight from its local
      // ObjectURL — no network request and no failure when the device is offline.
      const beginWithCandidates = () => playNext(track, autoplay, seq);
      void getOfflineAudioUrl(track.id)
        .then((offlineUrl) => {
          if (seq !== loadSeqRef.current) return;
          if (offlineUrl) {
            candidatesRef.current = [
              { url: offlineUrl, quality: 'Offline · On device' },
              ...candidatesRef.current.filter((candidate) => candidate.url !== offlineUrl),
            ];
          }
          beginWithCandidates();
        })
        .catch(() => {
          if (seq === loadSeqRef.current) beginWithCandidates();
        });
    },
    [cancelFade, playNext, teardownAudio],
  );

  const handleEnded = useCallback(() => {
    if (advancingRef.current) return;
    advancingRef.current = true;
    const q = queueRef.current;
    const idx = queueIndexRef.current;
    const track = currentTrackRef.current;
    if (!track || q.length === 0) {
      advancingRef.current = false;
      return;
    }

    // Sleep timer set to End of track / chapter: stop here, don't advance.
    if (sleepRef.current.mode === 'track') {
      try {
        activeAudioRef.current?.pause();
      } catch {
        /* ignore */
      }
      applyPlaying(false);
      setSleepTimerState({ mode: 'off' });
      setSleepRemaining(null);
      setCurrentTime(0);
      advancingRef.current = false;
      notify('Sleep timer ended — playback paused');
      return;
    }

    if (repeatRef.current === 'one') {
      const el = activeAudioRef.current;
      if (el) {
        try {
          el.currentTime = 0;
          const p = el.play();
          if (p && typeof p.catch === 'function') p.catch(() => undefined);
        } catch {
          /* ignore */
        }
      }
      setCurrentTime(0);
      advancingRef.current = false;
      return;
    }

    const nextIdx = idx + 1;
    if (nextIdx < q.length) {
      loadSeqRef.current += 1;
      queueIndexRef.current = nextIdx;
      setQueueIndex(nextIdx);
      setSessionNonce((n) => n + 1);
      return;
    }
    if (repeatRef.current === 'all' && q.length > 0) {
      loadSeqRef.current += 1;
      queueIndexRef.current = 0;
      setQueueIndex(0);
      setSessionNonce((n) => n + 1);
      return;
    }

    // End of the queue — grow a radio queue of similar real tracks.
    if (autoRadioRef.current && !radioBusyRef.current) {
      radioBusyRef.current = true;
      setRadioLoading(true);
      const seqAtEnd = loadSeqRef.current;
      const snapshot = [...q];
      getSimilarTracks(track, snapshot, 12)
        .then((similar) => {
          radioBusyRef.current = false;
          setRadioLoading(false);
          if (loadSeqRef.current !== seqAtEnd) return;
          const existing = new Set(queueRef.current);
          const appended = similar
            .filter((t) => !existing.has(t.id) && t.id !== track.id && Boolean(tracksById[t.id]))
            .map((t) => t.id);
          if (appended.length === 0) {
            advancingRef.current = false;
            applyPlaying(false);
            setCurrentTime(0);
            notify('Queue finished — no similar songs found');
            return;
          }
          const baseQueue = [...queueRef.current];
          const newQueue = [...baseQueue, ...appended];
          const newIdx = baseQueue.length;
          const newSource = { ids: newQueue, label: `Auto-Play Similar · ${track.title}` };
          sourceRef.current = newSource;
          queueRef.current = newQueue;
          queueIndexRef.current = newIdx;
          setSource(newSource);
          setQueue(newQueue);
          setQueueIndex(newIdx);
          desiredPlayingRef.current = true;
          setIsPlaying(true);
          setSessionNonce((n) => n + 1);
          notify(`Auto-Play Similar · added ${appended.length} songs`);
        })
        .catch(() => {
          radioBusyRef.current = false;
          setRadioLoading(false);
          if (loadSeqRef.current !== seqAtEnd) return;
          advancingRef.current = false;
          applyPlaying(false);
          setCurrentTime(0);
          notify('Queue finished');
        });
      return;
    }

    advancingRef.current = false;
    applyPlaying(false);
    setCurrentTime(0);
    notify('Queue finished');
  }, [applyPlaying, notify]);
  handleEndedRef.current = handleEnded;

  /**
   * Runs on timeupdate: drives the smooth fade-out for crossfade (then
   * advances) and for the End-of-track sleep timer (then pauses).
   */
  const maybeTimedActions = useCallback(
    (el: HTMLAudioElement, seq: number) => {
      if (seq !== loadSeqRef.current || activeAudioRef.current !== el) return;
      if (!desiredPlayingRef.current) return;

      // Sleep timer: End of track / chapter.
      if (sleepRef.current.mode === 'track' && !sleepFadeStartedRef.current) {
        const total = Number.isFinite(el.duration) ? el.duration : 0;
        if (total > 0) {
          const remaining = total - el.currentTime;
          if (remaining <= 3 && remaining > 0.2) {
            sleepFadeStartedRef.current = true;
            startFadeOut(
              remaining,
              () => {
                if (seq !== loadSeqRef.current || activeAudioRef.current !== el) return;
                try {
                  el.pause();
                } catch {
                  /* ignore */
                }
                applyPlaying(false);
                setBuffering(false);
                setSleepTimerState({ mode: 'off' });
                setSleepRemaining(null);
                setCurrentTime(0);
                try {
                  el.volume = mutedRef.current ? 0 : volumeRef.current;
                } catch {
                  /* ignore */
                }
                notify('Sleep timer ended — playback paused');
              },
              false,
            );
            return;
          }
        }
      }

      // Crossfade: start fading out over the final N seconds.
      const fadeSeconds = crossfadeRef.current;
      if (!fadeSeconds || crossfadeStartedRef.current) return;
      if (repeatRef.current === 'one') return;
      const total = Number.isFinite(el.duration) ? el.duration : 0;
      if (total <= 0) return;
      const remaining = total - el.currentTime;
      if (remaining <= fadeSeconds && remaining > 0.25) {
        crossfadeStartedRef.current = true;
        startFadeOut(
          Math.min(remaining, fadeSeconds),
          () => {
            if (seq !== loadSeqRef.current || activeAudioRef.current !== el) return;
            crossfadeArmedRef.current = true;
            handleEndedRef.current();
          },
          false,
        );
      }
    },
    [applyPlaying, notify, startFadeOut],
  );
  maybeTimedRef.current = maybeTimedActions;

  /* ---------------- Persistence + audio wiring ---------------- */
  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          likedIds,
          customPlaylists,
          recentHistory,
          volume,
          muted,
          autoRadio,
          shuffle,
          repeat,
          playbackRate,
          crossfadeSeconds,
          eqBands,
          eqPreset,
          spatial: eqSpatial,
          settings,
          profile,
          deletedPlaylists,
          recentActivity,
        } satisfies PersistedState),
      );
    } catch {
      /* storage can be unavailable — the app still works in memory */
    }
  }, [
    likedIds,
    customPlaylists,
    recentHistory,
    volume,
    muted,
    autoRadio,
    shuffle,
    repeat,
    playbackRate,
    crossfadeSeconds,
    eqBands,
    eqPreset,
    eqSpatial,
    settings,
    profile,
    deletedPlaylists,
    recentActivity,
  ]);

  // Master volume + mute for the active element (skip while a fade owns it).
  useEffect(() => {
    const el = activeAudioRef.current;
    if (!el || fadingRef.current) return;
    try {
      el.volume = muted ? 0 : Math.min(1, Math.max(0, volume));
      el.muted = muted;
    } catch {
      /* ignore */
    }
  }, [volume, muted]);

  // Speed changes apply immediately; new elements start at this rate too.
  useEffect(() => {
    const el = activeAudioRef.current;
    if (!el) return;
    try {
      el.playbackRate = playbackRate;
    } catch {
      /* ignore */
    }
  }, [playbackRate]);

  // Push EQ/karaoke changes into an attached graph; attach lazily when the
  // user turns effects or Karaoke Mode on after playback has already started.
  useEffect(() => {
    const fx = activeFxRef.current;
    if (fx) {
      fx.setBands(eqBands);
      fx.setSpatial(eqSpatial);
      fx.setNormalize(settings.normalizeVolume);
      fx.setKaraoke(karaokeMode);
    }
    const wanted =
      eqSpatial ||
      settings.normalizeVolume ||
      eqBands.some((value) => Math.abs(value) > 0.01) ||
      karaokeMode;
    fxWantedRef.current = wanted;
    if (!wanted) {
      if (!fx) setFxStatus('idle');
      return;
    }
    if (fx) {
      setFxStatus('active');
      return;
    }
    const el = activeAudioRef.current;
    const url = currentUrlRef.current;
    if (el && url) enableFxOnElement(el, url, loadSeqRef.current);
  }, [enableFxOnElement, eqBands, eqSpatial, settings.normalizeVolume, karaokeMode]);

  // Tear down the element + audio graph on provider unmount.
  useEffect(() => () => teardownAudio(), [teardownAudio]);

  // Start a fresh playback session whenever the active track changes
  // (including a forced restart of the same track via sessionNonce).
  useEffect(() => {
    if (!currentTrackId) return;
    const track = tracksById[currentTrackId];
    if (!track) return;
    startTrackSession(track, desiredPlayingRef.current);
  }, [currentTrackId, sessionNonce, startTrackSession]);

  /* ---------------- Media Session (lock screen / headset controls) ---------------- */

  // Publish title, artist/author, album/book and artwork as soon as the track changes.
  useEffect(() => {
    updateMediaSessionMetadata(currentTrack);
  }, [currentTrack]);

  // Mirror playback state and scrubber position from React state changes.
  useEffect(() => {
    updateMediaSessionPlaybackState(isPlaying, currentTime, duration, playbackRate);
  }, [isPlaying, currentTime, duration, playbackRate, currentTrack]);

  // Hardware media keys, Bluetooth controls and lock-screen buttons.
  useEffect(() => {
    return registerMediaSessionHandlers({
      onPlay: () => {
        if (!desiredPlayingRef.current) togglePlayRef.current();
      },
      onPause: () => {
        if (desiredPlayingRef.current) togglePlayRef.current();
      },
      onNext: () => nextRef.current(),
      onPrevious: () => previousRef.current(),
      onSeekTo: (time) => seekRef.current(time),
      onSeekBackward: (offset) => {
        const el = activeAudioRef.current;
        const live =
          el && Number.isFinite(el.currentTime) ? el.currentTime : currentTimeRef.current;
        seekRef.current(live - offset);
      },
      onSeekForward: (offset) => {
        const el = activeAudioRef.current;
        const live =
          el && Number.isFinite(el.currentTime) ? el.currentTime : currentTimeRef.current;
        seekRef.current(live + offset);
      },
    });
  }, []);

  // Background / lock-screen continuity: keep active audio running when the tab
  // or phone screen goes to the background, and refresh the media hub snapshot.
  useEffect(() => {
    const syncNow = () => {
      updateMediaSessionMetadata(currentTrackRef.current);
      const track = currentTrackRef.current;
      const el = activeAudioRef.current;
      const total =
        el && Number.isFinite(el.duration) && el.duration > 0
          ? el.duration
          : Math.max(0, track?.duration ?? 0);
      const time =
        el && Number.isFinite(el.currentTime) ? el.currentTime : currentTimeRef.current;
      const rate =
        el && Number.isFinite(el.playbackRate) && el.playbackRate > 0
          ? el.playbackRate
          : rateRef.current;
      const playing = el ? !el.paused && !el.ended : desiredPlayingRef.current;
      updateMediaSessionPlaybackState(playing, time, total, rate);
    };

    const onVisibilityChange = () => {
      const el = activeAudioRef.current;
      // If the browser suspended the element while hidden (or on return), resume
      // only when the listener still intends playback and the stream is healthy.
      if (
        desiredPlayingRef.current &&
        el &&
        el.paused &&
        !el.ended &&
        el.error === null &&
        currentUrlRef.current
      ) {
        void activeFxRef.current?.resume();
        try {
          const attempt = el.play();
          if (attempt && typeof attempt.catch === 'function') attempt.catch(() => undefined);
        } catch {
          /* ignore */
        }
      }
      syncNow();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  /* ---------------- Library callbacks ---------------- */
  const isLiked = useCallback((trackId: string) => likedSet.has(trackId), [likedSet]);

  const toggleLike = useCallback(
    (trackId: string) => {
      const track = tracksById[trackId];
      if (!track) return;
      const currentlyLiked = likedSet.has(trackId);
      setLikedIds((prev) =>
        currentlyLiked ? prev.filter((id) => id !== trackId) : [...prev, trackId],
      );
      notify(
        currentlyLiked
          ? `Removed “${track.title}” from Liked Songs`
          : `Added “${track.title}” to Liked Songs`,
      );
    },
    [likedSet, notify],
  );

  // Listening history: newest first, one entry per track, capped at 100.
  const recordHistory = useCallback((track: Track) => {
    if (!settingsRef.current.trackListeningActivity) return;
    const entry: HistoryEntry = {
      id: track.id,
      title: track.title,
      artist: track.artist,
      playedAt: Date.now(),
    };
    if (track.artwork) entry.artwork = track.artwork;
    if (track.albumId) entry.albumId = track.albumId;
    if (track.album) entry.album = track.album;
    if (Number.isFinite(track.trackNo)) entry.trackNo = track.trackNo;
    setRecentHistory((prev) => {
      const next = [entry, ...prev.filter((item) => item.id !== track.id)].slice(0, HISTORY_LIMIT);
      recentHistoryRef.current = next;
      return next;
    });
  }, []);
  recordHistoryRef.current = recordHistory;

  // Listening stats: a play is counted once per session when audio actually
  // starts (the same moment Recents records the track).
  const recordPlay = useCallback((track: Track) => {
    if (!settingsRef.current.trackListeningActivity) return;
    const now = Date.now();
    const next = recordTrackPlay(listeningStatsRef.current, track, now);
    listeningStatsRef.current = next;
    setListeningStats(next);
    lastStatsCloudPushRef.current = now;
    setStatsCloudRevision((value) => value + 1);
  }, []);
  recordPlayRef.current = recordPlay;

  // Real-time listening engine: +1s for every second of active playback while
  // "Track listening activity & recaps" is ON. Period keys are derived from
  // the wall clock on every tick, so "today" resets at local midnight by itself.
  useEffect(() => {
    if (!isPlaying || !settings.trackListeningActivity) return undefined;
    let lastTickAt = performance.now();
    const timer = window.setInterval(() => {
      const nowPerf = performance.now();
      const elapsedMs = nowPerf - lastTickAt;
      if (elapsedMs < 500) return;
      lastTickAt = nowPerf;
      const el = activeAudioRef.current;
      if (!el || el.paused) return;
      const seconds = Math.max(1, Math.min(120, Math.round(elapsedMs / 1000)));
      const now = Date.now();
      const { state: next, milestones } = recordListeningSeconds(listeningStatsRef.current, {
        at: now,
        seconds,
        track: currentTrackRef.current,
      });
      listeningStatsRef.current = next;
      setListeningStats(next);
      const hit = milestones.length > 0 ? milestones[milestones.length - 1] : null;
      if (hit) notify(hit.message, 4200);
      if (now - lastStatsCloudPushRef.current >= 15_000) {
        lastStatsCloudPushRef.current = now;
        setStatsCloudRevision((value) => value + 1);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPlaying, settings.trackListeningActivity, notify]);

  const logActivity = useCallback(
    (
      playlist: Pick<CustomPlaylist, 'id' | 'title' | 'art' | 'customCover'>,
      kind: PlaylistActivityEntry['kind'],
      addedTracks: Track[],
      addedCount: number,
    ) => {
      const now = Date.now();
      const entry: PlaylistActivityEntry = {
        id: `act-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        playlistId: playlist.id,
        title: playlist.title,
        kind,
        at: now,
        addedCount,
        art: playlist.art,
        tracks: addedTracks.map((track) => {
          const item: PlaylistActivityTrack = {
            id: track.id,
            title: track.title,
            artist: track.artist,
            at: now,
          };
          if (track.artwork) item.artwork = track.artwork;
          return item;
        }),
      };
      if (playlist.customCover) entry.customCover = playlist.customCover;
      setRecentActivity((prev) => {
        const next = [entry, ...prev].slice(0, ACTIVITY_LIMIT);
        recentActivityRef.current = next;
        return next;
      });
    },
    [],
  );

  const createPlaylist = useCallback(
    (title: string, description: string): string => {
      const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const base = customPlaylistsRef.current;
      const playlist: CustomPlaylist = {
        id,
        title: title.trim() || 'My Playlist',
        description: description.trim(),
        art: artForNewPlaylist(base.length),
        trackIds: [],
        createdAt: Date.now(),
      };
      const next = [...base, playlist];
      customPlaylistsRef.current = next;
      setCustomPlaylists(next);
      logActivity(playlist, 'created', [], 0);
      notify(`Created playlist “${title.trim() || 'My Playlist'}”`);
      return id;
    },
    [logActivity, notify],
  );

  const addTrackToPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      const track = tracksById[trackId];
      const target = customPlaylistsRef.current.find((p) => p.id === playlistId);
      if (!track || !target || target.trackIds.includes(trackId)) return;
      const updated: CustomPlaylist = { ...target, trackIds: [...target.trackIds, trackId] };
      const next = customPlaylistsRef.current.map((p) => (p.id === playlistId ? updated : p));
      customPlaylistsRef.current = next;
      setCustomPlaylists(next);
      logActivity(updated, 'tracks-added', [track], 1);
    },
    [logActivity],
  );

  const removeTrackFromPlaylist = useCallback((playlistId: string, trackId: string) => {
    const next = customPlaylistsRef.current.map((p) =>
      p.id === playlistId ? { ...p, trackIds: p.trackIds.filter((id) => id !== trackId) } : p,
    );
    customPlaylistsRef.current = next;
    setCustomPlaylists(next);
  }, []);

  /** Soft-deletes a playlist into Recover playlists; the cloud sync effect mirrors it. */
  const deletePlaylist = useCallback(
    (playlistId: string) => {
      const target = customPlaylistsRef.current.find((p) => p.id === playlistId);
      if (!target) return;
      const next = customPlaylistsRef.current.filter((p) => p.id !== playlistId);
      customPlaylistsRef.current = next;
      setCustomPlaylists(next);
      const snapshot: DeletedPlaylist = {
        ...target,
        trackIds: [...target.trackIds],
        deletedAt: Date.now(),
      };
      const nextDeleted = [
        snapshot,
        ...deletedPlaylistsRef.current.filter((p) => p.id !== snapshot.id),
      ].slice(0, DELETED_PLAYLISTS_LIMIT);
      deletedPlaylistsRef.current = nextDeleted;
      setDeletedPlaylists(nextDeleted);
      setRecentPlaylistIds((prev) => prev.filter((id) => id !== playlistId));
      if (view.type === 'playlist' && view.id === playlistId) {
        pushView({ type: 'home' });
      }
      notify(`Deleted playlist “${target.title}” · restore it from Account`);
    },
    [notify, pushView, view],
  );

  /** Brings a soft-deleted playlist back into the library. */
  const restorePlaylist = useCallback(
    (playlistId: string) => {
      const target = deletedPlaylistsRef.current.find((p) => p.id === playlistId);
      if (!target) return;
      const restored: CustomPlaylist = {
        id: target.id,
        title: target.title,
        description: target.description,
        art: target.art,
        trackIds: [...target.trackIds],
        createdAt: target.createdAt,
      };
      if (target.customCover) restored.customCover = target.customCover;
      const nextDeleted = deletedPlaylistsRef.current.filter((p) => p.id !== playlistId);
      deletedPlaylistsRef.current = nextDeleted;
      setDeletedPlaylists(nextDeleted);
      const nextPlaylists = [
        ...customPlaylistsRef.current.filter((p) => p.id !== restored.id),
        restored,
      ];
      customPlaylistsRef.current = nextPlaylists;
      setCustomPlaylists(nextPlaylists);
      const restoredTracks = restored.trackIds
        .map((id) => tracksById[id])
        .filter((track): track is Track => Boolean(track));
      logActivity(restored, 'restored', restoredTracks, restored.trackIds.length);
      notify(`Restored playlist “${restored.title}”`);
    },
    [logActivity, notify],
  );

  /** Sets or removes the custom uploaded cover for a playlist. */
  const setPlaylistCover = useCallback((playlistId: string, coverDataUrl: string | null) => {
    const next = customPlaylistsRef.current.map((playlist) => {
      if (playlist.id !== playlistId) return playlist;
      if (!coverDataUrl) {
        const cleared: CustomPlaylist = { ...playlist };
        delete cleared.customCover;
        return cleared;
      }
      return { ...playlist, customCover: coverDataUrl };
    });
    customPlaylistsRef.current = next;
    setCustomPlaylists(next);
  }, []);

  /** Writes an imported playlist straight into the library (auto-synced to Firestore). */
  const commitImportedPlaylist = useCallback(
    (draft: ImportPlaylistDraft): string | null => {
      const trackIds = Array.from(new Set(draft.trackIds.filter((id) => Boolean(tracksById[id]))));
      if (trackIds.length === 0) return null;
      const title = draft.title.trim().slice(0, 60) || 'Imported Playlist';
      const description = (draft.description ?? '').trim().slice(0, 140);
      const artwork = draft.artwork?.trim();
      const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const base = customPlaylistsRef.current;
      const baseArt = artForNewPlaylist(base.length);
      const playlist: CustomPlaylist = {
        id,
        title,
        description,
        art: artwork ? { ...baseArt, src: artwork } : baseArt,
        trackIds,
        createdAt: Date.now(),
      };
      const next = [...base, playlist];
      customPlaylistsRef.current = next;
      setCustomPlaylists(next);
      const importedTracks = trackIds
        .map((trackId) => tracksById[trackId])
        .filter((track): track is Track => Boolean(track));
      logActivity(playlist, 'imported', importedTracks, trackIds.length);
      notify(
        `Saved “${title}” to My Library · ${trackIds.length} ${trackIds.length === 1 ? 'song' : 'songs'}`,
      );
      return id;
    },
    [logActivity, notify],
  );

  const saveImportedPlaylist = useCallback(
    (draft: ImportPlaylistDraft): string | null => {
      if (!authUserRef.current) {
        // Remember the draft, prompt Google sign-in, and flush it right after
        // the account's cloud library has merged so the merge cannot overwrite it.
        pendingImportRef.current = () => {
          const newId = commitImportedPlaylist(draft);
          if (!newId) {
            notify('Choose at least one matched song to save');
            return;
          }
          setImportOpen(false);
          setImportPrefill(null);
          pushView({ type: 'playlist', id: newId });
          setRecentPlaylistIds((prev) => [newId, ...prev.filter((x) => x !== newId)].slice(0, 6));
        };
        setAuthError(null);
        setAuthModal((current) => (current === 'beta-full' ? current : 'signin'));
        return null;
      }
      const id = commitImportedPlaylist(draft);
      if (!id) notify('Choose at least one matched song to save');
      return id;
    },
    [commitImportedPlaylist, notify, pushView],
  );

  /* ---------------- Your Sound Story ---------------- */

  const openSoundStory = useCallback((timeframe: StoryTimeframe = 'week') => {
    setStoryTimeframe(timeframe);
    setStoryOpen(true);
    setQueueOpen(false);
    setMobilePlayerOpen(false);
  }, []);

  const closeSoundStory = useCallback(() => setStoryOpen(false), []);

  /** Saves the story's top tracks as a real, playable library playlist. */
  const saveStoryMix = useCallback(
    (songs: StoryTrack[], title: string, description: string): string | null => {
      const unique: StoryTrack[] = [];
      const seen = new Set<string>();
      for (const song of songs) {
        if (!song || typeof song.id !== 'string' || !song.id || seen.has(song.id)) continue;
        seen.add(song.id);
        unique.push(song);
        if (unique.length >= 20) break;
      }
      if (unique.length === 0) return null;

      // Re-register any entry whose stream metadata was trimmed from the live
      // catalog, so every saved song stays directly playable.
      const missing: Track[] = [];
      for (const song of unique) {
        const existing = tracksById[song.id];
        const hasNewStreams = (song.streams?.length ?? 0) > 0;
        if (!existing || (!(existing.streams?.length) && hasNewStreams)) {
          missing.push(storySongToTrack(song));
        }
      }
      if (missing.length > 0) registerTracks(missing);

      const trackIds = unique.map((song) => song.id).filter((id) => Boolean(tracksById[id]));
      if (trackIds.length === 0) return null;
      const base = customPlaylistsRef.current;
      const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const cleanTitle = title.trim().slice(0, 60) || 'My Top Mix';
      const playlist: CustomPlaylist = {
        id,
        title: cleanTitle,
        description: description.trim().slice(0, 140),
        art: artForNewPlaylist(base.length),
        trackIds,
        createdAt: Date.now(),
      };
      const next = [...base, playlist];
      customPlaylistsRef.current = next;
      setCustomPlaylists(next);
      const savedTracks = trackIds
        .map((id) => tracksById[id])
        .filter((track): track is Track => Boolean(track));
      logActivity(playlist, 'created', savedTracks, trackIds.length);
      return id;
    },
    [logActivity],
  );

  /** Pauses main playback while a story snippet plays; remembered for resume. */
  const pauseMainForPreview = useCallback(() => {
    const el = activeAudioRef.current;
    if (previewPauseRef.current) return;
    if (!el || el.paused || !desiredPlayingRef.current) return;
    previewPauseRef.current = true;
    desiredPlayingRef.current = false;
    setIsPlaying(false);
    setBuffering(false);
    try {
      el.pause();
    } catch {
      /* ignore */
    }
  }, []);

  const clearPreviewPause = useCallback(() => {
    previewPauseRef.current = false;
  }, []);

  const resumeMainAfterPreview = useCallback(() => {
    if (!previewPauseRef.current) return;
    previewPauseRef.current = false;
    const el = activeAudioRef.current;
    if (!el || !currentUrlRef.current || el.error !== null) return;
    if (desiredPlayingRef.current) return;
    desiredPlayingRef.current = true;
    setIsPlaying(true);
    void activeFxRef.current?.resume();
    try {
      const attempt = el.play();
      if (attempt && typeof attempt.catch === 'function') {
        attempt.catch((err: unknown) => {
          const name = (err as { name?: string } | null)?.name;
          if (name === 'AbortError') return;
          if (previewPauseRef.current) return;
          desiredPlayingRef.current = false;
          setIsPlaying(false);
          if (name === 'NotAllowedError') {
            notify('Tap play to start the stream');
          } else {
            const url = currentUrlRef.current;
            if (url) failUrlRef.current(url);
          }
        });
      }
    } catch {
      /* ignore */
    }
  }, [notify]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      settingsRef.current = next;
      return next;
    });
  }, []);

  const updateProfile = useCallback((patch: Partial<UserProfileInfo>) => {
    setProfile((prev) => {
      const next: UserProfileInfo = { ...prev };
      if ('displayName' in patch) {
        const value = (patch.displayName ?? '').trim().slice(0, 60);
        if (value) next.displayName = value;
        else delete next.displayName;
      }
      if ('bio' in patch) {
        const value = (patch.bio ?? '').trim().slice(0, 160);
        if (value) next.bio = value;
        else delete next.bio;
      }
      if ('avatar' in patch) {
        const value = patch.avatar;
        if (typeof value === 'string' && value.startsWith('data:image/') && value.length <= 3_500_000) {
          next.avatar = value;
        } else {
          delete next.avatar;
        }
      }
      profileInfoRef.current = next;
      return next;
    });
  }, []);

  const clearRecents = useCallback(() => {
    recentHistoryRef.current = [];
    setRecentHistory([]);
    recentActivityRef.current = [];
    setRecentActivity([]);
  }, []);

  const removeRecentEntries = useCallback((trackIds: string[]) => {
    if (trackIds.length === 0) return;
    const drop = new Set(trackIds);
    const next = recentHistoryRef.current.filter((entry) => !drop.has(entry.id));
    recentHistoryRef.current = next;
    setRecentHistory(next);
  }, []);

  const removeActivityEntry = useCallback((activityId: string) => {
    const next = recentActivityRef.current.filter((entry) => entry.id !== activityId);
    recentActivityRef.current = next;
    setRecentActivity(next);
  }, []);

  const addLocalFiles = useCallback(
    (files: FileList | File[]): number => {
      const list = Array.from(files).filter(
        (file) =>
          Boolean(file) &&
          (file.type.startsWith('audio/') ||
            /\.(mp3|wav|ogg|flac|m4a|aac|opus|webm)$/i.test(file.name)),
      );
      if (list.length === 0) {
        notify('No audio files found — choose MP3, WAV, OGG or FLAC');
        return 0;
      }
      const localTracks: Track[] = [];
      const stamp = Date.now().toString(36);
      list.forEach((file, index) => {
        const url = URL.createObjectURL(file);
        const cleanName =
          file.name
            .replace(/\.[^.]+$/, '')
            .replace(/[_]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim() || 'Local Track';
        const parts = cleanName.split(/\s+-\s+/);
        const artistName = parts.length > 1 ? parts[0].trim() : 'Local Files';
        const title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : cleanName;
        const id = `local-${stamp}-${index}-${slugify(title).slice(0, 20)}`;
        const track: Track = {
          id,
          title,
          artistId: 'local-artist',
          artist: artistName,
          albumId: 'local-album',
          album: 'Local Files',
          duration: 0,
          trackNo: localTracks.length + 1,
          tags: ['Local'],
          source: 'local',
          sourceId: file.name,
          streams: [{ url, quality: file.type || 'Local file' }],
        };
        localTracks.push(track);

        // Probe real duration in the background from the object URL.
        try {
          const probe = new Audio();
          probe.preload = 'metadata';
          probe.src = url;
          probe.addEventListener(
            'loadedmetadata',
            () => {
              const d = Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : 0;
              if (d > 0) registerBundle({ tracks: [{ ...track, duration: d }] });
              probe.removeAttribute('src');
              probe.load();
            },
            { once: true },
          );
          probe.addEventListener(
            'error',
            () => {
              probe.removeAttribute('src');
              probe.load();
            },
            { once: true },
          );
        } catch {
          /* duration stays unknown until playback starts */
        }
      });

      const artist: Artist = {
        id: 'local-artist',
        name: 'Local Files',
        art: artForId('artist:local-artist'),
        bio: 'Songs uploaded from this device. They stream straight from local object URLs and never leave the browser.',
        listeners: '',
        tags: ['Local'],
        source: 'local',
        sourceId: 'local',
      };
      const album: Album = {
        id: 'local-album',
        title: 'Local Files',
        artistId: 'local-artist',
        artist: 'Local Files',
        year: new Date().getFullYear(),
        art: artForId('album:local-album'),
        description: 'Audio files added from this device',
        tags: ['Local'],
        source: 'local',
        sourceId: 'local',
        loaded: true,
      };
      registerBundle({ tracks: localTracks, artists: [artist], albums: [album] });
      notify(`Added ${localTracks.length} local ${localTracks.length === 1 ? 'file' : 'files'}`);
      return localTracks.length;
    },
    [notify],
  );

  /* ---------------- Playback callbacks ---------------- */
  const playCollection = useCallback(
    (ids: string[], options?: PlayCollectionOptions) => {
      if (!ensureSignedInForPlay(() => playCollectionRef.current(ids, options))) return;
      const validAll = ids.filter((id, index) => Boolean(tracksById[id]) && ids.indexOf(id) === index);
      if (validAll.length === 0) return;
      const startId =
        options?.startTrackId && validAll.includes(options.startTrackId)
          ? options.startTrackId
          : validAll[0];
      const shouldShuffle = options?.shuffle ?? shuffleRef.current;
      const order = shouldShuffle
        ? [startId, ...shuffleArray(validAll.filter((id) => id !== startId))]
        : validAll;
      const startIndex = Math.max(0, order.indexOf(startId));
      const label = options?.label ?? 'Your selection';
      const newSource = { ids: validAll, label };
      loadSeqRef.current += 1;
      failStreakRef.current = 0;
      sourceRef.current = newSource;
      queueRef.current = order;
      queueIndexRef.current = startIndex;
      setSource(newSource);
      setQueue(order);
      setQueueIndex(startIndex);
      previewPauseRef.current = false;
      desiredPlayingRef.current = true;
      setIsPlaying(true);
      setPlaybackError(null);
      setSessionNonce((n) => n + 1);
      if (settingsRef.current.showQueueOnPlay) {
        setLyricsOpen(false);
        setSuiteOpen(false);
        setQueueOpen(true);
      }
    },
    [ensureSignedInForPlay],
  );
  playCollectionRef.current = playCollection;

  /** Plays a song straight from the Sound Story charts (registers trimmed metadata first). */
  const playStorySong = useCallback(
    (song: StoryTrack) => {
      if (!song || typeof song.id !== 'string' || !song.id) return;
      const existing = tracksById[song.id];
      const hasNewStreams = (song.streams?.length ?? 0) > 0;
      if (!existing || (!(existing.streams?.length) && hasNewStreams)) {
        registerTracks([storySongToTrack(song)]);
      }
      if (!tracksById[song.id]) return;
      playCollection([song.id], { label: 'Your Sound Story' });
    },
    [playCollection],
  );

  const playTrackInList = useCallback(
    (ids: string[], trackId: string, label?: string) => {
      playCollection(ids, { startTrackId: trackId, label });
    },
    [playCollection],
  );

  const playPlaylist = useCallback(
    async (id: string, options?: PlayEntityOptions) => {
      if (
        !ensureSignedInForPlay(() => {
          void playPlaylistRef.current(id, options);
        })
      ) {
        return;
      }
      const custom = customPlaylistsRef.current.find((p) => p.id === id);
      if (custom) {
        if (custom.trackIds.length === 0) {
          notify('This playlist is empty — add songs first');
          return;
        }
        playCollection(custom.trackIds, {
          startTrackId: options?.startTrackId,
          shuffle: options?.shuffle,
          label: options?.label ?? custom.title,
        });
        return;
      }
      let playlist = playlistsById[id];
      try {
        if (!playlist || !playlist.loaded) {
          await getPlaylistDetails(id);
          playlist = playlistsById[id];
        }
      } catch {
        playlist = playlistsById[id];
      }
      if (!playlist || playlist.trackIds.length === 0) {
        notify('Could not load that playlist right now');
        return;
      }
      playCollection(playlist.trackIds, {
        startTrackId: options?.startTrackId,
        shuffle: options?.shuffle,
        label: options?.label ?? playlist.title,
      });
    },
    [ensureSignedInForPlay, notify, playCollection],
  );
  playPlaylistRef.current = playPlaylist;

  const playAlbum = useCallback(
    async (id: string, options?: PlayEntityOptions) => {
      if (
        !ensureSignedInForPlay(() => {
          void playAlbumRef.current(id, options);
        })
      ) {
        return;
      }
      const page = await getAlbumPage(id).catch(() => null);
      const trackIds = page?.tracks.map((t) => t.id) ?? [];
      const ids = trackIds.length > 0 ? trackIds : getAlbumTrackIds(id);
      if (ids.length === 0) {
        notify('Could not load that album right now');
        return;
      }
      playCollection(ids, {
        startTrackId: options?.startTrackId,
        shuffle: options?.shuffle,
        label: options?.label ?? page?.album.title ?? albumsById[id]?.title,
      });
    },
    [ensureSignedInForPlay, notify, playCollection],
  );
  playAlbumRef.current = playAlbum;

  const playArtist = useCallback(
    async (id: string, options?: PlayEntityOptions) => {
      if (
        !ensureSignedInForPlay(() => {
          void playArtistRef.current(id, options);
        })
      ) {
        return;
      }
      const page = await getArtistPage(id).catch(() => null);
      const pageIds = page?.tracks.map((t) => t.id) ?? [];
      const ids = pageIds.length > 0 ? pageIds : getArtistTrackIds(id);
      if (ids.length === 0) {
        notify('No playable songs found for this artist');
        return;
      }
      playCollection(ids, {
        startTrackId: options?.startTrackId,
        shuffle: options?.shuffle,
        label: options?.label ?? page?.artist.name ?? artistsById[id]?.name,
      });
    },
    [ensureSignedInForPlay, notify, playCollection],
  );
  playArtistRef.current = playArtist;

  const togglePlay = useCallback(() => {
    const track = currentTrackRef.current;
    if (!track) {
      notify('Pick a song to start listening');
      return;
    }
    // Pausing is always allowed; starting/resuming playback needs an account.
    if (!desiredPlayingRef.current) {
      if (!ensureSignedInForPlay(() => togglePlayRef.current())) return;
    }
    const el = activeAudioRef.current;
    if (desiredPlayingRef.current) {
      desiredPlayingRef.current = false;
      setIsPlaying(false);
      setBuffering(false);
      cancelFade();
      try {
        el?.pause();
      } catch {
        /* ignore */
      }
      return;
    }
    desiredPlayingRef.current = true;
    setIsPlaying(true);
    if (el && currentUrlRef.current && el.error === null) {
      void activeFxRef.current?.resume();
      let attempt: Promise<void> | undefined;
      try {
        attempt = el.play();
      } catch {
        attempt = undefined;
      }
      if (attempt && typeof attempt.catch === 'function') {
        attempt.catch((err: unknown) => {
          const name = (err as { name?: string } | null)?.name;
          if (name === 'AbortError') return;
          desiredPlayingRef.current = false;
          setIsPlaying(false);
          if (name === 'NotAllowedError') {
            notify('Tap play to start the stream');
          } else {
            const url = currentUrlRef.current;
            if (url) failUrlRef.current(url);
          }
        });
      }
    } else {
      // Nothing loadable is attached (previous failure) — start a fresh session.
      desiredPlayingRef.current = true;
      setIsPlaying(true);
      setSessionNonce((n) => n + 1);
    }
  }, [cancelFade, ensureSignedInForPlay, notify]);
  togglePlayRef.current = togglePlay;

  /* ---------------- Account, cloud sync + sign-in gate ---------------- */

  const signInWithGoogle = useCallback(async () => {
    if (authBusyRef.current) return;
    authBusyRef.current = true;
    setAuthBusy(true);
    setAuthError(null);

    const fail = (error: unknown) => {
      authBusyRef.current = false;
      setAuthBusy(false);
      setAuthError(formatFirebaseError(error));
      setAuthModal((current) => (current === 'beta-full' ? current : 'signin'));
    };

    const isNative = Capacitor.isNativePlatform();

    try {
      if (isNative) {
        // Android APK: native 1-tap Google Sign-In via the Credential Manager
        // bottom sheet (no Chrome redirect). `skipNativeAuth` makes the plugin
        // return the Google ID token, which we exchange for a Firebase JS Auth
        // session so onAuthStateChanged, Firestore cloud sync and the 700-user
        // cap keep working exactly like the web flow.
        const result = await FirebaseAuthentication.signInWithGoogle();
        const idToken = result.credential?.idToken;
        if (!idToken) {
          throw new Error('Google sign-in did not return an ID token');
        }
        const credential = GoogleAuthProvider.credential(idToken);
        await signInWithCredential(auth, credential);
      } else {
        await signInWithPopup(auth, googleProvider);
      }
      // Registration + cloud library load continue in the auth listener.
    } catch (error: unknown) {
      // Some browsers close the popup after Google already handed credentials
      // back. `auth.currentUser` is then set and the listener finishes the flow.
      if (auth.currentUser) return;

      // Native plugin rejections carry no Firebase code; the Credential Manager
      // reports a dismissed bottom sheet as a cancellation exception.
      const nativeError =
        error && typeof error === 'object'
          ? `${String((error as { name?: unknown }).name ?? '')} ${String(
              (error as { message?: unknown }).message ?? '',
            )}`
          : String(error ?? '');
      const cancelled =
        isSignInCancelledError(error) ||
        (isNative && /cancel/i.test(nativeError));

      if (cancelled) {
        // The user dismissed the popup/sheet: stop the spinner, show no error.
        authBusyRef.current = false;
        setAuthBusy(false);
        return;
      }

      if (!isNative && shouldFallbackToRedirect(error)) {
        // Popup messaging was blocked / unsupported: finish in this same tab.
        setAuthError(null);
        try {
          await signInWithRedirect(auth, googleProvider);
          // The page navigates away; getRedirectResult() completes on return.
          // Release the button in case the navigation is blocked/cancelled.
          authBusyRef.current = false;
          setAuthBusy(false);
          return;
        } catch (redirectError: unknown) {
          fail(redirectError);
          return;
        }
      }

      fail(error);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    // Make sure the last change reaches Firestore before the session ends.
    const writer = cloudWriterRef.current;
    if (writer) {
      try {
        await writer.flush();
      } catch {
        /* best-effort — signing out should never be blocked by a failed save */
      }
    }
    try {
      await signOutFirebase();
      notify('Signed out');
    } catch {
      notify('Could not sign out right now');
    }
  }, [notify]);

  const signOutEverywhere = useCallback(async () => {
    clearRecommendationCache();
    try {
      const keys: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i += 1) {
        const key = window.sessionStorage.key(i);
        if (key) keys.push(key);
      }
      for (const key of keys) window.sessionStorage.removeItem(key);
    } catch {
      /* storage unavailable */
    }
    pendingPlayRef.current = null;
    pendingImportRef.current = null;
    await signOutUser();
    notify('Signed out on this device · session cache cleared');
  }, [notify, signOutUser]);

  const syncNow = useCallback(async () => {
    const user = authUserRef.current;
    if (!user) {
      notify('Sign in with Google to sync your library');
      return;
    }
    const writer = cloudWriterRef.current;
    if (!writer || cloudLoadedUidRef.current !== user.uid) {
      notify('Cloud sync is not ready yet — try again in a moment');
      return;
    }
    const library: CloudLibrary = {
      likedTracks: [...likedIdsRef.current],
      customPlaylists: [...customPlaylistsRef.current],
      recentHistory: [...recentHistoryRef.current],
      profile: { ...profileInfoRef.current },
      settings: { ...settingsRef.current },
      deletedPlaylists: [...deletedPlaylistsRef.current],
      recentActivity: [...recentActivityRef.current],
      listeningStats: listeningStatsRef.current,
    };
    lastSyncedLibraryRef.current = libraryFingerprint(library);
    setCloudStatus('syncing');
    setCloudError(null);
    writer.push(library);
    try {
      await writer.flush();
      if (authUserRef.current?.uid === user.uid) {
        setCloudStatus('synced');
        notify('Library synced to cloud');
      }
    } catch (error: unknown) {
      if (authUserRef.current?.uid === user.uid) {
        setCloudStatus('error');
        setCloudError(formatFirebaseError(error));
        notify('Could not sync right now — will retry on the next change');
      }
    }
  }, [notify]);

  const deleteAccountData = useCallback(async () => {
    const user = authUserRef.current;
    if (!user) {
      notify('Sign in with Google first');
      return;
    }
    const writer = cloudWriterRef.current;
    writer?.cancel();
    cloudWriterRef.current = null;
    cloudLoadedUidRef.current = null;
    lastSyncedLibraryRef.current = '';
    try {
      await deleteCloudLibraryData(user.uid);
    } catch (error: unknown) {
      notify(`Could not delete cloud data: ${formatFirebaseError(error)}`);
      // Re-arm the writer so subsequent changes still sync.
      cloudLoadedUidRef.current = user.uid;
      cloudWriterRef.current = createCloudLibraryWriter(
        user.uid,
        (state, error) => {
          if (authUserRef.current?.uid !== user.uid) return;
          setCloudStatus(
            state === 'writing' ? 'syncing' : state === 'saved' ? 'synced' : 'error',
          );
          if (state === 'saved') setCloudError(null);
          else if (state === 'error') setCloudError(formatFirebaseError(error));
        },
        1200,
      );
      throw error;
    }
    try {
      window.localStorage.removeItem(`midnight-villain-cloud-merged-v1:${user.uid}`);
    } catch {
      /* ignore */
    }
    clearRecommendationCache();
    pendingPlayRef.current = null;
    pendingImportRef.current = null;
    try {
      await signOutFirebase();
      notify('Cloud library data deleted · signed out');
    } catch {
      notify('Cloud library data deleted — sign out finished on next reload');
    }
  }, [notify]);

  const openAuthModal = useCallback(() => {
    setAuthError(null);
    setAuthModal('signin');
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModal(null);
    setAuthError(null);
    // Dismissing the prompt cancels the play / import that opened it.
    pendingPlayRef.current = null;
    pendingImportRef.current = null;
  }, []);

  // Auth completion + single auth-state subscription: handles the redirect
  // fallback result, restores sessions, enforces the beta cap, loads the cloud
  // library and resets everything when a member signs out.
  useEffect(() => {
    let disposed = false;

    // Returning from the redirect fallback: onAuthStateChanged signs the member
    // in, but a failed redirect must surface its exact error here.
    void getRedirectResult(auth).catch((error: unknown) => {
      if (disposed || isSignInCancelledError(error)) return;
      authBusyRef.current = false;
      setAuthBusy(false);
      setAuthError(formatFirebaseError(error));
      setAuthModal((current) => (current === 'beta-full' ? current : 'signin'));
    });

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (disposed) return;

      if (!firebaseUser) {
        const wasSignedIn = wasSignedInRef.current;
        wasSignedInRef.current = false;
        // Invalidate any registration/cloud load still in flight for the
        // member who just signed out.
        authFlowSeqRef.current += 1;
        authUserRef.current = null;
        setAuthUser(null);
        authReadyRef.current = true;
        setAuthReady(true);
        authBusyRef.current = false;
        setAuthBusy(false);
        setCloudStatus('offline');
        setCloudError(null);
        cloudWriterRef.current?.cancel();
        cloudWriterRef.current = null;
        cloudLoadedUidRef.current = null;
        lastSyncedLibraryRef.current = '';

        if (wasSignedIn) {
          // Never leak one member's library or playback into the next session.
          pendingPlayRef.current = null;
          pendingImportRef.current = null;
          loadSeqRef.current += 1;
          cancelFade();
          crossfadeArmedRef.current = false;
          crossfadeInRef.current = false;
          desiredPlayingRef.current = false;
          setIsPlaying(false);
          setBuffering(false);
          radioBusyRef.current = false;
          setRadioLoading(false);
          try {
            activeAudioRef.current?.pause();
          } catch {
            /* ignore */
          }
          queueRef.current = [];
          queueIndexRef.current = 0;
          setQueue([]);
          setQueueIndex(0);
          const emptySource = { ids: [], label: '' };
          sourceRef.current = emptySource;
          setSource(emptySource);
          setCurrentTime(0);
          setMediaDuration(0);
          setPlaybackError(null);
          setMobilePlayerOpen(false);
          setQueueOpen(false);
          setAuthModal(null);
          setAuthError(null);

          const noLikes: string[] = [];
          likedIdsRef.current = noLikes;
          setLikedIds(noLikes);
          const noPlaylists: CustomPlaylist[] = [];
          customPlaylistsRef.current = noPlaylists;
          setCustomPlaylists(noPlaylists);
          const noHistory: HistoryEntry[] = [];
          recentHistoryRef.current = noHistory;
          setRecentHistory(noHistory);
          const noDeleted: DeletedPlaylist[] = [];
          deletedPlaylistsRef.current = noDeleted;
          setDeletedPlaylists(noDeleted);
          const noActivity: PlaylistActivityEntry[] = [];
          recentActivityRef.current = noActivity;
          setRecentActivity(noActivity);
          const noProfile: UserProfileInfo = {};
          profileInfoRef.current = noProfile;
          setProfile(noProfile);
          const defaults: AppSettings = { ...DEFAULT_SETTINGS };
          settingsRef.current = defaults;
          setSettings(defaults);
          const noStats = createEmptyListeningStats();
          listeningStatsRef.current = noStats;
          setListeningStats(noStats);
          writeStoredListeningStats(noStats);
          previewPauseRef.current = false;
          lastStatsCloudPushRef.current = 0;
          setStoryOpen(false);
        }
        return;
      }

      const profile = toCloudUser(firebaseUser);

      // Token refresh / duplicate event for the member who is already active
      // (registered + cloud library loaded): keep the loaded library, writer
      // and playback untouched instead of restarting registration.
      if (wasSignedInRef.current && authUserRef.current?.uid === profile.uid) {
        authBusyRef.current = false;
        setAuthBusy(false);
        return;
      }

      const seq = ++authFlowSeqRef.current;
      authBusyRef.current = true;
      setAuthBusy(true);
      setAuthError(null);
      setCloudError(null);

      // Deduped by UID inside cloudSync, so duplicate auth events or popup +
      // redirect results share one registration transaction.
      registerOrVerifyUser(firebaseUser)
        .then(async () => {
          if (disposed || authFlowSeqRef.current !== seq) return;
          wasSignedInRef.current = true;
          authUserRef.current = profile;
          setAuthUser(profile);
          authReadyRef.current = true;
          setAuthReady(true);
          authBusyRef.current = false;
          setAuthBusy(false);
          setAuthModal(null);
          setAuthError(null);
          setCloudStatus('syncing');
          setCloudError(null);

          const mergeKey = `midnight-villain-cloud-merged-v1:${profile.uid}`;
          const onWriterState = (state: 'writing' | 'saved' | 'error', error?: unknown) => {
            if (authFlowSeqRef.current !== seq) return;
            setCloudStatus(state === 'writing' ? 'syncing' : state === 'saved' ? 'synced' : 'error');
            if (state === 'saved') setCloudError(null);
            else if (state === 'error') setCloudError(formatFirebaseError(error));
          };

          try {
            const { exists, library: cloudLibrary } = await loadCloudLibrary(profile.uid);
            if (disposed || authFlowSeqRef.current !== seq) return;

            let alreadyMerged = false;
            try {
              alreadyMerged = window.localStorage.getItem(mergeKey) === '1';
            } catch {
              alreadyMerged = false;
            }

            const localLibrary: CloudLibrary = {
              likedTracks: [...likedIdsRef.current],
              customPlaylists: [...customPlaylistsRef.current],
              recentHistory: [...recentHistoryRef.current],
              profile: { ...profileInfoRef.current },
              settings: { ...settingsRef.current },
              deletedPlaylists: [...deletedPlaylistsRef.current],
              recentActivity: [...recentActivityRef.current],
              listeningStats: listeningStatsRef.current,
            };
            // First login on this browser: fold any pre-existing local library
            // into the cloud copy so nothing is lost.
            const shouldMerge = !exists || !alreadyMerged;
            const nextLibrary = shouldMerge
              ? mergeLibraries(cloudLibrary, localLibrary)
              : cloudLibrary;

            likedIdsRef.current = nextLibrary.likedTracks;
            customPlaylistsRef.current = nextLibrary.customPlaylists;
            recentHistoryRef.current = nextLibrary.recentHistory;
            setLikedIds(nextLibrary.likedTracks);
            setCustomPlaylists(nextLibrary.customPlaylists);
            setRecentHistory(nextLibrary.recentHistory);
            const nextProfile: UserProfileInfo = { ...nextLibrary.profile };
            profileInfoRef.current = nextProfile;
            setProfile(nextProfile);
            const nextSettings: AppSettings = { ...DEFAULT_SETTINGS, ...nextLibrary.settings };
            settingsRef.current = nextSettings;
            setSettings(nextSettings);
            deletedPlaylistsRef.current = nextLibrary.deletedPlaylists;
            setDeletedPlaylists(nextLibrary.deletedPlaylists);
            recentActivityRef.current = nextLibrary.recentActivity;
            setRecentActivity(nextLibrary.recentActivity);
            listeningStatsRef.current = nextLibrary.listeningStats;
            setListeningStats(nextLibrary.listeningStats);
            writeStoredListeningStats(nextLibrary.listeningStats);
            lastSyncedLibraryRef.current = libraryFingerprint(nextLibrary);
            cloudLoadedUidRef.current = profile.uid;
            cloudWriterRef.current?.cancel();
            cloudWriterRef.current = createCloudLibraryWriter(profile.uid, onWriterState, 1200);

            if (shouldMerge) {
              try {
                await saveCloudLibrary(profile.uid, nextLibrary);
                try {
                  window.localStorage.setItem(mergeKey, '1');
                } catch {
                  /* ignore */
                }
                if (!disposed && authFlowSeqRef.current === seq) {
                  setCloudStatus('synced');
                  setCloudError(null);
                }
              } catch (saveError: unknown) {
                // Stay signed in; the next library change will retry through the writer.
                if (!disposed && authFlowSeqRef.current === seq) {
                  setCloudStatus('error');
                  setCloudError(formatFirebaseError(saveError));
                }
              }
            } else {
              setCloudStatus('synced');
              setCloudError(null);
            }
          } catch (loadError: unknown) {
            // Cloud library couldn't be read (offline / rules): keep the local
            // library for this session, surface the exact error and let the
            // writer retry on changes.
            if (disposed || authFlowSeqRef.current !== seq) return;
            cloudLoadedUidRef.current = profile.uid;
            lastSyncedLibraryRef.current = libraryFingerprint({
              likedTracks: likedIdsRef.current,
              customPlaylists: customPlaylistsRef.current,
              recentHistory: recentHistoryRef.current,
              profile: profileInfoRef.current,
              settings: settingsRef.current,
              deletedPlaylists: deletedPlaylistsRef.current,
              recentActivity: recentActivityRef.current,
              listeningStats: listeningStatsRef.current,
            });
            cloudWriterRef.current?.cancel();
            cloudWriterRef.current = createCloudLibraryWriter(profile.uid, onWriterState, 1200);
            setCloudStatus('error');
            setCloudError(formatFirebaseError(loadError));
          }

          // The cloud library has merged (or the writer is ready to retry):
          // flush an import that was waiting on Google sign-in now so it is
          // added on top of the merged library and synced by the writer.
          if (!disposed && authFlowSeqRef.current === seq) {
            const pendingImport = pendingImportRef.current;
            if (pendingImport) {
              pendingImportRef.current = null;
              try {
                pendingImport();
              } catch {
                notify('Could not finish saving the imported playlist');
              }
            }
          }
        })
        .catch((error: unknown) => {
          if (disposed) return;
          if (!(error instanceof BetaFullError) && authFlowSeqRef.current !== seq) return;
          authBusyRef.current = false;
          setAuthBusy(false);
          authUserRef.current = null;
          setAuthUser(null);
          authReadyRef.current = true;
          setAuthReady(true);
          setCloudStatus('offline');
          setCloudError(null);
          cloudWriterRef.current?.cancel();
          cloudWriterRef.current = null;
          cloudLoadedUidRef.current = null;
          lastSyncedLibraryRef.current = '';
          pendingPlayRef.current = null;
          pendingImportRef.current = null;
          if (error instanceof BetaFullError) {
            // signOut already ran inside registerOrVerifyUser; make sure no
            // half-signed-in session survives even if that call failed.
            void signOutFirebase().catch(() => undefined);
            setAuthError(null);
            setAuthModal('beta-full');
          } else {
            // Surface the exact `[code] - message` (invalid API key, disabled
            // provider, Firestore rules, ...) instead of a generic message.
            setAuthError(formatFirebaseError(error));
            setAuthModal('signin');
            void signOutFirebase().catch(() => undefined);
          }
        });
    });

    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [cancelFade]);

  // Once the auth listener has restored a session, resume the track the
  // listener clicked before signing in; otherwise show the sign-in prompt.
  useEffect(() => {
    if (!authReady) return;
    const pending = pendingPlayRef.current;
    if (authUser) {
      if (!pending) return;
      pendingPlayRef.current = null;
      pending();
      return;
    }
    if (pending) {
      setAuthModal((current) => (current === 'beta-full' ? current : 'signin'));
    }
  }, [authReady, authUser]);

  // Debounced cloud mirror of the library while signed in. Listening stats
  // tick every second locally but only bump `statsCloudRevision` periodically
  // (or on a counted play), keeping Firestore writes calm.
  useEffect(() => {
    const user = authUser;
    if (!user || cloudLoadedUidRef.current !== user.uid) return;
    const writer = cloudWriterRef.current;
    if (!writer) return;
    const library: CloudLibrary = {
      likedTracks: likedIds,
      customPlaylists,
      recentHistory,
      profile,
      settings,
      deletedPlaylists,
      recentActivity,
      listeningStats: listeningStatsRef.current,
    };
    const fingerprint = libraryFingerprint(library);
    if (fingerprint === lastSyncedLibraryRef.current) return;
    lastSyncedLibraryRef.current = fingerprint;
    setCloudStatus('syncing');
    writer.push(library);
  }, [
    authUser,
    likedIds,
    customPlaylists,
    recentHistory,
    profile,
    settings,
    deletedPlaylists,
    recentActivity,
    statsCloudRevision,
  ]);

  const next = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;
    const idx = queueIndexRef.current;
    const nextIdx = (idx + 1) % q.length;
    cancelFade();
    crossfadeArmedRef.current = false;
    crossfadeInRef.current = false;
    loadSeqRef.current += 1;
    queueIndexRef.current = nextIdx;
    setQueueIndex(nextIdx);
    setSessionNonce((n) => n + 1);
  }, [cancelFade]);

  const previous = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;
    const el = activeAudioRef.current;
    if (el && el.currentTime > 3) {
      try {
        el.currentTime = 0;
      } catch {
        /* ignore */
      }
      setCurrentTime(0);
      return;
    }
    const idx = queueIndexRef.current;
    const prevIdx = idx > 0 ? idx - 1 : 0;
    cancelFade();
    crossfadeArmedRef.current = false;
    crossfadeInRef.current = false;
    loadSeqRef.current += 1;
    queueIndexRef.current = prevIdx;
    setQueueIndex(prevIdx);
    setSessionNonce((n) => n + 1);
  }, [cancelFade]);

  const seek = useCallback((seconds: number) => {
    const mark = currentTrackRef.current;
    const el = activeAudioRef.current;
    const total =
      el && Number.isFinite(el.duration) && el.duration > 0
        ? el.duration
        : Math.max(0, mark?.duration ?? 0);
    const safeSeconds = Number.isFinite(seconds) ? seconds : 0;
    const clamped = Math.min(Math.max(0, safeSeconds), Math.max(0, total));
    if (el && currentUrlRef.current) {
      try {
        el.currentTime = clamped;
      } catch {
        /* seek before metadata is ready */
      }
    }
    setCurrentTime(clamped);
  }, []);

  nextRef.current = next;
  previousRef.current = previous;
  seekRef.current = seek;

  const toggleShuffle = useCallback(() => {
    const nextShuffle = !shuffleRef.current;
    const q = queueRef.current;
    const idx = queueIndexRef.current;
    const src = sourceRef.current;
    if (q.length > 0) {
      const current = q[idx];
      if (nextShuffle) {
        const upcoming = shuffleArray(q.slice(idx + 1));
        const newQueue = [...q.slice(0, idx + 1), ...upcoming];
        queueRef.current = newQueue;
        setQueue(newQueue);
      } else if (current && src.ids.includes(current)) {
        const restored = [...src.ids];
        const newIdx = Math.max(0, restored.indexOf(current));
        queueRef.current = restored;
        queueIndexRef.current = newIdx;
        setQueue(restored);
        setQueueIndex(newIdx);
      }
    }
    shuffleRef.current = nextShuffle;
    setShuffle(nextShuffle);
  }, []);

  const cycleRepeat = useCallback(() => {
    const nextMode: RepeatMode = repeatRef.current === 'off' ? 'all' : repeatRef.current === 'all' ? 'one' : 'off';
    repeatRef.current = nextMode;
    setRepeat(nextMode);
  }, []);

  const setVolume = useCallback((value: number) => {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
    setVolumeState(clamped);
    if (clamped > 0) {
      lastVolumeRef.current = clamped;
      setMuted(false);
    } else {
      setMuted(true);
    }
  }, []);

  const toggleMute = useCallback(() => {
    if (muted || volume === 0) {
      setMuted(false);
      if (volume === 0) {
        const restored = lastVolumeRef.current > 0 ? lastVolumeRef.current : 0.5;
        setVolumeState(restored);
        lastVolumeRef.current = restored;
      }
    } else {
      lastVolumeRef.current = volume;
      setMuted(true);
    }
  }, [muted, volume]);

  // Global keyboard shortcuts (Settings → Enable keyboard shortcuts).
  useEffect(() => {
    if (!settings.keyboardShortcuts) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }
      if (document.querySelector('[aria-modal="true"]')) return;
      if (event.code === 'Space' || event.key === ' ') {
        event.preventDefault();
        togglePlayRef.current();
        return;
      }
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const el = activeAudioRef.current;
        const now =
          el && Number.isFinite(el.currentTime) ? el.currentTime : currentTimeRef.current;
        seek(now + (event.key === 'ArrowRight' ? 5 : -5));
        return;
      }
      if (event.key.toLowerCase() === 'm') {
        event.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [seek, settings.keyboardShortcuts, toggleMute]);

  const jumpToQueueIndex = useCallback((index: number) => {
    const q = queueRef.current;
    if (index < 0 || index >= q.length) return;
    cancelFade();
    crossfadeArmedRef.current = false;
    crossfadeInRef.current = false;
    loadSeqRef.current += 1;
    queueIndexRef.current = index;
    setQueueIndex(index);
    desiredPlayingRef.current = true;
    setIsPlaying(true);
    setPlaybackError(null);
    setSessionNonce((n) => n + 1);
  }, [cancelFade]);

  const addToQueue = useCallback(
    (trackId: string) => {
      const track = tracksById[trackId];
      if (!track) return;
      const q = queueRef.current;
      if (q.length === 0) {
        playCollectionRef.current([trackId], { label: track.title });
        return;
      }
      const nextQueue = [...q, trackId];
      queueRef.current = nextQueue;
      setQueue(nextQueue);
      const currentSource = sourceRef.current;
      if (currentSource.ids.length > 0) {
        const nextSource = { ...currentSource, ids: [...currentSource.ids, trackId] };
        sourceRef.current = nextSource;
        setSource(nextSource);
      }
      notify(`Added “${track.title}” to queue`);
    },
    [notify],
  );

  const toggleAutoRadio = useCallback(() => {
    const nextValue = !autoRadioRef.current;
    autoRadioRef.current = nextValue;
    setAutoRadio(nextValue);
    notify(nextValue ? 'Auto-Play Similar Songs on' : 'Auto-Play Similar Songs off');
  }, [notify]);

  /* ---------------- Advanced playback suite callbacks ---------------- */
  const setPlaybackRate = useCallback((rate: number) => {
    const clamped = Math.min(2, Math.max(0.5, Number.isFinite(rate) ? rate : 1));
    rateRef.current = clamped;
    setPlaybackRateState(clamped);
    const el = activeAudioRef.current;
    if (el) {
      try {
        el.playbackRate = clamped;
      } catch {
        /* ignore */
      }
    }
  }, []);

  const cyclePlaybackRate = useCallback(() => {
    const current = rateRef.current;
    const idx = PLAYBACK_RATES.findIndex((r) => Math.abs(r - current) < 0.01);
    const nextRate = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length] ?? 1;
    rateRef.current = nextRate;
    setPlaybackRateState(nextRate);
    const el = activeAudioRef.current;
    if (el) {
      try {
        el.playbackRate = nextRate;
      } catch {
        /* ignore */
      }
    }
    notify(`Playback speed ${nextRate}×`);
  }, [notify]);

  const setCrossfadeSeconds = useCallback(
    (seconds: number) => {
      const clamped = Math.min(20, Math.max(0, Number.isFinite(seconds) ? seconds : 0));
      crossfadeRef.current = clamped;
      setCrossfadeSecondsState(clamped);
      notify(clamped === 0 ? 'Crossfade off' : `Crossfade ${clamped}s`);
    },
    [notify],
  );

  const setEqBand = useCallback((index: number, gain: number) => {
    if (index < 0 || index >= FLAT_EQ_BANDS.length) return;
    const value = Math.min(12, Math.max(-12, Number.isFinite(gain) ? gain : 0));
    setEqBands((prev) => {
      const next = [...prev];
      next[index] = value;
      eqBandsRef.current = next;
      return next;
    });
    setEqPreset('custom');
  }, []);

  const selectEqPreset = useCallback((id: EqPresetId) => {
    const preset = EQ_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    const bands = [...preset.bands];
    eqBandsRef.current = bands;
    eqSpatialRef.current = preset.spatial;
    setEqBands(bands);
    setEqSpatial(preset.spatial);
    setEqPreset(id);
  }, []);

  const toggleSpatial = useCallback(() => {
    setEqSpatial((prev) => {
      const next = !prev;
      eqSpatialRef.current = next;
      return next;
    });
    setEqPreset('custom');
  }, []);

  const resetEq = useCallback(() => {
    const bands = [...FLAT_EQ_BANDS];
    eqBandsRef.current = bands;
    eqSpatialRef.current = false;
    setEqBands(bands);
    setEqSpatial(false);
    setEqPreset('flat');
  }, []);

  /**
   * Toggles real-time vocal reduction. Turning it off crossfades back to the
   * untouched stereo path immediately without interrupting playback. Turning
   * it on applies the karaoke graph if Web Audio is already attached, or
   * lazily probes the stream for CORS and attaches the graph.
   */
  const toggleKaraokeMode = useCallback(() => {
    const next = !karaokeRef.current;
    karaokeRef.current = next;
    setKaraokeMode(next);
    const fx = activeFxRef.current;
    if (fx) {
      fx.setKaraoke(next);
      if (next) {
        void fx.resume();
        setFxStatus('active');
      }
      return;
    }
    if (!next) return;
    const el = activeAudioRef.current;
    const url = currentUrlRef.current;
    if (el && url) enableFxOnElement(el, url, loadSeqRef.current);
  }, [enableFxOnElement]);

  // Sleep timer: pause with a smooth fade once the timer elapses.
  const sleepPause = useCallback(() => {
    const el = activeAudioRef.current;
    try {
      el?.pause();
    } catch {
      /* ignore */
    }
    applyPlaying(false);
    setBuffering(false);
    setSleepTimerState({ mode: 'off' });
    setSleepRemaining(null);
    try {
      if (el) el.volume = mutedRef.current ? 0 : volumeRef.current;
    } catch {
      /* ignore */
    }
    notify('Sleep timer ended — playback paused');
  }, [applyPlaying, notify]);
  const sleepPauseRef = useRef(sleepPause);
  sleepPauseRef.current = sleepPause;

  const setSleepTimer = useCallback(
    (preset: SleepTimerPreset) => {
      sleepFadeStartedRef.current = false;
      cancelFade();
      const el = activeAudioRef.current;
      if (el) {
        try {
          el.volume = mutedRef.current ? 0 : volumeRef.current;
        } catch {
          /* ignore */
        }
      }
      if (preset === 'off') {
        sleepRef.current = { mode: 'off' };
        setSleepTimerState({ mode: 'off' });
        setSleepRemaining(null);
        notify('Sleep timer off');
        return;
      }
      if (preset === 'track') {
        sleepRef.current = { mode: 'track' };
        setSleepTimerState({ mode: 'track' });
        setSleepRemaining(null);
        notify('Sleep timer: pause at end of track');
        return;
      }
      const endsAt = Date.now() + preset * 60_000;
      const nextTimer: SleepTimerState = { mode: 'time', endsAt, minutes: preset };
      sleepRef.current = nextTimer;
      setSleepTimerState(nextTimer);
      setSleepRemaining(preset * 60);
      notify(`Sleep timer set for ${preset} minutes`);
    },
    [cancelFade, notify],
  );

  useEffect(() => {
    if (sleepTimer.mode !== 'time') return undefined;
    const endsAt = sleepTimer.endsAt;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setSleepRemaining(remaining);
      if (remaining <= 0) {
        if (fadingRef.current) return;
        sleepFadeStartedRef.current = false;
        sleepPauseRef.current();
        return;
      }
      if (remaining <= 3 && !sleepFadeStartedRef.current) {
        sleepFadeStartedRef.current = true;
        startFadeOut(
          Math.max(0.35, Math.min(3, remaining)),
          () => {
            sleepFadeStartedRef.current = false;
            sleepPauseRef.current();
          },
          false,
        );
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [sleepTimer, startFadeOut]);

  const localTracks = useMemo(() => TRACKS.filter((t) => t.source === 'local'), [catalogVersion]);

  /* ---------------- Overlays ---------------- */
  const toggleQueue = useCallback(() => {
    setQueueOpen((open) => !open);
    setSuiteOpen(false);
    setLyricsOpen(false);
  }, []);
  const closeQueue = useCallback(() => setQueueOpen(false), []);
  const toggleLyrics = useCallback(() => {
    setLyricsOpen((open) => !open);
    setSuiteOpen(false);
    setQueueOpen(false);
  }, []);
  const closeLyrics = useCallback(() => setLyricsOpen(false), []);
  const openSuite = useCallback((section: SuiteSection) => {
    setSuiteSection(section);
    setSuiteOpen(true);
    setQueueOpen(false);
  }, []);
  const closeSuite = useCallback(() => setSuiteOpen(false), []);
  const openAddTracks = useCallback((playlistId: string) => setAddTracksPlaylistId(playlistId), []);
  const closeAddTracks = useCallback(() => setAddTracksPlaylistId(null), []);
  const openImportModal = useCallback((prefill?: ImportPlaylistPrefill) => {
    setImportPrefill(prefill ?? null);
    setImportOpen(true);
    setCreateOpen(false);
    setAddTracksPlaylistId(null);
    setQueueOpen(false);
    setLyricsOpen(false);
    setSuiteOpen(false);
    setMobilePlayerOpen(false);
  }, []);
  const closeImportModal = useCallback(() => {
    setImportOpen(false);
    setImportPrefill(null);
  }, []);

  // Web Share Target / deep link: ?importUrl=…, ?url=…, ?text=…, ?title=…
  // (YouTube, YouTube Music, Spotify and Apple Music shares all land here).
  useEffect(() => {
    let params: URLSearchParams;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return;
    }
    const sharedUrl = (params.get('importUrl') ?? params.get('url') ?? '').trim();
    const sharedText = (params.get('text') ?? '').trim();
    const sharedTitle = (params.get('title') ?? '').trim();
    if (!sharedUrl && !sharedText) return;

    const prefill: ImportPlaylistPrefill = {};
    if (sharedTitle) prefill.title = sharedTitle;
    if (sharedUrl) {
      prefill.url = sharedUrl;
    } else if (/https?:\/\//i.test(sharedText)) {
      prefill.url = sharedText;
    } else {
      prefill.text = sharedText;
      prefill.platform = 'text';
    }
    openImportModal(prefill);

    // Strip the share-target params so a refresh doesn't reopen the modal.
    for (const key of ['importUrl', 'url', 'text', 'title']) params.delete(key);
    const query = params.toString();
    try {
      const cleanUrl = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
      window.history.replaceState(window.history.state, '', cleanUrl);
    } catch {
      /* ignore */
    }
    // Run once on app load; openImportModal is stable.
  }, [openImportModal]);

  const sourceLabel = source.label || (currentTrack ? 'Midnight stream' : 'Nothing playing');

  const value: AppContextValue = {
    view,
    navigate,
    goBack,
    goForward,
    canGoBack: history.index > 0,
    canGoForward: history.index < history.entries.length - 1,
    query,
    setQuery,
    clearQuery,
    submitSearch,
    searchFilter,
    setSearchFilter,

    likedIds,
    isLiked,
    toggleLike,
    customPlaylists,
    createPlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    deletePlaylist,
    setPlaylistCover,
    localTracks,
    addLocalFiles,
    recentPlaylists,
    recentHistory,
    profile,
    updateProfile,
    settings,
    updateSettings,
    deletedPlaylists,
    restorePlaylist,
    recentActivity,
    clearRecents,
    removeRecentEntries,
    removeActivityEntry,

    authUser,
    authReady,
    authBusy,
    authError,
    authModal,
    cloudStatus,
    cloudError,
    signInWithGoogle,
    signOutUser,
    signOutEverywhere,
    syncNow,
    deleteAccountData,
    openAuthModal,
    closeAuthModal,

    queue,
    queueIndex: safeIndex,
    currentTrack,
    sourceLabel,
    isPlaying,
    currentTime,
    duration,
    buffering,
    streamQuality,
    playbackError,
    shuffle,
    repeat,
    volume,
    muted,
    autoRadio,
    radioLoading,
    catalogVersion,
    playCollection,
    playTrackInList,
    playPlaylist,
    playAlbum,
    playArtist,
    togglePlay,
    next,
    previous,
    seek,
    toggleShuffle,
    cycleRepeat,
    setVolume,
    toggleMute,
    jumpToQueueIndex,
    addToQueue,
    toggleAutoRadio,

    playbackRate,
    setPlaybackRate,
    cyclePlaybackRate,
    sleepTimer,
    sleepRemaining,
    setSleepTimer,
    crossfadeSeconds,
    setCrossfadeSeconds,
    eqBands,
    eqPreset,
    eqSpatial,
    fxStatus,
    fxEnabled,
    karaokeMode,
    toggleKaraokeMode,
    readAtmosphereLevels,
    setEqBand,
    selectEqPreset,
    toggleSpatial,
    resetEq,

    queueOpen,
    toggleQueue,
    closeQueue,
    lyricsOpen,
    toggleLyrics,
    closeLyrics,
    suiteOpen,
    suiteSection,
    setSuiteSection,
    openSuite,
    closeSuite,
    mobilePlayerOpen,
    setMobilePlayerOpen,
    createOpen,
    setCreateOpen,
    addTracksPlaylistId,
    openAddTracks,
    closeAddTracks,
    importOpen,
    importPrefill,
    openImportModal,
    closeImportModal,
    saveImportedPlaylist,

    listeningStats,
    storyOpen,
    storyTimeframe,
    openSoundStory,
    closeSoundStory,
    playStorySong,
    saveStoryMix,
    pauseMainForPreview,
    resumeMainAfterPreview,
    clearPreviewPause,

    toast,
    notify,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
