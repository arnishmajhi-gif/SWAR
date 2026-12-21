/**
 * Multi-platform playlist import engine for Swar.
 *
 * - URL parsing via `new URL(...)`: strips tracking params (`si`, `feature`,
 *   `pp`, `utm_*`, …), supports every playlist link shape for YouTube /
 *   YouTube Music / Spotify (including `spotify.link`) / Apple Music.
 * - YouTube & YouTube Music: races the official RSS/Atom feed (via CORS
 *   proxies), Invidious + Piped mirrors, `ytInitialData` page parsing and the
 *   `r.jina.ai` reader markdown — no single point of failure.
 * - Spotify: resolves `spotify.link` short links, then races the embed page
 *   (`__NEXT_DATA__`), the full public page and the `r.jina.ai` reader views
 *   (embed + full page).
 * - Apple Music: races CORS-proxied HTML (JSON-LD `MusicPlaylist` /
 *   `serialized-server-data`) and `r.jina.ai` markdown track/artist pairs.
 * - Every parser is isolated in try/catch so one malformed mirror/response
 *   never breaks an import — the next fallback takes over seamlessly.
 * - Song/video titles are cleaned before live HD-first matching.
 */
import { searchAudius, searchSaavnSongs, searchYouTube } from './musicApi';
import { artForId, registerBundle } from '../data/catalog';
import type { Album, Artist, Track } from '../types';

/* ------------------------------ Public types ------------------------------ */

export type ImportPlatform = 'youtube' | 'youtube-music' | 'spotify' | 'apple-music' | 'text';

export interface ImportedTrackSeed {
  title: string;
  artist?: string;
  duration?: number;
  /** Exact YouTube video id when the source playlist provides one. */
  videoId?: string;
}

export type DiscoveryProgressHandler = (found: number) => void;

export interface ExtractedPlaylist {
  platform: ImportPlatform;
  title: string;
  coverUrl?: string;
  tracks: ImportedTrackSeed[];
  sourceUrl?: string;
}

export interface ImportPlaylistPrefill {
  url?: string;
  text?: string;
  title?: string;
  platform?: ImportPlatform;
}

export interface ImportPlaylistDraft {
  title: string;
  description?: string;
  trackIds: string[];
  artwork?: string;
}

export type ImportedMatchSource = 'jiosaavn' | 'youtube' | 'audius';

export interface ImportedMatch {
  seed: ImportedTrackSeed;
  track: Track | null;
  source: ImportedMatchSource | null;
}

export type PlaylistImportErrorKind = 'blocked' | 'invalid' | 'empty';

export class PlaylistImportError extends Error {
  readonly kind: PlaylistImportErrorKind;

  constructor(message: string, kind: PlaylistImportErrorKind = 'blocked') {
    super(message);
    this.name = 'PlaylistImportError';
    this.kind = kind;
  }
}

export const SPOTIFY_BLOCKED_MESSAGE =
  "We couldn't read this link automatically—make sure the playlist is set to **Public** on Spotify, or paste your song list / Exportify CSV below!";

export const APPLE_BLOCKED_MESSAGE =
  "We couldn't read this Apple Music playlist automatically—make sure **'Show on Profile' / public sharing** is turned on, or paste your song list below!";

export const YOUTUBE_BLOCKED_MESSAGE =
  "We couldn't read this YouTube playlist automatically—make sure it's set to **Unlisted** or **Public**, then try again, or paste your song list below!";

export function isPlaylistImportError(error: unknown): error is PlaylistImportError {
  return error instanceof PlaylistImportError;
}

/* ------------------------------- Constants ------------------------------- */

const INVIDIOUS_MIRRORS = [
  'https://yt.chocolatemoo53.com',
  'https://inv.nadeko.net',
  'https://invidious.ducks.party',
  'https://invidious.nerdvpn.de',
];

const PIPED_MIRRORS = [
  'https://pipedapi.private.coffee',
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.tokhmi.xyz',
  'https://pipedapi.ggtyler.dev',
];

/* ------------------------------- Base helpers ------------------------------- */

function abortError(): Error {
  const error = new Error('Import cancelled');
  error.name = 'AbortError';
  return error;
}

export function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { name?: string }).name === 'AbortError');
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

