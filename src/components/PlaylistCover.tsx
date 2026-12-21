import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  artForTrack,
  getCatalogVersion,
  subscribeCatalog,
  tracksById,
} from '../data/catalog';
import type { Art } from '../types';
import { CoverArt } from './CoverArt';
import { MusicNoteIcon } from './icons';

export interface PlaylistCoverProps {
  /** Playlist base art. "liked" keeps its signature heart artwork. */
  art?: Art | null;
  /** Playlist track ids in running order; the first four feed the collage. */
  trackIds?: string[];
  /** User-uploaded (or explicit) cover image. Always takes priority. */
  customCover?: string | null;
  /** Extra classes applied to the artwork surface (hover zoom, etc.). */
  className?: string;
  /** Accessible label for the artwork when it should be exposed as an image. */
  label?: string;
}

/**
 * Spotify-style playlist artwork:
 * 1. Custom cover image when the user uploaded one.
 * 2. Liked Songs keeps its heart mark.
 * 3. 4+ tracks → 2×2 collage of the first four tracks' artwork.
 * 4. 1–3 tracks → first track's artwork.
 * 5. 0 tracks → midnight gradient with a music note.
 */
export function PlaylistCover({
  art,
  trackIds,
  customCover,
  className = '',
  label,
}: PlaylistCoverProps) {
  // Re-render as tracks/albums stream into the live catalog.
  const catalogVersion = useSyncExternalStore(
    subscribeCatalog,
    getCatalogVersion,
    getCatalogVersion,
  );
  void catalogVersion;

  const [coverFailed, setCoverFailed] = useState(false);
  const coverSrc = typeof customCover === 'string' ? customCover.trim() : '';

  useEffect(() => {
    setCoverFailed(false);
  }, [coverSrc]);

  if (coverSrc && !coverFailed) {
    return (
      <img
        src={coverSrc}
        alt={label ?? ''}
        role={label ? 'img' : undefined}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setCoverFailed(true)}
        className={`block h-full w-full select-none object-cover ${className}`}
      />
    );
  }

  if (art?.kind === 'liked') {
    return <CoverArt art={art} label={label} className={className} />;
  }

  const firstTracks: { id: string; art: Art }[] = [];
  if (Array.isArray(trackIds)) {
    const seen = new Set<string>();
    for (const trackId of trackIds) {
      if (typeof trackId !== 'string' || seen.has(trackId)) continue;
      seen.add(trackId);
      const track = tracksById[trackId];
      if (!track) continue;
      firstTracks.push({ id: track.id, art: artForTrack(track) });
      if (firstTracks.length >= 4) break;
    }
  }

  if (firstTracks.length >= 4) {
    return (
      <div
        role={label ? 'img' : undefined}
        aria-label={label}
        className={`grid h-full w-full grid-cols-2 grid-rows-2 gap-px overflow-hidden bg-white/10 ${className}`}
      >
        {firstTracks.map((item) => (
          <span key={item.id} className="relative block min-h-0 min-w-0 overflow-hidden bg-bg">
            <CoverArt art={item.art} />
          </span>
        ))}
      </div>
    );
  }

  if (firstTracks.length > 0) {
    return <CoverArt art={firstTracks[0].art} label={label} className={className} />;
  }

  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      className={`relative grid h-full w-full place-items-center overflow-hidden bg-[radial-gradient(120%_120%_at_15%_10%,#1E3A8A_0%,#0D1738_46%,#0B0D14_78%),linear-gradient(135deg,#1D4ED8_0%,#3B0764_100%)] ${className}`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -left-1/4 -top-1/4 h-3/4 w-3/4 rounded-full bg-accent/30 blur-2xl"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-1/3 -right-1/4 h-3/4 w-3/4 rounded-full bg-highlight/35 blur-2xl"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-[12%] rounded-full border border-white/10"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-[24%] rounded-full border border-white/[0.07]"
      />
      <MusicNoteIcon className="relative h-[40%] w-[40%] text-white/80 drop-shadow-[0_4px_14px_rgba(59,130,246,0.55)]" />
    </span>
  );
}
