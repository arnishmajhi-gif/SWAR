import {
  PLAYLISTS,
  TRACKS,
  artForNewPlaylist,
  artistsById,
  pinTracks,
  playlistsById,
  registerBundle,
  tracksById,
} from '../data/catalog';
import type { DiscoveryLanguage, Playlist, Track } from '../types';
import { scrubBrandText } from '../utils/branding';
import { searchAudiobooks, searchSaavnSongs } from './musicApi';

/* ------------------------------------------------------------------ */
/*  Swar Mixes — personalised recommendations engine                   */
/*                                                                     */
/*  Analyses the listener's play history, liked songs and custom       */
/*  playlists, fetches fresh matching tracks from the live catalog,    */
/*  and builds 5 curated 25–30 track Swar Mixes plus dynamic Home      */
/*  shelves. Results are cached in memory + sessionStorage and refresh */
/*  when taste changes or after a few new plays.                       */
/* ------------------------------------------------------------------ */

export const SWAR_CACHE_PREFIX = 'midnight-swar-recs-v1:';
export const SWAR_AUTO_REFRESH_PLAYS = 3;

const SWAR_CACHE_VERSION = 5;
const MIN_MIX_TRACKS = 25;
const MAX_MIX_TRACKS = 30;
const SWAR_MIX_IDS = [
  'swar-supermix',
  'swar-hindi',
  'swar-regional',
  'swar-acoustic',
  'swar-discover',
] as const;

export interface RecHistoryEntry {
  id: string;
  title: string;
  artist: string;
  playedAt?: number;
  artwork?: string;
}

export interface RecPlaylistRef {
  id?: string;
  title?: string;
  trackIds: string[];
}

export interface RecommendationInput {
  history: RecHistoryEntry[];
  likedIds: string[];
  playlists: RecPlaylistRef[];
  listenerName?: string;
  /** Preferred regional mix + discovery language chosen in Settings. */
  discoveryLanguage?: DiscoveryLanguage;
  /** Cache partition — the signed-in uid, or "guest". */
  scope?: string;
}

export interface TasteProfile {
  dominantStyleId: string;
  secondaryStyleId: string;
  tertiaryStyleId: string;
  styleAffinity: Record<string, number>;
  topArtists: { name: string; artistId?: string; weight: number }[];
  topSeedId?: string;
  topSeedTitle?: string;
  topSeedArtist?: string;
  preferredLanguages: string[];
  seedCount: number;
  likedCount: number;
  historyCount: number;
}

export interface SwarMix {
  id: string;
  title: string;
  description: string;
  badge: string;
  trackIds: string[];
  playlist: Playlist;
  styleId?: string;
  kind: 'supermix' | 'hindi' | 'regional' | 'acoustic' | 'discover';
}

export interface PersonalizedShelf {
  id: string;
  kind: 'made-for-you' | 'artist' | 'audiobook';
  title: string;
  hint?: string;
  trackIds?: string[];
  playlistIds?: string[];
  playlists?: Playlist[];
  artistName?: string;
  authorName?: string;
  genreLabel?: string;
}

export interface SwarRecommendations {
  version: number;
  fingerprint: string;
  generatedAt: number;
  historyIds: string[];
  unlocked: boolean;
  profile: TasteProfile;
  mixes: SwarMix[];
  shelves: PersonalizedShelf[];
  complete: boolean;
  nonce: string;
  scope: string;
  listenerName?: string;
}

/* ------------------------------------------------------------------ */
/*  Style knowledge base                                               */
/* ------------------------------------------------------------------ */

interface StyleDef {
  id: string;
  label: string;
  short: string;
  queries: string[];
  keywords: string[];
  artistHints: string[];
  languages?: string[];
}

const STYLE_DEFS: StyleDef[] = [
  {
    id: 'hindi-romantic',
    label: 'Hindi Romantic & Soulful',
    short: 'Hindi romantic',
    queries: [
      'hindi romantic songs',
      'bollywood romantic hits',
      'arijit singh romantic songs',
      'romantic hindi songs 2026',
    ],
    keywords: [
      'romantic',
      'romance',
      'love',
      'pyaar',
      'pyar',
      'ishq',
      'mohabbat',
      'dil',
      'soulful',
      'melody',
      'prem',
      'heart',
      'together',
    ],
    artistHints: [
      'arijit singh',
      'atif aslam',
      'shreya ghoshal',
      'sonu nigam',
      'kishore kumar',
      'kumar sanu',
      'udit narayan',
      'alka yagnik',
      'pritam',
      'mithoon',
      'armaan malik',
      'darshan raval',
      'jubin nautiyal',
      'neha kakkar',
      'tulsi kumar',
    ],
    languages: ['hindi', 'urdu'],
  },
  {
    id: 'sad-heartbreak',
    label: 'Sad & Heartbreak',
    short: 'Sad heartbreak',
    queries: [
      'hindi sad songs',
      'heartbreak songs hindi',
      'sad bollywood songs',
      'broken heart hindi songs',
    ],
    keywords: [
      'sad',
      'heartbreak',
      'broken',
      'breakup',
      'break up',
      'alone',
      'lonely',
      'cry',
      'tears',
      'bewafa',
      'judai',
      'tanhai',
      'dard',
      'gham',
      'pain',
      'emotional',
      'heartbroken',
    ],
    artistHints: [
      'arijit singh',
      'atif aslam',
      'talha anjum',
      'anuv jain',
      'darshan raval',
      'jitendra',
      'shreya ghoshal',
      'sonu nigam',
      'jubin nautiyal',
      'pritam',
      'mithoon',
      'b praak',
    ],
    languages: ['hindi', 'urdu'],
  },
  {
    id: 'punjabi-beats',
    label: 'Punjabi Beats & High Energy',
    short: 'Punjabi beats',
    queries: [
      'punjabi songs',
      'punjabi hit songs',
      'diljit dosanjh songs',
      'ap dhillon songs 2026',
    ],
    keywords: [
      'punjabi',
      'bhangra',
      'beat',
      'beats',
      'party',
      'dance',
      'club',
      'bass',
      'energy',
      'banger',
      'turn up',
    ],
    artistHints: [
      'diljit dosanjh',
      'ap dhillon',
      'sidhu moose wala',
      'shubh',
      'karan aujla',
      'amrit maan',
      'guru randhawa',
      'badshah',
      'honey singh',
      'jass manak',
      'b praak',
      'ammy virk',
    ],
    languages: ['punjabi'],
  },
  {
    id: 'bengali-melodies',
    label: 'Bengali Melodies & Soul',
    short: 'Bengali melodies',
    queries: [
      'bengali songs',
      'bangla gaan',
      'bengali romantic songs',
      'bengali hits 2026',
    ],
    keywords: [
      'bengali',
      'bangla',
      'rabindra',
      'nazrul',
      'sangeet',
      'kolkata',
      'melody',
      'soul',
    ],
    artistHints: [
      'arijit singh',
      'shreya ghoshal',
      'anupam roy',
      'rahat fateh ali khan',
      'hemanta mukherjee',
      'kumar sanu',
      'sonu nigam',
      'papon',
      'zubeen garg',
      'aurobindo',
      'rupam islam',
    ],
    languages: ['bengali'],
  },
  {
    id: 'lofi-chill',
    label: 'Lo-Fi & Chill',
    short: 'Lo-fi chill',
    queries: [
      'lofi songs hindi',
      'chill hindi songs',
      'lofi chill beats',
      'late night hindi songs',
      'acoustic lofi hindi',
    ],
    keywords: [
      'lofi',
      'lo fi',
      'chill',
      'relax',
      'mellow',
      'ambient',
      'sleep',
      'study',
      'late night',
      'midnight',
      'calm',
      'slow reverb',
      'reverb',
      'soft',
    ],
    artistHints: [
      'anuv jain',
      'prateek kuhad',
      'the local train',
      'armaan malik',
      'atif aslam',
      'talha anjum',
      'javed ali',
    ],
    languages: ['hindi', 'english', 'instrumental'],
  },
  {
    id: 'acoustic-soft',
    label: 'Acoustic & Soft Melodies',
    short: 'Acoustic melodies',
    queries: [
      'acoustic hindi songs',
      'soft hindi songs',
      'unplugged hindi songs',
      'guitar acoustic songs',
    ],
    keywords: [
      'acoustic',
      'unplugged',
      'soft',
      'guitar',
      'piano',
      'melody',
      'ballad',
      'gentle',
      'soothing',
      'slow',
    ],
    artistHints: [
      'anuv jain',
      'prateek kuhad',
      'atif aslam',
      'arijit singh',
      'armaan malik',
      'shruti pathak',
      'jasleen royal',
      'the local train',
      'javed ali',
    ],
    languages: ['hindi', 'english', 'urdu'],
  },
  {
    id: 'party-energy',
    label: 'Party & Dance Anthems',
    short: 'Party anthems',
    queries: [
      'bollywood party songs',
      'dance hindi songs',
      'party anthems india',
      'punjabi party songs',
    ],
    keywords: [
      'party',
      'dance',
      'club',
      'dj',
      'remix',
      'energy',
      'beat',
      'beats',
      'banger',
      'anthem',
      'celebration',
      'mast',
      'masala',
      'high energy',
    ],
    artistHints: [
      'badshah',
      'diljit dosanjh',
      'neha kakkar',
      'honey singh',
      'guru randhawa',
      'pritam',
      'ap dhillon',
      'karan aujla',
    ],
    languages: ['hindi', 'punjabi', 'english'],
  },
  {
    id: 'hindi-classic',
    label: 'Golden Era Hindi Classics',
    short: 'Golden era classics',
    queries: [
      'old hindi songs',
      '90s hindi songs',
      'kishore kumar songs',
      'kumar sanu hits',
      'classic bollywood songs',
    ],
    keywords: [
      'classic',
      'old',
      'retro',
      '90s',
      '80s',
      '70s',
      'evergreen',
      'golden',
      'purana',
      'vintage',
    ],
    artistHints: [
      'kishore kumar',
      'kumar sanu',
      'udit narayan',
      'alka yagnik',
      'lata mangeshkar',
      'mohammed rafi',
      'mukesh',
      'hemant kumar',
      'asha bhosle',
      'r d burman',
    ],
    languages: ['hindi'],
  },
  {
    id: 'english-pop',
    label: 'English Pop & Global Hits',
    short: 'Global pop',
    queries: [
      'english pop songs 2026',
      'top english hits',
      'pop songs 2025',
      'indie pop english',
    ],
    keywords: [
      'english',
      'pop',
      'global',
      'indie pop',
      'synth',
      'club',
      'world',
      'hits',
    ],
    artistHints: [
      'taylor swift',
      'the weeknd',
      'dua lipa',
      'olivia rodrigo',
      'ed sheeran',
      'billie eilish',
      'coldplay',
      'bruno mars',
      'ariana grande',
      'justin bieber',
      'charlie puth',
      'post malone',
    ],
    languages: ['english'],
  },
  {
    id: 'sufi-ghazal',
    label: 'Sufi & Ghazal Nights',
    short: 'Sufi ghazal',
    queries: [
      'sufi songs',
      'ghazal hindi',
      'nusrat fateh ali khan',
      'sufi romantic songs',
    ],
    keywords: [
      'sufi',
      'ghazal',
      'qawwali',
      'spiritual',
      'devotional',
      'soulful',
      'mystic',
      'maula',
      'khuda',
      'allah',
      'waheguru',
    ],
    artistHints: [
      'nusrat fateh ali khan',
      'rahul deshpande',
      'kailash kher',
      'rahat fateh ali khan',
      'javed ali',
      'sonu nigam',
      'arijit singh',
      'hans raj hans',
      'anup jalota',
      'papon',
    ],
    languages: ['hindi', 'urdu'],
  },
  {
    id: 'regional-south',
    label: 'South Indian Melodies',
    short: 'South Indian hits',
    queries: [
      'tamil hit songs',
      'telugu songs',
      'kannada songs',
      'malayalam hits',
      'south indian hits',
    ],
    keywords: [
      'tamil',
      'telugu',
      'kannada',
      'malayalam',
      'south',
      'chennai',
      'kollywood',
      'tollywood',
    ],
    artistHints: [
      'a r rahman',
      'ilaiyaraaja',
      'anirudh ravichander',
      'sid sriram',
      'chinmayi',
      'karthik',
      's p balasubrahmanyam',
      'yesudas',
      'devi sri prasad',
      'thaman',
    ],
    languages: ['tamil', 'telugu', 'kannada', 'malayalam'],
  },
  {
    id: 'indie-hindi',
    label: 'Indie Hindi & Bedroom Pop',
    short: 'Indie Hindi',
    queries: [
      'indie hindi songs',
      'hindi indie pop',
      'anuv jain songs',
      'prateek kuhad songs',
    ],
    keywords: [
      'indie',
      'bedroom',
      'alternative',
      'underground',
      'experimental',
      'dream pop',
      'indie pop',
    ],
    artistHints: [
      'anuv jain',
      'prateek kuhad',
      'ritviz',
      'nucleya',
      'the local train',
      'when chai met toast',
      'jasleen royal',
      'parekh and singh',
      'lifafa',
    ],
    languages: ['hindi', 'english'],
  },
];

