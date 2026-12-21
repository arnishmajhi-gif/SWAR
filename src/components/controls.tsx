import { useState } from 'react';
import { useApp } from '../store';
import { HeartIcon, PlayIcon } from './icons';

/** Animated equalizer used on the currently playing row. */
export function EqBars({
  playing,
  className = '',
}: {
  playing: boolean;
  className?: string;
}) {
  const heights = [9, 15, 11, 7];
  return (
    <span className={`inline-flex h-4 items-end gap-[2px] ${className}`} aria-hidden="true">
      {heights.map((h, i) => (
        <span
          key={i}
          className={`w-[3px] origin-bottom rounded-full bg-current ${playing ? 'eq-bar' : ''}`}
          style={{
            height: `${h}px`,
            animationDelay: `${i * 0.13}s`,
            animationDuration: `${0.78 + (i % 2) * 0.22}s`,
            transform: playing ? undefined : 'scaleY(0.45)',
          }}
        />
      ))}
    </span>
  );
}

/** Heart toggle that stays in sync with Liked Songs everywhere it appears. */
export function HeartButton({
  trackId,
  size = 'md',
  className = '',
  labelMode = 'full',
}: {
  trackId: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  labelMode?: 'full' | 'short';
}) {
  const { isLiked, toggleLike } = useApp();
  const liked = isLiked(trackId);
  const [burst, setBurst] = useState(0);
  const iconSize = size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-6 w-6' : 'h-[18px] w-[18px]';
  const buttonSize = size === 'sm' ? 'h-7 w-7' : size === 'lg' ? 'h-10 w-10' : 'h-8 w-8';
  const label = liked
    ? labelMode === 'short'
      ? 'Unlike'
      : 'Remove from Liked Songs'
    : labelMode === 'short'
      ? 'Like'
      : 'Save to Liked Songs';

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={liked}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        setBurst((b) => b + 1);
        toggleLike(trackId);
      }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full transition-colors duration-150 ${
        buttonSize
      } ${
        liked
          ? 'text-accent-soft hover:text-accent-soft/80'
          : 'text-muted hover:text-ink'
      } ${className}`}
    >
      <HeartIcon
        key={burst}
        filled={liked}
        className={`${iconSize} ${liked ? 'heart-pop' : ''}`}
      />
    </button>
  );
}

const overlaySizes = {
  sm: { button: 'h-8 w-8', icon: 'h-3.5 w-3.5' },
  md: { button: 'h-10 w-10', icon: 'h-[18px] w-[18px]' },
  lg: { button: 'h-12 w-12', icon: 'h-5 w-5' },
};

/**
 * Circular Play button used on cards. Hidden until its card is hovered or
 * receives keyboard focus on desktop; always visible on small touch screens.
 */
export function CardPlayButton({
  onClick,
  label,
  size = 'md',
  className = '',
}: {
  onClick: () => void;
  label: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const s = overlaySizes[size];
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={`grid place-items-center rounded-full bg-accent text-night shadow-glow transition-all duration-200 ease-out hover:scale-105 hover:bg-accent-soft active:scale-95 ${s.button} ${className}`}
    >
      <PlayIcon className={`${s.icon} translate-x-[1.5px]`} />
    </button>
  );
}