/** Reports the number of tracks discovered so far without letting UI errors break extraction. */
function reportDiscovery(onProgress: DiscoveryProgressHandler | undefined, found: number): void {
  if (!onProgress || found <= 0) return;
  try {
    onProgress(found);
  } catch {
    /* progress listeners must never abort an import */
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 12_000,
  signal?: AbortSignal,
): Promise<Response> {
  throwIfAborted(signal);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (signal?.aborted) throw abortError();
    // A timeout is a normal transport failure (so mirror/proxy failover can
    // continue); only an explicit caller abort surfaces as an AbortError.
    if (controller.signal.aborted) throw new Error('Request timed out');
    throw error;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

async function fetchJson<T>(url: string, timeoutMs: number, signal?: AbortSignal): Promise<T> {
  const response = await fetchWithTimeout(
    url,
    { headers: { Accept: 'application/json' } },
    timeoutMs,
    signal,
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as T;
}

/* ------------------------------ CORS proxies ------------------------------ */

interface ProxyEndpoint {
  name: string;
  build: (url: string) => string;
  unwrap?: (body: string) => string;
  supportsPost?: boolean;
}

/** Unwraps the JSON envelope returned by allorigins' `/get` endpoint. */
function unwrapAllOriginsGet(body: string): string {
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const contents = (parsed as { contents?: unknown }).contents;
      if (typeof contents === 'string') return contents;
    }
  } catch {
    /* Some mirrors return raw text even on /get — let validation decide. */
  }
  return body;
}

/** Public CORS proxies rotated sequentially by `fetchWithCorsFallback`. */
const TEXT_PROXIES: ProxyEndpoint[] = [
  {
    name: 'corsfix',
    // Works for both GET and POST (including YouTube's InnerTube browse API).
    build: (url) => `https://proxy.corsfix.com/?${url}`,
    supportsPost: true,
  },
  {
    name: 'allorigins-raw',
    build: (url) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  },
  {
    name: 'corsproxy',
    build: (url) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
    supportsPost: true,
  },
  {
    name: 'codetabs',
    build: (url) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
  },
  {
    name: 'allorigins-get',
    build: (url) => `https://api.allorigins.win/get?url=${encodeURIComponent(url)}`,
    unwrap: unwrapAllOriginsGet,
  },
  {
    name: 'isomorphic-git',
    build: (url) => `https://cors.isomorphic-git.org/${url}`,
    supportsPost: true,
  },
];

export interface CorsFetchOptions {
  signal?: AbortSignal;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  /** Timeout for each CORS proxy attempt. */
  timeoutMs?: number;
  /** Timeout for the direct (pre-proxy) attempt. */
  directTimeoutMs?: number;
  /** Overall budget across direct + every proxy attempt. */
  totalTimeoutMs?: number;
  minLength?: number;
  validate?: (body: string) => boolean;
  accept?: string;
}

/**
 * Fetches an external URL directly first, then rotates sequentially through
 * reliable CORS proxies with per-attempt timeouts and response validation.
 * Never fails silently: callers receive a descriptive Error when every route
 * is exhausted (or an AbortError when the caller cancels).
 */
export async function fetchWithCorsFallback(
  targetUrl: string,
  options: CorsFetchOptions = {},
): Promise<string> {
  const {
    signal,
    method = 'GET',
    headers = {},
    body,
    timeoutMs = 30_000,
    directTimeoutMs = 10_000,
    totalTimeoutMs = 120_000,
    minLength = 80,
    validate,
    accept = '*/*',
  } = options;
  throwIfAborted(signal);

  const deadline = Date.now() + Math.max(totalTimeoutMs, 1_000);
  const remainingBudget = () => deadline - Date.now();
  const requestHeaders: Record<string, string> = { Accept: accept, ...headers };
  const requestBody = method === 'POST' ? body : undefined;
  const acceptBody = (raw: string): string => {
    if (!raw || raw.length < minLength) throw new Error('empty response');
    if (validate && !validate(raw)) throw new Error('unexpected response');
    return raw;
  };
  const errors: string[] = [];

  // 1) Direct fetch (fast path when the target sends permissive CORS headers).
  try {
    const attemptTimeout = Math.min(directTimeoutMs, remainingBudget());
    if (attemptTimeout < 200) throw new Error('time budget exhausted');
    const response = await fetchWithTimeout(
      targetUrl,
      { method, headers: requestHeaders, body: requestBody },
      attemptTimeout,
      signal,
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return acceptBody(await response.text());
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw abortError();
    errors.push(`direct: ${error instanceof Error ? error.message : 'failed'}`);
  }

  // 2) Rotate sequentially through CORS proxies.
  for (const proxy of TEXT_PROXIES) {
    throwIfAborted(signal);
    if (method === 'POST' && !proxy.supportsPost) continue;
    const attemptTimeout = Math.min(timeoutMs, remainingBudget());
    if (attemptTimeout < 200) {
      errors.push(`${proxy.name}: time budget exhausted`);
      break;
    }
    try {
      const response = await fetchWithTimeout(
        proxy.build(targetUrl),
        { method, headers: requestHeaders, body: requestBody },
        attemptTimeout,
        signal,
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const raw = await response.text();
      const unwrapped = proxy.unwrap ? proxy.unwrap(raw) : raw;
      return acceptBody(unwrapped);
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) throw abortError();
      errors.push(`${proxy.name}: ${error instanceof Error ? error.message : 'failed'}`);
    }
  }

  throw new Error(`Could not fetch ${targetUrl} (${errors.join('; ') || 'all routes failed'})`);
}

interface ProxyFetchOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  directTimeoutMs?: number;
  minLength?: number;
  validate?: (body: string) => boolean;
  accept?: string;
}

/** Races every CORS proxy for `targetUrl` concurrently. */
async function fetchViaProxyRace(targetUrl: string, options: ProxyFetchOptions = {}): Promise<string> {
  const {
    signal,
    timeoutMs = 30_000,
    minLength = 100,
    validate,
    accept = '*/*',
  } = options;
  const jobs = TEXT_PROXIES.map(async (proxy) => {
    const response = await fetchWithTimeout(
      proxy.build(targetUrl),
      { headers: { Accept: accept } },
      timeoutMs,
      signal,
    );
    if (!response.ok) throw new Error(`${proxy.name} HTTP ${response.status}`);
    const raw = await response.text();
    const body = proxy.unwrap ? proxy.unwrap(raw) : raw;
    if (!body || body.length < minLength) throw new Error(`${proxy.name} empty response`);
    if (validate && !validate(body)) throw new Error(`${proxy.name} unexpected response`);
    return body;
  });

  try {
    return await Promise.any(jobs);
  } catch {
    if (signal?.aborted) throw abortError();
    throw new Error('Could not fetch page');
  }
}

/**
 * Fetches text/HTML/XML: races the direct request against every CORS proxy at
 * the same time, so a CORS block or a dead proxy never stalls the import.
 */
async function fetchTextResilient(targetUrl: string, options: ProxyFetchOptions = {}): Promise<string> {
  const {
    signal,
    directTimeoutMs = 10_000,
    minLength = 100,
    validate,
    accept = '*/*',
  } = options;

  const direct = (async () => {
    const response = await fetchWithTimeout(
      targetUrl,
      { headers: { Accept: accept } },
      directTimeoutMs,
      signal,
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.text();
    if (!body || body.length < minLength) throw new Error('Empty direct response');
    if (validate && !validate(body)) throw new Error('Unexpected direct response');
    return body;
  })();

  try {
    return await Promise.any([direct, fetchViaProxyRace(targetUrl, options)]);
  } catch {
    if (signal?.aborted) throw abortError();
    throw new Error('Could not fetch page');
  }
}

/** Fetches a public HTML page directly or through the sequential proxy chain. */
async function fetchHtml(targetUrl: string, signal?: AbortSignal): Promise<string> {
  return fetchWithCorsFallback(targetUrl, {
    signal,
    timeoutMs: 30_000,
    directTimeoutMs: 10_000,
    minLength: 200,
    accept: 'text/html,application/xhtml+xml,*/*',
    validate: (body) => /<[a-z!]/i.test(body),
  });
}

/**
 * Reader-service fallback: returns the readable markdown of a public page.
 * Used when direct/proxy HTML access is blocked (notably Spotify & Apple Music
 * and YouTube pages on networks where public CORS proxies are unavailable).
 */
async function fetchJinaReader(
  targetUrl: string,
  signal?: AbortSignal,
  timeoutMs = 30_000,
): Promise<string> {
  const response = await fetchWithTimeout(
    `https://r.jina.ai/${targetUrl}`,
    { headers: { Accept: 'text/plain' } },
    timeoutMs,
    signal,
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const markdown = await response.text();
  if (!markdown || markdown.length < 200) throw new Error('Empty reader response');
  return markdown;
}

/* ------------------------------ Race helpers ------------------------------ */

interface PlaylistAttempt {
  promise: Promise<ExtractedPlaylist>;
  /** `true` for sources that return the complete playlist (mirror APIs). */
  full: boolean;
}

/**
 * Races extraction attempts. A "full" source wins immediately; a fallback
 * source (RSS feed, reader markdown, page snapshot) wins immediately when it
 * is the last one standing, otherwise it gets a short grace window so a full
 * mirror that is a moment behind can still deliver the complete track list.
 */
function racePlaylistAttempts(
  attempts: PlaylistAttempt[],
  signal: AbortSignal | undefined,
  fallbackGraceMs = 5_000,
): Promise<ExtractedPlaylist> {
  return new Promise<ExtractedPlaylist>((resolve, reject) => {
    if (attempts.length === 0) {
      reject(new Error('No playlist sources available'));
      return;
    }
    if (signal?.aborted) {
      reject(abortError());
      return;
    }

    let settled = false;
    let remaining = attempts.length;
    let fallback: ExtractedPlaylist | null = null;
    let graceTimer: number | null = null;
    let onAbort: (() => void) | null = null;

    const cleanup = () => {
      if (graceTimer !== null) {
        window.clearTimeout(graceTimer);
        graceTimer = null;
      }
      if (onAbort) signal?.removeEventListener('abort', onAbort);
    };
    const succeed = (playlist: ExtractedPlaylist) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(playlist);
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    onAbort = () => fail(abortError());
    signal?.addEventListener('abort', onAbort, { once: true });

    for (const attempt of attempts) {
      attempt.promise.then(
        (playlist) => {
          if (settled) return;
          remaining -= 1;
          if (attempt.full) {
            succeed(playlist);
            return;
          }
          if (!fallback || playlist.tracks.length > fallback.tracks.length) {
            // Another fallback delivered a fuller list while we wait for a
            // full mirror — keep the longer one if the grace timer fires.
            fallback = playlist;
          }
          if (remaining === 0) {
            succeed(fallback);
            return;
          }
          if (graceTimer === null) {
            graceTimer = window.setTimeout(() => {
              if (!settled && fallback) succeed(fallback);
            }, fallbackGraceMs);
          }
        },
        () => {
          remaining -= 1;
          if (remaining === 0 && !settled) {
            if (fallback) succeed(fallback);
            else fail(new Error('All playlist sources failed'));
          }
        },
      );
    }
  });
}

/** Runs a parser safely; malformed data becomes a normal rejection. */
function requireParsed<T>(parser: () => T | null | undefined, message = 'Could not read playlist'): T {
  try {
    const value = parser();
    if (value == null) throw new Error(message);
    return value;
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw error instanceof Error ? error : new Error(message);
  }
}

/* ------------------------------ Small text helpers ------------------------------ */

/** Unescapes the small set of markdown escapes that appear inside link labels. */
function markdownLabel(raw: string): string {
  return raw
    .replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parses "m:ss" or "h:mm:ss" clock cells; returns seconds. */
function parseClockValue(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const match = value.trim().match(/^(\d{1,3}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return undefined;
  if (match[3] !== undefined) {
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Entity decoder that never throws on malformed numeric references. */
function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (match, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/&#(\d+);/g, (match, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function stripTags(value: string): string {
  return decodeEntities(value.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function readMeta(html: string, key: string): string | undefined {
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`,
      'i',
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`,
      'i',
    ),
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) return decodeEntities(match[1]).trim();
  }
  return undefined;
}

/* ------------------------------ URL detection ------------------------------ */

const BARE_IMPORT_URL =
  /(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be|spotify\.com|spotify\.link|spotify\.app\.link|spoti\.fi|apple\.com|apple\.co)\/[^\s<>"']+/i;

/** Query params that only track sharing/campaigns and never identify content. */
const TRACKING_PARAMS: RegExp[] = [
  /^utm_/i,
  /^si$/i,
  /^feature$/i,
  /^fbclid$/i,
  /^gclid$/i,
  /^igshid$/i,
  /^pp$/i,
  /^nd$/i,
  /^dlsi$/i,
  /^ref$/i,
  /^ref_$/i,
  /^context$/i,
  /^spattempt$/i,
  /^l$/i,
  /^app$/i,
  /^at$/i,
  /^itscg$/i,
  /^itsct$/i,
  /^mibextid$/i,
];

function isTrackingParam(name: string): boolean {
  return TRACKING_PARAMS.some((pattern) => pattern.test(name));
}

/** Parses a URL with `new URL(...)` and removes tracking params / hash. */
function sanitizeParsedUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (isTrackingParam(key)) parsed.searchParams.delete(key);
    }
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

/**
 * Pulls the first URL out of arbitrary shared text, adds https:// if missing
 * and strips tracking parameters (`?si=`, `&feature=`, `?l=`, `utm_*`, …).
 */
export function normalizeImportInput(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  if (/^spotify:playlist:[A-Za-z0-9]+$/i.test(value)) return value.replace(/^spotify:playlist:/i, 'spotify:playlist:');

  const httpMatch = value.match(/https?:\/\/[^\s<>"']+/i);
  if (httpMatch) {
    return sanitizeParsedUrl(httpMatch[0].replace(/[),.;!?]+$/g, ''));
  }
  const bareMatch = value.match(BARE_IMPORT_URL);
  if (bareMatch) {
    return sanitizeParsedUrl(`https://${bareMatch[0].replace(/[),.;!?]+$/g, '')}`);
  }
  const uriMatch = value.match(/spotify:playlist:[A-Za-z0-9]+/i);
  if (uriMatch) return uriMatch[0];
  return value;
}

export function looksLikeUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value) return false;
  if (/^spotify:playlist:[A-Za-z0-9]+$/i.test(value)) return true;
  const normalized = normalizeImportInput(value);
  return /^https?:\/\//i.test(normalized);
}

function hostnameOf(rawUrl: string): { host: string; parsed: URL | null } {
  const normalized = normalizeImportInput(rawUrl);
  try {
    const parsed = new URL(normalized);
    return { host: parsed.hostname.toLowerCase().replace(/^www\./, ''), parsed };
  } catch {
    return { host: '', parsed: null };
  }
}

export function detectImportPlatform(rawUrl: string): ImportPlatform | null {
  const value = rawUrl.trim();
  if (!value) return null;
  if (/^spotify:playlist:/i.test(value)) return 'spotify';

  const { host } = hostnameOf(value);
  if (!host) return null;

  if (host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com')) {
    return host === 'music.youtube.com' ? 'youtube-music' : 'youtube';
  }
  if (
    host === 'spotify.com' ||
    host.endsWith('.spotify.com') ||
    host === 'spotify.link' ||
    host === 'spotify.app.link' ||
    host === 'spoti.fi'
  ) {
    return 'spotify';
  }
  if (
    host === 'apple.co' ||
    host === 'apple.com' ||
    host.endsWith('.apple.com')
  ) {
    return 'apple-music';
  }
  return null;
}

export function youtubePlaylistIdFromUrl(rawUrl: string): string | null {
  const normalized = normalizeImportInput(rawUrl);
  const { host, parsed } = hostnameOf(normalized);
  const isYouTubeHost =
    host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com');
  if (parsed && isYouTubeHost) {
    const list = parsed.searchParams.get('list');
    if (list && /^[A-Za-z0-9_-]{10,}$/.test(list)) return list;
    const pathMatch = parsed.pathname.match(/\/playlist\/([A-Za-z0-9_-]{10,})/);
    if (pathMatch?.[1]) return pathMatch[1];
  }
  const fallback = normalized.match(/[?&#]list=([A-Za-z0-9_-]{10,})/);
  if (fallback?.[1]) return fallback[1];
  if (isYouTubeHost) {
    const rawList = parsed?.searchParams.get('list') ?? '';
    if (/^[A-Za-z0-9_-]{10,}$/.test(rawList)) return rawList;
  }
  return null;
}

export function spotifyPlaylistIdFromUrl(rawUrl: string): string | null {
  const value = rawUrl.trim();
  const uriMatch = value.match(/(?:^|\s)spotify:playlist:([A-Za-z0-9]+)/i);
  if (uriMatch) return uriMatch[1];

  const { host, parsed } = hostnameOf(value);
  if (!parsed) return null;
  if (host !== 'spotify.com' && !host.endsWith('.spotify.com')) return null;

  let segments: string[];
  try {
    segments = parsed.pathname
      .split('/')
      .filter(Boolean)
      .map((segment) => decodeURIComponent(segment));
  } catch {
    segments = parsed.pathname.split('/').filter(Boolean);
  }
  for (let i = 0; i < segments.length - 1; i += 1) {
    if (segments[i].toLowerCase() !== 'playlist') continue;
    const candidate = segments[i + 1];
    if (/^[A-Za-z0-9]{10,}$/.test(candidate)) return candidate;
  }
  return null;
}

/** True for `spotify.link/...` style share links that must be resolved first. */
export function isSpotifyShortLinkUrl(rawUrl: string): boolean {
  const host = hostnameOf(rawUrl).host;
  return host === 'spotify.link' || host === 'spotify.app.link' || host === 'spoti.fi';
}

export function isAppleMusicPlaylistUrl(rawUrl: string): boolean {
  const { host, parsed } = hostnameOf(rawUrl);
  if (!parsed) return false;
  if (host === 'apple.co') return true;
  if (host !== 'apple.com' && !host.endsWith('.apple.com')) return false;
  return /\/playlist\//i.test(parsed.pathname);
}

/* ------------------------------ Title cleaning ------------------------------ */

const NOISE_KEYWORDS = [
  'official\\s*(?:music\\s*)?video',
  'official\\s*lyric(?:s)?\\s*video',
  'official\\s*audio',
  'official\\s*lyrics?',
  'official\\s*visuali[sz]er',
  'lyric(?:s)?\\s*video',
  'lyrical\\s*video',
  'lyrics?',
  'lyrical',
  'visuali[sz]er',
  'music\\s*video',
  'video\\s*song',
  'video\\s*oficial',
  'v[ií]deo\\s*oficial',
  'clipe\\s*oficial',
  'clip\\s*officiel',
  'audio\\s*oficial',
  'full\\s*video\\s*song',
  'official\\s*video\\s*song',
  'full\\s*(?:song|video|audio)',
  'with\\s*lyrics',
  '8d\\s*audio',
  'hd\\s*(?:video|song|audio)',
  '4k\\s*(?:video|song|audio)',
  'audio\\s*song',
  'audio\\s*jukebox',
  'video\\s*jukebox',
  'animated\\s*video',
  'dance\\s*video',
  'performance\\s*video',
  'behind\\s*the\\s*scenes',
  'making\\s*of',
  'letra',
  'teaser',
  'trailer',
  'audio',
  'm\\/?v',
  'mv',
].join('|');

const TITLE_NOISE_PATTERNS: RegExp[] = [
  // "(Official Video)", "[Lyrics]", "(Audio)", "(Video Oficial)", "(HD)"…
  new RegExp(`\\s*[([][^)\\]]*(?:${NOISE_KEYWORDS}|hd|4k|hq)[^)\\]]*[)\\]]`, 'gi'),
  // "| Full Song", "| Official Video", "| HD"…
  new RegExp(`\\s*[|｜]\\s*(?:${NOISE_KEYWORDS}|hd|4k|hq)\\b.*$`, 'gi'),
  // "- Official Video", "– Lyric Video"…
  new RegExp(`\\s*[-–—]\\s*(?:${NOISE_KEYWORDS}|hd|4k|hq)\\s*$`, 'gi'),
  // Trailing "Official Video" / "Full Song" / "Lyrics" / "Audio" without brackets.
  new RegExp(
    `\\s+(?:official\\s*(?:music\\s*)?video|official\\s*lyric(?:s)?\\s*video|official\\s*audio|official\\s*lyrics?|lyric(?:s)?\\s*video|lyrics?|lyrical|visuali[sz]er|music\\s*video|video\\s*song|video\\s*oficial|v[ií]deo\\s*oficial|full\\s*video\\s*song|official\\s*video\\s*song|full\\s*(?:song|video|audio)|with\\s*lyrics|8d\\s*audio|hd\\s*(?:video|song|audio)|4k\\s*(?:video|song|audio)|audio\\s*song|audio|m\\/?v|mv|hd|4k|hq)\\s*$`,
    'gi',
  ),
  // "(From \"Movie\")", "(Original Motion Picture Soundtrack)", "(Film Version)"…
  /\s*[([][^)\]]*(?:from\s+["“][^"”]+["”]|\b(?:movie|film|series|soundtrack|ost)\b)[^)\]]*[)\]]/gi,
];

/** Strips video/audio noise from a song or video title before matching. */
export function cleanTrackTitle(raw: string): string {
  const source = decodeEntities(raw).replace(/\s+/g, ' ').trim();
  let title = source.replace(/^\s*\d{1,3}[.)\]]\s+/, '').trim();
  for (let pass = 0; pass < 4; pass += 1) {
    const before = title;
    for (const pattern of TITLE_NOISE_PATTERNS) title = title.replace(pattern, ' ');
    title = title
      .replace(/\(\s*\)|\[\s*\]/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/[\s\-–—|:,]+$/g, '')
      .replace(/^[\s\-–—|:,]+/g, '')
      .trim();
    if (title === before) break;
  }
  return title || source;
}

/** Splits "Title - Artist" (and variants) from a single pasted line. */
function splitLinePair(line: string): { title: string; artist?: string } {
  const cleanedLine = line
    .replace(/^\s*(?:[-*•]\s+|\d{1,3}[.)\]]\s+)/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanedLine) return { title: '' };

  // Tab-separated first, then spaced dash / en dash / em dash, then " by ".
  const separators: Array<RegExp> = [/\t+/, /\s+[–—]\s+/, /\s+-\s+/, /\s+by\s+/i];
  for (const separator of separators) {
    const parts = cleanedLine.split(separator).map((part) => part.trim()).filter(Boolean);
    if (parts.length >= 2) {
      return {
        title: cleanTrackTitle(parts[0]),
        artist: parts.slice(1).join(' - ').trim(),
      };
    }
  }
  return { title: cleanTrackTitle(cleanedLine) };
}

/* ------------------------------ Text + CSV parsing ------------------------------ */

function dedupeSeeds(seeds: ImportedTrackSeed[]): ImportedTrackSeed[] {
  const seen = new Set<string>();
  const out: ImportedTrackSeed[] = [];
  for (const seed of seeds) {
    const title = seed.title.trim();
    if (!title) continue;
    const key = seed.videoId
      ? `vid:${seed.videoId}`
      : `${title.toLowerCase()}|${(seed.artist ?? '').toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...seed, title });
  }
  return out;
}

/** RFC-4180-ish CSV row parser (handles quoted commas, quotes and newlines). */
function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const input = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim().length > 0)) rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim().length > 0)) rows.push(row);
  return rows;
}

const TITLE_HEADERS = ['track name', 'trackname', 'song name', 'song', 'title', 'track title', 'track', 'name'];
const ARTIST_HEADERS = [
  'artist name(s)',
  'artist names',
  'artist name',
  'artist(s)',
  'artists',
  'artist',
  'band',
  'singer',
];
const DURATION_HEADERS = ['duration', 'duration (ms)', 'length', 'time', 'duration_ms', 'track duration'];

function findHeaderIndex(headers: string[], candidates: string[]): number {
  for (const candidate of candidates) {
    const idx = headers.indexOf(candidate);
    if (idx >= 0) return idx;
  }
  return -1;
}

function parseDurationCell(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const value = raw.trim();
  if (!value) return undefined;
  if (/^\d+$/.test(value)) {
    const n = Number(value);
    if (n > 6_000) return Math.round(n / 1000);
    return n;
  }
  return parseClockValue(value);
}

function looksLikeCsvHeader(cells: string[]): boolean {
  const normalized = cells.map((cell) => cell.trim().toLowerCase());
  const titleIdx = findHeaderIndex(normalized, TITLE_HEADERS);
  const artistIdx = findHeaderIndex(normalized, ARTIST_HEADERS);
  return titleIdx >= 0 && artistIdx >= 0;
}

/**
 * Parses a .csv export (Exportify, TuneMyMusic, Soundiiz, Spotify export…).
 * Falls back to the plain-text line parser when no known header is present.
 */
export function parseCsvTracks(csvText: string, fallbackTitle = 'Imported CSV'): ExtractedPlaylist {
  const rows = parseCsvRows(csvText);
  if (rows.length === 0) return { platform: 'text', title: fallbackTitle, tracks: [] };

  const headerRowIndex = rows.findIndex((cells) => looksLikeCsvHeader(cells));
  let titleIdx = 0;
  let artistIdx = 1;
  let durationIdx = -1;
  let dataStart = 0;

  if (headerRowIndex >= 0) {
    const headers = rows[headerRowIndex].map((cell) => cell.trim().toLowerCase());
    titleIdx = findHeaderIndex(headers, TITLE_HEADERS);
    artistIdx = findHeaderIndex(headers, ARTIST_HEADERS);
    durationIdx = findHeaderIndex(headers, DURATION_HEADERS);
    dataStart = headerRowIndex + 1;
  } else {
    // No recognizable header: if every row has a comma, treat the first two
    // columns as Title / Artist only when the first row is not a known header.
    const first = rows[0].map((cell) => cell.trim());
    if (first.length < 2) {
      return parseTextTracks(csvText, fallbackTitle);
    }
    dataStart = 0;
  }

  const seeds: ImportedTrackSeed[] = [];
  for (let i = dataStart; i < rows.length; i += 1) {
    const cells = rows[i];
    const rawTitle = (cells[titleIdx] ?? '').trim();
    if (!rawTitle) continue;
    const rawArtist = artistIdx >= 0 ? (cells[artistIdx] ?? '').trim() : '';
    const title = cleanTrackTitle(rawTitle);
    if (!title) continue;
    seeds.push({
      title,
      artist: rawArtist || undefined,
      duration: durationIdx >= 0 ? parseDurationCell(cells[durationIdx]) : undefined,
    });
  }

  return {
    platform: 'text',
    title: fallbackTitle.trim() || 'Imported CSV',
    tracks: dedupeSeeds(seeds),
  };
}

/** Parses pasted song lines such as "1. Kesariya - Arijit Singh". */
export function parseTextTracks(text: string, title = 'Imported Playlist'): ExtractedPlaylist {
  const trimmed = text.trim();
  if (!trimmed) return { platform: 'text', title, tracks: [] };

  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? '';
  if (firstLine.includes(',') && looksLikeCsvHeader(parseCsvRows(firstLine)[0] ?? [])) {
    return { ...parseCsvTracks(trimmed, title), title };
  }

  const seeds: ImportedTrackSeed[] = [];
  const lines = trimmed.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // Skip obvious header rows people paste along with the list.
    const lower = line.toLowerCase().replace(/[:\s]+$/g, '');
    if (
      ['song - artist', 'title - artist', 'track - artist', 'songs', 'tracklist', 'track list', 'playlist'].includes(lower) ||
      /^(track name|song name|title)\s*[-,|]\s*artist/.test(lower)
    ) {
      continue;
    }
    // Skip standalone URLs / separator lines.
    if (/^https?:\/\/\S+$/i.test(line) || /^[-=_*~]{3,}$/.test(line)) continue;

    const pair = splitLinePair(line);
    if (!pair.title) continue;
    seeds.push(pair);
  }

  return {
    platform: 'text',
    title: title.trim() || 'Imported Playlist',
    tracks: dedupeSeeds(seeds),
  };
}

/* ------------------------------ JSON helpers ------------------------------ */

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim())) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }
  return undefined;
}

/* ------------------------------ YouTube / YouTube Music ------------------------------ */

interface InvidiousPlaylistResponse {
  title?: string;
  author?: string;
  playlistThumbnail?: string;
  playlistThumbnails?: Array<{ url?: string }>;
  videoCount?: number | string;
  videos?: Array<{
    title?: string;
    videoId?: string;
    author?: string;
    lengthSeconds?: number | string;
    index?: number | string;
  }>;
}

interface PipedPlaylistResponse {
  name?: string;
  uploader?: string;
  thumbnail?: string;
  nextpage?: string;
  nextPage?: string;
  videos?: Array<{
    title?: string;
    videoId?: string;
    url?: string;
    uploader?: string;
    uploaderName?: string;
    duration?: number | string;
    lengthSeconds?: number | string;
  }>;
  relatedStreams?: Array<{
    title?: string;
    videoId?: string;
    url?: string;
    uploader?: string;
    uploaderName?: string;
    duration?: number | string;
    lengthSeconds?: number | string;
  }>;
}

interface YouTubeVideoSeed {
  title?: string;
  videoId?: string;
  duration?: number;
}

interface InvidiousPlaylistData {
  title?: string;
  cover?: string;
  videos: YouTubeVideoSeed[];
  complete: boolean;
}

interface PipedPlaylistData {
  title?: string;
  cover?: string;
  videos: YouTubeVideoSeed[];
  complete: boolean;
}

interface YouTubePageData {
  playlist: ExtractedPlaylist;
  videos: YouTubeVideoSeed[];
  title?: string;
  cover?: string;
  complete: boolean;
}

function asDuration(value: unknown): number | undefined {
  const numeric = asNumber(value);
  if (numeric !== undefined) return numeric;
  return parseClockValue(asString(value));
}

function readInvidiousCover(data: Record<string, unknown>): string | undefined {
  const direct = asString(data.playlistThumbnail);
  if (direct) return direct;
  if (Array.isArray(data.playlistThumbnails)) {
    for (const thumb of data.playlistThumbnails) {
      if (!isRecord(thumb)) continue;
      const url = asString(thumb.url);
      if (url) return url;
    }
  }
  return undefined;
}

function videoIdFromPipedUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw, 'https://www.youtube.com');
    const fromQuery = asString(parsed.searchParams.get('v'));
    if (fromQuery) return fromQuery;
    const fromPath = parsed.pathname.match(/\/watch\/([A-Za-z0-9_-]{6,})/)?.[1];
    if (fromPath) return fromPath;
    const shortPath = parsed.pathname.match(/\/shorts\/([A-Za-z0-9_-]{6,})/)?.[1];
    if (shortPath) return shortPath;
  } catch {
    /* ignore malformed Piped URL */
  }
  return undefined;
}

function pipedVideoSeed(raw: unknown): YouTubeVideoSeed | null {
  if (!isRecord(raw)) return null;
  const title = asString(raw.title);
  const videoId = asString(raw.videoId) ?? videoIdFromPipedUrl(asString(raw.url));
  if (!title && !videoId) return null;
  return {
    title,
    videoId,
    duration: asDuration(raw.duration ?? raw.lengthSeconds),
  };
}

function pipedNextPageToken(data: Record<string, unknown>): string | undefined {
  return asString(data.nextpage) ?? asString(data.nextPage);
}

function collectPipedVideos(
  map: Map<string, { video: YouTubeVideoSeed; order: number }>,
  rawList: unknown,
): number {
  if (!Array.isArray(rawList)) return 0;
  let added = 0;
  for (const raw of rawList) {
    const video = pipedVideoSeed(raw);
    if (!video) continue;
    const key = video.videoId || (video.title ? `title:${video.title.toLowerCase()}` : '');
    if (!key || map.has(key)) continue;
    map.set(key, { video, order: map.size });
    added += 1;
  }
  return added;
}

const YOUTUBE_JUNK_TITLE =
  /^(?:\[?(?:private|deleted|unavailable)\s+(?:video|playlist)\]?|\[unavailable video\]|unavailable video|\[deleted video\]|\[private video\])$/i;

function buildYouTubePlaylist(
  platform: ImportPlatform,
  title: string | undefined,
  cover: string | undefined,
  videos: Array<{ title?: string; videoId?: string; duration?: number }>,
  sourceUrl: string,
): ExtractedPlaylist | null {
  const seeds: ImportedTrackSeed[] = [];
  let firstVideoId = '';
  for (const video of videos) {
    const rawTitle = (video.title ?? '').trim();
    if (!rawTitle || YOUTUBE_JUNK_TITLE.test(rawTitle)) continue;
    const clean = cleanTrackTitle(rawTitle);
    if (!clean) continue;
    if (!firstVideoId && video.videoId) firstVideoId = video.videoId;
    seeds.push({ title: clean, duration: video.duration, videoId: video.videoId });
  }
  const tracks = dedupeSeeds(seeds);
  if (tracks.length === 0) return null;
  return {
    platform,
    title: (title ?? '').trim() || 'YouTube Playlist',
    coverUrl: cover || (firstVideoId ? `https://i.ytimg.com/vi/${firstVideoId}/hqdefault.jpg` : undefined),
    tracks,
    sourceUrl,
  };
}

interface InvidiousIndexedVideo {
  video: YouTubeVideoSeed;
  index?: number;
  order: number;
}

const MAX_PLAYLIST_PAGES = 1000;

/**
 * Tier 2 — Invidious paginated API loop. Queries `?page=1, 2, 3...` until
 * `videos` comes back empty or `videoCount` is reached. Overlapping windows
 * are merged by `videoId` and ordered by playlist `index`.
 */
async function fetchInvidiousPlaylistData(
  mirror: string,
  playlistId: string,
  signal?: AbortSignal,
  onProgress?: DiscoveryProgressHandler,
): Promise<InvidiousPlaylistData> {
  const baseUrl = `${mirror}/api/v1/playlists/${encodeURIComponent(playlistId)}`;
  let first: InvidiousPlaylistResponse;
  try {
    first = await fetchJson<InvidiousPlaylistResponse>(`${baseUrl}?page=1`, 25_000, signal);
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw abortError();
    first = await fetchJson<InvidiousPlaylistResponse>(baseUrl, 25_000, signal);
  }
  if (!isRecord(first)) throw new Error('Empty Invidious playlist');

  const entries = new Map<string, InvidiousIndexedVideo>();
  let order = 0;
  const addVideos = (list: unknown): number => {
    if (!Array.isArray(list)) return 0;
    let added = 0;
    for (const raw of list) {
      if (!isRecord(raw)) continue;
      const title = asString(raw.title) ?? '';
      const videoId = asString(raw.videoId);
      const key = videoId || (title ? `title:${title.toLowerCase()}` : '');
      if (!key || entries.has(key)) continue;
      const rawIndex = raw.index;
      const index =
        typeof rawIndex === 'number'
          ? rawIndex
          : typeof rawIndex === 'string' && /^\d+$/.test(rawIndex.trim())
            ? Number(rawIndex)
            : undefined;
      entries.set(key, {
        video: {
          title,
          videoId,
          duration: asDuration(raw.lengthSeconds),
        },
        index: index !== undefined && Number.isFinite(index) ? index : undefined,
        order: order++,
      });
      added += 1;
    }
    return added;
  };

  const firstList = Array.isArray(first.videos) ? first.videos : [];
  addVideos(firstList);
  const totalCount = asNumber(first.videoCount);
  reportDiscovery(onProgress, entries.size);

  // An empty `videos` array with a positive `videoCount` means the mirror
  // failed to list this playlist (e.g. hidden/unavailable entries) — do not
  // treat it as a complete empty playlist; let other mirrors/tiers take over.
  let complete =
    totalCount !== undefined ? entries.size >= totalCount : firstList.length === 0;
  let page = 2;
  while (!complete && entries.size > 0 && page <= MAX_PLAYLIST_PAGES) {
    throwIfAborted(signal);
    let pageData: InvidiousPlaylistResponse;
    try {
      pageData = await fetchJson<InvidiousPlaylistResponse>(`${baseUrl}?page=${page}`, 25_000, signal);
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) throw abortError();
      break; // keep the partial list; other mirrors/tiers can complete it
    }
    if (!isRecord(pageData)) break;
    const rawVideos = Array.isArray(pageData.videos) ? pageData.videos : [];
    const added = addVideos(rawVideos);
    reportDiscovery(onProgress, entries.size);
    if (rawVideos.length === 0) {
      complete = true;
      break;
    }
    if (totalCount !== undefined && entries.size >= totalCount) {
      complete = true;
      break;
    }
    if (added === 0) {
      // Overlapping windows that add nothing new mean we've reached the end.
      complete = true;
      break;
    }
    page += 1;
  }

  const videos = [...entries.values()]
    .sort((a, b) => {
      const aIndex = a.index ?? Number.MAX_SAFE_INTEGER;
      const bIndex = b.index ?? Number.MAX_SAFE_INTEGER;
      if (aIndex !== bIndex) return aIndex - bIndex;
      return a.order - b.order;
    })
    .map((entry) => entry.video);

  return {
    title: asString(first.title) ?? asString(first.author),
    cover: readInvidiousCover(first as unknown as Record<string, unknown>),
    videos,
    complete: complete || (totalCount !== undefined && entries.size >= totalCount),
  };
}

/**
 * Tier 3 — Piped paginated API loop. Follows `nextpage` tokens through
 * `/nextpage/playlists/:id` until the token is null (or a safety page cap).
 */
async function fetchPipedPlaylistData(
  mirror: string,
  playlistId: string,
  signal?: AbortSignal,
  onProgress?: DiscoveryProgressHandler,
): Promise<PipedPlaylistData> {
  const baseUrl = `${mirror}/playlists/${encodeURIComponent(playlistId)}`;
  const first = await fetchJson<PipedPlaylistResponse>(baseUrl, 20_000, signal);
  if (!isRecord(first)) throw new Error('Empty Piped playlist');

  const entries = new Map<string, { video: YouTubeVideoSeed; order: number }>();
  collectPipedVideos(entries, first.videos);
  collectPipedVideos(entries, first.relatedStreams);
  reportDiscovery(onProgress, entries.size);

  let token = pipedNextPageToken(first);
  const usedTokens = new Set<string>();
  let pagesFetched = 0;
  let complete = !token;
  let failedPage = false;

  while (token && pagesFetched < MAX_PLAYLIST_PAGES) {
    if (usedTokens.has(token)) break;
    usedTokens.add(token);
    pagesFetched += 1;
    const nextUrl = `${mirror}/nextpage/playlists/${encodeURIComponent(playlistId)}?nextpage=${encodeURIComponent(token)}`;
    let page: PipedPlaylistResponse;
    try {
      page = await fetchJson<PipedPlaylistResponse>(nextUrl, 20_000, signal);
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) throw abortError();
      failedPage = true;
      break;
    }
    if (!isRecord(page)) break;
    const added =
      collectPipedVideos(entries, page.relatedStreams) +
      collectPipedVideos(entries, page.videos);
    reportDiscovery(onProgress, entries.size);
    const nextToken = pipedNextPageToken(page);
    if (!nextToken) {
      complete = true;
      break;
    }
    if (added === 0) break;
    token = nextToken;
  }
  if (failedPage) complete = false;

  const videos = [...entries.values()]
    .sort((a, b) => a.order - b.order)
    .map((entry) => entry.video);

  return {
    title: asString(first.name) ?? asString(first.uploader),
    cover: asString(first.thumbnail),
    videos,
    complete,
  };
}

function decodeFeedText(raw: string): string {
  return decodeEntities(
    raw
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<[^>]*>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parses YouTube's official Atom/RSS playlist feed (`feeds/videos.xml`). */
function parseYouTubeRss(
  xml: string,
  platform: ImportPlatform,
  sourceUrl: string,
): ExtractedPlaylist | null {
  try {
    const firstEntryIndex = xml.search(/<entry(?:\s[^>]*)?>/i);
    const feedHead = firstEntryIndex >= 0 ? xml.slice(0, firstEntryIndex) : xml;
    const feedTitle = feedHead.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    const entryBlocks = Array.from(xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi)).map(
      (match) => match[1],
    );
    if (entryBlocks.length === 0) return null;

    const videos = entryBlocks.map((entry) => {
      const videoId = entry.match(/<yt:videoId[^>]*>([\s\S]*?)<\/yt:videoId>/i)?.[1];
      const mediaGroup = entry.match(/<media:group[^>]*>([\s\S]*?)<\/media:group>/i)?.[1] ?? '';
      const rawTitle =
        mediaGroup.match(/<media:title[^>]*>([\s\S]*?)<\/media:title>/i)?.[1] ??
        entry.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
      return {
        title: rawTitle ? decodeFeedText(rawTitle) : undefined,
        videoId: videoId ? decodeFeedText(videoId) : undefined,
      };
    });

    const firstThumb = xml.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i)?.[1];
    return buildYouTubePlaylist(
      platform,
      feedTitle ? decodeFeedText(feedTitle) : undefined,
      firstThumb ? decodeEntities(firstThumb) : undefined,
      videos,
      sourceUrl,
    );
  } catch {
    return null;
  }
}

/** Reads a YouTube text node (`simpleText`, `runs`, or `content`). */
function readYtText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (!isRecord(value)) return undefined;
  const simple = asString(value.simpleText) ?? asString(value.content);
  if (simple) return simple;
  if (Array.isArray(value.runs)) {
    const joined = value.runs
      .map((run) => (isRecord(run) ? asString(run.text) ?? '' : typeof run === 'string' ? run : ''))
      .join('')
      .trim();
    if (joined) return joined;
  }
  return undefined;
}

/** Extracts a balanced `{...}` JSON object starting at `start`. */
function findBalancedJsonObject(text: string, start: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/** Reads `ytInitialData = {...}` (or `window["ytInitialData"] = {...}`) safely. */
function extractAssignedJson(html: string, marker: RegExp): unknown {
  try {
    marker.lastIndex = 0;
    const match = marker.exec(html);
    if (!match) return null;
    const braceIndex = html.indexOf('{', match.index + match[0].length - 1);
    if (braceIndex < 0) return null;
    const raw = findBalancedJsonObject(html, braceIndex);
    if (!raw) return null;
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function readYouTubePageTitle(data: Record<string, unknown>): string | undefined {
  try {
    const metadata = isRecord(data.metadata) ? data.metadata : null;
    if (metadata) {
      if (isRecord(metadata.playlistMetadataRenderer)) {
        const title = asString(metadata.playlistMetadataRenderer.title);
        if (title) return title;
      }
      if (isRecord(metadata.microformatDataRenderer)) {
        const title = asString(metadata.microformatDataRenderer.title);
        if (title) return title;
      }
    }
    const microformat =
      isRecord(data.microformat) && isRecord(data.microformat.microformatDataRenderer)
        ? data.microformat.microformatDataRenderer
        : null;
    if (microformat) {
      const title = asString(microformat.title);
      if (title) return title;
    }
    const header = isRecord(data.header) ? data.header : null;
    if (header) {
      if (isRecord(header.pageHeaderRenderer)) {
        const title = readYtText(header.pageHeaderRenderer.pageTitle);
        if (title) return title;
      }
      if (isRecord(header.playlistHeaderRenderer)) {
        const title = readYtText(header.playlistHeaderRenderer.title);
        if (title) return title;
      }
    }
  } catch {
    /* ignore malformed metadata */
  }
  return undefined;
}

function youtubeLockupDuration(lockup: Record<string, unknown>): number | undefined {
  try {
    const contentImage = isRecord(lockup.contentImage) ? lockup.contentImage : null;
    const thumbnail =
      contentImage && isRecord(contentImage.thumbnailViewModel)
        ? contentImage.thumbnailViewModel
        : null;
    const overlays = thumbnail && Array.isArray(thumbnail.overlays) ? thumbnail.overlays : [];
    for (const overlay of overlays) {
      if (!isRecord(overlay)) continue;
      const bottom = isRecord(overlay.thumbnailBottomOverlayViewModel)
        ? overlay.thumbnailBottomOverlayViewModel
        : null;
      const badges = bottom && Array.isArray(bottom.badges) ? bottom.badges : [];
      for (const badge of badges) {
        if (!isRecord(badge)) continue;
        const model = isRecord(badge.thumbnailBadgeViewModel) ? badge.thumbnailBadgeViewModel : null;
        const seconds = parseClockValue(model ? asString(model.text) : undefined);
        if (seconds !== undefined) return seconds;
      }
    }
  } catch {
    /* ignore malformed overlay */
  }
  return undefined;
}

function isYouTubePlaylistItem(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (isRecord(value.playlistVideoRenderer) || isRecord(value.playlistPanelVideoRenderer)) return true;
  if (isRecord(value.lockupViewModel)) {
    const lockup = value.lockupViewModel;
    const contentType = (asString(lockup.contentType) ?? '').toUpperCase();
    if (contentType && !contentType.includes('VIDEO')) return false;
    const contentId = asString(lockup.contentId);
    return Boolean(contentId && contentId.length >= 6);
  }
  return false;
}

/** Finds the first array (list contents / continuation items) holding playlist videos. */
function findYouTubePlaylistItemsContainer(root: unknown): unknown[] | null {
  let found: unknown[] | null = null;
  let visited = 0;
  const search = (value: unknown, depth: number): void => {
    if (found || visited > 50_000 || depth > 40 || !value || typeof value !== 'object') return;
    visited += 1;
    if (Array.isArray(value)) {
      if (value.some(isYouTubePlaylistItem)) {
        found = value;
        return;
      }
      for (const item of value) {
        search(item, depth + 1);
        if (found) return;
      }
      return;
    }
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      search(record[key], depth + 1);
      if (found) return;
    }
  };
  search(root, 0);
  return found;
}

interface CollectedYouTubeItems {
  videos: YouTubeVideoSeed[];
  tokens: string[];
}

/** Pulls videos and continuation tokens out of a ytInitialData list subtree. */
function collectYouTubeItems(source: unknown): CollectedYouTubeItems {
  const videos: YouTubeVideoSeed[] = [];
  const tokens: string[] = [];
  const seenVideos = new Set<string>();
  const seenTokens = new Set<string>();
  const addVideo = (title: string | undefined, videoId: string | undefined, duration?: number) => {
    if (!title) return;
    const key = videoId || title.toLowerCase();
    if (seenVideos.has(key)) return;
    seenVideos.add(key);
    videos.push({ title, videoId, duration });
  };
  const addToken = (raw: unknown) => {
    const token = asString(raw);
    if (!token || token.length < 20 || seenTokens.has(token)) return;
    seenTokens.add(token);
    tokens.push(token);
  };
  const handleLockup = (lockup: Record<string, unknown>) => {
    const contentType = (asString(lockup.contentType) ?? '').toUpperCase();
    if (contentType && !contentType.includes('VIDEO')) return;
    const contentId = asString(lockup.contentId);
    if (!contentId || contentId.length < 6) return;
    const metadata =
      isRecord(lockup.metadata) && isRecord(lockup.metadata.lockupMetadataViewModel)
        ? lockup.metadata.lockupMetadataViewModel
        : null;
    addVideo(metadata ? readYtText(metadata.title) : undefined, contentId, youtubeLockupDuration(lockup));
  };
  const handlePlaylistVideo = (renderer: Record<string, unknown>) => {
    const videoId = asString(renderer.videoId);
    const title = readYtText(renderer.title);
    const duration = parseClockValue(readYtText(renderer.lengthText));
    addVideo(title, videoId, duration);
  };

  let visited = 0;
  const visit = (value: unknown, depth: number): void => {
    if (visited > 60_000 || depth > 48 || !value || typeof value !== 'object') return;
    visited += 1;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      const child = record[key];
      if (key === 'lockupViewModel' && isRecord(child)) {
        handleLockup(child);
        continue;
      }
      if (
        (key === 'playlistVideoRenderer' || key === 'playlistPanelVideoRenderer') &&
        isRecord(child)
      ) {
        handlePlaylistVideo(child);
        continue;
      }
      if (key === 'continuationCommand' && isRecord(child)) {
        addToken(child.token);
        visit(child, depth + 1);
        continue;
      }
      if (key === 'nextContinuationData' && isRecord(child)) {
        addToken(child.continuation);
        visit(child, depth + 1);
        continue;
      }
      visit(child, depth + 1);
    }
  };

  visit(source, 0);
  return { videos, tokens };
}

/** Reads the playlist video total from the page header ("496 videos"). */
function readYouTubePlaylistTotalCount(data: Record<string, unknown>): number | undefined {
  const header = isRecord(data.header) ? data.header : null;
  if (!header) return undefined;
  let total: number | undefined;
  let visited = 0;
  const scan = (value: unknown, depth: number): void => {
    if (total !== undefined || visited > 4_000 || depth > 16 || !value) return;
    visited += 1;
    if (typeof value === 'string') {
      const match = value.trim().match(/^([\d,]+)\s+videos?\b/i);
      if (match) {
        const parsed = Number(match[1].replace(/,/g, ''));
        if (Number.isFinite(parsed) && parsed > 0) total = parsed;
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        scan(item, depth + 1);
        if (total !== undefined) return;
      }
      return;
    }
    if (!isRecord(value)) return;
    for (const key of Object.keys(value)) {
      scan(value[key], depth + 1);
      if (total !== undefined) return;
    }
  };
  scan(header, 0);
  return total;
}

/** Finds the selected playlist tab's content subtree inside ytInitialData. */
function findMainYouTubeContent(data: Record<string, unknown>): unknown {
  const contents = data.contents;
  if (!isRecord(contents)) return data;
  for (const key of ['twoColumnBrowseResultsRenderer', 'singleColumnBrowseResultsRenderer']) {
    const container = contents[key];
    if (!isRecord(container) || !Array.isArray(container.tabs)) continue;
    let fallback: unknown = null;
    for (const tab of container.tabs) {
      if (!isRecord(tab) || !isRecord(tab.tabRenderer)) continue;
      const tabRenderer = tab.tabRenderer;
      const content = tabRenderer.content;
      if (!content) continue;
      if (tabRenderer.selected === true) return content;
      if (!fallback) fallback = content;
    }
    if (fallback) return fallback;
  }
  return contents;
}

interface YouTubeInitialSnapshot {
  title?: string;
  videos: YouTubeVideoSeed[];
  continuationToken?: string;
  totalCount?: number;
}

/**
 * Parses a YouTube playlist page's `ytInitialData` snapshot. Supports the
 * classic `playlistVideoListRenderer.contents` → `playlistVideoRenderer`
 * layout as well as the newer `lockupViewModel` list items, and returns the
 * video-list continuation token when the playlist spans multiple pages.
 */
function parseYouTubeInitialSnapshot(html: string): YouTubeInitialSnapshot | null {
  try {
    const data = extractAssignedJson(html, /ytInitialData["']?\]?\s*=\s*\{/);
    if (!isRecord(data)) return null;
    const main = findMainYouTubeContent(data);
    const container = findYouTubePlaylistItemsContainer(main) ?? findYouTubePlaylistItemsContainer(data);
    const collected = collectYouTubeItems(container ?? main);
    if (collected.videos.length === 0) return null;
    let continuationToken = collected.tokens[0];
    if (!continuationToken) {
      continuationToken = collectYouTubeItems(main).tokens[0] ?? collectYouTubeItems(data).tokens[0];
    }
    return {
      title: readYouTubePageTitle(data),
      videos: collected.videos,
      continuationToken,
      totalCount: readYouTubePlaylistTotalCount(data),
    };
  } catch {
    return null;
  }
}

/** Parses an InnerTube continuation response (more playlist videos + next token). */
function parseYouTubeContinuationSnapshot(
  json: unknown,
): { videos: YouTubeVideoSeed[]; continuationToken?: string } | null {
  if (!isRecord(json)) return null;
  const container = findYouTubePlaylistItemsContainer(json);
  const collected = collectYouTubeItems(container ?? json);
  if (collected.videos.length === 0 && collected.tokens.length === 0) return null;
  let continuationToken = collected.tokens[0];
  if (!continuationToken && container) {
    continuationToken = collectYouTubeItems(json).tokens[0];
  }
  return { videos: collected.videos, continuationToken };
}

const YOUTUBE_INNERTUBE_BROWSE_URL = 'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false';
const YOUTUBE_INNERTUBE_CONTEXT = {
  client: {
    clientName: 'WEB',
    clientVersion: '2.20240814.00.00',
    hl: 'en',
    gl: 'US',
  },
};

/**
 * POSTs to YouTube's InnerTube browse endpoint through the direct request +
 * POST-capable CORS proxy chain. Returns null when every route fails.
 */
async function fetchYouTubeInnerTubeBrowseJson(
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Record<string, unknown> | null> {
  try {
    const body = await fetchWithCorsFallback(YOUTUBE_INNERTUBE_BROWSE_URL, {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ context: YOUTUBE_INNERTUBE_CONTEXT, ...payload }),
      timeoutMs: 30_000,
      directTimeoutMs: 10_000,
      totalTimeoutMs: 120_000,
      minLength: 2,
      accept: 'application/json',
      validate: (raw) => {
        try {
          const parsed: unknown = JSON.parse(raw);
          return Boolean(parsed && typeof parsed === 'object');
        } catch {
          return false;
        }
      },
    });
    const parsed: unknown = JSON.parse(body);
    return isRecord(parsed) ? parsed : null;
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw abortError();
    return null;
  }
}

/**
 * Continuation fetch for playlists >100 videos. YouTube's browse endpoint
 * requires POST and doesn't send CORS headers, so it goes through the direct
 * request + POST-capable CORS proxies with generous per-attempt timeouts.
 */
async function fetchYouTubeContinuationJson(
  token: string,
  signal?: AbortSignal,
): Promise<Record<string, unknown> | null> {
  return fetchYouTubeInnerTubeBrowseJson({ continuation: token }, signal);
}

/** Finds the "Show unavailable videos" browse params in an InnerTube response. */
function findYouTubeShowUnavailableParams(data: Record<string, unknown>): string | undefined {
  let params: string | undefined;
  let visited = 0;
  const visit = (value: unknown, depth: number): void => {
    if (params || visited > 200_000 || depth > 64 || !value || typeof value !== 'object') return;
    visited += 1;
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item, depth + 1);
        if (params) return;
      }
      return;
    }
    const record = value as Record<string, unknown>;
    if (isRecord(record.menuNavigationItemRenderer)) {
      const item = record.menuNavigationItemRenderer;
      const label = readYtText(item.text) ?? '';
      if (/show\s+unavailable\s+videos/i.test(label)) {
        const endpoint = isRecord(item.navigationEndpoint) ? item.navigationEndpoint : null;
        const browse = endpoint && isRecord(endpoint.browseEndpoint) ? endpoint.browseEndpoint : null;
        const found = browse ? asString(browse.params) : undefined;
        if (found) {
          params = found;
          return;
        }
      }
    }
    for (const key of Object.keys(record)) {
      visit(record[key], depth + 1);
      if (params) return;
    }
  };
  // The playlist menu lives in `sidebar`, which is serialized late in the
  // response — scan it first so large playlists can't exhaust the visit cap.
  if (data.sidebar) visit(data.sidebar, 0);
  visit(data, 0);
  return params;
}

interface YouTubeBrowseSnapshot extends YouTubeInitialSnapshot {
  showUnavailableParams?: string;
}

/** Parses an InnerTube `browse` response (same shape as `ytInitialData`). */
function parseYouTubeBrowseSnapshot(data: Record<string, unknown>): YouTubeBrowseSnapshot | null {
  try {
    const main = findMainYouTubeContent(data);
    const container = findYouTubePlaylistItemsContainer(main) ?? findYouTubePlaylistItemsContainer(data);
    const collected = collectYouTubeItems(container ?? main);
    let continuationToken = collected.tokens[0];
    if (!continuationToken) {
      continuationToken = collectYouTubeItems(main).tokens[0] ?? collectYouTubeItems(data).tokens[0];
    }
    if (collected.videos.length === 0 && !continuationToken) return null;
    return {
      title: readYouTubePageTitle(data),
      videos: collected.videos,
      continuationToken,
      totalCount: readYouTubePlaylistTotalCount(data),
      showUnavailableParams: findYouTubeShowUnavailableParams(data),
    };
  } catch {
    return null;
  }
}

interface YouTubeBrowseRun {
  title?: string;
  videos: YouTubeVideoSeed[];
  totalCount?: number;
  complete: boolean;
}

/** Follows every continuation token starting from a playlist snapshot. */
async function runYouTubeBrowseContinuations(
  initial: YouTubeInitialSnapshot,
  signal?: AbortSignal,
  onProgress?: DiscoveryProgressHandler,
): Promise<YouTubeBrowseRun> {
  const videos: YouTubeVideoSeed[] = [...initial.videos];
  const seen = new Set<string>();
  const seedKey = (video: YouTubeVideoSeed): string =>
    video.videoId || (video.title ? `title:${video.title.toLowerCase()}` : '');
  for (const video of videos) {
    const key = seedKey(video);
    if (key) seen.add(key);
  }
  reportDiscovery(onProgress, videos.length);

  // Ignore an implausibly small header count (e.g. a stray "1 video" badge).
  const expectedTotal =
    initial.totalCount !== undefined && initial.totalCount >= initial.videos.length
      ? initial.totalCount
      : undefined;
  let token = initial.continuationToken;
  const usedTokens = new Set<string>();
  let complete = !token || (expectedTotal !== undefined && seen.size >= expectedTotal);
  let steps = 0;

  while (token && !complete) {
    throwIfAborted(signal);
    if (usedTokens.has(token) || steps >= MAX_PLAYLIST_PAGES) break;
    usedTokens.add(token);
    steps += 1;
    const json = await fetchYouTubeContinuationJson(token, signal);
    if (!json) break;
    const next = parseYouTubeContinuationSnapshot(json);
    if (!next) break;
    let added = 0;
    for (const video of next.videos) {
      const key = seedKey(video);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      videos.push(video);
      added += 1;
    }
    reportDiscovery(onProgress, videos.length);
    if (expectedTotal !== undefined && seen.size >= expectedTotal) {
      complete = true;
      break;
    }
    if (!next.continuationToken) {
      complete = true;
      break;
    }
    if (added === 0) break;
    token = next.continuationToken;
  }

  return {
    title: initial.title,
    videos,
    totalCount: initial.totalCount,
    complete: complete || (expectedTotal !== undefined && seen.size >= expectedTotal),
  };
}

/**
 * Tier 1a — InnerTube `browse` playlist request + unlimited continuation loop.
 * Uses the playlist id directly (no page HTML needed). When YouTube hides
 * unavailable entries (e.g. "201 videos" but only 199 playable items), retries
 * with the "Show unavailable videos" params so every entry is discovered.
 */
async function fetchYouTubeInnerTubePlaylist(
  playlistId: string,
  platform: ImportPlatform,
  sourceUrl: string,
  signal?: AbortSignal,
  onProgress?: DiscoveryProgressHandler,
): Promise<YouTubePageData> {
  const initialJson = await fetchYouTubeInnerTubeBrowseJson({ browseId: `VL${playlistId}` }, signal);
  if (!initialJson) throw new Error('Empty InnerTube playlist');
  const initial = parseYouTubeBrowseSnapshot(initialJson);
  if (!initial) throw new Error('No tracks in YouTube browse response');
  let result = await runYouTubeBrowseContinuations(initial, signal, onProgress);

  const showParams = initial.showUnavailableParams;
  if (showParams && result.totalCount !== undefined && result.videos.length < result.totalCount) {
    const fullerJson = await fetchYouTubeInnerTubeBrowseJson(
      { browseId: `VL${playlistId}`, params: showParams },
      signal,
    );
    if (fullerJson) {
      const fullerSnapshot = parseYouTubeBrowseSnapshot(fullerJson);
      if (fullerSnapshot) {
        try {
          const fuller = await runYouTubeBrowseContinuations(fullerSnapshot, signal, onProgress);
          if (fuller.videos.length > result.videos.length) result = fuller;
        } catch (error) {
          if (isAbortError(error) || signal?.aborted) throw abortError();
        }
      }
    }
  }

  const playlist = buildYouTubePlaylist(platform, result.title, undefined, result.videos, sourceUrl);
  if (!playlist) throw new Error('No tracks in YouTube playlist');
  return {
    playlist,
    videos: result.videos,
    title: result.title,
    cover: playlist.coverUrl,
    complete:
      result.complete ||
      (result.totalCount !== undefined && result.videos.length >= result.totalCount),
  };
}

/** Tier 1b — fetches the playlist webpage and follows every continuation token. */
async function fetchYouTubePageData(
  pageUrl: string,
  platform: ImportPlatform,
  sourceUrl: string,
  signal?: AbortSignal,
  onProgress?: DiscoveryProgressHandler,
): Promise<YouTubePageData> {
  const html = await fetchWithCorsFallback(pageUrl, {
    signal,
    timeoutMs: 30_000,
    directTimeoutMs: 10_000,
    totalTimeoutMs: 120_000,
    minLength: 200,
    accept: 'text/html,application/xhtml+xml,*/*',
    validate: (body) =>
      /ytInitialData|playlistVideoRenderer|lockupViewModel|continuationItemRenderer/i.test(body),
  });
  const initial = parseYouTubeInitialSnapshot(html);
  if (!initial) throw new Error('No tracks in YouTube page');

  const result = await runYouTubeBrowseContinuations(initial, signal, onProgress);
  const playlist = buildYouTubePlaylist(platform, result.title, undefined, result.videos, sourceUrl);
  if (!playlist) throw new Error('No tracks in YouTube page');
  return {
    playlist,
    videos: result.videos,
    title: result.title,
    cover: playlist.coverUrl,
    complete: result.complete,
  };
}

/** Parses the `r.jina.ai` reader markdown of a YouTube playlist page. */
function parseYouTubeReaderMarkdown(
  markdown: string,
  playlistId: string,
  platform: ImportPlatform,
  sourceUrl: string,
): ExtractedPlaylist | null {
  try {
    const lines = markdown.split(/\r?\n/);
    const headerTitle = markdown.match(/^Title:\s*(.+)$/m)?.[1];
    let title = headerTitle
      ? headerTitle.replace(/\s*[-–—|]\s*YouTube(?:\s+Music)?\s*$/i, '').trim()
      : '';
    if (!title) {
      const heading = lines.map((line) => line.trim()).find((line) => /^#\s+/.test(line));
      if (heading) title = heading.replace(/^#\s+/, '').trim();
    }

    const seen = new Set<string>();
    const videos: Array<{ title?: string; videoId?: string }> = [];
    const headingPattern =
      /^#{3,6}\s+\[(.+?)\]\((https?:\/\/(?:www\.|m\.|music\.)?youtube\.com\/watch\?[^)\s]+)(?:\s+"(?:[^"\\]|\\.)*")?\)/i;

    const collect = (requirePlaylistMatch: boolean) => {
      for (const rawLine of lines) {
        const match = rawLine.trim().match(headingPattern);
        if (!match) continue;
        try {
          const parsed = new URL(match[2].replace(/&amp;/g, '&'));
          const list = parsed.searchParams.get('list');
          if (requirePlaylistMatch && list !== playlistId) continue;
          if (list && list !== playlistId) continue;
          const videoId = parsed.searchParams.get('v');
          if (!videoId || seen.has(videoId)) continue;
          seen.add(videoId);
          videos.push({ title: markdownLabel(match[1]), videoId });
        } catch {
          /* skip malformed link */
        }
      }
    };
    collect(true);
    if (videos.length === 0) collect(false);

    return buildYouTubePlaylist(platform, title, undefined, videos, sourceUrl);
  } catch {
    return null;
  }
}

export async function extractYouTubePlaylist(
  rawUrl: string,
  signal?: AbortSignal,
  onProgress?: DiscoveryProgressHandler,
): Promise<ExtractedPlaylist> {
  const playlistId = youtubePlaylistIdFromUrl(rawUrl);
  if (!playlistId) {
    throw new PlaylistImportError(
      "That link doesn't include a YouTube playlist. Copy the playlist link (it contains `list=...`) and try again, or paste your songs below.",
      'invalid',
    );
  }
  const sourceUrl = normalizeImportInput(rawUrl);
  const platform: ImportPlatform =
    detectImportPlatform(sourceUrl) === 'youtube-music' ? 'youtube-music' : 'youtube';
  const pageUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}&hl=en`;
  const rssUrl = `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`;

  const mergedVideos: YouTubeVideoSeed[] = [];
  const seenKeys = new Set<string>();
  let bestTitle: string | undefined;
  let bestCover: string | undefined;
  let lastReported = 0;

  const reportCount = (count: number) => {
    if (count <= lastReported) return;
    lastReported = count;
    reportDiscovery(onProgress, count);
  };
  const mergeVideos = (
    videos: YouTubeVideoSeed[],
    meta?: { title?: string; cover?: string },
  ) => {
    if (meta?.title && !bestTitle) bestTitle = meta.title;
    if (meta?.cover && !bestCover) bestCover = meta.cover;
    for (const video of videos) {
      const key = video.videoId
        ? `vid:${video.videoId}`
        : video.title
          ? `title:${video.title.toLowerCase()}`
          : '';
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      mergedVideos.push(video);
    }
    reportCount(mergedVideos.length);
  };
  const buildCurrent = (): ExtractedPlaylist | null =>
    buildYouTubePlaylist(platform, bestTitle, bestCover, mergedVideos, sourceUrl);

  // Tier 1a — InnerTube `browse` API + unlimited continuation loop. Works even
  // when YouTube hides unavailable entries, via "Show unavailable videos".
  let tier1Complete = false;
  try {
    const tier1a = await fetchYouTubeInnerTubePlaylist(
      playlistId,
      platform,
      sourceUrl,
      signal,
      reportCount,
    );
    mergeVideos(tier1a.videos, { title: tier1a.title, cover: tier1a.cover });
    tier1Complete = tier1a.complete;
    if (tier1Complete && mergedVideos.length > 0) {
      const playlist = buildCurrent();
      if (playlist) return playlist;
    }
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw abortError();
  }
  throwIfAborted(signal);

  // Tier 1b — direct YouTube ytInitialData page + full continuation loop.
  if (!tier1Complete) {
    try {
      const tier1 = await fetchYouTubePageData(pageUrl, platform, sourceUrl, signal, reportCount);
      mergeVideos(tier1.videos, { title: tier1.title, cover: tier1.cover });
      tier1Complete = tier1Complete || tier1.complete;
      if (tier1Complete && mergedVideos.length > 0) {
        const playlist = buildCurrent();
        if (playlist) return playlist;
      }
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) throw abortError();
    }
  }
  throwIfAborted(signal);

  // Tier 2 — Invidious paginated API loop across mirrors.
  for (const mirror of INVIDIOUS_MIRRORS) {
    throwIfAborted(signal);
    try {
      const data = await fetchInvidiousPlaylistData(mirror, playlistId, signal, reportCount);
      mergeVideos(data.videos, { title: data.title, cover: data.cover });
      if (data.complete && mergedVideos.length > 0) {
        const playlist = buildCurrent();
        if (playlist) return playlist;
      }
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) throw abortError();
    }
  }
  throwIfAborted(signal);

  // Tier 3 — Piped nextpage token loop across mirrors.
  for (const mirror of PIPED_MIRRORS) {
    throwIfAborted(signal);
    try {
      const data = await fetchPipedPlaylistData(mirror, playlistId, signal, reportCount);
      mergeVideos(data.videos, { title: data.title, cover: data.cover });
      if (data.complete && mergedVideos.length > 0) {
        const playlist = buildCurrent();
        if (playlist) return playlist;
      }
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) throw abortError();
    }
  }
  throwIfAborted(signal);

  // Reader-service markdown can fill gaps if every full-list tier was partial.
  if (mergedVideos.length === 0 || !tier1Complete) {
    try {
      const markdown = await fetchJinaReader(pageUrl, signal, 30_000);
      const parsed = parseYouTubeReaderMarkdown(markdown, playlistId, platform, sourceUrl);
      if (parsed && parsed.tracks.length > 0) {
        mergeVideos(
          parsed.tracks.map((seed) => ({
            title: seed.title,
            videoId: seed.videoId,
            duration: seed.duration,
          })),
          { title: parsed.title, cover: parsed.coverUrl },
        );
      }
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) throw abortError();
    }
  }
  throwIfAborted(signal);

  if (mergedVideos.length > 0) {
    const playlist = buildCurrent();
    if (playlist) return playlist;
  }

  // Final emergency fallback only: official Atom/RSS feed (hard-capped at 15).
  try {
    const xml = await fetchTextResilient(rssUrl, {
      signal,
      timeoutMs: 20_000,
      directTimeoutMs: 8_000,
      minLength: 120,
      validate: (body) => /<feed[\s>]/i.test(body) && /<entry[\s>]/i.test(body),
      accept: 'application/atom+xml,application/xml,text/xml,*/*',
    });
    const parsed = requireParsed(
      () => parseYouTubeRss(xml, platform, sourceUrl),
      'No tracks in YouTube feed',
    );
    if (parsed.tracks.length > 0) {
      reportCount(parsed.tracks.length);
      return parsed;
    }
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw abortError();
  }

  throw new PlaylistImportError(YOUTUBE_BLOCKED_MESSAGE, 'blocked');
}

/* ------------------------------ Spotify ------------------------------ */

function findSpotifyEntity(value: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 24 || !value) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findSpotifyEntity(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (!isRecord(value)) return null;
  if (Array.isArray(value.trackList)) return value;
  if (isRecord(value.tracks) && Array.isArray(value.tracks.items)) return value;
  if (Array.isArray(value.tracks)) return value;
  for (const child of Object.values(value)) {
    const found = findSpotifyEntity(child, depth + 1);
    if (found) return found;
  }
  return null;
}

function readSpotifyCover(entity: Record<string, unknown> | null): string | undefined {
  if (!entity) return undefined;
  const coverArt = entity.coverArt;
  if (isRecord(coverArt)) {
    const sources = coverArt.sources;
    if (Array.isArray(sources)) {
      for (const source of sources) {
        if (isRecord(source)) {
          const url = asString(source.url);
          if (url) return url;
        }
      }
    }
    const direct = asString(coverArt.url);
    if (direct) return direct;
  }
  if (Array.isArray(coverArt)) {
    for (const item of coverArt) {
      if (isRecord(item)) {
        const direct = asString(item.url);
        if (direct) return direct;
        const sources = Array.isArray(item.sources) ? item.sources : [];
        for (const source of sources) {
          if (isRecord(source) && asString(source.url)) return asString(source.url);
        }
      }
    }
  }
  const visual = entity.visualIdentity;
  if (isRecord(visual) && Array.isArray(visual.image)) {
    for (const image of visual.image) {
      if (isRecord(image) && asString(image.url)) return asString(image.url);
    }
  }
  return undefined;
}

function readSpotifyArtistNames(value: unknown): string[] {
  if (typeof value === 'string') {
    return value
      .split(/\s*[,;]\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  if (Array.isArray(value)) return value.flatMap((item) => readSpotifyArtistNames(item));
  if (isRecord(value)) {
    if (Array.isArray(value.items)) return value.items.flatMap((item) => readSpotifyArtistNames(item));
    if (Array.isArray(value.edges)) {
      return value.edges.flatMap((edge) =>
        readSpotifyArtistNames(isRecord(edge) && 'node' in edge ? edge.node : edge),
      );
    }
    const direct =
      asString(value.name) ??
      asString(value.artistName) ??
      (isRecord(value.profile) ? asString(value.profile.name) : undefined);
    return direct ? readSpotifyArtistNames(direct) : [];
  }
  return [];
}

function spotifyArtistFromItem(item: Record<string, unknown>): string | undefined {
  const subtitle = asString(item.subtitle);
  if (subtitle) {
    const primary = subtitle.split(/\s*[,;·•]\s*/)[0]?.trim();
    if (primary) return primary;
  }
  const names = [
    ...readSpotifyArtistNames(item.artists),
    ...readSpotifyArtistNames(item.artist),
  ].filter(Boolean);
  if (names.length > 0) return names[0];
  const direct = asString(item.artistName) ?? (typeof item.artist === 'string' ? asString(item.artist) : undefined);
  return direct?.split(/\s*[,;]\s*/)[0]?.trim() || undefined;
}

/** Removes the " - Spotify Playlist" / "| Spotify" suffix from page titles. */
function cleanSpotifyHeaderTitle(raw: string | undefined): string {
  if (!raw) return '';
  let title = decodeEntities(raw).replace(/\s+/g, ' ').trim();
  for (let pass = 0; pass < 2; pass += 1) {
    const before = title;
    title = title
      .replace(
        /\s*[-–—|]\s*(?:playlist\s+)?(?:by\s+[^|]*)?(?:on\s+)?Spotify(?:\s+Playlist)?\s*$/i,
        '',
      )
      .replace(/\s*[-–—|]\s*playlist\s+by\s+.*$/i, '')
      .trim();
    if (title === before) break;
  }
  return title.replace(/^Spotify\s*[-–—|]\s*/i, '').trim();
}

interface SpotifySeedCheck {
  seed: ImportedTrackSeed;
  strong: boolean;
}

/** Maps one embedded Spotify track object (`trackList` item or GraphQL track). */
function spotifySeedFromEntry(raw: unknown, inTrackList: boolean): SpotifySeedCheck | null {
  if (!isRecord(raw)) return null;
  let node: Record<string, unknown> = raw;
  if (
    isRecord(raw.track) &&
    (asString(raw.track.title) || asString(raw.track.name) || asString(raw.track.uri))
  ) {
    node = raw.track;
  } else if (
    isRecord(raw.item) &&
    (asString(raw.item.title) || asString(raw.item.name) || asString(raw.item.uri))
  ) {
    node = raw.item;
  }

  const type = (asString(node.type) ?? asString(raw.type) ?? '').toLowerCase();
  if (type && ['playlist', 'album', 'artist', 'show', 'episode', 'user', 'genre'].includes(type)) {
    return null;
  }
  const uri = asString(node.uri) ?? asString(raw.uri);
  if (uri && /^spotify:(?:playlist|album|artist|show|episode|user):/i.test(uri)) return null;

  const rawTitle = asString(node.title) ?? asString(node.name) ?? asString(node.trackName);
  if (!rawTitle) return null;

  const hasArtists = Boolean(node.artists || node.artist || node.artistName || node.subtitle);
  const hasDuration =
    node.duration !== undefined || node.duration_ms !== undefined || node.durationMs !== undefined;
  const isTrackUri = Boolean(uri && /^spotify:track:/i.test(uri));
  const strong =
    isTrackUri ||
    hasArtists ||
    hasDuration ||
    Boolean(node.isPlayable) ||
    Boolean(node.trackNumber) ||
    Boolean(node.discNumber);
  if (!inTrackList && !strong) return null;

  const cleanTitle = cleanTrackTitle(rawTitle) || rawTitle.replace(/\s+/g, ' ').trim();
  if (!cleanTitle) return null;
  const rawDuration =
    asNumber(node.duration) ?? asNumber(node.duration_ms) ?? asNumber(node.durationMs);
  const durationSec = rawDuration && rawDuration > 6_000 ? Math.round(rawDuration / 1000) : rawDuration;
  return {
    seed: {
      title: cleanTitle,
      artist: spotifyArtistFromItem(node),
      duration: durationSec,
    },
    strong,
  };
}

interface SpotifyCandidate {
  seeds: ImportedTrackSeed[];
  entity: Record<string, unknown> | null;
}

/** Scans any JSON payload for track arrays (`trackList`, `tracks.items`, `tracks`) and picks the fullest. */
function extractSpotifyCandidateFromJson(root: unknown): SpotifyCandidate | null {
  const candidates: SpotifyCandidate[] = [];
  const looseSeeds: ImportedTrackSeed[] = [];
  let visited = 0;

  const addArray = (list: unknown, entity: Record<string, unknown> | null, inTrackList: boolean) => {
    if (!Array.isArray(list) || list.length === 0) return;
    const seeds: ImportedTrackSeed[] = [];
    let strong = 0;
    for (const item of list) {
      const parsed = spotifySeedFromEntry(item, inTrackList);
      if (!parsed) continue;
      seeds.push(parsed.seed);
      if (parsed.strong) strong += 1;
    }
    if (seeds.length === 0) return;
    if (!inTrackList && (strong === 0 || strong < Math.ceil(seeds.length * 0.5))) return;
    candidates.push({ seeds: dedupeSeeds(seeds), entity });
  };

  const walk = (
    value: unknown,
    depth: number,
    entityHint: Record<string, unknown> | null,
  ): void => {
    if (depth > 32 || visited > 120_000 || !value || typeof value !== 'object') return;
    visited += 1;
    if (Array.isArray(value)) {
      addArray(value, entityHint, false);
      for (const item of value) walk(item, depth + 1, entityHint);
      return;
    }
    const record = value as Record<string, unknown>;
    const direct = spotifySeedFromEntry(record, false);
    if (direct && direct.strong) looseSeeds.push(direct.seed);
    let nextEntity = entityHint;
    if (Array.isArray(record.trackList) || record.tracks !== undefined) nextEntity = record;
    else if (
      !nextEntity &&
      (asString(record.name) || asString(record.title)) &&
      (asString(record.type) || asString(record.uri))
    ) {
      nextEntity = record;
    }
    for (const [key, child] of Object.entries(record)) {
      if (key === 'trackList' && Array.isArray(child)) {
        addArray(child, record, true);
        continue;
      }
      if (key === 'tracks' && child !== undefined) {
        if (Array.isArray(child)) {
          addArray(child, nextEntity, true);
          continue;
        }
        if (isRecord(child)) {
          if (Array.isArray(child.items)) addArray(child.items, nextEntity, true);
          else walk(child, depth + 1, nextEntity);
          continue;
        }
      }
      walk(child, depth + 1, nextEntity);
    }
  };

  walk(root, 0, null);
  if (candidates.length === 0) {
    if (looseSeeds.length > 0) {
      return { seeds: dedupeSeeds(looseSeeds), entity: findSpotifyEntity(root) };
    }
    return null;
  }
  candidates.sort((a, b) => b.seeds.length - a.seeds.length);
  const best = candidates[0];
  return { seeds: best.seeds, entity: best.entity ?? findSpotifyEntity(root) };
}

/** Collects `__NEXT_DATA__`, JSON script tags and inline hydration-state blobs from a Spotify page. */
function extractSpotifyJsonBlobs(html: string): unknown[] {
  const blobs: unknown[] = [];
  const push = (raw: string | null | undefined) => {
    if (!raw) return;
    try {
      blobs.push(JSON.parse(raw) as unknown);
    } catch {
      /* ignore malformed blob */
    }
  };

  blobs.push(
    ...readJsonScripts(
      html,
      /<script[^>]*id=["']?__NEXT_DATA__["']?[^>]*>([\s\S]*?)<\/script>/gi,
    ),
  );
  blobs.push(
    ...readJsonScripts(
      html,
      /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ),
  );

  const assignments: RegExp[] = [
    /window\.__INITIAL_STATE__\s*=\s*\{/g,
    /(?:^|[;\s])__INITIAL_STATE__\s*=\s*\{/g,
    /window\.__PRELOADED_STATE__\s*=\s*\{/g,
    /Spotify\.Entity\s*=\s*\{/g,
  ];
  for (const marker of assignments) {
    marker.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = marker.exec(html))) {
      const braceIndex = html.indexOf('{', match.index + match[0].length - 1);
      if (braceIndex < 0) continue;
      push(findBalancedJsonObject(html, braceIndex));
    }
  }
  return blobs;
}

/**
 * Parses Spotify embed/page HTML by reading the complete track arrays from
 * `__NEXT_DATA__` / hydration JSON. OpenGraph tags are only used for the
 * playlist name/cover, never as a track source.
 */
function parseSpotifyHtml(
  html: string,
  platform: ImportPlatform,
  sourceUrl: string,
  options: { onlyNextData?: boolean } = {},
): ExtractedPlaylist | null {
  try {
    const ogTitle = readMeta(html, 'og:title');
    const ogImage = readMeta(html, 'og:image');
    const ogDescription = readMeta(html, 'og:description');

    const blobs: unknown[] = options.onlyNextData
      ? readJsonScripts(
          html,
          /<script[^>]*id=["']?__NEXT_DATA__["']?[^>]*>([\s\S]*?)<\/script>/gi,
        )
      : extractSpotifyJsonBlobs(html);

    let bestSeeds: ImportedTrackSeed[] = [];
    let bestEntity: Record<string, unknown> | null = null;
    for (const blob of blobs) {
      const found = extractSpotifyCandidateFromJson(blob);
      if (found && found.seeds.length > bestSeeds.length) {
        bestSeeds = found.seeds;
        bestEntity = findSpotifyEntity(blob) ?? found.entity;
      }
    }
    if (bestSeeds.length === 0) return null;

    let title = bestEntity ? asString(bestEntity.name) ?? asString(bestEntity.title) : undefined;
    if (!title) title = cleanSpotifyHeaderTitle(ogTitle);
    if (!title && ogDescription) {
      const byMatch = ogDescription.match(/^Playlist\s*[·•]\s*(.+?)(?:\s*[·•]|$)/i);
      if (byMatch) title = byMatch[1].trim();
    }

    const tracks = dedupeSeeds(bestSeeds);
    if (tracks.length === 0) return null;
    return {
      platform,
      title: title || 'Spotify Playlist',
      coverUrl: readSpotifyCover(bestEntity) ?? ogImage,
      tracks,
      sourceUrl,
    };
  } catch {
    return null;
  }
}

function cleanSpotifyArtist(raw: string): string | undefined {
  const value = markdownLabel(raw)
    .replace(/^E\s+(?=\S)/, '')
    .replace(/\s*,\s*/g, ', ')
    .trim();
  if (!value) return undefined;
  // Spotify lists multiple performers separated by commas — keep the primary artist.
  const primary = value.split(/\s*[,;·•]\s*/)[0]?.trim();
  return primary || value;
}

/**
 * Parses the `r.jina.ai` reader markdown of Spotify's embed page:
 *   `1.   ### Song Title` / `#### Artist` / `03:18`
 */
function parseSpotifyEmbedMarkdown(markdown: string, sourceUrl: string): ExtractedPlaylist | null {
  try {
    const lines = markdown.split(/\r?\n/);
    const headerTitle = markdown.match(/^Title:\s*(.+)$/m)?.[1];
    const title = cleanSpotifyHeaderTitle(headerTitle);

    const seeds: ImportedTrackSeed[] = [];
    let current: ImportedTrackSeed | null = null;
    const flush = () => {
      if (current) {
        seeds.push(current);
        current = null;
      }
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const titleMatch = line.match(/^\d+[.)]\s*#{2,4}\s+(.+)$/);
      if (titleMatch) {
        flush();
        const label = titleMatch[1].replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
        const cleanTitle = cleanTrackTitle(markdownLabel(label));
        current = cleanTitle ? { title: cleanTitle } : null;
        continue;
      }
      if (!current) continue;
      const artistMatch = line.match(/^#{4,6}\s+(.+)$/);
      if (artistMatch) {
        if (!current.artist) current.artist = cleanSpotifyArtist(artistMatch[1]);
        continue;
      }
      const seconds = parseClockValue(line);
      if (seconds !== undefined && !current.duration) current.duration = seconds;
    }
    flush();

    const tracks = dedupeSeeds(seeds);
    if (tracks.length === 0) return null;
    return {
      platform: 'spotify',
      title: title || 'Spotify Playlist',
      tracks,
      sourceUrl,
    };
  } catch {
    return null;
  }
}

/** Parses the readable markdown of a public Spotify playlist page. */
function parseSpotifyReaderMarkdown(
  markdown: string,
  sourceUrl: string,
): ExtractedPlaylist | null {
  try {
    const lines = markdown.split(/\r?\n/);
    const headerTitle = markdown.match(/^Title:\s*(.+)$/m)?.[1];
    let title = cleanSpotifyHeaderTitle(headerTitle);
    if (!title) {
      title =
        lines
          .map((line) => line.trim())
          .find((line) => line.startsWith('# '))
          ?.slice(2)
          .trim() ?? '';
    }

    const seeds: ImportedTrackSeed[] = [];
    let current: ImportedTrackSeed | null = null;
    const trackLinePattern =
      /^(?:[*\-]\s+|\d+[.)]\s+|#{1,6}\s+)?\[(.+)\]\((https?:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]+(?:\?[^)]*)?)\)\s*[A-Za-z]?\s*$/i;
    const artistLinkPattern =
      /\[([^\]]+)\]\(https?:\/\/open\.spotify\.com\/artist\/[A-Za-z0-9]+(?:\?[^)]*)?\)/gi;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const trackMatch = line.match(trackLinePattern);
      if (trackMatch) {
        if (current) seeds.push(current);
        const cleanTitle = cleanTrackTitle(markdownLabel(trackMatch[1]));
        current = cleanTitle ? { title: cleanTitle } : null;
        continue;
      }
      if (!current) continue;
      if (!current.artist && line.includes('open.spotify.com/artist/')) {
        const names = Array.from(line.matchAll(artistLinkPattern))
          .map((match) => markdownLabel(match[1]))
          .filter(Boolean);
        if (names.length > 0) current.artist = names[0];
      }
      if (!current.duration) {
        const seconds = parseClockValue(line);
        if (seconds) current.duration = seconds;
      }
    }
    if (current) seeds.push(current);

    const tracks = dedupeSeeds(seeds);
    if (tracks.length === 0) return null;
    const coverUrl = markdown.match(
      /!\[[^\]]*\]\((https:\/\/i\.scdn\.co\/image\/[^)\s]+)\)/,
    )?.[1];
    return {
      platform: 'spotify',
      title: title || 'Spotify Playlist',
      coverUrl,
      tracks,
      sourceUrl,
    };
  } catch {
    return null;
  }
}

