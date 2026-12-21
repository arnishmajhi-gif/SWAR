import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useApp } from '../store';
import { getTracks, playlistsById } from '../data/catalog';
import { getPlaylistDetails, resolveTrackStreams } from '../services/musicApi';
import {
  cancelTrackDownload,
  downloadTrackOffline,
  getAllOfflineItems,
  isOfflineEligible,
  isTrackDownloaded,
  removeOfflineBook,
  removeOfflineTrack,
  subscribeOfflineChanges,
} from '../services/offlineStorage';
import type { Playlist, Track } from '../types';
import { CheckIcon, DownloadIcon } from './icons';

/* ----------------------------- progress ring ----------------------------- */

export function ProgressRing({
  percent,
  className = 'h-4 w-4',
}: {
  percent: number;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const radius = 8;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);
  return (
    <svg viewBox="0 0 20 20" className={className} aria-hidden="true" focusable="false">
      <circle
        cx="10"
        cy="10"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth="2.4"
      />
      <circle
        cx="10"
        cy="10"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform="rotate(-90 10 10)"
        style={{ transition: 'stroke-dashoffset 180ms linear' }}
      />
    </svg>
  );
}

function isAbort(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { name?: string }).name === 'AbortError');
}

/** Makes sure a cleared track has a direct HTTP stream before downloading. */
async function withDownloadStream(track: Track): Promise<Track> {
  const hasHttp = (track.streams ?? []).some(
    (stream) => stream && /^https?:\/\//i.test(stream.url),
  );
  if (hasHttp) return track;
  try {
    const fresh = await resolveTrackStreams(track);
    const httpStreams = fresh.filter((stream) => stream && /^https?:\/\//i.test(stream.url));
    if (httpStreams.length > 0) return { ...track, streams: httpStreams };
  } catch {
    /* fall through to the engine's friendly error */
  }
  return track;
}

/* ----------------------------- per-track button ----------------------------- */

export interface TrackDownloadButtonProps {
  track: Track;
  size?: 'xs' | 'sm' | 'md';
  /** Floating dark circular style for artwork overlays (TrackCard). */
  overlay?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<TrackDownloadButtonProps['size']>, string> = {
  xs: 'h-6 w-6',
  sm: 'h-8 w-8',
  md: 'h-9 w-9',
};

const ICON_CLASSES: Record<NonNullable<TrackDownloadButtonProps['size']>, string> = {
  xs: 'h-3.5 w-3.5',
  sm: 'h-4 w-4',
  md: 'h-[18px] w-[18px]',
};

/**
 * Subtle download control for a single cleared track/chapter.
 * Renders nothing at all for commercial sources (JioSaavn / YouTube / local).
 * `↓` → circular progress ring → sapphire `✓`.
 */
export function TrackDownloadButton({
  track,
  size = 'sm',
  overlay = false,
  className = '',
}: TrackDownloadButtonProps) {
  const { notify } = useApp();
  const eligible = isOfflineEligible(track);
  const [downloaded, setDownloaded] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    if (!eligible) return undefined;
    let alive = true;
    const refresh = () => {
      void isTrackDownloaded(track.id).then((value) => {
        if (alive) setDownloaded(value);
      });
    };
    refresh();
    const unsubscribe = subscribeOfflineChanges(refresh);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [eligible, track.id]);

  if (!eligible) return null;

  const busy = progress !== null;
  const sizeClass = SIZE_CLASSES[size];
  const iconClass = ICON_CLASSES[size];
  const base = `grid shrink-0 place-items-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70 ${sizeClass} ${className}`;

  const tone = overlay
    ? downloaded
      ? 'border border-[#3B82F6]/50 bg-[#3B82F6]/25 text-[#93C5FD] backdrop-blur-sm hover:bg-[#3B82F6]/35'
      : 'border border-white/10 bg-night/70 text-white shadow-card backdrop-blur-sm hover:bg-night'
    : downloaded
      ? 'text-[#60A5FA] hover:bg-[#3B82F6]/15'
      : 'text-muted hover:bg-white/10 hover:text-ink';

  const stop = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
  };

  const start = async () => {
    if (busy || removing) return;
    const controller = new AbortController();
    setProgress(0);
    try {
      const totalChapters =
        track.source === 'archive'
          ? Math.max(0, playlistsById[track.albumId]?.trackIds?.length ?? 0) || undefined
          : undefined;
      const target = await withDownloadStream(track);
      await downloadTrackOffline(
        target,
        (value) => setProgress(value),
        controller.signal,
        totalChapters,
      );
      setDownloaded(true);
      notify(`Saved “${track.title}” for offline listening`);
    } catch (error) {
      if (isAbort(error)) {
        notify('Download cancelled');
      } else {
        notify(
          error instanceof Error && error.message
            ? error.message
            : 'Could not download this track right now',
        );
      }
    } finally {
      setProgress(null);
    }
  };

  const remove = async () => {
    if (removing) return;
    setRemoving(true);
    try {
      await removeOfflineTrack(track.id);
      setDownloaded(false);
      notify(`Removed “${track.title}” from offline downloads`);
    } catch {
      notify('Could not remove this download right now');
    } finally {
      setRemoving(false);
    }
  };

  const onClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (busy) {
      cancelTrackDownload(track.id);
      return;
    }
    if (downloaded) {
      void remove();
      return;
    }
    void start();
  };

  const label = busy
    ? `Cancel download of ${track.title} (${progress ?? 0}%)`
    : downloaded
      ? `Remove offline download for ${track.title}`
      : `Download ${track.title} for offline listening`;

  const title = busy
    ? `Downloading… ${progress ?? 0}% · click to cancel`
    : downloaded
      ? 'Downloaded — click to remove from device'
      : 'Download for offline listening';

  return (
    <button
      type="button"
      onClick={onClick}
      onDoubleClick={stop}
      aria-label={label}
      aria-busy={busy || undefined}
      title={title}
      className={`${base} ${tone}`}
    >
      {busy ? (
        <ProgressRing percent={progress ?? 0} className={iconClass} />
      ) : downloaded ? (
        <CheckIcon className={iconClass} />
      ) : (
        <DownloadIcon className={iconClass} />
      )}
    </button>
  );
}

