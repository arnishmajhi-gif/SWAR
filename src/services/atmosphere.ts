/**
 * Swar Atmosphere — a small, defensive colour + mood engine for the Now
 * Playing surfaces.
 *
 * Album artwork is sampled on a detached <canvas> so the player can tint
 * itself with the record's own colours. Third-party covers frequently block
 * pixel reads (tainted canvas), so every failure path falls back to the
 * sapphire/royal-purple house palette and never breaks playback.
 */

import type { Track } from '../types';

export type AtmosphereMood = 'acoustic' | 'energetic' | 'calm';

export interface AtmospherePalette {
  primary: string;
  secondary: string;
}

/** Sapphire-blue + royal-purple house palette used when pixels are blocked. */
export const ATMOSPHERE_FALLBACK_PALETTE: AtmospherePalette = {
  primary: '#3B82F6',
  secondary: '#7C3AED',
};

const CALM_KEYWORDS = [
  'classical',
  'orchestra',
  'orchestral',
  'piano',
  'instrumental',
  'ambient',
  'meditation',
  'audiobook',
  'audio book',
  'podcast',
  'speech',
  'story',
  'stories',
  'lullaby',
  'devotional',
  'bhajan',
  'mantra',
  'nature',
  'score',
  'chapter',
];

const ENERGETIC_KEYWORDS = [
  'electronic',
  'edm',
  'dance',
  'party',
  'remix',
  'club',
  'techno',
  'upbeat',
  'energetic',
  'workout',
  'hip hop',
  'hip-hop',
  'rap',
  'rock',
  'metal',
  'pop',
  'bhangra',
  'punjabi',
  'reels',
  'viral',
  'drill',
  'trap',
  'dubstep',
  'drum and bass',
  'dnb',
];

const ACOUSTIC_KEYWORDS = [
  'acoustic',
  'unplugged',
  'romantic',
  'love',
  'slow',
  'sad',
  'ballad',
  'lofi',
  'lo-fi',
  'soft',
  'ghazal',
  'sufi',
  'folk',
  'heartbreak',
  'breakup',
  'rain',
  'night',
  'sleep',
  'chill',
  'mellow',
  'soul',
];

function countKeywordHits(haystack: string, keywords: readonly string[]): number {
  let hits = 0;
  for (const keyword of keywords) {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(haystack)) hits += 1;
  }
  return hits;
}

/**
 * Lightweight mood inference from the metadata we already have. Audiobooks
 * and archive recordings lean calm; dance/electronic tags lean energetic;
 * everything else settles into the slow-breathing acoustic default.
 */
export function inferAtmosphereMood(track: Track | null): AtmosphereMood {
  if (!track) return 'acoustic';
  if (track.source === 'archive') return 'calm';

  const haystack = [
    track.title,
    track.album,
    track.artist,
    track.language,
    ...(track.tags ?? []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const calm = countKeywordHits(haystack, CALM_KEYWORDS);
  const energetic = countKeywordHits(haystack, ENERGETIC_KEYWORDS);
  const acoustic = countKeywordHits(haystack, ACOUSTIC_KEYWORDS);

  if (calm > energetic && calm >= acoustic) return 'calm';
  if (energetic > acoustic) return 'energetic';
  return 'acoustic';
}

/** Converts a `#rrggbb` colour into an `rgba()` string with the given alpha. */
export function hexToRgba(hex: string, alpha: number): string {
  const safe = typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#3B82F6';
  const r = parseInt(safe.slice(1, 3), 16);
  const g = parseInt(safe.slice(3, 5), 16);
  const b = parseInt(safe.slice(5, 7), 16);
  const a = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 0));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/**
 * A soft, multi-stop wash derived from the cover palette. Kept between roughly
 * 8% and 18% alpha per layer so the Midnight Villain surfaces stay readable.
 */
export function atmosphereWash(palette: AtmospherePalette, mood: AtmosphereMood): string {
  const { primary, secondary } = palette;
  if (mood === 'energetic') {
    return [
      `radial-gradient(120% 180% at 8% 0%, ${hexToRgba(primary, 0.17)} 0%, transparent 58%)`,
      `radial-gradient(130% 190% at 92% 100%, ${hexToRgba(secondary, 0.15)} 0%, transparent 62%)`,
      `linear-gradient(95deg, ${hexToRgba(primary, 0.07)} 0%, transparent 42%, ${hexToRgba(secondary, 0.08)} 100%)`,
    ].join(', ');
  }
  if (mood === 'calm') {
    return [
      `radial-gradient(90% 140% at 50% 0%, ${hexToRgba(primary, 0.14)} 0%, transparent 68%)`,
      `linear-gradient(180deg, ${hexToRgba(secondary, 0.07)} 0%, transparent 72%)`,
    ].join(', ');
  }
  return [
    `radial-gradient(110% 160% at 18% 0%, ${hexToRgba(primary, 0.16)} 0%, transparent 60%)`,
    `radial-gradient(120% 170% at 82% 100%, ${hexToRgba(secondary, 0.14)} 0%, transparent 64%)`,
  ].join(', ');
}

/** Soft ambient halo used behind cover thumbnails (via CSS `filter`). */
export function atmosphereHalo(palette: AtmospherePalette): string {
  return `drop-shadow(0 0 14px ${hexToRgba(palette.primary, 0.38)}) drop-shadow(0 0 26px ${hexToRgba(palette.secondary, 0.2)})`;
}

function loadArtwork(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('artwork unavailable'));
    img.src = src;
  });
}

