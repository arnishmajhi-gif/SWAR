import { useEffect, useState } from 'react';
import { useApp } from '../store';
import { getArtistPage, type ArtistPageData } from '../services/musicApi';
import { DetailHero } from '../components/DetailHero';
import { TrackList } from '../components/TrackList';
import { Shelf } from '../components/Shelf';
import { CollectionCard, PrimaryButton, SecondaryButton } from '../components/cards';
import { HeartIcon, PlayIcon, ShuffleIcon, UserIcon } from '../components/icons';

type PageState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'error'; message: string }
  | { status: 'ready'; page: ArtistPageData };

export function ArtistView({ id }: { id: string }) {
  const { navigate, playCollection, playAlbum, playPlaylist, notify } = useApp();
  const [state, setState] = useState<PageState>({ status: 'loading' });
  const [reloadNonce, setReloadNonce] = useState(0);
  const [following, setFollowing] = useState(false);

  useEffect(() => {
    let alive = true;
    setState({ status: 'loading' });
    getArtistPage(id)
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
            <p className="text-sm font-bold text-ink">Loading artist…</p>
            <p className="mt-0.5 text-xs text-muted">
              Fetching songs, albums and related playlists live.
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
          <UserIcon className="h-7 w-7" />
        </span>
        <h1 className="mt-5 text-2xl font-extrabold tracking-tight text-ink">
          We couldn&apos;t find that artist
        </h1>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">
          They may have stepped out of the catalog, or the source did not return a profile for this
          id. Head back home to keep exploring.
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
            <UserIcon className="h-6 w-6" />
          </span>
          <h2 className="mt-4 text-xl font-extrabold tracking-tight text-ink">
            Couldn&apos;t load this artist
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

  const { artist: rawArtist, tracks: rawTracks, albums: rawAlbums, playlists: rawPlaylists } = state.page;
  const artist = rawArtist;
  const tracks = Array.isArray(rawTracks) ? rawTracks.filter(Boolean) : [];
  const albums = Array.isArray(rawAlbums) ? rawAlbums.filter(Boolean) : [];
  const playlists = Array.isArray(rawPlaylists) ? rawPlaylists.filter(Boolean) : [];
  const artistTags = Array.isArray(artist.tags) ? artist.tags : [];
  const topIds = tracks.map((t) => t.id).filter((trackId): trackId is string => Boolean(trackId));

  const toggleFollow = () => {
    const next = !following;
    setFollowing(next);
    notify(next ? `Following ${artist.name}` : `Unfollowed ${artist.name}`);
  };

  return (
    <div className="animate-fade-in pb-14">
      <DetailHero
        art={artist.art}
        round
        eyebrow={`Artist${artist.source === 'youtube' ? ' · YouTube' : artist.source === 'audius' ? ' · Audius' : ''}`}
        title={artist.name}
        description={
          artist.bio ||
          `Listen to ${artist.name} on SWAR — songs and releases fetched live from the source.`
        }
        meta={`${artist.listeners ? `${artist.listeners} · ` : ''}${topIds.length} ${topIds.length === 1 ? 'track' : 'tracks'} streaming live`}
      >
        {topIds.length > 0 ? (
          <>
            <PrimaryButton
              onClick={() => playCollection(topIds, { label: artist.name })}
              ariaLabel={`Play songs by ${artist.name}`}
            >
              <PlayIcon className="h-5 w-5" />
              Play
            </PrimaryButton>
            <SecondaryButton
              onClick={() => playCollection(topIds, { label: artist.name, shuffle: true })}
              ariaLabel={`Shuffle songs by ${artist.name}`}
            >
              <ShuffleIcon className="h-[18px] w-[18px]" />
              Shuffle
            </SecondaryButton>
          </>
        ) : null}
        <SecondaryButton
          pressed={following}
          onClick={toggleFollow}
          ariaLabel={following ? `Unfollow ${artist.name}` : `Follow ${artist.name}`}
        >
          <HeartIcon filled={following} className="h-[18px] w-[18px]" />
          {following ? 'Following' : 'Follow'}
        </SecondaryButton>
      </DetailHero>

      <div className="px-4 pt-5 sm:px-6 lg:px-8 xl:px-10">
        {artistTags.length > 0 ? (
          <div className="mb-5 flex flex-wrap gap-1.5">
            {artistTags.slice(0, 6).map((tag) => (
              <span
                key={tag}
                className="inline-flex h-7 items-center rounded-full border border-line bg-card px-3 text-[11px] font-bold capitalize text-muted"
              >
                {tag}
              </span>
            ))}
          </div>
        ) : null}

        <section aria-label={`Popular tracks by ${artist.name}`}>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-[21px] font-extrabold tracking-[-0.02em] text-ink sm:text-[24px]">
              Popular
            </h2>
            {topIds.length > 0 ? (
              <span className="text-xs font-semibold text-faint">
                Click any row to play
              </span>
            ) : null}
          </div>
          {topIds.length > 0 ? (
            <div className="rounded-xl border border-line/70 bg-card/50 p-1.5 sm:p-2">
              <TrackList
                trackIds={topIds}
                label={artist.name}
                ariaLabel={`Popular tracks by ${artist.name}`}
              />
            </div>
          ) : (
            <div className="flex flex-col items-center rounded-xl border border-dashed border-line bg-card/50 px-6 py-10 text-center">
              <p className="text-sm font-bold text-ink">
                No playable tracks came back for {artist.name} right now.
              </p>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-muted">
                The source may be rate-limiting requests. Try refreshing in a moment.
              </p>
              <button
                type="button"
                onClick={retry}
                className="mt-4 inline-flex h-9 items-center justify-center rounded-full border border-line px-4 text-[13px] font-bold text-ink transition-colors hover:bg-hover"
              >
                Reload artist
              </button>
            </div>
          )}
        </section>

        {albums.length > 0 ? (
          <div className="mt-11">
            <Shelf
              title="Discography"
              hint={`${albums.length} ${albums.length === 1 ? 'release' : 'releases'}`}
            >
              {albums.map((album) => (
                <CollectionCard
                  key={album.id}
                  title={album.title}
                  subtitle={`${album.year || 'Album'} · ${album.artist}`}
                  art={album.art}
                  onOpen={() => navigate({ type: 'album', id: album.id })}
                  onPlay={() => void playAlbum(album.id, { label: album.title })}
                  playLabel={`Play ${album.title}`}
                />
              ))}
            </Shelf>
          </div>
        ) : null}

        {playlists.length > 0 ? (
          <div className="mt-11">
            <Shelf title={`Featuring ${artist.name}`} hint="Playlists carrying their tracks">
              {playlists.map((playlist) => (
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
