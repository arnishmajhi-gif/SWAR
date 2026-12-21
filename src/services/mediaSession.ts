import type { Track } from '../types';

const FALLBACK_ARTWORK = '/swar-logo.png';
const ARTWORK_SIZES = [96, 128, 192, 256, 512] as const;
const DEFAULT_SEEK_OFFSET_SECONDS = 10;

export interface MediaSessionHandlers {
  onPlay?: () => void;
  onPause?: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
  onSeekTo?: (time: number) => void;
  onSeekBackward?: (offset: number) => void;
  onSeekForward?: (offset: number) => void;
}

function getMediaSession(): MediaSession | null {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return null;
  return navigator.mediaSession ?? null;
}

function inferImageType(src: string): string {
  const dataMatch = /^data:(image\/[a-z0-9.+-]+)[;,]/i.exec(src);
  if (dataMatch) return dataMatch[1].toLowerCase();
  const lower = src.toLowerCase();
  if (lower.includes('.webp')) return 'image/webp';
  if (lower.includes('.png')) return 'image/png';
  if (lower.includes('.jpg') || lower.includes('.jpeg')) return 'image/jpeg';
  if (lower.includes('.gif')) return 'image/gif';
  if (lower.includes('.svg')) return 'image/svg+xml';
  if (lower.includes('.avif')) return 'image/avif';
  return 'image/png';
}

function resolveArtworkSource(artwork?: string): { src: string; type: string } {
  const raw = (artwork ?? '').trim() || FALLBACK_ARTWORK;
  // Data URLs are already self-contained and can be very large; keep them as-is.
  if (/^data:image\//i.test(raw)) {
    return { src: raw, type: inferImageType(raw) };
  }
  try {
    const base =
      typeof window !== 'undefined' && window.location ? window.location.href : 'http://localhost/';
    const absolute = new URL(raw, base).href;
    return { src: absolute, type: inferImageType(absolute) };
  } catch {
    return { src: raw, type: inferImageType(raw) };
  }
}

/**
 * Publishes the currently playing song or audiobook chapter to the OS/browser
 * media hub (lock screen, notification shade, media keys, Bluetooth devices).
 */
export function updateMediaSessionMetadata(track: Track | null): void {
  const session = getMediaSession();
  if (!session) return;
  try {
    if (!track) {
      session.metadata = null;
      return;
    }
    if (typeof MediaMetadata === 'undefined') return;
    const artwork = resolveArtworkSource(track.artwork);
    session.metadata = new MediaMetadata({
      title: track.title?.trim() || 'SWAR',
      artist: track.artist?.trim() || 'SWAR',
      album: track.album?.trim() || 'SWAR',
      artwork: ARTWORK_SIZES.map((size) => ({
        src: artwork.src,
        sizes: `${size}x${size}`,
        type: artwork.type,
      })),
    });
  } catch {
    /* Media Session metadata is best-effort and can be restricted by the browser. */
  }
}

/**
 * Registers lock-screen, notification and headset/Bluetooth hardware actions.
 * Every registration is individually guarded so unsupported actions never
 * break the rest of the controls. Returns a cleanup that detaches them all.
 */
export function registerMediaSessionHandlers(handlers: MediaSessionHandlers): () => void {
  const session = getMediaSession();
  if (!session) return () => {};

  const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
    try {
      session.setActionHandler(action, handler);
    } catch {
      /* This action is not supported by the current browser. */
    }
  };

  const wrapSimple = (fn?: () => void): MediaSessionActionHandler | null => {
    if (!fn) return null;
    return () => {
      try {
        fn();
      } catch {
        /* Never let a media key handler crash the audio engine. */
      }
    };
  };

  const wrapSeekTo = (): MediaSessionActionHandler | null => {
    if (!handlers.onSeekTo) return null;
    return (details) => {
      try {
        const seekTime = details.seekTime;
        if (typeof seekTime === 'number' && Number.isFinite(seekTime)) {
          handlers.onSeekTo?.(seekTime);
        }
      } catch {
        /* ignore */
      }
    };
  };

  const wrapSeekBy = (
    fn: ((offset: number) => void) | undefined,
  ): MediaSessionActionHandler | null => {
    if (!fn) return null;
    return (details) => {
      try {
        const requested = details.seekOffset;
        const offset =
          typeof requested === 'number' && Number.isFinite(requested) && requested > 0
            ? requested
            : DEFAULT_SEEK_OFFSET_SECONDS;
        fn(offset);
      } catch {
        /* ignore */
      }
    };
  };

  setHandler('play', wrapSimple(handlers.onPlay));
  setHandler('pause', wrapSimple(handlers.onPause));
  setHandler('previoustrack', wrapSimple(handlers.onPrevious));
  setHandler('nexttrack', wrapSimple(handlers.onNext));
  setHandler('seekto', wrapSeekTo());
  setHandler('seekbackward', wrapSeekBy(handlers.onSeekBackward));
  setHandler('seekforward', wrapSeekBy(handlers.onSeekForward));

  return () => {
    setHandler('play', null);
    setHandler('pause', null);
    setHandler('previoustrack', null);
    setHandler('nexttrack', null);
    setHandler('seekto', null);
    setHandler('seekbackward', null);
    setHandler('seekforward', null);
  };
}

/**
 * Keeps the lock-screen play/pause indicator and scrubber bar accurate.
 */
export function updateMediaSessionPlaybackState(
  isPlaying: boolean,
  currentTime: number,
  duration: number,
  playbackRate: number,
): void {
  const session = getMediaSession();
  if (!session) return;
  try {
    session.playbackState = isPlaying ? 'playing' : 'paused';
  } catch {
    /* ignore */
  }
  if (Number.isFinite(duration) && duration > 0) {
    try {
      const safeRate =
        Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
      const rawPosition = Number.isFinite(currentTime) ? currentTime : 0;
      const position = Math.min(Math.max(0, rawPosition), duration);
      session.setPositionState({
        duration,
        playbackRate: safeRate,
        position,
      });
    } catch {
      /* Some browsers reject position state until media is actually loaded. */
    }
  }
}
