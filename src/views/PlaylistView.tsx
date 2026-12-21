import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { useApp } from '../store';
import {
  PLAYLISTS,
  artForId,
  formatTotal,
  getTracks,
  playlistsById,
  totalDuration,
  tracksById,
} from '../data/catalog';
import { getPlaylistDetails } from '../services/musicApi';
import type { Art } from '../types';
import { DetailHero } from '../components/DetailHero';
import { TrackList } from '../components/TrackList';
import { BookDownloadButton } from '../components/DownloadControls';
import { Shelf } from '../components/Shelf';
import { CollectionCard, PrimaryButton, SecondaryButton } from '../components/cards';
import { PlaylistCover } from '../components/PlaylistCover';
import { PlaylistMenu } from '../components/PlaylistMenu';
import { COVER_IMAGE_ACCEPT, processPlaylistCover } from '../utils/coverImage';
import {
  CheckIcon,
  HeartIcon,
  ImageIcon,
  ListPlusIcon,
  MusicNoteIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  ShuffleIcon,
} from '../components/icons';

const LIKED_ART: Art = { kind: 'liked', palette: 0 };
const LOCAL_ART: Art = artForId('local-album');

function EmptyState({
  icon,
  title,
  message,
  children,
}: {
  icon: ReactNode;
  title: string;
  message: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-line bg-card/50 px-6 py-12 text-center sm:py-14">
      <span className="relative grid h-16 w-16 place-items-center rounded-full accent-gradient text-white shadow-glow">
        {icon}
      </span>
      <h2 className="mt-5 text-xl font-extrabold tracking-tight text-ink sm:text-2xl">{title}</h2>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">{message}</p>
      {children ? (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">{children}</div>
      ) : null}
    </div>
  );
}

function LoadingPanel({ label }: { label: string }) {
  return (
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
        <p className="text-sm font-bold text-ink">{label}</p>
        <p className="mt-0.5 text-xs text-muted">
          Tracks and chapters stream live — this only takes a moment.
        </p>
      </div>
    </div>
  );
}

function ErrorPanel({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-line/70 bg-card/50 px-6 py-10 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-full border border-line bg-bg text-muted">
        <MusicNoteIcon className="h-5 w-5" />
      </span>
      <h3 className="mt-3 text-base font-extrabold text-ink">Could not load this right now</h3>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 inline-flex h-10 items-center justify-center rounded-full border border-line bg-white/[0.03] px-5 text-sm font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
      >
        Try again
      </button>
    </div>
  );
}

function Recommendations({ excludeId }: { excludeId?: string }) {
  const { navigate, playPlaylist } = useApp();
  const suggestions = [...PLAYLISTS]
    .reverse()
    .filter(
      (p) =>
        p.id !== excludeId &&
        !p.swarMix &&
        p.source !== 'archive' &&
        p.loaded !== false &&
        (p.trackIds ?? []).length > 0,
    )
    .slice(0, 6);
  if (suggestions.length === 0) return null;
  return (
    <div className="mt-11">
      <Shelf title="You might also like" hint="More live playlists">
        {suggestions.map((playlist) => (
          <CollectionCard
            key={playlist.id}
            title={playlist.title}
            subtitle={playlist.description || `By ${playlist.creator}`}
            art={playlist.art}
            cover={
              <PlaylistCover
                art={playlist.art}
                trackIds={playlist.trackIds}
                customCover={playlist.art.src}
                label={`${playlist.title} cover`}
              />
            }
            onOpen={() => navigate({ type: 'playlist', id: playlist.id })}
            onPlay={() => void playPlaylist(playlist.id, { label: playlist.title })}
          />
        ))}
      </Shelf>
    </div>
  );
}

type LoadState =
  | { status: 'idle' | 'loading' | 'ready' }
  | { status: 'error'; message: string };

