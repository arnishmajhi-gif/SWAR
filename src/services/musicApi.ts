import {
  ALBUMS,
  TRACKS,
  albumsById,
  artForId,
  artistsById,
  getArtistTrackIds,
  playlistsById,
  registerBundle,
  tracksById,
} from '../data/catalog';
import { scrubBrandName, scrubBrandTags, scrubBrandText } from '../utils/branding';
import { getOfflineAudioUrl } from './offlineStorage';
import type {
  Album,
  Art,
  Artist,
  Playlist,
  SearchSource,
  SourceKind,
  StreamSource,
  Track,
} from '../types';

/* ------------------------------------------------------------------ */
/*  Live music API — JioSaavn + YouTube (Invidious/Piped) + Audius +   */
/*  Internet Archive + local files. Every helper registers the         */
/*  entities it returns into the reactive catalog registry.            */
/* ------------------------------------------------------------------ */

export type { SearchSource };

export interface Bundle {
  tracks?: Track[];
  artists?: Artist[];
  albums?: Album[];
  playlists?: Playlist[];
}

/* ----------------------------- text helpers ----------------------------- */

export function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'unknown';
}

function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num: string) => String.fromCharCode(Number(num)));
}

function stripHtml(text: string): string {
  return text.replace(/<[^>]*>/g, ' ');
}

/** Decodes entities, strips markup and collapses whitespace. */
function cleanText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return decodeEntities(stripHtml(value)).replace(/\s+/g, ' ').trim();
}

function firstText(value: unknown): string {
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = firstText(item);
      if (text) return text;
    }
    return '';
  }
  if (value && typeof value === 'object') {
    const obj = value as { name?: unknown; text?: unknown; title?: unknown };
    return cleanText(obj.name ?? obj.text ?? obj.title ?? '');
  }
  return cleanText(value);
}

/** Parses "315", 315 or "5:07" / "1:02:03" into seconds. */
export function parseDuration(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  if (typeof value !== 'string') return 0;
  const text = value.trim();
  if (!text) return 0;
  if (/^\d+(\.\d+)?$/.test(text)) return Math.max(0, Math.round(Number(text)));
  const parts = text.split(':').map((p) => Number(p));
  if (parts.some((p) => !Number.isFinite(p))) return 0;
  let seconds = 0;
  for (const part of parts) seconds = seconds * 60 + part;
  return Math.max(0, Math.round(seconds));
}

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function dedupeStreams(streams: StreamSource[]): StreamSource[] {
  const seen = new Set<string>();
  const out: StreamSource[] = [];
  for (const stream of streams) {
    if (!stream || typeof stream.url !== 'string' || !/^https?:\/\//i.test(stream.url)) continue;
    if (seen.has(stream.url)) continue;
    seen.add(stream.url);
    out.push(stream);
  }
  return out;
}

function uniqTracks(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const t of tracks) {
    if (!t || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

/* ----------------------------- cache layer ----------------------------- */

const CACHE_PREFIX = 'mv-api-v4:';
const CACHE_LIMIT = 420_000;
const memCache = new Map<string, { exp: number; val: unknown }>();
const inflight = new Map<string, Promise<unknown>>();

function readDisk<T>(key: string): { exp: number; val: T } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { exp?: number; val?: T };
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
      window.localStorage.removeItem(CACHE_PREFIX + key);
      return null;
    }
    return { exp: parsed.exp, val: parsed.val as T };
  } catch {
    return null;
  }
}

function writeDisk(key: string, exp: number, val: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    const json = JSON.stringify({ exp, val });
    if (json.length > CACHE_LIMIT) return;
    window.localStorage.setItem(CACHE_PREFIX + key, json);
  } catch {
    /* storage full or unavailable */
  }
}

function dropCache(key: string): void {
  memCache.delete(key);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CACHE_PREFIX + key);
  } catch {
    /* ignore */
  }
}

interface CacheOptions<T> {
  /** Persist to localStorage as well as memory (default true). */
  persist?: boolean;
  /** Called whenever a cached value is served instead of freshly loaded. */
  onHit?: (val: T) => void;
}

async function cached<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
  options: CacheOptions<T> = {},
): Promise<T> {
  const now = Date.now();
  const mem = memCache.get(key);
  if (mem) {
    if (mem.exp > now) {
      options.onHit?.(mem.val as T);
      return mem.val as T;
    }
    memCache.delete(key);
  }
  if (options.persist !== false) {
    const disk = readDisk<T>(key);
    if (disk) {
      memCache.set(key, disk);
      options.onHit?.(disk.val);
      return disk.val;
    }
  }
  const pending = inflight.get(key) as Promise<T> | undefined;
  if (pending) return pending;
  const task = loader()
    .then((val) => {
      const exp = Date.now() + ttlMs;
      memCache.set(key, { exp, val });
      if (options.persist !== false) writeDisk(key, exp, val);
      return val;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, task);
  return task;
}

async function fetchJson<T = any>(url: string, timeoutMs = 10_000): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

/* ----------------------------- image helpers ----------------------------- */

function imageScore(quality: string): number {
  const match = /(\d+)\s*x\s*(\d+)/i.exec(quality);
  if (match) return Number(match[1]) * Number(match[2]);
  const width = /(\d{3,4})/.exec(quality);
  return width ? Number(width[1]) : 0;
}

/** JioSaavn placeholder art (generic mic/disc) is treated as missing so initials render instead. */
function isPlaceholderImage(url: string): boolean {
  return /(?:artist|song|album|playlist|label|cover|default)[-_]default|default[-_](?:music|artist|song|album|image|art|cover)|no[-_]?image|placeholder/i.test(
    url,
  );
}

/** Picks the largest real artwork URL out of Saavn/Audius image shapes. */
function normalizeImage(image: unknown): string | undefined {
  if (!image) return undefined;
  if (typeof image === 'string') return image && !isPlaceholderImage(image) ? image : undefined;
  if (Array.isArray(image)) {
    let best: { url: string; score: number } | undefined;
    for (const item of image) {
      if (!item) continue;
      if (typeof item === 'string') {
        if (isPlaceholderImage(item)) continue;
        if (!best) best = { url: item, score: 0 };
        continue;
      }
      if (typeof item !== 'object') continue;
      const obj = item as { link?: unknown; url?: unknown; quality?: unknown };
      const url = typeof obj.link === 'string' ? obj.link : typeof obj.url === 'string' ? obj.url : '';
      if (!url || isPlaceholderImage(url)) continue;
      let score = imageScore(String(obj.quality ?? ''));
      if (!score) score = imageScore(url);
      if (!best || score > best.score) best = { url, score };
    }
    return best?.url;
  }
  if (typeof image === 'object') {
    const obj = image as { link?: unknown; url?: unknown };
    const url = obj.link ?? obj.url;
    return typeof url === 'string' && url && !isPlaceholderImage(url) ? url : undefined;
  }
  return undefined;
}

/* ----------------------------- JioSaavn mirror layer ----------------------------- */

const SAAVN_MIRRORS = [
  // Working mirror first so normal requests succeed without failover latency.
  'https://saavn.sumit.co/api',
  // Kept only as a last-resort fallback; this deployment currently returns 402.
  'https://jiosaavn-api-privatecvc2.vercel.app',
];

/** GETs one JioSaavn API path from a specific mirror and unwraps `data`. */
async function saavnGetFrom(base: string, path: string, timeoutMs = 9_000): Promise<any> {
  const json = await fetchJson<any>(base + path, timeoutMs);
  const ok = Boolean(json) && (json.status === 'SUCCESS' || json.success === true || json.data !== undefined);
  if (!ok || json.error) throw new Error(typeof json?.message === 'string' ? json.message : 'Bad envelope');
  return json.data ?? json;
}

/**
 * GETs a JioSaavn API path with automatic mirror failover. Returns the
 * unwrapped `data` payload from whichever mirror answered first.
 */
async function saavnGet(path: string, timeoutMs = 9_000): Promise<any> {
  let lastError: unknown = new Error('Music catalog unavailable');
  for (const base of SAAVN_MIRRORS) {
    try {
      return await saavnGetFrom(base, path, timeoutMs);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Music catalog unavailable');
}

function saavnResults(payload: any): any[] {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  for (const key of ['results', 'songs', 'playlists', 'albums', 'artists']) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  return [];
}

function saavnObject(payload: any): any | null {
  if (!payload) return null;
  if (Array.isArray(payload)) return saavnObject(payload[0] ?? null);
  if (typeof payload === 'object') {
    // A playlist/album entity has its own `id` and `name` and may legitimately
    // carry a `songs` array — never unwrap that into its first song.
    if (payload.id || payload.name) return payload;
    for (const key of ['results', 'songs', 'playlists', 'albums', 'artists']) {
      if (Array.isArray(payload[key])) return saavnObject(payload[key][0] ?? null);
    }
    return payload;
  }
  return null;
}

interface SaavnArtistRef {
  id: string;
  name: string;
  image?: string;
  role: string;
}

function splitCsv(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function saavnArtistRefs(raw: any): { primary: SaavnArtistRef[]; featured: SaavnArtistRef[] } {
  const fromObjects = (list: unknown, role: string): SaavnArtistRef[] => {
    if (!Array.isArray(list)) return [];
    const out: SaavnArtistRef[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const name = cleanText((item as any).name);
      if (!name) continue;
      out.push({
        id: String((item as any).id ?? '').trim(),
        name,
        image: normalizeImage((item as any).image),
        role,
      });
    }
    return out;
  };

  const primary: SaavnArtistRef[] = [];
  const featured: SaavnArtistRef[] = [];

  const primaryObj = fromObjects(raw?.artists?.primary, 'primary');
  const featuredObj = fromObjects(raw?.artists?.featured, 'featured');
  if (primaryObj.length > 0) primary.push(...primaryObj);
  else {
    const names = splitCsv(raw?.primaryArtists);
    const ids = splitCsv(raw?.primaryArtistsId);
    names.forEach((name, i) => {
      const clean = cleanText(name);
      if (clean) primary.push({ id: ids[i] ?? '', name: clean, role: 'primary' });
    });
  }
  if (featuredObj.length > 0) featured.push(...featuredObj);
  else {
    const names = splitCsv(raw?.featuredArtists);
    const ids = splitCsv(raw?.featuredArtistsId);
    names.forEach((name, i) => {
      const clean = cleanText(name);
      if (clean) featured.push({ id: ids[i] ?? '', name: clean, role: 'featured' });
    });
  }
  return { primary, featured };
}

function saavnArtistId(ref: { id?: string; name: string }): string {
  const rawId = (ref.id ?? '').trim();
  if (rawId && /^[A-Za-z0-9_-]+$/.test(rawId)) return rawId;
  return `saavn-artist-${slugify(ref.name || 'unknown')}`;
}

function makeArtist(ref: SaavnArtistRef, source: SourceKind, extra: Partial<Artist> = {}): Artist {
  const id = saavnArtistId(ref);
  return {
    id,
    name: ref.name,
    art: artForId(`artist:${id}`, ref.image),
    bio: '',
    listeners: '',
    tags: [],
    source,
    sourceId: ref.id || id,
    ...extra,
  };
}

function saavnStreams(raw: any): StreamSource[] {
  const list = Array.isArray(raw?.downloadUrl)
    ? raw.downloadUrl
    : Array.isArray(raw?.downloadUrls)
      ? raw.downloadUrls
      : Array.isArray(raw?.download_url)
        ? raw.download_url
        : [];
  const streams: StreamSource[] = [];
  for (const item of list) {
    if (!item) continue;
    const url = typeof item === 'string' ? item : String(item.link ?? item.url ?? '');
    if (!/^https?:\/\//i.test(url)) continue;
    const quality = typeof item === 'object' ? String(item.quality ?? item.bitrate ?? '').trim() : '';
    streams.push(quality ? { url, quality } : { url });
  }
  const bitrate = (label?: string) => {
    const match = /(\d+)\s*kbps/i.exec(label ?? '');
    return match ? Number(match[1]) : 0;
  };
  streams.sort((a, b) => bitrate(b.quality) - bitrate(a.quality));
  return dedupeStreams(streams);
}

/* ----------------------------- JioSaavn mappers ----------------------------- */

interface MappedSong {
  track: Track;
  artists: Artist[];
  album: Album;
}

function mapSaavnSong(raw: any, options: { trackNo?: number; albumRaw?: any; overrideArtist?: { id: string; name: string } } = {}): MappedSong | null {
  if (!raw || typeof raw !== 'object') return null;
  const rawId = String(raw.id ?? '').trim();
  const title = cleanText(raw.name ?? raw.title ?? '');
  if (!title) return null;

  const artwork = normalizeImage(raw.image);
  const refs = saavnArtistRefs(raw);
  const primary = refs.primary.length > 0 ? refs.primary : [{ id: '', name: 'Various Artists', role: 'primary' }];
  const allRefs = [...primary, ...refs.featured];

  const albumRaw = options.albumRaw ?? (raw.album && typeof raw.album === 'object' ? raw.album : {});
  const albumName = cleanText(albumRaw.name ?? (typeof raw.album === 'string' ? raw.album : '') ?? raw.albumName ?? '') || title;

  let primaryArtistId = saavnArtistId(primary[0]);
  let primaryArtistName = primary[0].name;
  if (options.overrideArtist) {
    primaryArtistId = options.overrideArtist.id;
    primaryArtistName = options.overrideArtist.name;
  }

  const albumSourceId = String(albumRaw.id ?? raw.albumId ?? '').trim();
  let albumId = albumSourceId && /^[A-Za-z0-9_-]+$/.test(albumSourceId) ? albumSourceId : `saavn-album-${slugify(albumName)}`;
  // Keep synthetic album ids tied to the (possibly overridden) primary artist so they never collide.
  if (!albumSourceId && options.overrideArtist) albumId = `saavn-album-${slugify(`${primaryArtistName} ${albumName}`)}`;

  let trackId = rawId && /^[A-Za-z0-9_-]+$/.test(rawId) ? rawId : `saavn-${slugify(`${title} ${primaryArtistName}`)}`;

  const artists: Artist[] = allRefs.map((ref) => makeArtist(ref, 'jiosaavn'));
  if (options.overrideArtist) {
    artists.push({ id: primaryArtistId, name: primaryArtistName, art: artForId(`artist:${primaryArtistId}`), bio: '', listeners: '', tags: [], source: 'jiosaavn', sourceId: primaryArtistId });
  }

  // If the same synthetic song id is requested under an override, disambiguate.
  if (options.overrideArtist && tracksById[trackId] && tracksById[trackId].artistId !== primaryArtistId) {
    trackId = `saavn-${slugify(`${title} ${primaryArtistName}`)}`;
  }

  const albumArt = artForId(`album:${albumId}`, normalizeImage(albumRaw.image) ?? artwork);
  const album: Album = {
    id: albumId,
    title: albumName,
    artistId: primaryArtistId,
    artist: primaryArtistName,
    year: Math.round(num(raw.year ?? albumRaw.year)),
    art: albumArt,
    description: '',
    tags: [String(raw.language ?? '').toLowerCase()].filter(Boolean),
    source: 'jiosaavn',
    sourceId: albumSourceId || albumId,
    sourceUrl: typeof albumRaw.url === 'string' ? albumRaw.url : undefined,
    loaded: false,
  };

  const artistIds = Array.from(new Set(allRefs.map((ref) => saavnArtistId(ref))));
  if (options.overrideArtist && !artistIds.includes(primaryArtistId)) artistIds.unshift(primaryArtistId);

  const streams = saavnStreams(raw);
  const language = cleanText(raw.language ?? '').toLowerCase();
  const track: Track = {
    id: trackId,
    title,
    artistId: primaryArtistId,
    artist: primaryArtistName,
    albumId,
    album: albumName,
    duration: parseDuration(raw.duration),
    trackNo: Math.max(1, Math.round(num(options.trackNo ?? raw.trackNumber ?? raw.trackNo ?? 1)) || 1),
    tags: Array.from(new Set([language].filter(Boolean))),
    source: 'jiosaavn',
    sourceId: rawId || trackId,
    artwork,
    streams: streams.length > 0 ? streams : undefined,
    sourceUrl: typeof raw.url === 'string' ? raw.url : undefined,
    language: language || undefined,
    year: raw.year !== undefined && raw.year !== null ? String(raw.year) : undefined,
    popularity: num(raw.playCount ?? raw.play_count ?? raw.playcount),
    artistIds,
  };

  return { track, artists, album };
}

function mapSaavnSongs(rawList: any[], albumRaw?: any, overrideArtist?: { id: string; name: string }): Bundle {
  const tracks: Track[] = [];
  const artists: Artist[] = [];
  const albums: Album[] = [];
  rawList.forEach((raw, index) => {
    const mapped = mapSaavnSong(raw, { trackNo: index + 1, albumRaw, overrideArtist });
    if (!mapped) return;
    tracks.push(mapped.track);
    artists.push(...mapped.artists);
    albums.push(mapped.album);
  });
  return { tracks: uniqTracks(tracks), artists, albums };
}

function mapSaavnPlaylist(raw: any, category?: string): Playlist | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id ?? '').trim();
  const title = cleanText(raw.name ?? raw.title ?? '');
  if (!id || !title) return null;
  const image = normalizeImage(raw.image);
  const songs: MappedSong[] = Array.isArray(raw.songs)
    ? raw.songs
        .map((s: any) => mapSaavnSong(s))
        .filter((m: MappedSong | null): m is MappedSong => m !== null)
    : [];
  const trackIds = uniqTracks(songs.map((s: MappedSong) => s.track)).map((t) => t.id);
  const expected = Math.max(0, Math.round(num(raw.songCount ?? raw.song_count ?? 0)));
  const loaded = songs.length > 0;
  const creator =
    cleanText(raw.username ?? raw.creator ?? '') ||
    cleanText([raw.firstname, raw.lastname].filter((p) => typeof p === 'string' && p.trim()).join(' ')) ||
    'Curated';
  const tags = [cleanText(raw.language ?? '').toLowerCase(), category ?? ''].filter(Boolean);
  const rawDescription = scrubBrandText(cleanText(raw.description));
  const playlist: Playlist = {
    id,
    title,
    description:
      rawDescription ||
      (expected > 0 ? `${expected} songs · Curated Playlist` : 'Curated Playlist'),
    art: artForId(`playlist:${id}`, image),
    trackIds,
    tags: Array.from(new Set(tags)),
    creator,
    source: 'jiosaavn',
    sourceId: id,
    sourceUrl: typeof raw.url === 'string' ? raw.url : undefined,
    category,
    loaded,
  };
  // Register inline songs too so the snapshot stays consistent.
  if (songs.length > 0) {
    registerBundle({
      tracks: songs.map((s) => s.track),
      artists: songs.flatMap((s) => s.artists),
      albums: songs.map((s) => s.album),
    });
  }
  return playlist;
}

function mapSaavnAlbum(raw: any): { album: Album; artist?: Artist } | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id ?? '').trim();
  const title = cleanText(raw.name ?? raw.title ?? '');
  if (!id || !title) return null;
  const image = normalizeImage(raw.image);
  const refs = saavnArtistRefs(raw);
  // Album payloads use `artists` as an object or array; fall back to primaryArtists strings.
  let primary = refs.primary;
  if (primary.length === 0 && Array.isArray(raw.artists) && raw.artists.length > 0) {
    primary = raw.artists
      .filter((a: any) => a && typeof a === 'object' && cleanText(a.name))
      .map((a: any) => ({ id: String(a.id ?? ''), name: cleanText(a.name), image: normalizeImage(a.image), role: 'primary' }));
  }
  if (primary.length === 0) primary = [{ id: '', name: 'Various Artists', role: 'primary' }];
  const artistId = saavnArtistId(primary[0]);
  const artistName = primary[0].name;
  const art = artForId(`album:${id}`, image);
  const tags = [cleanText(raw.language ?? '').toLowerCase()].filter(Boolean);
  const album: Album = {
    id,
    title,
    artistId,
    artist: artistName,
    year: Math.round(num(raw.year)),
    art,
    description:
      scrubBrandText(cleanText(raw.description)) ||
      (Array.isArray(raw.songs) && raw.songs.length > 0
        ? `${raw.songs.length} songs · Album`
        : 'Album'),
    tags: Array.from(new Set(tags)),
    source: 'jiosaavn',
    sourceId: id,
    sourceUrl: typeof raw.url === 'string' ? raw.url : undefined,
    loaded: Array.isArray(raw.songs) && raw.songs.length > 0,
  };
  const artist: Artist = {
    id: artistId,
    name: artistName,
    art: artForId(`artist:${artistId}`, primary[0].image),
    bio: '',
    listeners: '',
    tags: [],
    source: 'jiosaavn',
    sourceId: primary[0].id || artistId,
  };
  return { album, artist };
}

function mapSaavnArtist(raw: any): Artist | null {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanText(raw.name ?? raw.title ?? '');
  if (!name) return null;
  const rawId = String(raw.id ?? '').trim();
  const id = rawId && /^[A-Za-z0-9_-]+$/.test(rawId) ? rawId : `saavn-artist-${slugify(name)}`;
  const image = normalizeImage(raw.image);
  const bioSource = raw.bio ?? raw.description ?? '';
  const bio = Array.isArray(bioSource)
    ? bioSource.map((b: any) => cleanText(typeof b === 'string' ? b : b?.text ?? '')).filter(Boolean).join(' ')
    : cleanText(bioSource);
  const followers = num(raw.followerCount ?? raw.fanCount ?? raw.followers);
  const tags = [
    ...(Array.isArray(raw.availableLanguages) ? raw.availableLanguages : splitCsv(raw.availableLanguages)).map((l: any) => cleanText(String(l)).toLowerCase()),
    cleanText(raw.dominantLanguage ?? '').toLowerCase(),
  ].filter((tag) => tag && !/saavn/i.test(tag));
  const artist: Artist = {
    id,
    name,
    art: artForId(`artist:${id}`, image),
    bio: scrubBrandText(bio).slice(0, 900),
    listeners: followers > 0 ? `${followers.toLocaleString('en-IN')} followers` : '',
    tags: Array.from(new Set(tags)),
    source: 'jiosaavn',
    sourceId: rawId || id,
    sourceUrl: typeof raw.url === 'string' ? raw.url : undefined,
  };
  return artist;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Rebuilds minimal album/artist shells for cached tracks whose entities may be missing. */
function ensureTrackBundle(tracks: Track[]): Bundle {
  const artists: Artist[] = [];
  const albums: Album[] = [];
  for (const track of tracks) {
    if (!track) continue;
    if (!artistsById[track.artistId]) {
      artists.push({
        id: track.artistId,
        name: track.artist,
        art: artForId(`artist:${track.artistId}`),
        bio: '',
        listeners: '',
        tags: [],
        source: track.source,
        sourceId: track.artistId,
      });
    }
    if (!albumsById[track.albumId]) {
      albums.push({
        id: track.albumId,
        title: track.album,
        artistId: track.artistId,
        artist: track.artist,
        year: Math.round(num(track.year)),
        art: artForId(`album:${track.albumId}`, track.artwork),
        description: '',
        tags: [],
        source: track.source,
        sourceId: track.albumId,
        loaded: false,
      });
    }
  }
  const bundle: Bundle = { tracks };
  if (artists.length > 0) bundle.artists = artists;
  if (albums.length > 0) bundle.albums = albums;
  return bundle;
}

/** Adds shell artists for cached albums whose artist entity is missing. */
function withAlbumArtists(albums: Album[]): Bundle {
  const artists: Artist[] = [];
  for (const album of albums) {
    if (!artistsById[album.artistId]) {
      artists.push({
        id: album.artistId,
        name: album.artist,
        art: artForId(`artist:${album.artistId}`),
        bio: '',
        listeners: '',
        tags: [],
        source: album.source,
        sourceId: album.artistId,
      });
    }
  }
  return artists.length > 0 ? { albums, artists } : { albums };
}

/* ----------------------------- JioSaavn search ----------------------------- */

async function rawSaavnSearchSongs(query: string, limit: number, overrideArtist?: { id: string; name: string }): Promise<Bundle> {
  const data = await saavnGet(`/search/songs?query=${encodeURIComponent(query)}&limit=${limit}`);
  const mapped = mapSaavnSongs(saavnResults(data), undefined, overrideArtist);
  registerBundle(mapped);
  return mapped;
}

export async function searchSaavnSongs(query: string, limit = 24): Promise<Track[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    return await cached<Track[]>(
      `saavn:songs:${q.toLowerCase()}:${limit}`,
      Math.round(10 * MINUTE),
      async () => (await rawSaavnSearchSongs(q, limit)).tracks ?? [],
      { onHit: (tracks) => registerBundle(ensureTrackBundle(tracks)) },
    );
  } catch {
    return [];
  }
}

export async function searchSaavnPlaylists(query: string, limit = 12, category?: string): Promise<Playlist[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    return await cached<Playlist[]>(
      `saavn:playlists:${q.toLowerCase()}:${limit}:${category ?? ''}`,
      Math.round(10 * MINUTE),
      async () => {
        const data = await saavnGet(`/search/playlists?query=${encodeURIComponent(q)}&limit=${limit}`);
        const playlists: Playlist[] = [];
        for (const raw of saavnResults(data)) {
          const mapped = mapSaavnPlaylist(raw, category);
          if (mapped) playlists.push(mapped);
        }
        registerBundle({ playlists });
        return playlists;
      },
      { onHit: (playlists) => registerBundle({ playlists }) },
    );
  } catch {
    return [];
  }
}

