import type { Track } from '../types';

const LRCLIB_BASE = 'https://lrclib.net/api';
const CACHE_PREFIX = 'mv-lyrics-v1:';
const CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12_000;

export interface LyricLine {
  time: number;
  text: string;
}

export interface LyricsResult {
  lines: LyricLine[];
  plainLyrics: string | null;
  instrumental: boolean;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  fetchedAt: number;
}

interface RawLyrics {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

interface CacheEnvelope {
  at: number;
  result: LyricsResult | null;
}

function cleanText(value: string | null | undefined): string {
  return typeof value === 'string' ? value.replace(/\r\n/g, '\n').trim() : '';
}

function normalize(value: string | null | undefined): string {
  return cleanText(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&amp;/g, '&')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function queryTitle(title: string): string {
  return title
    .replace(/\s*[\(\[][^)\]]*(official|video|lyric|audio|remaster|version|edit|slowed|reverb|from|feat)[^)\]]*[\)\]]/gi, '')
    .replace(/\s+/g, ' ')
    .trim() || title.trim();
}

function parseTimestamp(minutes: string, seconds: string, fraction?: string): number {
  const mm = Number.parseInt(minutes, 10);
  const ss = Number.parseInt(seconds, 10);
  if (!Number.isFinite(mm) || !Number.isFinite(ss)) return 0;
  let ms = 0;
  if (fraction) {
    ms = Number.parseInt(fraction.padEnd(3, '0').slice(0, 3), 10);
    if (!Number.isFinite(ms)) ms = 0;
  }
  return Math.max(0, mm * 60 + ss + ms / 1000);
}

/** Parses LRC `[mm:ss.xx]` timestamps, including multiple stamps on one line. */
export function parseSyncedLyrics(raw: string | null | undefined): LyricLine[] {
  const source = cleanText(raw);
  if (!source) return [];

  const offsetMatch = /\[offset:([+-]?\d+)\]/i.exec(source);
  const offsetSeconds = offsetMatch ? Number.parseInt(offsetMatch[1], 10) / 1000 : 0;
  const timestamp = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  const parsed: LyricLine[] = [];

  for (const rawLine of source.split('\n')) {
    const stamps: number[] = [];
    let match: RegExpExecArray | null;
    timestamp.lastIndex = 0;
    while ((match = timestamp.exec(rawLine)) !== null) {
      stamps.push(parseTimestamp(match[1], match[2], match[3]));
    }
    if (stamps.length === 0) continue;
    const text = rawLine.replace(timestamp, '').trim();
    if (!text) continue;
    for (const time of stamps) {
      parsed.push({ time: Math.max(0, time + offsetSeconds), text });
    }
  }

  parsed.sort((a, b) => a.time - b.time || a.text.localeCompare(b.text));
  return parsed;
}

/** Returns the last line whose timestamp is at or before `time`, or -1. */
export function findActiveLyricIndex(lines: LyricLine[], time: number): number {
  if (lines.length === 0) return -1;
  let low = 0;
  let high = lines.length - 1;
  let result = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].time <= time + 0.08) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result;
}

function toResult(raw: RawLyrics): LyricsResult {
  const lines = parseSyncedLyrics(raw.syncedLyrics);
  const plain = cleanText(raw.plainLyrics);
  return {
    lines,
    plainLyrics: plain || null,
    instrumental: Boolean(raw.instrumental),
    trackName: cleanText(raw.trackName) || 'Unknown track',
    artistName: cleanText(raw.artistName) || 'Unknown artist',
    albumName: cleanText(raw.albumName) || undefined,
    duration: typeof raw.duration === 'number' ? raw.duration : undefined,
    fetchedAt: Date.now(),
  };
}

function hasLyrics(result: LyricsResult | null): boolean {
  return Boolean(result && (result.instrumental || result.lines.length > 0 || result.plainLyrics));
}

function readCache(track: Track): LyricsResult | null | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.localStorage.getItem(CACHE_PREFIX + track.id);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CacheEnvelope;
    if (!parsed || typeof parsed.at !== 'number' || Date.now() - parsed.at > CACHE_TTL_MS) {
      window.localStorage.removeItem(CACHE_PREFIX + track.id);
      return undefined;
    }
    return parsed.result ?? null;
  } catch {
    return undefined;
  }
}

