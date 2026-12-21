import type { Track } from '../types';

/**
 * Swar offline downloads engine.
 *
 * Everything is stored in IndexedDB (`swar-offline-db`) as raw Blobs, so the
 * same code path works in desktop/mobile browsers and inside the Android
 * WebView / Capacitor shell without any native plugins. Only cleared,
 * non-copyrighted sources (Internet Archive / LibriVox audiobooks and
 * creator-licensed Audius tracks) are ever accepted here.
 */

export type OfflineSourceType = 'audiobook' | 'audius';

export interface OfflineTrackMetadata {
  id: string;
  title: string;
  artistOrAuthor: string;
  sourceType: OfflineSourceType;
  albumOrBookId: string;
  albumOrBookTitle: string;
  /** Zero-based chapter/track index inside its book or release. */
  chapterIndex: number;
  /** Seconds */
  duration: number;
  /** Audio payload size in bytes. */
  fileSizeBytes: number;
  /** Epoch milliseconds */
  downloadedAt: number;
  /** Remote artwork URL kept as a fallback when no cover blob could be cached. */
  coverUrl?: string;
  /** Total chapters in the audiobook when known at download time. */
  bookTotalChapters?: number;
}

export interface OfflineItem extends OfflineTrackMetadata {
  audioBlob: Blob;
  coverBlob?: Blob;
}

export type OfflineChangeListener = () => void;

export const OFFLINE_DB_NAME = 'swar-offline-db';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';

let dbPromise: Promise<IDBDatabase> | null = null;
const audioUrlCache = new Map<string, string>();
const changeListeners = new Set<OfflineChangeListener>();

interface ActiveDownload {
  promise: Promise<void>;
  listeners: Set<(percent: number) => void>;
  controller: AbortController;
}

const activeDownloads = new Map<string, ActiveDownload>();

/* ----------------------------- eligibility ----------------------------- */

/**
 * Only public-domain Internet Archive / LibriVox audiobooks and
 * creator-licensed Audius tracks may be cached. Commercial streams
 * (JioSaavn, YouTube/Piped/Invidious) and local files are always rejected.
 */
export function isOfflineEligible(track: Track | null | undefined): boolean {
  if (!track || typeof track.id !== 'string' || !track.id) return false;
  return track.source === 'archive' || track.source === 'audius';
}

export function offlineSourceType(track: Track): OfflineSourceType {
  return track.source === 'archive' ? 'audiobook' : 'audius';
}

/* ----------------------------- event bus ----------------------------- */

export function subscribeOfflineChanges(listener: OfflineChangeListener): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

function emitChange(): void {
  for (const listener of changeListeners) {
    try {
      listener();
    } catch {
      /* a broken subscriber must never block a download */
    }
  }
}

/* ----------------------------- IndexedDB ----------------------------- */

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbPromise = null;
      reject(new Error('Offline storage is not available in this browser.'));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(OFFLINE_DB_NAME, DB_VERSION);
    } catch (err) {
      dbPromise = null;
      reject(err instanceof Error ? err : new Error('Could not open offline storage.'));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('by-book', 'albumOrBookId', { unique: false });
        store.createIndex('by-source', 'sourceType', { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Could not open offline storage.'));
    };
    request.onblocked = () => {
      dbPromise = null;
      reject(new Error('Offline storage is busy in another tab. Close it and try again.'));
    };
  });
  return dbPromise;
}

function getAllRaw(): Promise<OfflineItem[]> {
  return openDatabase().then(
    (db) =>
      new Promise<OfflineItem[]>((resolve, reject) => {
        let tx: IDBTransaction;
        try {
          tx = db.transaction(STORE_NAME, 'readonly');
        } catch (err) {
          reject(err);
          return;
        }
        const request = tx.objectStore(STORE_NAME).getAll();
        request.onsuccess = () => {
          const rows = Array.isArray(request.result) ? (request.result as OfflineItem[]) : [];
          resolve(rows);
        };
        request.onerror = () => reject(request.error ?? new Error('Could not read offline downloads.'));
      }),
  );
}

