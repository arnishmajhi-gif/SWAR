import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useApp } from '../store';
import { artForId, tracksById } from '../data/catalog';
import { processPlaylistCover } from '../utils/coverImage';
import { CollectionCard } from './cards';
import { CoverArt } from './CoverArt';
import { SoundStorySummaryCard } from './SoundStoryEntry';
import { PlaylistCover } from './PlaylistCover';
import { ProfileAvatar } from './ProfileAvatar';
import { ProfileEditModal } from './ProfileEditModal';
import {
  CameraIcon,
  ClockIcon,
  DotsIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  SettingsIcon,
  UserIcon,
} from './icons';

function shortWhen(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  const date = new Date(timestamp);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function ProfileView() {
  const {
    authUser,
    profile,
    recentHistory,
    customPlaylists,
    likedIds,
    settings,
    navigate,
    playCollection,
    playPlaylist,
    setCreateOpen,
    openImportModal,
    openAuthModal,
    updateProfile,
    notify,
  } = useApp();
  const [editOpen, setEditOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  if (!authUser) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center justify-center px-4 py-16 text-center">
        <div className="w-full rounded-2xl border border-[#252A40] bg-[#121521] px-6 py-10 shadow-2xl">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-[#252A40] bg-[#1A1E2E] text-[#60A5FA]">
            <UserIcon className="h-8 w-8" />
          </span>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-[#F1F5F9]">
            Your Swar profile
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
            Sign in with Google to see your playlists, liked songs and recent listening activity.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal()}
            className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-[#3B82F6] px-6 text-sm font-bold text-white transition-colors hover:bg-[#2563EB]"
          >
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  const googleName = authUser.displayName || 'Swar listener';
  const displayName = profile.displayName || googleName;
  const playlistCount = customPlaylists.length;
  const likedCount = likedIds.filter((id) => Boolean(tracksById[id])).length;
  const playlistWord = playlistCount === 1 ? 'Playlist' : 'Playlists';
  const songWord = likedCount === 1 ? 'Song' : 'Songs';

  const handlePhotoFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    try {
      const dataUrl = await processPlaylistCover(file, 320);
      updateProfile({ avatar: dataUrl });
      notify('Profile photo updated');
    } catch (error: unknown) {
      notify(error instanceof Error ? error.message : 'Could not update that photo');
    } finally {
      setPhotoBusy(false);
    }
  };

  const copySummary = async () => {
    const lines = [
      displayName,
      profile.bio,
      `${playlistCount} ${playlistWord} • ${likedCount} Liked ${songWord}`,
      ...(customPlaylists.length > 0
        ? [`Playlists: ${customPlaylists.map((playlist) => playlist.title).join(', ')}`]
        : []),
    ].filter((line): line is string => Boolean(line && line.trim()));
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      notify('Profile summary copied');
    } catch {
      notify('Could not copy — clipboard is unavailable');
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      {/* Gradient hero */}
      <section className="relative overflow-hidden rounded-2xl border border-[#252A40] bg-gradient-to-b from-[#1E253D] via-[#121521] to-[#0B0D14] p-5 shadow-2xl sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[#3B82F6]/15 blur-3xl"
        />
        <div className="relative flex flex-col items-center gap-5 text-center sm:flex-row sm:items-end sm:gap-7 sm:text-left">
          <div className="flex shrink-0 flex-col items-center gap-2">
            <div className="group relative h-36 w-36 sm:h-44 sm:w-44">
              <ProfileAvatar
                name={displayName}
                photoURL={authUser.photoURL}
                customAvatar={profile.avatar}
                className="h-full w-full text-4xl shadow-2xl ring-2 ring-white/10 sm:text-5xl"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={photoBusy}
                aria-label="Choose profile photo"
                className="absolute inset-0 hidden place-items-center rounded-full bg-black/60 opacity-0 transition-opacity duration-150 focus-visible:opacity-100 group-hover:opacity-100 sm:grid disabled:cursor-wait"
              >
                <span className="flex flex-col items-center gap-1.5 text-xs font-bold text-white">
                  <CameraIcon className="h-6 w-6" />
                  <span>{photoBusy ? 'Processing…' : 'Choose photo'}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={photoBusy}
                aria-label="Choose profile photo"
                className="absolute bottom-1 right-1 grid h-10 w-10 place-items-center rounded-full border border-[#252A40] bg-[#121521] text-[#F1F5F9] shadow-2xl sm:hidden"
              >
                <CameraIcon className="h-5 w-5" />
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(event) => void handlePhotoFile(event)}
              />
            </div>
            {profile.avatar ? (
              <button
                type="button"
                onClick={() => {
                  updateProfile({ avatar: undefined });
                  notify('Using your Google photo');
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#252A40] bg-[#1A1E2E]/70 px-2.5 py-1 text-[11px] font-semibold text-[#94A3B8] transition-colors hover:bg-[#1A1E2E] hover:text-[#F1F5F9]"
              >
                <RotateCcwIcon className="h-3 w-3" />
                Reset to Google photo
              </button>
            ) : null}
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-[#60A5FA]">
              Profile
            </p>
            <h1 className="mt-1 break-words text-3xl font-extrabold tracking-tight text-[#F1F5F9] sm:text-5xl">
              {displayName}
            </h1>
            {profile.bio ? (
              <p className="mt-2 max-w-xl whitespace-pre-line break-words text-sm leading-relaxed text-[#94A3B8]">
                {profile.bio}
              </p>
            ) : null}
            <p className="mt-3 text-xs font-semibold text-[#CBD5E1] sm:text-sm">
              {playlistCount} {playlistWord} • {likedCount} Liked {songWord}
            </p>
          </div>
        </div>

        <div className="relative mt-6 flex flex-wrap items-center gap-2 sm:justify-end">
          <button
            type="button"
            onClick={() => navigate({ type: 'settings' })}
            aria-label="Open settings"
            title="Settings"
            className="grid h-10 w-10 place-items-center rounded-full border border-[#252A40] bg-[#1A1E2E] text-[#F1F5F9] transition-colors hover:bg-[#252A40] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
          >
            <SettingsIcon className="h-[18px] w-[18px]" />
          </button>
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((value) => !value)}
              aria-label="More profile actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="grid h-10 w-10 place-items-center rounded-full border border-[#252A40] bg-[#1A1E2E] text-[#F1F5F9] transition-colors hover:bg-[#252A40] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
            >
              <DotsIcon className="h-[18px] w-[18px]" />
            </button>
            {menuOpen ? (
              <div
                role="menu"
                aria-label="Profile actions"
                className="animate-pop absolute right-0 top-[calc(100%+6px)] z-40 w-52 rounded-xl border border-[#252A40] bg-[#121521] p-1.5 shadow-2xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setEditOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-[#F1F5F9] transition-colors hover:bg-[#1A1E2E]"
                >
                  <PencilIcon className="h-4 w-4 text-[#94A3B8]" />
                  Edit profile
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    void copySummary();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-[#F1F5F9] transition-colors hover:bg-[#1A1E2E]"
                >
                  <ClockIcon className="h-4 w-4 text-[#94A3B8]" />
                  Copy profile summary
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* Your Sound Story — today / week / year listening recap card */}
      <SoundStorySummaryCard />

      {/* Your Playlists */}
      {settings.showCreatedPlaylists ? (
        <section className="mt-8">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-xl font-extrabold tracking-tight text-[#F1F5F9]">Your Playlists</h2>
            <span className="text-xs font-semibold text-[#94A3B8]">
              {playlistCount} {playlistWord}
            </span>
          </div>
          {customPlaylists.length > 0 ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {customPlaylists.map((playlist) => {
                const ids = Array.isArray(playlist.trackIds) ? playlist.trackIds : [];
                return (
                  <CollectionCard
                    key={playlist.id}
                    fluid
                    title={playlist.title}
                    subtitle={`By you · ${ids.length} ${ids.length === 1 ? 'song' : 'songs'}`}
                    art={playlist.art}
                    cover={
                      <PlaylistCover
                        art={playlist.art}
                        trackIds={ids}
                        customCover={playlist.customCover}
                        label={`${playlist.title} cover`}
                      />
                    }
                    onOpen={() => navigate({ type: 'playlist', id: playlist.id })}
                    onPlay={() => {
                      void playPlaylist(playlist.id, { label: playlist.title });
                    }}
                    playLabel={`Play ${playlist.title}`}
                  />
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[#252A40] bg-[#121521] px-6 py-10 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-[#252A40] bg-[#1A1E2E] text-[#60A5FA]">
                <PlusIcon className="h-5 w-5" />
              </span>
              <p className="mt-3 text-sm font-bold text-[#F1F5F9]">No playlists yet</p>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Create a playlist or import one to see it here.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#3B82F6] px-4 text-xs font-bold text-white transition-colors hover:bg-[#2563EB]"
                >
                  <PlusIcon className="h-4 w-4" />
                  Create playlist
                </button>
                <button
                  type="button"
                  onClick={() => openImportModal()}
                  className="inline-flex h-9 items-center rounded-full border border-[#252A40] bg-[#1A1E2E] px-4 text-xs font-bold text-[#F1F5F9] transition-colors hover:bg-[#252A40]"
                >
                  Import playlist
                </button>
              </div>
            </div>
          )}
        </section>
      ) : null}

      {/* Recent Activity */}
      <section className="mt-8">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold tracking-tight text-[#F1F5F9]">Recent Activity</h2>
          {recentHistory.length > 0 ? (
            <button
              type="button"
              onClick={() => navigate({ type: 'recents' })}
              className="rounded-full px-3 py-1.5 text-xs font-bold text-[#60A5FA] transition-colors hover:bg-[#1A1E2E]"
            >
              View all
            </button>
          ) : null}
        </div>
        <div className="overflow-hidden rounded-2xl border border-[#252A40] bg-[#121521]">
          {recentHistory.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
              <ClockIcon className="h-5 w-5 text-[#64748B]" />
              <p className="text-sm text-[#94A3B8]">No recent activity yet.</p>
            </div>
          ) : (
            recentHistory.slice(0, 6).map((entry) => {
              const playable = Boolean(tracksById[entry.id]);
              return (
                <button
                  key={entry.id}
                  type="button"
                  disabled={!playable}
                  onClick={() => playCollection([entry.id], { label: entry.title })}
                  className="flex w-full items-center gap-3 border-b border-[#252A40] px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-[#1A1E2E] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="h-11 w-11 shrink-0 overflow-hidden rounded-md bg-[#0B0D14] shadow-lg">
                    <CoverArt art={artForId(entry.id, entry.artwork)} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-[#F1F5F9]">
                      {entry.title}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-[#94A3B8]">
                      {entry.artist}
                      {entry.album ? ` · ${entry.album}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] font-medium text-[#64748B]">
                    {shortWhen(entry.playedAt)}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </section>

      <ProfileEditModal open={editOpen} onClose={() => setEditOpen(false)} />
    </div>
  );
}
