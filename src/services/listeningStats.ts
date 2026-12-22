/**
 * Real-time listening stats + "Your Sound Story" engine for Swar.
 *
 * - Pure, immutable update helpers (`recordListeningSeconds`, `recordTrackPlay`)
 *   that the store calls from playback events.
 * - Local persistence (`midnight-villain-listening-stats-v1`) and cloud-safe
 *   normalisation / merging for the Firestore library document.
 * - Snapshot builders for the Weekly / Monthly / Yearly story deck. Real stats
 *   stay empty until the listener plays something; a deterministic sample is
 *   available only as an explicit preview, never as seeded user history.
 */
import {
  TRACKS,
  artForId,
  artForTrack,
  artistsById,
  playlistsById,
} from '../data/catalog';
import type {
  Art,
  ArtKind,
  Playlist,
  SourceKind,
  StreamSource,
  Track,
} from '../types';

export const LISTENING_STATS_KEY = 'midnight-villain-listening-stats-v1';
export const STATS_VERSION = 1 as const;

/* ------------------------------------------------------------------ */
/*  Public types                                                       */
/* ------------------------------------------------------------------ */

export type StoryTimeframe = 'week' | 'month' | 'year';
export type MoodId = 'romantic' | 'chill' | 'upbeat' | 'spoken';
export type TimeOfDayId = 'morning' | 'afternoon' | 'evening' | 'lateNight';
export type StoryPersonaId =
  | 'midnight-melancholic'
  | 'repeat-loyalist'
  | 'story-explorer'
  | 'vibe-curator';

/** A playable snapshot of a song: display fields + original stream/track metadata. */
export interface StoryTrack {
  id: string;
  title: string;
  artist: string;
  /** Real cover/artwork URL when the source provided one. */
  cover?: string;
  /** Local fallback art (palette + geometry). */
  art: Art;
  artistId?: string;
  albumId?: string;
  album?: string;
  duration?: number;
  trackNo?: number;
  source?: SourceKind;
  sourceId?: string;
  streams?: StreamSource[];
  sourceUrl?: string;
  language?: string;
  year?: string;
  tags?: string[];
  popularity?: number;
}

export interface StorySongEntry extends StoryTrack {
  plays: number;
  seconds: number;
}

export interface StoryArtistEntry {
  key: string;
  name: string;
  artistId?: string;
  cover?: string;
  art: Art;
  plays: number;
  seconds: number;
}

export interface StoryAudiobookEntry {
  id: string;
  title: string;
  author: string;
  cover?: string;
  art: Art;
  plays: number;
  seconds: number;
}

export interface BucketStats {
  secondsListened: number;
  tracksPlayed: number;
  audiobooksPlayed: number;
  timeOfDay: Record<TimeOfDayId, number>;
  moods: Record<MoodId, number>;
  songs: Record<string, StorySongEntry>;
  artists: Record<string, StoryArtistEntry>;
  audiobooks: Record<string, StoryAudiobookEntry>;
}

export interface ListeningStats {
  version: typeof STATS_VERSION;
  /** Local calendar days (`YYYY-MM-DD`) — resets at local midnight. */
  days: Record<string, BucketStats>;
  /** ISO weeks (`YYYY-Www`). */
  weeks: Record<string, BucketStats>;
  /** Calendar months (`YYYY-MM`). */
  months: Record<string, BucketStats>;
  /** Calendar years (`YYYY`). */
  years: Record<string, BucketStats>;
  /** Milestone keys already celebrated, so each toast appears once. */
  milestones: string[];
  updatedAt: number;
}

export interface MilestoneHit {
  key: string;
  kind: 'minutes' | 'streak';
  value: number;
  message: string;
}

export interface StorySnapshot {
  timeframe: StoryTimeframe;
  /** 'This Week' | 'This Month' | '2026 Yearly' */
  label: string;
  /** 'Dec 15 – Dec 21' | 'December 2026' | '2026' */
  rangeLabel: string;
  secondsListened: number;
  minutesListened: number;
  tracksPlayed: number;
  audiobooksPlayed: number;
  totalPlays: number;
  topSongs: StorySongEntry[];
  topArtists: StoryArtistEntry[];
  topAudiobooks: StoryAudiobookEntry[];
  topSong: StorySongEntry | null;
  topArtist: StoryArtistEntry | null;
  topAudiobook: StoryAudiobookEntry | null;
  timeOfDay: Record<TimeOfDayId, number>;
  peakTimeOfDay: TimeOfDayId;
  peakTimeOfDayShare: number;
  moods: Record<MoodId, number>;
  dominantMood: MoodId;
  dominantMoodShare: number;
  persona: StoryPersonaId;
  personaTitle: string;
  personaEmoji: string;
  personaBlurb: string;
  streakDays: number;
  activeDays: number;
  periodDays: number;
  hasData: boolean;
  comparison: string;
  updatedAt: number;
}

/* ------------------------------------------------------------------ */
/*  Constants & metadata                                               */
/* ------------------------------------------------------------------ */

const DAY_LIMIT = 45;
const WEEK_LIMIT = 16;
const MONTH_LIMIT = 18;
const YEAR_LIMIT = 4;
const SONG_LIMIT = 24;
const ARTIST_LIMIT = 18;
const AUDIOBOOK_LIMIT = 12;
const STREAM_META_LIMIT = 4;
const MILESTONE_LIMIT = 600;

export const DAILY_MINUTE_MILESTONES = [30, 60, 90, 120, 180, 240, 300, 360, 480, 600] as const;
export const STREAK_MILESTONES = [3, 7, 14, 30, 50, 100, 200, 365] as const;

export const MOOD_ORDER: readonly MoodId[] = ['romantic', 'chill', 'upbeat', 'spoken'];

export const MOOD_META: Record<MoodId, { label: string; emoji: string; blurb: string }> = {
  romantic: {
    label: 'Romantic & Soulful',
    emoji: '💜',
    blurb: 'Heart-first melodies and lyrics that feel personal.',
  },
  chill: {
    label: 'Chill & Lo-Fi',
    emoji: '🌙',
    blurb: 'Soft, unhurried sounds for slow evenings and focus.',
  },
  upbeat: {
    label: 'Upbeat & Viral',
    emoji: '⚡',
    blurb: 'High-energy hooks, remixes and songs built to move.',
  },
  spoken: {
    label: 'Literary & Spoken',
    emoji: '📖',
    blurb: 'Audiobooks, stories and words that stay with you.',
  },
};

export const TIME_OF_DAY_ORDER: readonly TimeOfDayId[] = [
  'morning',
  'afternoon',
  'evening',
  'lateNight',
];

export const TIME_OF_DAY_META: Record<
  TimeOfDayId,
  { label: string; short: string; range: string; emoji: string }
> = {
  morning: { label: 'Morning', short: 'AM', range: '5 AM – 11 AM', emoji: '🌤️' },
  afternoon: { label: 'Afternoon', short: 'PM', range: '12 PM – 4 PM', emoji: '☀️' },
  evening: { label: 'Evening', short: 'Eve', range: '5 PM – 9 PM', emoji: '🌆' },
  lateNight: { label: 'Late Night', short: 'Late', range: '10 PM – 4 AM', emoji: '🌙' },
};

export const PERSONA_META: Record<
  StoryPersonaId,
  { title: string; emoji: string; blurb: string }
> = {
  'midnight-melancholic': {
    title: 'The Midnight Melancholic',
    emoji: '🌙',
    blurb: 'You do your deepest feeling after dark — soulful songs hit hardest at midnight.',
  },
  'repeat-loyalist': {
    title: 'The Repeat Loyalist',
    emoji: '🔁',
    blurb: 'When a song gets you, it really gets you. You press play again and again on your favourites.',
  },
  'story-explorer': {
    title: 'The Story Explorer',
    emoji: '📖',
    blurb: 'Chapters, voices and stories are your soundtrack — your library is as much literature as music.',
  },
  'vibe-curator': {
    title: 'The Vibe Curator',
    emoji: '🎧',
    blurb: 'You keep the mood moving with a wide, carefully tuned mix of sounds and artists.',
  },
};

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

