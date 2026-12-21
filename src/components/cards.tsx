import type { ReactNode } from 'react';
import type { Art } from '../types';
import { CoverArt } from './CoverArt';
import { CardPlayButton } from './controls';
import { PlayIcon } from './icons';

export interface CollectionCardProps {
  title: string;
  subtitle: string;
  art: Art;
  /** Optional custom artwork node rendered instead of `<CoverArt art={art} />`. */
  cover?: ReactNode;
  round?: boolean;
  onOpen: () => void;
  onPlay: () => void;
  playLabel?: string;
  /** Stretch to the grid cell instead of the fixed shelf width. */
  fluid?: boolean;
  /** Optional label rendered over the top-left of the artwork (e.g. "SWAR MIX"). */
  badge?: ReactNode;
  /** Optional overlay controls rendered over the top-right of the artwork (e.g. a ••• menu). */
  actions?: ReactNode;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? '' : '';
  return `${first}${last}`.toUpperCase();
}

/**
 * Shelf card (playlist, album or artist). The cover and caption open the
 * detail view; the circular Play button appears on hover or keyboard focus.
 */
export function CollectionCard({
  title,
  subtitle,
  art,
  cover,
  round = false,
  onOpen,
  onPlay,
  playLabel,
  fluid = false,
  badge,
  actions,
}: CollectionCardProps) {
  return (
    <div
      className={`group relative ${
        fluid
          ? 'w-full min-w-0'
          : 'w-[142px] shrink-0 snap-start xs:w-[150px] sm:w-[162px] lg:w-[172px] xl:w-[180px]'
      }`}
    >
      <div className="relative mb-3 aspect-square w-full">
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open ${title}`}
          className={`block h-full w-full overflow-hidden bg-card shadow-card transition-shadow duration-300 group-hover:shadow-elevated ${
            round ? 'rounded-full' : 'rounded-lg'
          }`}
        >
          {cover ?? (
            <CoverArt
              art={art}
              fallbackInitials={round ? initialsOf(title) : undefined}
              className="transition-transform duration-500 ease-out group-hover:scale-[1.045]"
            />
          )}
        </button>
        {badge ? (
          <span className="pointer-events-none absolute left-2 top-2 z-10 max-w-[calc(100%-1rem)]">
            {badge}
          </span>
        ) : null}
        {actions ? (
          <div className="absolute right-2 top-2 z-10">{actions}</div>
        ) : null}
        <CardPlayButton
          onClick={onPlay}
          label={playLabel ?? `Play ${title}`}
          className="absolute bottom-2 right-2 opacity-100 md:translate-y-2 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100 md:group-focus-within:translate-y-0 md:group-focus-within:opacity-100 md:focus-visible:translate-y-0 md:focus-visible:opacity-100"
        />
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="block w-full rounded-sm text-left"
        tabIndex={-1}
      >
        <span className="block truncate text-[15px] font-bold leading-snug text-ink group-hover:underline">
          {title}
        </span>
        <span className="mt-0.5 line-clamp-2 block text-[13px] leading-snug text-muted">
          {subtitle}
        </span>
      </button>
    </div>
  );
}

export interface QuickPillProps {
  title: string;
  art: Art;
  /** Optional custom artwork node rendered instead of `<CoverArt art={art} />`. */
  cover?: ReactNode;
  onOpen: () => void;
  onPlay: () => void;
}

/** Compact quick-access tile used at the top of Home. */
export function QuickPill({ title, art, cover, onOpen, onPlay }: QuickPillProps) {
  return (
    <div className="group relative flex h-14 min-w-0 items-center overflow-hidden rounded-md border border-white/[0.04] bg-white/[0.055] transition-colors duration-200 hover:border-line hover:bg-hover group-focus-within:border-line group-focus-within:bg-hover">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${title}`}
        className="flex h-full min-w-0 flex-1 items-center gap-2 text-left"
      >
        <span className="h-14 w-14 shrink-0 overflow-hidden bg-card">
          {cover ?? <CoverArt art={art} />}
        </span>
        <span className="truncate pr-1 text-[13px] font-bold leading-tight text-ink">
          {title}
        </span>
      </button>
      {/* Play floats in on hover/focus, so the title gets the whole pill width at rest. */}
      <span
        style={{
          background:
            'linear-gradient(to left, var(--color-hover) 0%, var(--color-hover) 56%, transparent 100%)',
        }}
        className="pointer-events-none absolute inset-y-0 right-0 z-10 hidden translate-x-2 items-center pl-9 pr-2.5 opacity-0 transition-all duration-200 group-hover:pointer-events-auto group-hover:translate-x-0 group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-x-0 group-focus-within:opacity-100 md:flex"
      >
        <CardPlayButton onClick={onPlay} label={`Play ${title}`} size="sm" />
      </span>
    </div>
  );
}

/** Pill-shaped primary action (hero Play buttons). */
export function PrimaryButton({
  children,
  onClick,
  className = '',
  ariaLabel,
}: {
  children: ReactNode;
  onClick: () => void;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className={`inline-flex h-12 items-center justify-center gap-2 rounded-full bg-accent px-6 text-[15px] font-extrabold text-night shadow-glow transition-all duration-200 hover:scale-[1.03] hover:bg-accent-soft active:scale-[0.98] ${className}`}
    >
      {children}
    </button>
  );
}

/** Outlined secondary pill action (Shuffle, Add tracks, Follow). */
export function SecondaryButton({
  children,
  onClick,
  className = '',
  ariaLabel,
  pressed,
}: {
  children: ReactNode;
  onClick: () => void;
  className?: string;
  ariaLabel?: string;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={pressed}
      className={`inline-flex h-12 items-center justify-center gap-2 rounded-full border px-6 text-[15px] font-bold transition-all duration-200 active:scale-[0.98] ${
        pressed
          ? 'border-accent-soft/60 bg-accent/15 text-ink'
          : 'border-line bg-white/[0.03] text-ink hover:border-accent-soft/50 hover:bg-hover'
      } ${className}`}
    >
      {children}
    </button>
  );
}

/** Small round play icon used inside captions. */
export function InlinePlay({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return <PlayIcon className={`${className} translate-x-[1px]`} />;
}