const STYLE_INDEX: Record<string, number> = {};
STYLE_DEFS.forEach((style, index) => {
  STYLE_INDEX[style.id] = index;
});
const EMPTY_SCORES: number[] = STYLE_DEFS.map(() => 0);

const COMPLEMENT_STYLE: Record<string, string> = {
  'hindi-romantic': 'lofi-chill',
  'sad-heartbreak': 'acoustic-soft',
  'punjabi-beats': 'party-energy',
  'bengali-melodies': 'acoustic-soft',
  'lofi-chill': 'acoustic-soft',
  'acoustic-soft': 'lofi-chill',
  'party-energy': 'punjabi-beats',
  'hindi-classic': 'hindi-romantic',
  'english-pop': 'acoustic-soft',
  'sufi-ghazal': 'hindi-romantic',
  'regional-south': 'hindi-romantic',
  'indie-hindi': 'lofi-chill',
};

const LANGUAGE_FALLBACK_STYLE: Record<string, string> = {
  hindi: 'hindi-romantic',
  urdu: 'hindi-romantic',
  bengali: 'bengali-melodies',
  punjabi: 'punjabi-beats',
  english: 'english-pop',
  tamil: 'regional-south',
  telugu: 'regional-south',
  kannada: 'regional-south',
  malayalam: 'regional-south',
};

const KNOWN_LANGUAGES = new Set([
  'hindi',
  'urdu',
  'bengali',
  'punjabi',
  'english',
  'tamil',
  'telugu',
  'kannada',
  'malayalam',
  'marathi',
  'gujarati',
  'spanish',
  'portuguese',
  'rajasthani',
  'haryanvi',
  'bhojpuri',
  'odia',
  'assamese',
  'instrumental',
]);

/** Regional languages that can headline the dynamic "Swar [Regional] Mix". */
const REGIONAL_LANGUAGE_LABELS: Record<string, string> = {
  bengali: 'Bengali',
  punjabi: 'Punjabi',
  tamil: 'Tamil',
  telugu: 'Telugu',
  kannada: 'Kannada',
  malayalam: 'Malayalam',
  marathi: 'Marathi',
  gujarati: 'Gujarati',
  rajasthani: 'Rajasthani',
  haryanvi: 'Haryanvi',
  bhojpuri: 'Bhojpuri',
  odia: 'Odia',
  assamese: 'Assamese',
  english: 'English',
  hindi: 'Hindi',
};

const REGIONAL_LANGUAGE_QUERIES: Record<string, string> = {
  bengali: 'bengali songs',
  punjabi: 'punjabi hit songs',
  hindi: 'hindi hit songs',
  english: 'english songs',
  tamil: 'tamil hit songs',
  telugu: 'telugu hit songs',
  kannada: 'kannada hit songs',
  malayalam: 'malayalam hit songs',
  marathi: 'marathi songs',
  gujarati: 'gujarati songs',
  rajasthani: 'rajasthani songs',
  haryanvi: 'haryanvi songs',
  bhojpuri: 'bhojpuri songs',
  odia: 'odia songs',
  assamese: 'assamese songs',
};

const REGIONAL_LANGUAGE_STYLE: Record<string, string> = {
  bengali: 'bengali-melodies',
  punjabi: 'punjabi-beats',
  hindi: 'hindi-romantic',
  english: 'english-pop',
  tamil: 'regional-south',
  telugu: 'regional-south',
  kannada: 'regional-south',
  malayalam: 'regional-south',
};

/**
 * Picks the strongest regional language in the listener's taste profile.
 * Defaults to Bengali when no regional language has been detected yet.
 */
function pickRegionalLanguage(
  profile: Pick<TasteProfile, 'preferredLanguages'>,
  discoveryLanguage: DiscoveryLanguage = 'auto',
): string {
  if (discoveryLanguage !== 'auto' && REGIONAL_LANGUAGE_LABELS[discoveryLanguage]) {
    return discoveryLanguage;
  }
  for (const lang of profile.preferredLanguages ?? []) {
    if (Object.prototype.hasOwnProperty.call(REGIONAL_LANGUAGE_LABELS, lang)) return lang;
  }
  return 'bengali';
}

function styleById(id: string): StyleDef | undefined {
  const found = STYLE_DEFS.find((style) => style.id === id);
  return found;
}

/* ------------------------------------------------------------------ */
/*  Text + track helpers                                               */
/* ------------------------------------------------------------------ */

function normalizeText(value: string | undefined | null): string {
  return (value ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function titleKey(value: string | undefined | null): string {
  return normalizeText(value);
}

function slugKey(value: string): string {
  return normalizeText(value).replace(/\s+/g, '-').slice(0, 48) || 'mix';
}

function hashNum(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function hashHex(text: string): string {
  return `${hashNum(text).toString(16).padStart(8, '0')}${hashNum(`salt:${text}`).toString(16).padStart(8, '0')}`;
}

function pseudoRandom(text: string): number {
  return hashNum(text) / 4294967296;
}

const GENERIC_ARTIST_RE =
  /^(?:various(?:\s+artists)?|unknown(?:\s+artist)?|internet\s+archive|libri\s*vox|librivox|local\s+files|youtube|topic|t[-\s]?series|saregama|tips(?:\s+music)?|zee\s*music|sony\s*music|universal(?:\s+music)?|warner(?:\s+music)?|eros(?:\s+now)?|speed\s+records|white\s+hill(?:\s+music)?|desi\s+music\s+factory|apex\s+music|rehit|not\s+known|music|singer|artist|composer|lyricist|record\s+label)$/i;

function isGenericArtistName(name: string): boolean {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (clean.length < 2) return true;
  if (GENERIC_ARTIST_RE.test(clean)) return true;
  return /librivox|internet\s+archive|various\s+artists/i.test(clean);
}

function artistParts(raw: string | undefined | null): string[] {
  const cleaned = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const parts = cleaned
    .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\band\b|\bwith\b)\s*/i)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2 && !isGenericArtistName(part));
  return Array.from(new Set(parts));
}

