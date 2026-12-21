/**
 * Cloud account + library sync for Midnight Player.
 *
 * - `config/appState` holds the private-beta cap: `{ userCount, maxUsers: 700 }`.
 * - `users/{uid}` is created once per member. Returning members skip the cap.
 * - `users/{uid}/library/data` stores likedTracks, customPlaylists and the last
 *   100 listening-history entries, written through a debounced writer.
 */
import type { User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import type {
  AppSettings,
  Art,
  ArtKind,
  CustomPlaylist,
  DeletedPlaylist,
  DiscoveryLanguage,
  PlaylistActivityEntry,
  PlaylistActivityTrack,
  StreamingQuality,
  UserProfileInfo,
} from '../types';
import { db, signOutFirebase } from './firebase';
import {
  createEmptyListeningStats,
  mergeListeningStats,
  normalizeListeningStats,
  type ListeningStats,
} from './listeningStats';

export const MAX_BETA_USERS = 700;
export const HISTORY_LIMIT = 100;
export const BETA_FULL_MESSAGE =
  'Private Beta Full — All 700 member spots have been claimed.';

export class BetaFullError extends Error {
  constructor() {
    super(BETA_FULL_MESSAGE);
    this.name = 'BetaFullError';
  }
}

export interface CloudUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
}

export interface HistoryEntry {
  id: string;
  title: string;
  artist: string;
  artwork?: string;
  playedAt: number;
  /** Album metadata lets Recents group consecutive plays from one album. */
  albumId?: string;
  album?: string;
  trackNo?: number;
}

export interface CloudLibrary {
  likedTracks: string[];
  customPlaylists: CustomPlaylist[];
  recentHistory: HistoryEntry[];
  profile: UserProfileInfo;
  settings: Partial<AppSettings>;
  deletedPlaylists: DeletedPlaylist[];
  recentActivity: PlaylistActivityEntry[];
  /** Real-time listening stats powering Your Sound Story (synced with the library). */
  listeningStats: ListeningStats;
}

export type CloudSyncStatus = 'offline' | 'syncing' | 'synced' | 'error';

type AuthProfile = Pick<User, 'uid' | 'displayName' | 'email' | 'photoURL'>;

const appStateRef = () => doc(db, 'config', 'appState');
const userDocRef = (uid: string) => doc(db, 'users', uid);
const libraryDocRef = (uid: string) => doc(db, 'users', uid, 'library', 'data');

export function emptyLibrary(): CloudLibrary {
  return {
    likedTracks: [],
    customPlaylists: [],
    recentHistory: [],
    profile: {},
    settings: {},
    deletedPlaylists: [],
    recentActivity: [],
    listeningStats: createEmptyListeningStats(),
  };
}

export function toCloudUser(user: AuthProfile): CloudUser {
  const email = user.email ?? '';
  const displayName =
    user.displayName?.trim() || (email ? email.split('@')[0] ?? 'Listener' : 'Listener');
  return {
    uid: user.uid,
    displayName,
    email,
    photoURL: user.photoURL ?? '',
  };
}

function profileDoc(user: AuthProfile) {
  return {
    displayName: user.displayName ?? '',
    email: user.email ?? '',
    photoURL: user.photoURL ?? null,
    createdAt: serverTimestamp(),
  };
}

/* ------------------------------ Error helpers ------------------------------ */

interface FirebaseErrorLike {
  code?: unknown;
  message?: unknown;
  name?: unknown;
}

/** Returns the Firebase `error.code` (e.g. `auth/popup-blocked`) or `''`. */
export function firebaseErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const code = (error as FirebaseErrorLike).code;
  return typeof code === 'string' ? code.trim() : '';
}

/**
 * Human-readable, exact error text for the AuthModal and sync status:
 * `[error.code] - error.message`.
 */
export function formatFirebaseError(error: unknown): string {
  if (error instanceof BetaFullError) return `[beta/full] - ${error.message}`;

  const record =
    error && typeof error === 'object' ? (error as FirebaseErrorLike) : null;
  const rawCode = typeof record?.code === 'string' ? record.code.trim() : '';
  const fallbackName =
    error instanceof Error && error.name && error.name !== 'Error' ? error.name : '';
  const code = rawCode || fallbackName || 'unknown';

  let message = '';
  if (typeof record?.message === 'string') message = record.message.trim();
  if (!message && error instanceof Error) message = String(error).trim();
  if (!message && typeof error === 'string') message = error.trim();
  if (!message) message = 'Unknown error';

  return `[${code}] - ${message}`;
}

const SIGN_IN_CANCELLED_CODES = new Set([
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/user-cancelled',
  'auth/redirect-cancelled-by-user',
]);