function getRaw(trackId: string): Promise<OfflineItem | null> {
  return openDatabase().then(
    (db) =>
      new Promise<OfflineItem | null>((resolve, reject) => {
        let tx: IDBTransaction;
        try {
          tx = db.transaction(STORE_NAME, 'readonly');
        } catch (err) {
          reject(err);
          return;
        }
        const request = tx.objectStore(STORE_NAME).get(trackId);
        request.onsuccess = () => resolve((request.result as OfflineItem | undefined) ?? null);
        request.onerror = () => reject(request.error ?? new Error('Could not read offline download.'));
      }),
  );
}

function putItem(item: OfflineItem): Promise<void> {
  return openDatabase().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        let tx: IDBTransaction;
        try {
          tx = db.transaction(STORE_NAME, 'readwrite');
        } catch (err) {
          reject(err);
          return;
        }
        tx.objectStore(STORE_NAME).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Could not save this download.'));
        tx.onabort = () => reject(tx.error ?? new Error('Could not save this download.'));
      }),
  );
}

function deleteItems(keys: string[]): Promise<void> {
  if (keys.length === 0) return Promise.resolve();
  return openDatabase().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        let tx: IDBTransaction;
        try {
          tx = db.transaction(STORE_NAME, 'readwrite');
        } catch (err) {
          reject(err);
          return;
        }
        const store = tx.objectStore(STORE_NAME);
        for (const key of keys) store.delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Could not remove this download.'));
        tx.onabort = () => reject(tx.error ?? new Error('Could not remove this download.'));
      }),
  );
}

function clearItems(): Promise<void> {
  return openDatabase().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        let tx: IDBTransaction;
        try {
          tx = db.transaction(STORE_NAME, 'readwrite');
        } catch (err) {
          reject(err);
          return;
        }
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Could not clear offline downloads.'));
        tx.onabort = () => reject(tx.error ?? new Error('Could not clear offline downloads.'));
      }),
  );
}

/* ----------------------------- object URLs ----------------------------- */

function revokeCachedUrl(trackId: string): void {
  const url = audioUrlCache.get(trackId);
  if (!url) return;
  audioUrlCache.delete(trackId);
  try {
    URL.revokeObjectURL(url);
  } catch {
    /* ignore */
  }
}

/* ----------------------------- downloads ----------------------------- */

function abortError(): Error {
  const error = new Error('Download cancelled.');
  error.name = 'AbortError';
  return error;
}

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { name?: string }).name === 'AbortError');
}

function isEligibleStreamUrl(url: unknown): url is string {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

function resolveDownloadUrl(track: Track): string | null {
  const streams = Array.isArray(track.streams) ? track.streams : [];
  const direct = streams.find((stream) => stream && isEligibleStreamUrl(stream.url));
  return direct ? direct.url : null;
}

async function fetchAudioBlob(
  url: string,
  signal: AbortSignal,
  estimateBytes: number,
  onProgress: (percent: number) => void,
): Promise<Blob> {
  let response: Response;
  try {
    response = await fetch(url, {
      signal,
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
    });
  } catch (err) {
    if (isAbortError(err)) throw abortError();
    throw new Error('Could not reach the audio source. Check your connection and try again.');
  }
  if (!response.ok) {
    throw new Error(`The audio source refused this download (HTTP ${response.status}).`);
  }

  const headerLength = Number(response.headers.get('content-length') ?? '');
  const total = Number.isFinite(headerLength) && headerLength > 0 ? headerLength : 0;
  const fallbackTotal = estimateBytes > 0 ? estimateBytes : 0;
  const reader = response.body?.getReader();

  if (!reader) {
    const blob = await response.blob();
    if (blob.size === 0) throw new Error('The downloaded audio file was empty.');
    onProgress(100);
    return blob;
  }

  const chunks: BlobPart[] = [];
  let received = 0;
  let lastPercent = 0;
  onProgress(0);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      chunks.push(new Uint8Array(value));
      received += value.byteLength;
      const denominator = total || fallbackTotal;
      let percent: number;
      if (denominator > 0) {
        // Known size can reach 99%; 100% is reserved for "saved to device".
        percent = Math.min(total ? 99 : 94, Math.floor((received / denominator) * 100));
      } else {
        // Unknown size: ease toward 90% as bytes arrive.
        percent = Math.min(90, Math.floor((1 - 1 / (1 + received / 262144)) * 100));
      }
      if (percent > lastPercent) {
        lastPercent = percent;
        onProgress(percent);
      }
    }
  } catch (err) {
    if (isAbortError(err)) throw abortError();
    throw new Error('The download was interrupted before it finished.');
  }

  if (received === 0) throw new Error('The downloaded audio file was empty.');
  const mime = response.headers.get('content-type') || 'audio/mpeg';
  onProgress(100);
  return new Blob(chunks, { type: mime });
}