function primaryArtistKey(raw: string | undefined | null): string {
  const parts = artistParts(raw);
  if (parts.length > 0) return normalizeText(parts[0]);
  return normalizeText(raw);
}

interface TrackInfo {
  text: string;
  tokens: Set<string>;
  artistNorm: string;
  lang: string;
  year: number;
}

const infoCache = new WeakMap<Track, TrackInfo>();

function langOf(track: Track): string {
  const direct = normalizeText(track.language);
  if (direct && KNOWN_LANGUAGES.has(direct)) return direct;
  for (const tag of track.tags ?? []) {
    const normalized = normalizeText(tag);
    if (KNOWN_LANGUAGES.has(normalized)) return normalized;
  }
  if (direct) return direct;
  return '';
}

function yearOf(track: Track): number {
  const parsed = Number.parseInt(String(track.year ?? '').match(/\d{4}/)?.[0] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 1900 && parsed < 2100 ? parsed : 0;
}

function trackInfo(track: Track): TrackInfo {
  const cached = infoCache.get(track);
  if (cached) return cached;
  const text = normalizeText(
    `${track.title ?? ''} ${track.artist ?? ''} ${track.album ?? ''} ${(track.tags ?? []).join(' ')} ${track.language ?? ''}`,
  );
  const info: TrackInfo = {
    text,
    tokens: new Set(text.split(' ').filter(Boolean)),
    artistNorm: normalizeText(track.artist),
    lang: langOf(track),
    year: yearOf(track),
  };
  infoCache.set(track, info);
  return info;
}

function hasPhrase(info: TrackInfo, keyword: string): boolean {
  const key = normalizeText(keyword);
  if (!key) return false;
  if (key.includes(' ')) return info.text.includes(key) || info.artistNorm.includes(key);
  return info.tokens.has(key);
}

const ACOUSTIC_HINTS = [
  'acoustic',
  'unplugged',
  'soft',
  'soulful',
  'melody',
  'melodies',
  'ballad',
  'soothing',
  'gentle',
  'piano',
  'guitar',
  'slow',
  'calm',
  'lofi',
  'lo fi',
  'chill',
];

function acousticHintHits(track: Track): number {
  const info = trackInfo(track);
  let hits = 0;
  for (const hint of ACOUSTIC_HINTS) {
    if (hasPhrase(info, hint)) {
      hits += 1;
      if (hits >= 4) break;
    }
  }
  return hits;
}

function maxScoreAt(scores: number[], indices: number[]): number {
  let best = 0;
  for (const index of indices) {
    if (index < 0) continue;
    const value = scores[index] ?? 0;
    if (value > best) best = value;
  }
  return best;
}

function styleScoreFromInfo(info: TrackInfo, style: StyleDef): number {
  const hasLangGate = Boolean(style.languages && style.languages.length > 0);
  const langMatches = hasLangGate && Boolean(info.lang) && Boolean(style.languages?.includes(info.lang));
  let compatible = 0.92;
  if (hasLangGate) {
    if (!info.lang) compatible = 0.55;
    else if (langMatches) compatible = 1;
    else compatible = 0.28;
  }
  const base = hasLangGate ? (langMatches ? 0.55 : 0.12) : 0.45;

  let keywordHits = 0;
  for (const keyword of style.keywords) {
    if (hasPhrase(info, keyword)) {
      keywordHits += 1;
      if (keywordHits >= 5) break;
    }
  }

  let artistHits = 0;
  for (const hint of style.artistHints) {
    const key = normalizeText(hint);
    if (key && info.artistNorm.includes(key)) {
      artistHits += 1;
      if (artistHits >= 2) break;
    }
  }

  let yearAdj = 0;
  if (style.id === 'hindi-classic' && info.year > 0) {
    if (info.year <= 2012 && info.year >= 1955) yearAdj += 1.15;
    else if (info.year >= 2018) yearAdj -= 0.45;
  }

  return Math.max(0, (base + keywordHits * 0.9 + artistHits * 1.45 + yearAdj) * compatible);
}

function styleScore(track: Track, style: StyleDef): number {
  return styleScoreFromInfo(trackInfo(track), style);
}

function makePseudoTrack(title: string, artist: string, idSeed: string): Track | null {
  const cleanTitle = (title ?? '').trim();
  const cleanArtist = (artist ?? '').trim();
  if (!cleanTitle && !cleanArtist) return null;
  return {
    id: `pseudo:${idSeed}`,
    title: cleanTitle,
    artistId: '',
    artist: cleanArtist,
    albumId: '',
    album: '',
    duration: 0,
    trackNo: 0,
    tags: [],
  };
}

interface ArtistAccumulator {
  artistAffinity: Map<string, number>;
  artistDisplay: Map<string, string>;
  artistIds: Map<string, string>;
}

function accumulateArtists(acc: ArtistAccumulator, raw: string, weight: number, artistId?: string): void {
  const parts = artistParts(raw);
  parts.forEach((part, index) => {
    const key = normalizeText(part);
    if (!key) return;
    acc.artistAffinity.set(key, (acc.artistAffinity.get(key) ?? 0) + weight * (index === 0 ? 1 : 0.55));
    if (!acc.artistDisplay.has(key)) acc.artistDisplay.set(key, part);
    if (index === 0 && artistId && !acc.artistIds.has(key)) acc.artistIds.set(key, artistId);
  });
}

interface BuiltTaste {
  profile: TasteProfile;
  trackAffinity: Map<string, number>;
  artistAffinity: Map<string, number>;
  historyTracks: Track[];
  likedTracks: Track[];
  likedSet: Set<string>;
}

function isMusicTrack(track: Track | undefined): track is Track {
  return Boolean(track) && track?.source !== 'local' && track?.source !== 'archive';
}

function buildTaste(input: RecommendationInput): BuiltTaste {
  const trackAffinity = new Map<string, number>();
  const styleAffinity: Record<string, number> = {};
  for (const style of STYLE_DEFS) styleAffinity[style.id] = 0;
  const artistAcc: ArtistAccumulator = {
    artistAffinity: new Map(),
    artistDisplay: new Map(),
    artistIds: new Map(),
  };
  const langWeights = new Map<string, number>();

  const addStyleFromTrack = (track: Track, weight: number, scale = 1) => {
    for (const style of STYLE_DEFS) {
      const score = styleScore(track, style);
      if (score > 0) {
        styleAffinity[style.id] += weight * Math.min(2.6, score) * scale;
      }
    }
    const lang = langOf(track);
    if (lang) langWeights.set(lang, (langWeights.get(lang) ?? 0) + weight);
  };

  const addTasteTrack = (track: Track, weight: number) => {
    if (!isMusicTrack(track)) return;
    trackAffinity.set(track.id, (trackAffinity.get(track.id) ?? 0) + weight);
    accumulateArtists(artistAcc, track.artist, weight, track.artistId || undefined);
    addStyleFromTrack(track, weight);
  };

  /* History: newest first, gently decaying. */
  const history = Array.isArray(input.history) ? input.history : [];
  const historyTracks: Track[] = [];
  const seenHistoryTracks = new Set<string>();
  history.forEach((entry, index) => {
    if (!entry?.id) return;
    const weight = 1.4 * Math.pow(0.955, index) + 0.15;
    const track = tracksById[entry.id];
    if (
      entry.id.startsWith('local-') ||
      entry.id.startsWith('ia-') ||
      track?.source === 'local' ||
      track?.source === 'archive'
    ) {
      return;
    }
    if (isMusicTrack(track)) {
      addTasteTrack(track, weight);
      if (!seenHistoryTracks.has(track.id)) {
        seenHistoryTracks.add(track.id);
        historyTracks.push(track);
      }
      return;
    }
    // Unresolved history entry still contributes a little taste signal.
    const pseudo = makePseudoTrack(entry.title, entry.artist, entry.id);
    if (!pseudo) return;
    accumulateArtists(artistAcc, entry.artist, weight * 0.45);
    addStyleFromTrack(pseudo, weight * 0.45, 0.9);
  });

  /* Likes: newest first (likedIds grows at the end). */
  const likedIds = Array.isArray(input.likedIds) ? input.likedIds : [];
  const likedSet = new Set(likedIds);
  const likedTracks: Track[] = [];
  const reversedLiked = [...likedIds].reverse();
  reversedLiked.forEach((id, index) => {
    const track = tracksById[id];
    if (!isMusicTrack(track)) return;
    const weight = 1.2 * Math.pow(0.985, index);
    addTasteTrack(track, weight);
    likedTracks.push(track);
  });

  /* Custom playlists (saved Swar Mix copies are derived, so they don't feed taste). */
  const playlists = filterTastePlaylists(input.playlists ?? []);
  for (const playlist of playlists) {
    const ids = Array.isArray(playlist.trackIds) ? playlist.trackIds : [];
    for (const id of ids) {
      const track = tracksById[id];
      if (!isMusicTrack(track)) continue;
      addTasteTrack(track, 0.35);
    }
  }

  const styleRanking = STYLE_DEFS.map((style, index) => ({
    style,
    index,
    score: styleAffinity[style.id] ?? 0,
  })).sort((a, b) => b.score - a.score || a.index - b.index);

  const topAffinity = Math.max(0, styleRanking[0]?.score ?? 0);
  const langRanking = [...langWeights.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const preferredLanguages = langRanking.map(([lang]) => lang);

  let dominantId: string;
  if (topAffinity > 0.01) {
    dominantId = styleRanking[0].style.id;
  } else {
    dominantId = preferredLanguages.map((lang) => LANGUAGE_FALLBACK_STYLE[lang]).find(Boolean) ?? 'hindi-romantic';
  }

  const complementId = COMPLEMENT_STYLE[dominantId] ?? 'lofi-chill';
  let secondaryId = complementId === dominantId ? 'hindi-romantic' : complementId;
  const secondCandidate = styleRanking.find((entry) => entry.style.id !== dominantId && entry.score > 0);
  if (secondCandidate && secondCandidate.score >= Math.max(0.45, topAffinity * 0.12)) {
    secondaryId = secondCandidate.style.id;
  }
  if (secondaryId === dominantId) secondaryId = complementId === dominantId ? 'acoustic-soft' : complementId;

  let tertiaryId = '';
  const thirdCandidate = styleRanking.find(
    (entry) => entry.style.id !== dominantId && entry.style.id !== secondaryId,
  );
  if (thirdCandidate && thirdCandidate.score >= Math.max(0.75, topAffinity * 0.2)) {
    tertiaryId = thirdCandidate.style.id;
  }

  const topArtists = [...artistAcc.artistAffinity.entries()]
    .filter(([key, weight]) => weight > 0.3 && key.length >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 4)
    .map(([key, weight]) => {
      let artistId = artistAcc.artistIds.get(key);
      if (artistId && artistsById[artistId]) {
        // Keep the primary artist id when it resolves in the catalog.
      } else {
        artistId = undefined;
        for (const artist of Object.values(artistsById)) {
          if (normalizeText(artist.name) === key) {
            artistId = artist.id;
            break;
          }
        }
      }
      const display = artistAcc.artistDisplay.get(key) ?? key;
      return { name: display, weight, artistId };
    });

  let topSeed: Track | undefined;
  if (historyTracks.length > 0) {
    const pool = historyTracks.slice(0, 8);
    topSeed = [...pool].sort(
      (a, b) => (trackAffinity.get(b.id) ?? 0) - (trackAffinity.get(a.id) ?? 0),
    )[0];
  }
  if (!topSeed && likedTracks.length > 0) topSeed = likedTracks[0];
  if (!topSeed) {
    const candidates = [...trackAffinity.entries()]
      .map(([id, weight]) => ({ track: tracksById[id], weight }))
      .filter((entry): entry is { track: Track; weight: number } => isMusicTrack(entry.track))
      .sort((a, b) => b.weight - a.weight);
    topSeed = candidates[0]?.track;
  }

  const profile: TasteProfile = {
    dominantStyleId: dominantId,
    secondaryStyleId: secondaryId,
    tertiaryStyleId: tertiaryId,
    styleAffinity,
    topArtists,
    topSeedId: topSeed?.id,
    topSeedTitle: topSeed?.title ? scrubBrandText(topSeed.title) : undefined,
    topSeedArtist: topSeed?.artist ? scrubBrandText(topSeed.artist) : undefined,
    preferredLanguages,
    seedCount: historyTracks.length,
    likedCount: likedTracks.length,
    historyCount: history.length,
  };

  return {
    profile,
    trackAffinity,
    artistAffinity: artistAcc.artistAffinity,
    historyTracks,
    likedTracks,
    likedSet,
  };
}

/** Exposed for widgets that just want a snapshot of the listener's taste. */
export function analyzeTaste(input: RecommendationInput): TasteProfile {
  return buildTaste(input).profile;
}

export function hasTasteSeed(input: RecommendationInput): boolean {
  const history = Array.isArray(input?.history) ? input.history : [];
  if (history.some((entry) => {
    const track = tracksById[entry?.id];
    return Boolean(track) && track?.source !== 'local';
  })) {
    return true;
  }
  const likedIds = Array.isArray(input?.likedIds) ? input.likedIds : [];
  return likedIds.some((id) => {
    const track = tracksById[id];
    return Boolean(track) && track?.source !== 'local';
  });
}

function isSavedSwarCopyTitle(title?: string): boolean {
  // Matches every curated title: Supermix, Hindi Mix, [Regional] Mix,
  // Acoustic Mix, Discover Mix (plus legacy numbered mixes).
  return /^swar\s+(?:supermix|mix\s*\d+|[a-z]+\s+mix)\b/i.test((title ?? '').trim());
}

function filterTastePlaylists(playlists: RecPlaylistRef[]): RecPlaylistRef[] {
  return (Array.isArray(playlists) ? playlists : []).filter(
    (playlist) => !isSavedSwarCopyTitle(playlist?.title),
  );
}

function fingerprintOf(input: RecommendationInput): string {
  const liked = Array.isArray(input.likedIds) ? input.likedIds : [];
  const playlists = filterTastePlaylists(input.playlists ?? []);
  const parts = [
    `liked:${liked.join(',')}`,
    `playlists:${playlists.map((p) => `${p.id ?? ''}=${(p.trackIds ?? []).join(',')}`).join(';')}`,
    `name:${(input.listenerName ?? '').trim()}`,
    `lang:${input.discoveryLanguage ?? 'auto'}`,
  ];
  return hashHex(parts.join('|'));
}

/* ------------------------------------------------------------------ */
/*  Cache (memory + sessionStorage)                                    */
/* ------------------------------------------------------------------ */

const memoryCache = new Map<string, SwarRecommendations>();

function cacheKey(scope?: string): string {
  const clean = (scope ?? '').trim() || 'guest';
  return `${SWAR_CACHE_PREFIX}${clean}`;
}

function hasCacheShape(value: unknown): value is SwarRecommendations {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Partial<SwarRecommendations>;
  return (
    rec.version === SWAR_CACHE_VERSION &&
    typeof rec.fingerprint === 'string' &&
    Array.isArray(rec.mixes) &&
    Array.isArray(rec.shelves) &&
    Array.isArray(rec.historyIds) &&
    Boolean(rec.profile)
  );
}

function cacheStillValid(rec: SwarRecommendations, input: RecommendationInput): boolean {
  if (rec.version !== SWAR_CACHE_VERSION) return false;
  if (!rec.unlocked || !rec.complete) return false;
  if (rec.fingerprint !== fingerprintOf(input)) return false;

  const currentIds = new Set((input.history ?? []).map((entry) => entry.id).filter(Boolean));
  const cachedIds = new Set(rec.historyIds);
  let added = 0;
  for (const id of currentIds) if (!cachedIds.has(id)) added += 1;
  let removed = 0;
  for (const id of cachedIds) if (!currentIds.has(id)) removed += 1;

  if (added >= SWAR_AUTO_REFRESH_PLAYS) return false;
  if (removed >= 2 && removed > added) return false;
  if (currentIds.size === 0 && cachedIds.size > 0) return false;

  if (!SWAR_MIX_IDS.every((id) => rec.mixes.some((mix) => mix.id === id))) return false;
  if (rec.mixes.some((mix) => !mix?.playlist || !Array.isArray(mix.trackIds))) return false;
  const available = rec.mixes.every((mix) =>
    mix.trackIds.length >= MIN_MIX_TRACKS &&
    mix.trackIds.length <= MAX_MIX_TRACKS &&
    mix.trackIds.every((id) => Boolean(tracksById[id])),
  );
  return available;
}

function removeCached(scope?: string): void {
  const key = cacheKey(scope);
  memoryCache.delete(key);
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    /* storage unavailable — memory cache already cleared */
  }
}

/** Reads a valid cached recommendation bundle without touching the catalog. */
export function peekCachedRecommendations(input: RecommendationInput): SwarRecommendations | null {
  if (!hasTasteSeed(input)) return null;
  const key = cacheKey(input.scope);
  let rec = memoryCache.get(key) ?? null;
  if (!rec) {
    try {
      const raw = window.sessionStorage.getItem(key);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (hasCacheShape(parsed)) {
          rec = parsed;
          memoryCache.set(key, rec);
        }
      }
    } catch {
      rec = null;
    }
  }
  if (!rec) return null;
  if (!cacheStillValid(rec, input)) {
    removeCached(input.scope);
    return null;
  }
  return rec;
}

