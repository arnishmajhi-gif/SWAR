import { useId } from 'react';

export interface IconProps {
  className?: string;
}

/** Original midnight brand mark: gradient disc with three rising sound ripples. */
export function BrandMark({ className = 'h-8 w-8' }: IconProps) {
  const raw = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const grad = `brand-${raw}`;
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={grad} x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#3B82F6" />
          <stop offset="0.52" stopColor="#4F6EF7" />
          <stop offset="1" stopColor="#7C3AED" />
        </linearGradient>
      </defs>
      <circle cx="20" cy="20" r="19" fill={`url(#${grad})`} />
      <circle cx="20" cy="20" r="18.1" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="0.9" />
      <path
        d="M10.6 15.6c6.1-1.9 13-0.9 18 2.3"
        fill="none"
        stroke="#F8FAFC"
        strokeWidth="2.6"
        strokeLinecap="round"
        opacity="0.96"
      />
      <path
        d="M11.9 20.5c5.2-1.5 11-0.7 15.1 1.9"
        fill="none"
        stroke="#F8FAFC"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.88"
      />
      <path
        d="M13.2 25c4.1-1.1 8.6-0.4 11.8 1.6"
        fill="none"
        stroke="#F8FAFC"
        strokeWidth="2.2"
        strokeLinecap="round"
        opacity="0.8"
      />
    </svg>
  );
}

export function HomeIcon({
  className = 'h-5 w-5',
  filled = false,
}: IconProps & { filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path
        d="M12 3.1 3.7 9.7c-.4.3-.7.8-.7 1.3V19c0 1.1.9 2 2 2h4.1c.6 0 1-.4 1-1v-4.1c0-1 .8-1.9 1.9-1.9s1.9.9 1.9 1.9V20c0 .6.4 1 1 1H19c1.1 0 2-.9 2-2v-8c0-.5-.3-1-.7-1.3L12 3.1Z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth={filled ? 0 : 1.9}
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SearchIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <circle cx="10.8" cy="10.8" r="6.6" stroke="currentColor" strokeWidth="2" />
      <path d="m16 16 4.6 4.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function LibraryIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M4.2 5.2v13.6M9.2 5.2v13.6M14.4 5.9l4.7 12.4"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function PlusIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function MinusIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path d="M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function HeartIcon({
  className = 'h-5 w-5',
  filled = true,
}: IconProps & { filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path
        d="M12 20.7c-.3 0-.6-.1-.8-.3C9.7 19 4 14.6 4 9.4 4 6.4 6.2 4.3 9 4.3c1.3 0 2.5.6 3 1.5.5-.9 1.7-1.5 3-1.5 2.8 0 5 2.1 5 5.1 0 5.2-5.7 9.6-7.2 10.9-.2.3-.5.4-.8.4Z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth={filled ? 0 : 1.9}
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PlayIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path
        d="M7.2 5.3c0-.9 1-1.4 1.7-1l10.4 6.8c.7.4.7 1.4 0 1.8L8.9 19.7c-.7.5-1.7 0-1.7-.9V5.3Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function PauseIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <rect x="6" y="4.6" width="4.2" height="14.8" rx="1.3" fill="currentColor" />
      <rect x="13.8" y="4.6" width="4.2" height="14.8" rx="1.3" fill="currentColor" />
    </svg>
  );
}

export function PreviousIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <rect x="4.8" y="5.2" width="2.4" height="13.6" rx="1.2" fill="currentColor" />
      <path
        d="M18.6 5.5 9.9 11.2c-.6.4-.6 1.2 0 1.6l8.7 5.7c.7.5 1.7 0 1.7-.8V6.3c0-.8-1-1.3-1.7-.8Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function NextIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <rect x="16.8" y="5.2" width="2.4" height="13.6" rx="1.2" fill="currentColor" />
      <path
        d="M5.4 5.5l8.7 5.7c.6.4.6 1.2 0 1.6l-8.7 5.7c-.7.5-1.7 0-1.7-.8V6.3c0-.8 1-1.3 1.7-.8Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function ShuffleIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M16.5 3.5 20.5 7.5 16.5 11.5M4 19 20 5M20.5 16.5 16.5 20.5 20.5 16.5ZM4 5l4.6 4.6M15 15l5.5 5.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function RepeatIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M17 3.5 20.5 7 17 10.5M3.5 11.2V9.8a2.8 2.8 0 0 1 2.8-2.8h13.9M7 20.5 3.5 17 7 13.5M20.5 12.8v1.4a2.8 2.8 0 0 1-2.8 2.8H3.8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function RepeatOneIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M17 3.5 20.5 7 17 10.5M3.5 11.2V9.8a2.8 2.8 0 0 1 2.8-2.8h13.9M7 20.5 3.5 17 7 13.5M20.5 12.8v1.4a2.8 2.8 0 0 1-2.8 2.8H3.8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text
        x="12"
        y="15.6"
        textAnchor="middle"
        fontSize="8.4"
        fontWeight="800"
        fill="currentColor"
        fontFamily="inherit"
      >
        1
      </text>
    </svg>
  );
}

