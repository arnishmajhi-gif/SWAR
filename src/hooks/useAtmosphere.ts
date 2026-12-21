import { useEffect, useMemo, useState } from 'react';
import type { Track } from '../types';
import {
  ATMOSPHERE_FALLBACK_PALETTE,
  inferAtmosphereMood,
  loadAtmospherePalette,
  type AtmosphereMood,
  type AtmospherePalette,
} from '../services/atmosphere';

export interface AtmosphereState {
  mood: AtmosphereMood;
  palette: AtmospherePalette;
}

/**
 * Resolves the current track's atmosphere. Mood is inferred synchronously from
 * metadata; cover colours arrive asynchronously and fall back to the house
 * sapphire/purple palette whenever the artwork cannot be sampled.
 */
export function useAtmosphere(
  track: Track | null,
  artworkSrc?: string | null,
): AtmosphereState {
  const mood = useMemo(() => inferAtmosphereMood(track), [track]);
  const [palette, setPalette] = useState<AtmospherePalette>(ATMOSPHERE_FALLBACK_PALETTE);

  useEffect(() => {
    let cancelled = false;
    const src = artworkSrc || track?.artwork || null;
    if (!src) {
      setPalette(ATMOSPHERE_FALLBACK_PALETTE);
      return () => {
        cancelled = true;
      };
    }
    void loadAtmospherePalette(src).then((next) => {
      if (!cancelled) setPalette(next ?? ATMOSPHERE_FALLBACK_PALETTE);
    });
    return () => {
      cancelled = true;
    };
  }, [artworkSrc, track?.artwork]);

  return { mood, palette };
}
