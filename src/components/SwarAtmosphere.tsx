import { useEffect, useRef } from 'react';
import {
  hexToRgba,
  type AtmosphereMood,
  type AtmospherePalette,
} from '../services/atmosphere';

const BAR_COUNT = 14;
const BAR_HEIGHTS = [0.34, 0.52, 0.44, 0.68, 0.56, 0.82, 0.62, 0.9, 0.7, 0.54, 0.74, 0.48, 0.6, 0.4];

interface SwarAtmosphereVisualizerProps {
  mood: AtmosphereMood;
  palette: AtmospherePalette;
  isPlaying: boolean;
  /** False in battery-friendly mode — renders a calm static frame. */
  animated: boolean;
  /** Reads live spectrum levels, or null when Web Audio is unavailable. */
  readLevels: (count: number) => number[] | null;
  className?: string;
}

/**
 * Decorative, pointer-events-none atmosphere layer. Energetic tracks get soft
 * translucent spectrum bars; acoustic and calm tracks get a breathing halo.
 * Falls back to a smooth organic rhythm when the stream blocks Web Audio, and
 * settles to a still frame when paused or when motion is disabled.
 */
export function SwarAtmosphereVisualizer({
  mood,
  palette,
  isPlaying,
  animated,
  readLevels,
  className = '',
}: SwarAtmosphereVisualizerProps) {
  const barsRef = useRef<Array<HTMLSpanElement | null>>([]);
  const glowRef = useRef<HTMLSpanElement>(null);
  const mode = mood === 'energetic' ? 'bars' : 'glow';

  useEffect(() => {
    const resetStatic = () => {
      if (mode === 'bars') {
        for (let i = 0; i < BAR_COUNT; i += 1) {
          const el = barsRef.current[i];
          if (el) {
            el.style.transform = `scaleY(${BAR_HEIGHTS[i].toFixed(3)})`;
            el.style.opacity = '0.46';
          }
        }
        return;
      }
      const el = glowRef.current;
      if (el) {
        el.style.transform = '';
        el.style.opacity = '0.44';
      }
    };

    if (!animated) {
      resetStatic();
      return undefined;
    }
    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      resetStatic();
      return undefined;
    }

    let raf = 0;
    let last = performance.now();
    const smooth = BAR_HEIGHTS.map((height) => height * 0.5);

    const paint = (now: number) => {
      const dt = Math.min(0.06, Math.max(0.001, (now - last) / 1000));
      last = now;
      const t = now / 1000;

      if (mode === 'bars') {
        const live = isPlaying ? readLevels(BAR_COUNT) : null;
        for (let i = 0; i < BAR_COUNT; i += 1) {
          const organic =
            0.3 +
            0.18 * Math.sin(t * (1.05 + (i % 4) * 0.16) + i * 0.82) +
            0.09 * Math.sin(t * 0.51 + i * 1.9);
          const target = live && live.length > 0
            ? Math.max(0.08, Math.min(1, live[i] ?? 0))
            : isPlaying
              ? Math.max(0.12, organic)
              : 0.14;
          smooth[i] += (target - smooth[i]) * Math.min(1, dt * (live ? 14 : 2.6));
          const el = barsRef.current[i];
          if (el) {
            const value = Math.max(0.08, Math.min(1, smooth[i]));
            el.style.transform = `scaleY(${value.toFixed(3)})`;
            el.style.opacity = (0.32 + value * 0.48).toFixed(3);
          }
        }
        return;
      }

      const el = glowRef.current;
      if (el) {
        const breathe = isPlaying ? 1 + 0.045 * Math.sin(t * (mood === 'calm' ? 0.45 : 0.7)) : 1;
        const opacity = isPlaying
          ? mood === 'calm'
            ? 0.5
            : 0.54 + 0.07 * Math.sin(t * 0.62)
          : 0.32;
        el.style.transform = `scale(${breathe.toFixed(3)})`;
        el.style.opacity = opacity.toFixed(3);
      }
    };

    const loop = (now: number) => {
      paint(now);
      raf = window.requestAnimationFrame(loop);
    };

    // Paint once synchronously so the layer has a valid frame even before the
    // first rAF tick (and in environments that throttle background frames).
    paint(performance.now());
    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, [animated, isPlaying, mode, mood, readLevels]);

  if (mode === 'bars') {
    return (
      <div
        aria-hidden="true"
        className={`flex items-end justify-center gap-[3px] ${className}`}
      >
        {BAR_HEIGHTS.map((height, index) => (
          <span
            key={index}
            ref={(el) => {
              barsRef.current[index] = el;
            }}
            className="block h-full w-[3px] shrink-0 rounded-full"
            style={{
              transform: `scaleY(${height.toFixed(3)})`,
              transformOrigin: 'bottom',
              opacity: 0.46,
              background: `linear-gradient(to top, ${hexToRgba(palette.primary, 0.55)}, ${hexToRgba(
                palette.secondary,
                0.38,
              )})`,
            }}
          />
        ))}
      </div>
    );
  }

  return (
    <div aria-hidden="true" className={`flex items-center justify-center ${className}`}>
      <span
        ref={glowRef}
        className="block h-full w-full rounded-full blur-2xl"
        style={{
          background: `radial-gradient(closest-side, ${hexToRgba(
            palette.primary,
            0.52,
          )}, ${hexToRgba(palette.secondary, 0.26)} 58%, transparent 78%)`,
          opacity: 0.44,
        }}
      />
    </div>
  );
}