interface ColorSample {
  r: number;
  g: number;
  b: number;
  count: number;
}

function tuneChannel(value: number, target: number, amount: number): number {
  return Math.round(value + (target - value) * amount);
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`;
}

/**
 * Reads a 48×48 downscale of the cover and returns two distinct, tuned accent
 * colours. Resolves null whenever the image or canvas read is blocked.
 */
export async function extractAtmospherePalette(src: string): Promise<AtmospherePalette | null> {
  if (!src) return null;
  try {
    const img = await loadArtwork(src);
    const size = 48;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);

    let pixels: Uint8ClampedArray;
    try {
      pixels = ctx.getImageData(0, 0, size, size).data;
    } catch {
      // Tainted canvas: the cover host does not send CORS headers.
      return null;
    }

    const buckets = new Map<number, ColorSample>();
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      const a = pixels[i + 3];
      if (a < 140) continue;
      if (r > 246 && g > 246 && b > 246) continue;
      if (r < 12 && g < 12 && b < 12) continue;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const entry = buckets.get(key);
      if (entry) {
        entry.r += r;
        entry.g += g;
        entry.b += b;
        entry.count += 1;
      } else {
        buckets.set(key, { r, g, b, count: 1 });
      }
    }

    const ranked = [...buckets.values()]
      .map((sample) => {
        const r = sample.r / sample.count;
        const g = sample.g / sample.count;
        const b = sample.b / sample.count;
        const max = Math.max(r, g, b) / 255;
        const min = Math.min(r, g, b) / 255;
        const saturation = max <= 0 ? 0 : (max - min) / max;
        const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        // Favour vivid mid-tones; pure black/white album art still contributes
        // but never wins over a usable accent.
        const score =
          sample.count *
          (0.35 + saturation * 1.35) *
          (0.55 + (1 - Math.abs(luminance - 0.55)) * 0.9);
        return { r, g, b, score, saturation, luminance };
      })
      .sort((a, b) => b.score - a.score);

    if (ranked.length === 0) return null;

    const tune = (color: { r: number; g: number; b: number; luminance: number }) => {
      if (color.luminance < 0.32) {
        const amount = (0.32 - color.luminance) * 0.9;
        return {
          r: tuneChannel(color.r, 255, amount),
          g: tuneChannel(color.g, 255, amount),
          b: tuneChannel(color.b, 255, amount),
        };
      }
      if (color.luminance > 0.78) {
        const amount = (color.luminance - 0.78) * 0.7;
        return {
          r: tuneChannel(color.r, 0, amount),
          g: tuneChannel(color.g, 0, amount),
          b: tuneChannel(color.b, 0, amount),
        };
      }
      return { r: color.r, g: color.g, b: color.b };
    };

    const first = ranked[0];
    const primary = tune(first);
    const secondarySample =
      ranked.find((color) => {
        const distance =
          Math.abs(color.r - first.r) + Math.abs(color.g - first.g) + Math.abs(color.b - first.b);
        return distance > 90;
      }) ?? ranked[1];
    const secondary = secondarySample ? tune(secondarySample) : null;

    return {
      primary: toHex(primary.r, primary.g, primary.b),
      secondary: secondary
        ? toHex(secondary.r, secondary.g, secondary.b)
        : ATMOSPHERE_FALLBACK_PALETTE.secondary,
    };
  } catch {
    return null;
  }
}

const paletteCache = new Map<string, Promise<AtmospherePalette | null>>();
const PALETTE_CACHE_LIMIT = 80;

/** Cached wrapper around the extractor; concurrent surfaces share one probe. */
export function loadAtmospherePalette(src?: string | null): Promise<AtmospherePalette | null> {
  if (!src) return Promise.resolve(null);
  const cached = paletteCache.get(src);
  if (cached) return cached;
  const task = extractAtmospherePalette(src).catch(() => null);
  paletteCache.set(src, task);
  if (paletteCache.size > PALETTE_CACHE_LIMIT) {
    const oldest = paletteCache.keys().next().value;
    if (oldest) paletteCache.delete(oldest);
  }
  return task;
}
