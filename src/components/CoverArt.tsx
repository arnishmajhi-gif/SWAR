import { useEffect, useId, useState, type ReactNode } from 'react';
import type { Art, ArtKind } from '../types';

export interface Palette {
  bg1: string;
  bg2: string;
  primary: string;
  secondary: string;
  glow: string;
  ink: string;
}

/** Eight moody, executive palettes — deep navy, indigo, cobalt and violet. */
export const PALETTES: Palette[] = [
  { bg1: '#050916', bg2: '#0D1738', primary: '#1D4ED8', secondary: '#4338CA', glow: '#60A5FA', ink: '#DBEAFE' },
  { bg1: '#090818', bg2: '#1A1238', primary: '#6D28D9', secondary: '#3730A3', glow: '#A78BFA', ink: '#EDE9FE' },
  { bg1: '#050F1F', bg2: '#0B2247', primary: '#1E40AF', secondary: '#2563EB', glow: '#93C5FD', ink: '#DBEAFE' },
  { bg1: '#0A0F1F', bg2: '#1B2444', primary: '#3B4FA8', secondary: '#5B5BD6', glow: '#C7D2FE', ink: '#E0E7FF' },
  { bg1: '#0D0916', bg2: '#241433', primary: '#5B21B6', secondary: '#312E81', glow: '#C4B5FD', ink: '#EDE9FE' },
  { bg1: '#050D1E', bg2: '#0D1B3A', primary: '#1E3A8A', secondary: '#4338CA', glow: '#93C5FD', ink: '#DBEAFE' },
  { bg1: '#08090F', bg2: '#16122E', primary: '#312E81', secondary: '#6D28D9', glow: '#A5B4FC', ink: '#E0E7FF' },
  { bg1: '#070B1C', bg2: '#101B46', primary: '#1E3A8A', secondary: '#5B21B6', glow: '#93C5FD', ink: '#DBEAFE' },
];