/** Pulls a playlist id from a page's canonical URL / og:url / redirect meta. */
function spotifyPlaylistIdFromHtml(html: string): string | null {
  const patterns = [
    /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i,
    /<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["']/i,
    /<meta[^>]+(?:property|name)=["']og:url["'][^>]*content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']og:url["']/i,
    /<meta[^>]+http-equiv=["']refresh["'][^>]*content=["'][^"']*url=([^"';]+)["']/i,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (!match?.[1]) continue;
    const id = spotifyPlaylistIdFromUrl(decodeEntities(match[1]));
    if (id) return id;
  }
  return null;
}

/** Reads the `Final URL:` / `URL Source:` header from a reader-service response. */
function spotifyPlaylistIdFromReaderHeader(markdown: string): string | null {
  const finalUrl =
    markdown.match(/^Final URL:\s*(\S+)/m)?.[1] ?? markdown.match(/^URL Source:\s*(\S+)/m)?.[1];
  if (!finalUrl || !/spotify\.com/i.test(finalUrl)) return null;
  return spotifyPlaylistIdFromUrl(finalUrl);
}

/**
 * Resolves `spotify.link/...` share links to a playlist id by following the
 * redirect directly, through the CORS proxy chain, or through the reader.
 */
async function resolveSpotifyPlaylistId(
  rawUrl: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const directId = spotifyPlaylistIdFromUrl(rawUrl);
  if (directId) return directId;

  const shortUrl = normalizeImportInput(rawUrl);
  if (!isSpotifyShortLinkUrl(shortUrl)) return null;

  const attempts: Array<Promise<string>> = [
    fetchWithTimeout(
      shortUrl,
      { redirect: 'follow', headers: { Accept: 'text/html,application/xhtml+xml,*/*' } },
      20_000,
      signal,
    ).then(async (response) => {
      const fromUrl = spotifyPlaylistIdFromUrl(response.url || '');
      if (fromUrl) return fromUrl;
      const body = await response.text();
      const fromBody = spotifyPlaylistIdFromHtml(body);
      if (fromBody) return fromBody;
      throw new Error('Short link did not redirect to a playlist');
    }),
    fetchViaProxyRace(shortUrl, {
      signal,
      timeoutMs: 20_000,
      minLength: 100,
      accept: 'text/html,*/*',
    }).then((body) => {
      const id = spotifyPlaylistIdFromHtml(body);
      if (!id) throw new Error('Short link did not resolve to a playlist');
      return id;
    }),
    fetchJinaReader(shortUrl, signal, 25_000).then((markdown) => {
      const id = spotifyPlaylistIdFromReaderHeader(markdown);
      if (!id) throw new Error('Short link did not resolve to a playlist');
      return id;
    }),
  ];

  try {
    return await Promise.any(attempts);
  } catch {
    if (signal?.aborted) throw abortError();
    return null;
  }
}

export async function extractSpotifyPlaylist(
  rawUrl: string,
  signal?: AbortSignal,
  onProgress?: DiscoveryProgressHandler,
): Promise<ExtractedPlaylist> {
  const sourceUrl = normalizeImportInput(rawUrl);
  let playlistId: string | null = null;
  try {
    playlistId = await resolveSpotifyPlaylistId(sourceUrl, signal);
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw abortError();
    playlistId = null;
  }

  if (playlistId) {
    const encodedId = encodeURIComponent(playlistId);
    const pageUrl = `https://open.spotify.com/playlist/${encodedId}`;
    const embedUrl = `https://open.spotify.com/embed/playlist/${encodedId}`;
    const candidates: ExtractedPlaylist[] = [];
    let maxReported = 0;

    const consider = (playlist: ExtractedPlaylist | null) => {
      if (!playlist || playlist.tracks.length === 0) return;
      candidates.push(playlist);
      if (playlist.tracks.length > maxReported) {
        maxReported = playlist.tracks.length;
        reportDiscovery(onProgress, maxReported);
      }
    };

    const loadEmbed = async (): Promise<ExtractedPlaylist | null> => {
      try {
        const html = await fetchHtml(embedUrl, signal);
        const nextData = parseSpotifyHtml(html, 'spotify', sourceUrl, { onlyNextData: true });
        return nextData ?? parseSpotifyHtml(html, 'spotify', sourceUrl);
      } catch (error) {
        if (isAbortError(error) || signal?.aborted) throw abortError();
        return null;
      }
    };

    const loadPage = async (): Promise<ExtractedPlaylist | null> => {
      try {
        const html = await fetchHtml(pageUrl, signal);
        return parseSpotifyHtml(html, 'spotify', sourceUrl);
      } catch (error) {
        if (isAbortError(error) || signal?.aborted) throw abortError();
        return null;
      }
    };

    // Strategy 1 (embed __NEXT_DATA__ full JSON) and Strategy 2 (full public
    // page embedded/hydration state) run concurrently; the fullest complete
    // track list wins, so a 7-track preview can never short-circuit a full list.
    const [embedResult, pageResult] = await Promise.allSettled([loadEmbed(), loadPage()]);
    throwIfAborted(signal);
    if (embedResult.status === 'fulfilled') consider(embedResult.value);
    if (pageResult.status === 'fulfilled') consider(pageResult.value);
    if (candidates.length > 0) {
      candidates.sort((a, b) => b.tracks.length - a.tracks.length);
      return candidates[0];
    }

    // Reader-service markdown only when both HTML strategies produced nothing.
    throwIfAborted(signal);
    try {
      const markdown = await fetchJinaReader(embedUrl, signal, 25_000);
      consider(parseSpotifyEmbedMarkdown(markdown, sourceUrl));
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) throw abortError();
    }
    throwIfAborted(signal);
    try {
      const markdown = await fetchJinaReader(pageUrl, signal, 30_000);
      consider(parseSpotifyReaderMarkdown(markdown, sourceUrl));
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) throw abortError();
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => b.tracks.length - a.tracks.length);
      return candidates[0];
    }
  }
  throw new PlaylistImportError(SPOTIFY_BLOCKED_MESSAGE, 'blocked');
}