/* ----------------------------- book button ----------------------------- */

export interface BookDownloadButtonProps {
  book: Playlist;
  /** Already-loaded chapters; when omitted the button loads them on demand. */
  chapters?: Track[];
  /** Small circular overlay button (cards / shelves). */
  compact?: boolean;
  className?: string;
}

/**
 * "Download Book" control for public-domain Internet Archive / LibriVox
 * audiobooks. Downloads every chapter sequentially with live
 * `Downloading 2/8…` progress, then settles into a sapphire `Downloaded ✓` pill.
 */
export function BookDownloadButton({
  book,
  chapters,
  compact = false,
  className = '',
}: BookDownloadButtonProps) {
  const { notify } = useApp();
  const eligible = book.source === 'archive';
  const [savedCount, setSavedCount] = useState(0);
  const [knownTotal, setKnownTotal] = useState<number>(() =>
    Math.max(chapters?.length ?? 0, book.trackIds?.length ?? 0),
  );
  const [phase, setPhase] = useState<'idle' | 'downloading'>('idle');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [percent, setPercent] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  const chapterPropCount = chapters?.length ?? 0;
  const bookTrackCount = book.trackIds?.length ?? 0;

  useEffect(() => {
    if (chapterPropCount > 0) setKnownTotal((prev) => Math.max(prev, chapterPropCount));
  }, [chapterPropCount]);

  useEffect(() => {
    if (bookTrackCount > 0) setKnownTotal((prev) => Math.max(prev, bookTrackCount));
  }, [bookTrackCount]);

  useEffect(() => {
    if (!eligible) return undefined;
    let alive = true;
    const refresh = () => {
      void getAllOfflineItems().then((items) => {
        if (!alive) return;
        const forBook = items.filter(
          (item) => item.sourceType === 'audiobook' && item.albumOrBookId === book.id,
        );
        setSavedCount(forBook.length);
        const storedTotal = forBook.reduce(
          (max, item) => Math.max(max, item.bookTotalChapters ?? 0),
          0,
        );
        if (storedTotal > 0) setKnownTotal((prev) => Math.max(prev, storedTotal));
      });
    };
    refresh();
    const unsubscribe = subscribeOfflineChanges(refresh);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [eligible, book.id]);

  if (!eligible) return null;

  const total = Math.max(knownTotal, savedCount);
  const allDownloaded = total > 0 && savedCount >= total;
  const busy = phase === 'downloading';
  const ringPercent = allDownloaded
    ? 100
    : busy
      ? percent
      : total > 0
        ? Math.round((savedCount / total) * 100)
        : 0;

  const start = async () => {
    if (busy) {
      abortRef.current?.abort();
      return;
    }
    if (allDownloaded) {
      try {
        await removeOfflineBook(book.id);
        setSavedCount(0);
        notify(`Removed “${book.title}” from offline downloads`);
      } catch {
        notify('Could not remove this audiobook right now');
      }
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('downloading');
    setCurrentIndex(0);
    setPercent(0);
    try {
      let list = chapters && chapters.length > 0 ? chapters : getTracks(book.trackIds ?? []);
      if (list.length === 0) {
        const detailed = await getPlaylistDetails(book.id);
        list = getTracks(detailed?.trackIds ?? []);
      }
      const eligibleChapters = list.filter(isOfflineEligible);
      if (eligibleChapters.length === 0) {
        notify('No downloadable chapters were found for this book');
        return;
      }
      const chapterTotal = eligibleChapters.length;
      setKnownTotal((prev) => Math.max(prev, chapterTotal));
      let newlySaved = 0;

      for (let i = 0; i < chapterTotal; i += 1) {
        if (controller.signal.aborted) break;
        setCurrentIndex(i);
        const chapter = eligibleChapters[i];
        if (await isTrackDownloaded(chapter.id)) {
          setPercent(Math.round(((i + 1) / chapterTotal) * 100));
          continue;
        }
        const readyChapter = await withDownloadStream(chapter);
        await downloadTrackOffline(
          readyChapter,
          (chapterPercent) => {
            setPercent(Math.round(((i + chapterPercent / 100) / chapterTotal) * 100));
          },
          controller.signal,
          chapterTotal,
        );
        newlySaved += 1;
        setPercent(Math.round(((i + 1) / chapterTotal) * 100));
      }

      if (controller.signal.aborted) {
        notify('Book download cancelled');
      } else {
        // Avoid a one-frame flicker back to "Download Book" while the change
        // subscription catches up with IndexedDB.
        setSavedCount((prev) => Math.max(prev, chapterTotal));
        notify(
          newlySaved > 0
            ? `Saved “${book.title}” — ${chapterTotal} ${
                chapterTotal === 1 ? 'chapter' : 'chapters'
              } ready offline`
            : `“${book.title}” is already saved offline`,
        );
      }
    } catch (error) {
      if (isAbort(error)) {
        notify('Book download cancelled');
      } else {
        notify(
          error instanceof Error && error.message
            ? error.message
            : 'Could not download this book right now',
        );
      }
    } finally {
      abortRef.current = null;
      setPhase('idle');
      setPercent(0);
      setCurrentIndex(0);
    }
  };

  const stop = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
  };

  if (compact) {
    const title = busy
      ? `Downloading ${total > 0 ? `${Math.min(currentIndex + 1, total)}/${total}` : 'book'}… · click to cancel`
      : allDownloaded
        ? 'Downloaded — click to remove from device'
        : 'Download book for offline listening';
    return (
      <button
        type="button"
        onClick={(event) => {
          stop(event);
          void start();
        }}
        onDoubleClick={stop}
        aria-label={
          busy
            ? `Cancel download of ${book.title}`
            : allDownloaded
              ? `Remove offline download for ${book.title}`
              : `Download ${book.title} for offline listening`
        }
        aria-busy={busy || undefined}
        title={title}
        className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border shadow-card backdrop-blur-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70 ${
          allDownloaded
            ? 'border-[#3B82F6]/50 bg-[#3B82F6]/25 text-[#93C5FD] hover:bg-[#3B82F6]/35'
            : 'border-white/10 bg-night/70 text-white hover:bg-night'
        } ${className}`}
      >
        {busy ? (
          <ProgressRing percent={ringPercent} className="h-4 w-4" />
        ) : allDownloaded ? (
          <CheckIcon className="h-4 w-4" />
        ) : (
          <DownloadIcon className="h-4 w-4" />
        )}
      </button>
    );
  }

  const label = busy
    ? total > 0
      ? `Downloading ${Math.min(currentIndex + 1, total)}/${total}…`
      : 'Preparing download…'
    : allDownloaded
      ? 'Downloaded'
      : 'Download Book';

  return (
    <button
      type="button"
      onClick={(event) => {
        stop(event);
        void start();
      }}
      onDoubleClick={stop}
      aria-label={
        busy
          ? `Cancel download of ${book.title}`
          : allDownloaded
            ? `Remove offline download for ${book.title}`
            : `Download ${book.title} for offline listening`
      }
      aria-busy={busy || undefined}
      title={
        busy
          ? 'Click to cancel this download'
          : allDownloaded
            ? 'Saved on this device — click to remove'
            : 'Save every chapter on this device for offline listening'
      }
      className={`inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-full border px-6 text-[15px] font-bold transition-all duration-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70 ${
        allDownloaded
          ? 'border-[#3B82F6]/60 bg-[#3B82F6] text-white shadow-glow hover:bg-[#2563EB]'
          : busy
            ? 'border-[#3B82F6]/40 bg-[#3B82F6]/10 text-ink'
            : 'border-line bg-white/[0.03] text-ink hover:border-accent-soft/50 hover:bg-hover'
      } ${className}`}
    >
      {busy ? (
        <ProgressRing percent={ringPercent} className="h-[18px] w-[18px] text-[#60A5FA]" />
      ) : allDownloaded ? (
        <CheckIcon className="h-[18px] w-[18px]" />
      ) : (
        <DownloadIcon className="h-[18px] w-[18px]" />
      )}
      {label}
    </button>
  );
}