function storedRecommendations(rec: SwarRecommendations): void {
  const key = cacheKey(rec.scope);
  memoryCache.set(key, rec);
  if (!rec.complete) return;
  try {
    window.sessionStorage.setItem(key, JSON.stringify(rec));
  } catch {
    /* storage may be full — the in-memory cache still serves this tab */
  }
}

export function clearRecommendationCache(scope?: string): void {
  if (scope) {
    removeCached(scope);
    return;
  }
  memoryCache.clear();
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith(SWAR_CACHE_PREFIX)) keys.push(key);
    }
    for (const key of keys) window.sessionStorage.removeItem(key);
  } catch {
    /* storage unavailable — memory cache already cleared */
  }
}

/* ------------------------------------------------------------------ */
/*  Fetching helpers                                                   */
/* ------------------------------------------------------------------ */

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const run = async () => {
    for (;;) {
      const index = cursor;
      if (index >= items.length) return;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  };
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, () => run());
  await Promise.all(workers);
  return results;
}

function buildQueries(
  profile: TasteProfile,
  discoveryLanguage: DiscoveryLanguage = 'auto',
): string[] {
  const queries: string[] = [];
  const seen = new Set<string>();
  const add = (value?: string) => {
    if (!value) return;
    const query = scrubBrandText(value).replace(/\s+/g, ' ').trim();
    if (!query) return;
    const key = query.toLowerCase();
    if (seen.has(key) || queries.length >= 9) return;
    seen.add(key);
    queries.push(query);
  };

  const dominant = styleById(profile.dominantStyleId);
  const secondary = styleById(profile.secondaryStyleId);
  const regionalLang = pickRegionalLanguage(profile, discoveryLanguage);
  const langLabel =
    discoveryLanguage !== 'auto'
      ? discoveryLanguage
      : profile.preferredLanguages[0] || dominant?.languages?.[0] || 'hindi';

  // Taste-led picks first, then dedicated fresh feeds for the Hindi, regional
  // and acoustic mixes so every lineup slot has matching live tracks.
  add(dominant?.queries[0]);
  add(dominant?.queries[1]);
  add('hindi romantic songs');
  add(REGIONAL_LANGUAGE_QUERIES[regionalLang]);
  add('acoustic unplugged songs');
  add(`latest ${langLabel} songs 2026`);
  for (const artist of profile.topArtists.slice(0, 2)) add(`${artist.name} songs`);
  add(secondary?.queries[0]);
  add(profile.topSeedTitle ? `${profile.topSeedTitle} ${profile.topSeedArtist ?? ''}`.trim() : undefined);
  for (const extra of [dominant?.queries[2], dominant?.queries[3], secondary?.queries[1]]) {
    if (queries.length >= 9) break;
    add(extra);
  }
  return queries;
}

