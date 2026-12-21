import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useApp } from '../store';
import { artForId, formatTime, formatTotal, registerTracks } from '../data/catalog';
import {
  clearAllOfflineDownloads,
  getAllOfflineItems,
  getStorageUsageBytes,
  removeOfflineBook,
  removeOfflineTrack,
  subscribeOfflineChanges,
  type OfflineItem,
} from '../services/offlineStorage';
import { useOnlineStatus } from '../hooks/useOffline';
import type { Track } from '../types';
import { CoverArt } from './CoverArt';
import {
  CheckIcon,
  CloudOffIcon,
  DownloadIcon,
  MusicNoteIcon,
  PlayIcon,
  SearchIcon,
  TrashIcon,
  XIcon,
} from './icons';

type OfflineFilter = 'all' | 'audiobooks' | 'audius';

interface BookGroup {
  bookId: string;
  title: string;
  author: string;
  coverItem: OfflineItem;
  chapters: OfflineItem[];
  totalDuration: number;
  sizeBytes: number;
  latestAt: number;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function itemSize(item: OfflineItem): number {
  return (item.fileSizeBytes || 0) + (item.coverBlob?.size ?? 0);
}

function slugifyArtist(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'unknown'
  );
}

/** Rebuilds a catalog Track from offline metadata so playback can use it offline. */
function itemToTrack(item: OfflineItem): Track {
  const isAudiobook = item.sourceType === 'audiobook';
  return {
    id: item.id,
    title: item.title,
    artistId: `offline-artist-${slugifyArtist(item.artistOrAuthor)}`,
    artist: item.artistOrAuthor,
    albumId: item.albumOrBookId,
    album: item.albumOrBookTitle,
    duration: item.duration,
    trackNo: item.chapterIndex + 1,
    tags: isAudiobook
      ? ['Audiobook', 'Internet Archive', 'Offline']
      : ['Audius', 'Offline'],
    source: isAudiobook ? 'archive' : 'audius',
    artwork: item.coverUrl,
  };
}

