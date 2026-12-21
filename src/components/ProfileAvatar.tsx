export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? '' : '';
  return `${first}${last}`.toUpperCase();
}

export interface ProfileAvatarProps {
  name: string;
  /** Google account photo. */
  photoURL?: string | null;
  /** Custom uploaded avatar (data URL); takes priority over the Google photo. */
  customAvatar?: string | null;
  className?: string;
  textClassName?: string;
}

/**
 * Circular member avatar: uploaded photo → Google photo → initials fallback
 * on the Swar accent gradient. Broken images quietly fall back to initials.
 */
export function ProfileAvatar({
  name,
  photoURL,
  customAvatar,
  className = 'h-8 w-8 text-[11px]',
  textClassName,
}: ProfileAvatarProps) {
  const src = customAvatar || photoURL || '';
  return (
    <span
      className={`accent-gradient relative grid shrink-0 place-items-center overflow-hidden rounded-full font-extrabold text-white ${className}`}
    >
      <span className={textClassName}>{initialsOf(name)}</span>
      {src ? (
        <img
          key={src.slice(0, 96)}
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover"
          onError={(event) => {
            event.currentTarget.style.display = 'none';
          }}
        />
      ) : null}
    </span>
  );
}
