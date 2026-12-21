import { useEffect, useRef } from 'react';
import { useApp } from '../store';
import { artForTrack, formatTime, tracksById } from '../data/catalog';
import { CoverArt } from './CoverArt';
import { EqBars } from './controls';
import { MusicNoteIcon, RadioIcon, XIcon } from './icons';

/**
 * Playback queue popover opened from the desktop player bar or the mobile
 * Now Playing sheet. Lists the current track and everything still to come.
 */
export function QueuePanel() {
  const {
    queueOpen,
    closeQueue,
    queue,
    queueIndex,
    isPlaying,
    togglePlay,
    sourceLabel,
    jumpToQueueIndex,
    repeat,
    navigate,
    autoRadio,
    toggleAutoRadio,
    radioLoading,
  } = useApp();
  const closeRef = useRef<HTMLButtonElement>(null);

  // Move focus into the panel when it opens and hand it back when it closes.
  useEffect(() => {
    if (!queueOpen) return undefined;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeQueue();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [queueOpen, closeQueue]);

  if (!queueOpen) return null;

  const current = tracksById[queue[queueIndex]];
  const upcoming = queue
    .map((id, index) => ({ id, index }))
    .filter((item) => item.index > queueIndex && Boolean(tracksById[item.id]));

  return (
    <>
      {/* Mobile scrim: taps outside the panel dismiss it without covering the dock */}
      <div
        aria-hidden="true"
        onClick={closeQueue}
        className="fixed inset-x-0 top-0 bottom-[calc(118px_+_env(safe-area-inset-bottom))] z-40 bg-night/55 md:hidden"
      />

      <section
        id="queue-panel"
        aria-label="Playback queue"
        className="animate-slide-up fixed inset-x-2 bottom-[calc(126px_+_env(safe-area-inset-bottom))] z-50 flex max-h-[min(62dvh,560px)] flex-col overflow-hidden rounded-xl border border-line bg-card shadow-elevated md:inset-x-auto md:bottom-[96px] md:right-2 md:top-[72px] md:max-h-none md:w-[360px] md:animate-fade-in"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line/70 px-4 pb-3 pt-4">
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold tracking-tight text-ink">Queue</h2>
            <p className="mt-0.5 truncate text-xs text-muted">
              Playing from <span className="font-semibold text-ink/90">{sourceLabel}</span>
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={closeQueue}
            aria-label="Close queue"
            title="Close queue"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-hover hover:text-ink"
          >
            <XIcon className="h-[18px] w-[18px]" />
          </button>
        </div>

        <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {/* Now playing */}
          {current ? (
            <>
              <p className="px-2 pb-1 pt-3 text-[10px] font-extrabold uppercase tracking-[0.16em] text-faint">
                Now playing
              </p>
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? `Pause ${current.title}` : `Resume ${current.title}`}
                title={isPlaying ? 'Pause' : 'Play'}
                className="flex w-full items-center gap-3 rounded-lg border border-accent/20 bg-gradient-to-r from-accent/[0.14] via-accent/[0.05] to-transparent p-2 text-left transition-colors duration-150 hover:border-accent/35 hover:from-accent/[0.2]"
              >
                <span className="h-11 w-11 shrink-0 overflow-hidden rounded-md bg-bg shadow-card">
                  <CoverArt art={artForTrack(current, queueIndex)} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold leading-snug text-accent-soft">
                    {current.title}
                  </span>
                  <span className="mt-0.5 block truncate text-xs leading-snug text-muted">
                    {current.artist}
                  </span>
                </span>
                <EqBars playing={isPlaying} className="mr-1.5 text-accent-soft" />
              </button>
            </>
          ) : null}

          {/* Next up */}
          <div className="flex items-center justify-between px-2 pb-1 pt-4">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-faint">
              Next up
            </p>
            {upcoming.length > 0 ? (
              <span className="text-[11px] font-semibold tabular-nums text-faint">
                {upcoming.length} {upcoming.length === 1 ? 'track' : 'tracks'}
              </span>
            ) : null}
          </div>

          {upcoming.length === 0 ? (
            <div className="mx-1 mt-1 flex flex-col items-center rounded-lg border border-dashed border-line px-4 py-7 text-center">
              <span className="grid h-11 w-11 place-items-center rounded-full border border-line bg-bg text-muted">
                <MusicNoteIcon className="h-5 w-5" />
              </span>
              <p className="mt-3 text-sm font-bold text-ink">Nothing queued up</p>
              <p className="mt-1 max-w-[232px] text-xs leading-relaxed text-muted">
                Play a playlist, album or artist and the rest of the track list will line up here.
              </p>
              <button
                type="button"
                onClick={() => {
                  closeQueue();
                  navigate({ type: 'home' });
                }}
                className="mt-4 inline-flex h-9 items-center justify-center rounded-full bg-accent px-4 text-[13px] font-extrabold text-night shadow-glow transition-colors duration-150 hover:bg-accent-soft"
              >
                Browse Home
              </button>
            </div>
          ) : (
            <ul className="flex flex-col">
              {upcoming.map(({ id, index }) => {
                const track = tracksById[id];
                if (!track) return null;
                return (
                  <li key={`${id}-${index}`}>
                    <button
                      type="button"
                      onClick={() => jumpToQueueIndex(index)}
                      aria-label={`Play ${track.title} by ${track.artist}`}
                      className="group flex w-full items-center gap-2.5 rounded-lg p-2 text-left transition-colors duration-150 hover:bg-hover"
                    >
                      <span className="w-4 shrink-0 text-center text-[11px] font-semibold tabular-nums text-faint group-hover:text-muted">
                        {index - queueIndex}
                      </span>
                      <span className="h-10 w-10 shrink-0 overflow-hidden rounded-md bg-bg shadow-card">
                        <CoverArt art={artForTrack(track, index)} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold leading-snug text-ink">
                          {track.title}
                        </span>
                        <span className="mt-0.5 block truncate text-xs leading-snug text-muted">
                          {track.artist}
                        </span>
                      </span>
                      <span className="shrink-0 pr-1 text-xs tabular-nums text-faint">
                        {formatTime(track.duration)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-line/70 px-3 py-2.5">
          <button
            type="button"
            onClick={toggleAutoRadio}
            aria-pressed={autoRadio}
            title={autoRadio ? 'Turn Auto-Play Similar Songs off' : 'Turn Auto-Play Similar Songs on'}
            className={`flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition-colors duration-150 hover:bg-hover ${
              autoRadio ? 'text-accent-soft' : 'text-muted'
            }`}
          >
            <span
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border ${
                autoRadio ? 'border-accent/40 bg-accent/10' : 'border-line bg-bg'
              }`}
            >
              {radioLoading ? (
                <span
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent-soft"
                />
              ) : (
                <RadioIcon className="h-4 w-4" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold leading-snug text-ink">
                Auto-Play Similar Songs
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-muted">
                {radioLoading
                  ? 'Finding similar tracks for the queue…'
                  : autoRadio
                    ? 'Adds similar songs when the queue ends'
                    : 'Off — playback stops when the queue ends'}
              </span>
            </span>
            <span
              aria-hidden="true"
              className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 ${
                autoRadio ? 'bg-accent' : 'bg-line'
              }`}
            >
              <span
                className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-150 ${
                  autoRadio ? 'left-[18px]' : 'left-0.5'
                }`}
              />
            </span>
          </button>
          {repeat !== 'off' ? (
            <p className="px-1.5 pt-2 text-[11px] leading-relaxed text-faint">
              {repeat === 'one'
                ? 'Repeat one is on — the current track loops when it ends.'
                : 'Repeat all is on — when this queue ends, it starts over from the top.'}
            </p>
          ) : null}
        </div>
      </section>
    </>
  );
}