function groupAudiobooks(items: OfflineItem[]): BookGroup[] {
  const map = new Map<string, OfflineItem[]>();
  for (const item of items) {
    if (item.sourceType !== 'audiobook') continue;
    const key = item.albumOrBookId || item.id;
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  const groups: BookGroup[] = [];
  for (const [bookId, chapters] of map.entries()) {
    chapters.sort(
      (a, b) => a.chapterIndex - b.chapterIndex || a.title.localeCompare(b.title),
    );
    const first = chapters[0];
    groups.push({
      bookId,
      title: first.albumOrBookTitle || first.title,
      author: first.artistOrAuthor,
      coverItem: chapters.find((chapter) => Boolean(chapter.coverBlob)) ?? first,
      chapters,
      totalDuration: chapters.reduce((sum, chapter) => sum + (chapter.duration || 0), 0),
      sizeBytes: chapters.reduce((sum, chapter) => sum + itemSize(chapter), 0),
      latestAt: chapters.reduce((max, chapter) => Math.max(max, chapter.downloadedAt || 0), 0),
    });
  }
  return groups.sort((a, b) => b.latestAt - a.latestAt || a.title.localeCompare(b.title));
}

function OfflineCover({
  src,
  art,
  className = '',
  round = false,
}: {
  src?: string;
  art: ReturnType<typeof artForId>;
  className?: string;
  round?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const showImage = Boolean(src) && !failed;
  return (
    <span
      className={`relative block shrink-0 overflow-hidden bg-bg shadow-card ${
        round ? 'rounded-full' : 'rounded-lg'
      } ${className}`}
    >
      {showImage ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="absolute inset-0">
          <CoverArt art={art} />
        </span>
      )}
    </span>
  );
}

function FilterTab({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`inline-flex h-9 items-center gap-2 rounded-full px-4 text-xs font-extrabold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70 ${
        active
          ? 'bg-accent text-night shadow-glow'
          : 'border border-line bg-card text-muted hover:border-accent-soft/40 hover:bg-hover hover:text-ink'
      }`}
    >
      {label}
      <span
        className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
          active ? 'bg-night/15 text-night' : 'bg-white/[0.06] text-muted'
        }`}
      >
        {count}
      </span>
    </button>
  );
}

function SectionEmpty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line bg-card/40 px-5 py-8 text-center text-sm text-muted">
      {children}
    </div>
  );
}

export function OfflineView() {
  const { navigate, playCollection, notify } = useApp();
  const online = useOnlineStatus();
  const [items, setItems] = useState<OfflineItem[]>([]);
  const [usageBytes, setUsageBytes] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<OfflineFilter>('all');
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [all, bytes] = await Promise.all([getAllOfflineItems(), getStorageUsageBytes()]);
      setItems(all);
      setUsageBytes(bytes);
    } catch {
      setItems([]);
      setUsageBytes(0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const run = () => {
      if (!alive) return;
      void load();
    };
    run();
    const unsubscribe = subscribeOfflineChanges(run);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [load]);

  // Cover blob URLs for the lifetime of the current item list.
  const coverUrls = useMemo(() => {
    const map = new Map<string, string>();
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return map;
    for (const item of items) {
      if (!item.coverBlob) continue;
      try {
        map.set(item.id, URL.createObjectURL(item.coverBlob));
      } catch {
        /* ignore broken cover blobs */
      }
    }
    return map;
  }, [items]);

  useEffect(
    () => () => {
      for (const url of coverUrls.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          /* ignore */
        }
      }
    },
    [coverUrls],
  );

  const bookGroups = useMemo(() => groupAudiobooks(items), [items]);
  const audiobookItems = useMemo(
    () => items.filter((item) => item.sourceType === 'audiobook'),
    [items],
  );
  const audiusItems = useMemo(
    () =>
      items
        .filter((item) => item.sourceType === 'audius')
        .sort((a, b) => (b.downloadedAt || 0) - (a.downloadedAt || 0)),
    [items],
  );

  const coverFor = (item: OfflineItem) => coverUrls.get(item.id) ?? item.coverUrl;

  const playBook = (group: BookGroup) => {
    const ordered = [...group.chapters].sort(
      (a, b) => a.chapterIndex - b.chapterIndex || a.title.localeCompare(b.title),
    );
    const tracks = ordered.map(itemToTrack);
    if (tracks.length === 0) return;
    registerTracks(tracks);
    const ids = tracks.map((track) => track.id);
    playCollection(ids, { startTrackId: ids[0], label: group.title });
  };

  const playAudius = (item: OfflineItem, list: OfflineItem[]) => {
    const tracks = list.map(itemToTrack);
    if (tracks.length === 0) return;
    registerTracks(tracks);
    const ids = tracks.map((track) => track.id);
    playCollection(ids, { startTrackId: item.id, label: 'Offline Downloads' });
  };

  const removeBook = async (bookId: string, title: string) => {
    try {
      await removeOfflineBook(bookId);
      notify(`Removed “${title}” from offline downloads`);
    } catch {
      notify('Could not remove this audiobook right now');
    }
  };

  const removeChapter = async (item: OfflineItem) => {
    try {
      await removeOfflineTrack(item.id);
      notify(`Removed “${item.title}” from offline downloads`);
    } catch {
      notify('Could not remove this chapter right now');
    }
  };

  const removeAudius = async (item: OfflineItem) => {
    try {
      await removeOfflineTrack(item.id);
      notify(`Removed “${item.title}” from offline downloads`);
    } catch {
      notify('Could not remove this track right now');
    }
  };

  const clearAll = async () => {
    if (clearing) return;
    setClearing(true);
    try {
      await clearAllOfflineDownloads();
      setConfirmingClear(false);
      notify('Cleared all offline downloads');
    } catch {
      notify('Could not clear offline downloads right now');
    } finally {
      setClearing(false);
    }
  };

  const storageMeterWidth = usageBytes > 0 ? Math.max(4, Math.min(100, (usageBytes / (500 * 1024 * 1024)) * 100)) : 0;
  const showAudiobooks = filter === 'all' || filter === 'audiobooks';
  const showAudius = filter === 'all' || filter === 'audius';

  return (
    <div className="animate-fade-in px-4 pb-16 pt-5 sm:px-6 lg:px-8 xl:px-10">
      {/* Header + storage meter */}
      <header className="rounded-2xl border border-line bg-gradient-to-br from-card via-card to-[#161a2d] p-5 shadow-card sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-accent-soft">
              Your Library · On this device
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
              <h1 className="text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-ink sm:text-[34px]">
                Offline Downloads
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B82F6]/40 bg-[#3B82F6]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#93C5FD]">
                <CheckIcon className="h-3.5 w-3.5" />
                Offline Ready
              </span>
            </div>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
              Public-domain audiobooks from Internet Archive &amp; LibriVox and creator-licensed
              Audius tracks saved right on this device — no connection needed to listen.
            </p>
          </div>

          {items.length > 0 ? (
            <button
              type="button"
              onClick={() => setConfirmingClear(true)}
              disabled={clearing}
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-line bg-white/[0.03] px-4 text-[13px] font-bold text-ink transition-colors duration-150 hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70 disabled:cursor-wait disabled:opacity-60"
            >
              <TrashIcon className="h-4 w-4" />
              Clear All
            </button>
          ) : null}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2.5 border-t border-line/70 pt-4 text-xs font-semibold text-muted">
          <span className="inline-flex items-center gap-1.5 text-ink">
            <DownloadIcon className="h-4 w-4 text-accent-soft" />
            {items.length} {items.length === 1 ? 'item' : 'items'} downloaded
          </span>
          <span className="inline-flex items-center gap-2">
            <span
              aria-hidden="true"
              className="block h-1.5 w-24 overflow-hidden rounded-full bg-line/70"
            >
              <span
                className="block h-full rounded-full bg-gradient-to-r from-[#3B82F6] to-[#7C3AED] transition-[width] duration-300"
                style={{ width: `${storageMeterWidth}%` }}
              />
            </span>
            <span className="tabular-nums text-ink">{formatBytes(usageBytes)} used</span>
          </span>
          <span className="text-faint">Stored privately in IndexedDB on this device</span>
        </div>

        {confirmingClear ? (
          <div
            role="alertdialog"
            aria-label="Confirm clearing all offline downloads"
            className="animate-fade-in mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3"
          >
            <p className="text-sm font-semibold text-ink">
              Remove all {items.length} offline {items.length === 1 ? 'item' : 'items'} from this
              device? You can download them again anytime.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmingClear(false)}
                disabled={clearing}
                className="inline-flex h-9 items-center rounded-full border border-line bg-bg px-4 text-xs font-bold text-ink transition-colors hover:bg-hover"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void clearAll()}
                disabled={clearing}
                className="inline-flex h-9 items-center rounded-full bg-red-500 px-4 text-xs font-extrabold text-white transition-colors hover:bg-red-400 disabled:cursor-wait disabled:opacity-70"
              >
                {clearing ? 'Clearing…' : 'Yes, Clear All'}
              </button>
            </div>
          </div>
        ) : null}
      </header>

      {!online ? (
        <div
          role="status"
          className="mt-4 flex items-center gap-2.5 rounded-xl border border-[#3B82F6]/35 bg-gradient-to-r from-[#3B82F6]/15 via-[#3B82F6]/[0.08] to-[#7C3AED]/15 px-4 py-3 text-sm font-bold text-ink"
        >
          <CloudOffIcon className="h-5 w-5 shrink-0 text-[#93C5FD]" />
          You&apos;re Offline — Playing from Device
        </div>
      ) : null}

      {loading ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-6 flex items-center gap-3 rounded-xl border border-line/70 bg-card/50 px-5 py-6"
        >
          <span
            aria-hidden="true"
            className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-line border-t-accent-soft"
          />
          <p className="text-sm font-bold text-ink">Opening your offline library…</p>
        </div>
      ) : items.length === 0 ? (
        <div className="mt-6 flex flex-col items-center rounded-2xl border border-dashed border-line bg-card/50 px-6 py-14 text-center">
          <span className="relative grid h-16 w-16 place-items-center rounded-full accent-gradient text-white shadow-glow">
            <DownloadIcon className="h-7 w-7" />
          </span>
          <h2 className="mt-5 text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
            Nothing saved offline yet
          </h2>
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">
            Public-domain audiobooks from Internet Archive &amp; LibriVox and creator-licensed
            Audius tracks can be saved here for offline listening. Tap the download icon on any
            audiobook or Audius track to keep it on this device.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate({ type: 'search' })}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-extrabold text-night shadow-glow transition-colors hover:bg-accent-soft"
            >
              <SearchIcon className="h-[18px] w-[18px]" />
              Find Audiobooks &amp; Audius Music
            </button>
            <button
              type="button"
              onClick={() => navigate({ type: 'home' })}
              className="inline-flex h-11 items-center justify-center rounded-full border border-line bg-white/[0.03] px-5 text-sm font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
            >
              Browse Home
            </button>
          </div>
          <p className="mt-5 max-w-md text-[11px] leading-relaxed text-faint">
            Commercial streams from other sources stay online-only and are never cached on your
            device.
          </p>
        </div>
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Filter offline downloads"
            className="mt-6 flex flex-wrap gap-2"
          >
            <FilterTab
              active={filter === 'all'}
              label="All"
              count={items.length}
              onClick={() => setFilter('all')}
            />
            <FilterTab
              active={filter === 'audiobooks'}
              label="Audiobooks"
              count={audiobookItems.length}
              onClick={() => setFilter('audiobooks')}
            />
            <FilterTab
              active={filter === 'audius'}
              label="Audius Music"
              count={audiusItems.length}
              onClick={() => setFilter('audius')}
            />
          </div>

          <div className="mt-6 flex flex-col gap-9">
            {showAudiobooks ? (
              <section aria-labelledby="offline-audiobooks-heading">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h2
                    id="offline-audiobooks-heading"
                    className="flex items-center gap-2 text-[20px] font-extrabold tracking-[-0.02em] text-ink sm:text-[22px]"
                  >
                    <MusicNoteIcon className="h-5 w-5 text-accent-soft" />
                    Audiobooks
                  </h2>
                  <span className="text-xs font-semibold text-faint">
                    {bookGroups.length} {bookGroups.length === 1 ? 'book' : 'books'} ·{' '}
                    {audiobookItems.length}{' '}
                    {audiobookItems.length === 1 ? 'chapter' : 'chapters'} saved
                  </span>
                </div>

                {bookGroups.length === 0 ? (
                  <SectionEmpty>
                    No audiobooks saved yet. Open any Internet Archive or LibriVox audiobook and
                    tap <span className="font-bold text-ink">Download Book</span> to keep its
                    chapters here.
                  </SectionEmpty>
                ) : (
                  <div className="grid gap-3 lg:grid-cols-2">
                    {bookGroups.map((group) => (
                      <article
                        key={group.bookId}
                        className="flex flex-col gap-3.5 rounded-xl border border-line/80 bg-card p-4 transition-colors duration-150 hover:border-[#3B82F6]/35"
                      >
                        <div className="flex items-start gap-4">
                          <OfflineCover
                            src={coverFor(group.coverItem)}
                            art={artForId(`archive:${group.bookId}`)}
                            className="h-24 w-24 sm:h-28 sm:w-28"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#93C5FD]">
                              Audiobook · Internet Archive
                            </p>
                            <h3 className="mt-1 line-clamp-2 text-base font-extrabold leading-snug text-ink">
                              {group.title}
                            </h3>
                            <p className="mt-0.5 truncate text-xs text-muted">{group.author}</p>
                            <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-muted">
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#3B82F6]/35 bg-[#3B82F6]/10 px-2 py-0.5 text-[#93C5FD]">
                                <CheckIcon className="h-3 w-3" />
                                {group.chapters.length}{' '}
                                {group.chapters.length === 1 ? 'chapter' : 'chapters'} saved
                              </span>
                              {group.totalDuration > 0 ? (
                                <span>{formatTotal(group.totalDuration)}</span>
                              ) : null}
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{formatBytes(group.sizeBytes)}</span>
                            </div>
                          </div>
                        </div>

                        <ul className="flex max-h-36 flex-col gap-0.5 overflow-y-auto rounded-lg border border-line/60 bg-bg/40 p-1.5">
                          {group.chapters.map((chapter) => (
                            <li
                              key={chapter.id}
                              className="flex items-center gap-2 rounded-md px-2 py-1 text-xs"
                            >
                              <span className="w-5 shrink-0 text-right tabular-nums text-faint">
                                {chapter.chapterIndex + 1}
                              </span>
                              <span className="min-w-0 flex-1 truncate text-muted" title={chapter.title}>
                                {chapter.title}
                              </span>
                              <span className="shrink-0 tabular-nums text-faint">
                                {chapter.duration > 0 ? formatTime(chapter.duration) : '—'}
                              </span>
                              <button
                                type="button"
                                onClick={() => void removeChapter(chapter)}
                                aria-label={`Remove chapter ${chapter.title} from offline downloads`}
                                title="Remove this chapter"
                                className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-faint transition-colors hover:bg-white/10 hover:text-ink"
                              >
                                <XIcon className="h-3.5 w-3.5" />
                              </button>
                            </li>
                          ))}
                        </ul>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => playBook(group)}
                            className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-accent px-4 text-[13px] font-extrabold text-night shadow-glow transition-all duration-150 hover:bg-accent-soft active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70"
                          >
                            <PlayIcon className="h-4 w-4 translate-x-[1px]" />
                            Play Offline
                          </button>
                          <button
                            type="button"
                            onClick={() => void removeBook(group.bookId, group.title)}
                            className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-line bg-white/[0.03] px-4 text-[13px] font-bold text-ink transition-colors duration-150 hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70"
                          >
                            <TrashIcon className="h-4 w-4" />
                            Remove
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            ) : null}

            {showAudius ? (
              <section aria-labelledby="offline-audius-heading">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h2
                    id="offline-audius-heading"
                    className="flex items-center gap-2 text-[20px] font-extrabold tracking-[-0.02em] text-ink sm:text-[22px]"
                  >
                    <span className="grid h-5 w-5 place-items-center rounded-full bg-gradient-to-br from-[#3B82F6] to-[#7C3AED] text-[10px] font-black text-white">
                      A
                    </span>
                    Audius Music
                  </h2>
                  <span className="text-xs font-semibold text-faint">
                    {audiusItems.length} {audiusItems.length === 1 ? 'track' : 'tracks'} saved
                  </span>
                </div>

                {audiusItems.length === 0 ? (
                  <SectionEmpty>
                    No Audius tracks saved yet. Search Audius and tap the download icon on any
                    track to keep it here for zero-network playback.
                  </SectionEmpty>
                ) : (
                  <div className="overflow-hidden rounded-xl border border-line/80 bg-card">
                    <ul className="divide-y divide-line/60">
                      {audiusItems.map((item) => (
                        <li
                          key={item.id}
                          className="group flex items-center gap-3 px-3 py-2.5 transition-colors duration-150 hover:bg-white/[0.04] sm:px-4"
                        >
                          <button
                            type="button"
                            onClick={() => playAudius(item, audiusItems)}
                            aria-label={`Play ${item.title} by ${item.artistOrAuthor} offline`}
                            title="Play offline"
                            className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md bg-bg shadow-card"
                          >
                            <OfflineCover
                              src={coverFor(item)}
                              art={artForId(`audius:${item.albumOrBookId}:${item.id}`)}
                              className="h-full w-full"
                            />
                            <span
                              aria-hidden="true"
                              className="absolute inset-0 grid place-items-center bg-black/45 text-ink opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                            >
                              <PlayIcon className="h-4 w-4 translate-x-[1px]" />
                            </span>
                          </button>

                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <p className="truncate text-sm font-bold text-ink">{item.title}</p>
                              <span
                                title="Saved on this device"
                                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#3B82F6]/35 bg-[#3B82F6]/10 px-1.5 py-0.5 text-[10px] font-extrabold text-[#93C5FD]"
                              >
                                <CheckIcon className="h-3 w-3" />
                                Offline
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-xs text-muted">
                              {item.artistOrAuthor}
                              {item.albumOrBookTitle ? ` · ${item.albumOrBookTitle}` : ''}
                            </p>
                          </div>

                          <span className="hidden shrink-0 text-xs tabular-nums text-muted sm:block">
                            {item.duration > 0 ? formatTime(item.duration) : '—'}
                          </span>
                          <span className="hidden w-16 shrink-0 text-right text-[11px] tabular-nums text-faint md:block">
                            {formatBytes(item.fileSizeBytes)}
                          </span>

                          <button
                            type="button"
                            onClick={() => playAudius(item, audiusItems)}
                            aria-label={`Play ${item.title} offline`}
                            title="Play offline"
                            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-night shadow-glow transition-transform duration-150 hover:scale-105 hover:bg-accent-soft active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70"
                          >
                            <PlayIcon className="h-4 w-4 translate-x-[1px]" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void removeAudius(item)}
                            aria-label={`Delete offline download ${item.title}`}
                            title="Delete download"
                            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-red-500/15 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70"
                          >
                            <TrashIcon className="h-[18px] w-[18px]" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            ) : null}
          </div>

          <p className="mt-8 rounded-xl border border-line/60 bg-card/40 px-4 py-3 text-[11px] leading-relaxed text-faint">
            Only public-domain Internet Archive / LibriVox audiobooks and creator-licensed Audius
            tracks can be downloaded. Commercial streams from other sources stay online-only and
            are never cached on this device.
          </p>
        </>
      )}
    </div>
  );
}
