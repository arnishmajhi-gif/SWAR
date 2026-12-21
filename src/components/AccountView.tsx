import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../store';
import { tracksById } from '../data/catalog';
import type { DeletedPlaylist } from '../types';
import { Modal } from './Modals';
import { PlaylistCover } from './PlaylistCover';
import { ProfileAvatar } from './ProfileAvatar';
import { ProfileEditModal } from './ProfileEditModal';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloudIcon,
  GoogleIcon,
  PencilIcon,
  RotateCcwIcon,
  ShieldIcon,
  SignOutIcon,
  TrashIcon,
  UserIcon,
  XIcon,
} from './icons';

const CARD =
  'overflow-hidden rounded-2xl border border-[#252A40] bg-[#121521] shadow-[0_18px_50px_-24px_rgba(0,0,0,0.8)]';
const ROW =
  'flex flex-col gap-3 px-5 py-4 transition-colors duration-150 hover:bg-[#1A1E2E] sm:flex-row sm:items-center sm:justify-between border-b border-[#252A40] last:border-b-0';
const PILL_BUTTON =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#252A40] bg-[#1A1E2E] px-4 text-xs font-bold text-[#F1F5F9] transition-colors duration-150 hover:border-[#3B82F6]/50 hover:bg-[#252A40] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] disabled:cursor-wait disabled:opacity-60';

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <h2 className="mb-2 px-1 text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#94A3B8]">
      {children}
    </h2>
  );
}

