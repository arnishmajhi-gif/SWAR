import type { Album, Art, ArtKind, Artist, Playlist, Track } from '../types';
import { scrubBrandName, scrubBrandTags, scrubBrandText } from '../utils/branding';

/* ------------------------------------------------------------------ */
/*  Live catalog registry                                              */
/*                                                                     */
/*  Every song, artist, album and playlist is fetched in real time     */
/*  from JioSaavn, YouTube (Invidious/Piped), Audius, Internet Archive */
/*  or uploaded from the listener's device. This module keeps a        */
/*  reactive, de-duplicated registry plus small formatting helpers.    */
/* ------------------------------------------------------------------ */

export const CURATED_BY = 'Midnight Studio';

export const TRACKS: Track[] = [];
export const ARTISTS: Artist[] = [];
export const ALBUMS: Album[] = [];
export const PLAYLISTS: Playlist[] = [];

export const tracksById: Record<string, Track> = {};
export const artistsById: Record<string, Artist> = {};
export const albumsById: Record<string, Album> = {};
export const playlistsById: Record<string, Playlist> = {};

const ART_KINDS: ArtKind[] = [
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
];

const STORAGE_KEY = 'midnight-villain-catalog-v2';
const MAX_TRACKS = 900;
const MAX_ARTISTS = 220;
const MAX_ALBUMS = 220;
const MAX_PLAYLISTS = 160;

/* ----------------------------- reactivity ----------------------------- */

let version = 0;
let hydrated = false;
let persistTimer: number | null = null;
const listeners = new Set<() => void>();
const pinnedTrackIds = new Set<string>();

export function subscribeCatalog(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCatalogVersion(): number {
  return version;
}

function bump(): void {
  version += 1;
  for (const listener of listeners) listener();
  schedulePersist();
}

/** Keep a track in the persisted snapshot even when the registry is trimmed. */
export function pinTracks(ids: string[]): void {
  for (const id of ids) {
    if (!id || pinnedTrackIds.has(id)) continue;
    pinnedTrackIds.add(id);
    schedulePersist();
  }
}

function schedulePersist(): void {
  if (typeof window === 'undefined') return;
  if (persistTimer !== null) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    persistCatalog();
  }, 350);
}

function persistCatalog(): void {
  if (typeof window === 'undefined') return;
  try {
    const liveTracks = TRACKS.filter((t) => t.source !== 'local');
    const pinned = liveTracks.filter((t) => pinnedTrackIds.has(t.id));
    const rest = liveTracks.filter((t) => !pinnedTrackIds.has(t.id)).slice(-(MAX_TRACKS - pinned.length));
    const payload = {
      tracks: [...pinned, ...rest],
      artists: ARTISTS.filter((a) => a.source !== 'local').slice(-MAX_ARTISTS),
      albums: ALBUMS.filter((a) => a.source !== 'local').slice(-MAX_ALBUMS),
      playlists: PLAYLISTS.filter((p) => p.loaded).slice(-MAX_PLAYLISTS),
      pinned: [...pinnedTrackIds],
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* storage may be full or unavailable — the in-memory catalog still works */
  }
}

interface PersistedCatalog {
  tracks?: Track[];
  artists?: Artist[];
  albums?: Album[];
  playlists?: Playlist[];
  pinned?: string[];
}

function hydrateCatalog(): void {
  if (hydrated || typeof window === 'undefined') return;
  hydrated = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as PersistedCatalog;
    if (Array.isArray(data.pinned)) {
      for (const id of data.pinned) if (typeof id === 'string') pinnedTrackIds.add(id);
    }
    if (Array.isArray(data.tracks)) {
      for (const t of data.tracks) {
        if (t && typeof t.id === 'string' && t.source !== 'local') {
          upsertTrack({ ...t, tags: scrubBrandTags(t.tags) });
        }
      }
    }
    if (Array.isArray(data.artists)) {
      for (const a of data.artists) {
        if (a && typeof a.id === 'string' && a.source !== 'local') {
          upsertArtist({
            ...a,
            name: scrubBrandName(a.name) || a.name,
            bio: scrubBrandText(a.bio),
            tags: scrubBrandTags(a.tags),
          });
        }
      }
    }
    if (Array.isArray(data.albums)) {
      for (const a of data.albums) {
        if (a && typeof a.id === 'string' && a.source !== 'local') {
          upsertAlbum({
            ...a,
            description: scrubBrandText(a.description),
            tags: scrubBrandTags(a.tags),
          });
        }
      }
    }
    if (Array.isArray(data.playlists)) {
      for (const p of data.playlists) {
        if (p && typeof p.id === 'string' && Array.isArray(p.trackIds)) {
          // Drop references to tracks that did not survive the snapshot.
          const trackIds = p.trackIds.filter((id) => Boolean(tracksById[id]));
          const loaded = Boolean(p.loaded) && trackIds.length === p.trackIds.length;
          const creator = /^(jio\s*saavn|saavn)$/i.test(p.creator ?? '') ? 'Curated' : p.creator;
          upsertPlaylist({
            ...p,
            trackIds,
            loaded,
            creator,
            description: scrubBrandText(p.description),
            tags: scrubBrandTags(p.tags),
          });
        }
      }
    }
    version += 1;
  } catch {
    /* corrupt snapshot — start with a clean registry */
  }
}

