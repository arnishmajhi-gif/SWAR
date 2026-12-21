import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useApp } from '../store';
import { processPlaylistCover } from '../utils/coverImage';
import { Modal } from './Modals';
import { ProfileAvatar } from './ProfileAvatar';
import { CameraIcon, RotateCcwIcon, XIcon } from './icons';

const fieldClass =
  'mt-1.5 w-full rounded-lg border border-[#252A40] bg-[#0B0D14] px-3.5 text-sm font-medium text-[#F1F5F9] outline-none transition-colors placeholder:text-[#64748B] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/25';

export interface ProfileEditModalProps {
  open: boolean;
  onClose: () => void;
}

/** Edit display name, bio/tagline and profile photo (synced to localStorage + Firestore). */
export function ProfileEditModal({ open, onClose }: ProfileEditModalProps) {
  const { authUser, profile, updateProfile, notify } = useApp();
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [avatar, setAvatar] = useState<string | undefined>(undefined);
  const [error, setError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(profile.displayName ?? '');
    setBio(profile.bio ?? '');
    setAvatar(profile.avatar);
    setError('');
    setPhotoBusy(false);
  }, [open, profile]);

  if (!open || !authUser) return null;

  const googleName = authUser.displayName || 'Google account';
  const previewName = name.trim() || profile.displayName || googleName;

  const handlePhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    setError('');
    try {
      const dataUrl = await processPlaylistCover(file, 320);
      setAvatar(dataUrl);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not process that image — try another one.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    updateProfile({ displayName: name, bio, avatar });
    notify('Profile updated');
    onClose();
  };

  return (
    <Modal labelledBy="edit-profile-title" onClose={onClose} panelClassName="sm:max-w-[480px]">
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-[#252A40] px-6 pb-4 pt-5">
          <div>
            <h2 id="edit-profile-title" className="text-lg font-extrabold tracking-tight text-[#F1F5F9]">
              Edit profile
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Your name, tagline and photo appear on your Swar profile.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit profile"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#94A3B8] transition-colors hover:bg-[#1A1E2E] hover:text-[#F1F5F9]"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center">
            <ProfileAvatar
              name={previewName}
              photoURL={authUser.photoURL}
              customAvatar={avatar}
              className="h-24 w-24 text-2xl shadow-2xl ring-2 ring-white/10"
            />
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={photoBusy}
                className="inline-flex h-9 items-center gap-2 rounded-full border border-[#252A40] bg-[#1A1E2E] px-3.5 text-xs font-bold text-[#F1F5F9] transition-colors hover:bg-[#252A40] disabled:cursor-wait disabled:opacity-60"
              >
                <CameraIcon className="h-4 w-4 text-[#60A5FA]" />
                {photoBusy ? 'Processing…' : 'Upload photo'}
              </button>
              {avatar ? (
                <button
                  type="button"
                  onClick={() => setAvatar(undefined)}
                  className="inline-flex h-9 items-center gap-2 rounded-full border border-[#252A40] bg-transparent px-3.5 text-xs font-bold text-[#94A3B8] transition-colors hover:bg-[#1A1E2E] hover:text-[#F1F5F9]"
                >
                  <RotateCcwIcon className="h-4 w-4" />
                  Use Google photo
                </button>
              ) : null}
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(event) => void handlePhoto(event)}
              />
            </div>
          </div>

          <div className="mt-5">
            <label htmlFor="profile-display-name" className="block text-xs font-bold text-[#F1F5F9]">
              Display name
            </label>
            <input
              id="profile-display-name"
              data-autofocus
              type="text"
              value={name}
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
              placeholder={profile.displayName || googleName}
              autoComplete="name"
              className={`${fieldClass} h-11`}
            />
            <p className="mt-1.5 text-[11px] text-[#94A3B8]">
              Leave blank to use your Google name ({googleName}).
            </p>
          </div>

          <div className="mt-4">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="profile-bio" className="block text-xs font-bold text-[#F1F5F9]">
                Bio / Tagline
              </label>
              <span className="text-[11px] font-medium text-[#94A3B8]">{bio.length}/160</span>
            </div>
            <textarea
              id="profile-bio"
              value={bio}
              maxLength={160}
              rows={3}
              onChange={(event) => setBio(event.target.value)}
              placeholder="Late-night Bengali melodies, Hindi classics and acoustic discoveries."
              className={`${fieldClass} resize-none py-2.5 leading-relaxed`}
            />
          </div>

          {error ? (
            <p
              role="alert"
              className="mt-4 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-200"
            >
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#252A40] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 items-center rounded-full px-4 text-sm font-bold text-[#94A3B8] transition-colors hover:bg-[#1A1E2E] hover:text-[#F1F5F9]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={photoBusy}
            className="inline-flex h-10 items-center rounded-full bg-[#3B82F6] px-5 text-sm font-bold text-white transition-colors hover:bg-[#2563EB] disabled:cursor-wait disabled:opacity-60"
          >
            Save changes
          </button>
        </div>
      </form>
    </Modal>
  );
}