/** User dismissed the popup/redirect — not an error worth showing. */
export function isSignInCancelledError(error: unknown): boolean {
  return SIGN_IN_CANCELLED_CODES.has(firebaseErrorCode(error));
}

const POPUP_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
  'auth/web-storage-unsupported',
]);

/**
 * Popup transport problems where `signInWithRedirect` can still complete the
 * Google flow in the same tab. Genuine OAuth/configuration errors (invalid API
 * key, unauthorized domain, disabled provider) are intentionally excluded so
 * they surface immediately instead of bouncing through a redirect.
 */
export function shouldFallbackToRedirect(error: unknown): boolean {
  const code = firebaseErrorCode(error);
  if (POPUP_FALLBACK_CODES.has(code)) return true;
  if (isSignInCancelledError(error)) return false;
  const message = error instanceof Error ? error.message : '';
  // Browsers with COOP / popup-messaging restrictions sometimes report a
  // generic internal error instead of `auth/popup-blocked`.
  return (
    code === 'auth/internal-error' &&
    /popup|window\.closed|cross-origin|cross origin|blocked/i.test(message)
  );
}

/* ------------------------------ Registration ------------------------------ */

// Concurrent calls for the same UID (StrictMode re-mounts, duplicate
// `onAuthStateChanged` events, popup + redirect races) share one run.
const inFlightRegistrations = new Map<string, Promise<void>>();

async function registerUserOnce(user: AuthProfile): Promise<void> {
  const ref = userDocRef(user.uid);
  const existing = await getDoc(ref);
  if (existing.exists()) return;

  try {
    await runTransaction(db, async (transaction) => {
      const stateSnap = await transaction.get(appStateRef());
      const userSnap = await transaction.get(ref);

      // Another tab or a retry may have registered this member already.
      if (userSnap.exists()) return;

      if (!stateSnap.exists()) {
        // First-ever member: bootstrap the counter document.
        transaction.set(appStateRef(), {
          userCount: 1,
          maxUsers: MAX_BETA_USERS,
        });
        transaction.set(ref, profileDoc(user));
        return;
      }

      const data = stateSnap.data() ?? {};
      const maxUsers =
        typeof data.maxUsers === 'number' && Number.isFinite(data.maxUsers) && data.maxUsers > 0
          ? data.maxUsers
          : MAX_BETA_USERS;
      const userCount =
        typeof data.userCount === 'number' && Number.isFinite(data.userCount)
          ? data.userCount
          : 0;

      if (userCount >= maxUsers) {
        throw new BetaFullError();
      }

      // `set` + merge avoids NOT_FOUND if `userCount` / `maxUsers` was never
      // written on an existing (possibly partially-created) appState doc.
      transaction.set(
        appStateRef(),
        { userCount: userCount + 1, maxUsers },
        { merge: true },
      );
      transaction.set(ref, profileDoc(user));
    });
  } catch (error) {
    if (error instanceof BetaFullError) {
      // The transaction has been aborted; sign the brand-new user right back out.
      try {
        await signOutFirebase();
      } catch {
        /* the Firebase auth state listener still falls back to signed-out */
      }
    }
    throw error;
  }
}

/**
 * Makes sure the signed-in Google account has a `users/{uid}` document.
 *
 * Returning members are allowed straight through. Brand-new members run an
 * atomic transaction on `config/appState` + `users/{uid}`: the first member
 * bootstraps the counter at 1, later members increment it, and anyone over the
 * cap is signed out immediately with a `BetaFullError`.
 */
export function registerOrVerifyUser(user: AuthProfile): Promise<void> {
  const inFlight = inFlightRegistrations.get(user.uid);
  if (inFlight) return inFlight;

  let run: Promise<void>;
  run = registerUserOnce(user).finally(() => {
    if (inFlightRegistrations.get(user.uid) === run) {
      inFlightRegistrations.delete(user.uid);
    }
  });
  inFlightRegistrations.set(user.uid, run);
  return run;
}

/** Backwards-compatible alias; same deduped registration flow. */
export const ensureUserRegistered = registerOrVerifyUser;

/* ------------------------------ Sanitising ------------------------------ */