if (typeof window !== 'undefined') hydrateCatalog();

/* ----------------------------- merging ----------------------------- */

function dedupeStreams(streams: Track['streams']): NonNullable<Track['streams']> {
  const seen = new Set<string>();
  const out: NonNullable<Track['streams']> = [];
  for (const s of streams ?? []) {
    if (!s || typeof s.url !== 'string' || !/^(https?:\/\/|blob:)/i.test(s.url)) continue;
    if (seen.has(s.url)) continue;
    seen.add(s.url);
    out.push(s);
  }
  return out;
}

function mergeTrack(prev: Track, next: Track): Track {
  const streams = dedupeStreams([...(next.streams ?? []), ...(prev.streams ?? [])]);
  return {
    ...prev,
    ...next,
    duration: next.duration > 0 ? next.duration : prev.duration,
    artwork: next.artwork || prev.artwork,
    album: next.album || prev.album,
    artist: next.artist || prev.artist,
    streams: streams.length > 0 ? streams : undefined,
  };
}

function mergeArtist(prev: Artist, next: Artist): Artist {
  return {
    ...prev,
    ...next,
    bio: next.bio || prev.bio,
    art: next.art?.src ? next.art : prev.art,
  };
}

function mergeAlbum(prev: Album, next: Album): Album {
  return {
    ...prev,
    ...next,
    description: next.description || prev.description,
    year: next.year || prev.year,
    art: next.art?.src ? next.art : prev.art,
    loaded: Boolean(prev.loaded || next.loaded),
  };
}

function mergePlaylist(prev: Playlist, next: Playlist): Playlist {
  const prevLoaded = Boolean(prev.loaded || prev.trackIds.length > 0);
  const nextLoaded = Boolean(next.loaded || next.trackIds.length > 0);
  if (prevLoaded && !nextLoaded) {
    return { ...prev, ...next, trackIds: prev.trackIds, loaded: true };
  }
  return {
    ...prev,
    ...next,
    trackIds: next.trackIds.length > 0 ? next.trackIds : prev.trackIds,
    loaded: nextLoaded || prevLoaded,
    category: next.category ?? prev.category,
  };
}

function upsertTrack(track: Track): Track {
  const prev = tracksById[track.id];
  const next = prev ? mergeTrack(prev, track) : track;
  tracksById[track.id] = next;
  if (prev) {
    const idx = TRACKS.findIndex((t) => t.id === track.id);
    if (idx >= 0) TRACKS[idx] = next;
  } else {
    TRACKS.push(next);
  }
  return next;
}

function upsertArtist(artist: Artist): Artist {
  const prev = artistsById[artist.id];
  const next = prev ? mergeArtist(prev, artist) : artist;
  artistsById[artist.id] = next;
  if (prev) {
    const idx = ARTISTS.findIndex((a) => a.id === artist.id);
    if (idx >= 0) ARTISTS[idx] = next;
  } else {
    ARTISTS.push(next);
  }
  return next;
}

function upsertAlbum(album: Album): Album {
  const prev = albumsById[album.id];
  const next = prev ? mergeAlbum(prev, album) : album;
  albumsById[album.id] = next;
  if (prev) {
    const idx = ALBUMS.findIndex((a) => a.id === album.id);
    if (idx >= 0) ALBUMS[idx] = next;
  } else {
    ALBUMS.push(next);
  }
  return next;
}