const SOURCE_KINDS: readonly SourceKind[] = ['jiosaavn', 'youtube', 'audius', 'archive', 'local'];

/* ------------------------------------------------------------------ */
/*  Date & period keys                                                 */
/* ------------------------------------------------------------------ */

export function dayKey(at: number | Date): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

export function monthKey(at: number | Date): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function yearKey(at: number | Date): string {
  return String(new Date(at).getFullYear());
}

/** ISO-8601 week key (`YYYY-Www`), Monday-first, computed in local time. */
export function isoWeekKey(at: number | Date): string {
  const source = new Date(at);
  const d = new Date(Date.UTC(source.getFullYear(), source.getMonth(), source.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function timeOfDayForHour(hour: number): TimeOfDayId {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'lateNight';
}

/** Monday (local noon) of the ISO week containing `at`. */
function mondayOfWeek(at: number): Date {
  const date = new Date(at);
  const offset = (date.getDay() + 6) % 7;
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - offset, 12);
  return monday;
}

/* ------------------------------------------------------------------ */
/*  Mood / audiobook / artist classification                           */
/* ------------------------------------------------------------------ */

const MOOD_KEYWORDS: Record<MoodId, string[]> = {
  romantic: [
    'love', 'loves', 'loving', 'pyaar', 'pyar', 'ishq', 'mohabbat', 'romance', 'romantic', 'dil',
    'heart', 'hearts', 'soul', 'soulful', 'sad', 'sadness', 'breakup', 'heartbreak', 'aashiqui',
    'ashiqui', 'ghazal', 'yaad', 'yaadein', 'tere', 'teri', 'tum', 'tujhe', 'tujh', 'mera', 'meri',
    'kabhi', 'bewafa', 'intezaar', 'judai', 'tanha', 'alone', 'missing', 'forever', 'darling',
    'jaan', 'sanam', 'humsafar', 'kinara', 'raah', 'naina', 'ankhon', 'aankhein', 'chand', 'sitara',
    'rehna', 'prem', 'prema', 'bhalobasha', 'valobasha', 'mon', 'bhalo', 'kadhal', 'kaadhal',
  ],
  chill: [
    'lofi', 'lo-fi', 'chill', 'chilled', 'acoustic', 'sleep', 'rain', 'calm', 'ambient', 'slow',
    'soft', 'dream', 'dreamy', 'moon', 'moonlight', 'midnight', 'jazz', 'piano', 'instrumental',
    'relax', 'relaxing', 'peace', 'peaceful', 'lullaby', 'breeze', 'hawa', 'dheere', 'slowed',
    'reverb', 'coffee', 'study', 'focus', 'lounge', 'sukoon', 'sukoon', 'shaam', 'sham',
  ],
  upbeat: [
    'dance', 'party', 'remix', 'dj', 'beat', 'beats', 'bass', 'club', 'edm', 'viral', 'trending',
    'trend', 'upbeat', 'energy', 'energetic', 'hiphop', 'hip-hop', 'rap', 'rock', 'dhol', 'bhangra',
    'garba', 'masala', 'naach', 'nach', 'jhoom', 'celebration', 'festival', 'holi', 'anthem',
    'banger', 'bop', 'groove', 'disco', 'pop', 'gym', 'workout', 'run', 'running',
  ],
  spoken: [
    'audiobook', 'spoken', 'poetry', 'poem', 'poems', 'story', 'stories', 'speech', 'chapter',
    'chapters', 'novel', 'book', 'books', 'literature', 'podcast', 'essay', 'essays', 'lecture',
    'memoir', 'shayari', 'kobita', 'kahani', 'kahaniyan', 'drama', 'play',
  ],
};

function normalizeText(value: string): string {
  return ` ${value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim()} `;
}

/** True when the track is an audiobook chapter (Internet Archive / spoken-word uploads). */
export function isAudiobookTrack(track: { tags?: string[]; source?: SourceKind }): boolean {
  const tags = (track.tags ?? []).join(' ').toLowerCase();
  return /audiobook|spoken\s*word/.test(tags);
}

/** Heuristic mood/vibe for a track from its title, album, artist, tags and source. */
export function classifyTrackMood(track: {
  title?: string;
  album?: string;
  artist?: string;
  tags?: string[];
  source?: SourceKind;
}): MoodId {
  if (isAudiobookTrack(track)) return 'spoken';
  const words = normalizeText(
    [track.title ?? '', track.album ?? '', track.artist ?? '', ...(track.tags ?? [])].join(' '),
  );
  const scores: Record<MoodId, number> = { romantic: 0, chill: 0, upbeat: 0, spoken: 0 };
  for (const mood of MOOD_ORDER) {
    for (const word of MOOD_KEYWORDS[mood]) {
      if (words.includes(` ${word} `)) scores[mood] += word.length > 5 ? 2 : 1;
    }
  }
  const tags = normalizeText((track.tags ?? []).join(' '));
  const tagSignal = (pattern: RegExp, mood: MoodId, weight: number) => {
    if (pattern.test(tags)) scores[mood] += weight;
  };
  tagSignal(/audiobook|spoken|poetry|literature/, 'spoken', 6);
  tagSignal(/lofi|lo fi|chill|acoustic|ambient|sleep|relax/, 'chill', 4);
  tagSignal(/remix|party|dance|edm|club|viral|upbeat|hip hop|rap|rock/, 'upbeat', 4);
  tagSignal(/romantic|love|soul|ghazal|sad|heartbreak/, 'romantic', 4);

  // Tie-break order: explicit spoken books, then high-energy, chill, and the
  // romantic/soulful default that most film music falls into.
  const priority: MoodId[] = ['spoken', 'upbeat', 'chill', 'romantic'];
  let best: MoodId = 'romantic';
  let bestScore = 0;
  for (const mood of priority) {
    if (scores[mood] > bestScore) {
      best = mood;
      bestScore = scores[mood];
    }
  }
  return best;
}

function safeArt(value: unknown, fallbackSeed: string, fallbackSrc?: string): Art {
  if (value && typeof value === 'object') {
    const v = value as { kind?: unknown; palette?: unknown; src?: unknown };
    if (
      typeof v.kind === 'string' &&
      (ART_KINDS as readonly string[]).includes(v.kind) &&
      typeof v.palette === 'number' &&
      Number.isFinite(v.palette)
    ) {
      const art: Art = { kind: v.kind as ArtKind, palette: Math.abs(Math.round(v.palette)) % 8 };
      if (typeof v.src === 'string' && v.src) art.src = v.src;
      return art;
    }
  }
  const src = fallbackSrc || undefined;
  return artForId(fallbackSeed, src);
}

function sanitizeStreams(value: unknown): StreamSource[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const out: StreamSource[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as { url?: unknown; quality?: unknown };
    if (typeof item.url !== 'string' || !/^(https?:\/\/|blob:)/i.test(item.url)) continue;
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    const stream: StreamSource = { url: item.url };
    if (typeof item.quality === 'string' && item.quality) stream.quality = item.quality.slice(0, 40);
    out.push(stream);
    if (out.length >= STREAM_META_LIMIT) break;
  }
  return out.length > 0 ? out : undefined;
}

/** Converts a live catalog track into the compact, playable shape stored in stats. */
export function toStorySong(track: Track): StoryTrack {
  const song: StoryTrack = {
    id: track.id,
    title: track.title,
    artist: track.artist,
    art: artForTrack(track),
  };
  if (track.artwork) song.cover = track.artwork;
  if (track.artistId) song.artistId = track.artistId;
  if (track.albumId) song.albumId = track.albumId;
  if (track.album) song.album = track.album;
  if (Number.isFinite(track.duration) && track.duration > 0) song.duration = Math.round(track.duration);
  if (Number.isFinite(track.trackNo) && track.trackNo > 0) song.trackNo = Math.floor(track.trackNo);
  if (track.source && SOURCE_KINDS.includes(track.source)) song.source = track.source;
  if (track.sourceId) song.sourceId = track.sourceId;
  const streams = sanitizeStreams(track.streams);
  if (streams) song.streams = streams;
  if (track.sourceUrl) song.sourceUrl = track.sourceUrl;
  if (track.language) song.language = track.language;
  if (track.year) song.year = track.year;
  if (track.tags?.length) song.tags = track.tags.slice(0, 8);
  if (typeof track.popularity === 'number' && Number.isFinite(track.popularity)) {
    song.popularity = track.popularity;
  }
  return song;
}

/** Rebuilds a playable catalog `Track` from a story song snapshot. */
export function storySongToTrack(song: StoryTrack): Track {
  const track: Track = {
    id: song.id,
    title: song.title || 'Unknown title',
    artistId: song.artistId || `story-artist-${slug(song.artist || 'unknown')}`,
    artist: song.artist || 'Unknown artist',
    albumId: song.albumId || `story-album-${song.id}`,
    album: song.album || '',
    duration: song.duration && song.duration > 0 ? song.duration : 0,
    trackNo: song.trackNo && song.trackNo > 0 ? song.trackNo : 1,
    tags: song.tags ? [...song.tags] : [],
  };
  if (song.cover) track.artwork = song.cover;
  if (song.source) track.source = song.source;
  if (song.sourceId) track.sourceId = song.sourceId;
  const streams = sanitizeStreams(song.streams);
  if (streams) track.streams = streams;
  if (song.sourceUrl) track.sourceUrl = song.sourceUrl;
  if (song.language) track.language = song.language;
  if (song.year) track.year = song.year;
  if (typeof song.popularity === 'number') track.popularity = song.popularity;
  return track;
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'unknown';
}

function artistKeyFor(track: Pick<Track, 'artistId' | 'artist'>): string {
  if (track.artistId) return `id:${track.artistId}`;
  return `name:${slug(track.artist || 'unknown')}`;
}

function toArtistEntry(track: Track): StoryArtistEntry {
  const live = artistsById[track.artistId];
  const entry: StoryArtistEntry = {
    key: artistKeyFor(track),
    name: track.artist || live?.name || 'Unknown artist',
    art: safeArt(live?.art, `artist:${track.artistId || track.artist}`, live?.art?.src),
    plays: 0,
    seconds: 0,
  };
  if (track.artistId) entry.artistId = track.artistId;
  const cover = live?.art?.src;
  if (cover) entry.cover = cover;
  return entry;
}

/* ------------------------------------------------------------------ */
/*  Buckets                                                            */
/* ------------------------------------------------------------------ */

function emptyTimeOfDay(): Record<TimeOfDayId, number> {
  return { morning: 0, afternoon: 0, evening: 0, lateNight: 0 };
}

function emptyMoods(): Record<MoodId, number> {
  return { romantic: 0, chill: 0, upbeat: 0, spoken: 0 };
}

export function createBucket(): BucketStats {
  return {
    secondsListened: 0,
    tracksPlayed: 0,
    audiobooksPlayed: 0,
    timeOfDay: emptyTimeOfDay(),
    moods: emptyMoods(),
    songs: {},
    artists: {},
    audiobooks: {},
  };
}

function cloneBucket(bucket: BucketStats): BucketStats {
  return {
    secondsListened: bucket.secondsListened,
    tracksPlayed: bucket.tracksPlayed,
    audiobooksPlayed: bucket.audiobooksPlayed,
    timeOfDay: { ...bucket.timeOfDay },
    moods: { ...bucket.moods },
    songs: { ...bucket.songs },
    artists: { ...bucket.artists },
    audiobooks: { ...bucket.audiobooks },
  };
}

export function createEmptyListeningStats(): ListeningStats {
  return {
    version: STATS_VERSION,
    days: {},
    weeks: {},
    months: {},
    years: {},
    milestones: [],
    updatedAt: 0,
  };
}

interface ListeningContext {
  mood: MoodId;
  tod: TimeOfDayId;
}

/**
 * Adds `seconds` of listening (and optionally one counted play) to a bucket.
 * Daily buckets skip the chart maps so day history stays lightweight.
 */
function applyToBucket(
  bucket: BucketStats,
  seconds: number,
  track: Track | null,
  context: ListeningContext | null,
  countPlay: boolean,
  withCharts: boolean,
): void {
  bucket.secondsListened += seconds;
  if (context) {
    bucket.timeOfDay[context.tod] += seconds;
    bucket.moods[context.mood] += seconds;
  }
  if (!track) return;

  if (isAudiobookTrack(track)) {
    if (countPlay) bucket.audiobooksPlayed += 1;
    if (!withCharts) return;
    const bookId = track.albumId || track.id;
    const prev = bucket.audiobooks[bookId];
    const next: StoryAudiobookEntry = {
      id: bookId,
      title: track.album || prev?.title || track.title,
      author: track.artist || prev?.author || 'Unknown author',
      art: prev?.art ?? artForId(`audiobook:${bookId}`, track.artwork),
      plays: (prev?.plays ?? 0) + (countPlay ? 1 : 0),
      seconds: (prev?.seconds ?? 0) + seconds,
    };
    const cover = track.artwork || prev?.cover;
    if (cover) next.cover = cover;
    bucket.audiobooks[bookId] = next;
    return;
  }

  if (countPlay) bucket.tracksPlayed += 1;
  if (!withCharts) return;

  const prevSong = bucket.songs[track.id];
  const fresh = toStorySong(track);
  bucket.songs[track.id] = {
    ...(prevSong ?? fresh),
    ...fresh,
    // Keep a previously captured cover if the live track temporarily lost its artwork.
    ...(fresh.cover || !prevSong?.cover ? {} : { cover: prevSong.cover }),
    plays: (prevSong?.plays ?? 0) + (countPlay ? 1 : 0),
    seconds: (prevSong?.seconds ?? 0) + seconds,
  };

  const freshArtist = toArtistEntry(track);
  const prevArtist = bucket.artists[freshArtist.key];
  bucket.artists[freshArtist.key] = {
    ...(prevArtist ?? freshArtist),
    ...freshArtist,
    ...(freshArtist.cover || !prevArtist?.cover ? {} : { cover: prevArtist.cover }),
    plays: (prevArtist?.plays ?? 0) + (countPlay ? 1 : 0),
    seconds: (prevArtist?.seconds ?? 0) + seconds,
  };
}

function pruneChartEntries<T extends { plays: number; seconds: number }>(
  record: Record<string, T>,
  limit: number,
): Record<string, T> {
  const entries = Object.entries(record);
  if (entries.length <= limit) return record;
  entries.sort((a, b) => b[1].plays - a[1].plays || b[1].seconds - a[1].seconds);
  return Object.fromEntries(entries.slice(0, limit));
}

function pruneBucket(bucket: BucketStats, withCharts: boolean): BucketStats {
  if (!withCharts) return bucket;
  const next = cloneBucket(bucket);
  next.songs = pruneChartEntries(next.songs, SONG_LIMIT);
  next.artists = pruneChartEntries(next.artists, ARTIST_LIMIT);
  next.audiobooks = pruneChartEntries(next.audiobooks, AUDIOBOOK_LIMIT);
  return next;
}

/** Keeps the newest `limit` keys (all period keys sort chronologically as strings). */
function pruneBucketMap(
  map: Record<string, BucketStats>,
  limit: number,
  withCharts: boolean,
): Record<string, BucketStats> {
  const keys = Object.keys(map).sort().reverse();
  const out: Record<string, BucketStats> = {};
  for (const key of keys.slice(0, limit)) {
    // Re-insert in ascending order so persisted JSON reads chronologically.
    out[key] = pruneBucket(map[key], withCharts);
  }
  return out;
}

function finalizeStats(state: ListeningStats): ListeningStats {
  const milestones = Array.from(new Set(state.milestones)).slice(-MILESTONE_LIMIT);
  return {
    version: STATS_VERSION,
    days: pruneBucketMap(state.days, DAY_LIMIT, false),
    weeks: pruneBucketMap(state.weeks, WEEK_LIMIT, true),
    months: pruneBucketMap(state.months, MONTH_LIMIT, true),
    years: pruneBucketMap(state.years, YEAR_LIMIT, true),
    milestones,
    updatedAt: state.updatedAt,
  };
}

/* ------------------------------------------------------------------ */
/*  Streak & milestones                                                */
/* ------------------------------------------------------------------ */

function hasListeningOn(day: BucketStats | undefined): boolean {
  return Boolean(day && day.secondsListened >= 1);
}

/**
 * Consecutive days with listening. Today counts when it already has activity;
 * otherwise the streak stays alive through today if yesterday was active.
 */
export function computeStreak(stats: ListeningStats, now: number = Date.now()): number {
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);
  if (!hasListeningOn(stats.days[dayKey(cursor)])) {
    cursor.setDate(cursor.getDate() - 1);
  }
  let streak = 0;
  // 5 years of safety bound; chart pruning keeps real streaks far shorter.
  while (streak < 1900 && hasListeningOn(stats.days[dayKey(cursor)])) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Counts `seconds` of active playback at `at` into today / this ISO week /
 * this month / this year, along with habits and charts, and reports any daily
 * milestone (minutes listened or streak) reached for the first time.
 */
export function recordListeningSeconds(
  state: ListeningStats,
  input: { at: number; seconds: number; track: Track | null },
): { state: ListeningStats; milestones: MilestoneHit[] } {
  const at = Number.isFinite(input.at) ? input.at : Date.now();
  const rawSeconds = Number.isFinite(input.seconds) ? input.seconds : 1;
  const seconds = Math.max(1, Math.round(rawSeconds));
  const date = new Date(at);
  const dKey = dayKey(date);
  const wKey = isoWeekKey(date);
  const mKey = monthKey(date);
  const yKey = yearKey(date);
  const track = input.track;
  const context: ListeningContext | null = track
    ? { mood: classifyTrackMood(track), tod: timeOfDayForHour(date.getHours()) }
    : null;

  const days = { ...state.days };
  const weeks = { ...state.weeks };
  const months = { ...state.months };
  const years = { ...state.years };
  const milestones = [...state.milestones];

  const prevDay = state.days[dKey];
  const prevStreak = computeStreak(state, at);

  const bump = (
    map: Record<string, BucketStats>,
    key: string,
    withCharts: boolean,
  ): BucketStats => {
    const bucket = cloneBucket(map[key] ?? createBucket());
    applyToBucket(bucket, seconds, track, context, false, withCharts);
    map[key] = bucket;
    return bucket;
  };

  const dayBucket = bump(days, dKey, false);
  bump(weeks, wKey, true);
  bump(months, mKey, true);
  bump(years, yKey, true);

  const hits: MilestoneHit[] = [];
  const beforeMin = (prevDay?.secondsListened ?? 0) / 60;
  const afterMin = dayBucket.secondsListened / 60;
  for (const minutes of DAILY_MINUTE_MILESTONES) {
    if (beforeMin < minutes && afterMin >= minutes) {
      const key = `min:${dKey}:${minutes}`;
      if (milestones.includes(key)) continue;
      milestones.push(key);
      hits.push({
        key,
        kind: 'minutes',
        value: minutes,
        message: `✨ ${minutes} minutes listened today — your Sound Story is taking shape!`,
      });
    }
  }

  const nextStreak = computeStreak({ ...state, days }, at);
  if (nextStreak > prevStreak) {
    for (const daysCount of STREAK_MILESTONES) {
      if (prevStreak < daysCount && nextStreak >= daysCount) {
        const key = `streak:${dKey}:${daysCount}`;
        if (milestones.includes(key)) continue;
        milestones.push(key);
        hits.push({
          key,
          kind: 'streak',
          value: daysCount,
          message: `🔥 ${daysCount}-day listening streak unlocked — keep the midnight vibe going!`,
        });
      }
    }
  }

  const next = finalizeStats({
    version: STATS_VERSION,
    days,
    weeks,
    months,
    years,
    milestones,
    updatedAt: at,
  });
  return { state: next, milestones: hits };
}

/** Counts one play (song or audiobook) the moment playback actually starts. */
export function recordTrackPlay(
  state: ListeningStats,
  track: Track,
  at: number = Date.now(),
): ListeningStats {
  const date = new Date(at);
  const dKey = dayKey(date);
  const wKey = isoWeekKey(date);
  const mKey = monthKey(date);
  const yKey = yearKey(date);

  const days = { ...state.days };
  const weeks = { ...state.weeks };
  const months = { ...state.months };
  const years = { ...state.years };

  const bump = (
    map: Record<string, BucketStats>,
    key: string,
    withCharts: boolean,
  ): BucketStats => {
    const bucket = cloneBucket(map[key] ?? createBucket());
    applyToBucket(bucket, 0, track, null, true, withCharts);
    map[key] = bucket;
    return bucket;
  };

  bump(days, dKey, false);
  bump(weeks, wKey, true);
  bump(months, mKey, true);
  bump(years, yKey, true);

  return finalizeStats({
    version: STATS_VERSION,
    days,
    weeks,
    months,
    years,
    milestones: state.milestones,
    updatedAt: Math.max(state.updatedAt, at),
  });
}

/* ------------------------------------------------------------------ */
/*  Normalisation & merging (localStorage + Firestore)                 */
/* ------------------------------------------------------------------ */

function asCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : 0;
}

function normalizeStreams(value: unknown): StreamSource[] | undefined {
  return sanitizeStreams(value);
}

function normalizeStorySong(raw: unknown): StorySongEntry | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (typeof raw.title !== 'string') return null;
  const song: StorySongEntry = {
    id: raw.id,
    title: raw.title.slice(0, 200),
    artist: typeof raw.artist === 'string' ? raw.artist.slice(0, 160) : '',
    art: safeArt(raw.art, `track:${raw.id}`),
    plays: asCount(raw.plays),
    seconds: asCount(raw.seconds),
  };
  if (typeof raw.cover === 'string' && raw.cover) song.cover = raw.cover;
  if (typeof raw.artistId === 'string' && raw.artistId) song.artistId = raw.artistId;
  if (typeof raw.albumId === 'string' && raw.albumId) song.albumId = raw.albumId;
  if (typeof raw.album === 'string' && raw.album) song.album = raw.album.slice(0, 200);
  if (typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration > 0) {
    song.duration = Math.round(raw.duration);
  }
  if (typeof raw.trackNo === 'number' && Number.isFinite(raw.trackNo) && raw.trackNo > 0) {
    song.trackNo = Math.floor(raw.trackNo);
  }
  if (typeof raw.source === 'string' && SOURCE_KINDS.includes(raw.source as SourceKind)) {
    song.source = raw.source as SourceKind;
  }
  if (typeof raw.sourceId === 'string' && raw.sourceId) song.sourceId = raw.sourceId;
  const streams = normalizeStreams(raw.streams);
  if (streams) song.streams = streams;
  if (typeof raw.sourceUrl === 'string' && raw.sourceUrl) song.sourceUrl = raw.sourceUrl;
  if (typeof raw.language === 'string' && raw.language) song.language = raw.language;
  if (typeof raw.year === 'string' && raw.year) song.year = raw.year;
  if (Array.isArray(raw.tags)) {
    const tags = raw.tags.filter((tag): tag is string => typeof tag === 'string' && Boolean(tag));
    if (tags.length > 0) song.tags = tags.slice(0, 8);
  }
  if (typeof raw.popularity === 'number' && Number.isFinite(raw.popularity)) {
    song.popularity = raw.popularity;
  }
  return song;
}

