import { useApp } from '../store';
import { albumsById, formatTime, getTracks } from '../data/catalog';
import { CoverArt } from './CoverArt';
import { EqBars, HeartButton } from './controls';
import { ClockIcon, PlayIcon, PauseIcon, XIcon } from './icons';
import { TrackDownloadButton } from './DownloadControls';

export interface TrackListProps {
  trackIds: string[];
  /** Label shown as "Playing from …" and used as the playback context. */
  label: string;
  numbering?: 'sequence' | 'album';
  onRemove?: (trackId: string) => void;
  /** Optional caption announced to screen readers before the table. */
  ariaLabel: string;
}

export function TrackList({
  trackIds,
  label,
  numbering = 'sequence',
  onRemove,
  ariaLabel,
}: TrackListProps) {
  const {
    queue,
    queueIndex,
    isPlaying,
    togglePlay,
    playTrackInList,
    navigate,
  } = useApp();

  const tracks = getTracks(trackIds);
  if (tracks.length === 0) return null;

  const currentTrackId = queue[queueIndex];

  const gridClass = onRemove
    ? 'grid-cols-[28px_minmax(0,1fr)_44px_32px_32px] lg:grid-cols-[32px_minmax(100px,3fr)_minmax(70px,1.9fr)_minmax(70px,2fr)_52px_32px_32px]'
    : 'grid-cols-[28px_minmax(0,1fr)_48px_36px] lg:grid-cols-[32px_minmax(120px,3.2fr)_minmax(80px,2fr)_minmax(80px,2fr)_56px_36px]';

  const handlePlay = (trackId: string) => {
    if (currentTrackId === trackId) {
      togglePlay();
    } else {
      playTrackInList(trackIds, trackId, label);
    }
  };

  return (
    <div role="table" aria-label={ariaLabel} className="text-left">
      <div
        role="row"
        className={`mb-1 hidden items-center gap-2 border-b border-line/70 px-2 pb-2 text-xs font-semibold text-muted sm:grid sm:gap-3 lg:px-3 ${gridClass}`}
      >
        <div role="columnheader" className="text-center">
          #
        </div>
        <div role="columnheader">Title</div>
        <div role="columnheader" className="hidden lg:block">
          Artist
        </div>
        <div role="columnheader" className="hidden lg:block">
          Album
        </div>
        <div role="columnheader" className="flex justify-end">
          <span className="sr-only">Duration</span>
          <ClockIcon className="h-4 w-4" />
        </div>
        <div role="columnheader" className="text-center">
          <span className="sr-only">Like</span>
        </div>
        {onRemove ? (
          <div role="columnheader" className="text-center">
            <span className="sr-only">Remove</span>
          </div>
        ) : null}
      </div>

      <div role="rowgroup" className="flex flex-col">
        {tracks.map((track, index) => {
          const isCurrent = currentTrackId === track.id;
          const album = albumsById[track.albumId];
          const art = album?.art ?? { kind: 'prism' as const, palette: index % 8 };
          const displayNo = numbering === 'album' ? track.trackNo : index + 1;

          return (
            <div
              key={`${track.id}-${index}`}
              role="row"
              onClick={(event) => {
                const target = event.target as HTMLElement;
                // Inner links/buttons (title, artist, album, heart, download,
                // remove) own their tap; everything else on the row plays.
                if (target.closest('button, a, input, [role="button"]')) return;
                handlePlay(track.id);
              }}
              className={`track-row grid touch-manipulation items-center gap-2 rounded-md px-2 py-1.5 transition-colors duration-150 sm:gap-3 lg:px-3 ${gridClass} ${
                isCurrent ? 'bg-white/[0.045]' : 'hover:bg-white/[0.055]'
              }`}
            >
              {/* Number / play toggle */}
              <div
                role="cell"
                className="flex h-10 items-center justify-center text-[13px] tabular-nums text-muted"
              >
                {isCurrent && isPlaying ? (
                  <>
                    <span className="track-row-number">
                      <EqBars playing className="text-accent-soft" />
                    </span>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handlePlay(track.id);
                      }}
                      aria-label={`Pause ${track.title}`}
                      title="Pause"
                      className="track-row-play hidden h-8 w-8 place-items-center rounded-full text-ink transition-colors hover:text-accent-soft"
                    >
                      <PauseIcon className="h-4 w-4" />
                    </button>
                  </>
                ) : (
                  <>
                    <span
                      className={`track-row-number ${
                        isCurrent ? 'font-bold text-accent-soft' : ''
                      }`}
                    >
                      {displayNo}
                    </span>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handlePlay(track.id);
                      }}
                      aria-label={
                        isCurrent ? `Resume ${track.title}` : `Play ${track.title} by ${track.artist}`
                      }
                      title={isCurrent ? 'Resume' : 'Play'}
                      className="track-row-play hidden h-8 w-8 place-items-center rounded-full text-ink transition-colors hover:text-accent-soft"
                    >
                      <PlayIcon className="h-4 w-4 translate-x-[1px]" />
                    </button>
                  </>
                )}
              </div>

              {/* Title + mobile subline */}
              <div role="cell" className="flex min-w-0 items-center gap-3">
                <span className="block h-10 w-10 shrink-0 overflow-hidden rounded-md bg-bg shadow-card lg:hidden">
                  <CoverArt art={art} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        navigate({ type: 'album', id: track.albumId });
                      }}
                      title={`${track.title} — ${track.album}`}
                      className={`block min-w-0 max-w-full truncate text-left text-sm font-semibold leading-snug transition-colors hover:underline ${
                        isCurrent ? 'text-accent-soft' : 'text-ink'
                      }`}
                    >
                      {track.title}
                    </button>
                    <TrackDownloadButton track={track} size="xs" className="-my-1" />
                  </span>
                  <span className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-muted lg:hidden">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        navigate({ type: 'artist', id: track.artistId });
                      }}
                      className="truncate text-left transition-colors hover:text-ink hover:underline"
                    >
                      {track.artist}
                    </button>
                    <span aria-hidden="true" className="shrink-0 text-faint">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        navigate({ type: 'album', id: track.albumId });
                      }}
                      className="truncate text-left transition-colors hover:text-ink hover:underline"
                    >
                      {track.album}
                    </button>
                  </span>
                </span>
              </div>

              {/* Artist (desktop) */}
              <div role="cell" className="hidden min-w-0 lg:block">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    navigate({ type: 'artist', id: track.artistId });
                  }}
                  className="block max-w-full truncate text-left text-[13px] text-muted transition-colors hover:text-ink hover:underline"
                >
                  {track.artist}
                </button>
              </div>

              {/* Album (desktop) */}
              <div role="cell" className="hidden min-w-0 lg:block">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    navigate({ type: 'album', id: track.albumId });
                  }}
                  className="block max-w-full truncate text-left text-[13px] text-muted transition-colors hover:text-ink hover:underline"
                >
                  {track.album}
                </button>
              </div>

              {/* Duration */}
              <div role="cell" className="text-right text-[13px] tabular-nums text-muted">
                {track.duration > 0 ? formatTime(track.duration) : '—'}
              </div>

              {/* Like */}
              <div role="cell" className="flex justify-center">
                <HeartButton trackId={track.id} size="sm" />
              </div>

              {/* Remove (custom playlists) */}
              {onRemove ? (
                <div role="cell" className="flex justify-center">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onRemove(track.id);
                    }}
                    aria-label={`Remove ${track.title} from this playlist`}
                    title="Remove from this playlist"
                    className="grid h-8 w-8 place-items-center rounded-full text-muted transition-colors hover:bg-white/10 hover:text-ink"
                  >
                    <XIcon className="h-4 w-4" />
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