/* ------------------------------------------------------------------ */
/*  Mix + shelf selection                                              */
/* ------------------------------------------------------------------ */

interface MixContext {
  pool: Track[];
  poolById: Map<string, Track>;
  scores: Map<string, number[]>;
  trackAffinity: Map<string, number>;
  artistAffinity: Map<string, number>;
  likedSet: Set<string>;
  profile: TasteProfile;
  nonce: string;
  poolScore: (track: Track) => number;
  scoreOf: (track: Track, styleIdx: number) => number;
  isArtistMatch: (track: Track, artistName: string, artistId?: string) => boolean;
}

interface SelectOptions {
  key: string;
  target: number;
  artistCap: number;
  seedIds?: string[];
  exclude?: Set<string>;
  include: (track: Track, scores: number[]) => boolean;
  weight: (track: Track, scores: number[]) => number;
}

function selectTracks(ctx: MixContext, opts: SelectOptions): string[] {
  const excluded = opts.exclude;
  const ranked = ctx.pool
    .filter((track) => !excluded?.has(track.id))
    .map((track) => {
      const scores = ctx.scores.get(track.id) ?? EMPTY_SCORES;
      const value = opts.weight(track, scores) + pseudoRandom(`${ctx.nonce}:${opts.key}:${track.id}`) * 0.55;
      return { track, value };
    })
    .sort((a, b) => b.value - a.value || a.track.id.localeCompare(b.track.id));

  const result: string[] = [];
  const picked = new Set<string>();
  const seenTitles = new Set<string>();
  const artistCounts = new Map<string, number>();

  const tryAdd = (
    track: Track | undefined,
    cap: number,
    relaxInclude: boolean,
    relaxTitle = false,
  ): boolean => {
    if (!track || picked.has(track.id)) return false;
    if (excluded?.has(track.id)) return false;
    if (!relaxInclude && !opts.include(track, ctx.scores.get(track.id) ?? EMPTY_SCORES)) return false;
    const tKey = titleKey(track.title);
    if (!relaxTitle && tKey && seenTitles.has(tKey)) return false;
    const artistKey = primaryArtistKey(track.artist);
    const count = artistCounts.get(artistKey) ?? 0;
    if (count >= cap) return false;
    picked.add(track.id);
    if (tKey) seenTitles.add(tKey);
    artistCounts.set(artistKey, count + 1);
    result.push(track.id);
    return true;
  };

  if (opts.seedIds) {
    for (const id of opts.seedIds) {
      if (result.length >= opts.target) break;
      const seed = ctx.poolById.get(id) ?? tracksById[id];
      tryAdd(seed, opts.artistCap + 2, true);
    }
  }

  const caps = [opts.artistCap, opts.artistCap + 2, Number.POSITIVE_INFINITY];
  for (const cap of caps) {
    if (result.length >= opts.target) break;
    for (const entry of ranked) {
      if (result.length >= opts.target) break;
      tryAdd(entry.track, cap, false);
    }
  }
  if (result.length < opts.target) {
    for (const entry of ranked) {
      if (result.length >= opts.target) break;
      tryAdd(entry.track, Number.POSITIVE_INFINITY, true);
    }
  }
  if (result.length < opts.target) {
    for (const entry of ranked) {
      if (result.length >= opts.target) break;
      tryAdd(entry.track, Number.POSITIVE_INFINITY, true, true);
    }
  }
  return result.slice(0, opts.target);
}

function featuredArtistLine(trackIds: string[], fallback?: StyleDef): string {
  const counts = new Map<string, { name: string; count: number; first: number }>();
  trackIds.forEach((id, index) => {
    const track = tracksById[id];
    if (!track) return;
    artistParts(track.artist).forEach((part, partIndex) => {
      const key = normalizeText(part);
      if (!key) return;
      const prev = counts.get(key) ?? { name: part, count: 0, first: index };
      prev.count += partIndex === 0 ? 1 : 0.55;
      counts.set(key, prev);
    });
  });
  const top = [...counts.values()]
    .sort((a, b) => b.count - a.count || a.first - b.first)
    .slice(0, 3)
    .map((entry) => (entry.name.length > 28 ? `${entry.name.slice(0, 27).trim()}…` : entry.name));
  if (top.length === 0) return `${fallback?.short ?? 'Fresh'} picks`;
  return `${top.join(', ')} and more`;
}

function makeSwarMix(options: {
  index: number;
  id: string;
  title: string;
  kind: SwarMix['kind'];
  styleId?: string;
  trackIds: string[];
}): SwarMix | null {
  const finalIds = Array.from(new Set(options.trackIds.filter((id) => Boolean(tracksById[id])))).slice(
    0,
    MAX_MIX_TRACKS,
  );
  if (finalIds.length === 0) return null;
  const style = options.styleId ? styleById(options.styleId) : undefined;
  const title = scrubBrandText(options.title).slice(0, 90) || 'Swar Mix';
  const description = scrubBrandText(
    featuredArtistLine(finalIds, style),
  ).slice(0, 140);
  const playlist: Playlist = {
    id: options.id,
    title,
    description,
    art: artForNewPlaylist(options.index),
    trackIds: finalIds,
    tags: ['Swar Mix', ...(style ? [style.label] : [])],
    creator: 'Swar',
    loaded: true,
    swarMix: true,
  };
  return {
    id: options.id,
    title,
    description,
    badge: 'SWAR MIX',
    trackIds: finalIds,
    playlist,
    styleId: options.styleId,
    kind: options.kind,
  };
}

/* ------------------------------------------------------------------ */
/*  Audiobook shelf                                                    */
/* ------------------------------------------------------------------ */

interface GenreDef {
  id: string;
  label: string;
  query: string;
  keywords: string[];
}

const GENRE_DEFS: GenreDef[] = [
  {
    id: 'mystery',
    label: 'Mystery & Detective',
    query: 'mystery detective crime sherlock',
    keywords: ['mystery', 'detective', 'murder', 'crime', 'sherlock', 'holmes', 'poirot', 'christie', 'doyle', 'baskervilles', 'whodunit', 'inspector'],
  },
  {
    id: 'romance',
    label: 'Romance Classics',
    query: 'romance love story austen',
    keywords: ['romance', 'love', 'pride', 'prejudice', 'emma', 'austen', 'sensibility', 'eyre', 'wuthering', 'lovers'],
  },
  {
    id: 'horror',
    label: 'Horror & Gothic',
    query: 'horror gothic ghost supernatural',
    keywords: ['horror', 'gothic', 'ghost', 'haunted', 'dracula', 'frankenstein', 'supernatural', 'phantom', 'screw', 'vampire'],
  },
  {
    id: 'scifi',
    label: 'Sci-Fi & Fantasy',
    query: 'science fiction fantasy adventure',
    keywords: ['science', 'fiction', 'sci-fi', 'fantasy', 'mars', 'time machine', 'wells', 'verne', 'burroughs', 'wonderland', 'dragon', 'space', 'future'],
  },
  {
    id: 'adventure',
    label: 'Adventure Classics',
    query: 'adventure sea exploration',
    keywords: ['adventure', 'treasure', 'island', 'sea', 'voyage', 'exploration', 'moby', 'robinson', 'crusoe', 'kidnapped', 'monte cristo'],
  },
  {
    id: 'philosophy',
    label: 'Philosophy & Wisdom',
    query: 'philosophy psychology wisdom',
    keywords: ['philosophy', 'psychology', 'wisdom', 'meditations', 'republic', 'plato', 'nietzsche', 'stoic', 'art of war', 'essays', 'conduct'],
  },
  {
    id: 'history',
    label: 'History & Biography',
    query: 'history biography war',
    keywords: ['history', 'biography', 'war', 'memoir', 'chronicle', 'civilization', 'decline', 'fall', 'lives', 'autobiography', 'campaign'],
  },
  {
    id: 'stories',
    label: 'Short Stories & Fairy Tales',
    query: 'short stories fairy tales fables',
    keywords: ['short stories', 'stories', 'fairy', 'tales', 'fables', 'grimm', 'andersen', 'arabian', 'nights', 'aesop'],
  },
  {
    id: 'bengali',
    label: 'Bengali Classics',
    query: 'rabindranath tagore bengali',
    keywords: ['tagore', 'rabindranath', 'bengali', 'gitanjali', 'kabuliwala', 'ghare', 'baire', 'sangeet'],
  },
  {
    id: 'classic',
    label: 'Classic Literature',
    query: 'classic literature novel',
    keywords: ['classic', 'literature', 'novel', 'dickens', 'twain', 'tolstoy', 'dostoevsky', 'hugo', 'melville', 'kafka'],
  },
];