function normalizeArtistEntry(raw: unknown): StoryArtistEntry | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.name !== 'string' || !raw.name) return null;
  const key =
    typeof raw.key === 'string' && raw.key
      ? raw.key
      : `name:${slug(raw.name)}`;
  const entry: StoryArtistEntry = {
    key,
    name: raw.name.slice(0, 160),
    art: safeArt(raw.art, `artist:${raw.name}`),
    plays: asCount(raw.plays),
    seconds: asCount(raw.seconds),
  };
  if (typeof raw.artistId === 'string' && raw.artistId) entry.artistId = raw.artistId;
  if (typeof raw.cover === 'string' && raw.cover) entry.cover = raw.cover;
  return entry;
}

function normalizeAudiobookEntry(raw: unknown): StoryAudiobookEntry | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (typeof raw.title !== 'string') return null;
  const entry: StoryAudiobookEntry = {
    id: raw.id,
    title: raw.title.slice(0, 200),
    author: typeof raw.author === 'string' ? raw.author.slice(0, 160) : '',
    art: safeArt(raw.art, `audiobook:${raw.id}`),
    plays: asCount(raw.plays),
    seconds: asCount(raw.seconds),
  };
  if (typeof raw.cover === 'string' && raw.cover) entry.cover = raw.cover;
  return entry;
}