/* ------------------------------ Apple Music ------------------------------ */

function cleanAppleTitle(raw: string | undefined): string {
  if (!raw) return '';
  return decodeEntities(raw)
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s*[-–—|]\s*(?:Playlist\s*[-–—|]\s*)?Apple\s*Music.*$/i, '')
    .replace(/\s+on\s+Apple\s*Music\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseIsoDuration(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value > 6_000 ? Math.round(value / 1000) : Math.round(value);
  }
  if (typeof value !== 'string') return undefined;
  const iso = value.match(/^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (iso) {
    const seconds =
      Number(iso[1] ?? 0) * 86_400 +
      Number(iso[2] ?? 0) * 3_600 +
      Number(iso[3] ?? 0) * 60 +
      Number(iso[4] ?? 0);
    return seconds > 0 ? Math.round(seconds) : undefined;
  }
  return parseClockValue(value) ?? asNumber(value);
}

function readAppleArtist(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Array.isArray(value)) {
    const names = value.map(readAppleArtist).filter((name): name is string => Boolean(name));
    return names.length > 0 ? names.join(', ') : undefined;
  }
  if (isRecord(value)) {
    return (
      asString(value.name) ??
      asString(value.artistName) ??
      asString(value.title) ??
      readAppleArtist(value.byArtist)
    );
  }
  return undefined;
}