function writeCache(track: Track, result: LyricsResult | null): void {
  if (typeof window === 'undefined') return;
  try {
    const envelope: CacheEnvelope = { at: Date.now(), result };
    window.localStorage.setItem(CACHE_PREFIX + track.id, JSON.stringify(envelope));
  } catch {
    /* storage can be full or unavailable */
  }
}

async function fetchJson(url: string): Promise<{ status: number; data: unknown }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return { status: response.status, data };
  } finally {
    window.clearTimeout(timer);
  }
}

function isRawLyrics(value: unknown): value is RawLyrics {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function scoreCandidate(raw: RawLyrics, track: Track, duration: number): number {
  const wantedTitle = normalize(queryTitle(track.title));
  const wantedArtist = normalize(track.artist);
  const candidateTitle = normalize(raw.trackName);
  const candidateArtist = normalize(raw.artistName);
  let score = 0;

  if (wantedTitle && candidateTitle === wantedTitle) score += 6;
  else if (wantedTitle && (candidateTitle.includes(wantedTitle) || wantedTitle.includes(candidateTitle))) {
    score += 3;
  }
  if (wantedArtist && candidateArtist === wantedArtist) score += 4;
  else if (wantedArtist && (candidateArtist.includes(wantedArtist) || wantedArtist.includes(candidateArtist))) {
    score += 2;
  }

  const candidateDuration = typeof raw.duration === 'number' ? raw.duration : 0;
  if (duration > 0 && candidateDuration > 0) {
    const diff = Math.abs(duration - candidateDuration);
    if (diff <= 2) score += 5;
    else if (diff <= 5) score += 3;
    else if (diff <= 10) score += 1;
    else score -= 2;
  }

  if (raw.syncedLyrics) score += 2;
  else if (raw.plainLyrics) score += 1;
  if (raw.instrumental) score += 0.5;
  return score;
}

async function fetchExact(track: Track, duration: number): Promise<RawLyrics | null> {
  const params = new URLSearchParams({
    track_name: queryTitle(track.title),
    artist_name: track.artist,
  });
  if (duration > 0) params.set('duration', String(Math.round(duration)));
  try {
    const { status, data } = await fetchJson(`${LRCLIB_BASE}/get?${params.toString()}`);
    if (status === 200 && isRawLyrics(data)) return data;
  } catch {
    /* fall through to search */
  }
  return null;
}

async function fetchSearch(track: Track, duration: number): Promise<RawLyrics | null> {
  const attempts = [
    new URLSearchParams({
      track_name: queryTitle(track.title),
      artist_name: track.artist,
    }),
    new URLSearchParams({ q: `${queryTitle(track.title)} ${track.artist}`.trim() }),
  ];

  for (const params of attempts) {
    try {
      const { status, data } = await fetchJson(`${LRCLIB_BASE}/search?${params.toString()}`);
      if (status !== 200 || !Array.isArray(data)) continue;
      const candidates = data.filter(isRawLyrics);
      if (candidates.length === 0) continue;
      const ranked = candidates
        .map((candidate) => ({ candidate, score: scoreCandidate(candidate, track, duration) }))
        .sort((a, b) => b.score - a.score);
      const best = ranked[0]?.candidate;
      if (best && hasLyrics(toResult(best))) return best;
    } catch {
      /* try the next search shape */
    }
  }
  return null;
}

/**
 * Fetches synced + plain lyrics from LRCLIB, with an exact match first and a
 * ranked search fallback. Results (including "no lyrics") are cached locally.
 */
export async function fetchLyrics(track: Track, duration = 0): Promise<LyricsResult | null> {
  const cached = readCache(track);
  if (cached !== undefined) return cached;

  let raw = await fetchExact(track, duration);
  if (!raw) raw = await fetchSearch(track, duration);

  const result = raw ? toResult(raw) : null;
  writeCache(track, result);
  return result;
}