function normalizeCountMap<K extends string>(
  raw: unknown,
  keys: readonly K[],
): Record<K, number> {
  const out = {} as Record<K, number>;
  const source = isRecord(raw) ? raw : {};
  for (const key of keys) out[key] = asCount(source[key]);
  return out;
}

function normalizeBucket(raw: unknown, withCharts: boolean): BucketStats {
  const source = isRecord(raw) ? raw : {};
  const bucket: BucketStats = {
    secondsListened: asCount(source.secondsListened),
    tracksPlayed: asCount(source.tracksPlayed),
    audiobooksPlayed: asCount(source.audiobooksPlayed),
    timeOfDay: normalizeCountMap(source.timeOfDay, TIME_OF_DAY_ORDER),
    moods: normalizeCountMap(source.moods, MOOD_ORDER),
    songs: {},
    artists: {},
    audiobooks: {},
  };
  if (!withCharts) return bucket;
  if (isRecord(source.songs)) {
    for (const rawSong of Object.values(source.songs)) {
      const song = normalizeStorySong(rawSong);
      if (song) bucket.songs[song.id] = song;
    }
  }
  if (isRecord(source.artists)) {
    for (const rawArtist of Object.values(source.artists)) {
      const artist = normalizeArtistEntry(rawArtist);
      if (artist) bucket.artists[artist.key] = artist;
    }
  }
  if (isRecord(source.audiobooks)) {
    for (const rawBook of Object.values(source.audiobooks)) {
      const book = normalizeAudiobookEntry(rawBook);
      if (book) bucket.audiobooks[book.id] = book;
    }
  }
  return bucket;
}