export function getPalette(index: number): Palette {
  return PALETTES[((index % PALETTES.length) + PALETTES.length) % PALETTES.length];
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Backdrop wash for detail heroes, derived from the artwork palette. */
export function heroGradient(art?: Art | null): string {
  const safe = art ?? { kind: 'waves' as const, palette: 0 };
  if (safe.kind === 'liked') {
    return 'linear-gradient(180deg, rgba(59,130,246,0.44) 0%, rgba(124,58,237,0.28) 40%, rgba(18,21,33,0) 100%)';
  }
  const p = getPalette(safe.palette);
  return `linear-gradient(180deg, ${hexToRgba(p.primary, 0.46)} 0%, ${hexToRgba(p.secondary, 0.26)} 42%, rgba(18,21,33,0) 100%)`;
}

export interface CoverArtProps {
  art?: Art | null;
  className?: string;
  /** When set, the artwork is exposed as an image with this accessible name. */
  label?: string;
  /** Clean initials shown when no remote photo exists or the image fails. */
  fallbackInitials?: string;
}

const FALLBACK_ART: Art = { kind: 'waves', palette: 0 };

/**
 * Renders the real remote artwork URL when `art.src` is present and falls back
 * to the original local midnight SVG (palette + geometry) if the image fails.
 */
export function CoverArt({ art, className = '', label, fallbackInitials }: CoverArtProps) {
  const safeArt = art ?? FALLBACK_ART;
  const raw = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const id = (name: string) => `${name}-${raw}`;
  const url = (name: string) => `url(#${id(name)})`;
  const p = getPalette(safeArt.palette);
  const isLiked = safeArt.kind === 'liked';
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [safeArt.src]);

  if (safeArt.src && !imageFailed) {
    return (
      <img
        src={safeArt.src}
        alt={label ?? ''}
        role={label ? 'img' : undefined}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setImageFailed(true)}
        className={`block h-full w-full select-none object-cover ${className}`}
      />
    );
  }

  if (fallbackInitials) {
    return (
      <svg
        viewBox="0 0 320 320"
        className={`block h-full w-full select-none ${className}`}
        preserveAspectRatio="xMidYMid slice"
        role={label ? 'img' : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
        focusable="false"
      >
        <defs>
          <linearGradient id={id('initialBg')} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0D1738" />
            <stop offset="0.55" stopColor="#1A1238" />
            <stop offset="1" stopColor="#0B2247" />
          </linearGradient>
          <linearGradient id={id('initialGlow')} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#60A5FA" />
            <stop offset="0.5" stopColor="#4F6EF7" />
            <stop offset="1" stopColor="#A78BFA" />
          </linearGradient>
        </defs>
        <rect width="320" height="320" fill={url('initialBg')} />
        <circle cx="66" cy="54" r="132" fill={url('initialGlow')} opacity="0.24" />
        <circle cx="258" cy="272" r="112" fill="#7C3AED" opacity="0.2" />
        <circle cx="160" cy="160" r="118" fill="none" stroke="#FFFFFF" strokeOpacity="0.1" strokeWidth="1.4" />
        <text
          x="160"
          y="164"
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="116"
          fontWeight="800"
          letterSpacing="2"
          fill={url('initialGlow')}
          fontFamily="inherit"
        >
          {fallbackInitials.slice(0, 2).toUpperCase()}
        </text>
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 320 320"
      className={`block h-full w-full select-none ${className}`}
      preserveAspectRatio="xMidYMid slice"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <defs>
        <linearGradient id={id('bg')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={isLiked ? '#172554' : p.bg1} />
          <stop offset="0.55" stopColor={isLiked ? '#1E3A8A' : p.bg2} />
          <stop offset="1" stopColor={isLiked ? '#3B0764' : p.bg1} />
        </linearGradient>
        <linearGradient id={id('a')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={p.glow} />
          <stop offset="0.45" stopColor={p.primary} />
          <stop offset="1" stopColor={p.secondary} />
        </linearGradient>
        <linearGradient id={id('b')} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={p.secondary} />
          <stop offset="0.5" stopColor={p.primary} />
          <stop offset="1" stopColor={p.glow} />
        </linearGradient>
        <linearGradient id={id('fade')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={p.ink} stopOpacity="0.28" />
          <stop offset="0.45" stopColor={p.ink} stopOpacity="0" />
          <stop offset="1" stopColor={p.bg1} stopOpacity="0.72" />
        </linearGradient>
        <radialGradient id={id('glow')} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor={p.glow} stopOpacity="0.78" />
          <stop offset="0.45" stopColor={p.primary} stopOpacity="0.42" />
          <stop offset="1" stopColor={p.primary} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id('vignette')} cx="50%" cy="42%" r="78%">
          <stop offset="0.55" stopColor="#020617" stopOpacity="0" />
          <stop offset="1" stopColor="#020617" stopOpacity="0.58" />
        </radialGradient>
        <linearGradient id={id('sheen')} x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.14" />
          <stop offset="0.38" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={id('liked')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2563EB" />
          <stop offset="0.5" stopColor="#4F6EF7" />
          <stop offset="1" stopColor="#7C3AED" />
        </linearGradient>
        <linearGradient id={id('likedInk')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#DBEAFE" />
        </linearGradient>
      </defs>

      <rect width="320" height="320" fill={isLiked ? url('liked') : url('bg')} />
      {isLiked ? (
        <LikedArt url={url} />
      ) : (
        <>
          {renderKind(safeArt.kind, p, url)}
          <rect width="320" height="320" fill={url('vignette')} />
          <rect width="320" height="320" fill={url('sheen')} />
        </>
      )}
    </svg>
  );
}

type UrlFn = (name: string) => string;

function LikedArt({ url }: { url: UrlFn }): ReactNode {
  return (
    <>
      <circle cx="60" cy="34" r="130" fill={url('glow')} opacity="0.5" />
      <circle cx="160" cy="160" r="132" fill="none" stroke="#FFFFFF" strokeOpacity="0.14" strokeWidth="1.2" />
      <circle cx="160" cy="160" r="104" fill="none" stroke="#FFFFFF" strokeOpacity="0.1" strokeWidth="1" strokeDasharray="3 8" />
      <ellipse cx="160" cy="284" rx="120" ry="26" fill="#020617" opacity="0.35" />
      <g transform="translate(92 86) scale(5.65)">
        <path
          d="M12 20.7c-.3 0-.6-.1-.8-.3C9.7 19 4 14.6 4 9.4 4 6.4 6.2 4.3 9 4.3c1.3 0 2.5.6 3 1.5.5-.9 1.7-1.5 3-1.5 2.8 0 5 2.1 5 5.1 0 5.2-5.7 9.6-7.2 10.9-.2.3-.5.4-.8.4Z"
          fill={url('likedInk')}
        />
      </g>
      <path d="M36 280c40-14 80-14 120 0s80 14 128-4" fill="none" stroke="#FFFFFF" strokeOpacity="0.2" strokeWidth="1.5" strokeLinecap="round" />
      <rect width="320" height="320" fill={url('sheen')} />
    </>
  );
}

function renderKind(kind: ArtKind, p: Palette, url: UrlFn): ReactNode {
  switch (kind) {
    case 'eclipse':
      return (
        <>
          <circle cx="160" cy="150" r="150" fill={url('glow')} />
          <circle cx="160" cy="150" r="116" fill="none" stroke={p.ink} strokeOpacity="0.14" strokeWidth="1" />
          <circle cx="160" cy="150" r="100" fill="none" stroke={p.ink} strokeOpacity="0.26" strokeWidth="1" strokeDasharray="2 7" />
          <circle cx="160" cy="150" r="84" fill="none" stroke={url('b')} strokeWidth="26" />
          <circle cx="160" cy="150" r="84" fill="none" stroke={p.ink} strokeOpacity="0.35" strokeWidth="1" />
          <circle cx="160" cy="150" r="67" fill={p.bg1} opacity="0.9" />
          <path d="M160 14v14M160 272v14M24 150h14M282 150h14" stroke={p.ink} strokeOpacity="0.35" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="242" cy="66" r="2.2" fill={p.ink} opacity="0.7" />
          <circle cx="70" cy="236" r="1.6" fill={p.ink} opacity="0.5" />
          <circle cx="256" cy="232" r="1.4" fill={p.ink} opacity="0.55" />
        </>
      );
    case 'monolith':
      return (
        <>
          <ellipse cx="160" cy="270" rx="150" ry="38" fill={url('glow')} />
          <path d="M0 250h320" stroke={p.ink} strokeOpacity="0.12" strokeWidth="1" />
          <circle cx="64" cy="72" r="1.8" fill={p.ink} opacity="0.55" />
          <circle cx="260" cy="92" r="1.4" fill={p.ink} opacity="0.45" />
          <circle cx="238" cy="44" r="1.8" fill={p.ink} opacity="0.4" />
          <rect x="110" y="42" width="100" height="216" rx="12" fill={url('a')} />
          <rect x="110" y="42" width="100" height="216" rx="12" fill={url('fade')} />
          <rect x="110.75" y="42.75" width="98.5" height="214.5" rx="11.3" fill="none" stroke={p.ink} strokeOpacity="0.24" strokeWidth="1.2" />
          <rect x="122" y="56" width="2" height="188" rx="1" fill={p.ink} opacity="0.4" />
          <path d="M134 112h52M134 126h34M134 140h44" stroke={p.ink} strokeOpacity="0.3" strokeWidth="2.2" strokeLinecap="round" />
          <rect x="134" y="204" width="52" height="34" rx="5" fill={p.bg1} opacity="0.4" />
          <path d="M142 221h36" stroke={p.ink} strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" />
        </>
      );
    case 'waves': {
      const lines = [0, 1, 2, 3, 4, 5];
      return (
        <>
          <circle cx="236" cy="86" r="86" fill={url('glow')} opacity="0.8" />
          <circle cx="236" cy="86" r="34" fill={url('a')} opacity="0.9" />
          <circle cx="236" cy="86" r="48" fill="none" stroke={p.ink} strokeOpacity="0.22" strokeWidth="1" />
          <path d="M-10 260 C 52 226 104 290 172 258 C 228 232 274 268 332 244 V 320 H -10 Z" fill={url('a')} opacity="0.32" />
          {lines.map((i) => {
            const y = 140 + i * 27;
            return (
              <path
                key={i}
                d={`M-12 ${y} C 46 ${y - 46} 98 ${y + 46} 168 ${y} C 228 ${y - 38} 272 ${y + 30} 336 ${y - 14}`}
                fill="none"
                stroke={i % 2 === 0 ? url('a') : url('b')}
                strokeWidth={i === 1 ? 3.4 : 1.8}
                strokeLinecap="round"
                opacity={0.34 + i * 0.09}
              />
            );
          })}
        </>
      );
    }
    case 'rings':
      return (
        <>
          <circle cx="160" cy="160" r="150" fill={url('glow')} opacity="0.75" />
          <g transform="rotate(-24 160 160)">
            <circle cx="160" cy="160" r="122" fill="none" stroke={url('a')} strokeWidth="2" strokeOpacity="0.7" />
            <circle cx="160" cy="160" r="100" fill="none" stroke={p.ink} strokeOpacity="0.22" strokeWidth="1" strokeDasharray="5 9" />
            <circle cx="160" cy="160" r="78" fill="none" stroke={url('b')} strokeWidth="10" />
            <circle cx="160" cy="160" r="58" fill="none" stroke={url('a')} strokeWidth="2.4" strokeOpacity="0.8" />
            <path d="M160 138a42 42 0 1 1-36 20" fill="none" stroke={p.ink} strokeWidth="4" strokeLinecap="round" opacity="0.75" />
          </g>
          <circle cx="160" cy="160" r="20" fill={url('a')} />
          <circle cx="160" cy="160" r="8" fill={p.bg1} opacity="0.65" />
          <circle cx="252" cy="82" r="5" fill={url('liked')} />
          <circle cx="252" cy="82" r="11" fill="none" stroke={p.ink} strokeOpacity="0.3" strokeWidth="1" />
        </>
      );
    case 'grid':
      return (
        <>
          <circle cx="160" cy="152" r="104" fill={url('glow')} opacity="0.9" />
          <circle cx="160" cy="152" r="64" fill={url('a')} />
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x="88" y={138 + i * 13} width="144" height={2.5 + i * 1.3} fill={p.bg1} opacity="0.9" />
          ))}
          <path d="M0 204h320" stroke={p.glow} strokeWidth="1.6" strokeOpacity="0.65" />
          <ellipse cx="160" cy="204" rx="140" ry="12" fill={url('glow')} opacity="0.55" />
          {[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((i) => (
            <path key={i} d={`M160 204 L ${160 + i * 74} 326`} stroke={url('a')} strokeWidth="1.3" strokeOpacity="0.6" />
          ))}
          {[214, 228, 246, 268, 294].map((y) => (
            <path key={y} d={`M0 ${y}h320`} stroke={url('b')} strokeWidth="1.2" strokeOpacity="0.5" />
          ))}
          <circle cx="58" cy="54" r="1.7" fill={p.ink} opacity="0.6" />
          <circle cx="94" cy="86" r="1.3" fill={p.ink} opacity="0.45" />
          <circle cx="262" cy="60" r="1.8" fill={p.ink} opacity="0.55" />
          <circle cx="228" cy="88" r="1.2" fill={p.ink} opacity="0.4" />
        </>
      );
    case 'prism':
      return (
        <>
          <circle cx="248" cy="72" r="104" fill={url('glow')} opacity="0.6" />
          <g transform="rotate(-30 160 160)">
            <rect x="-60" y="58" width="480" height="46" fill={url('a')} opacity="0.9" />
            <rect x="-60" y="118" width="480" height="18" fill={url('b')} opacity="0.75" />
            <rect x="-60" y="148" width="480" height="5" fill={p.ink} opacity="0.5" />
            <rect x="-60" y="166" width="480" height="56" fill={url('b')} opacity="0.38" />
            <rect x="-60" y="236" width="480" height="86" fill={url('a')} opacity="0.52" />
            <rect x="-60" y="246" width="480" height="2" fill={p.ink} opacity="0.35" />
          </g>
          <circle cx="214" cy="96" r="34" fill="none" stroke={p.ink} strokeOpacity="0.4" strokeWidth="1.4" />
          <circle cx="214" cy="96" r="12" fill={p.ink} opacity="0.5" />
          <circle cx="76" cy="246" r="2" fill={p.ink} opacity="0.6" />
        </>
      );
    case 'aurora':
      return (
        <>
          <ellipse cx="100" cy="112" rx="200" ry="68" transform="rotate(-24 100 112)" fill={url('glow')} />
          <ellipse cx="226" cy="188" rx="196" ry="62" transform="rotate(-24 226 188)" fill={url('glow')} opacity="0.65" />
          <ellipse cx="124" cy="182" rx="170" ry="38" transform="rotate(-24 124 182)" fill={url('a')} opacity="0.55" />
          <path d="M22 84c62-44 118-10 170 14s84 22 110 4" fill="none" stroke={url('b')} strokeWidth="1.6" opacity="0.7" />
          <path d="M42 220c72-36 128-2 184 10s58-2 76-14" fill="none" stroke={url('a')} strokeWidth="2" opacity="0.65" />
          <path d="M0 282 C 56 250 112 276 168 268 C 226 260 274 244 320 264 V 320 H 0 Z" fill={p.bg1} opacity="0.82" />
          <path d="M0 282 C 56 250 112 276 168 268 C 226 260 274 244 320 264" fill="none" stroke={p.ink} strokeOpacity="0.28" strokeWidth="1.2" />
          <circle cx="62" cy="62" r="1.8" fill={p.ink} opacity="0.7" />
          <circle cx="270" cy="88" r="1.4" fill={p.ink} opacity="0.55" />
          <circle cx="202" cy="42" r="1.2" fill={p.ink} opacity="0.5" />
        </>
      );
    case 'skyline': {
      const bars = [
        { x: 22, w: 24, h: 96 },
        { x: 52, w: 20, h: 168 },
        { x: 78, w: 28, h: 126 },
        { x: 112, w: 22, h: 224 },
        { x: 140, w: 26, h: 152 },
        { x: 172, w: 20, h: 190 },
        { x: 198, w: 28, h: 142 },
        { x: 232, w: 22, h: 246 },
        { x: 260, w: 24, h: 176 },
        { x: 288, w: 16, h: 112 },
      ];
      const base = 278;
      return (
        <>
          <circle cx="236" cy="78" r="98" fill={url('glow')} opacity="0.8" />
          <circle cx="242" cy="70" r="30" fill={url('b')} />
          <circle cx="242" cy="70" r="44" fill="none" stroke={p.ink} strokeOpacity="0.22" strokeWidth="1" />
          {bars.map((b, i) => {
            const y = base - b.h;
            return (
              <g key={b.x}>
                <rect x={b.x} y={y} width={b.w} height={b.h} rx="2.5" fill={i % 2 === 0 ? url('a') : url('b')} opacity={0.55 + (i % 3) * 0.14} />
                <rect x={b.x} y={y} width={b.w} height={b.h} rx="2.5" fill={url('fade')} opacity="0.7" />
                <rect x={b.x + 4} y={base + 2} width={b.w} height={Math.min(26, b.h * 0.14)} rx="2" fill={p.primary} opacity="0.16" />
              </g>
            );
          })}
          <polyline
            points={bars.map((b) => `${b.x + b.w / 2},${base - b.h - 14 - (b.x % 5) * 3}`).join(' ')}
            fill="none"
            stroke={p.glow}
            strokeWidth="2"
            strokeOpacity="0.8"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {bars.map((b) => (
            <circle key={`d-${b.x}`} cx={b.x + b.w / 2} cy={base - b.h - 14 - (b.x % 5) * 3} r="2.4" fill={p.ink} opacity="0.8" />
          ))}
          <path d={`M0 ${base}h320`} stroke={p.ink} strokeOpacity="0.3" strokeWidth="1" />
        </>
      );
    }
    case 'orbit':
      return (
        <>
          <circle cx="160" cy="160" r="150" fill={url('glow')} opacity="0.7" />
          {[0, 60, 120].map((deg) => (
            <ellipse key={deg} cx="160" cy="160" rx="126" ry="44" transform={`rotate(${deg} 160 160)`} fill="none" stroke={url('b')} strokeWidth="1.8" opacity="0.65" />
          ))}
          <circle cx="160" cy="160" r="56" fill={url('a')} />
          <circle cx="143" cy="142" r="20" fill={p.ink} opacity="0.22" />
          <circle cx="160" cy="160" r="56" fill="none" stroke={p.ink} strokeOpacity="0.3" strokeWidth="1" />
          <circle cx="270" cy="112" r="8" fill={url('b')} />
          <circle cx="74" cy="234" r="5" fill={p.ink} opacity="0.8" />
          <circle cx="96" cy="108" r="3.4" fill={url('b')} />
          <circle cx="216" cy="252" r="2.6" fill={p.ink} opacity="0.65" />
        </>
      );
    case 'bloom':
      return (
        <>
          <circle cx="160" cy="160" r="146" fill={url('glow')} opacity="0.72" />
          <g>
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <ellipse key={deg} cx="160" cy="160" rx="48" ry="112" transform={`rotate(${deg} 160 160)`} fill={url('a')} opacity="0.52" stroke={p.ink} strokeOpacity="0.2" strokeWidth="1" />
            ))}
            {[30, 90, 150].map((deg) => (
              <ellipse key={deg} cx="160" cy="160" rx="28" ry="76" transform={`rotate(${deg} 160 160)`} fill={url('b')} opacity="0.55" />
            ))}
          </g>
          <circle cx="160" cy="160" r="24" fill={url('b')} />
          <circle cx="160" cy="160" r="24" fill="none" stroke={p.ink} strokeOpacity="0.5" strokeWidth="1.2" />
          <circle cx="160" cy="160" r="108" fill="none" stroke={p.ink} strokeOpacity="0.2" strokeWidth="1" strokeDasharray="2 8" />
          <circle cx="252" cy="72" r="2" fill={p.ink} opacity="0.7" />
          <circle cx="64" cy="246" r="1.6" fill={p.ink} opacity="0.6" />
        </>
      );
    case 'liked':
    default:
      return null;
  }
}