async function fetchCoverBlob(url: string | undefined, signal: AbortSignal): Promise<Blob | undefined> {
  if (!url || !/^https?:\/\//i.test(url)) return undefined;
  try {
    const response = await fetch(url, {
      signal,
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
    });
    if (!response.ok) return undefined;
    const type = response.headers.get('content-type') ?? '';
    if (type && !type.startsWith('image/') && !type.includes('octet-stream')) return undefined;
    const blob = await response.blob();
    return blob.size > 0 ? blob : undefined;
  } catch (err) {
    if (isAbortError(err)) throw abortError();
    // Cover caching is best-effort: the remote URL stays as a fallback.
    return undefined;
  }
}

async function runDownload(
  track: Track,
  signal: AbortSignal,
  emitProgress: (percent: number) => void,
  bookTotalChapters?: number,
): Promise<void> {
  if (!isOfflineEligible(track)) {
    throw new Error('This source is not available for offline download.');
  }
  if (signal.aborted) throw abortError();
  emitProgress(0);

  const url = resolveDownloadUrl(track);
  if (!url) throw new Error('No downloadable audio stream was found for this track.');
  if (signal.aborted) throw abortError();

  // Used only when the server omits Content-Length: estimate ~128 kbps.
  const estimatedBytes = Math.max(0, Number.isFinite(track.duration) ? track.duration : 0) * 16000;
  const audioBlob = await fetchAudioBlob(url, signal, estimatedBytes, emitProgress);
  if (signal.aborted) throw abortError();

  const coverUrl = track.artwork && /^https?:\/\//i.test(track.artwork) ? track.artwork : undefined;
  const coverBlob = await fetchCoverBlob(coverUrl, signal);
  if (signal.aborted) throw abortError();

  const sourceType = offlineSourceType(track);
  const now = Date.now();
  const item: OfflineItem = {
    id: track.id,
    title: track.title,
    artistOrAuthor:
      track.artist || (sourceType === 'audiobook' ? 'LibriVox' : 'Audius Artist'),
    sourceType,
    albumOrBookId:
      track.albumId || (sourceType === 'audiobook' ? track.id : `audius-album-${track.id}`),
    albumOrBookTitle: track.album || track.title,
    chapterIndex: Number.isFinite(track.trackNo) ? Math.max(0, track.trackNo - 1) : 0,
    duration: Number.isFinite(track.duration) ? track.duration : 0,
    fileSizeBytes: audioBlob.size,
    downloadedAt: now,
    audioBlob,
    coverBlob,
    coverUrl,
    bookTotalChapters:
      Number.isFinite(bookTotalChapters) && (bookTotalChapters ?? 0) > 0
        ? Math.floor(bookTotalChapters as number)
        : undefined,
  };

  try {
    await putItem(item);
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    if (name === 'QuotaExceededError') {
      throw new Error(
        'Not enough storage space on this device. Remove some downloads and try again.',
      );
    }
    throw err instanceof Error ? err : new Error('Could not save this download.');
  }

  revokeCachedUrl(track.id);
  emitProgress(100);
  emitChange();

  // Best-effort: ask the browser not to evict our offline library under pressure.
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      void navigator.storage.persist().catch(() => undefined);
    }
  } catch {
    /* ignore */
  }
}