function normalizeBucketMap(
  raw: unknown,
  keyPattern: RegExp,
  limit: number,
  withCharts: boolean,
): Record<string, BucketStats> {
  if (!isRecord(raw)) return {};
  const keys = Object.keys(raw)
    .filter((key) => keyPattern.test(key))
    .sort()
    .slice(-limit);
  const out: Record<string, BucketStats> = {};
  for (const key of keys) {
    const bucket = normalizeBucket(raw[key], withCharts);
    out[key] = withCharts ? pruneBucket(bucket, true) : bucket;
  }
  return out;
}

/** Coerces local or Firestore data into a safe, trimmed `ListeningStats`. */
export function normalizeListeningStats(raw: unknown): ListeningStats {
  if (!isRecord(raw)) return createEmptyListeningStats();
  const milestones = Array.isArray(raw.milestones)
    ? Array.from(
        new Set(raw.milestones.filter((item): item is string => typeof item === 'string' && Boolean(item))),
      ).slice(-MILESTONE_LIMIT)
    : [];
  return {
    version: STATS_VERSION,
    days: normalizeBucketMap(raw.days, /^\d{4}-\d{2}-\d{2}$/, DAY_LIMIT, false),
    weeks: normalizeBucketMap(raw.weeks, /^\d{4}-W\d{2}$/, WEEK_LIMIT, true),
    months: normalizeBucketMap(raw.months, /^\d{4}-\d{2}$/, MONTH_LIMIT, true),
    years: normalizeBucketMap(raw.years, /^\d{4}$/, YEAR_LIMIT, true),
    milestones,
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
  };
}

export function readStoredListeningStats(): ListeningStats {
  if (typeof window === 'undefined') return createEmptyListeningStats();
  try {
    const raw = window.localStorage.getItem(LISTENING_STATS_KEY);
    if (!raw) return createEmptyListeningStats();
    return normalizeListeningStats(JSON.parse(raw));
  } catch {
    return createEmptyListeningStats();
  }
}

export function writeStoredListeningStats(stats: ListeningStats): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LISTENING_STATS_KEY, JSON.stringify(stats));
  } catch {
    /* storage full or unavailable — stats still live in memory for this session */
  }
}

function sumValues(record: Record<string, number>): number {
  return Object.values(record).reduce((total, value) => total + (Number.isFinite(value) ? value : 0), 0);
}

function mergeEntryMaps<T extends { plays: number; seconds: number }>(
  cloud: Record<string, T>,
  local: Record<string, T>,
  limit: number,
): Record<string, T> {
  const out: Record<string, T> = {};
  const keys = new Set([...Object.keys(cloud), ...Object.keys(local)]);
  for (const key of keys) {
    const left = cloud[key];
    const right = local[key];
    if (!left && !right) continue;
    if (!left) {
      out[key] = { ...right };
      continue;
    }
    if (!right) {
      out[key] = { ...left };
      continue;
    }
    const leftRank = left.plays * 1_000_000 + left.seconds;
    const rightRank = right.plays * 1_000_000 + right.seconds;
    // Element-wise max never double-counts the same activity when both copies
    // already contain overlapping sessions.
    out[key] = {
      ...(rightRank > leftRank ? left : right),
      ...(rightRank > leftRank ? right : left),
      plays: Math.max(left.plays, right.plays),
      seconds: Math.max(left.seconds, right.seconds),
    };
  }
  return pruneChartEntries(out, limit);
}

function mergeBuckets(cloud: BucketStats, local: BucketStats, withCharts: boolean): BucketStats {
  const timeOfDay = emptyTimeOfDay();
  for (const key of TIME_OF_DAY_ORDER) {
    timeOfDay[key] = Math.max(cloud.timeOfDay[key] ?? 0, local.timeOfDay[key] ?? 0);
  }
  const moods = emptyMoods();
  for (const key of MOOD_ORDER) moods[key] = Math.max(cloud.moods[key] ?? 0, local.moods[key] ?? 0);
  const merged: BucketStats = {
    secondsListened: Math.max(cloud.secondsListened, local.secondsListened),
    tracksPlayed: Math.max(cloud.tracksPlayed, local.tracksPlayed),
    audiobooksPlayed: Math.max(cloud.audiobooksPlayed, local.audiobooksPlayed),
    timeOfDay,
    moods,
    songs: {},
    artists: {},
    audiobooks: {},
  };
  if (withCharts) {
    merged.songs = mergeEntryMaps(cloud.songs, local.songs, SONG_LIMIT);
    merged.artists = mergeEntryMaps(cloud.artists, local.artists, ARTIST_LIMIT);
    merged.audiobooks = mergeEntryMaps(cloud.audiobooks, local.audiobooks, AUDIOBOOK_LIMIT);
  }
  return merged;
}