const FALLBACK_GENRE: GenreDef = {
  id: 'classic',
  label: 'Classic Literature',
  query: 'classic literature novel',
  keywords: [],
};

interface AudiobookPlan {
  author?: string;
  genre?: GenreDef;
  listenedKeys: Set<string>;
}

function makeAudiobookPlan(input: RecommendationInput): AudiobookPlan | null {
  const archiveTracks = new Map<string, { title: string; artist: string; bookTitle: string }>();

  const collectTrack = (id: string | undefined, fallbackTitle?: string, fallbackArtist?: string) => {
    if (!id) return;
    const track = tracksById[id];
    if (track && (track.source === 'archive' || id.startsWith('ia-'))) {
      if (!archiveTracks.has(id)) {
        archiveTracks.set(id, {
          title: track.title,
          artist: track.artist,
          bookTitle: track.album || track.title,
        });
      }
      return;
    }
    if (id.startsWith('ia-') && (fallbackTitle || fallbackArtist)) {
      if (!archiveTracks.has(id)) {
        archiveTracks.set(id, {
          title: fallbackTitle ?? '',
          artist: fallbackArtist ?? '',
          bookTitle: fallbackTitle ?? '',
        });
      }
    }
  };

  for (const entry of Array.isArray(input.history) ? input.history : []) {
    collectTrack(entry?.id, entry?.title, entry?.artist);
  }
  for (const id of Array.isArray(input.likedIds) ? input.likedIds : []) {
    collectTrack(id);
  }
  for (const playlist of Array.isArray(input.playlists) ? input.playlists : []) {
    for (const id of Array.isArray(playlist?.trackIds) ? playlist.trackIds : []) collectTrack(id);
  }

  if (archiveTracks.size === 0) return null;

  const authorCounts = new Map<string, { name: string; count: number }>();
  const listenedKeys = new Set<string>();
  const genreHits = new Map<string, number>();

  for (const info of archiveTracks.values()) {
    const creator = info.artist.trim();
    if (creator && !isGenericArtistName(creator) && creator.length <= 60) {
      const key = normalizeText(creator);
      if (key) {
        const prev = authorCounts.get(key) ?? { name: creator, count: 0 };
        prev.count += 1;
        authorCounts.set(key, prev);
      }
    }
    if (info.bookTitle) listenedKeys.add(titleKey(info.bookTitle));
    if (info.title) listenedKeys.add(titleKey(info.title));

    const text = normalizeText(`${info.bookTitle} ${info.title} ${info.artist}`);
    const tokens = new Set(text.split(' ').filter(Boolean));
    for (const genre of GENRE_DEFS) {
      let hits = 0;
      for (const keyword of genre.keywords) {
        const key = normalizeText(keyword);
        if (!key) continue;
        const matched = key.includes(' ') ? text.includes(key) : tokens.has(key);
        if (matched) {
          hits += 1;
          if (hits >= 3) break;
        }
      }
      if (hits > 0) genreHits.set(genre.id, (genreHits.get(genre.id) ?? 0) + hits);
    }
  }

  const topAuthor = [...authorCounts.values()].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  )[0];
  const topGenreId = [...genreHits.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const genre = GENRE_DEFS.find((entry) => entry.id === topGenreId);

  return {
    author: topAuthor?.name,
    genre: genre ?? (topAuthor ? undefined : FALLBACK_GENRE),
    listenedKeys,
  };
}

async function fetchAudiobookShelf(plan: AudiobookPlan): Promise<PersonalizedShelf | null> {
  const collected: Playlist[] = [];
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();

  const addBooks = (books: Playlist[]) => {
    for (const book of books ?? []) {
      if (!book?.id) continue;
      const key = titleKey(book.title);
      if (seenIds.has(book.id) || (key && seenTitles.has(key))) continue;
      seenIds.add(book.id);
      if (key) seenTitles.add(key);
      collected.push(book);
    }
  };

  if (plan.author) {
    addBooks(await searchAudiobooks(plan.author, 8));
  }
  if (plan.genre) {
    addBooks(await searchAudiobooks(plan.genre.query, 8));
  }

  const remaining = () => collected.filter((book) => !plan.listenedKeys.has(titleKey(book.title)));
  if (remaining().length < 6) {
    addBooks(await searchAudiobooks('', 12));
  }
  if (remaining().length < 6 && plan.genre) {
    addBooks(await searchAudiobooks(plan.genre.query, 12));
  }

  // Existing archive playlists already in the catalog make a cheap fallback.
  const existingArchive = PLAYLISTS.filter((playlist) => playlist.source === 'archive');
  addBooks(existingArchive);

  const filtered = remaining();
  const finalBooks = (filtered.length >= 4 ? filtered : collected).slice(0, 12);
  if (finalBooks.length === 0) return null;

  const author = plan.author;
  const genreLabel = plan.genre?.label ?? (author ? 'Classic Literature' : undefined);
  const label = author || genreLabel || 'Audiobooks';
  const title = `Because You Enjoyed ${label}`;
  const hint = author
    ? genreLabel
      ? `More from ${author} and similar ${genreLabel.toLowerCase()} listens`
      : `More audiobooks from ${author}`
    : `Audiobook picks in ${genreLabel ?? 'Classic Literature'}`;

  return {
    id: 'audiobook-for-you',
    kind: 'audiobook',
    title,
    hint,
    playlistIds: finalBooks.map((book) => book.id),
    playlists: finalBooks,
    authorName: author,
    genreLabel,
  };
}

/* ------------------------------------------------------------------ */
/*  Generation                                                         */
/* ------------------------------------------------------------------ */

function emptyProfile(): TasteProfile {
  const emptyAffinity: Record<string, number> = {};
  for (const style of STYLE_DEFS) emptyAffinity[style.id] = 0;
  return {
    dominantStyleId: 'hindi-romantic',
    secondaryStyleId: 'lofi-chill',
    tertiaryStyleId: '',
    styleAffinity: emptyAffinity,
    topArtists: [],
    preferredLanguages: [],
    seedCount: 0,
    likedCount: 0,
    historyCount: 0,
  };
}

function lockedRecommendations(input: RecommendationInput): SwarRecommendations {
  return {
    version: SWAR_CACHE_VERSION,
    fingerprint: fingerprintOf(input),
    generatedAt: Date.now(),
    historyIds: [],
    unlocked: false,
    profile: emptyProfile(),
    mixes: [],
    shelves: [],
    complete: false,
    nonce: '',
    scope: (input.scope ?? '').trim() || 'guest',
    listenerName: input.listenerName,
  };
}