interface AppleLdPlaylist {
  title: string;
  coverUrl?: string;
  tracks: ImportedTrackSeed[];
}

function typeIncludesMusicPlaylist(value: unknown): boolean {
  if (typeof value === 'string') return value.toLowerCase() === 'musicplaylist';
  if (Array.isArray(value)) return value.some(typeIncludesMusicPlaylist);
  return false;
}

function readAppleLdPlaylist(node: unknown, depth = 0): AppleLdPlaylist | null {
  if (depth > 10 || !node) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = readAppleLdPlaylist(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (!isRecord(node)) return null;

  if (typeIncludesMusicPlaylist(node['@type'])) {
    const rawTracks = Array.isArray(node.track)
      ? node.track
      : Array.isArray(node.tracks)
        ? node.tracks
        : [];
    const seeds: ImportedTrackSeed[] = [];
    for (const rawTrack of rawTracks) {
      if (typeof rawTrack === 'string') {
        const pair = splitLinePair(rawTrack);
        if (pair.title) seeds.push(pair);
        continue;
      }
      if (!isRecord(rawTrack)) continue;
      const rawName = asString(rawTrack.name) ?? asString(rawTrack.title);
      if (!rawName) continue;
      const title = cleanTrackTitle(rawName);
      if (!title) continue;
      const artist = readAppleArtist(rawTrack.byArtist) ?? readAppleArtist(rawTrack.artist);
      seeds.push({ title, artist, duration: parseIsoDuration(rawTrack.duration) });
    }
    const image = rawTrackImage(node.image);
    return {
      title: cleanAppleTitle(asString(node.name) ?? asString(node.title)),
      coverUrl: image,
      tracks: dedupeSeeds(seeds),
    };
  }

  for (const child of Object.values(node)) {
    const found = readAppleLdPlaylist(child, depth + 1);
    if (found) return found;
  }
  return null;
}

function rawTrackImage(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (Array.isArray(value)) {
    for (const item of value) {
      const url = rawTrackImage(item);
      if (url) return url;
    }
    return undefined;
  }
  if (isRecord(value)) {
    return asString(value.url) ?? asString(value.contentUrl) ?? rawTrackImage(value.image);
  }
  return undefined;
}

/** Parses every matching `<script>` JSON block; malformed blocks are skipped. */
function readJsonScripts(html: string, pattern: RegExp): unknown[] {
  const results: unknown[] = [];
  pattern.lastIndex = 0;
  try {
    let match: RegExpExecArray | null = pattern.exec(html);
    while (match) {
      const body = match[1]?.trim();
      if (body) {
        try {
          results.push(JSON.parse(body));
        } catch {
          /* ignore malformed script block */
        }
      }
      match = pattern.exec(html);
    }
  } catch {
    /* ignore malformed html */
  }
  return results;
}

interface AppleCandidate {
  seeds: ImportedTrackSeed[];
  strong: number;
}

function appleSeedFromRecord(
  record: Record<string, unknown>,
): { seed: ImportedTrackSeed; strong: boolean } | null {
  const titleKeys = ['songName', 'songTitle', 'trackName', 'trackTitle', 'title', 'name'];
  let rawTitle = '';
  let hasTitleKey = false;
  for (const key of titleKeys) {
    const value = asString(record[key]);
    if (value) {
      rawTitle = value;
      hasTitleKey = true;
      break;
    }
  }
  if (!hasTitleKey || !rawTitle) return null;

  const artist =
    readAppleArtist(record.artistName) ??
    readAppleArtist(record.artist) ??
    readAppleArtist(record.artistNames) ??
    readAppleArtist(record.artists) ??
    readAppleArtist(record.byArtist) ??
    (() => {
      const subtitle = asString(record.subtitle);
      return subtitle && !/^song\b/i.test(subtitle) ? subtitle : undefined;
    })();
  const typeValue = (asString(record.kind) ?? asString(record.type) ?? '').toLowerCase();
  const strong =
    ['songName', 'songTitle', 'artistName', 'songId', 'trackId'].some((key) => key in record) ||
    typeValue === 'song' ||
    typeValue === 'track';
  const title = cleanTrackTitle(rawTitle);
  if (!title) return null;
  return {
    seed: {
      title,
      artist,
      duration: parseIsoDuration(record.duration ?? record.durationInMillis ?? record.durationMillis),
    },
    strong,
  };
}

function collectAppleCandidates(
  value: unknown,
  best: { candidate: AppleCandidate | null },
  depth = 0,
): void {
  if (depth > 24 || !value) return;
  if (Array.isArray(value)) {
    if (value.length > 0) {
      const seeds: ImportedTrackSeed[] = [];
      let strong = 0;
      for (const item of value) {
        if (!isRecord(item)) continue;
        const parsed = appleSeedFromRecord(item);
        if (!parsed) continue;
        seeds.push(parsed.seed);
        if (parsed.strong) strong += 1;
      }
      // A real track list has strong track markers on the clear majority of
      // its entries — this filters out menus, artists and album grids.
      if (
        seeds.length > 0 &&
        strong > 0 &&
        strong >= Math.ceil(seeds.length * 0.6) &&
        (!best.candidate || strong > best.candidate.strong)
      ) {
        best.candidate = { seeds, strong };
      }
    }
    for (const item of value) collectAppleCandidates(item, best, depth + 1);
    return;
  }
  if (isRecord(value)) {
    for (const child of Object.values(value)) collectAppleCandidates(child, best, depth + 1);
  }
}

/** Extracts playlist metadata + tracks from Apple Music HTML (JSON-LD / serialized state). */
function parseAppleHtml(html: string, sourceUrl: string): ExtractedPlaylist | null {
  try {
    const ogTitle = readMeta(html, 'og:title');
    const ogImage = readMeta(html, 'og:image');
    const htmlTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    const title =
      cleanAppleTitle(ogTitle ?? (htmlTitle ? stripTags(htmlTitle) : '')) || 'Apple Music Playlist';

    let coverUrl: string | undefined = ogImage;
    let seeds: ImportedTrackSeed[] = [];

    // 1) Schema.org JSON-LD MusicPlaylist (most reliable when present).
    const ldScripts = readJsonScripts(
      html,
      /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    );
    for (const data of ldScripts) {
      const parsed = readAppleLdPlaylist(data);
      if (parsed) {
        if (parsed.coverUrl) coverUrl = coverUrl ?? parsed.coverUrl;
        if (parsed.tracks.length > 0) {
          seeds = parsed.tracks;
          break;
        }
      }
    }

    // 2) Apple's serialized server state (playlist track list).
    if (seeds.length === 0) {
      const serializedScripts = readJsonScripts(
        html,
        /<script[^>]*id=["']?serialized-server-data["']?[^>]*>([\s\S]*?)<\/script>/gi,
      );
      const best: { candidate: AppleCandidate | null } = { candidate: null };
      for (const data of serializedScripts) collectAppleCandidates(data, best);
      if (best.candidate) seeds = best.candidate.seeds;
    }

    // 3) Last resort: embedded application/json blobs that carry song lists.
    if (seeds.length === 0) {
      const jsonBlobs = readJsonScripts(
        html,
        /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi,
      );
      const best: { candidate: AppleCandidate | null } = { candidate: null };
      for (const data of jsonBlobs) collectAppleCandidates(data, best);
      if (best.candidate) seeds = best.candidate.seeds;
    }

    const tracks = dedupeSeeds(seeds);
    if (tracks.length === 0) return null;
    return { platform: 'apple-music', title, coverUrl, tracks, sourceUrl };
  } catch {
    return null;
  }
}

/** Parses Apple Music's reader markdown (song / artist links + track duration). */
function parseAppleReaderMarkdown(markdown: string, sourceUrl: string): ExtractedPlaylist | null {
  try {
    const lines = markdown.split(/\r?\n/);
    const headerTitle = markdown.match(/^Title:\s*(.+)$/m)?.[1];
    let title = cleanAppleTitle(headerTitle ?? '');
    if (!title) {
      const heading = lines.map((line) => line.trim()).find((line) => /^#\s+/.test(line));
      if (heading) title = cleanAppleTitle(heading.replace(/^#\s+/, ''));
    }

    const seeds: ImportedTrackSeed[] = [];
    let current: ImportedTrackSeed | null = null;
    const songLinkRegex =
      /^(?:[*\-]\s+|\d+[.)]\s+|#{1,6}\s+)?\[(.+)\]\(https?:\/\/(?:geo\.)?music\.apple\.com\/[a-z]{2}\/song\/[^)\s]+\)\s*$/i;
    const artistLinkRegex =
      /\[([^\]]+)\]\(https?:\/\/(?:geo\.)?music\.apple\.com\/[a-z]{2}\/artist\/[^)\s]+\)/gi;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const songMatch = line.match(songLinkRegex);
      if (songMatch) {
        if (current) seeds.push(current);
        const cleanTitle = cleanTrackTitle(markdownLabel(songMatch[1]));
        current = cleanTitle ? { title: cleanTitle } : null;
        continue;
      }
      if (!current) continue;
      if (!current.artist && /music\.apple\.com\/[a-z]{2}\/artist\//i.test(line)) {
        const names = Array.from(line.matchAll(artistLinkRegex))
          .map((match) => markdownLabel(match[1]))
          .filter(Boolean);
        if (names.length > 0) current.artist = names.join(', ');
      }
      if (!current.duration) {
        const seconds = parseClockValue(line);
        if (seconds) current.duration = seconds;
      }
    }
    if (current) seeds.push(current);

    const tracks = dedupeSeeds(seeds);
    if (tracks.length === 0) return null;
    return {
      platform: 'apple-music',
      title: title || 'Apple Music Playlist',
      tracks,
      sourceUrl,
    };
  } catch {
    return null;
  }
}

export async function extractAppleMusicPlaylist(
  rawUrl: string,
  signal?: AbortSignal,
  onProgress?: DiscoveryProgressHandler,
): Promise<ExtractedPlaylist> {
  const sourceUrl = normalizeImportInput(rawUrl);
  if (!isAppleMusicPlaylistUrl(sourceUrl)) {
    throw new PlaylistImportError(
      "That Apple Music link doesn't point to a playlist. Open the playlist, tap Share → Copy Link, and paste it here — or paste your songs below.",
      'invalid',
    );
  }

  const attempts: PlaylistAttempt[] = [
    {
      full: true,
      promise: fetchHtml(sourceUrl, signal).then((html) =>
        requireParsed(
          () => parseAppleHtml(html, sourceUrl),
          'No tracks in Apple Music page',
        ),
      ),
    },
    {
      full: true,
      promise: fetchJinaReader(sourceUrl, signal, 30_000).then((markdown) =>
        requireParsed(
          () => parseAppleReaderMarkdown(markdown, sourceUrl),
          'No tracks in Apple Music reader view',
        ),
      ),
    },
  ];

  try {
    const playlist = await racePlaylistAttempts(attempts, signal);
    reportDiscovery(onProgress, playlist.tracks.length);
    return playlist;
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw abortError();
    throw new PlaylistImportError(APPLE_BLOCKED_MESSAGE, 'blocked');
  }
}

/* ------------------------------ Unified entry point ------------------------------ */

export async function extractPlaylistFromUrl(
  rawInput: string,
  platformHint?: ImportPlatform,
  signal?: AbortSignal,
  onProgress?: DiscoveryProgressHandler,
): Promise<ExtractedPlaylist> {
  throwIfAborted(signal);
  const raw = rawInput.trim();
  if (!raw) {
    throw new PlaylistImportError('Paste a playlist link first, or switch to your song list.', 'empty');
  }
  if (platformHint === 'text' || !looksLikeUrl(raw)) {
    const result = parseTextTracks(raw);
    if (result.tracks.length === 0) {
      throw new PlaylistImportError(
        'Add one song per line as “Song Title - Artist”, or upload a .csv file.',
        'empty',
      );
    }
    reportDiscovery(onProgress, result.tracks.length);
    return result;
  }

  const url = normalizeImportInput(raw);
  const platform = detectImportPlatform(url) ?? platformHint ?? null;
  switch (platform) {
    case 'youtube':
    case 'youtube-music':
      return extractYouTubePlaylist(url, signal, onProgress);
    case 'spotify':
      return extractSpotifyPlaylist(url, signal, onProgress);
    case 'apple-music':
      return extractAppleMusicPlaylist(url, signal, onProgress);
    default:
      throw new PlaylistImportError(
        "That link isn't from YouTube, Spotify or Apple Music yet. Paste a playlist link from one of those apps — or switch to the song list tab.",
        'invalid',
      );
  }
}

/* ------------------------------ Live HD-first matching ------------------------------ */

export interface ImportMatchProgress {
  completed: number;
  total: number;
  matched: number;
  currentTitle: string;
}

export type ImportProgressHandler = (progress: ImportMatchProgress) => void;

const MATCH_STOP_WORDS = new Set(['the', 'a', 'an', 'of', 'and', 'from', 'feat', 'ft', 'with', 'version', 'remastered', 'remaster']);

function normalizeMatchText(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeMatchText(normalized: string): string[] {
  return normalized
    .split(' ')
    .filter((token) => token.length > 0 && !MATCH_STOP_WORDS.has(token));
}

function titleSimilarity(seedTitle: string, candidateTitle: string): number {
  const aNorm = normalizeMatchText(seedTitle);
  const bNorm = normalizeMatchText(candidateTitle);
  if (!aNorm || !bNorm) return 0;
  if (aNorm === bNorm) return 1;

  const aTokens = tokenizeMatchText(aNorm);
  const bTokens = tokenizeMatchText(bNorm);
  if (aTokens.length === 0 || bTokens.length === 0) return aNorm === bNorm ? 1 : 0;

  const aSet = new Set(aTokens);
  const bSet = new Set(bTokens);
  let intersection = 0;
  for (const token of aSet) {
    if (bSet.has(token)) intersection += 1;
  }
  const precision = intersection / bSet.size;
  const recall = intersection / aSet.size;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  // Substring match ("Kesariya" vs "Kesariya (From Brahmastra)") is a strong signal.
  const shorter = aNorm.length <= bNorm.length ? aNorm : bNorm;
  const longer = aNorm.length <= bNorm.length ? bNorm : aNorm;
  const containment =
    shorter.length >= 3 && longer.includes(shorter)
      ? 0.86 * Math.min(1, (shorter.length + 4) / longer.length + 0.35)
      : 0;

  return Math.max(f1, Math.min(1, containment));
}

function artistSimilarity(seedArtist: string | undefined, candidateArtist: string): number {
  if (!seedArtist?.trim()) return 0.5;
  const aNorm = normalizeMatchText(seedArtist);
  const bNorm = normalizeMatchText(candidateArtist);
  if (!aNorm || !bNorm) return 0;
  if (aNorm === bNorm || aNorm.includes(bNorm) || bNorm.includes(aNorm)) return 1;
  const aTokens = tokenizeMatchText(aNorm);
  const bTokens = tokenizeMatchText(bNorm);
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  const aSet = new Set(aTokens);
  const bSet = new Set(bTokens);
  let intersection = 0;
  for (const token of aSet) {
    if (bSet.has(token)) intersection += 1;
  }
  return intersection / Math.min(aSet.size, bSet.size);
}

interface CandidateScore {
  track: Track;
  score: number;
  titleSim: number;
  artistSim: number;
}

function rankCandidates(seed: ImportedTrackSeed, candidates: Track[]): CandidateScore | null {
  let best: CandidateScore | null = null;
  for (const track of candidates) {
    const candidateTitle = cleanTrackTitle(track.title) || track.title;
    const titleSim = titleSimilarity(seed.title, candidateTitle);
    const artistSim = artistSimilarity(seed.artist, track.artist);
    let score = titleSim * 0.82 + artistSim * 0.18;
    if (!seed.artist) score = titleSim;
    // Small tie-breaker when durations line up closely.
    if (seed.duration && track.duration && Math.abs(seed.duration - track.duration) <= 10) {
      score += 0.02;
    }
    if (!best || score > best.score) {
      best = { track, score, titleSim, artistSim };
    }
  }
  return best;
}

function isAcceptableMatch(candidate: CandidateScore | null): boolean {
  if (!candidate) return false;
  if (candidate.titleSim >= 0.62) return true;
  if (candidate.titleSim >= 0.45 && candidate.artistSim >= 0.55) return true;
  return candidate.score >= 0.66;
}

async function searchSourceSafely(
  source: ImportedMatchSource,
  query: string,
  signal?: AbortSignal,
): Promise<Track[]> {
  throwIfAborted(signal);
  try {
    if (source === 'jiosaavn') return await searchSaavnSongs(query, 8);
    if (source === 'youtube') return await searchYouTube(query, 6);
    return await searchAudius(query, 6);
  } catch (error) {
    if (isAbortError(error)) throw error;
    return [];
  }
}

const FALLBACK_YOUTUBE_ALBUM_ID = 'yt-album-youtube';
const FALLBACK_YOUTUBE_ARTIST_ID = 'yt-artist-youtube';

function importSlugify(value: string): string {
  return (
    value
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'youtube'
  );
}

function hashImportKey(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function fallbackYouTubeAlbum(): Album {
  return {
    id: FALLBACK_YOUTUBE_ALBUM_ID,
    title: 'YouTube · Viral Edits',
    artistId: FALLBACK_YOUTUBE_ARTIST_ID,
    artist: 'YouTube',
    year: new Date().getFullYear(),
    art: artForId(`album:${FALLBACK_YOUTUBE_ALBUM_ID}`),
    description: 'Slowed + reverb, mashups, remixes and viral finds streaming from YouTube.',
    tags: ['YouTube', 'Viral Edits'],
    source: 'youtube',
    sourceId: 'youtube',
    sourceUrl: 'https://www.youtube.com',
    loaded: true,
  };
}

function registerFallbackTrack(track: Track): Track {
  const artistName = track.artist || 'YouTube';
  const artistId = track.artistId || `yt-artist-${importSlugify(artistName)}`;
  const artist: Artist = {
    id: artistId,
    name: artistName,
    art: artForId(`artist:${artistId}`),
    bio: '',
    listeners: '',
    tags: ['YouTube'],
    source: 'youtube',
    sourceId: artistId,
    sourceUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(artistName)}`,
  };
  registerBundle({
    tracks: [{ ...track, artistId, artist: artistName }],
    artists: [artist],
    albums: [fallbackYouTubeAlbum()],
  });
  return track;
}

/** Exact YouTube video from the imported playlist (playable via Piped/Invidious streams). */
function buildDirectYouTubeTrack(seed: ImportedTrackSeed, videoId: string): Track {
  const title = (cleanTrackTitle(seed.title) || seed.title).trim() || 'YouTube Track';
  const artistName = seed.artist?.trim() || 'YouTube';
  const artistId = `yt-artist-${importSlugify(artistName)}`;
  return registerFallbackTrack({
    id: `yt-${videoId}`,
    title,
    artistId,
    artist: artistName,
    albumId: FALLBACK_YOUTUBE_ALBUM_ID,
    album: 'YouTube · Viral Edits',
    duration: seed.duration ?? 0,
    trackNo: 1,
    tags: ['YouTube', 'Viral Edits'],
    source: 'youtube',
    sourceId: videoId,
    artwork: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    streams: [],
    sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
    popularity: 0,
  });
}

/**
 * Last-resort placeholder so no seed is ever dropped when every live search is
 * unavailable. Stream resolution retries a YouTube search for this title/artist
 * at playback time.
 */
function buildPendingYouTubeTrack(seed: ImportedTrackSeed): Track {
  const title = (cleanTrackTitle(seed.title) || seed.title).trim() || 'YouTube Track';
  const artistName = seed.artist?.trim() || 'YouTube';
  const artistId = `yt-artist-${importSlugify(artistName)}`;
  const key = `${title.toLowerCase()}|${artistName.toLowerCase()}`;
  return registerFallbackTrack({
    id: `yt-pending-${hashImportKey(key)}`,
    title,
    artistId,
    artist: artistName,
    albumId: FALLBACK_YOUTUBE_ALBUM_ID,
    album: 'YouTube · Viral Edits',
    duration: seed.duration ?? 0,
    trackNo: 1,
    tags: ['YouTube', 'Viral Edits'],
    source: 'youtube',
    sourceId: '',
    streams: [],
    sourceUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${title} ${artistName}`.trim())}`,
    popularity: 0,
  });
}

async function matchOneSeed(seed: ImportedTrackSeed, signal?: AbortSignal): Promise<ImportedMatch> {
  const cleanedTitle = cleanTrackTitle(seed.title) || seed.title;
  const rankingSeed: ImportedTrackSeed =
    cleanedTitle === seed.title ? seed : { ...seed, title: cleanedTitle };
  const query = [cleanedTitle, seed.artist].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();

  if (query) {
    // 1) HD JioSaavn first.
    throwIfAborted(signal);
    const saavn = rankCandidates(rankingSeed, await searchSourceSafely('jiosaavn', query, signal));
    if (saavn && isAcceptableMatch(saavn)) return { seed, track: saavn.track, source: 'jiosaavn' };

    // YouTube-sourced seeds already carry their exact video id — use it
    // directly when no HD catalog match exists (exact song, zero drops).
    if (seed.videoId) {
      return { seed, track: buildDirectYouTubeTrack(seed, seed.videoId), source: 'youtube' };
    }

    // 2) YouTube fallback (also remember the top result even if similarity is low).
    throwIfAborted(signal);
    let youtubeCandidates = await searchSourceSafely('youtube', query, signal);
    if (youtubeCandidates.length === 0 && seed.artist) {
      throwIfAborted(signal);
      youtubeCandidates = await searchSourceSafely('youtube', cleanedTitle, signal);
    }
    const youtube = rankCandidates(rankingSeed, youtubeCandidates);
    if (youtube && isAcceptableMatch(youtube)) return { seed, track: youtube.track, source: 'youtube' };

    // 3) Audius fallback.
    throwIfAborted(signal);
    let audiusCandidates = await searchSourceSafely('audius', query, signal);
    if (audiusCandidates.length === 0 && seed.artist) {
      throwIfAborted(signal);
      audiusCandidates = await searchSourceSafely('audius', cleanedTitle, signal);
    }
    const audius = rankCandidates(rankingSeed, audiusCandidates);
    if (audius && isAcceptableMatch(audius)) return { seed, track: audius.track, source: 'audius' };

    // 4) Never drop a track: use the top YouTube/Piped or Audius result, and
    // only fall back to a searchable placeholder if every live search failed.
    if (youtube) return { seed, track: youtube.track, source: 'youtube' };
    if (audius) return { seed, track: audius.track, source: 'audius' };
    return { seed, track: buildPendingYouTubeTrack(seed), source: 'youtube' };
  }

  if (seed.videoId) return { seed, track: buildDirectYouTubeTrack(seed, seed.videoId), source: 'youtube' };
  return { seed, track: buildPendingYouTubeTrack(seed), source: 'youtube' };
}

function waitForBreather(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise<void>((resolve, reject) => {
    let timer = 0;
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(abortError());
    };
    timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

const MATCH_BATCH_SIZE = 5;
const MATCH_BATCH_BREATHER_MS = 100;

/**
 * Matches every imported seed to a playable catalog track in parallel batches
 * of five with a short breather between batches. Every seed receives a track
 * (HD catalog, exact YouTube video, top YouTube/Audius result, or placeholder),
 * so large playlists never lose songs.
 */
export async function matchImportedTracks(
  seeds: ImportedTrackSeed[],
  onProgress?: ImportProgressHandler,
  signal?: AbortSignal,
): Promise<ImportedMatch[]> {
  const total = seeds.length;
  const matches = new Array<ImportedMatch>(total);
  if (total === 0) return matches;

  let completed = 0;
  let matched = 0;
  const emit = (currentTitle: string) => {
    onProgress?.({ completed, total, matched, currentTitle });
  };
  emit(seeds[0]?.title ?? '');

  for (let start = 0; start < total; start += MATCH_BATCH_SIZE) {
    throwIfAborted(signal);
    const batch = seeds.slice(start, start + MATCH_BATCH_SIZE);
    await Promise.all(
      batch.map(async (seed, offset) => {
        throwIfAborted(signal);
        const index = start + offset;
        let match: ImportedMatch;
        try {
          match = await matchOneSeed(seed, signal);
        } catch (error) {
          if (isAbortError(error) || signal?.aborted) throw error;
          match = {
            seed,
            track: seed.videoId
              ? buildDirectYouTubeTrack(seed, seed.videoId)
              : buildPendingYouTubeTrack(seed),
            source: 'youtube',
          };
        }
        throwIfAborted(signal);
        matches[index] = match;
        completed += 1;
        if (match.track) matched += 1;
        emit(seed.title);
      }),
    );
    if (start + MATCH_BATCH_SIZE < total) {
      await waitForBreather(MATCH_BATCH_BREATHER_MS, signal);
    }
  }
  return matches;
}