export function QueueIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path
        d="M4 6.2h11.5M4 11.8h8.5M4 17.4h6.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path d="M16.6 12.8v6.6c0 .6.6.9 1.1.6l5-3.3c.4-.3.4-.9 0-1.2l-5-3.3c-.5-.3-1.1 0-1.1.6Z" fill="currentColor" />
    </svg>
  );
}

export function VolumeHighIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path
        d="M3.2 9.3h3.4L11.4 5c.5-.4 1.3 0 1.3.7v12.6c0 .7-.8 1.1-1.3.7l-4.8-4.3H3.2c-.6 0-1-.4-1-1v-3.4c0-.6.4-1 1-1Z"
        fill="currentColor"
      />
      <path
        d="M15.4 9.1a4.2 4.2 0 0 1 0 5.8M18.1 6.5a8 8 0 0 1 0 11"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function VolumeLowIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path
        d="M3.2 9.3h3.4L11.4 5c.5-.4 1.3 0 1.3.7v12.6c0 .7-.8 1.1-1.3.7l-4.8-4.3H3.2c-.6 0-1-.4-1-1v-3.4c0-.6.4-1 1-1Z"
        fill="currentColor"
      />
      <path
        d="M15.4 9.1a4.2 4.2 0 0 1 0 5.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function VolumeMuteIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path
        d="M3.2 9.3h3.4L11.4 5c.5-.4 1.3 0 1.3.7v12.6c0 .7-.8 1.1-1.3.7l-4.8-4.3H3.2c-.6 0-1-.4-1-1v-3.4c0-.6.4-1 1-1Z"
        fill="currentColor"
      />
      <path
        d="m15.4 9.2 5 5.6M20.4 9.2l-5 5.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ClockIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="8.4" stroke="currentColor" strokeWidth="1.8" />
      <path d="M12 7.6V12l3 1.9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ChevronLeftIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path d="M14.5 5.5 8 12l6.5 6.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ChevronRightIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path d="M9.5 5.5 16 12l-6.5 6.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ChevronDownIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path d="M5.5 9.5 12 16l6.5-6.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ChevronUpIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path d="M5.5 14.5 12 8l6.5 6.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function XIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

export function CheckIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path d="m5 12.5 4.6 4.5L19 6.8" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function DotsIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <circle cx="5.5" cy="12" r="1.8" fill="currentColor" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1.8" fill="currentColor" />
    </svg>
  );
}

export function MusicNoteIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M9.5 17.5V6.3l9-2v10.9"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <ellipse cx="6.7" cy="17.6" rx="2.8" ry="2.4" fill="currentColor" />
      <ellipse cx="15.7" cy="15.4" rx="2.8" ry="2.4" fill="currentColor" />
    </svg>
  );
}

export function ListPlusIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M4 6.5h11M4 12h11M4 17.5h7M18.5 12.5v7M15 16h7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function SparkleIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path
        d="M11 3.2c.5 4.6 3.8 7.9 8.4 8.4v.8c-4.6.5-7.9 3.8-8.4 8.4h-.8c-.5-4.6-3.8-7.9-8.4-8.4v-.8c4.6-.5 7.9-3.8 8.4-8.4h.8Z"
        fill="currentColor"
      />
      <path d="M18.6 3.2c.2 1.9 1.5 3.2 3.4 3.4-1.9.2-3.2 1.5-3.4 3.4-.2-1.9-1.5-3.2-3.4-3.4 1.9-.2 3.2-1.5 3.4-3.4Z" fill="currentColor" opacity="0.75" />
    </svg>
  );
}

export function UserIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <circle cx="12" cy="8.2" r="3.8" stroke="currentColor" strokeWidth="1.9" />
      <path
        d="M4.6 20c.7-3.5 3.6-5.7 7.4-5.7s6.7 2.2 7.4 5.7"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function RadioIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
      <path
        d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a9.9 9.9 0 0 0 0 14M19 5a9.9 9.9 0 0 1 0 14"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ExpandIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M7.5 14.5 12 10l4.5 4.5M7.5 9.5 12 5l4.5 4.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Microphone — opens the live-synced lyrics panel. */