function mergeBucketMaps(
  cloud: Record<string, BucketStats>,
  local: Record<string, BucketStats>,
  limit: number,
  withCharts: boolean,
): Record<string, BucketStats> {
  const out: Record<string, BucketStats> = {};
  const keys = new Set([...Object.keys(cloud), ...Object.keys(local)]);
  for (const key of keys) {
    const left = cloud[key];
    const right = local[key];
    if (left && right) out[key] = mergeBuckets(left, right, withCharts);
    else if (left) out[key] = cloneBucket(left);
    else if (right) out[key] = cloneBucket(right);
  }
  return pruneBucketMap(out, limit, withCharts);
}

/** Union-merges two stat stores without double-counting overlapping activity. */
export function mergeListeningStats(
  cloud: ListeningStats,
  local: ListeningStats,
): ListeningStats {
  return finalizeStats({
    version: STATS_VERSION,
    days: mergeBucketMaps(cloud.days, local.days, DAY_LIMIT, false),
    weeks: mergeBucketMaps(cloud.weeks, local.weeks, WEEK_LIMIT, true),
    months: mergeBucketMaps(cloud.months, local.months, MONTH_LIMIT, true),
    years: mergeBucketMaps(cloud.years, local.years, YEAR_LIMIT, true),
    milestones: [...cloud.milestones, ...local.milestones],
    updatedAt: Math.max(cloud.updatedAt, local.updatedAt),
  });
}

/* ------------------------------------------------------------------ */
/*  Snapshots ("Your Sound Story")                                     */
/* ------------------------------------------------------------------ */

function formatRangeLabel(timeframe: StoryTimeframe, now: number): string {
  const date = new Date(now);
  if (timeframe === 'year') return String(date.getFullYear());
  if (timeframe === 'month') {
    try {
      return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(date);
    } catch {
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    }
  }
  const monday = mondayOfWeek(now);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const short = (value: Date) => {
    try {
      return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(value);
    } catch {
      return `${value.getMonth() + 1}/${value.getDate()}`;
    }
  };
  return `${short(monday)} – ${short(sunday)}`;
}

export function timeframeLabel(timeframe: StoryTimeframe, now: number = Date.now()): string {
  if (timeframe === 'week') return 'This Week';
  if (timeframe === 'month') return 'This Month';
  return `${new Date(now).getFullYear()} Yearly`;
}