function RowIcon({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'danger' }) {
  return (
    <span
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border ${
        tone === 'danger'
          ? 'border-red-400/25 bg-red-500/10 text-red-300'
          : 'border-[#252A40] bg-[#1A1E2E] text-[#60A5FA]'
      }`}
    >
      {children}
    </span>
  );
}

function formatDeletedAt(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 'Recently';
  return new Date(timestamp).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: new Date(timestamp).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}

export function AccountView() {
  const {
    authUser,
    profile,
    settings,
    cloudStatus,
    cloudError,
    deletedPlaylists,
    restorePlaylist,
    openAuthModal,
    signOutEverywhere,
    syncNow,
    deleteAccountData,
  } = useApp();
  const [editOpen, setEditOpen] = useState(false);
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!deleteOpen) return;
    setDeleteError('');
  }, [deleteOpen]);

  if (!authUser) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="flex flex-col items-center rounded-2xl border border-[#252A40] bg-[#121521] px-6 py-10 text-center shadow-2xl">
          <span className="grid h-16 w-16 place-items-center rounded-full border border-[#252A40] bg-[#1A1E2E] text-[#60A5FA]">
            <ShieldIcon className="h-8 w-8" />
          </span>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-[#F1F5F9]">
            Sign in to manage your account
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
            Account settings cover your profile, playlist recovery, cloud backup and privacy controls.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal()}
            className="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#3B82F6] px-6 text-sm font-bold text-white transition-colors hover:bg-[#2563EB]"
          >
            <GoogleIcon className="h-4 w-4" />
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  const googleName = authUser.displayName || 'Swar listener';
  const displayName = profile.displayName || googleName;
  const email = authUser.email || 'Google account';

  const profileBits = [
    displayName,
    profile.bio ? 'bio set' : 'no bio yet',
    profile.avatar ? 'custom photo' : 'Google photo',
  ];

  const statusLabel =
    cloudStatus === 'syncing'
      ? 'Syncing'
      : cloudStatus === 'synced'
        ? 'Synced'
        : cloudStatus === 'error'
          ? 'Sync paused'
          : 'Offline';
  const statusTone =
    cloudStatus === 'syncing'
      ? 'border-[#3B82F6]/35 bg-[#3B82F6]/10 text-[#93C5FD]'
      : cloudStatus === 'error'
        ? 'border-amber-400/30 bg-amber-400/10 text-amber-200'
        : cloudStatus === 'synced'
          ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300'
          : 'border-[#252A40] bg-[#1A1E2E] text-[#94A3B8]';

  const handleSignOutEverywhere = async () => {
    if (signOutBusy) return;
    setSignOutBusy(true);
    try {
      await signOutEverywhere();
    } finally {
      setSignOutBusy(false);
    }
  };

  const handleSyncNow = async () => {
    if (syncBusy) return;
    setSyncBusy(true);
    try {
      await syncNow();
    } finally {
      setSyncBusy(false);
    }
  };

  const handleDelete = async () => {
    if (deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await deleteAccountData();
      setDeleteOpen(false);
    } catch (error: unknown) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete cloud data — try again.');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <header>
        <p className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-[#60A5FA]">
          Your account
        </p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-[#F1F5F9]">Account</h1>
        <p className="mt-1.5 text-sm text-[#94A3B8]">
          Profile details, playlist recovery, cloud backup and privacy controls in one place.
        </p>
      </header>

      {/* Group 1: Account */}
      <section aria-label="Account details">
        <SectionLabel>Account</SectionLabel>
        <div className={CARD}>
          {/* Edit profile info */}
          <div className={ROW}>
            <div className="flex min-w-0 items-center gap-3.5">
              <ProfileAvatar
                name={displayName}
                photoURL={authUser.photoURL}
                customAvatar={profile.avatar}
                className="h-11 w-11 text-sm shadow-lg ring-2 ring-white/10"
              />
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#F1F5F9]">Edit profile info</h3>
                <p className="mt-0.5 break-words text-xs leading-relaxed text-[#94A3B8]">
                  Display name, bio / tagline and custom profile photo · {profileBits.join(' · ')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className={PILL_BUTTON}
            >
              <PencilIcon className="h-3.5 w-3.5" />
              Edit
            </button>
          </div>

          {/* Recover playlists */}
          <div className="border-b border-[#252A40] last:border-b-0">
            <button
              type="button"
              onClick={() => setRecoverOpen((value) => !value)}
              aria-expanded={recoverOpen}
              aria-controls="recover-playlists-panel"
              className="flex w-full items-center gap-3.5 px-5 py-4 text-left transition-colors duration-150 hover:bg-[#1A1E2E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#3B82F6]"
            >
              <RowIcon>
                <RotateCcwIcon className="h-5 w-5" />
              </RowIcon>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-[#F1F5F9]">Recover playlists</span>
                  <span
                    aria-label={`${deletedPlaylists.length} deleted ${deletedPlaylists.length === 1 ? 'playlist' : 'playlists'}`}
                    className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold tabular-nums ${
                      deletedPlaylists.length > 0
                        ? 'bg-[#3B82F6]/20 text-[#93C5FD]'
                        : 'bg-[#1A1E2E] text-[#64748B]'
                    }`}
                  >
                    {deletedPlaylists.length}
                  </span>
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-[#94A3B8]">
                  Deleted playlists are kept here so you can bring them back with one click.
                </span>
              </span>
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#94A3B8]">
                {recoverOpen ? (
                  <ChevronUpIcon className="h-[18px] w-[18px]" />
                ) : (
                  <ChevronDownIcon className="h-[18px] w-[18px]" />
                )}
              </span>
            </button>

            {recoverOpen ? (
              <div id="recover-playlists-panel" className="border-t border-[#252A40] bg-[#0B0D14]/50">
                {deletedPlaylists.length === 0 ? (
                  <p className="px-5 py-5 text-xs leading-relaxed text-[#94A3B8]">
                    Nothing to recover right now. Playlists you delete will appear here.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#252A40]">
                    {deletedPlaylists.map((playlist: DeletedPlaylist) => {
                      const ids = Array.isArray(playlist.trackIds) ? playlist.trackIds : [];
                      const playable = ids.filter((id) => Boolean(tracksById[id])).length;
                      return (
                        <li
                          key={playlist.id}
                          className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-[#1A1E2E]/70"
                        >
                          <span className="h-11 w-11 shrink-0 overflow-hidden rounded-md bg-[#121521] shadow-lg">
                            <PlaylistCover
                              art={playlist.art}
                              trackIds={ids}
                              customCover={playlist.customCover}
                              label={`${playlist.title} cover`}
                            />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-[#F1F5F9]">
                              {playlist.title}
                            </span>
                            <span className="mt-0.5 block truncate text-xs text-[#94A3B8]">
                              Deleted {formatDeletedAt(playlist.deletedAt)} · {ids.length}{' '}
                              {ids.length === 1 ? 'song' : 'songs'}
                              {playable !== ids.length && ids.length > 0
                                ? ` (${playable} available)`
                                : ''}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => restorePlaylist(playlist.id)}
                            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#3B82F6] px-3.5 text-xs font-bold text-white transition-colors duration-150 hover:bg-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD]"
                          >
                            <RotateCcwIcon className="h-3.5 w-3.5" />
                            Restore
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : null}
          </div>

          {/* Cloud Sync & Backup */}
          <div className={ROW}>
            <div className="flex min-w-0 items-center gap-3.5">
              <RowIcon>
                <CloudIcon className="h-5 w-5" />
              </RowIcon>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-[#F1F5F9]">Cloud Sync &amp; Backup</h3>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.08em] ${statusTone}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${
                        cloudStatus === 'syncing'
                          ? 'animate-pulse bg-[#60A5FA]'
                          : cloudStatus === 'error'
                            ? 'bg-amber-300'
                            : cloudStatus === 'synced'
                              ? 'bg-emerald-400'
                              : 'bg-[#64748B]'
                      }`}
                    />
                    {statusLabel}
                  </span>
                </div>
                <p className="mt-0.5 break-all text-xs leading-relaxed text-[#94A3B8]">
                  {email} · Playlists, liked songs, recents, profile and preferences backup to your
                  private cloud library.
                </p>
                {cloudStatus === 'error' && cloudError ? (
                  <p className="mt-1.5 break-words rounded-md border border-amber-300/25 bg-amber-400/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-100">
                    {cloudError}
                  </p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSyncNow()}
              disabled={syncBusy || cloudStatus === 'syncing'}
              className={PILL_BUTTON}
            >
              {syncBusy || cloudStatus === 'syncing' ? (
                <span
                  aria-hidden="true"
                  className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#252A40] border-t-[#60A5FA]"
                />
              ) : (
                <CloudIcon className="h-4 w-4 text-[#60A5FA]" />
              )}
              {syncBusy || cloudStatus === 'syncing' ? 'Syncing…' : 'Sync now'}
            </button>
          </div>
        </div>
      </section>

      {/* Group 2: Security and privacy */}
      <section aria-label="Security and privacy">
        <SectionLabel>Security and privacy</SectionLabel>
        <div className={CARD}>
          {/* Login methods */}
          <div className={ROW}>
            <div className="flex min-w-0 items-center gap-3.5">
              <RowIcon>
                <GoogleIcon className="h-5 w-5" />
              </RowIcon>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#F1F5F9]">Login methods</h3>
                <p className="mt-0.5 break-all text-xs leading-relaxed text-[#94A3B8]">
                  Google Sign-In connected · {email}
                </p>
              </div>
            </div>
            <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 text-[11px] font-extrabold text-emerald-300">
              <CheckIcon className="h-3.5 w-3.5" />
              Connected
            </span>
          </div>

          {/* Sign out everywhere */}
          <div className={ROW}>
            <div className="flex min-w-0 items-center gap-3.5">
              <RowIcon>
                <SignOutIcon className="h-5 w-5" />
              </RowIcon>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#F1F5F9]">Sign out everywhere</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">
                  Clean sign-out on this device and clears the local session cache, including
                  cached recommendations.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOutEverywhere()}
              disabled={signOutBusy}
              className={PILL_BUTTON}
            >
              <SignOutIcon className="h-4 w-4 text-[#94A3B8]" />
              {signOutBusy ? 'Signing out…' : 'Sign out'}
            </button>
          </div>

          {/* Delete account & cloud data */}
          <div className={`${ROW} hover:bg-red-500/[0.06]`}>
            <div className="flex min-w-0 items-center gap-3.5">
              <RowIcon tone="danger">
                <TrashIcon className="h-5 w-5" />
              </RowIcon>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-red-200">Delete account &amp; cloud data</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">
                  Permanently clears your synced library from Swar cloud and signs you out. Your
                  Google account stays active; local data on this device resets.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-red-400/35 bg-red-500/10 px-4 text-xs font-bold text-red-200 transition-colors duration-150 hover:bg-red-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              <TrashIcon className="h-3.5 w-3.5" />
              Delete account &amp; data
            </button>
          </div>
        </div>
      </section>

      <p className="flex items-center justify-center gap-1.5 px-2 text-center text-[11px] text-[#64748B]">
        <UserIcon className="h-3.5 w-3.5" />
        Signed in as {googleName}
        {settings.trackListeningActivity ? ' · listening activity on' : ' · listening activity off'}
      </p>

      <ProfileEditModal open={editOpen} onClose={() => setEditOpen(false)} />

      {deleteOpen ? (
        <Modal
          labelledBy="delete-account-title"
          onClose={() => {
            if (!deleteBusy) setDeleteOpen(false);
          }}
          panelClassName="sm:max-w-[460px]"
        >
          <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-6">
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-red-400/30 bg-red-500/10 text-red-300">
                <TrashIcon className="h-5 w-5" />
              </span>
              <div>
                <h2
                  id="delete-account-title"
                  className="text-lg font-extrabold tracking-tight text-[#F1F5F9]"
                >
                  Delete account &amp; cloud data?
                </h2>
                <p className="mt-0.5 text-xs text-[#94A3B8]">This cannot be undone.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!deleteBusy) setDeleteOpen(false);
              }}
              aria-label="Close delete account dialog"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#94A3B8] transition-colors hover:bg-[#1A1E2E] hover:text-[#F1F5F9]"
            >
              <XIcon className="h-4 w-4" />
            </button>
          </div>

          <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-6 py-4">
            <p className="text-[13px] leading-relaxed text-[#CBD5E1]">
              This permanently deletes your Swar cloud library for{' '}
              <span className="font-bold text-[#F1F5F9]">{email}</span>:
            </p>
            <ul className="mt-3 space-y-1.5 rounded-xl border border-[#252A40] bg-[#0B0D14] px-4 py-3 text-xs leading-relaxed text-[#94A3B8]">
              <li>• Your playlists, liked songs and recently played history</li>
              <li>• Recoverable deleted playlists and playlist activity</li>
              <li>• Profile details, custom photo and saved preferences</li>
            </ul>
            <p className="mt-3 text-xs leading-relaxed text-[#94A3B8]">
              You will be signed out and this device&apos;s local library will reset to defaults.
              Your Google account itself is not deleted.
            </p>
            {deleteError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-200"
              >
                {deleteError}
              </p>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-[#252A40] px-6 py-4">
            <button
              ref={cancelRef}
              type="button"
              data-autofocus
              onClick={() => setDeleteOpen(false)}
              disabled={deleteBusy}
              className="inline-flex h-10 items-center justify-center rounded-full border border-[#252A40] px-5 text-sm font-bold text-[#F1F5F9] transition-colors hover:bg-[#1A1E2E] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleDelete()}
              disabled={deleteBusy}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-red-600 px-5 text-sm font-bold text-white transition-colors hover:bg-red-500 disabled:cursor-wait disabled:opacity-70"
            >
              {deleteBusy ? (
                <>
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white"
                  />
                  Deleting…
                </>
              ) : (
                <>
                  <TrashIcon className="h-4 w-4" />
                  Delete cloud data
                </>
              )}
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