export function MicIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <rect x="9" y="3" width="6" height="11" rx="3" stroke="currentColor" strokeWidth="1.9" />
      <path
        d="M5.5 11.2a6.5 6.5 0 0 0 13 0M12 17.7V21M8.8 21h6.4"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Karaoke Mode — vocal/instrumental isolation badge (stylised K + wave bars). */
export function KaraokeIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <rect x="3" y="4" width="18" height="16" rx="4.5" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M7.6 8.2v7.6M7.6 12l3.3-3.8M7.6 12l3.5 3.8"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M14.4 9.4v5.2M17.4 10.6v2.8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Swar Atmosphere — ambient album glow on the player surfaces. */
export function AtmosphereIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="3.1" stroke="currentColor" strokeWidth="1.9" />
      <path
        d="M12 3.4v2.1M12 18.5v2.1M3.4 12h2.1M18.5 12h2.1M5.9 5.9l1.5 1.5M16.6 16.6l1.5 1.5M18.1 5.9l-1.5 1.5M7.4 16.6l-1.5 1.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Crescent moon — sleep timer. */
export function MoonIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M20.2 14.4A8.4 8.4 0 0 1 9.6 3.8a8.5 8.5 0 1 0 10.6 10.6Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="M17.2 4.2v3M15.7 5.7h3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Three-band sliders — equalizer & audio effects. */
export function SlidersIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M5 4v6m0 4v6M12 4v3m0 4v9M19 4v9m0 4v3"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <circle cx="5" cy="12" r="2" fill="currentColor" />
      <circle cx="12" cy="9" r="2" fill="currentColor" />
      <circle cx="19" cy="15" r="2" fill="currentColor" />
    </svg>
  );
}

/** Lightning bolt — playback speed. */
export function BoltIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M13.2 2.5 5.4 13.2h5.2l-1 8.3 8-11.1h-5.3l.9-7.9Z" />
    </svg>
  );
}

/** Multicolour Google "G" — used by the sign-in buttons. */
export function GoogleIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.95-2.91l-3.88-3c-1.08.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.27v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.28a7.2 7.2 0 0 1 0-4.56v-3.1H1.27a12 12 0 0 0 0 10.76l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.6 4.58 1.79l3.44-3.44A11.94 11.94 0 0 0 12 0 12 12 0 0 0 1.27 6.62l4 3.1C6.22 6.86 8.87 4.75 12 4.75Z"
      />
    </svg>
  );
}

/** Cloud — cloud sync status. */
export function CloudIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M7.2 18.5h9.9a4 4 0 0 0 .7-7.94A6 6 0 0 0 6.2 9.4a4.6 4.6 0 0 0 1 9.1Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="m9.2 13.7 2 2 3.7-3.9"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Arrow leaving a doorway — sign out. */
export function SignOutIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M10 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20H10"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M14.5 8 19 12l-4.5 4M19 12H9.5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Download tray with a downward arrow — Import Playlist. */
export function ImportIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M12 3.5v11m0 0-4-4m4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4.5 15.5v2.3A2.7 2.7 0 0 0 7.2 20.5h9.6a2.7 2.7 0 0 0 2.7-2.7v-2.3"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Clipboard — one-tap paste from clipboard. */
export function ClipboardIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <rect x="5" y="4.5" width="14" height="16" rx="2.5" stroke="currentColor" strokeWidth="1.9" />
      <path
        d="M9 4.5V3.8A1.3 1.3 0 0 1 10.3 2.5h3.4A1.3 1.3 0 0 1 15 3.8v.7H9Z"
        fill="currentColor"
      />
      <path
        d="M8.5 10.5h7M8.5 14h7M8.5 17.5h4"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Upward arrow out of a tray — upload CSV / text file. */
export function UploadIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M12 16V5m0 0L8 9m4-4 4 4"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4.5 15.5v2.3A2.7 2.7 0 0 0 7.2 20.5h9.6a2.7 2.7 0 0 0 2.7-2.7v-2.3"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Vertical three-dot overflow menu — playlist actions. */
export function MoreVerticalIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <circle cx="12" cy="5.4" r="1.9" fill="currentColor" />
      <circle cx="12" cy="12" r="1.9" fill="currentColor" />
      <circle cx="12" cy="18.6" r="1.9" fill="currentColor" />
    </svg>
  );
}