function bucketFor(timeframe: StoryTimeframe, stats: ListeningStats, now: number): BucketStats | undefined {
  if (timeframe === 'week') return stats.weeks[isoWeekKey(now)];
  if (timeframe === 'month') return stats.months[monthKey(now)];
  return stats.years[yearKey(now)];
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/** Number of days with listening inside the timeframe's current period. */
export function activeDaysInPeriod(
  stats: ListeningStats,
  timeframe: StoryTimeframe,
  now: number = Date.now(),
): number {
  const keys = Object.keys(stats.days);
  if (keys.length === 0) return 0;
  let count = 0;
  if (timeframe === 'year') {
    const prefix = `${yearKey(now)}-`;
    for (const key of keys) {
      if (key.startsWith(prefix) && hasListeningOn(stats.days[key])) count += 1;
    }
    return count;
  }
  if (timeframe === 'month') {
    const prefix = `${monthKey(now)}-`;
    for (const key of keys) {
      if (key.startsWith(prefix) && hasListeningOn(stats.days[key])) count += 1;
    }
    return count;
  }
  const monday = mondayOfWeek(now);
  const allowed = new Set<string>();
  for (let i = 0; i < 7; i += 1) {
    const day = new Date(monday);
    day.setDate(monday.getDate() + i);
    allowed.add(dayKey(day));
  }
  for (const key of keys) {
    if (allowed.has(key) && hasListeningOn(stats.days[key])) count += 1;
  }
  return count;
}

function periodDayCount(timeframe: StoryTimeframe, now: number): number {
  const date = new Date(now);
  if (timeframe === 'week') return 7;
  if (timeframe === 'month') return daysInMonth(date.getFullYear(), date.getMonth());
  const year = date.getFullYear();
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return leap ? 366 : 365;
}

function peakTimeOfDayFor(timeOfDay: Record<TimeOfDayId, number>, now: number): TimeOfDayId {
  const total = sumValues(timeOfDay);
  if (total <= 0) return timeOfDayForHour(new Date(now).getHours());
  const priority: TimeOfDayId[] = ['lateNight', 'evening', 'afternoon', 'morning'];
  let best: TimeOfDayId = 'evening';
  let bestValue = -1;
  for (const key of priority) {
    if (timeOfDay[key] > bestValue) {
      best = key;
      bestValue = timeOfDay[key];
    }
  }
  return best;
}

function dominantMoodFor(moods: Record<MoodId, number>): { mood: MoodId; share: number } {
  const total = sumValues(moods);
  if (total <= 0) return { mood: 'chill', share: 0 };
  let best: MoodId = 'chill';
  let bestValue = -1;
  for (const key of MOOD_ORDER) {
    if (moods[key] > bestValue) {
      best = key;
      bestValue = moods[key];
    }
  }
  return { mood: best, share: bestValue / total };
}

export function derivePersona(features: {
  moods: Record<MoodId, number>;
  timeOfDay: Record<TimeOfDayId, number>;
  topSong: { plays: number } | null;
  tracksPlayed: number;
}): StoryPersonaId {
  const moodTotal = sumValues(features.moods);
  const todTotal = sumValues(features.timeOfDay);
  const spokenShare = moodTotal > 0 ? features.moods.spoken / moodTotal : 0;
  const lateNightShare = todTotal > 0 ? features.timeOfDay.lateNight / todTotal : 0;
  const eveningNightShare =
    todTotal > 0 ? (features.timeOfDay.lateNight + features.timeOfDay.evening) / todTotal : 0;
  const repeatShare =
    features.topSong && features.tracksPlayed > 0
      ? features.topSong.plays / features.tracksPlayed
      : 0;
  if (spokenShare >= 0.3) return 'story-explorer';
  if (features.topSong && features.topSong.plays >= 4 && repeatShare >= 0.3) {
    return 'repeat-loyalist';
  }
  if (lateNightShare >= 0.35 || eveningNightShare >= 0.62) return 'midnight-melancholic';
  return 'vibe-curator';
}

function byPlaysThenSeconds<T extends { plays: number; seconds: number }>(a: T, b: T): number {
  return b.plays - a.plays || b.seconds - a.seconds;
}

/** Relatable, timeframe-aware comparison for the listening minutes. */
export function comparisonFor(minutes: number, timeframe: StoryTimeframe): string {
  if (minutes < 1) return 'Your story is just getting its opening note.';
  if (minutes < 15) return 'About one coffee break with your favourite playlist.';
  if (minutes < 45) return 'Roughly one long walk with your earbuds in.';
  if (minutes < 90) return 'About a full album played front to back — twice, with feeling.';
  if (minutes < 180) return 'Roughly one epic movie’s runtime in pure sound.';
  if (minutes < 360) return 'Enough music to power a whole evening of deep focus.';
  if (minutes < 720) return 'Nearly half a day of non-stop sound.';
  if (minutes < 1440) {
    return timeframe === 'week'
      ? 'Almost a full 24-hour day of music inside a single week.'
      : 'Almost a full 24-hour day of music — and still going.';
  }
  const days = minutes / 1440;
  const dayText = days >= 20 ? Math.round(days).toLocaleString('en-US') : days.toFixed(1);
  if (timeframe === 'year') {
    return `That’s about ${dayText} full days of sound this year — you practically lived in it.`;
  }
  return `That’s about ${dayText} full days of sound — you practically lived in it.`;
}

function buildSnapshot(
  timeframe: StoryTimeframe,
  bucket: BucketStats | undefined,
  options: { streakDays: number; activeDays: number; periodDays: number; now: number },
): StorySnapshot {
  const safeBucket = bucket ?? createBucket();
  const secondsListened = safeBucket.secondsListened;
  const minutesListened = Math.round(secondsListened / 60);
  const topSongs = Object.values(safeBucket.songs).sort(byPlaysThenSeconds).slice(0, 10);
  const topArtists = Object.values(safeBucket.artists).sort(byPlaysThenSeconds).slice(0, 10);
  const topAudiobooks = Object.values(safeBucket.audiobooks).sort(byPlaysThenSeconds).slice(0, 10);
  const hasData =
    secondsListened > 0 || safeBucket.tracksPlayed > 0 || safeBucket.audiobooksPlayed > 0;

  const timeOfDay = { ...emptyTimeOfDay(), ...safeBucket.timeOfDay };
  const todTotal = sumValues(timeOfDay);
  const peakTimeOfDay = peakTimeOfDayFor(timeOfDay, options.now);
  const peakTimeOfDayShare = todTotal > 0 ? timeOfDay[peakTimeOfDay] / todTotal : 0;
  const moods = { ...emptyMoods(), ...safeBucket.moods };
  const { mood: dominantMood, share: dominantMoodShare } = dominantMoodFor(moods);
  const persona = derivePersona({
    moods,
    timeOfDay,
    topSong: topSongs[0] ?? null,
    tracksPlayed: safeBucket.tracksPlayed,
  });
  const personaInfo = PERSONA_META[persona];

  return {
    timeframe,
    label: timeframeLabel(timeframe, options.now),
    rangeLabel: formatRangeLabel(timeframe, options.now),
    secondsListened,
    minutesListened,
    tracksPlayed: safeBucket.tracksPlayed,
    audiobooksPlayed: safeBucket.audiobooksPlayed,
    totalPlays: safeBucket.tracksPlayed + safeBucket.audiobooksPlayed,
    topSongs,
    topArtists,
    topAudiobooks,
    topSong: topSongs[0] ?? null,
    topArtist: topArtists[0] ?? null,
    topAudiobook: topAudiobooks[0] ?? null,
    timeOfDay,
    peakTimeOfDay,
    peakTimeOfDayShare,
    moods,
    dominantMood,
    dominantMoodShare,
    persona,
    personaTitle: personaInfo.title,
    personaEmoji: personaInfo.emoji,
    personaBlurb: personaInfo.blurb,
    streakDays: options.streakDays,
    activeDays: options.activeDays,
    periodDays: options.periodDays,
    hasData,
    comparison: comparisonFor(minutesListened, timeframe),
    updatedAt: options.now,
  };
}

/** Real snapshot for the listener's current Week / Month / Year. */
export function getStorySnapshot(
  stats: ListeningStats,
  timeframe: StoryTimeframe,
  now: number = Date.now(),
): StorySnapshot {
  return buildSnapshot(timeframe, bucketFor(timeframe, stats, now), {
    streakDays: computeStreak(stats, now),
    activeDays: activeDaysInPeriod(stats, timeframe, now),
    periodDays: periodDayCount(timeframe, now),
    now,
  });
}

export interface TodaySummary {
  secondsListened: number;
  minutesListened: number;
  tracksPlayed: number;
  audiobooksPlayed: number;
}

/** Totals for today's local calendar day (resets at local midnight). */
export function getTodaySummary(stats: ListeningStats, now: number = Date.now()): TodaySummary {
  const bucket = stats.days[dayKey(now)];
  const seconds = bucket?.secondsListened ?? 0;
  return {
    secondsListened: seconds,
    minutesListened: Math.round(seconds / 60),
    tracksPlayed: bucket?.tracksPlayed ?? 0,
    audiobooksPlayed: bucket?.audiobooksPlayed ?? 0,
  };
}

/* ------------------------------------------------------------------ */
/*  Formatting helpers                                                 */
/* ------------------------------------------------------------------ */

export function splitMinutes(totalMinutes: number): { hours: number; minutes: number } {
  const safe = Math.max(0, Math.round(Number.isFinite(totalMinutes) ? totalMinutes : 0));
  return { hours: Math.floor(safe / 60), minutes: safe % 60 };
}

/** '6h 52m' | '42m' | '0m' */
export function formatMinutesText(totalMinutes: number): string {
  const { hours, minutes } = splitMinutes(totalMinutes);
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/** Compact integer minutes, e.g. 1,240 or 21.5k for very large totals. */
export function formatMinutesCompact(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(totalMinutes) ? totalMinutes : 0));
  if (safe >= 10_000) {
    const k = safe / 1000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return safe.toLocaleString('en-US');
}

/** Minutes as shown in conversational copy: 'under a minute' | '42 min' | '2 hr 10 min'. */
export function formatMinutesLong(seconds: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  if (safe <= 0) return '0 min';
  if (safe < 60) return 'under a minute';
  const totalMinutes = Math.round(safe / 60);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours} hr` : `${hours} hr ${minutes} min`;
}

/** Greeting line for the time of day (used by the Home companion banner). */
export function timeOfDayGreeting(now: number = Date.now()): string {
  const hour = new Date(now).getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 22) return 'Good evening';
  return 'Still up? Late-night listening suits you';
}

/* ------------------------------------------------------------------ */
/*  Sample story (Preview Sample)                                      */
/* ------------------------------------------------------------------ */

const SAMPLE_FALLBACK_TRACKS: { title: string; artist: string; album: string }[] = [
  { title: 'Midnight Interlude', artist: 'The Velvet Hours', album: 'After Hours' },
  { title: 'Saawan Nights', artist: 'Meera & The Monsoon', album: 'Monsoon Diaries' },
  { title: 'Neon Rickshaw', artist: 'Bombay Lo-Fi', album: 'Late Local' },
  { title: 'Paper Moon Letters', artist: 'Aarav Sen', album: 'Letters Home' },
  { title: 'Dil Ki Raahein', artist: 'Zoya Khan', album: 'Raahein' },
  { title: 'Chandni Coffee', artist: 'Kabir Rao', album: '2 AM Café' },
  { title: 'Runaway Beats', artist: 'DJ Tara', album: 'Voltage' },
  { title: 'Moner Gaan', artist: 'Ananya Das', album: 'Kotha' },
];

const SAMPLE_FALLBACK_BOOKS: { title: string; author: string }[] = [
  { title: 'Pride and Prejudice', author: 'Jane Austen' },
  { title: 'The Adventures of Sherlock Holmes', author: 'Arthur Conan Doyle' },
  { title: 'Frankenstein', author: 'Mary Shelley' },
  { title: 'The Art of War', author: 'Sun Tzu' },
  { title: 'Meditations', author: 'Marcus Aurelius' },
];

interface SampleConfig {
  minutes: number;
  tracksPlayed: number;
  audiobooksPlayed: number;
  plays: number[];
  bookPlays: number[];
  secondsPerPlay: number;
  activeDays: number;
  streakDays: number;
  timeOfDay: Record<TimeOfDayId, number>;
  moods: Record<MoodId, number>;
}

const SAMPLE_CONFIG: Record<StoryTimeframe, SampleConfig> = {
  week: {
    minutes: 412,
    tracksPlayed: 86,
    audiobooksPlayed: 3,
    plays: [11, 8, 6, 5, 4, 3, 2, 2],
    bookPlays: [2, 1, 1],
    secondsPerPlay: 192,
    activeDays: 5,
    streakDays: 6,
    timeOfDay: { morning: 12, afternoon: 13, evening: 44, lateNight: 31 },
    moods: { romantic: 41, chill: 27, upbeat: 20, spoken: 12 },
  },
  month: {
    minutes: 1742,
    tracksPlayed: 124,
    audiobooksPlayed: 6,
    plays: [41, 22, 14, 9, 7, 5, 4, 3],
    bookPlays: [3, 2, 1],
    secondsPerPlay: 188,
    activeDays: 19,
    streakDays: 12,
    timeOfDay: { morning: 18, afternoon: 24, evening: 32, lateNight: 26 },
    moods: { romantic: 38, chill: 30, upbeat: 22, spoken: 10 },
  },
  year: {
    minutes: 21480,
    tracksPlayed: 2380,
    audiobooksPlayed: 64,
    plays: [96, 71, 58, 49, 41, 33, 27, 22],
    bookPlays: [22, 15, 11, 8],
    secondsPerPlay: 184,
    activeDays: 248,
    streakDays: 23,
    timeOfDay: { morning: 22, afternoon: 26, evening: 28, lateNight: 24 },
    moods: { romantic: 30, chill: 20, upbeat: 14, spoken: 36 },
  },
};

function sampleTitleKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Deterministic playlist of real catalog songs (with stream metadata) for samples. */
function samplePoolTracks(timeframe: StoryTimeframe, count: number): Track[] {
  const pool = TRACKS.filter(
    (track) =>
      Boolean(track) &&
      typeof track.id === 'string' &&
      Boolean(track.id) &&
      typeof track.title === 'string' &&
      Boolean(track.title) &&
      !isAudiobookTrack(track),
  );
  const withStreams = pool.filter((track) => (track.streams?.length ?? 0) > 0);
  const source = withStreams.length >= count ? withStreams : pool;
  const sorted = [...source].sort((a, b) => {
    const popDiff = (b.popularity ?? 0) - (a.popularity ?? 0);
    if (popDiff !== 0) return popDiff;
    const streamDiff = (b.streams?.length ?? 0) - (a.streams?.length ?? 0);
    if (streamDiff !== 0) return streamDiff;
    return a.id.localeCompare(b.id);
  });

  const seenTitles = new Set<string>();
  const seenArtists = new Set<string>();
  const diverse: Track[] = [];
  const rest: Track[] = [];
  for (const track of sorted) {
    const tKey = sampleTitleKey(track.title);
    if (!tKey || seenTitles.has(tKey)) continue;
    seenTitles.add(tKey);
    const aKey = (track.artist || '').trim().toLowerCase();
    if (aKey && !seenArtists.has(aKey) && diverse.length < count) {
      seenArtists.add(aKey);
      diverse.push(track);
    } else if (rest.length < count) {
      rest.push(track);
    }
    if (diverse.length >= count) break;
  }
  const picked = [...diverse, ...rest].slice(0, count);

  // Vary the #1 spot between Week / Month / Year so each story feels fresh.
  const offset =
    picked.length > 1 ? (timeframe === 'week' ? 0 : timeframe === 'month' ? 2 : 4) % picked.length : 0;
  const rotated = offset > 0 ? [...picked.slice(offset), ...picked.slice(0, offset)] : picked;

  for (let i = 0; rotated.length < count && i < SAMPLE_FALLBACK_TRACKS.length; i += 1) {
    const fallback = SAMPLE_FALLBACK_TRACKS[i];
    rotated.push({
      id: `sample-${timeframe}-${i}`,
      title: fallback.title,
      artistId: `sample-artist-${i}`,
      artist: fallback.artist,
      albumId: `sample-album-${i}`,
      album: fallback.album,
      duration: 205 + i * 9,
      trackNo: (i % 6) + 1,
      tags: ['Sample'],
    });
  }
  return rotated.slice(0, count);
}

function sampleAudiobooks(count: number): { id: string; title: string; author: string; art: Art; cover?: string }[] {
  const books: { id: string; title: string; author: string; art: Art; cover?: string }[] = [];
  const seen = new Set<string>();
  const archivePlaylists = Object.values(playlistsById).filter(
    (playlist): playlist is Playlist =>
      Boolean(playlist) &&
      typeof playlist.id === 'string' &&
      typeof playlist.title === 'string' &&
      (playlist.id.startsWith('ia-') ||
        (playlist.tags ?? []).some((tag) => /audiobook|librivox/i.test(tag))),
  );
  for (const playlist of archivePlaylists) {
    const key = sampleTitleKey(playlist.title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const author =
      (playlist.tags ?? []).find(
        (tag) => !/audiobook|librivox|internet archive|classic|fiction|poetry|history/i.test(tag),
      ) || playlist.creator || 'LibriVox';
    const book: { id: string; title: string; author: string; art: Art; cover?: string } = {
      id: playlist.id,
      title: playlist.title,
      author,
      art: safeArt(playlist.art, `audiobook:${playlist.id}`, playlist.art?.src),
    };
    if (playlist.art?.src) book.cover = playlist.art.src;
    books.push(book);
    if (books.length >= count) break;
  }
  for (let i = 0; books.length < count && i < SAMPLE_FALLBACK_BOOKS.length; i += 1) {
    const fallback = SAMPLE_FALLBACK_BOOKS[i];
    books.push({
      id: `sample-book-${i}`,
      title: fallback.title,
      author: fallback.author,
      art: artForId(`audiobook:${fallback.title}`),
    });
  }
  return books.slice(0, count);
}

/**
 * Builds a rich, deterministic sample story for the given timeframe using real
 * catalog songs where available (so "Play Full Song" works on the preview too).
 */
export function buildSampleStory(
  timeframe: StoryTimeframe,
  now: number = Date.now(),
): StorySnapshot {
  const config = SAMPLE_CONFIG[timeframe];
  const bucket = createBucket();
  const totalSeconds = config.minutes * 60;
  bucket.secondsListened = totalSeconds;
  bucket.tracksPlayed = config.tracksPlayed;
  bucket.audiobooksPlayed = config.audiobooksPlayed;

  for (const key of TIME_OF_DAY_ORDER) {
    bucket.timeOfDay[key] = Math.round((totalSeconds * config.timeOfDay[key]) / 100);
  }
  for (const key of MOOD_ORDER) {
    bucket.moods[key] = Math.round((totalSeconds * config.moods[key]) / 100);
  }

  const pool = samplePoolTracks(timeframe, Math.max(config.plays.length, 6));
  pool.forEach((track, index) => {
    const plays = config.plays[index] ?? Math.max(1, 4 - index);
    const song = toStorySong(track);
    const entry: StorySongEntry = {
      ...song,
      plays,
      seconds: Math.round(plays * config.secondsPerPlay * (0.86 + ((index * 7) % 5) * 0.05)),
    };
    bucket.songs[song.id] = entry;

    const artist = toArtistEntry(track);
    const prevArtist = bucket.artists[artist.key];
    const artistPlays = (prevArtist?.plays ?? 0) + plays;
    const artistSeconds = (prevArtist?.seconds ?? 0) + entry.seconds;
    bucket.artists[artist.key] = {
      ...(prevArtist ?? artist),
      ...artist,
      plays: artistPlays,
      seconds: artistSeconds,
    };
  });

  const books = sampleAudiobooks(config.bookPlays.length);
  books.forEach((book, index) => {
    const plays = config.bookPlays[index] ?? 1;
    const entry: StoryAudiobookEntry = {
      id: book.id,
      title: book.title,
      author: book.author,
      art: book.art,
      plays,
      seconds: plays * (1500 + index * 420),
    };
    if (book.cover) entry.cover = book.cover;
    bucket.audiobooks[book.id] = entry;
  });

  return buildSnapshot(timeframe, bucket, {
    streakDays: config.streakDays,
    activeDays: config.activeDays,
    periodDays: periodDayCount(timeframe, now),
    now,
  });
}