export async function searchSaavnArtists(query: string, limit = 8): Promise<Artist[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    return await cached<Artist[]>(
      `saavn:artists:${q.toLowerCase()}:${limit}`,
      Math.round(10 * MINUTE),
      async () => {
        const data = await saavnGet(`/search/artists?query=${encodeURIComponent(q)}&limit=${limit}`);
        const artists: Artist[] = [];
        for (const raw of saavnResults(data)) {
          const mapped = mapSaavnArtist(raw);
          if (mapped) artists.push(mapped);
        }
        registerBundle({ artists });
        return artists;
      },
      { onHit: (artists) => registerBundle({ artists }) },
    );
  } catch {
    return [];
  }
}

export async function searchSaavnAlbums(query: string, limit = 8): Promise<Album[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    return await cached<Album[]>(
      `saavn:albums:${q.toLowerCase()}:${limit}`,
      Math.round(10 * MINUTE),
      async () => {
        const data = await saavnGet(`/search/albums?query=${encodeURIComponent(q)}&limit=${limit}`);
        const albums: Album[] = [];
        const artists: Artist[] = [];
        for (const raw of saavnResults(data)) {
          const mapped = mapSaavnAlbum(raw);
          if (!mapped) continue;
          albums.push(mapped.album);
          if (mapped.artist) artists.push(mapped.artist);
        }
        registerBundle({ albums, artists });
        return albums;
      },
      { onHit: (albums) => registerBundle(withAlbumArtists(albums)) },
    );
  } catch {
    return [];
  }
}

/* ----------------------------- JioSaavn details ----------------------------- */

interface CachedPlaylist {
  playlist: Playlist;
  tracks: Track[];
}

/**
 * JioSaavn detail limits. A single request can return up to 100 tracks when
 * `limit` is honored, but detail endpoints may cap each response at 10 tracks;
 * in that case pages 1–6 (10 per page) supply up to 60 tracks.
 */
const SAAVN_PLAYLIST_TRACK_LIMIT = 100;
const SAAVN_ALBUM_TRACK_LIMIT = 100;
const SAAVN_ARTIST_TRACK_LIMIT = 60;
const SAAVN_DETAIL_PAGE_LIMIT = 10;
const SAAVN_DETAIL_MAX_PAGE = 6;
const SAAVN_ARTIST_EXTRA_PAGE_MAX = 12;

function saavnSongKey(raw: any): string {
  const id = String(raw?.id ?? '').trim();
  if (id) return `id:${id}`;
  const url = String(raw?.url ?? raw?.perma_url ?? '').trim();
  if (url) return `url:${url}`;
  const title = cleanText(raw?.name ?? raw?.title ?? '');
  const artist = cleanText(raw?.primaryArtists ?? raw?.primary_artists ?? raw?.artist ?? '');
  return title ? `title:${title.toLowerCase()}|${artist.toLowerCase()}` : '';
}

/** Merges raw song pages in order, dropping duplicates and overflow past `limit`. */
function mergeSaavnSongPages(sources: any[][], limit: number): any[] {
  const merged: any[] = [];
  const seen = new Set<string>();
  for (const list of sources) {
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const key = saavnSongKey(raw);
      if (key) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      merged.push(raw);
      if (merged.length >= limit) return merged;
    }
  }
  return merged;
}

/** Fetches detail pages 1–6 in parallel so a 10-track page cap never truncates. */
async function fetchSaavnSongPages(
  base: string,
  pathForPage: (page: number) => string,
  maxPage = SAAVN_DETAIL_MAX_PAGE,
): Promise<any[][]> {
  const pages = await Promise.all(
    Array.from({ length: maxPage }, (_, index) =>
      saavnGetFrom(base, pathForPage(index + 1)).catch(() => null),
    ),
  );
  return pages.map((payload) => saavnResults(payload));
}

function validPlaylistTracks(playlist: Playlist): Track[] {
  return (playlist.trackIds ?? [])
    .map((trackId) => tracksById[trackId])
    .filter((track): track is Track => Boolean(track));
}

/**
 * Direct lookup of a JioSaavn playlist on every mirror. A mirror only counts
 * when it returns a mapped playlist that actually carries playable songs.
 */