export function PlaylistView({ id }: { id: string }) {
  const {
    likedIds,
    customPlaylists,
    navigate,
    playCollection,
    playPlaylist,
    shuffle,
    toggleShuffle,
    openAddTracks,
    removeTrackFromPlaylist,
    deletePlaylist,
    setPlaylistCover,
    saveImportedPlaylist,
    notify,
    localTracks,
    addLocalFiles,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [loadState, setLoadState] = useState<LoadState>({ status: 'idle' });
  const [reloadNonce, setReloadNonce] = useState(0);
  const [uploadNote, setUploadNote] = useState('');
  const [coverBusy, setCoverBusy] = useState(false);

  const likedOrder = useMemo(
    () => [...likedIds].reverse().filter((trackId) => Boolean(tracksById[trackId])),
    [likedIds],
  );
  const custom = customPlaylists.find((p) => p.id === id);
  const curated = playlistsById[id];
  const curatedLoaded = Boolean(curated?.loaded);

  // Fetch remote playlist / audiobook details once, then whenever retried.
  useEffect(() => {
    if (id === 'liked' || id === 'local') return undefined;
    if (customPlaylists.some((p) => p.id === id)) return undefined;
    if (playlistsById[id]?.loaded) {
      setLoadState({ status: 'ready' });
      return undefined;
    }
    let alive = true;
    setLoadState({ status: 'loading' });
    getPlaylistDetails(id)
      .then(() => {
        if (!alive) return;
        setLoadState({ status: 'ready' });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setLoadState({
          status: 'error',
          message:
            err instanceof Error && err.message
              ? `The source did not return this playlist (${err.message}).`
              : 'The music source did not answer. Check your connection and try again.',
        });
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, reloadNonce, customPlaylists.length]);

  const startPlay = (ids: string[], label: string) => {
    playCollection(ids, { label });
  };
  const startShuffle = (ids: string[], label: string) => {
    if (!shuffle) toggleShuffle();
    playCollection(ids, { label, shuffle: true });
  };

  const onPickLocalFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files && files.length > 0) {
      const added = addLocalFiles(files);
      if (added > 0) setUploadNote(`Added ${added} ${added === 1 ? 'file' : 'files'} to Local Files.`);
    }
    event.target.value = '';
  };

  const openCoverPicker = () => {
    if (coverBusy) return;
    coverInputRef.current?.click();
  };

  const onPickCoverFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !custom) return;
    setCoverBusy(true);
    try {
      const cover = await processPlaylistCover(file);
      setPlaylistCover(custom.id, cover);
      notify(`Updated cover for “${custom.title}”`);
    } catch (error) {
      notify(
        error instanceof Error && error.message
          ? error.message
          : 'Could not update that cover image — try another file.',
      );
    } finally {
      setCoverBusy(false);
    }
  };

  const removeCustomCover = () => {
    if (!custom) return;
    setPlaylistCover(custom.id, null);
    notify('Removed custom cover');
  };

  /* ------------------------------- Liked Songs ------------------------------- */
  if (id === 'liked') {
    const total = totalDuration(likedOrder);
    return (
      <div className="animate-fade-in pb-14">
        <DetailHero
          art={LIKED_ART}
          cover={<PlaylistCover art={LIKED_ART} label="Liked Songs cover" />}
          eyebrow="Playlist"
          title="Liked Songs"
          description="Every track you've saved, in one place. Tap any heart to add or remove a real song from any source."
          meta={`You · ${likedOrder.length} ${likedOrder.length === 1 ? 'song' : 'songs'}${
            likedOrder.length > 0 ? ` · ${formatTotal(total)}` : ''
          }`}
        >
          {likedOrder.length > 0 ? (
            <>
              <PrimaryButton onClick={() => startPlay(likedOrder, 'Liked Songs')}>
                <PlayIcon className="h-5 w-5" />
                Play
              </PrimaryButton>
              <SecondaryButton onClick={() => startShuffle(likedOrder, 'Liked Songs')}>
                <ShuffleIcon className="h-[18px] w-[18px]" />
                Shuffle
              </SecondaryButton>
            </>
          ) : null}
        </DetailHero>

        <div className="px-4 pt-5 sm:px-6 lg:px-8 xl:px-10">
          {likedOrder.length === 0 ? (
            <EmptyState
              icon={<HeartIcon className="h-7 w-7" />}
              title="Songs you like will appear here"
              message="Tap the heart on any track from the music catalog, YouTube, Audius, Internet Archive or your own files to save it to this playlist. Hearts stay in sync between the tracklist, the player bar and this page."
            >
              <PrimaryButton onClick={() => navigate({ type: 'search' })}>
                <SearchIcon className="h-[18px] w-[18px]" />
                Find music
              </PrimaryButton>
            </EmptyState>
          ) : (
            <>
              <p className="mb-2 px-1 text-xs font-medium text-muted">
                {likedOrder.length} saved {likedOrder.length === 1 ? 'track' : 'tracks'} · newest
                first · hearts stay in sync everywhere
              </p>
              <TrackList
                trackIds={likedOrder}
                label="Liked Songs"
                ariaLabel="Liked Songs tracks"
              />
            </>
          )}
          <Recommendations />
        </div>
      </div>
    );
  }

  /* --------------------------------- Local Files --------------------------------- */
  if (id === 'local') {
    const ids = localTracks.map((t) => t.id);
    const total = totalDuration(ids);
    return (
      <div className="animate-fade-in pb-14">
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac,.opus,.webm"
          multiple
          className="sr-only"
          aria-label="Add local audio files"
          tabIndex={-1}
          onChange={onPickLocalFiles}
        />
        <DetailHero
          art={LOCAL_ART}
          cover={<PlaylistCover art={LOCAL_ART} trackIds={ids} label="Local Files cover" />}
          eyebrow="Playlist · On this device"
          title="Local Files"
          description="Songs uploaded from this device. Playback streams straight from local object URLs — files never leave your browser, and they stay available until you reload the page."
          meta={`${ids.length} ${ids.length === 1 ? 'song' : 'songs'}${
            ids.length > 0 ? ` · ${formatTotal(total)}` : ''
          }`}
        >
          {ids.length > 0 ? (
            <>
              <PrimaryButton onClick={() => startPlay(ids, 'Local Files')}>
                <PlayIcon className="h-5 w-5" />
                Play
              </PrimaryButton>
              <SecondaryButton onClick={() => startShuffle(ids, 'Local Files')}>
                <ShuffleIcon className="h-[18px] w-[18px]" />
                Shuffle
              </SecondaryButton>
            </>
          ) : null}
          <SecondaryButton
            onClick={() => fileInputRef.current?.click()}
            ariaLabel="Add local audio files"
          >
            <PlusIcon className="h-[18px] w-[18px]" />
            Add Local Songs
          </SecondaryButton>
        </DetailHero>

        <div className="px-4 pt-5 sm:px-6 lg:px-8 xl:px-10">
          {uploadNote ? (
            <p className="mb-3 rounded-lg border border-accent/25 bg-accent/10 px-4 py-2 text-xs font-semibold text-accent-soft">
              {uploadNote}
            </p>
          ) : null}
          {ids.length === 0 ? (
            <EmptyState
              icon={<PlusIcon className="h-7 w-7" />}
              title="Add music from this device"
              message="Pick MP3, WAV, OGG or FLAC files — as many as you like. Name them “Artist - Title” and the artist and song title are filled in automatically. Playback uses real local audio and works offline."
            >
              <PrimaryButton onClick={() => fileInputRef.current?.click()}>
                <PlusIcon className="h-[18px] w-[18px]" />
                Add Local Songs
              </PrimaryButton>
            </EmptyState>
          ) : (
            <>
              <p className="mb-2 px-1 text-xs font-medium text-muted">
                {ids.length} local {ids.length === 1 ? 'track' : 'tracks'} · click any row to play
              </p>
              <TrackList trackIds={ids} label="Local Files" ariaLabel="Local Files tracks" />
            </>
          )}
        </div>
      </div>
    );
  }

  /* ------------------------------ Custom playlist ------------------------------ */
  if (custom) {
    const ids = (custom.trackIds ?? []).filter((trackId) => Boolean(tracksById[trackId]));
    const total = totalDuration(ids);
    return (
      <div className="animate-fade-in pb-14">
        <input
          ref={coverInputRef}
          type="file"
          accept={COVER_IMAGE_ACCEPT}
          className="sr-only"
          aria-label={`Choose a cover image for ${custom.title}`}
          tabIndex={-1}
          onChange={(event) => void onPickCoverFile(event)}
        />
        <DetailHero
          art={custom.art}
          cover={
            <div className="group/cover relative h-full w-full">
              <PlaylistCover
                art={custom.art}
                trackIds={ids}
                customCover={custom.customCover}
                label={`${custom.title} cover`}
                className="transition-transform duration-500 ease-out group-hover/cover:scale-[1.04]"
              />
              <button
                type="button"
                onClick={openCoverPicker}
                disabled={coverBusy}
                aria-label={`Change cover image for ${custom.title}`}
                title="Change cover image"
                className="absolute inset-0 grid place-items-end bg-gradient-to-t from-night/85 via-night/15 to-transparent p-2.5 opacity-100 transition-opacity duration-200 focus-visible:opacity-100 disabled:cursor-wait md:opacity-0 md:group-hover/cover:opacity-100 md:group-focus-within/cover:opacity-100"
              >
                <span className="flex flex-col items-center gap-1 rounded-xl border border-white/15 bg-night/70 px-2.5 py-2 text-[11px] font-bold leading-tight text-white shadow-elevated backdrop-blur-sm">
                  {coverBusy ? (
                    <span
                      aria-hidden="true"
                      className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                    />
                  ) : (
                    <ImageIcon className="h-4 w-4" />
                  )}
                  {coverBusy ? 'Saving…' : 'Change cover'}
                </span>
              </button>
            </div>
          }
          eyebrow="Playlist · By you"
          title={custom.title}
          description={custom.description || undefined}
          meta={`By you · ${ids.length} ${ids.length === 1 ? 'song' : 'songs'}${
            ids.length > 0 ? ` · ${formatTotal(total)}` : ''
          }`}
        >
          {ids.length > 0 ? (
            <>
              <PrimaryButton onClick={() => startPlay(ids, custom.title)}>
                <PlayIcon className="h-5 w-5" />
                Play
              </PrimaryButton>
              <SecondaryButton onClick={() => startShuffle(ids, custom.title)}>
                <ShuffleIcon className="h-[18px] w-[18px]" />
                Shuffle
              </SecondaryButton>
            </>
          ) : null}
          <PlaylistMenu
            playlistTitle={custom.title}
            onDelete={() => deletePlaylist(custom.id)}
            onChangeCover={openCoverPicker}
            onRemoveCover={removeCustomCover}
            hasCustomCover={Boolean(custom.customCover)}
            revealOnHover={false}
            triggerClassName="grid h-12 w-12 place-items-center rounded-full border border-line bg-white/[0.03] text-ink transition-all duration-200 hover:border-accent-soft/50 hover:bg-hover active:scale-[0.98]"
          />
          <SecondaryButton onClick={() => openAddTracks(custom.id)}>
            <ListPlusIcon className="h-[18px] w-[18px]" />
            Add tracks
          </SecondaryButton>
        </DetailHero>

        <div className="px-4 pt-5 sm:px-6 lg:px-8 xl:px-10">
          {ids.length === 0 ? (
            <EmptyState
              icon={<ListPlusIcon className="h-7 w-7" />}
              title="Let's give this playlist a soundtrack"
              message="Search live songs from the music catalog, YouTube, Audius, Internet Archive audiobooks and your local files, then add them here. Everything is stored in this browser only."
            >
              <PrimaryButton onClick={() => openAddTracks(custom.id)}>
                <ListPlusIcon className="h-[18px] w-[18px]" />
                Add tracks
              </PrimaryButton>
              <SecondaryButton onClick={() => navigate({ type: 'home' })}>
                Browse Home
              </SecondaryButton>
            </EmptyState>
          ) : (
            <>
              <p className="mb-2 px-1 text-xs font-medium text-muted">
                {ids.length} {ids.length === 1 ? 'track' : 'tracks'} in your running order · saved
                in this browser
              </p>
              <TrackList
                trackIds={ids}
                label={custom.title}
                ariaLabel={`${custom.title} tracks`}
                onRemove={(trackId) => removeTrackFromPlaylist(custom.id, trackId)}
              />
            </>
          )}
          <Recommendations />
        </div>
      </div>
    );
  }

  /* ------------------------------ Online playlist / audiobook ------------------------------ */
  if (!curated) {
    if (loadState.status === 'error') {
      return (
        <div className="animate-fade-in px-4 pb-14 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-7 xl:px-10">
          <ErrorPanel
            message={loadState.message}
            onRetry={() => {
              setLoadState({ status: 'idle' });
              setReloadNonce((n) => n + 1);
            }}
          />
        </div>
      );
    }
    return (
      <div className="animate-fade-in px-4 pb-14 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-7 xl:px-10">
        <LoadingPanel label="Loading playlist…" />
      </div>
    );
  }

  const isAudiobook = curated.source === 'archive';
  const isSwarMix = Boolean(curated.swarMix);
  const ids = (curated.trackIds ?? []).filter((trackId) => Boolean(tracksById[trackId]));
  const total = totalDuration(ids);
  const hasTracks = ids.length > 0;
  const chapterTracks = isAudiobook ? getTracks(ids) : [];
  const unit = isAudiobook ? 'chapter' : 'song';
  const swarIdList = curated.trackIds ?? [];
  const savedSwarCopy = isSwarMix
    ? customPlaylists.find(
        (playlist) =>
          playlist.title === curated.title &&
          playlist.trackIds.length === swarIdList.length &&
          playlist.trackIds.every((trackId, index) => trackId === swarIdList[index]),
      )
    : undefined;
  const saveSwarMix = () => {
    if (savedSwarCopy) {
      navigate({ type: 'playlist', id: savedSwarCopy.id });
      return;
    }
    saveImportedPlaylist({
      title: curated.title,
      description: curated.description,
      trackIds: swarIdList,
    });
  };
  const retry = () => {
    setLoadState({ status: 'idle' });
    setReloadNonce((n) => n + 1);
  };

  return (
    <div className="animate-fade-in pb-14">
      <DetailHero
        art={curated.art}
        cover={
          <PlaylistCover
            art={curated.art}
            trackIds={curated.trackIds}
            customCover={curated.art.src}
            label={`${curated.title} cover`}
          />
        }
        eyebrow={
          isAudiobook
            ? curated.tags?.includes('LibriVox')
              ? 'Audiobook · LibriVox'
              : 'Audiobook · Internet Archive'
            : isSwarMix
              ? 'Swar Mix · Made for you'
              : 'Curated Playlist'
        }
        title={curated.title}
        description={curated.description}
        meta={
          isSwarMix
            ? hasTracks
              ? `Swar Mix · ${ids.length} ${ids.length === 1 ? 'song' : 'songs'} · ${formatTotal(total)}`
              : 'Swar Mix · loading tracks…'
            : hasTracks
              ? `${curated.creator} · ${ids.length} ${ids.length === 1 ? unit : `${unit}s`} · ${formatTotal(total)}`
              : `${curated.creator}${curatedLoaded ? '' : ' · loading tracks…'}`
        }
      >
        {hasTracks ? (
          <>
            <PrimaryButton onClick={() => void playPlaylist(id, { label: curated.title })}>
              <PlayIcon className="h-5 w-5" />
              Play
            </PrimaryButton>
            <SecondaryButton
              onClick={() => {
                if (!shuffle) toggleShuffle();
                void playPlaylist(id, { label: curated.title, shuffle: true });
              }}
            >
              <ShuffleIcon className="h-[18px] w-[18px]" />
              Shuffle
            </SecondaryButton>
            {isAudiobook ? (
              <BookDownloadButton book={curated} chapters={chapterTracks} />
            ) : null}
            {isSwarMix ? (
              <SecondaryButton
                onClick={saveSwarMix}
                pressed={Boolean(savedSwarCopy)}
                ariaLabel={
                  savedSwarCopy
                    ? `Open saved copy of ${curated.title}`
                    : `Save ${curated.title} to Your Playlists`
                }
              >
                {savedSwarCopy ? (
                  <CheckIcon className="h-[18px] w-[18px]" />
                ) : (
                  <PlusIcon className="h-[18px] w-[18px]" />
                )}
                {savedSwarCopy ? 'Saved to Your Playlists' : 'Save to Your Playlists'}
              </SecondaryButton>
            ) : null}
          </>
        ) : null}
      </DetailHero>

      <div className="px-4 pt-5 sm:px-6 lg:px-8 xl:px-10">
        {hasTracks ? (
          <>
            <p className="mb-2 px-1 text-xs font-medium text-muted">
              {isAudiobook
                ? `${ids.length} ${ids.length === 1 ? 'chapter' : 'chapters'} · streams from Internet Archive`
                : `${ids.length} ${ids.length === 1 ? 'track' : 'tracks'} · streams live`}
            </p>
            <TrackList
              trackIds={ids}
              label={curated.title}
              ariaLabel={`${curated.title} tracks`}
            />
          </>
        ) : loadState.status === 'error' ? (
          <ErrorPanel message={loadState.message} onRetry={retry} />
        ) : loadState.status === 'ready' ? (
          <ErrorPanel
            message="The source answered but returned no playable tracks for this collection right now. It may be region-locked or empty."
            onRetry={retry}
          />
        ) : (
          <LoadingPanel
            label={
              isAudiobook
                ? 'Loading chapters from Internet Archive…'
                : 'Loading tracks from the live catalog…'
            }
          />
        )}
        <Recommendations excludeId={curated.id} />
      </div>
    </div>
  );
}
