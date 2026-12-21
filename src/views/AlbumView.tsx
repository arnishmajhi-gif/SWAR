import { useEffect, useState } from 'react';
import { useApp } from '../store';
import { PLAYLISTS, tracksById } from '../data/catalog';
import { getAlbumPage, type AlbumPageData } from '../services/musicApi';
import { DetailHero } from '../components/DetailHero';
import { TrackList } from '../components/TrackList';
import { Shelf } from '../components/Shelf';
import { CollectionCard, PrimaryButton, SecondaryButton } from '../components/cards';
import { MusicNoteIcon, PlayIcon, ShuffleIcon } from '../components/icons';

type AlbumState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'error'; message: string }
  | { status: 'ready'; page: AlbumPageData };

export function AlbumView({ id }: { id: string }) {
  const { navigate, playCollection, playPlaylist } = useApp();
  const [state, setState] = useState<AlbumState>({ status: 'loading' });
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    setState({ status: 'loading' });
    getAlbumPage(id)
      .then((page) => {
        if (!alive) return;
        if (!page) setState({ status: 'missing' });
        else setState({ status: 'ready', page });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setState({
          status: 'error',
          message:
            err instanceof Error && err.message
              ? err.message
              : 'The music source did not answer. Check your connection and try again.',
        });
      });
    return () => {
      alive = false;
    };
  }, [id, reloadNonce]);

  const retry = () => setReloadNonce((n) => n + 1);

  if (state.status === 'loading') {
    return (
      <div className="animate-fade-in px-4 pb-14 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-7 xl:px-10">
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-3 rounded-xl border border-line/70 bg-card/50 px-5 py-6"
        >
          <span
            aria-hidden="true"
            className="h-6 w-6 shrink-0 animate-spin rounded-full border-2 border-line border-t-accent-soft"
          />
          <div className="min-w-0">
            <p className="text-sm font-bold text-ink">Loading album…</p>
            <p className="mt-0.5 text-xs text-muted">
              Fetching the tracklist and artwork live from the source.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (state.status === 'missing') {
    return (
      <div className="animate-fade-in flex flex-col items-center justify-center px-6 py-24 text-center">
        <span className="grid h-16 w-16 place-items-center rounded-full border border-line bg-card text-muted">
          <MusicNoteIcon className="h-7 w-7" />
        </span>
        <h1 className="mt-5 text-2xl font-extrabold tracking-tight text-ink">
          We couldn&apos;t find that album
        </h1>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">
          It may have left the catalog, or the source did not return a release for this id. Head
          back home to keep exploring.
        </p>
        <div className="mt-6">
          <PrimaryButton onClick={() => navigate({ type: 'home' })}>Back to Home</PrimaryButton>
        </div>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="animate-fade-in px-4 pb-14 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-7 xl:px-10">
        <div className="flex flex-col items-center rounded-xl border border-line/70 bg-card/50 px-6 py-12 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full border border-line bg-bg text-muted">
            <MusicNoteIcon className="h-6 w-6" />
          </span>
          <h2 className="mt-4 text-xl font-extrabold tracking-tight text-ink">
            Couldn&apos;t load this album
          </h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">{state.message}</p>
          <button
            type="button"
            onClick={retry}
            className="mt-5 inline-flex h-10 items-center justify-center rounded-full border border-line bg-white/[0.03] px-5 text-sm font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  const { album, tracks: rawTracks } = state.page;
  const tracks = Array.isArray(rawTracks) ? rawTracks.filter(Boolean) : [];
  const albumTags = Array.isArray(album.tags) ? album.tags : [];
  const ids = tracks.map((t) => t.id).filter((trackId): trackId is string => Boolean(trackId));
  const total = tracks.reduce((sum, t) => sum + (Number.isFinite(t.duration) ? t.duration : 0), 0);
  const eyebrow =
    album.id === 'yt-album-youtube'
      ? 'YouTube · Viral Edits'
      : album.id === 'local-album'
        ? 'Local Files'
        : album.source === 'audius'
          ? 'Audius Release'
          : ids.length > 0 && ids.length <= 3
            ? 'Single'
            : 'Album';

  const related = [...PLAYLISTS]
    .filter((p) => p.id !== album.id && p.source !== 'archive' && p.loaded !== false && p.trackIds.length > 0)
    .map((playlist) => ({
      playlist,
      score:
        playlist.tags.filter((tag) => albumTags.includes(tag)).length +
        (playlist.trackIds.some((tid) => tracksById[tid]?.artistId === album.artistId) ? 2 : 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((entry) => entry.playlist);

  const metaParts = [
    album.year > 0 ? String(album.year) : '',
    `${ids.length} ${ids.length === 1 ? 'song' : 'songs'}`,
    total > 0
      ? total >= 3600
        ? `${Math.floor(total / 3600)} hr ${Math.round((total % 3600) / 60)} min`
        : `${Math.round(total / 60)} min`
      : '',
  ].filter(Boolean);

  return (
    <div className="animate-fade-in pb-14">
      <DetailHero
        art={album.art}
        eyebrow={eyebrow}
        title={album.title}
        description={album.description || undefined}
        meta={
          <>
            <button
              type="button"
              onClick={() => navigate({ type: 'artist', id: album.artistId })}
              className="rounded-sm font-bold text-white underline-offset-2 transition-colors hover:underline"
            >
              {album.artist}
            </button>
            {metaParts.length > 0 ? <span> · {metaParts.join(' · ')}</span> : null}
          </>
        }
      >
        {ids.length > 0 ? (
          <>
            <PrimaryButton
              onClick={() => playCollection(ids, { label: album.title })}
              ariaLabel={`Play ${album.title}`}
            >
              <PlayIcon className="h-5 w-5" />
              Play
            </PrimaryButton>
            <SecondaryButton
              onClick={() => playCollection(ids, { label: album.title, shuffle: true })}
              ariaLabel={`Shuffle ${album.title}`}
            >
              <ShuffleIcon className="h-[18px] w-[18px]" />
              Shuffle
            </SecondaryButton>
          </>
        ) : null}
      </DetailHero>

      <div className="px-4 pt-5 sm:px-6 lg:px-8 xl:px-10">
        {ids.length > 0 ? (
          <>
            <p className="mb-2 px-1 text-xs font-medium text-muted">
              {album.year > 0 ? `${album.year} release · ` : ''}
              {album.artist}
              {total > 0 ? ` · ${Math.max(1, Math.round(total / 60))} min` : ''}
            </p>
            <div className="rounded-xl border border-line/70 bg-card/50 p-1.5 sm:p-2">
              <TrackList
                trackIds={ids}
                label={album.title}
                numbering="album"
                ariaLabel={`${album.title} by ${album.artist} tracklist`}
              />
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center rounded-xl border border-dashed border-line bg-card/50 px-6 py-10 text-center">
            <p className="text-sm font-bold text-ink">
              No playable tracks came back for this release right now.
            </p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-muted">
              The source may be rate-limiting requests. Try refreshing in a moment.
            </p>
            <button
              type="button"
              onClick={retry}
              className="mt-4 inline-flex h-9 items-center justify-center rounded-full border border-line px-4 text-[13px] font-bold text-ink transition-colors hover:bg-hover"
            >
              Reload album
            </button>
          </div>
        )}

        {related.length > 0 ? (
          <div className="mt-11">
            <Shelf title="More like this" hint={`Live playlists for ${album.artist} fans`}>
              {related.map((playlist) => (
                <CollectionCard
                  key={playlist.id}
                  title={playlist.title}
                  subtitle={playlist.description || `By ${playlist.creator}`}
                  art={playlist.art}
                  onOpen={() => navigate({ type: 'playlist', id: playlist.id })}
                  onPlay={() => void playPlaylist(playlist.id, { label: playlist.title })}
                  playLabel={`Play ${playlist.title}`}
                />
              ))}
            </Shelf>
          </div>
        ) : null}
      </div>
    </div>
  );
}
