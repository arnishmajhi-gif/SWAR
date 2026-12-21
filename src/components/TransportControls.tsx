import { useApp } from '../store';
import {
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  RepeatIcon,
  RepeatOneIcon,
  ShuffleIcon,
} from './icons';

/**
 * Shuffle, Previous, Play/Pause, Next and Repeat.
 * `bar` is the compact desktop strip; `sheet` is the larger mobile layout.
 */
export function TransportControls({ variant = 'bar' }: { variant?: 'bar' | 'sheet' }) {
  const {
    isPlaying,
    shuffle,
    repeat,
    togglePlay,
    previous,
    next,
    toggleShuffle,
    cycleRepeat,
    currentTrack,
    buffering,
  } = useApp();

  const playLabel = currentTrack
    ? isPlaying
      ? `Pause ${currentTrack.title}`
      : `Play ${currentTrack.title}`
    : 'Play';
  const playTitle = isPlaying ? 'Pause' : 'Play';

  const isSheet = variant === 'sheet';
  const iconBtn = `relative grid shrink-0 place-items-center rounded-full transition-colors duration-150 ${
    isSheet ? 'h-12 w-12' : 'h-9 w-9'
  }`;
  const iconSize = isSheet ? 'h-6 w-6' : 'h-[19px] w-[19px]';

  const repeatLabel =
    repeat === 'off'
      ? 'Repeat: off. Turn on repeat all'
      : repeat === 'all'
        ? 'Repeat: all. Switch to repeat one'
        : 'Repeat: one. Turn repeat off';

  return (
    <div
      role="group"
      aria-label="Playback controls"
      className={`flex items-center ${isSheet ? 'gap-3' : 'gap-1 sm:gap-2'}`}
    >
      <button
        type="button"
        onClick={toggleShuffle}
        aria-label={shuffle ? 'Turn shuffle off' : 'Turn shuffle on'}
        aria-pressed={shuffle}
        title={shuffle ? 'Shuffle on' : 'Shuffle off'}
        className={`${iconBtn} ${shuffle ? 'text-accent-soft' : 'text-muted hover:text-ink'}`}
      >
        <ShuffleIcon className={iconSize} />
        {shuffle ? (
          <span aria-hidden="true" className="absolute bottom-0 h-1 w-1 rounded-full bg-accent-soft" />
        ) : null}
      </button>

      <button
        type="button"
        onClick={previous}
        aria-label="Previous track"
        title="Previous"
        className={`${iconBtn} text-muted hover:text-ink`}
      >
        <PreviousIcon className={iconSize} />
      </button>

      <button
        type="button"
        onClick={togglePlay}
        aria-label={playLabel}
        title={playTitle}
        aria-busy={buffering && isPlaying}
        className={`grid shrink-0 place-items-center rounded-full bg-accent text-night shadow-glow transition-all duration-200 hover:scale-105 hover:bg-accent-soft active:scale-95 ${
          isSheet ? 'h-16 w-16' : 'h-10 w-10'
        }`}
      >
        {isPlaying && buffering ? (
          <span
            aria-hidden="true"
            className={`animate-spin rounded-full border-night/25 border-t-night ${
              isSheet ? 'h-7 w-7 border-[3px]' : 'h-[18px] w-[18px] border-2'
            }`}
          />
        ) : isPlaying ? (
          <PauseIcon className={isSheet ? 'h-7 w-7' : 'h-[18px] w-[18px]'} />
        ) : (
          <PlayIcon
            className={`${isSheet ? 'h-7 w-7' : 'h-[18px] w-[18px]'} translate-x-[1.5px]`}
          />
        )}
      </button>

      <button
        type="button"
        onClick={next}
        aria-label="Next track"
        title="Next"
        className={`${iconBtn} text-muted hover:text-ink`}
      >
        <NextIcon className={iconSize} />
      </button>

      <button
        type="button"
        onClick={cycleRepeat}
        aria-label={repeatLabel}
        title={`Repeat: ${repeat}`}
        className={`${iconBtn} ${repeat !== 'off' ? 'text-accent-soft' : 'text-muted hover:text-ink'}`}
      >
        {repeat === 'one' ? (
          <RepeatOneIcon className={iconSize} />
        ) : (
          <RepeatIcon className={iconSize} />
        )}
        {repeat !== 'off' ? (
          <span aria-hidden="true" className="absolute bottom-0 h-1 w-1 rounded-full bg-accent-soft" />
        ) : null}
      </button>
    </div>
  );
}