/**
 * Downloads a single audiobook chapter or Audius track (audio + cover) into
 * IndexedDB. Progress is reported as an integer 0–100. Pass an AbortSignal to
 * cancel, or call `cancelTrackDownload(trackId)`.
 */
export function downloadTrackOffline(
  track: Track,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
  bookTotalChapters?: number,
): Promise<void> {
  if (!isOfflineEligible(track)) {
    return Promise.reject(new Error('This source is not available for offline download.'));
  }
  const existing = activeDownloads.get(track.id);
  if (existing) {
    if (onProgress) existing.listeners.add(onProgress);
    return existing.promise;
  }

  const controller = new AbortController();
  const listeners = new Set<(percent: number) => void>();
  if (onProgress) listeners.add(onProgress);

  const abortFromCaller = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', abortFromCaller, { once: true });
  }

  const promise = runDownload(
    track,
    controller.signal,
    (percent) => {
      for (const listener of listeners) {
        try {
          listener(percent);
        } catch {
          /* ignore subscriber errors */
        }
      }
    },
    bookTotalChapters,
  ).finally(() => {
    activeDownloads.delete(track.id);
    signal?.removeEventListener('abort', abortFromCaller);
  });

  activeDownloads.set(track.id, { promise, listeners, controller });
  return promise;
}

/** Cancels an in-flight download for a track, if one is running. */
export function cancelTrackDownload(trackId: string): void {
  activeDownloads.get(trackId)?.controller.abort();
}

/* ----------------------------- public helpers ----------------------------- */

/**
 * Returns a playable `blob:` URL for a downloaded track/chapter, or `null` if
 * it is not saved on this device. Works with zero network access.
 */
export async function getOfflineAudioUrl(trackId: string): Promise<string | null> {
  if (!trackId) return null;
  const cached = audioUrlCache.get(trackId);
  if (cached) return cached;
  try {
    const item = await getRaw(trackId);
    if (!item || !item.audioBlob) return null;
    // Another caller may have created the URL while we were reading IndexedDB.
    const raced = audioUrlCache.get(trackId);
    if (raced) return raced;
    const url = URL.createObjectURL(item.audioBlob);
    audioUrlCache.set(trackId, url);
    return url;
  } catch {
    return null;
  }
}

export async function getOfflineItem(trackId: string): Promise<OfflineItem | null> {
  try {
    return await getRaw(trackId);
  } catch {
    return null;
  }
}

export async function isTrackDownloaded(trackId: string): Promise<boolean> {
  if (!trackId) return false;
  try {
    const item = await getRaw(trackId);
    return Boolean(item && item.audioBlob);
  } catch {
    return false;
  }
}

export async function getAllOfflineItems(): Promise<OfflineItem[]> {
  try {
    const items = await getAllRaw();
    return items.filter((item) => item && typeof item.id === 'string' && Boolean(item.audioBlob));
  } catch {
    return [];
  }
}

/** Total bytes used by audio + cached cover art. */
export async function getStorageUsageBytes(): Promise<number> {
  const items = await getAllOfflineItems();
  return items.reduce(
    (sum, item) => sum + (item.fileSizeBytes || 0) + (item.coverBlob?.size ?? 0),
    0,
  );
}

export async function removeOfflineTrack(trackId: string): Promise<void> {
  await deleteItems([trackId]);
  revokeCachedUrl(trackId);
  emitChange();
}

export async function removeOfflineBook(bookId: string): Promise<void> {
  const items = await getAllOfflineItems();
  const keys = items
    .filter((item) => item.sourceType === 'audiobook' && item.albumOrBookId === bookId)
    .map((item) => item.id);
  if (keys.length === 0) return;
  await deleteItems(keys);
  for (const key of keys) revokeCachedUrl(key);
  emitChange();
}

export async function clearAllOfflineDownloads(): Promise<void> {
  await clearItems();
  for (const key of Array.from(audioUrlCache.keys())) revokeCachedUrl(key);
  emitChange();
}
