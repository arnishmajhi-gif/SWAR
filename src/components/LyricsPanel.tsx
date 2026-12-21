import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store';
import { artForTrack } from '../data/catalog';
import { fetchLyrics, findActiveLyricIndex, type LyricsResult } from '../services/lyricsApi';
import { CoverArt } from './CoverArt';
import { MicIcon, MusicNoteIcon, SparkleIcon, XIcon } from './icons';

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Live time-synced lyrics drawer. Lines come from LRCLIB (cached locally),
 * highlight against the real audio `currentTime`, auto-scroll smoothly, and
 * seek directly when clicked. Falls back to plain lyrics, an instrumental
 * notice, or a clean unavailable message.
 */
export function LyricsPanel() {
  const {
    lyricsOpen,
    closeLyrics,
    currentTrack,
    queueIndex,
    currentTime,
    duration,
    seek,
    isPlaying,
  } = useApp();
  const [result, setResult] = useState<LyricsResult | null>(null);
  const [state, setState] = useState<LoadState>('idle');
  const closeRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const didInitialScrollRef = useRef(false);

  const trackId = currentTrack?.id ?? null;
  const trackTitle = currentTrack?.title ?? '';
  const trackArtist = currentTrack?.artist ?? '';

  // Escape closes; focus moves into the drawer and returns when it closes.
  useEffect(() => {
    if (!lyricsOpen) return undefined;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeLyrics();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [lyricsOpen, closeLyrics]);

  // Fetch lyrics whenever the open drawer's track changes.
  useEffect(() => {
    if (!lyricsOpen || !currentTrack || !trackId) {
      setState('idle');
      return undefined;
    }
    let cancelled = false;
    setState('loading');
    setResult(null);
    didInitialScrollRef.current = false;
    const queryDuration =
      duration > 0 ? duration : Math.max(0, Number(currentTrack.duration) || 0);
    fetchLyrics(currentTrack, queryDuration)
      .then((lyrics) => {
        if (cancelled) return;
        setResult(lyrics);
        setState('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setState('error');
      });
    return () => {
      cancelled = true;
    };
    // Intentionally keyed on track identity + open state; duration arrives
    // asynchronously after metadata and should not refetch mid-song.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lyricsOpen, trackId]);

  const lines = result?.lines ?? [];
  const hasSynced = lines.length > 0;
  const activeIndex = useMemo(
    () => (hasSynced ? findActiveLyricIndex(lines, currentTime) : -1),
    [hasSynced, lines, currentTime],
  );

  // Smoothly keep the active line centred in the drawer.
  useEffect(() => {
    if (!lyricsOpen || !hasSynced) return;
    const container = listRef.current;
    const node = activeLineRef.current;
    if (!container || !node) return;
    const target = Math.max(
      0,
      node.offsetTop - container.clientHeight / 2 + node.clientHeight / 2,
    );
    const behavior: ScrollBehavior = didInitialScrollRef.current ? 'smooth' : 'auto';
    didInitialScrollRef.current = true;
    container.scrollTo({ top: target, behavior });
  }, [activeIndex, hasSynced, lyricsOpen, result]);

  if (!lyricsOpen) return null;

  const art = currentTrack ? artForTrack(currentTrack, queueIndex) : null;
  const showInstrumental = state === 'ready' && result?.instrumental;
  const showSynced = state === 'ready' && hasSynced && !showInstrumental;
  const showPlain =
    state === 'ready' && !showSynced && !showInstrumental && Boolean(result?.plainLyrics);
  const showUnavailable =
    state === 'ready' && !showSynced && !showPlain && !showInstrumental;

  return (
    <>
      <div
        aria-hidden="true"
        onClick={closeLyrics}
        className="animate-fade-in fixed inset-0 z-[70] bg-night/65 backdrop-blur-[2px]"
      />

      <aside
        id="lyrics-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Live synced lyrics"
        className="animate-slide-left fixed inset-y-0 right-0 z-[75] flex w-full max-w-[440px] flex-col overflow-hidden border-l border-line bg-card shadow-elevated"
      >
        {/* Ambient midnight glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[radial-gradient(90%_100%_at_75%_0%,rgba(124,58,237,0.2),rgba(59,130,246,0.08)_48%,transparent_80%)]"
        />

        {/* Header */}
        <header className="relative flex items-start gap-3 border-b border-line/70 px-4 pb-3.5 pt-4">
          <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-accent/35 bg-accent/10 text-accent-soft">
            <MicIcon className="h-[19px] w-[19px]" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-faint">
              {showSynced ? 'Live synced lyrics' : 'Lyrics'}
            </p>
            <h2 className="mt-0.5 truncate text-[17px] font-extrabold leading-tight tracking-tight text-ink">
              {currentTrack ? trackTitle : 'Nothing playing'}
            </h2>
            {currentTrack ? (
              <p className="mt-0.5 truncate text-xs font-semibold text-muted">{trackArtist}</p>
            ) : (
              <p className="mt-0.5 truncate text-xs text-muted">
                Play a track to load timed lyrics
              </p>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={closeLyrics}
            aria-label="Close lyrics"
            title="Close lyrics"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-hover hover:text-ink"
          >
            <XIcon className="h-[19px] w-[19px]" />
          </button>
        </header>

        {/* Track strip */}
        {currentTrack && art ? (
          <div className="relative flex items-center gap-3 border-b border-line/60 px-4 py-3">
            <span className="h-11 w-11 shrink-0 overflow-hidden rounded-md bg-bg shadow-card">
              <CoverArt art={art} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-bold text-ink/90">{currentTrack.album}</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-faint">
                {isPlaying ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="inline-flex h-3 items-end gap-[2px] text-accent-soft"
                    >
                      <span className="eq-bar h-2 w-[2px] rounded-full bg-current" />
                      <span
                        className="eq-bar h-3 w-[2px] rounded-full bg-current"
                        style={{ animationDelay: '0.16s' }}
                      />
                      <span
                        className="eq-bar h-2.5 w-[2px] rounded-full bg-current"
                        style={{ animationDelay: '0.3s' }}
                      />
                    </span>
                    Following playback
                  </>
                ) : (
                  'Paused'
                )}
                {showSynced ? <span aria-hidden="true">·</span> : null}
                {showSynced ? <span>Tap a line to seek</span> : null}
              </p>
            </div>
            {showSynced ? (
              <span className="shrink-0 rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent-soft">
                Synced
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Body */}
        <div
          ref={listRef}
          className="scroll-area relative min-h-0 flex-1 overflow-y-auto px-5 py-5"
        >
          {!currentTrack ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full border border-line bg-bg text-muted">
                <MusicNoteIcon className="h-6 w-6" />
              </span>
              <p className="mt-4 text-base font-extrabold text-ink">No track playing</p>
              <p className="mt-1.5 max-w-[250px] text-[13px] leading-relaxed text-muted">
                Start a song and its time-synced lyrics will appear here, line by line.
              </p>
            </div>
          ) : state === 'loading' || state === 'idle' ? (
            <div aria-live="polite" aria-busy="true" className="space-y-4 py-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-muted">
                <span
                  aria-hidden="true"
                  className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-line border-t-accent-soft"
                />
                Searching LRCLIB for timed lyrics…
              </div>
              {[86, 64, 78, 52, 90, 70, 60, 82].map((width, index) => (
                <div
                  key={index}
                  className="h-4 animate-pulse rounded-full bg-hover"
                  style={{ width: `${width}%`, animationDelay: `${index * 0.08}s` }}
                />
              ))}
            </div>
          ) : state === 'error' ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full border border-line bg-bg text-accent-soft">
                <MicIcon className="h-6 w-6" />
              </span>
              <p className="mt-4 text-base font-extrabold text-ink">Lyrics couldn't load</p>
              <p className="mt-1.5 max-w-[260px] text-[13px] leading-relaxed text-muted">
                The lyrics service didn't respond. Playback keeps going — try reopening lyrics in a
                moment.
              </p>
            </div>
          ) : showInstrumental ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full border border-line bg-bg text-highlight-soft">
                <SparkleIcon className="h-6 w-6" />
              </span>
              <p className="mt-4 text-base font-extrabold text-ink">Instrumental track</p>
              <p className="mt-1.5 max-w-[260px] text-[13px] leading-relaxed text-muted">
                “{result?.trackName ?? trackTitle}” has no vocals, so there are no lyrics to show.
                Sit back and enjoy the music.
              </p>
            </div>
          ) : showUnavailable ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full border border-line bg-bg text-muted">
                <MicIcon className="h-6 w-6" />
              </span>
              <p className="mt-4 text-base font-extrabold text-ink">Lyrics not available</p>
              <p className="mt-1.5 max-w-[270px] text-[13px] leading-relaxed text-muted">
                LRCLIB doesn't have lyrics for “{trackTitle}”. Everything else keeps playing as
                usual.
              </p>
            </div>
          ) : showSynced ? (
            <div className="relative pb-16 pt-10">
              {lines.map((line, index) => {
                const active = index === activeIndex;
                const past = activeIndex >= 0 && index < activeIndex;
                return (
                  <button
                    key={`${line.time}-${index}`}
                    ref={
                      active
                        ? (node) => {
                            activeLineRef.current = node;
                          }
                        : undefined
                    }
                    type="button"
                    onClick={() => seek(line.time)}
                    aria-current={active ? 'true' : undefined}
                    title={`Jump to ${formatClock(line.time)}`}
                    className={`group relative block w-full rounded-lg px-3 py-2 text-left transition-all duration-300 ${
                      active
                        ? 'scale-[1.01] text-[22px] font-extrabold leading-snug tracking-[-0.015em] text-ink'
                        : past
                          ? 'text-[17px] font-bold leading-snug text-muted/45 hover:text-ink/90'
                          : 'text-[17px] font-bold leading-snug text-muted/70 hover:text-ink/90'
                    }`}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-2.5 left-0 top-2.5 w-[3px] rounded-full bg-accent shadow-[0_0_14px_rgba(59,130,246,0.8)]"
                      />
                    ) : null}
                    <span className="mb-0.5 flex items-center gap-2">
                      <span
                        className={`text-[10px] font-bold tabular-nums tracking-wide transition-colors ${
                          active ? 'text-accent-soft' : 'text-faint/50 group-hover:text-faint'
                        }`}
                      >
                        {formatClock(line.time)}
                      </span>
                      {active ? (
                        <span className="h-1 w-1 rounded-full bg-highlight-soft" aria-hidden="true" />
                      ) : null}
                    </span>
                    <span className={active ? 'text-gradient' : undefined}>{line.text}</span>
                  </button>
                );
              })}
            </div>
          ) : showPlain ? (
            <div className="pb-10 pt-2">
              <p className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-line bg-bg/60 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-faint">
                Plain lyrics · not timed
              </p>
              <div className="whitespace-pre-line text-[16px] font-semibold leading-[1.9] text-ink/85">
                {result?.plainLyrics}
              </div>
            </div>
          ) : null}
        </div>

        <footer className="relative flex items-center justify-between gap-3 border-t border-line/70 px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">
          <span>Lyrics via LRCLIB</span>
          <span className="normal-case tracking-normal text-faint/80">
            {showSynced ? 'Auto-scroll on' : 'Midnight Villain'}
          </span>
        </footer>
      </aside>
    </>
  );
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