const ART_KINDS: readonly ArtKind[] = [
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
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readArt(value: unknown): Art | null {
  if (!isRecord(value)) return null;
  if (typeof value.kind !== 'string' || !(ART_KINDS as readonly string[]).includes(value.kind)) {
    return null;
  }
  if (typeof value.palette !== 'number' || !Number.isFinite(value.palette)) return null;
  const art: Art = { kind: value.kind as ArtKind, palette: value.palette };
  if (typeof value.src === 'string' && value.src) art.src = value.src;
  return art;
}

export function normalizeLikedTracks(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of value) {
    if (typeof id !== 'string' || !id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function normalizeCustomPlaylists(value: unknown): CustomPlaylist[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: CustomPlaylist[] = [];
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    if (typeof raw.id !== 'string' || !raw.id || seen.has(raw.id)) continue;
    if (typeof raw.title !== 'string') continue;
    const art = readArt(raw.art);
    if (!art) continue;
    const trackIds = Array.isArray(raw.trackIds)
      ? Array.from(new Set(raw.trackIds.filter((id): id is string => typeof id === 'string')))
      : [];
    const createdAt =
      typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : Date.now();
    const playlist: CustomPlaylist = {
      id: raw.id,
      title: raw.title,
      description: typeof raw.description === 'string' ? raw.description : '',
      art,
      trackIds,
      createdAt,
    };
    if (typeof raw.customCover === 'string' && raw.customCover) {
      playlist.customCover = raw.customCover;
    }
    out.push(playlist);
    seen.add(raw.id);
  }
  return out;
}

export function normalizeHistoryEntries(value: unknown): HistoryEntry[] {
  if (!Array.isArray(value)) return [];
  const byId = new Map<string, HistoryEntry>();
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    if (typeof raw.id !== 'string' || !raw.id) continue;
    if (typeof raw.title !== 'string') continue;
    const playedAt =
      typeof raw.playedAt === 'number' && Number.isFinite(raw.playedAt) ? raw.playedAt : 0;
    const entry: HistoryEntry = {
      id: raw.id,
      title: raw.title,
      artist: typeof raw.artist === 'string' ? raw.artist : '',
      playedAt,
    };
    if (typeof raw.artwork === 'string' && raw.artwork) entry.artwork = raw.artwork;
    if (typeof raw.albumId === 'string' && raw.albumId) entry.albumId = raw.albumId;
    if (typeof raw.album === 'string' && raw.album) entry.album = raw.album;
    if (typeof raw.trackNo === 'number' && Number.isFinite(raw.trackNo)) {
      entry.trackNo = raw.trackNo;
    }
    const previous = byId.get(entry.id);
    if (!previous || entry.playedAt > previous.playedAt) byId.set(entry.id, entry);
  }
  return Array.from(byId.values())
    .sort((a, b) => b.playedAt - a.playedAt)
    .slice(0, HISTORY_LIMIT);
}

const DISCOVERY_LANGUAGES: readonly DiscoveryLanguage[] = [
  'auto',
  'bengali',
  'hindi',
  'punjabi',
  'english',
];
const STREAMING_QUALITIES: readonly StreamingQuality[] = ['automatic', 'high', 'normal'];

function normalizeProfile(value: unknown): UserProfileInfo {
  if (!isRecord(value)) return {};
  const profile: UserProfileInfo = {};
  if (typeof value.displayName === 'string' && value.displayName.trim()) {
    profile.displayName = value.displayName.trim().slice(0, 60);
  }
  if (typeof value.bio === 'string' && value.bio.trim()) {
    profile.bio = value.bio.trim().slice(0, 160);
  }
  if (
    typeof value.avatar === 'string' &&
    value.avatar.startsWith('data:image/') &&
    value.avatar.length <= 3_500_000
  ) {
    profile.avatar = value.avatar;
  }
  return profile;
}

function normalizeSettingsPatch(value: unknown): Partial<AppSettings> {
  if (!isRecord(value)) return {};
  const patch: Partial<AppSettings> = {};
  if (
    typeof value.discoveryLanguage === 'string' &&
    DISCOVERY_LANGUAGES.includes(value.discoveryLanguage as DiscoveryLanguage)
  ) {
    patch.discoveryLanguage = value.discoveryLanguage as DiscoveryLanguage;
  }
  if (
    typeof value.streamingQuality === 'string' &&
    STREAMING_QUALITIES.includes(value.streamingQuality as StreamingQuality)
  ) {
    patch.streamingQuality = value.streamingQuality as StreamingQuality;
  }
  for (const key of [
    'normalizeVolume',
    'compactLibrary',
    'showQueueOnPlay',
    'keyboardShortcuts',
    'trackListeningActivity',
    'showCreatedPlaylists',
    'swarAtmosphere',
    'batteryFriendlyAtmosphere',
  ] as const) {
    if (typeof value[key] === 'boolean') patch[key] = value[key];
  }
  return patch;
}

function normalizeDeletedPlaylists(value: unknown): DeletedPlaylist[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: DeletedPlaylist[] = [];
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    if (typeof raw.id !== 'string' || !raw.id || seen.has(raw.id)) continue;
    if (typeof raw.title !== 'string') continue;
    const art = readArt(raw.art);
    if (!art) continue;
    const trackIds = Array.isArray(raw.trackIds)
      ? Array.from(new Set(raw.trackIds.filter((id): id is string => typeof id === 'string')))
      : [];
    const playlist: DeletedPlaylist = {
      id: raw.id,
      title: raw.title,
      description: typeof raw.description === 'string' ? raw.description : '',
      art,
      trackIds,
      createdAt:
        typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
          ? raw.createdAt
          : Date.now(),
      deletedAt:
        typeof raw.deletedAt === 'number' && Number.isFinite(raw.deletedAt)
          ? raw.deletedAt
          : Date.now(),
    };
    if (typeof raw.customCover === 'string' && raw.customCover) {
      playlist.customCover = raw.customCover;
    }
    out.push(playlist);
    seen.add(raw.id);
  }
  return out.sort((a, b) => b.deletedAt - a.deletedAt).slice(0, 50);
}