async function fetchSaavnPlaylist(id: string): Promise<CachedPlaylist> {
  let lastError: unknown = new Error('Playlist not found');
  const encoded = encodeURIComponent(id);
  const paths = [
    `/playlists?id=${encoded}&limit=${SAAVN_PLAYLIST_TRACK_LIMIT}`,
    `/playlists?id=${encoded}`,
    `/playlists/${encoded}`,
  ];
  for (const base of SAAVN_MIRRORS) {
    for (const path of paths) {
      try {
        const data = await saavnGetFrom(base, path);
        const raw = saavnObject(data);
        if (!raw) {
          lastError = new Error('Playlist not found');
          continue;
        }
        const initialSongs = Array.isArray(raw.songs) ? raw.songs : [];
        const expected = Math.max(0, Math.round(num(raw.songCount ?? raw.song_count ?? 0)));
        let rawSongs = initialSongs;
        // Fetch pages 1–6 in parallel whenever the playlist can extend past a
        // single 10-track page (including responses whose songCount was capped).
        if (expected > 10 || initialSongs.length >= 10) {
          const pageSongs = await fetchSaavnSongPages(
            base,
            (page) => `/playlists?id=${encoded}&page=${page}&limit=${SAAVN_DETAIL_PAGE_LIMIT}`,
          );
          rawSongs = mergeSaavnSongPages(
            [initialSongs, ...pageSongs],
            SAAVN_PLAYLIST_TRACK_LIMIT,
          );
        }
        const mergedRaw = {
          ...raw,
          songs: rawSongs,
          songCount: Math.max(expected, rawSongs.length),
        };
        const mapped = mapSaavnPlaylist(mergedRaw);
        if (!mapped) {
          lastError = new Error('Playlist not found');
          continue;
        }
        if (mapped.trackIds.length === 0) {
          lastError = new Error('Playlist returned no songs');
          continue;
        }
        const playlist: Playlist = { ...mapped, loaded: true };
        const tracks = validPlaylistTracks(playlist);
        if (tracks.length === 0) {
          lastError = new Error('Playlist tracks unavailable');
          continue;
        }
        registerBundle({ ...ensureTrackBundle(tracks), playlists: [playlist] });
        return { playlist, tracks };
      } catch (err) {
        lastError = err;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Playlist not found');
}

async function loadSaavnPlaylist(id: string): Promise<Playlist> {
  const { playlist } = await cached<CachedPlaylist>(
    `saavn:playlist:${id}`,
    Math.round(30 * MINUTE),
    async () => {
      try {
        return await fetchSaavnPlaylist(id);
      } catch (directError) {
        // Direct id lookup failed everywhere — search by the title we already
        // know from Home/Search and adopt the closest match under the
        // requested id so navigation, recents and playback stay consistent.
        const shell = playlistsById[id];
        const title = cleanText(shell?.title ?? '');
        if (!title) throw directError;
        const candidates = (await searchSaavnPlaylists(title, 16).catch(() => [])).filter(
          (candidate) => candidate.id !== id,
        );
        const wanted = artistKey(title);
        const ordered = [
          ...candidates.filter((candidate) => artistKey(candidate.title) === wanted),
          ...candidates.filter((candidate) => artistKey(candidate.title).includes(wanted)),
          ...candidates,
        ].filter((candidate, index, list) => list.findIndex((c) => c.id === candidate.id) === index);
        let tracks: Track[] = [];
        let match: Playlist | undefined;
        for (const candidate of ordered.slice(0, 3)) {
          try {
            const fetched = await fetchSaavnPlaylist(candidate.id);
            if (fetched.tracks.length > 0) {
              match = candidate;
              tracks = fetched.tracks;
              break;
            }
          } catch {
            /* try the next title match */
          }
        }
        if (!match || tracks.length === 0) throw directError;
        const adopted: Playlist = {
          ...match,
          id,
          title: shell?.title || match.title,
          description: match.description || shell?.description || `Playlist · ${match.creator}`,
          art: match.art?.src ? match.art : shell?.art ?? match.art,
          trackIds: tracks.map((track) => track.id),
          category: match.category ?? shell?.category,
          loaded: true,
        };
        registerBundle({ ...ensureTrackBundle(tracks), playlists: [adopted] });
        return { playlist: adopted, tracks };
      }
    },
    {
      onHit: (val) =>
        registerBundle({ ...ensureTrackBundle(val.tracks), playlists: [{ ...val.playlist, loaded: true }] }),
    },
  );
  return playlistsById[playlist.id] ?? playlist;
}

/**
 * Direct lookup of a JioSaavn album on every mirror. A mirror only counts
 * when it returns a mapped album with at least one playable song.
 */
async function fetchSaavnAlbum(id: string): Promise<{ album: Album; tracks: Track[] }> {
  let lastError: unknown = new Error('Album not found');
  const encoded = encodeURIComponent(id);
  const paths = [
    `/albums?id=${encoded}&limit=${SAAVN_ALBUM_TRACK_LIMIT}`,
    `/albums?id=${encoded}`,
    `/albums/${encoded}`,
  ];
  for (const base of SAAVN_MIRRORS) {
    for (const path of paths) {
      try {
        const data = await saavnGetFrom(base, path);
        const obj = saavnObject(data);
        if (!obj) {
          lastError = new Error('Album not found');
          continue;
        }
        const initialSongs = Array.isArray(obj.songs) ? obj.songs : [];
        const expected = Math.max(0, Math.round(num(obj.songCount ?? obj.song_count ?? 0)));
        let rawSongs = initialSongs;
        // Albums with more than one page are fetched in parallel across pages
        // 1–6; mirrors that ignore `page` simply repeat the same list and are
        // deduplicated back to the original order.
        if (expected > 10 || initialSongs.length >= 10) {
          const pageSongs = await fetchSaavnSongPages(
            base,
            (page) => `/albums?id=${encoded}&page=${page}&limit=${SAAVN_DETAIL_PAGE_LIMIT}`,
          );
          rawSongs = mergeSaavnSongPages([initialSongs, ...pageSongs], SAAVN_ALBUM_TRACK_LIMIT);
        }
        const mergedObj = {
          ...obj,
          songs: rawSongs,
          songCount: Math.max(expected, rawSongs.length),
        };
        const mappedAlbum = mapSaavnAlbum(mergedObj);
        if (!mappedAlbum) {
          lastError = new Error('Album not found');
          continue;
        }
        const songs = mapSaavnSongs(rawSongs, mergedObj);
        const album: Album = {
          ...mappedAlbum.album,
          title: mappedAlbum.album.title || cleanText(mergedObj?.name),
          artist: mappedAlbum.album.artist || mappedAlbum.artist?.name || 'Various Artists',
          loaded: true,
        };
        const tracks = (songs.tracks ?? []).map((track, index) => ({
          ...track,
          trackNo: track.trackNo || index + 1,
          albumId: album.id,
          album: album.title,
        }));
        if (tracks.length === 0) {
          lastError = new Error('Album returned no songs');
          continue;
        }
        const artists = [mappedAlbum.artist, ...(songs.artists ?? [])].filter((a): a is Artist => Boolean(a));
        const albums = [album, ...(songs.albums ?? [])].filter((a): a is Album => Boolean(a));
        registerBundle({ tracks, artists, albums });
        return { album, tracks };
      } catch (err) {
        lastError = err;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Album not found');
}

async function loadSaavnAlbum(id: string): Promise<{ album: Album; tracks: Track[] }> {
  const value = await cached<{ album: Album; tracks: Track[] }>(
    `saavn:album:${id}`,
    Math.round(30 * MINUTE),
    async () => {
      try {
        return await fetchSaavnAlbum(id);
      } catch (directError) {
        // The id may have rotated between mirrors — search by the title we
        // already registered and adopt the best playable release.
        const shell = albumsById[id];
        const title = cleanText(shell?.title ?? '');
        if (!title) throw directError;
        const candidates = await searchSaavnAlbums(title, 12).catch(() => []);
        const wanted = artistKey(title);
        const ordered = [
          ...candidates.filter((candidate) => candidate.id !== id && artistKey(candidate.title) === wanted),
          ...candidates.filter((candidate) => candidate.id !== id && artistKey(candidate.title).includes(wanted)),
          ...candidates.filter((candidate) => candidate.id !== id),
        ].filter((candidate, index, list) => list.findIndex((c) => c.id === candidate.id) === index);
        let fetched: { album: Album; tracks: Track[] } | null = null;
        for (const candidate of ordered.slice(0, 3)) {
          try {
            fetched = await fetchSaavnAlbum(candidate.id);
            break;
          } catch {
            /* try the next title match */
          }
        }
        if (!fetched || fetched.tracks.length === 0) throw directError;
        const album: Album = {
          ...fetched.album,
          id,
          title: shell?.title || fetched.album.title || title,
          artist: fetched.album.artist || shell?.artist || 'Various Artists',
          artistId: shell?.artistId || fetched.album.artistId,
          description: fetched.album.description || shell?.description || '',
          art: fetched.album.art?.src ? fetched.album.art : shell?.art ?? fetched.album.art,
          loaded: true,
        };
        const tracks = fetched.tracks.map((track, index) => ({
          ...track,
          trackNo: track.trackNo || index + 1,
          albumId: id,
          album: album.title,
        }));
        registerBundle({ tracks, albums: [album] });
        return { album, tracks };
      }
    },
    {
      onHit: (val) => registerBundle({ ...ensureTrackBundle(val.tracks), albums: [val.album] }),
    },
  );
  return { album: albumsById[value.album.id] ?? value.album, tracks: value.tracks };
}

/** Normalized artist name for comparison (collapses spacing, lower-case). */
function artistKey(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** True for a single artist rather than a multi-artist collaboration/compilation credit. */
function isSoloArtistName(name: string): boolean {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > 42) return false;
  if (/[,&|;]/.test(clean)) return false;
  if (/\b(feat\.?|ft\.?|with|and|vs\.?|presents?|inc\.?)\b/i.test(clean)) return false;
  return true;
}

/** Best (closest name) artist match from a JioSaavn artist search. */
async function findSaavnArtist(name: string, limit = 3): Promise<Artist | undefined> {
  const list = await searchSaavnArtists(name, limit);
  if (list.length === 0) return undefined;
  const wanted = artistKey(name);

  const exact = list.find((a) => artistKey(a.name) === wanted);
  if (exact) return exact;

  const solo = list.find((a) => isSoloArtistName(a.name));
  if (solo) return solo;

  // JioSaavn's artist search sometimes puts collaboration credits ahead of the
  // real solo profile, so look deeper before giving up.
  const broad = await searchSaavnArtists(name, 50);
  const broadExact = broad.find((a) => artistKey(a.name) === wanted);
  if (broadExact) return broadExact;
  const broadSolo = broad.find(
    (a) =>
      isSoloArtistName(a.name) &&
      (artistKey(a.name).includes(wanted) || wanted.includes(artistKey(a.name))),
  );
  if (broadSolo) return broadSolo;

  return broad.find((a) => isSoloArtistName(a.name)) ?? list[0];
}

/**
 * Artist songs on JioSaavn ignore `limit` and return at most ~10 tracks per
 * page. Pages 1–6 are fetched in parallel together with page 0 (which holds
 * the top tracks on this mirror), merged in order and deduplicated. If those
 * pages still do not reach the requested limit, pages 7–12 fill the remainder.
 */
async function fetchSaavnArtistSongs(id: string, limit: number): Promise<any[]> {
  const encoded = encodeURIComponent(id);
  const pathForPage = (page: number) =>
    `/artists/${encoded}/songs?page=${page}&limit=${SAAVN_DETAIL_PAGE_LIMIT}`;
  for (const base of SAAVN_MIRRORS) {
    try {
      const firstWave = await Promise.all(
        Array.from({ length: SAAVN_DETAIL_MAX_PAGE + 1 }, (_, page) =>
          saavnGetFrom(base, pathForPage(page))
            .then((payload) => ({ payload, songs: saavnResults(payload) }))
            .catch(() => null),
        ),
      );
      const ok = firstWave.filter(
        (entry): entry is { payload: any; songs: any[] } => entry !== null,
      );
      if (ok.length === 0) continue;
      const sources = ok.map((entry) => entry.songs);
      let collected = mergeSaavnSongPages(sources, limit);
      if (collected.length === 0) continue;
      const total = Math.max(
        0,
        ...ok.map((entry) => Math.round(num(entry.payload?.total ?? entry.payload?.songCount ?? 0))),
      );
      if (collected.length < limit && (total === 0 || total > collected.length)) {
        const extraPages = await Promise.all(
          Array.from(
            { length: SAAVN_ARTIST_EXTRA_PAGE_MAX - SAAVN_DETAIL_MAX_PAGE },
            (_, index) => {
              const page = SAAVN_DETAIL_MAX_PAGE + 1 + index;
              return saavnGetFrom(base, pathForPage(page))
                .then((payload) => saavnResults(payload))
                .catch(() => [] as any[]);
            },
          ),
        );
        collected = mergeSaavnSongPages([...sources, ...extraPages], limit);
      }
      return collected;
    } catch {
      /* try the next mirror */
    }
  }
  return [];
}

/** Tries every mirror until one returns at least one item for an artist list endpoint. */
async function fetchSaavnArtistList(id: string, kind: 'songs' | 'albums'): Promise<any[]> {
  for (const base of SAAVN_MIRRORS) {
    try {
      const data = await saavnGetFrom(base, `/artists/${encodeURIComponent(id)}/${kind}`);
      const list = saavnResults(data);
      if (list.length > 0) return list;
    } catch {
      /* try the next mirror */
    }
  }
  return [];
}

const SAAVN_FALLBACK_SONG_LIMIT = 60;

async function loadSaavnArtist(id: string): Promise<ArtistPageData> {
  const [infoData, songsList, albumsList] = await Promise.all([
    saavnGet(`/artists?id=${encodeURIComponent(id)}`).catch(() => null),
    fetchSaavnArtistSongs(id, SAAVN_ARTIST_TRACK_LIMIT),
    fetchSaavnArtistList(id, 'albums'),
  ]);

  const infoObj = saavnObject(infoData);
  const infoArtist = mapSaavnArtist(infoObj);
  const existing = artistsById[id];

  const songsMapped = mapSaavnSongs(songsList);
  let tracks = (songsMapped.tracks ?? []).filter((t) => t.artistIds?.includes(id) || t.artistId === id);
  const artists: Artist[] = [...(songsMapped.artists ?? [])];
  const albums: Album[] = [...(songsMapped.albums ?? [])];

  const albumMapped: Album[] = [];
  const albumArtists: Artist[] = [];
  for (const raw of albumsList) {
    const mapped = mapSaavnAlbum(raw);
    if (!mapped) continue;
    albumMapped.push(mapped.album);
    if (mapped.artist) albumArtists.push(mapped.artist);
  }
  albums.unshift(...albumMapped);
  artists.push(...albumArtists);

  const name = infoArtist?.name || existing?.name || tracks[0]?.artist || `Artist ${id}`;

  if (tracks.length === 0) {
    // The artist's own song list was empty (common for legacy profiles on
    // JioSaavn mirrors). Search by name, but only keep songs that genuinely
    // credit this artist — never pin unrelated junk to the profile.
    try {
      const data = await saavnGet(`/search/songs?query=${encodeURIComponent(name)}&limit=${SAAVN_FALLBACK_SONG_LIMIT}`);
      const wanted = artistKey(name);
      const matched = saavnResults(data).filter((raw) => {
        const refs = saavnArtistRefs(raw);
        const credited = [...refs.primary, ...refs.featured];
        if (credited.some((ref) => ref.id === id)) return true;
        return credited.some(
          (ref) => artistKey(ref.name) === wanted || artistKey(ref.name) === wanted.replace(/\s+/g, ' '),
        );
      });
      if (matched.length > 0) {
        const fallback = mapSaavnSongs(matched, undefined, { id, name });
        tracks = fallback.tracks ?? [];
        artists.push(...(fallback.artists ?? []));
        albums.push(...(fallback.albums ?? []));
      }
    } catch {
      /* leave tracks empty and show the inline empty state */
    }
  }

  const artist: Artist = {
    id,
    name,
    art: infoArtist?.art ?? existing?.art ?? artForId(`artist:${id}`),
    bio: infoArtist?.bio || existing?.bio || '',
    listeners: infoArtist?.listeners || existing?.listeners || '',
    tags: scrubBrandTags(
      infoArtist?.tags?.length ? infoArtist.tags : existing?.tags?.length ? existing.tags : [],
    ),
    source: 'jiosaavn',
    sourceId: infoArtist?.sourceId ?? existing?.sourceId ?? id,
    sourceUrl: infoArtist?.sourceUrl ?? existing?.sourceUrl,
  };

  let playlists: Playlist[] = [];
  try {
    playlists = await searchSaavnPlaylists(name, 8);
  } catch {
    playlists = [];
  }

  tracks = uniqTracks(tracks)
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .slice(0, SAAVN_ARTIST_TRACK_LIMIT);
  const uniqueAlbums = albums
    .filter((album, index, list) => Boolean(album?.id) && list.findIndex((a) => a.id === album.id) === index)
    .slice(0, 16);
  const uniquePlaylists = playlists
    .filter((playlist, index, list) => Boolean(playlist?.id) && list.findIndex((p) => p.id === playlist.id) === index)
    .slice(0, 8);

  const bundle: ArtistPageData = { artist, tracks, albums: uniqueAlbums, playlists: uniquePlaylists };
  registerBundle({
    ...ensureTrackBundle(bundle.tracks),
    artists: [artist, ...(artists ?? [])],
    albums: bundle.albums,
    playlists: bundle.playlists,
  });
  return bundle;
}

export interface ArtistPageData {
  artist: Artist;
  tracks: Track[];
  albums: Album[];
  playlists: Playlist[];
}

export interface AlbumPageData {
  album: Album;
  tracks: Track[];
}

function registryAlbumTracks(albumId: string): Track[] {
  return TRACKS.filter((t) => t.albumId === albumId).sort((a, b) => a.trackNo - b.trackNo || a.title.localeCompare(b.title));
}

/**
 * Album detail loader: registry albums resolve instantly, everything else is
 * fetched from JioSaavn with mirror failover + title-search fallback.
 */
export async function getAlbumDetails(id: string): Promise<AlbumPageData | null> {
  if (id === 'yt-album-youtube' || id === 'local-album' || id.startsWith('audius-album-') || id.startsWith('saavn-album-')) {
    const album = albumsById[id];
    if (!album) return null;
    return { album, tracks: registryAlbumTracks(id) };
  }
  try {
    const result = await loadSaavnAlbum(id);
    return { album: result.album, tracks: result.tracks };
  } catch {
    const album = albumsById[id];
    if (!album) return null;
    return { album, tracks: registryAlbumTracks(id) };
  }
}

export async function getAlbumPage(id: string): Promise<AlbumPageData | null> {
  return getAlbumDetails(id);
}

export async function getArtistPage(id: string): Promise<ArtistPageData | null> {
  const existing = artistsById[id];
  if (id.startsWith('yt-artist-')) {
    if (!existing) return null;
    return getYouTubeArtistPage(existing);
  }
  if (id.startsWith('audius-')) {
    if (!existing) return null;
    return getAudiusArtistPage(existing);
  }
  if (id.startsWith('ia-artist-')) {
    if (!existing) return null;
    const tracks = getArtistTrackIds(id).map((trackId) => tracksById[trackId]).filter((t): t is Track => Boolean(t));
    let playlists: Playlist[] = [];
    try {
      playlists = await searchAudiobooks(existing.name, 6);
    } catch {
      playlists = [];
    }
    const albums = Array.from(new Set(tracks.map((t) => t.albumId)))
      .map((albumId) => albumsById[albumId])
      .filter((a): a is Album => Boolean(a));
    return { artist: existing, tracks: tracks.slice(0, 40), albums, playlists };
  }
  if (id === 'local-artist' || id.startsWith('local-')) {
    if (!existing) return null;
    const tracks = getArtistTrackIds(id).map((trackId) => tracksById[trackId]).filter((t): t is Track => Boolean(t));
    return { artist: existing, tracks, albums: [], playlists: [] };
  }
  // JioSaavn artist (numeric / raw id) or an id we have not registered yet.
  try {
    const page = await loadSaavnArtist(id);
    return { ...page, artist: artistsById[id] ?? page.artist };
  } catch {
    if (!existing) return null;
    const tracks = getArtistTrackIds(id).map((trackId) => tracksById[trackId]).filter((t): t is Track => Boolean(t));
    return { artist: existing, tracks, albums: getArtistAlbumsSafe(id), playlists: [] };
  }
}

function getArtistAlbumsSafe(artistId: string): Album[] {
  return ALBUMS.filter((a) => a.artistId === artistId);
}

/** Direct playlist detail loader: JioSaavn playlists and Internet Archive audiobooks. */
export async function getPlaylistDetails(id: string): Promise<Playlist> {
  if (id.startsWith('ia-')) return getAudiobookDetails(id);
  return loadSaavnPlaylist(id);
}

/* ----------------------------- YouTube (Invidious + Piped) ----------------------------- */

const INVIDIOUS_INSTANCES = ['https://yt.chocolatemoo53.com'];
// The bare chocolatemoo53.com host serves the website, not the Invidious API.
// The four Piped mirrors were removed because they failed with DNS, 403 and
// HTML/non-JSON responses, adding seconds of latency before every request.
const PIPED_INSTANCES: string[] = [];
const YOUTUBE_ALBUM_ID = 'yt-album-youtube';
const YOUTUBE_ARTIST_ID = 'yt-artist-youtube';

interface YouTubeItem {
  id: string;
  title: string;
  uploader: string;
  duration: number;
  views: number;
}

function pipedToItem(raw: any): YouTubeItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const url = String(raw.url ?? '');
  const match = /[?&]v=([A-Za-z0-9_-]{6,})/.exec(url) ?? /\/watch\/([A-Za-z0-9_-]{6,})/.exec(url);
  const id = match?.[1] ?? (typeof raw.id === 'string' && /^[A-Za-z0-9_-]{6,}$/.test(raw.id) ? raw.id : '');
  const title = cleanText(raw.title ?? '');
  if (!id || !title) return null;
  const duration = parseDuration(raw.duration);
  return {
    id,
    title,
    uploader: cleanText(raw.uploaderName ?? raw.uploader ?? '') || 'YouTube',
    duration,
    views: num(raw.views ?? raw.viewsCount),
  };
}

function invidiousToItem(raw: any): YouTubeItem | null {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.type && raw.type !== 'video') return null;
  const id = String(raw.videoId ?? '').trim();
  const title = cleanText(raw.title ?? '');
  if (!/^[A-Za-z0-9_-]{6,}$/.test(id) || !title) return null;
  return {
    id,
    title,
    uploader: cleanText(raw.author ?? raw.uploader ?? '') || 'YouTube',
    duration: parseDuration(raw.lengthSeconds ?? raw.duration),
    views: num(raw.viewCount ?? raw.views),
  };
}

function isMusicVideoLength(seconds: number): boolean {
  return seconds >= 20 && seconds <= 7200;
}

async function fetchYouTubeItems(query: string, limit: number): Promise<YouTubeItem[]> {
  const q = query.trim();
  if (!q) return [];
  return cached<YouTubeItem[]>(
    `yt:items:${q.toLowerCase()}:${limit}`,
    Math.round(15 * MINUTE),
    async () => {
      let lastError: unknown = new Error('YouTube search unavailable');
      for (const base of INVIDIOUS_INSTANCES) {
        try {
          const data = await fetchJson<any>(`${base}/api/v1/search?q=${encodeURIComponent(q)}&type=video`, 9_000);
          const rawItems: any[] = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
          const items = rawItems
            .map(invidiousToItem)
            .filter((it): it is YouTubeItem => Boolean(it && isMusicVideoLength(it.duration)));
          if (items.length > 0) return items.slice(0, limit);
        } catch (err) {
          lastError = err;
        }
      }
      for (const base of PIPED_INSTANCES) {
        try {
          const data = await fetchJson<any>(`${base}/search?q=${encodeURIComponent(q)}&filter=videos`, 7_000);
          const rawItems: any[] = Array.isArray(data?.items) ? data.items : [];
          const items = rawItems
            .map(pipedToItem)
            .filter((it): it is YouTubeItem => Boolean(it && isMusicVideoLength(it.duration)));
          if (items.length > 0) return items.slice(0, limit);
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError instanceof Error ? lastError : new Error('YouTube search unavailable');
    },
  );
}

function youtubeAlbumShell(): Album {
  return {
    id: YOUTUBE_ALBUM_ID,
    title: 'YouTube · Viral Edits',
    artistId: YOUTUBE_ARTIST_ID,
    artist: 'YouTube',
    year: new Date().getFullYear(),
    art: artForId(`album:${YOUTUBE_ALBUM_ID}`),
    description: 'Slowed + reverb, mashups, remixes and viral finds streaming from YouTube.',
    tags: ['YouTube', 'Viral Edits'],
    source: 'youtube',
    sourceId: 'youtube',
    sourceUrl: 'https://www.youtube.com',
    loaded: true,
  };
}

function mapYouTubeItems(items: YouTubeItem[], limit: number, overrideArtist?: { id: string; name: string }): Bundle {
  const tracks: Track[] = [];
  const artists: Artist[] = [];
  const seenArtists = new Set<string>();
  for (const item of items.slice(0, limit)) {
    const artistName = overrideArtist?.name ?? (item.uploader || 'YouTube');
    const artistId = overrideArtist?.id ?? `yt-artist-${slugify(artistName)}`;
    if (!seenArtists.has(artistId)) {
      seenArtists.add(artistId);
      artists.push({
        id: artistId,
        name: artistName,
        art: artForId(`artist:${artistId}`),
        bio: '',
        listeners: '',
        tags: ['YouTube'],
        source: 'youtube',
        sourceId: artistId,
        sourceUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(artistName)}`,
      });
    }
    tracks.push({
      id: `yt-${item.id}`,
      title: item.title,
      artistId,
      artist: artistName,
      albumId: YOUTUBE_ALBUM_ID,
      album: 'YouTube · Viral Edits',
      duration: item.duration,
      trackNo: 1,
      tags: ['YouTube', 'Viral Edits'],
      source: 'youtube',
      sourceId: item.id,
      artwork: `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
      streams: [],
      sourceUrl: `https://www.youtube.com/watch?v=${item.id}`,
      popularity: item.views,
    });
  }
  if (!seenArtists.has(YOUTUBE_ARTIST_ID)) {
    artists.push({
      id: YOUTUBE_ARTIST_ID,
      name: 'YouTube',
      art: artForId(`artist:${YOUTUBE_ARTIST_ID}`),
      bio: '',
      listeners: '',
      tags: ['YouTube'],
      source: 'youtube',
      sourceId: 'youtube',
      sourceUrl: 'https://www.youtube.com',
    });
  }
  return { tracks: uniqTracks(tracks), artists, albums: [youtubeAlbumShell()] };
}

export async function searchYouTube(query: string, limit = 20): Promise<Track[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    const items = await fetchYouTubeItems(q, limit);
    const bundle = mapYouTubeItems(items, limit);
    registerBundle(bundle);
    return bundle.tracks ?? [];
  } catch {
    return [];
  }
}

function streamScoreFor(container: string, bitrate: number): number {
  const isM4a = /mp4|m4a/i.test(container);
  return (isM4a ? 10_000_000 : 0) + bitrate;
}

function parseInvidiousStreams(data: any): StreamSource[] {
  const formats: any[] = Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [];
  const scored: { stream: StreamSource; score: number }[] = [];
  for (const format of formats) {
    if (!format || typeof format !== 'object') continue;
    const url = typeof format.url === 'string' ? format.url : '';
    if (!/^https?:\/\//i.test(url)) continue;
    const type = String(format.type ?? '');
    const isAudio = type.startsWith('audio/') || Boolean(format.audioQuality) || Boolean(format.audioCodec);
    if (!isAudio) continue;
    const container = /mp4|m4a/i.test(type) || /mp4a/i.test(String(format.audioCodec ?? '')) ? 'm4a' : 'webm';
    const bitrate = num(format.bitrate);
    const kbps = Math.round(bitrate / 1000);
    const quality = kbps > 0 ? `${container} · ${kbps}k` : container;
    scored.push({
      stream: { url, quality },
      score: streamScoreFor(container, bitrate),
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return dedupeStreams(scored.map((entry) => entry.stream));
}

function parsePipedStreams(data: any): StreamSource[] {
  const list: any[] = Array.isArray(data?.audioStreams) ? data.audioStreams : [];
  const scored: { stream: StreamSource; score: number }[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const url = typeof item.url === 'string' ? item.url : '';
    if (!/^https?:\/\//i.test(url)) continue;
    const mime = String(item.mimeType ?? item.format ?? '');
    const container = /mp4|m4a/i.test(mime) || /mp4a/i.test(String(item.codec ?? '')) ? 'm4a' : 'webm';
    const bitrate = num(item.bitrate);
    const kbps = Math.round(bitrate / 1000);
    scored.push({
      stream: { url, quality: kbps > 0 ? `${container} · ${kbps}k` : container },
      score: streamScoreFor(container, bitrate),
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return dedupeStreams(scored.map((entry) => entry.stream));
}

async function fetchYouTubeStreams(videoId: string): Promise<StreamSource[]> {
  const id = videoId.trim();
  if (!id) throw new Error('Missing YouTube video id');
  return cached<StreamSource[]>(
    `yt:streams:${id}`,
    Math.round(75 * MINUTE),
    async () => {
      let lastError: unknown = new Error('No playable audio found');
      for (const base of INVIDIOUS_INSTANCES) {
        for (const query of ['', '?local=true']) {
          try {
            const data = await fetchJson<any>(`${base}/api/v1/videos/${encodeURIComponent(id)}${query}`, 9_000);
            const streams = parseInvidiousStreams(data);
            if (streams.length > 0) return streams;
            lastError = new Error('No audio formats in video response');
          } catch (err) {
            lastError = err;
          }
        }
      }
      for (const base of PIPED_INSTANCES) {
        try {
          const data = await fetchJson<any>(`${base}/streams/${encodeURIComponent(id)}`, 7_000);
          const streams = parsePipedStreams(data);
          if (streams.length > 0) return streams;
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError instanceof Error ? lastError : new Error('No playable audio found');
    },
  );
}

/** Resolves fresh YouTube audio stream URLs (Invidious direct → Invidious local → Piped). */
export async function resolveYouTubeAudio(videoId: string, track?: Track): Promise<StreamSource[]> {
  const streams = await fetchYouTubeStreams(videoId);
  if (track && streams.length > 0) {
    registerBundle({ tracks: [{ ...track, streams }] });
  }
  return streams;
}

async function getYouTubeArtistPage(artist: Artist): Promise<ArtistPageData> {
  let tracks: Track[] = [];
  const wantedSlug = artist.id.replace(/^yt-artist-/, '');
  try {
    const items = await fetchYouTubeItems(`${artist.name} songs`, 24);
    const matching = items.filter((item) => slugify(item.uploader || 'YouTube') === wantedSlug);
    const chosen = matching.length > 0 ? matching : items;
    const bundle = mapYouTubeItems(chosen, 24, { id: artist.id, name: artist.name });
    registerBundle(bundle);
    tracks = bundle.tracks ?? [];
  } catch {
    tracks = [];
  }
  if (tracks.length === 0) {
    tracks = getArtistTrackIds(artist.id).map((trackId) => tracksById[trackId]).filter((t): t is Track => Boolean(t));
  }
  const album = albumsById[YOUTUBE_ALBUM_ID];
  return { artist, tracks, albums: album ? [album] : [], playlists: [] };
}

/* ----------------------------- search intent heuristics ----------------------------- */

const YOUTUBE_INTENT = /\b(slowed|reverb|mashup|remix|viral|edit|edits|youtube|unreleased|sped\s*up|speed\s*up|nightcore|8d|bass\s*boosted|dj\s*mix|cover|lyrics?\s*video|full\s*video|video\s*song)\b/i;
const AUDIUS_INTENT = /\b(electronic|edm|house|techno|lo-?fi|hip[\s-]?hop|rap|trap|beats?|instrumental|chill|ambient|dubstep|dnb|drum\s*(?:and|&)\s*bass|synthwave|phonk)\b/i;

export function isYouTubeQuery(query: string): boolean {
  return YOUTUBE_INTENT.test(query);
}

export function isAudiusQuery(query: string): boolean {
  return AUDIUS_INTENT.test(query);
}

export function shouldUseYouTubeFallback(query: string, saavnTrackCount: number): boolean {
  return isYouTubeQuery(query) || saavnTrackCount < 3;
}

export function shouldUseAudius(query: string): boolean {
  return isAudiusQuery(query);
}

/** Human-readable source label shown on player badges. */
export function sourceName(source?: SourceKind): string {
  switch (source) {
    case 'jiosaavn':
      return 'HD Stream';
    case 'youtube':
      return 'YouTube';
    case 'audius':
      return 'Audius';
    case 'archive':
      return 'Internet Archive';
    case 'local':
      return 'Local file';
    default:
      return '';
  }
}

/* ----------------------------- Audius ----------------------------- */

const AUDIUS_BASE = 'https://api.audius.co/v1';
const AUDIUS_APP = 'app_name=MidnightVillain';

function audiusImage(artwork: any): string | undefined {
  if (!artwork || typeof artwork !== 'object') return undefined;
  return (
    artwork['1000x1000'] ||
    artwork['480x480'] ||
    artwork['150x150'] ||
    artwork['640x480'] ||
    undefined
  );
}

interface MappedAudius {
  track: Track;
  artist: Artist;
  album: Album;
}

function mapAudiusTrack(raw: any): MappedAudius | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id ?? '').trim();
  const title = cleanText(raw.title ?? '');
  if (!id || !title) return null;

  const user = raw.user && typeof raw.user === 'object' ? raw.user : {};
  const userId = String(user.id ?? raw.user_id ?? '').trim();
  const artistName = cleanText(user.name ?? user.handle ?? '') || 'Audius Artist';
  const artistId = `audius-${userId || slugify(artistName)}`;
  const artwork = audiusImage(raw.artwork);
  const stream = raw.stream && typeof raw.stream === 'object' ? raw.stream : {};
  const rawUrls = [stream.url, ...(Array.isArray(stream.mirrors) ? stream.mirrors : [])];
  const streams: StreamSource[] = [];
  rawUrls.forEach((url, index) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      streams.push({ url, quality: index === 0 ? 'Audius' : 'Audius mirror' });
    }
  });

  const backlink = raw.album_backlink ?? raw.albumBacklink;
  const albumName = cleanText(backlink?.playlist_name ?? backlink?.playlistName ?? '') || 'Audius Single';
  const albumId = `audius-album-${id}`;
  const releaseYear = Math.round(num(String(raw.release_date ?? raw.created_at ?? raw.create_date ?? '').slice(0, 4)));
  const tags = [cleanText(raw.genre ?? ''), cleanText(raw.mood ?? ''), 'Audius'].filter(Boolean);
  const handle = cleanText(user.handle ?? '');
  const permalink = typeof raw.permalink === 'string' ? raw.permalink : '';
  const sourceUrl = permalink ? `https://audius.co${permalink.startsWith('/') ? '' : '/'}${permalink}` : handle ? `https://audius.co/${handle}` : undefined;

  const artist: Artist = {
    id: artistId,
    name: artistName,
    art: artForId(`artist:${artistId}`, audiusImage(user.profile_picture)),
    bio: '',
    listeners: '',
    tags: ['Audius'],
    source: 'audius',
    sourceId: userId || artistId,
    sourceUrl: handle ? `https://audius.co/${handle}` : undefined,
  };

  const album: Album = {
    id: albumId,
    title: albumName,
    artistId,
    artist: artistName,
    year: releaseYear,
    art: artForId(`album:${albumId}`, artwork),
    description: `${cleanText(raw.genre ?? '') || 'Independent'} release on Audius`,
    tags: Array.from(new Set(tags)),
    source: 'audius',
    sourceId: id,
    sourceUrl,
    loaded: true,
  };

  const track: Track = {
    id: `audius-${id}`,
    title,
    artistId,
    artist: artistName,
    albumId,
    album: albumName,
    duration: parseDuration(raw.duration),
    trackNo: 1,
    tags: Array.from(new Set(tags)),
    source: 'audius',
    sourceId: id,
    artwork,
    streams: dedupeStreams(streams),
    sourceUrl,
    year: releaseYear > 0 ? String(releaseYear) : undefined,
    popularity: num(raw.play_count ?? raw.favorite_count),
  };

  return { track, artist, album };
}

function mapAudiusList(rawItems: any[]): Bundle {
  const tracks: Track[] = [];
  const artists: Artist[] = [];
  const albums: Album[] = [];
  for (const raw of rawItems) {
    const mapped = mapAudiusTrack(raw);
    if (!mapped) continue;
    tracks.push(mapped.track);
    artists.push(mapped.artist);
    albums.push(mapped.album);
  }
  return { tracks: uniqTracks(tracks), artists, albums };
}

async function fetchAudiusSearch(query: string, limit: number): Promise<Bundle> {
  const q = query.trim();
  if (!q) return { tracks: [], artists: [], albums: [] };
  return cached<Bundle>(
    `audius:search:${q.toLowerCase()}:${limit}`,
    Math.round(10 * MINUTE),
    async () => {
      const data = await fetchJson<any>(
        `${AUDIUS_BASE}/tracks/search?query=${encodeURIComponent(q)}&limit=${limit}&${AUDIUS_APP}`,
        10_000,
      );
      const items: any[] = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
      const bundle = mapAudiusList(items);
      registerBundle(bundle);
      return bundle;
    },
    { onHit: (bundle) => registerBundle(bundle) },
  );
}

export async function searchAudius(query: string, limit = 20): Promise<Track[]> {
  try {
    const bundle = await fetchAudiusSearch(query, limit);
    return bundle.tracks ?? [];
  } catch {
    return [];
  }
}

/** Re-fetches an Audius track to refresh its expiring stream mirrors. */
export async function resolveAudiusTrack(sourceId: string, track?: Track): Promise<StreamSource[]> {
  const data = await fetchJson<any>(`${AUDIUS_BASE}/tracks/${encodeURIComponent(sourceId)}?${AUDIUS_APP}`, 10_000);
  const mapped = mapAudiusTrack(data?.data ?? data);
  if (!mapped) throw new Error('Audius track unavailable');
  const streams = mapped.track.streams ?? [];
  if (streams.length === 0) throw new Error('No Audius streams available');
  registerBundle({
    tracks: [
      {
        ...(track ?? mapped.track),
        streams,
        artwork: mapped.track.artwork ?? track?.artwork,
        duration: mapped.track.duration || track?.duration || 0,
      },
    ],
    artists: [mapped.artist],
    albums: [mapped.album],
  });
  return streams;
}

async function getAudiusArtistPage(artist: Artist): Promise<ArtistPageData> {
  const handle = artist.sourceUrl ? artist.sourceUrl.split('/').filter(Boolean).pop() ?? '' : '';
  let tracks: Track[] = [];
  try {
    const bundle = await fetchAudiusSearch(handle || artist.name, 30);
    const own = (bundle.tracks ?? []).filter((t) => t.artistId === artist.id);
    tracks = own.length > 0 ? own : (bundle.tracks ?? []);
  } catch {
    tracks = [];
  }
  if (tracks.length === 0) {
    tracks = getArtistTrackIds(artist.id).map((trackId) => tracksById[trackId]).filter((t): t is Track => Boolean(t));
  }
  const albums = Array.from(new Set(tracks.map((t) => t.albumId)))
    .map((albumId) => albumsById[albumId])
    .filter((a): a is Album => Boolean(a));
  return { artist: artistsById[artist.id] ?? artist, tracks, albums, playlists: [] };
}

/* ----------------------------- Internet Archive audiobooks ----------------------------- */

const IA_BASE = 'https://archive.org';

const IA_AUDIO_COLLECTIONS =
  'mediatype:audio AND (collection:librivoxaudio OR collection:audio_books)';
const IA_AUDIO_MP3 = 'mediatype:audio AND format:(MP3)';

function archiveCollections(doc: any): string[] {
  if (Array.isArray(doc?.collection)) return doc.collection.map((item: any) => String(item));
  if (typeof doc?.collection === 'string') return [doc.collection];
  return [];
}

function archiveIsLibriVox(doc: any): boolean {
  return archiveCollections(doc).some((collection) => /librivox/i.test(collection));
}

function mapArchiveDoc(doc: any): Playlist | null {
  if (!doc || typeof doc !== 'object') return null;
  const identifier = String(doc.identifier ?? '').trim();
  const title = firstText(doc.title);
  if (!identifier || !title) return null;
  const creator = scrubBrandName(firstText(doc.creator)) || 'LibriVox';
  const id = `ia-${identifier}`;
  const libriVox = archiveIsLibriVox(doc);
  return {
    id,
    title,
    description: libriVox
      ? 'Free public-domain audiobook from LibriVox · Internet Archive'
      : 'Free public audiobook · Internet Archive',
    art: artForId(`archive:${identifier}`, `${IA_BASE}/services/img/${encodeURIComponent(identifier)}`),
    trackIds: [],
    tags: [
      'Audiobook',
      'Internet Archive',
      ...(libriVox ? ['LibriVox'] : []),
      creator,
    ],
    creator,
    source: 'archive',
    sourceId: identifier,
    sourceUrl: `${IA_BASE}/details/${encodeURIComponent(identifier)}`,
    loaded: false,
  };
}

function archiveTitleKey(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Maps IA docs into playlists, dropping duplicate editions with the same title. */
function archiveDocsToPlaylists(docs: any[]): Playlist[] {
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const out: Playlist[] = [];
  for (const doc of docs) {
    const mapped = mapArchiveDoc(doc);
    if (!mapped) continue;
    const key = archiveTitleKey(mapped.title);
    if (seenIds.has(mapped.id) || (key && seenTitles.has(key))) continue;
    seenIds.add(mapped.id);
    if (key) seenTitles.add(key);
    out.push(mapped);
  }
  return out;
}

interface ArchiveSearchPage {
  docs: any[];
  numFound: number;
}

/** Runs an Internet Archive advanced search, paging through results when limit > 100. */
async function fetchArchiveAdvanced(
  filter: string,
  limit: number,
  sort = 'downloads desc',
  timeoutMs = 12_000,
): Promise<ArchiveSearchPage> {
  const fields = ['identifier', 'title', 'creator', 'year', 'downloads', 'collection']
    .map((field) => `fl[]=${field}`)
    .join('&');
  const safeLimit = Math.max(1, Math.round(limit));
  const sortParam = encodeURIComponent(sort).replace(/%20/g, '+');
  const fetchPage = async (page: number, rows: number): Promise<ArchiveSearchPage> => {
    const url =
      `${IA_BASE}/advancedsearch.php?q=${encodeURIComponent(filter)}&${fields}` +
      `&rows=${rows}&page=${page}&sort[]=${sortParam}&output=json`;
    const data = await fetchJson<any>(url, timeoutMs);
    return {
      docs: Array.isArray(data?.response?.docs) ? data.response.docs : [],
      numFound: Math.max(0, Math.round(Number(data?.response?.numFound ?? 0))),
    };
  };
  if (safeLimit <= 100) return fetchPage(1, safeLimit);
  const first = await fetchPage(1, 100);
  const docs = [...first.docs];
  const pages = Math.min(Math.ceil(safeLimit / 100), Math.ceil(first.numFound / 100));
  for (let page = 2; page <= pages; page += 1) {
    const next = await fetchPage(page, 100);
    docs.push(...next.docs);
    if (next.docs.length < 100) break;
  }
  return { docs: docs.slice(0, safeLimit), numFound: first.numFound };
}

export async function searchAudiobooks(query: string, limit = 12): Promise<Playlist[]> {
  const q = query.trim().replace(/[():"\\]/g, ' ').replace(/\s+/g, ' ');
  try {
    return await cached<Playlist[]>(
      `ia:search:${q.toLowerCase()}:${limit}`,
      Math.round(30 * MINUTE),
      async () => {
        const filter = q ? `(${q}) AND ${IA_AUDIO_COLLECTIONS}` : IA_AUDIO_COLLECTIONS;
        const { docs } = await fetchArchiveAdvanced(filter, limit, 'downloads desc');
        const playlists = archiveDocsToPlaylists(docs);
        registerBundle({ playlists });
        return playlists;
      },
      { onHit: (playlists) => registerBundle({ playlists }) },
    );
  } catch {
    return [];
  }
}

function archiveBaseKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\.(mp3|m4a|ogg|opus|flac|wav)$/i, '')
    .replace(/_(?:32|64|96|128|192|256)\s*k(?:bps)?$/i, '')
    .replace(/_(?:vbr|64kb|128kb|lbr|abr)$/i, '')
    .replace(/[_\-\s]+$/, '')
    .trim();
}

function archiveQualityScore(file: any): number {
  const name = String(file?.name ?? '').toLowerCase();
  const format = String(file?.format ?? '').toLowerCase();
  if (/64kb|_64k|vbr/.test(name) || format.includes('64kbps vbr')) return 0;
  if (/128kb|_128k/.test(name)) return 1;
  if (/\.mp3$/.test(name) || format.includes('mp3')) return 2;
  return 3;
}

function archiveChapterTitle(file: any, bookTitle: string, index: number): string {
  const fileTitle = cleanText(file?.title ?? '');
  if (fileTitle && fileTitle.toLowerCase() !== bookTitle.toLowerCase()) return fileTitle.slice(0, 120);
  const base = String(file?.name ?? '')
    .replace(/\.[^.]+$/, '')
    .replace(/_(?:32|64|96|128|192|256)\s*k(?:bps)?/gi, '')
    .replace(/_(?:vbr|64kb|128kb|lbr|abr)/gi, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (base.length >= 3) return base.slice(0, 120);
  return `Chapter ${index + 1}`;
}

interface CachedAudiobook {
  playlist: Playlist;
  tracks: Track[];
  artist: Artist;
}

async function getAudiobookDetails(id: string): Promise<Playlist> {
  const identifier = id.startsWith('ia-') ? id.slice(3) : id;
  const value = await cached<CachedAudiobook>(
    `ia:item:${identifier}`,
    Math.round(6 * HOUR),
    async () => {
      const data = await fetchJson<any>(`${IA_BASE}/metadata/${encodeURIComponent(identifier)}`, 15_000);
      const meta = data?.metadata && typeof data.metadata === 'object' ? data.metadata : {};
      const title = firstText(meta.title) || cleanText(data?.metadata?.title) || identifier;
      const creator = scrubBrandName(firstText(meta.creator)) || 'LibriVox';
      const rawDescription = Array.isArray(meta.description) ? meta.description.join(' ') : meta.description;
      const description = cleanText(typeof rawDescription === 'string' ? rawDescription : '').slice(0, 800);
      const cover = `${IA_BASE}/services/img/${encodeURIComponent(identifier)}`;
      const playlistId = `ia-${identifier}`;
      const artistId = `ia-artist-${slugify(creator)}`;
      const albumId = playlistId;
      const metaCollections = Array.isArray(meta.collection)
        ? meta.collection.map((item: any) => String(item))
        : typeof meta.collection === 'string'
          ? [meta.collection]
          : [];
      const libriVox =
        metaCollections.some((collection: string) => /librivox/i.test(collection)) ||
        Boolean(playlistsById[playlistId]?.tags?.includes('LibriVox')) ||
        /librivox/i.test(identifier);

      const allFiles: any[] = Array.isArray(data?.files) ? data.files : [];
      const mp3Files = allFiles.filter((f) => f && typeof f.name === 'string' && /\.mp3$/i.test(f.name) && f.private !== 'true');
      const audioFiles =
        mp3Files.length > 0
          ? mp3Files
          : allFiles.filter((f) => f && typeof f.name === 'string' && /\.(m4a|ogg|opus|flac|wav)$/i.test(f.name) && f.private !== 'true');

      const groups = new Map<string, any[]>();
      for (const file of audioFiles) {
        const key = archiveBaseKey(file.name);
        const group = groups.get(key);
        if (group) group.push(file);
        else groups.set(key, [file]);
      }

      const serverPrefix = data?.server ? `https://${data.server}${typeof data.dir === 'string' ? data.dir : ''}/` : '';
      const tracks: Track[] = [];
      let chapterIndex = 0;
      for (const group of groups.values()) {
        const sorted = [...group].sort((a, b) => archiveQualityScore(a) - archiveQualityScore(b));
        const primary = sorted[0];
        const chapterTitle = archiveChapterTitle(primary, title, chapterIndex);
        const streams: StreamSource[] = [];
        for (const file of sorted) {
          const encodedName = encodeURIComponent(file.name);
          streams.push({
            url: `${IA_BASE}/download/${encodeURIComponent(identifier)}/${encodedName}`,
            quality: cleanText(file.format ?? '') || (file === primary ? 'MP3' : 'alternate'),
          });
          if (serverPrefix) {
            streams.push({
              url: `${serverPrefix}${encodedName}`,
              quality: `${cleanText(file.format ?? '') || 'MP3'} · direct`,
            });
          }
        }
        const trackId = `ia-${identifier}-${chapterIndex}-${slugify(chapterTitle).slice(0, 28)}`;
        tracks.push({
          id: trackId,
          title: chapterTitle,
          artistId,
          artist: creator,
          albumId,
          album: title,
          duration: parseDuration(primary.length),
          trackNo: chapterIndex + 1,
          tags: ['Audiobook', 'Internet Archive'],
          source: 'archive',
          sourceId: `${identifier}/${primary.name}`,
          artwork: cover,
          streams: dedupeStreams(streams),
          sourceUrl: `${IA_BASE}/details/${encodeURIComponent(identifier)}`,
        });
        chapterIndex += 1;
      }

      const playlist: Playlist = {
        id: playlistId,
        title,
        description:
          description ||
          (libriVox
            ? 'Free public-domain audiobook from LibriVox · Internet Archive'
            : 'Free public audiobook · Internet Archive'),
        art: artForId(`archive:${identifier}`, cover),
        trackIds: tracks.map((t) => t.id),
        tags: [
          'Audiobook',
          'Internet Archive',
          ...(libriVox ? ['LibriVox'] : []),
          creator,
        ],
        creator,
        source: 'archive',
        sourceId: identifier,
        sourceUrl: `${IA_BASE}/details/${encodeURIComponent(identifier)}`,
        loaded: true,
      };
      const artist: Artist = {
        id: artistId,
        name: creator,
        art: artForId(`artist:${artistId}`),
        bio: libriVox
          ? 'Audiobook author and narrator published on LibriVox and the Internet Archive.'
          : 'Audiobook author published on the Internet Archive.',
        listeners: '',
        tags: ['Audiobook', ...(libriVox ? ['LibriVox'] : []), 'Internet Archive'],
        source: 'archive',
        sourceId: creator,
        sourceUrl: `${IA_BASE}/details/${encodeURIComponent(identifier)}`,
      };
      registerBundle({ tracks, artists: [artist], playlists: [playlist] });
      return { playlist, tracks, artist };
    },
    {
      onHit: (val) =>
        registerBundle({
          ...ensureTrackBundle(val.tracks),
          artists: [val.artist],
          playlists: [{ ...val.playlist, loaded: true }],
        }),
    },
  );
  return playlistsById[value.playlist.id] ?? value.playlist;
}

/* ----------------------------- Home, explore, search-all, radio ----------------------------- */

const TRENDING_QUERIES = ['trending viral songs 2026', 'top hindi hits 2026', 'trending indian songs'];

/** Popular albums & singles — first four are dedicated so Aashiqui 2, Sanam Teri Kasam and Raanjhan always lead. */
const POPULAR_ALBUM_QUERIES = [
  'Aashiqui 2',
  'Sanam Teri Kasam',
  'Raanjhan',
  'Trending Hindi Albums 2026',
  'Top Hindi Albums 2026',
];

/** Artist Radio mixes, in the exact requested display order. */
export const RADIO_ARTIST_NAMES = [
  'Arijit Singh',
  'Shreya Ghoshal',
  'Atif Aslam',
  'KK',
  'Pritam',
  'Diljit Dosanjh',
  'A.R. Rahman',
  'Kishore Kumar',
];

/** Full artist row: radio headliners first, then 18 more streaming favourites (26 total). */
const HOME_ARTIST_NAMES = [
  ...RADIO_ARTIST_NAMES,
  'Jubin Nautiyal',
  'Anuv Jain',
  'AP Dhillon',
  'Armaan Malik',
  'Darshan Raval',
  'Neha Kakkar',
  'Sidhu Moose Wala',
  'Karan Aujla',
  'Badshah',
  'Sonu Nigam',
  'Lata Mangeshkar',
  'Guru Randhawa',
  'B Praak',
  'Anupam Roy',
  'Papon',
  'Rupam Islam',
  'Asees Kaur',
  'Udit Narayan',
];

const EXTRA_ARTIST_NAMES = [
  'Vishal Mishra',
  'Tulsi Kumar',
  'Ritviz',
  'Prateek Kuhad',
  'Mithoon',
  'Jeet Gannguli',
  'Nakash Aziz',
  'Antara Mitra',
  'Yo Yo Honey Singh',
  'Amit Trivedi',
  'Shashaa Tirupati',
  'King',
];

const BENGALI_PLAYLIST_QUERIES: { label: string; query: string }[] = [
  { label: 'Bengali Hits', query: 'Bengali Hits' },
  { label: 'Rabindra Sangeet', query: 'Rabindra Sangeet' },
  { label: 'Modern Bangla', query: 'Bangla Romantic Songs' },
  { label: 'Bengali Hits', query: 'Bengali Songs 2026' },
];

const BENGALI_SONG_QUERIES = ['Bengali Hit Songs', 'Rabindra Sangeet'];

const HEARTBREAK_PLAYLIST_QUERIES: { label: string; query: string }[] = [
  { label: 'One Sided Love', query: 'One Sided Love Songs' },
  { label: 'Heartbreak', query: 'Heartbreak Hindi Songs' },
  { label: 'Heartbreak', query: 'Broken Heart Hindi Songs' },
  { label: 'One Sided Love', query: 'Unrequited Love Songs' },
];

const VIRAL_PLAYLIST_QUERIES: { label: string; query: string }[] = [
  { label: 'Hindi Viral Mix', query: 'Hindi Viral Hits' },
  { label: 'Viral Reels', query: 'Viral Reels Songs' },
];

/* Progressive stage 2 (shelves 7–11 + audiobook shelf 13). */

const LATE_NIGHT_QUERIES: { label: string; query: string }[] = [
  { label: 'Late Night', query: 'Late Night Sad Songs' },
  { label: 'Lo-Fi', query: 'LoFi Chill Songs' },
  { label: 'Acoustic', query: 'Acoustic Love Songs' },
  { label: 'Midnight', query: 'Midnight Romantic Songs' },
];

const CHART_PLAYLIST_QUERIES: { label: string; query: string }[] = [
  { label: 'Top Charts', query: 'Top 50 Hindi Songs' },
  { label: 'Viral Reels', query: 'Viral Songs 2026' },
  { label: 'Top Charts', query: 'Top Charts India' },
  { label: 'Viral Reels', query: 'Trending Reels Songs' },
];

const PUNJABI_PLAYLIST_QUERIES: { label: string; query: string }[] = [
  { label: 'Punjabi', query: 'Punjabi Top Hits' },
  { label: 'Punjabi', query: 'Punjabi Party Songs' },
  { label: 'Punjabi', query: 'AP Dhillon' },
  { label: 'Punjabi', query: 'New Punjabi Songs 2026' },
];

const GOLDEN_PLAYLIST_QUERIES: { label: string; query: string }[] = [
  { label: '90s Evergreen', query: '90s Bollywood Hits' },
  { label: '90s Evergreen', query: '90s Romantic Songs' },
  { label: '2000s', query: '2000s Bollywood Hits' },
  { label: '2000s', query: '2000s Hindi Sad Songs' },
];

const FRESH_ALBUM_QUERIES = [
  'New Hindi Albums 2026',
  'New Punjabi Albums 2026',
  'New Bengali Albums 2026',
  'New English Albums 2026',
];

const MORE_ALBUM_QUERIES = [
  'New Hindi Albums 2026',
  'New Punjabi Albums 2026',
  'New Bengali Albums',
  'New English Albums',
];

const MORE_PLAYLIST_MOODS = ['Party', 'Lo-Fi', '90s Evergreen', 'English Pop'];

function interleaveById<T extends { id: string }>(lists: T[][], max: number): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  const longest = lists.reduce((maxLen, list) => Math.max(maxLen, list.length), 0);
  for (let i = 0; i < longest && out.length < max; i += 1) {
    for (const list of lists) {
      const item = list[i];
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
      if (out.length >= max) break;
    }
  }
  return out;
}

/** Best solo-profile artist for a Home shelf; skips collaboration/compilation credits. */
async function findHomeArtist(name: string): Promise<Artist | null> {
  const wanted = artistKey(name);
  const squashed = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const wantedSquashed = squashed(name);
  // Only accept a genuine single-artist profile whose name matches the request
  // (ignoring punctuation), never a "A & B" or "A Pritam" collaboration credit.
  const pick = (list: Artist[]): Artist | undefined => {
    const solos = list.filter((artist) => isSoloArtistName(artist.name));
    return (
      solos.find((artist) => artistKey(artist.name) === wanted) ??
      solos.find((artist) => squashed(artist.name) === wantedSquashed)
    );
  };
  const best = await findSaavnArtist(name, 3);
  const fromBest = best && isSoloArtistName(best.name) ? pick([best]) : undefined;
  if (fromBest) return fromBest;
  // The top results were collaboration credits; look deeper for the solo profile.
  try {
    const broad = await searchSaavnArtists(name, 50);
    return pick(broad) ?? null;
  } catch {
    return null;
  }
}

/** Radio mix descriptor for the Artist Radio shelf. */
export interface RadioMix {
  id: string;
  /** Display name, e.g. "Arijit Singh". */
  name: string;
  art: Art;
  /** Present when a real solo artist profile exists; otherwise a search-backed mix. */
  artistId?: string;
  listeners?: string;
}

export interface HomeData {
  /** Shelf 1 — individual viral songs. */
  trending: Track[];
  /** Shelf 2 — popular albums & singles. */
  albums: Album[];
  /** Shelf 3 — artist radio mixes in the requested order. */
  radioMixes: RadioMix[];
  /** Shelf 4 — 20+ circular artists. */
  artists: Artist[];
  /** Shelf 5 — Bengali hits, Rabindra Sangeet and modern Bangla. */
  bengali: Playlist[];
  bengaliTracks: Track[];
  /** Shelf 6 — one-sided love and heartbreak playlists. */
  heartbreak: Playlist[];
  /** Quick Pick helpers: Hindi viral/reels playlists. */
  viral: Playlist[];
  updatedAt: number;
}

export interface HomeExtras {
  /** Shelf 7 — lo-fi, acoustic, slow romantic and midnight chill. */
  lateNight: Playlist[];
  /** Shelf 8 — top charts and viral reels playlists. */
  charts: Playlist[];
  /** Shelf 9 — Punjabi hits and high-energy party mixes. */
  punjabi: Playlist[];
  /** Shelf 10 — 90s & 2000s evergreen nostalgia. */
  goldenEra: Playlist[];
  /** Shelf 11 — fresh 2026 albums. */
  fresh: Album[];
  /** Shelf 13 — full-length free audiobooks. */
  audiobooks: Playlist[];
  updatedAt: number;
}

const HOME_CACHE_KEY = 'home:core:v1';
const HOME_EXTRAS_CACHE_KEY = 'home:extras:v1';

/** Builds the eight artist-radio mixes in the requested order, with a graceful mix fallback. */
function buildRadioMixes(artists: Artist[]): RadioMix[] {
  const byName = new Map<string, Artist>();
  for (const artist of artists) {
    if (artist) byName.set(artistKey(artist.name), artist);
  }
  return RADIO_ARTIST_NAMES.map((name) => {
    const found = byName.get(artistKey(name));
    if (found) {
      return {
        id: `radio-${slugify(name)}`,
        name: found.name,
        art: found.art,
        artistId: found.id,
        listeners: found.listeners,
      };
    }
    return {
      id: `radio-${slugify(name)}`,
      name,
      art: artForId(`radio:${slugify(name)}`),
    };
  });
}

/**
 * Stage 1 (fast initial paint): Trending songs, Popular Albums & Singles,
 * Artist Radio mixes, 20+ artists, Bengali & Regional Soul, and
 * One-Sided Love & Heartbreak. Cached for 10 minutes (memory + localStorage).
 */
export async function getHomeData(force = false): Promise<HomeData> {
  if (force) {
    dropCache(HOME_CACHE_KEY);
    dropCache(HOME_EXTRAS_CACHE_KEY);
  }
  return cached<HomeData>(
    HOME_CACHE_KEY,
    Math.round(10 * MINUTE),
    async () => {
      // Phase A — keep concurrency modest: 5 artist lookups + 2 trending song searches.
      const [trendingLists, artistResults] = await Promise.all([
        mapLimit(TRENDING_QUERIES, 2, (query) => searchSaavnSongs(query, 24)),
        mapLimit(HOME_ARTIST_NAMES, 5, (name) => findHomeArtist(name)),
      ]);

      // Phase B — albums, Bengali playlists/songs, heartbreak and viral playlists.
      const [albumLists, bengaliLists, bengaliSongLists, heartbreakLists, viralLists] =
        await Promise.all([
          mapLimit(POPULAR_ALBUM_QUERIES, 2, (query) => searchSaavnAlbums(query, 10)),
          mapLimit(BENGALI_PLAYLIST_QUERIES, 2, (entry) =>
            searchSaavnPlaylists(entry.query, 8, entry.label),
          ),
          mapLimit(BENGALI_SONG_QUERIES, 2, (query) => searchSaavnSongs(query, 12)),
          mapLimit(HEARTBREAK_PLAYLIST_QUERIES, 2, (entry) =>
            searchSaavnPlaylists(entry.query, 8, entry.label),
          ),
          mapLimit(VIRAL_PLAYLIST_QUERIES, 2, (entry) =>
            searchSaavnPlaylists(entry.query, 8, entry.label),
          ),
        ]);

      const trending = interleaveById(trendingLists, 60)
        .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
        .slice(0, 36);
      const albums = interleaveById(albumLists, 24);
      const bengali = interleaveById(bengaliLists, 24);
      const bengaliTracks = interleaveById(bengaliSongLists, 20);
      const heartbreak = interleaveById(heartbreakLists, 24);
      const viral = interleaveById(viralLists, 12);

      const seenArtistIds = new Set<string>();
      const topArtists = artistResults
        .filter((artist): artist is Artist => Boolean(artist))
        .filter((artist) => {
          if (seenArtistIds.has(artist.id)) return false;
          seenArtistIds.add(artist.id);
          return true;
        })
        .slice(0, HOME_ARTIST_NAMES.length);
      const radioMixes = buildRadioMixes(topArtists);

      const data: HomeData = {
        trending,
        albums,
        radioMixes,
        artists: topArtists,
        bengali,
        bengaliTracks,
        heartbreak,
        viral,
        updatedAt: Date.now(),
      };

      const total =
        trending.length +
        albums.length +
        topArtists.length +
        bengali.length +
        bengaliTracks.length +
        heartbreak.length +
        viral.length;
      if (total === 0) {
        throw new Error('Music sources are unreachable right now');
      }

      registerBundle({
        ...ensureTrackBundle([...trending, ...bengaliTracks]),
        artists: topArtists,
        albums,
        playlists: [...bengali, ...heartbreak, ...viral],
      });
      return data;
    },
    {
      persist: true,
      onHit: (data) =>
        registerBundle({
          ...ensureTrackBundle([
            ...(Array.isArray(data.trending) ? data.trending : []),
            ...(Array.isArray(data.bengaliTracks) ? data.bengaliTracks : []),
          ]),
          artists: Array.isArray(data.artists) ? data.artists : [],
          albums: Array.isArray(data.albums) ? data.albums : [],
          playlists: [
            ...(Array.isArray(data.bengali) ? data.bengali : []),
            ...(Array.isArray(data.heartbreak) ? data.heartbreak : []),
            ...(Array.isArray(data.viral) ? data.viral : []),
          ],
        }),
    },
  );
}

/**
 * Stage 2 (loaded automatically right after the first six shelves paint):
 * Late Night & 1 AM Feels, Top Charts & Viral Reels, Punjabi Beats,
 * Golden Era, Fresh 2026 Releases and Full-Length Audiobooks.
 */
export async function getHomeExtras(force = false): Promise<HomeExtras> {
  if (force) dropCache(HOME_EXTRAS_CACHE_KEY);
  return cached<HomeExtras>(
    HOME_EXTRAS_CACHE_KEY,
    Math.round(10 * MINUTE),
    async () => {
      // Phase C — late-night, charts/reels and Punjabi shelves.
      const [lateLists, chartLists, punjabiLists] = await Promise.all([
        mapLimit(LATE_NIGHT_QUERIES, 2, (entry) =>
          searchSaavnPlaylists(entry.query, 8, entry.label),
        ),
        mapLimit(CHART_PLAYLIST_QUERIES, 2, (entry) =>
          searchSaavnPlaylists(entry.query, 8, entry.label),
        ),
        mapLimit(PUNJABI_PLAYLIST_QUERIES, 2, (entry) =>
          searchSaavnPlaylists(entry.query, 8, entry.label),
        ),
      ]);

      // Phase D — golden era, fresh 2026 albums and free audiobooks.
      const [goldenLists, freshLists, audiobooks] = await Promise.all([
        mapLimit(GOLDEN_PLAYLIST_QUERIES, 2, (entry) =>
          searchSaavnPlaylists(entry.query, 8, entry.label),
        ),
        mapLimit(FRESH_ALBUM_QUERIES, 2, (query) => searchSaavnAlbums(query, 10)),
        searchAudiobooks('', 16),
      ]);

      const data: HomeExtras = {
        lateNight: interleaveById(lateLists, 24),
        charts: interleaveById(chartLists, 24),
        punjabi: interleaveById(punjabiLists, 24),
        goldenEra: interleaveById(goldenLists, 24),
        fresh: interleaveById(freshLists, 22),
        audiobooks,
        updatedAt: Date.now(),
      };

      registerBundle({
        albums: data.fresh,
        playlists: [
          ...data.lateNight,
          ...data.charts,
          ...data.punjabi,
          ...data.goldenEra,
          ...data.audiobooks,
        ],
      });
      return data;
    },
    {
      persist: true,
      onHit: (data) =>
        registerBundle({
          albums: Array.isArray(data.fresh) ? data.fresh : [],
          playlists: [
            ...(Array.isArray(data.lateNight) ? data.lateNight : []),
            ...(Array.isArray(data.charts) ? data.charts : []),
            ...(Array.isArray(data.punjabi) ? data.punjabi : []),
            ...(Array.isArray(data.goldenEra) ? data.goldenEra : []),
            ...(Array.isArray(data.audiobooks) ? data.audiobooks : []),
          ],
        }),
    },
  );
}

/** Search-backed fallback queue for an artist-radio mix without a solo profile (e.g. Atif Aslam). */
export async function getRadioMixTrackIds(name: string): Promise<string[]> {
  const tracks = await searchSaavnSongs(`${name} songs`, 24);
  return tracks.map((track) => track.id);
}

export type AudiobookSectionKind = 'books' | 'authors';

export interface AudiobookAuthor {
  name: string;
  /** Lucene creator expression used inside creator:(...). */
  creatorQuery: string;
  /** Short line shown under the circular author card. */
  blurb: string;
}

export const AUDIOBOOK_AUTHORS: AudiobookAuthor[] = [
  {
    name: 'Arthur Conan Doyle',
    creatorQuery: '"Arthur Conan Doyle"',
    blurb: 'Sherlock Holmes & detective classics',
  },
  {
    name: 'Jane Austen',
    creatorQuery: '"Jane Austen"',
    blurb: 'Regency romance & society wit',
  },
  {
    name: 'Rabindranath Tagore',
    creatorQuery: '"Rabindranath Tagore"',
    blurb: 'Bengali poetry, songs & stories',
  },
  {
    name: 'Charles Dickens',
    creatorQuery: '"Charles Dickens"',
    blurb: 'Victorian epics & vivid characters',
  },
  {
    name: 'Agatha Christie',
    creatorQuery: '"Agatha Christie"',
    blurb: 'Golden-age whodunits & Poirot cases',
  },
  {
    name: 'Mark Twain',
    creatorQuery: '"Mark Twain"',
    blurb: 'River adventures & American satire',
  },
  {
    name: 'Leo Tolstoy',
    creatorQuery: '"Leo Tolstoy"',
    blurb: 'War, peace & Russian realism',
  },
  {
    name: 'Edgar Allan Poe',
    creatorQuery: '"Edgar Allan Poe"',
    blurb: 'Gothic terror, mysteries & poetry',
  },
  {
    name: 'Swami Vivekananda',
    creatorQuery: 'Vivekananda OR "Swami Vivekananda"',
    blurb: 'Vedanta philosophy & inspired speeches',
  },
  {
    name: 'H.G. Wells',
    creatorQuery: '"H G Wells"',
    blurb: 'Time machines, aliens & sci-fi worlds',
  },
];

export interface AudiobookSectionDef {
  key: string;
  title: string;
  hint: string;
  /** Short label used by the quick genre filter pills at the top of the hub. */
  pillLabel: string;
  kind: AudiobookSectionKind;
  /** Raw Internet Archive advanced-search expression, preserving subject:/quote syntax. */
  rawFilter?: string;
  /** Progressive loading stage: sections 1-6 load first, 7-12 in the second batch. */
  batch: 1 | 2;
}

/** The 12 curated audiobook sections, in display order. */
export const AUDIOBOOK_SECTIONS: AudiobookSectionDef[] = [
  {
    key: 'trending',
    title: 'Trending & Most Downloaded Audiobooks',
    hint: 'Most-played full-length books right now',
    pillLabel: 'Trending',
    kind: 'books',
    batch: 1,
  },
  {
    key: 'crime',
    title: 'Crime & Detective Mysteries',
    hint: 'Whodunits, sleuths and classic cases',
    pillLabel: 'Crime & Mystery',
    kind: 'books',
    rawFilter: 'subject:(crime OR detective OR mystery)',
    batch: 1,
  },
  {
    key: 'suspense',
    title: 'Suspense & Thrillers',
    hint: 'Tense twists and edge-of-seat listens',
    pillLabel: 'Thrillers',
    kind: 'books',
    rawFilter: 'subject:(thriller OR suspense)',
    batch: 1,
  },
  {
    key: 'romance',
    title: 'Romance & Classic Love Stories',
    hint: 'Grand passions and slow-burn classics',
    pillLabel: 'Romance',
    kind: 'books',
    rawFilter: 'subject:(romance OR "love stories")',
    batch: 1,
  },
  {
    key: 'mindset',
    title: 'Self-Help, Philosophy & Mindset',
    hint: 'Wisdom, psychology and personal growth',
    pillLabel: 'Mindset & Philosophy',
    kind: 'books',
    rawFilter: 'subject:(philosophy OR psychology OR "self-help" OR conduct)',
    batch: 1,
  },
  {
    key: 'heritage',
    title: 'Bengali & Indian Heritage Classics',
    hint: 'Tagore, Vivekananda, epics and Indian classics',
    pillLabel: 'Indian Classics',
    kind: 'books',
    rawFilter:
      '(Tagore OR Vivekananda OR Mahabharata OR Ramayana OR Panchatantra OR India)',
    batch: 1,
  },
  {
    key: 'scifi',
    title: 'Sci-Fi & Fantasy Worlds',
    hint: 'Other worlds, time machines and magic',
    pillLabel: 'Sci-Fi & Fantasy',
    kind: 'books',
    rawFilter: 'subject:("science fiction" OR fantasy)',
    batch: 2,
  },
  {
    key: 'horror',
    title: 'Horror & Supernatural Tales',
    hint: 'Ghosts, gothic dread and dark fantasy',
    pillLabel: 'Horror',
    kind: 'books',
    rawFilter: 'subject:(horror OR ghost OR supernatural)',
    batch: 2,
  },
  {
    key: 'authors',
    title: 'Famous Authors Spotlight',
    hint: 'Tap an author to load every audiobook by them',
    pillLabel: 'Authors',
    kind: 'authors',
    batch: 2,
  },
  {
    key: 'adventure',
    title: 'Adventure & Survival',
    hint: 'High seas, wild frontiers and survival',
    pillLabel: 'Adventure',
    kind: 'books',
    rawFilter: 'subject:(adventure OR sea OR exploration)',
    batch: 2,
  },
  {
    key: 'history',
    title: 'History, Biographies & Strategy',
    hint: 'Real lives, battles and timeless strategy',
    pillLabel: 'History & Biography',
    kind: 'books',
    rawFilter: 'subject:(history OR biography OR war)',
    batch: 2,
  },
  {
    key: 'shortstories',
    title: 'Short Stories & Bedtime Listening',
    hint: 'Quick tales, fairy stories and fables',
    pillLabel: 'Short Stories',
    kind: 'books',
    rawFilter: 'subject:("short stories" OR fairy OR fables)',
    batch: 2,
  },
];

export interface AudiobookShelfData {
  key: string;
  title: string;
  hint: string;
  kind: AudiobookSectionKind;
  books: Playlist[];
  authors: AudiobookAuthor[];
  error?: string;
}

const AUDIOBOOK_SHELF_LIMIT = 18;
const AUDIOBOOK_AUTHOR_LIMIT = 200;

function archiveCuratedFilter(rawFilter: string | undefined): string {
  return rawFilter ? `(${rawFilter}) AND ${IA_AUDIO_COLLECTIONS}` : IA_AUDIO_COLLECTIONS;
}

async function loadAudiobookSection(
  def: AudiobookSectionDef,
  force: boolean,
): Promise<Playlist[]> {
  const cacheKey = `ia:shelf:${def.key}:v1:${AUDIOBOOK_SHELF_LIMIT}`;
  if (force) dropCache(cacheKey);
  return cached<Playlist[]>(
    cacheKey,
    Math.round(30 * MINUTE),
    async () => {
      const { docs } = await fetchArchiveAdvanced(
        archiveCuratedFilter(def.rawFilter),
        AUDIOBOOK_SHELF_LIMIT,
        'downloads desc',
      );
      const playlists = archiveDocsToPlaylists(docs);
      registerBundle({ playlists });
      return playlists;
    },
    { onHit: (playlists) => registerBundle({ playlists }) },
  );
}

/**
 * Loads one progressive batch of the audiobook hub.
 * Batch 1 = sections 1-6, batch 2 = sections 7-12. Queries within a batch run
 * with low concurrency so Internet Archive is never rate-limited.
 */
export async function getAudiobookShelvesBatch(
  batch: 1 | 2,
  force = false,
): Promise<AudiobookShelfData[]> {
  const defs = AUDIOBOOK_SECTIONS.filter((section) => section.batch === batch);
  return mapLimit(defs, 2, async (def) => {
    const base: AudiobookShelfData = {
      key: def.key,
      title: def.title,
      hint: def.hint,
      kind: def.kind,
      books: [],
      authors: def.kind === 'authors' ? AUDIOBOOK_AUTHORS : [],
    };
    if (def.kind === 'authors') return base;
    try {
      const books = await loadAudiobookSection(def, force);
      return { ...base, books };
    } catch (err) {
      return {
        ...base,
        error:
          err instanceof Error && err.message
            ? err.message
            : 'Internet Archive did not answer',
      };
    }
  });
}

/** Finds the known author profile matching a display name or slug. */
export function findAudiobookAuthor(name: string): AudiobookAuthor | undefined {
  const needle = name.trim().toLowerCase();
  if (!needle) return undefined;
  return (
    AUDIOBOOK_AUTHORS.find((entry) => entry.name.toLowerCase() === needle) ??
    AUDIOBOOK_AUTHORS.find((entry) => slugify(entry.name) === slugify(needle))
  );
}

/**
 * Loads all available audiobooks for one author. Tries the LibriVox / audio_books
 * collections first, then falls back to every MP3 audio item by that creator
 * (for authors whose works live in other Internet Archive collections).
 */
export async function getAudiobookAuthorBooks(
  name: string,
  force = false,
): Promise<Playlist[]> {
  const author = findAudiobookAuthor(name);
  const displayName = author?.name ?? cleanText(name);
  const creatorExpr =
    author?.creatorQuery ??
    scrubBrandName(displayName).replace(/[():"\\]/g, ' ').replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
  if (!creatorExpr) return [];
  const cacheKey = `ia:author:v1:${slugify(displayName)}:${AUDIOBOOK_AUTHOR_LIMIT}`;
  if (force) dropCache(cacheKey);
  return cached<Playlist[]>(
    cacheKey,
    Math.round(6 * HOUR),
    async () => {
      const collectionFilter = `creator:(${creatorExpr}) AND ${IA_AUDIO_COLLECTIONS}`;
      const primary = await fetchArchiveAdvanced(
        collectionFilter,
        AUDIOBOOK_AUTHOR_LIMIT,
        'downloads desc',
      );
      const playlists = archiveDocsToPlaylists(primary.docs);
      if (playlists.length < 4) {
        const broadFilter = `creator:(${creatorExpr}) AND ${IA_AUDIO_MP3}`;
        const broad = await fetchArchiveAdvanced(
          broadFilter,
          AUDIOBOOK_AUTHOR_LIMIT,
          'downloads desc',
        );
        const seenIds = new Set(playlists.map((book) => book.id));
        const seenTitles = new Set(playlists.map((book) => archiveTitleKey(book.title)));
        for (const book of archiveDocsToPlaylists(broad.docs)) {
          const key = archiveTitleKey(book.title);
          if (seenIds.has(book.id) || (key && seenTitles.has(key))) continue;
          seenIds.add(book.id);
          if (key) seenTitles.add(key);
          playlists.push(book);
        }
      }
      const sliced = playlists.slice(0, AUDIOBOOK_AUTHOR_LIMIT);
      registerBundle({ playlists: sliced });
      return sliced;
    },
    { onHit: (playlists) => registerBundle({ playlists }) },
  );
}

/** Loads another batch of live playlists for an expanded Home shelf. */
export async function getMoreHomePlaylists(page: number): Promise<Playlist[]> {
  const label = MORE_PLAYLIST_MOODS[Math.max(0, page) % MORE_PLAYLIST_MOODS.length];
  return getExplorePlaylists(label);
}

/** Loads another batch of live albums for an expanded Home shelf. */
export async function getMoreHomeAlbums(page: number): Promise<Album[]> {
  const query = MORE_ALBUM_QUERIES[Math.max(0, page) % MORE_ALBUM_QUERIES.length];
  return searchSaavnAlbums(query, 16);
}

/** Loads another batch of popular artists, skipping ids already on screen. */
export async function getMoreHomeArtists(excludeIds: string[] = []): Promise<Artist[]> {
  const exclude = new Set(excludeIds);
  const found = await mapLimit(
    EXTRA_ARTIST_NAMES,
    4,
    (name) => findHomeArtist(name),
  );
  const out: Artist[] = [];
  for (const artist of found) {
    if (!artist || exclude.has(artist.id)) continue;
    exclude.add(artist.id);
    out.push(artist);
  }
  if (out.length > 0) registerBundle({ artists: out });
  return out;
}

/** Loads more free audiobooks for the expanded Audiobooks shelf. */
export async function getMoreAudiobooks(): Promise<Playlist[]> {
  return searchAudiobooks('', 48);
}

export interface ExploreMood {
  label: string;
  query: string;
  altQuery: string;
}

export const EXPLORE_MOODS: ExploreMood[] = [
  { label: 'Hindi', query: 'Hindi songs playlist', altQuery: 'Hindi hits playlist' },
  { label: 'Punjabi', query: 'Punjabi songs playlist', altQuery: 'Punjabi hits playlist' },
  { label: 'Bengali', query: 'Bengali songs playlist', altQuery: 'Bengali hits playlist' },
  { label: 'Romantic', query: 'Romantic Bollywood playlist', altQuery: 'Romantic love songs playlist' },
  { label: 'One-Sided Love', query: 'One sided love songs playlist', altQuery: 'Unrequited love songs playlist' },
  { label: 'Sad', query: 'Sad songs playlist', altQuery: 'Heartbreak sad songs playlist' },
  { label: 'Lo-Fi', query: 'LoFi chill playlist', altQuery: 'Lofi study beats playlist' },
  { label: 'Party', query: 'Party hits playlist', altQuery: 'Bollywood party songs playlist' },
  { label: '90s Evergreen', query: '90s evergreen hits playlist', altQuery: '90s Bollywood classics playlist' },
  { label: 'English Pop', query: 'English pop hits playlist', altQuery: 'Pop hits playlist' },
];

export async function getExplorePlaylists(label: string): Promise<Playlist[]> {
  const mood = EXPLORE_MOODS.find((m) => m.label === label) ?? EXPLORE_MOODS[0];
  try {
    return await cached<Playlist[]>(
      `explore:${mood.label}:v1`,
      Math.round(10 * MINUTE),
      async () => {
        const [primary, alt] = await Promise.all([
          searchSaavnPlaylists(mood.query, 30, mood.label),
          searchSaavnPlaylists(mood.altQuery, 24, mood.label),
        ]);
        const seen = new Set<string>();
        const out: Playlist[] = [];
        for (const list of [primary, alt]) {
          for (const playlist of list) {
            if (seen.has(playlist.id)) continue;
            seen.add(playlist.id);
            out.push({ ...playlist, category: mood.label });
          }
        }
        if (out.length > 0) registerBundle({ playlists: out });
        return out.slice(0, 40);
      },
      { onHit: (playlists) => registerBundle({ playlists }) },
    );
  } catch {
    return [];
  }
}

export interface SearchAllResult {
  tracks: Track[];
  playlists: Playlist[];
  artists: Artist[];
  albums: Album[];
  youtube: Track[];
  audius: Track[];
  usedYouTube: boolean;
  usedAudius: boolean;
}

/** Unified "All" search across JioSaavn with automatic YouTube / Audius augmentation. */
export async function searchAllSources(query: string): Promise<SearchAllResult> {
  const q = query.trim();
  if (!q) {
    return { tracks: [], playlists: [], artists: [], albums: [], youtube: [], audius: [], usedYouTube: false, usedAudius: false };
  }
  const [tracks, playlists, artists, albums] = await Promise.all([
    searchSaavnSongs(q, 20),
    searchSaavnPlaylists(q, 12),
    searchSaavnArtists(q, 8),
    searchSaavnAlbums(q, 8),
  ]);
  const wantYouTube = shouldUseYouTubeFallback(q, tracks.length);
  const wantAudius = shouldUseAudius(q);
  const [youtube, audius] = await Promise.all([
    wantYouTube ? searchYouTube(q, 20) : Promise.resolve<Track[]>([]),
    wantAudius ? searchAudius(q, 20) : Promise.resolve<Track[]>([]),
  ]);
  return {
    tracks,
    playlists,
    artists,
    albums,
    youtube,
    audius,
    usedYouTube: wantYouTube && youtube.length > 0,
    usedAudius: wantAudius && audius.length > 0,
  };
}

/** Builds a never-ending "radio" queue of similar real tracks for Auto-Play Similar Songs. */
export async function getSimilarTracks(track: Track, excludeIds: string[] = [], limit = 12): Promise<Track[]> {
  const exclude = new Set<string>([track.id, ...excludeIds]);
  const picked: Track[] = [];
  const add = (list: Track[] | undefined) => {
    for (const t of list ?? []) {
      if (picked.length >= limit) return;
      if (!t || exclude.has(t.id) || picked.some((p) => p.id === t.id)) continue;
      picked.push(t);
    }
  };

  if (track.source === 'archive') {
    const sameBook = TRACKS.filter((t) => t.albumId === track.albumId).sort((a, b) => a.trackNo - b.trackNo);
    add(sameBook.filter((t) => t.trackNo > track.trackNo));
    return picked.slice(0, limit);
  }

  if (track.source === 'local') {
    add(TRACKS.filter((t) => t.source === 'local' && t.artistId === track.artistId));
    add(TRACKS.filter((t) => t.source === 'local'));
    return picked.slice(0, limit);
  }

  if (track.source === 'audius') {
    const genre = track.tags?.find((tag) => tag !== 'Audius') ?? '';
    add(await searchAudius(`${track.artist} ${genre}`.trim(), 20));
    if (picked.length < limit) add(await searchAudius(genre || 'electronic', 16));
    if (picked.length < limit) add(await searchSaavnSongs(`${track.artist} songs`, 14));
    return picked.slice(0, limit);
  }

  // JioSaavn + YouTube tracks: stay close to the song, then the artist, then YouTube.
  add(await searchSaavnSongs(`${track.title} ${track.artist}`.trim(), 12));
  if (picked.length < limit) add(await searchSaavnSongs(`${track.artist} songs`, 18));
  if (picked.length < limit) add(await searchYouTube(`${track.title} ${track.artist}`, 12));
  const genre = track.tags?.find((tag) => tag !== 'JioSaavn' && tag !== 'YouTube' && tag !== 'Viral Edits');
  if (picked.length < limit && genre) add(await searchSaavnSongs(`${genre} hits`, 14));
  return picked.slice(0, limit);
}

/* ----------------------------- fresh stream resolution (failover) ----------------------------- */

/**
 * Re-resolves playable stream URLs for a track whose candidates have all failed.
 * Returns a fresh list (possibly containing already-failed URLs) and updates the registry.
 */
export async function resolveTrackStreams(track: Track): Promise<StreamSource[]> {
  if (!track) return [];
  // Offline-first: a locally saved chapter/track always resolves to its
  // on-device blob URL before any network source is contacted.
  try {
    const offlineUrl = await getOfflineAudioUrl(track.id);
    if (offlineUrl) return [{ url: offlineUrl, quality: 'Offline · On device' }];
  } catch {
    /* fall through to the network sources */
  }
  if (track.source === 'local' || track.source === 'archive') return track.streams ?? [];

  if (track.source === 'youtube') {
    const videoId = track.sourceId ?? track.id.replace(/^yt-/, '');
    try {
      return await resolveYouTubeAudio(videoId, track);
    } catch {
      // Try finding another YouTube upload of the same song.
      try {
        const results = await searchYouTube(`${track.title} ${track.artist}`, 6);
        for (const candidate of results) {
          if (candidate.id === track.id) continue;
          try {
            const streams = await resolveYouTubeAudio(candidate.sourceId ?? candidate.id.replace(/^yt-/, ''), candidate);
            if (streams.length > 0) {
              registerBundle({ tracks: [{ ...track, streams }] });
              return streams;
            }
          } catch {
            /* try the next candidate */
          }
        }
      } catch {
        /* ignore */
      }
      return [];
    }
  }

  if (track.source === 'audius') {
    try {
      return await resolveAudiusTrack(track.sourceId ?? track.id.replace(/^audius-/, ''), track);
    } catch {
      return [];
    }
  }

  // JioSaavn (or unknown): refresh the song's own links, then search for a mirrored copy.
  const songId = track.sourceId ?? track.id;
  let fresh: Track | undefined;
  try {
    let data: any;
    try {
      data = await saavnGet(`/songs?id=${encodeURIComponent(songId)}`);
    } catch (err) {
      data = await saavnGet(`/songs/${encodeURIComponent(songId)}`);
      if (!data) throw err;
    }
    const mapped = mapSaavnSong(saavnObject(data));
    if (mapped?.track.streams?.length) {
      registerBundle({ tracks: [mapped.track], artists: mapped.artists, albums: [mapped.album] });
      fresh = mapped.track;
    }
  } catch {
    fresh = undefined;
  }

  if (!fresh) {
    try {
      const found = await rawSaavnSearchSongs(`${track.title} ${track.artist}`, 8);
      const list = found.tracks ?? [];
      const match =
        list.find((t) => t.id === track.id) ??
        list.find((t) => t.title.toLowerCase() === track.title.toLowerCase()) ??
        list[0];
      if (match?.streams?.length) fresh = match;
    } catch {
      fresh = undefined;
    }
  }

  if (fresh?.streams?.length) {
    registerBundle(ensureTrackBundle([{ ...track, streams: fresh.streams }]));
    return fresh.streams;
  }

  // Last resort: find the song on YouTube.
  try {
    const results = await searchYouTube(`${track.title} ${track.artist} song`, 5);
    for (const candidate of results) {
      try {
        const streams = await resolveYouTubeAudio(candidate.sourceId ?? candidate.id.replace(/^yt-/, ''), candidate);
        if (streams.length > 0) {
          registerBundle({ tracks: [{ ...track, streams }] });
          return streams;
        }
      } catch {
        /* next */
      }
    }
  } catch {
    /* ignore */
  }
  return [];
}
