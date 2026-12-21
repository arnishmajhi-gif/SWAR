import type { ReactNode } from 'react';
import type { Art } from '../types';
import { CoverArt, heroGradient } from './CoverArt';

export interface DetailHeroProps {
  art?: Art | null;
  /** Custom artwork renderer. Falls back to `<CoverArt art={art} />` when omitted. */
  cover?: ReactNode;
  round?: boolean;
  eyebrow: string;
  title: string;
  description?: ReactNode;
  meta?: ReactNode;
  /** Action buttons rendered below the title block. */
  children?: ReactNode;
}

/** Shared header for playlist, album and artist detail views. */
export function DetailHero({
  art,
  cover,
  round = false,
  eyebrow,
  title,
  description,
  meta,
  children,
}: DetailHeroProps) {
  return (
    <header
      className="relative overflow-hidden border-b border-line/60 px-4 pb-6 pt-6 sm:px-6 sm:pb-7 sm:pt-8 lg:px-8 xl:px-10"
      style={{ background: heroGradient(art) }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full border border-white/[0.08]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-6 -top-6 h-44 w-44 rounded-full border border-white/[0.06]"
      />
      <div className="relative flex flex-col items-start gap-5 sm:flex-row sm:items-end sm:gap-6">
        <div
          className={`relative aspect-square w-36 shrink-0 overflow-hidden bg-bg shadow-elevated sm:w-44 lg:w-52 ${
            round ? 'rounded-full' : 'rounded-lg'
          }`}
        >
          {cover ?? <CoverArt art={art} label={`${title} artwork`} />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-white/80 sm:text-xs">
            {eyebrow}
          </p>
          <h1 className="mt-2 break-words text-[30px] font-extrabold leading-[1.04] tracking-[-0.04em] text-white drop-shadow-[0_2px_18px_rgba(2,6,23,0.45)] sm:text-[40px] lg:text-[52px]">
            {title}
          </h1>
          {description ? (
            <div className="mt-3 max-w-2xl text-sm leading-relaxed text-ink/85">{description}</div>
          ) : null}
          {meta ? (
            <div className="mt-2.5 text-[13px] font-semibold text-ink/75">{meta}</div>
          ) : null}
        </div>
      </div>
      {children ? <div className="relative mt-6 flex flex-wrap items-center gap-3">{children}</div> : null}
    </header>
  );
}