function normalizeActivityTrack(value: unknown): PlaylistActivityTrack | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || !value.id) return null;
  if (typeof value.title !== 'string') return null;
  const track: PlaylistActivityTrack = {
    id: value.id,
    title: value.title,
    artist: typeof value.artist === 'string' ? value.artist : '',
    at: typeof value.at === 'number' && Number.isFinite(value.at) ? value.at : 0,
  };
  if (typeof value.artwork === 'string' && value.artwork) track.artwork = value.artwork;
  return track;
}

const ACTIVITY_KINDS: readonly PlaylistActivityEntry['kind'][] = [
  'created',
  'imported',
  'tracks-added',
  'restored',
];

function normalizeRecentActivity(value: unknown): PlaylistActivityEntry[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: PlaylistActivityEntry[] = [];
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    if (typeof raw.id !== 'string' || !raw.id || seen.has(raw.id)) continue;
    if (typeof raw.title !== 'string' || typeof raw.playlistId !== 'string') continue;
    const art = readArt(raw.art);
    if (!art) continue;
    const kind = ACTIVITY_KINDS.includes(raw.kind as PlaylistActivityEntry['kind'])
      ? (raw.kind as PlaylistActivityEntry['kind'])
      : 'tracks-added';
    const tracks = Array.isArray(raw.tracks)
      ? raw.tracks
          .map(normalizeActivityTrack)
          .filter((track): track is PlaylistActivityTrack => Boolean(track))
      : [];
    const entry: PlaylistActivityEntry = {
      id: raw.id,
      playlistId: raw.playlistId,
      title: raw.title,
      kind,
      at: typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : 0,
      addedCount:
        typeof raw.addedCount === 'number' && Number.isFinite(raw.addedCount)
          ? Math.max(0, raw.addedCount)
          : tracks.length,
      art,
      tracks,
    };
    if (typeof raw.customCover === 'string' && raw.customCover) {
      entry.customCover = raw.customCover;
    }
    out.push(entry);
    seen.add(entry.id);
  }
  return out.sort((a, b) => b.at - a.at).slice(0, 80);
}

export function normalizeCloudLibrary(data: unknown): CloudLibrary {
  const record = isRecord(data) ? data : {};
  return {
    likedTracks: normalizeLikedTracks(record.likedTracks),
    customPlaylists: normalizeCustomPlaylists(record.customPlaylists),
    recentHistory: normalizeHistoryEntries(record.recentHistory),
    profile: normalizeProfile(record.profile),
    settings: normalizeSettingsPatch(record.settings),
    deletedPlaylists: normalizeDeletedPlaylists(record.deletedPlaylists),
    recentActivity: normalizeRecentActivity(record.recentActivity),
    listeningStats: normalizeListeningStats(record.listeningStats),
  };
}

/* ------------------------------ Library I/O ------------------------------ */

export async function loadCloudLibrary(
  uid: string,
): Promise<{ exists: boolean; library: CloudLibrary }> {
  const snap = await getDoc(libraryDocRef(uid));
  if (!snap.exists()) return { exists: false, library: emptyLibrary() };
  return { exists: true, library: normalizeCloudLibrary(snap.data()) };
}