function upsertPlaylist(playlist: Playlist): Playlist {
  const prev = playlistsById[playlist.id];
  const next = prev ? mergePlaylist(prev, playlist) : playlist;
  playlistsById[playlist.id] = next;
  if (prev) {
    const idx = PLAYLISTS.findIndex((p) => p.id === playlist.id);
    if (idx >= 0) PLAYLISTS[idx] = next;
  } else {
    PLAYLISTS.push(next);
  }
  return next;
}

export function registerTracks(tracks: Track[]): void {
  if (tracks.length === 0) return;
  for (const track of tracks) if (track?.id) upsertTrack(track);
  bump();
}

export function registerArtists(artists: Artist[]): void {
  if (artists.length === 0) return;
  for (const artist of artists) if (artist?.id) upsertArtist(artist);
  bump();
}

export function registerAlbums(albums: Album[]): void {
  if (albums.length === 0) return;
  for (const album of albums) if (album?.id) upsertAlbum(album);
  bump();
}

export function registerPlaylists(playlists: Playlist[]): void {
  if (playlists.length === 0) return;
  for (const playlist of playlists) if (playlist?.id) upsertPlaylist(playlist);
  bump();
}

/** Convenience batch used by the API layer so one response triggers one update. */
export function registerBundle(bundle: {
  tracks?: Track[];
  artists?: Artist[];
  albums?: Album[];
  playlists?: Playlist[];
}): void {
  const { tracks = [], artists = [], albums = [], playlists = [] } = bundle;
  if (tracks.length + artists.length + albums.length + playlists.length === 0) return;
  for (const track of tracks) if (track?.id) upsertTrack(track);
  for (const artist of artists) if (artist?.id) upsertArtist(artist);
  for (const album of albums) if (album?.id) upsertAlbum(album);
  for (const playlist of playlists) if (playlist?.id) upsertPlaylist(playlist);
  bump();
}

/* ----------------------------- helpers ----------------------------- */

export function getAlbumTrackIds(albumId: string): string[] {
  return TRACKS.filter((t) => t.albumId === albumId)
    .sort((a, b) => a.trackNo - b.trackNo)
    .map((t) => t.id);
}

export function getArtistTrackIds(artistId: string): string[] {
  return TRACKS.filter((t) => t.artistId === artistId || t.artistIds?.includes(artistId))
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .map((t) => t.id);
}

export function getArtistAlbums(artistId: string): Album[] {
  return ALBUMS.filter((a) => a.artistId === artistId);
}

export function getTracks(ids: string[]): Track[] {
  return ids.map((id) => tracksById[id]).filter((t): t is Track => Boolean(t));
}

export function totalDuration(ids: string[]): number {
  return getTracks(ids).reduce((sum, t) => sum + (Number.isFinite(t.duration) ? t.duration : 0), 0);
}

export function formatTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatTotal(seconds: number): string {
  const minutes = Math.round((Number.isFinite(seconds) ? seconds : 0) / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

export function formatCount(value: number | string | undefined): string {
  const n = typeof value === 'string' ? Number(value.replace(/,/g, '')) : value ?? 0;
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

function hashString(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Deterministic local SVG art for any id; real image URL becomes the visible layer. */
export function artForId(seed: string, src?: string): Art {
  const h = hashString(seed || 'midnight-villain');
  const kind = ART_KINDS[h % ART_KINDS.length];
  const palette = (h >>> 7) % 8;
  return src ? { kind, palette, src } : { kind, palette };
}

export function artForTrack(track: Track, fallbackIndex = 0): Art {
  const album = albumsById[track.albumId];
  if (track.artwork) {
    return album?.art.src === track.artwork ? album.art : artForId(`track:${track.id}`, track.artwork);
  }
  if (album) return album.art;
  const base = artForId(`track:${track.id}`);
  return { ...base, palette: (base.palette + fallbackIndex) % 8 };
}

/** Artwork used for a freshly created playlist, cycling through local palettes. */
export function artForNewPlaylist(index: number): Art {
  const kinds: ArtKind[] = ['prism', 'orbit', 'rings', 'grid', 'waves', 'bloom', 'eclipse', 'monolith'];
  return { kind: kinds[index % kinds.length], palette: (index + 7) % 8 };
}