export async function generateRecommendations(
  input: RecommendationInput,
  options?: { force?: boolean },
): Promise<SwarRecommendations> {
  if (!hasTasteSeed(input)) return lockedRecommendations(input);
  if (!options?.force) {
    const cached = peekCachedRecommendations(input);
    if (cached) return cached;
  }

  const scope = (input.scope ?? '').trim() || 'guest';
  const listenerName = (input.listenerName ?? '').trim();
  const fingerprint = fingerprintOf(input);
  const nonce = `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;

  const taste = buildTaste(input);
  const { profile, trackAffinity, artistAffinity, likedSet } = taste;
  const dominantId = profile.dominantStyleId;
  const secondaryId = profile.secondaryStyleId;
  const dominantIdx = STYLE_INDEX[dominantId] ?? 0;
  const secondaryIdx = STYLE_INDEX[secondaryId] ?? 0;

  /* Kick off audiobook lookup in parallel with fresh music searches. */
  const audiobookPlan = makeAudiobookPlan(input);
  const audiobookPromise: Promise<PersonalizedShelf | null> = audiobookPlan
    ? fetchAudiobookShelf(audiobookPlan).catch(() => null)
    : Promise.resolve(null);

  /* Fresh music searches: styles, top artists, seed song, 2026 language picks. */
  const queries = buildQueries(profile, input.discoveryLanguage);
  const searchBatches = await mapWithConcurrency(queries, 3, async (query) => {
    try {
      return await searchSaavnSongs(query, 24);
    } catch {
      return [] as Track[];
    }
  });

  /* Deduped playable music pool: fresh fetched tracks first, then the live catalog. */
  const pool: Track[] = [];
  const poolById = new Map<string, Track>();
  const considerTrack = (candidate: Track | undefined) => {
    if (!candidate?.id) return;
    const track = tracksById[candidate.id] ?? candidate;
    if (track.source === 'local' || track.source === 'archive') return;
    if (poolById.has(track.id)) return;
    poolById.set(track.id, track);
    pool.push(track);
  };
  for (const batch of searchBatches) {
    for (const track of batch ?? []) considerTrack(track);
  }
  for (const track of TRACKS) considerTrack(track);

  /* Pre-compute style affinities for every pool track. */
  const scores = new Map<string, number[]>();
  for (const track of pool) {
    const info = trackInfo(track);
    scores.set(
      track.id,
      STYLE_DEFS.map((style) => styleScoreFromInfo(info, style)),
    );
  }

  const scoreOf = (track: Track, styleIdx: number): number => {
    if (styleIdx < 0) return 0;
    return scores.get(track.id)?.[styleIdx] ?? 0;
  };

  const poolScoreCache = new Map<string, number>();
  const preferredLanguages = profile.preferredLanguages;
  const poolScore = (track: Track): number => {
    const cached = poolScoreCache.get(track.id);
    if (cached !== undefined) return cached;
    const affinity = trackAffinity.get(track.id) ?? 0;
    const artistAffinityValue = Math.min(1.6, artistAffinity.get(primaryArtistKey(track.artist)) ?? 0);
    const lang = langOf(track);
    const langBonus = lang
      ? preferredLanguages[0] === lang
        ? 0.45
        : preferredLanguages.includes(lang)
          ? 0.2
          : 0
      : 0;
    const year = yearOf(track);
    const fresh = year >= 2023 ? 0.28 : year >= 2020 ? 0.12 : 0;
    const pop = Math.min(1, Math.log10((track.popularity ?? 0) + 1) / 5) * 0.35;
    const value =
      affinity * 1.3 +
      artistAffinityValue * 0.38 +
      langBonus +
      fresh +
      pop +
      scoreOf(track, dominantIdx) * 0.5 +
      scoreOf(track, secondaryIdx) * 0.2;
    poolScoreCache.set(track.id, value);
    return value;
  };

  const isArtistMatch = (track: Track, artistName: string, artistId?: string): boolean => {
    if (artistId && track.artistId === artistId) return true;
    const key = normalizeText(artistName);
    if (!key) return false;
    if (primaryArtistKey(track.artist) === key) return true;
    return artistParts(track.artist).some((part) => normalizeText(part) === key);
  };

  const ctx: MixContext = {
    pool,
    poolById,
    scores,
    trackAffinity,
    artistAffinity,
    likedSet,
    profile,
    nonce,
    poolScore,
    scoreOf,
    isArtistMatch,
  };

  const topArtistNames = profile.topArtists.slice(0, 3).map((artist) => normalizeText(artist.name));
  const matchesTopArtist = (track: Track) => {
    const key = primaryArtistKey(track.artist);
    return topArtistNames.length > 0 && topArtistNames.includes(key);
  };

  const favoriteTracks = pool
    .filter((track) => (trackAffinity.get(track.id) ?? 0) > 0)
    .sort((a, b) => (trackAffinity.get(b.id) ?? 0) - (trackAffinity.get(a.id) ?? 0));
  const favoriteIds = favoriteTracks.slice(0, 5).map((track) => track.id);
  const seedTrack = profile.topSeedId ? poolById.get(profile.topSeedId) ?? tracksById[profile.topSeedId] : undefined;
  const historyAllSet = new Set((input.history ?? []).map((entry) => entry.id).filter(Boolean));

  /* ------------------------------ Build mixes ------------------------------ */

  const mixes: SwarMix[] = [];
  const pushMix = (mix: SwarMix | null) => {
    if (mix) mixes.push(mix);
  };

  /* 1 — Swar Supermix: favorites, favorite artists and fresh similar songs. */
  const superIds = selectTracks(ctx, {
    key: 'swar-supermix',
    target: 30,
    artistCap: 4,
    seedIds: Array.from(new Set([...(seedTrack ? [seedTrack.id] : []), ...favoriteIds])).slice(0, 5),
    include: (track, s) =>
      (trackAffinity.get(track.id) ?? 0) > 0 ||
      (s[dominantIdx] ?? 0) >= 0.5 ||
      (s[secondaryIdx] ?? 0) >= 0.5 ||
      matchesTopArtist(track) ||
      (langOf(track) !== '' && preferredLanguages.includes(langOf(track))),
    weight: (track, s) =>
      poolScore(track) * 1.15 +
      (trackAffinity.get(track.id) ?? 0) * 0.35 +
      (favoriteIds.includes(track.id) ? 0.85 : 0) +
      (s[dominantIdx] ?? 0) * 0.8 +
      (matchesTopArtist(track) ? 0.55 : 0) +
      0.2,
  });
  pushMix(
    makeSwarMix({
      index: mixes.length,
      id: 'swar-supermix',
      title: 'Swar Supermix',
      kind: 'supermix',
      styleId: dominantId,
      trackIds: superIds,
    }),
  );

  const hindiStyleIdxs = ['hindi-romantic', 'sad-heartbreak', 'hindi-classic', 'sufi-ghazal']
    .map((id) => STYLE_INDEX[id])
    .filter((idx): idx is number => typeof idx === 'number' && idx >= 0);
  const hindiRomanticIdx = STYLE_INDEX['hindi-romantic'] ?? -1;
  const hindiClassicIdx = STYLE_INDEX['hindi-classic'] ?? -1;
  const acousticIdx = STYLE_INDEX['acoustic-soft'] ?? -1;
  const lofiIdx = STYLE_INDEX['lofi-chill'] ?? -1;
  const regionalLang = pickRegionalLanguage(profile, input.discoveryLanguage);
  const regionalLabel = REGIONAL_LANGUAGE_LABELS[regionalLang] ?? 'Bengali';
  const regionalStyleId = REGIONAL_LANGUAGE_STYLE[regionalLang];
  const regionalStyleIdx = regionalStyleId ? STYLE_INDEX[regionalStyleId] ?? -1 : -1;
  const isHindiTrack = (track: Track): boolean => {
    const lang = langOf(track);
    return lang === 'hindi' || lang === 'urdu';
  };

  /* 2 — Swar Hindi Mix: Hindi hits, romantic tracks and evergreens matching the vibe. */
  const hindiSeeds = favoriteTracks
    .filter(
      (track) =>
        isHindiTrack(track) ||
        maxScoreAt(scores.get(track.id) ?? EMPTY_SCORES, hindiStyleIdxs) >= 0.5,
    )
    .slice(0, 3)
    .map((track) => track.id);
  const hindiIds = selectTracks(ctx, {
    key: 'swar-hindi',
    target: 28,
    artistCap: 4,
    seedIds: hindiSeeds,
    include: (track, s) => {
      const lang = langOf(track);
      const styleSignal = maxScoreAt(s, hindiStyleIdxs);
      return (
        lang === 'hindi' ||
        lang === 'urdu' ||
        (lang === '' && styleSignal >= 0.55) ||
        styleSignal >= 0.8
      );
    },
    weight: (track, s) => {
      const lang = langOf(track);
      const hindi = lang === 'hindi' || lang === 'urdu';
      const styleSignal = maxScoreAt(s, hindiStyleIdxs);
      const year = yearOf(track);
      const evergreen = hindi && year > 0 && year <= 2012 ? 0.55 : 0;
      return (
        poolScore(track) * 0.9 +
        (hindi ? 1.55 : 0) +
        styleSignal * 1.6 +
        (hindiClassicIdx >= 0 ? (s[hindiClassicIdx] ?? 0) * 0.55 : 0) +
        evergreen +
        (favoriteIds.includes(track.id) ? 0.4 : 0) +
        (matchesTopArtist(track) ? 0.3 : 0) +
        0.25
      );
    },
  });
  pushMix(
    makeSwarMix({
      index: mixes.length,
      id: 'swar-hindi',
      title: 'Swar Hindi Mix',
      kind: 'hindi',
      styleId: hindiRomanticIdx >= 0 ? 'hindi-romantic' : dominantId,
      trackIds: hindiIds,
    }),
  );

  /* 3 — Swar [Regional] Mix: adapts to the regional language in history/likes, default Bengali. */
  const regionalSeeds = favoriteTracks
    .filter(
      (track) =>
        langOf(track) === regionalLang ||
        (regionalStyleIdx >= 0 && scoreOf(track, regionalStyleIdx) >= 0.5),
    )
    .slice(0, 3)
    .map((track) => track.id);
  const regionalIds = selectTracks(ctx, {
    key: `swar-regional-${regionalLang}`,
    target: 28,
    artistCap: 4,
    seedIds: regionalSeeds,
    include: (track, s) =>
      langOf(track) === regionalLang ||
      (regionalStyleIdx >= 0 && (s[regionalStyleIdx] ?? 0) >= 0.5),
    weight: (track, s) => {
      const langMatch = langOf(track) === regionalLang;
      const regionalSignal = regionalStyleIdx >= 0 ? (s[regionalStyleIdx] ?? 0) : 0;
      return (
        poolScore(track) * 0.9 +
        (langMatch ? 2.7 : 0) +
        regionalSignal * 1.4 +
        (favoriteIds.includes(track.id) ? 0.35 : 0) +
        (matchesTopArtist(track) ? 0.25 : 0) +
        0.2
      );
    },
  });
  pushMix(
    makeSwarMix({
      index: mixes.length,
      id: 'swar-regional',
      title: `Swar ${regionalLabel} Mix`,
      kind: 'regional',
      styleId: regionalStyleIdx >= 0 && regionalStyleId ? regionalStyleId : dominantId,
      trackIds: regionalIds,
    }),
  );

  /* 4 — Swar Acoustic Mix: unplugged, soothing, acoustic and soulful picks. */
  const acousticSeeds = favoriteTracks
    .filter(
      (track) =>
        (acousticIdx >= 0 && scoreOf(track, acousticIdx) >= 0.5) ||
        (lofiIdx >= 0 && scoreOf(track, lofiIdx) >= 0.5) ||
        acousticHintHits(track) > 0,
    )
    .slice(0, 3)
    .map((track) => track.id);
  const acousticIds = selectTracks(ctx, {
    key: 'swar-acoustic',
    target: 26,
    artistCap: 4,
    seedIds: acousticSeeds,
    include: (track, s) =>
      (acousticIdx >= 0 && (s[acousticIdx] ?? 0) >= 0.5) ||
      (lofiIdx >= 0 && (s[lofiIdx] ?? 0) >= 0.5) ||
      acousticHintHits(track) >= 1,
    weight: (track, s) => {
      const acousticScore = acousticIdx >= 0 ? (s[acousticIdx] ?? 0) : 0;
      const lofiScore = lofiIdx >= 0 ? (s[lofiIdx] ?? 0) : 0;
      return (
        poolScore(track) * 0.85 +
        acousticScore * 2.2 +
        lofiScore * 0.75 +
        Math.min(3, acousticHintHits(track)) * 0.32 +
        (favoriteIds.includes(track.id) ? 0.4 : 0) +
        0.25
      );
    },
  });
  pushMix(
    makeSwarMix({
      index: mixes.length,
      id: 'swar-acoustic',
      title: 'Swar Acoustic Mix',
      kind: 'acoustic',
      styleId: acousticIdx >= 0 ? 'acoustic-soft' : dominantId,
      trackIds: acousticIds,
    }),
  );

  /* 5 — Swar Discover Mix: fresh tracks matching the vibe, never heard yet. */
  const discoverIds = selectTracks(ctx, {
    key: 'swar-discover',
    target: 28,
    artistCap: 5,
    exclude: historyAllSet,
    include: (track, s) =>
      (s[dominantIdx] ?? 0) >= 0.5 ||
      (s[secondaryIdx] ?? 0) >= 0.5 ||
      (langOf(track) !== '' && preferredLanguages.includes(langOf(track))),
    weight: (track, s) => {
      const year = yearOf(track);
      const fresh = year >= 2024 ? 0.85 : year >= 2021 ? 0.5 : 0.2;
      const unheard =
        !likedSet.has(track.id) && (trackAffinity.get(track.id) ?? 0) === 0 ? 0.4 : 0;
      const pop = Math.min(1, Math.log10((track.popularity ?? 0) + 1) / 5) * 0.5;
      return (
        fresh +
        unheard +
        (s[dominantIdx] ?? 0) * 1.25 +
        (s[secondaryIdx] ?? 0) * 0.55 +
        pop +
        0.15
      );
    },
  });
  pushMix(
    makeSwarMix({
      index: mixes.length,
      id: 'swar-discover',
      title: 'Swar Discover Mix',
      kind: 'discover',
      styleId: dominantId,
      trackIds: discoverIds,
    }),
  );

  /* ------------------------------ Build shelves ------------------------------ */

  const shelves: PersonalizedShelf[] = [];
  const recentExclude = new Set((input.history ?? []).slice(0, 10).map((entry) => entry.id));

  /* Made For [First Name] — favorites + fresh discoveries, excluding recent plays. */
  const madeForIds = selectTracks(ctx, {
    key: 'made-for-you',
    target: 20,
    artistCap: 3,
    exclude: recentExclude,
    include: (track, s) =>
      (trackAffinity.get(track.id) ?? 0) > 0 ||
      (s[dominantIdx] ?? 0) >= 0.5 ||
      (s[secondaryIdx] ?? 0) >= 0.5 ||
      matchesTopArtist(track),
    weight: (track, s) =>
      poolScore(track) +
      (s[dominantIdx] ?? 0) * 0.9 +
      (s[secondaryIdx] ?? 0) * 0.3 +
      ((trackAffinity.get(track.id) ?? 0) > 0 ? 0.5 : 0) +
      (historyAllSet.has(track.id) ? 0 : 0.35),
  });
  if (madeForIds.length >= 10) {
    shelves.push({
      id: 'made-for-you',
      kind: 'made-for-you',
      title: `Made For ${listenerName || 'You'}`,
      hint: 'Picked from your favorite artists and styles, plus fresh discoveries',
      trackIds: madeForIds,
    });
  }

  /* Because You Listened To [Top Artist] — top tracks + similar-vibe songs. */
  for (const artist of profile.topArtists.slice(0, 2)) {
    const ownTracks = pool.filter(
      (track) => isArtistMatch(track, artist.name, artist.artistId) && !recentExclude.has(track.id),
    );
    let artistStyleIdx = dominantIdx;
    if (ownTracks.length > 0) {
      let best = -1;
      STYLE_DEFS.forEach((_style, idx) => {
        const total = ownTracks.reduce((sum, track) => sum + scoreOf(track, idx), 0);
        if (total > best) {
          best = total;
          artistStyleIdx = idx;
        }
      });
    }
    const artistLangWeights = new Map<string, number>();
    for (const track of ownTracks) {
      const lang = langOf(track);
      if (lang) artistLangWeights.set(lang, (artistLangWeights.get(lang) ?? 0) + 1);
    }
    const artistLang = [...artistLangWeights.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    const artistSeeds = [...ownTracks]
      .sort((a, b) => poolScore(b) - poolScore(a))
      .slice(0, 3)
      .map((track) => track.id);
    const artistShelfIds = selectTracks(ctx, {
      key: `artist-${slugKey(artist.name)}`,
      target: 18,
      artistCap: 2,
      seedIds: artistSeeds,
      exclude: recentExclude,
      include: (track, s) =>
        isArtistMatch(track, artist.name, artist.artistId) ||
        (s[artistStyleIdx] ?? 0) >= 0.5 ||
        (s[dominantIdx] ?? 0) >= 0.55 ||
        (artistLang !== '' && langOf(track) === artistLang),
      weight: (track, s) =>
        (isArtistMatch(track, artist.name, artist.artistId) ? 3.2 : 0) +
        (s[artistStyleIdx] ?? 0) * 1.45 +
        (s[dominantIdx] ?? 0) * 0.45 +
        poolScore(track) * 0.75 +
        (historyAllSet.has(track.id) ? 0 : 0.15),
    });
    if (artistShelfIds.length >= 8) {
      shelves.push({
        id: `artist-${slugKey(artist.name)}`,
        kind: 'artist',
        title: `Because You Listened To ${scrubBrandText(artist.name)}`,
        hint: `Top tracks and similar-vibe songs from ${scrubBrandText(artist.name)}`,
        trackIds: artistShelfIds,
        artistName: artist.name,
      });
    }
  }

  /* Audiobook shelf: only when archive listening exists. */
  const audiobookShelf = await audiobookPromise;
  if (audiobookShelf) shelves.push(audiobookShelf);

  const complete = SWAR_MIX_IDS.every((id) => {
    const mix = mixes.find((item) => item.id === id);
    if (!mix) return false;
    return mix.trackIds.length >= MIN_MIX_TRACKS && mix.trackIds.length <= MAX_MIX_TRACKS;
  });

  const recommendations: SwarRecommendations = {
    version: SWAR_CACHE_VERSION,
    fingerprint,
    generatedAt: Date.now(),
    historyIds: (input.history ?? []).map((entry) => entry.id).filter(Boolean),
    unlocked: true,
    profile,
    mixes,
    shelves,
    complete,
    nonce,
    scope,
    listenerName: listenerName || undefined,
  };
  storedRecommendations(recommendations);
  return recommendations;
}

/* ------------------------------------------------------------------ */
/*  Catalog activation                                                 */
/* ------------------------------------------------------------------ */

function mixNeedsRegister(existing: Playlist | undefined, desired: Playlist): boolean {
  if (!existing) return true;
  if (!desired.swarMix) return false;
  if (existing.swarMix !== true) return true;
  if (existing.title !== desired.title || existing.description !== desired.description) return true;
  if (existing.creator !== desired.creator || existing.loaded !== true) return true;
  if (existing.trackIds.length !== desired.trackIds.length) return true;
  return existing.trackIds.some((id, index) => id !== desired.trackIds[index]);
}

/**
 * Registers generated Swar Mixes (and audiobook picks) in the live catalog and
 * pins their tracks so they survive catalog persistence. Safe to call repeatedly:
 * the catalog only updates when something actually changed.
 */
export function activateRecommendations(recs: SwarRecommendations): void {
  if (!recs || !recs.unlocked) return;
  const pin: string[] = [];
  const desired: Playlist[] = [];

  for (const mix of recs.mixes) {
    if (!mix?.playlist) continue;
    desired.push(mix.playlist);
    pin.push(...mix.trackIds);
  }
  for (const shelf of recs.shelves) {
    for (const book of shelf.playlists ?? []) {
      if (book?.id) desired.push(book);
    }
  }

  if (pin.length > 0) pinTracks(Array.from(new Set(pin)));

  const toRegister: Playlist[] = [];
  const seen = new Set<string>();
  for (const playlist of desired) {
    if (!playlist?.id || seen.has(playlist.id)) continue;
    seen.add(playlist.id);
    const existing = playlistsById[playlist.id];
    if (mixNeedsRegister(existing, playlist)) toRegister.push(playlist);
  }
  if (toRegister.length > 0) registerBundle({ playlists: toRegister });
}