export async function saveCloudLibrary(uid: string, library: CloudLibrary): Promise<void> {
  await setDoc(
    libraryDocRef(uid),
    {
      likedTracks: library.likedTracks,
      customPlaylists: library.customPlaylists,
      recentHistory: library.recentHistory.slice(0, HISTORY_LIMIT),
      profile: library.profile,
      settings: library.settings,
      deletedPlaylists: library.deletedPlaylists,
      recentActivity: library.recentActivity.slice(0, 80),
      listeningStats: library.listeningStats,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

/** Permanently removes the member's synced library document from Firestore. */
export async function deleteCloudLibraryData(uid: string): Promise<void> {
  await deleteDoc(libraryDocRef(uid));
}

/** Merges a device's local library into a cloud library without losing either side. */
export function mergeLibraries(cloud: CloudLibrary, local: CloudLibrary): CloudLibrary {
  const likedTracks = [...cloud.likedTracks];
  const likedSet = new Set(likedTracks);
  for (const id of local.likedTracks) {
    if (likedSet.has(id)) continue;
    likedSet.add(id);
    likedTracks.push(id);
  }

  const customPlaylists = [...cloud.customPlaylists];
  const playlistIds = new Set(customPlaylists.map((playlist) => playlist.id));
  for (const playlist of local.customPlaylists) {
    if (playlistIds.has(playlist.id)) continue;
    playlistIds.add(playlist.id);
    customPlaylists.push(playlist);
  }

  const byId = new Map<string, HistoryEntry>();
  for (const entry of [...local.recentHistory, ...cloud.recentHistory]) {
    const previous = byId.get(entry.id);
    if (!previous || entry.playedAt > previous.playedAt) byId.set(entry.id, entry);
  }
  const recentHistory = Array.from(byId.values())
    .sort((a, b) => b.playedAt - a.playedAt)
    .slice(0, HISTORY_LIMIT);

  // Cloud preferences win when present; local values fill anything new.
  const profile: UserProfileInfo = { ...local.profile, ...cloud.profile };
  const settings: Partial<AppSettings> = { ...local.settings, ...cloud.settings };

  const deletedById = new Map<string, DeletedPlaylist>();
  for (const entry of [...local.deletedPlaylists, ...cloud.deletedPlaylists]) {
    const previous = deletedById.get(entry.id);
    if (!previous || entry.deletedAt > previous.deletedAt) deletedById.set(entry.id, entry);
  }
  const deletedPlaylists = Array.from(deletedById.values())
    .sort((a, b) => b.deletedAt - a.deletedAt)
    .slice(0, 50);

  const activityById = new Map<string, PlaylistActivityEntry>();
  for (const entry of [...local.recentActivity, ...cloud.recentActivity]) {
    if (!activityById.has(entry.id)) activityById.set(entry.id, entry);
  }
  const recentActivity = Array.from(activityById.values())
    .sort((a, b) => b.at - a.at)
    .slice(0, 80);

  return {
    likedTracks,
    customPlaylists,
    recentHistory,
    profile,
    settings,
    deletedPlaylists,
    recentActivity,
    listeningStats: mergeListeningStats(cloud.listeningStats, local.listeningStats),
  };
}

/** Stable comparison key so cloud writes only happen when the library really changed. */
export function libraryFingerprint(library: CloudLibrary): string {
  return JSON.stringify({
    likedTracks: library.likedTracks,
    customPlaylists: library.customPlaylists,
    recentHistory: library.recentHistory,
    profile: library.profile,
    settings: library.settings,
    deletedPlaylists: library.deletedPlaylists,
    recentActivity: library.recentActivity,
    listeningStats: library.listeningStats,
  });
}

export interface CloudLibraryWriter {
  /** Queue a save; rapid calls collapse into a single debounced Firestore write. */
  push: (library: CloudLibrary) => void;
  /** Write any pending changes immediately (used before signing out). */
  flush: () => Promise<void>;
  cancel: () => void;
}

export type CloudWriterState = 'writing' | 'saved' | 'error';

export function createCloudLibraryWriter(
  uid: string,
  onState?: (state: CloudWriterState, error?: unknown) => void,
  delayMs = 1200,
): CloudLibraryWriter {
  let timer: number | null = null;
  let pending: CloudLibrary | null = null;
  let chain: Promise<void> = Promise.resolve();
  let cancelled = false;

  const writePending = (): Promise<void> => {
    if (!pending) return chain;
    const payload = pending;
    pending = null;
    if (!cancelled) onState?.('writing');
    chain = chain
      .catch(() => undefined)
      .then(() => saveCloudLibrary(uid, payload))
      .then(() => {
        if (!cancelled) onState?.('saved');
      })
      .catch((error: unknown) => {
        if (!cancelled) onState?.('error', error);
      });
    return chain;
  };

  return {
    push(library) {
      if (cancelled) return;
      pending = library;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        void writePending();
      }, delayMs);
    },
    async flush() {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      if (pending) await writePending();
      else await chain;
    },
    cancel() {
      cancelled = true;
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      pending = null;
    },
  };
}
