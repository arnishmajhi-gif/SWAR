import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../store';
import type { View } from '../types';
import { ProfileAvatar } from './ProfileAvatar';
import {
  ChevronDownIcon,
  ClockIcon,
  CloudIcon,
  DownloadIcon,
  SettingsIcon,
  SignOutIcon,
  SparkleIcon,
  UserIcon,
  MusicNoteIcon,
  type IconProps,
} from './icons';

interface MenuItemProps {
  label: string;
  icon: (props: IconProps) => ReactNode;
  onSelect: () => void;
}

function MenuItem({ label, icon: Icon, onSelect }: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onSelect}
      className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] font-semibold text-[#F1F5F9] transition-colors duration-150 hover:bg-[#1A1E2E] focus-visible:bg-[#1A1E2E] focus-visible:outline-none"
    >
      <Icon className="h-[18px] w-[18px] shrink-0 text-[#94A3B8]" />
      <span className="truncate">{label}</span>
    </button>
  );
}

const WHATS_NEW = [
  'Personalized Swar Mixes tuned to your taste',
  '5-Band Equalizer & Live Lyrics',
  'Multi-Source Streaming',
] as const;

const APK_DOWNLOAD_URL =
  import.meta.env.VITE_APK_DOWNLOAD_URL ||
  'https://github.com/arnishmajhi-gif/SWAR/releases/latest/download/SWAR.apk';
const APK_HELPER_NOTE = 'Tap Open after download, then tap Install';

/**
 * Top-right signed-in member menu. The circular avatar opens a compact
 * account dropdown (Account, Profile, Recents, Settings, Log out) plus a
 * small "What's New" card. Closes on outside click, Escape, or sign-out.
 */
export function ProfileMenu() {
  const { authUser, profile, cloudStatus, navigate, signOutUser, openSoundStory } = useApp();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [authUser]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        wrapRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!authUser) return null;

  const displayName = profile.displayName || authUser.displayName;
  const go = (view: View) => {
    setOpen(false);
    navigate(view);
  };

  const statusLabel =
    cloudStatus === 'syncing'
      ? 'Syncing…'
      : cloudStatus === 'error'
        ? 'Sync paused'
        : cloudStatus === 'synced'
          ? 'Cloud Synced'
          : 'Signed in';

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={`Open account menu for ${displayName}`}
        aria-expanded={open}
        aria-controls="profile-menu"
        aria-haspopup="menu"
        className="flex items-center gap-1.5 rounded-full border border-[#252A40] bg-[#121521] p-0.5 transition-colors duration-150 hover:border-[#3B82F6]/40 hover:bg-[#1A1E2E] lg:gap-2 lg:py-1 lg:pl-1 lg:pr-3"
      >
        <ProfileAvatar
          name={displayName}
          photoURL={authUser.photoURL}
          customAvatar={profile.avatar}
          className="h-8 w-8 text-[11px] lg:h-8 lg:w-8 lg:text-xs"
        />
        <span className="hidden text-left lg:block">
          <span className="block max-w-[112px] truncate text-[13px] font-bold leading-tight text-[#F1F5F9]">
            {displayName}
          </span>
          <span className="block text-[11px] font-medium leading-tight text-[#94A3B8]">
            {statusLabel}
          </span>
        </span>
        <ChevronDownIcon
          className={`hidden h-4 w-4 text-[#94A3B8] transition-transform duration-200 lg:block ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open ? (
        <div
          id="profile-menu"
          role="menu"
          aria-label="Account menu"
          className="animate-pop absolute right-0 top-[calc(100%+8px)] z-50 w-64 origin-top-right rounded-xl border border-[#252A40] bg-[#121521] py-1.5 shadow-2xl"
        >
          <div className="flex items-center gap-2.5 px-3 pb-1.5 pt-1">
            <ProfileAvatar
              name={displayName}
              photoURL={authUser.photoURL}
              customAvatar={profile.avatar}
              className="h-9 w-9 text-xs shadow-2xl"
            />
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-bold text-[#F1F5F9]">
                {displayName}
              </span>
              <span className="block truncate text-[11px] text-[#94A3B8]">
                {authUser.email || 'Google account'}
              </span>
            </span>
          </div>
          <div className="my-1 h-px bg-[#252A40]" />

          <MenuItem label="Account" icon={CloudIcon} onSelect={() => go({ type: 'account' })} />
          <MenuItem label="Profile" icon={UserIcon} onSelect={() => go({ type: 'profile' })} />
          <MenuItem label="Recents" icon={ClockIcon} onSelect={() => go({ type: 'recents' })} />
          <MenuItem
            label="Downloads"
            icon={DownloadIcon}
            onSelect={() => go({ type: 'offline' })}
          />
          <MenuItem
            label="Sound Story ✨"
            icon={SparkleIcon}
            onSelect={() => {
              setOpen(false);
              openSoundStory('week');
            }}
          />
          <MenuItem
            label="Settings"
            icon={SettingsIcon}
            onSelect={() => go({ type: 'settings' })}
          />
          <a
            href={APK_DOWNLOAD_URL}
            target="_blank"
            rel="noopener noreferrer"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex w-full items-start gap-2.5 px-3 py-2 text-left text-[13px] font-semibold text-[#F1F5F9] transition-colors duration-150 hover:bg-[#1A1E2E] focus-visible:bg-[#1A1E2E] focus-visible:outline-none"
          >
            <DownloadIcon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#94A3B8]" />
            <span className="min-w-0">
              <span className="block truncate">Get Android App (.apk)</span>
              <span className="mt-0.5 block text-[10px] font-medium leading-snug text-[#94A3B8]">
                {APK_HELPER_NOTE}
              </span>
            </span>
          </a>

          <div className="my-1 h-px bg-[#252A40]" />
          <MenuItem
            label="Log out"
            icon={SignOutIcon}
            onSelect={() => {
              setOpen(false);
              void signOutUser();
            }}
          />

          <div className="mx-2 mt-1.5 rounded-lg bg-[#1A1E2E]/80 p-3">
            <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#F1F5F9]">
              <SparkleIcon className="h-3.5 w-3.5 text-[#60A5FA]" />
              What’s New
            </p>
            <ul className="mt-2 space-y-1.5">
              {WHATS_NEW.map((item) => (
                <li key={item} className="flex items-start gap-2 text-[11px] leading-snug text-[#94A3B8]">
                  <MusicNoteIcon className="mt-px h-3 w-3 shrink-0 text-[#3B82F6]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
}