/** Downward arrow into a tray — save for offline listening. */
export function DownloadIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M12 3.8v10.6M7.6 10.2 12 14.6l4.4-4.4M4.5 19.8h15"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Cloud with a slash — shown when the device has no connection. */
export function CloudOffIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M4 4l16 16M8.3 6.7A5.6 5.6 0 0 1 17.7 10a4 4 0 0 1 1.8 7.3M16.8 17.6H7.2a4.1 4.1 0 0 1-1-8.1"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Trash can — delete playlist. */
export function TrashIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M4.5 7h15M9.4 7V5.4A1.4 1.4 0 0 1 10.8 4h2.4a1.4 1.4 0 0 1 1.4 1.4V7M6.6 7l.8 11.3A2 2 0 0 0 9.4 20h5.2a2 2 0 0 0 2-1.7L17.4 7M10 11.2v5M14 11.2v5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Picture frame — change playlist cover. */
export function ImageIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.6" stroke="currentColor" strokeWidth="1.9" />
      <circle cx="8.6" cy="9.6" r="1.5" fill="currentColor" />
      <path
        d="m4.2 17.2 4.4-4.4 3.2 3.2 2.9-2.9 4.9 4.6"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Gear — Settings. */
export function SettingsIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M12 8.4a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2Z"
        stroke="currentColor"
        strokeWidth="1.9"
      />
      <path
        d="M19.1 13.4a7.4 7.4 0 0 0 0-2.8l1.8-1.4-1.8-3.1-2.2.9a7.5 7.5 0 0 0-2.4-1.4L14.1 3h-3.6l-.4 2.6a7.5 7.5 0 0 0-2.4 1.4l-2.2-.9-1.8 3.1 1.8 1.4a7.4 7.4 0 0 0 0 2.8l-1.8 1.4 1.8 3.1 2.2-.9a7.5 7.5 0 0 0 2.4 1.4l.4 2.6h3.6l.4-2.6a7.5 7.5 0 0 0 2.4-1.4l2.2.9 1.8-3.1-1.8-1.4Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Camera — upload profile photo. */
export function CameraIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M4.2 8.2h2.7l1.3-2h7.6l1.3 2h2.7a1.7 1.7 0 0 1 1.7 1.7v8a1.7 1.7 0 0 1-1.7 1.7H4.2a1.7 1.7 0 0 1-1.7-1.7v-8a1.7 1.7 0 0 1 1.7-1.7Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="13.4" r="3.3" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

/** Pencil — edit profile information. */
export function PencilIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="m14.6 5.1 4.3 4.3M4.5 19.5l1-4.4L15.8 4.8a1.6 1.6 0 0 1 2.2 0l1.2 1.2a1.6 1.6 0 0 1 0 2.2L8.9 18.5l-4.4 1Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Shield — security & privacy. */
export function ShieldIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M12 3.2 19 6v5.3c0 4.3-2.8 7.7-7 9.5-4.2-1.8-7-5.2-7-9.5V6l7-2.8Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="m9.1 12 2 2 3.8-3.8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Globe — language & region. */
export function GlobeIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="8.8" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M3.4 12h17.2M12 3.2c2.4 2.4 3.6 5.4 3.6 8.8s-1.2 6.4-3.6 8.8c-2.4-2.4-3.6-5.4-3.6-8.8S9.6 5.6 12 3.2Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Keyboard — keyboard shortcuts. */
export function KeyboardIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <rect x="2.6" y="6" width="18.8" height="12" rx="2.2" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M6.2 9.6h.01M9.5 9.6h.01M12.8 9.6h.01M16.1 9.6h.01M18.2 9.6h.01M6.2 12.6h.01M9.5 12.6h.01M12.8 12.6h.01M16.1 12.6h.01M8 15.4h8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Circular restore arrow — bring back a deleted playlist. */
export function RotateCcwIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M4.6 11.2a7.6 7.6 0 1 1 2.1 6.2M4.4 5.6v5.6h5.6"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Arrow leaving a square — open the source app. */
export function ExternalLinkIcon({ className = 'h-5 w-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true" focusable="false">
      <path
        d="M13.5 4.5h6v6M19 5l-8.2 8.2"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M18.5 14v3.8a2.2 2.2 0 0 1-2.2 2.2H6.7a2.2 2.2 0 0 1-2.2-2.2V8.2A2.2 2.2 0 0 1 6.7 6h3.8"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}
