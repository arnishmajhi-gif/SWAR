import { useEffect, useRef, type CSSProperties } from 'react';
import {
  CROSSFADE_OPTIONS,
  PLAYBACK_RATES,
  useApp,
  type SleepTimerPreset,
  type SuiteSection,
} from '../store';
import { EQ_FREQUENCIES, EQ_PRESETS } from '../services/audioFx';
import {
  BoltIcon,
  CheckIcon,
  MoonIcon,
  SlidersIcon,
  SparkleIcon,
  XIcon,
} from './icons';

const BAND_LABELS = ['Bass', 'Low-mid', 'Mid', 'Presence', 'Air'] as const;

const SLEEP_PRESETS: readonly { value: SleepTimerPreset; label: string; hint: string }[] = [
  { value: 'off', label: 'Off', hint: 'No timer' },
  { value: 15, label: '15 min', hint: 'Short wind-down' },
  { value: 30, label: '30 min', hint: 'Half an hour' },
  { value: 45, label: '45 min', hint: 'One more chapter' },
  { value: 60, label: '60 min', hint: 'Full hour' },
  { value: 'track', label: 'End of track', hint: 'Stop after this song' },
];

const TABS: readonly { id: SuiteSection; label: string }[] = [
  { id: 'speed', label: 'Speed' },
  { id: 'sleep', label: 'Sleep' },
  { id: 'effects', label: 'Effects' },
];

/**
 * Playback Suite popover: playback speed, sleep timer, 5-band equalizer +
 * spatial audio, and crossfade. Opened from the desktop player bar or the
 * mobile Now Playing sheet, anchored above the player.
 */
export function PlaybackSuitePanel() {
  const {
    suiteOpen,
    closeSuite,
    suiteSection,
    setSuiteSection,
    playbackRate,
    setPlaybackRate,
    sleepTimer,
    sleepRemaining,
    setSleepTimer,
    eqBands,
    eqPreset,
    eqSpatial,
    fxStatus,
    setEqBand,
    selectEqPreset,
    toggleSpatial,
    resetEq,
    crossfadeSeconds,
    setCrossfadeSeconds,
  } = useApp();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!suiteOpen) return undefined;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSuite();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [suiteOpen, closeSuite]);

  if (!suiteOpen) return null;

  const sleepActive = sleepTimer.mode !== 'off';
  const sleepSummary =
    sleepTimer.mode === 'time'
      ? `${formatCountdown(sleepRemaining ?? 0)} remaining`
      : sleepTimer.mode === 'track'
        ? 'Stops at end of current track'
        : 'No timer set';
  const isSleepPresetActive = (value: SleepTimerPreset) => {
    if (value === 'off') return sleepTimer.mode === 'off';
    if (value === 'track') return sleepTimer.mode === 'track';
    return sleepTimer.mode === 'time' && sleepTimer.minutes === value;
  };

  return (
    <>
      {/* Click outside to dismiss */}
      <div
        aria-hidden="true"
        onClick={closeSuite}
        className="animate-fade-in fixed inset-0 z-[66] bg-night/45"
      />

      <section
        id="playback-suite-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Playback suite"
        className="animate-panel-rise fixed inset-x-2 bottom-[calc(122px_+_env(safe-area-inset-bottom))] z-[68] flex max-h-[min(76dvh,680px)] flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-elevated md:inset-x-auto md:bottom-[96px] md:right-2 md:w-[390px]"
      >
        {/* Header */}
        <div className="relative flex items-start justify-between gap-3 border-b border-line/70 px-4 pb-3 pt-4">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-[radial-gradient(80%_120%_at_20%_0%,rgba(59,130,246,0.18),transparent_70%)]"
          />
          <div className="relative flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-accent/35 bg-accent/10 text-accent-soft">
              <SlidersIcon className="h-[18px] w-[18px]" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[15px] font-extrabold tracking-tight text-ink">Playback Suite</h2>
              <p className="mt-0.5 truncate text-[11px] font-medium text-muted">
                Speed · Sleep timer · EQ &amp; crossfade
              </p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={closeSuite}
            aria-label="Close playback suite"
            title="Close"
            className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-hover hover:text-ink"
          >
            <XIcon className="h-[18px] w-[18px]" />
          </button>
        </div>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Playback suite sections"
          className="flex shrink-0 gap-1 border-b border-line/70 bg-bg/40 px-3 py-2"
        >
          {TABS.map((tab) => {
            const active = suiteSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSuiteSection(tab.id)}
                className={`inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-colors duration-150 ${
                  active
                    ? 'bg-accent/15 text-accent-soft shadow-[inset_0_0_0_1px_rgba(59,130,246,0.35)]'
                    : 'text-muted hover:bg-hover hover:text-ink'
                }`}
              >
                {tab.id === 'speed' ? (
                  <BoltIcon className="h-3.5 w-3.5" />
                ) : tab.id === 'sleep' ? (
                  <MoonIcon className="h-3.5 w-3.5" />
                ) : (
                  <SlidersIcon className="h-3.5 w-3.5" />
                )}
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-4">
          {suiteSection === 'speed' ? (
            <div role="tabpanel" aria-label="Playback speed">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-line/70 bg-bg/50 px-4 py-3">
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-faint">
                    Current speed
                  </p>
                  <p className="mt-0.5 text-2xl font-extrabold tabular-nums tracking-tight text-ink">
                    {formatRate(playbackRate)}
                  </p>
                </div>
                <span className="grid h-11 w-11 place-items-center rounded-full accent-gradient text-white shadow-glow">
                  <BoltIcon className="h-5 w-5" />
                </span>
              </div>

              <p className="mt-4 text-[11px] font-extrabold uppercase tracking-[0.16em] text-faint">
                Presets
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {PLAYBACK_RATES.map((rate) => {
                  const active = Math.abs(rate - playbackRate) < 0.01;
                  return (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setPlaybackRate(rate)}
                      aria-pressed={active}
                      className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border text-[13px] font-extrabold tabular-nums transition-all duration-150 ${
                        active
                          ? 'border-accent/60 bg-accent/15 text-ink shadow-[0_0_0_1px_rgba(59,130,246,0.25)]'
                          : 'border-line/80 bg-bg/40 text-muted hover:border-line hover:bg-hover hover:text-ink'
                      }`}
                    >
                      {active ? <CheckIcon className="h-3.5 w-3.5 text-accent-soft" /> : null}
                      {formatRate(rate)}
                    </button>
                  );
                })}
              </div>

              <p className="mt-4 rounded-xl border border-line/60 bg-bg/40 px-3 py-2.5 text-[11px] leading-relaxed text-muted">
                Ideal for audiobooks and long mixes. The speed stays locked across track changes,
                so the next song starts at the same pace. This setting is saved on this device.
              </p>
            </div>
          ) : null}

          {suiteSection === 'sleep' ? (
            <div role="tabpanel" aria-label="Sleep timer">
              <div
                className={`flex items-center gap-3 rounded-xl border px-4 py-3 transition-colors ${
                  sleepActive
                    ? 'border-highlight/45 bg-gradient-to-r from-highlight/15 via-accent/10 to-transparent'
                    : 'border-line/70 bg-bg/50'
                }`}
              >
                <span
                  className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${
                    sleepActive
                      ? 'bg-highlight/25 text-highlight-soft'
                      : 'border border-line bg-bg text-muted'
                  }`}
                >
                  <MoonIcon className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-faint">
                    Sleep timer
                  </p>
                  <p className="mt-0.5 truncate text-[15px] font-extrabold tabular-nums leading-snug text-ink">
                    {sleepTimer.mode === 'time'
                      ? formatCountdown(sleepRemaining ?? 0)
                      : sleepTimer.mode === 'track'
                        ? 'End of track'
                        : 'Off'}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] font-medium text-muted">
                    {sleepSummary}
                  </p>
                </div>
                {sleepTimer.mode === 'time' ? (
                  <span
                    aria-hidden="true"
                    className="relative flex h-2.5 w-2.5 shrink-0"
                    title="Timer running"
                  >
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-highlight-soft opacity-60" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-highlight-soft" />
                  </span>
                ) : null}
              </div>

              <p className="mt-4 text-[11px] font-extrabold uppercase tracking-[0.16em] text-faint">
                Stop playback
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {SLEEP_PRESETS.map((preset) => {
                  const active = isSleepPresetActive(preset.value);
                  return (
                    <button
                      key={String(preset.value)}
                      type="button"
                      onClick={() => setSleepTimer(preset.value)}
                      aria-pressed={active}
                      className={`flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition-all duration-150 ${
                        active
                          ? 'border-accent/60 bg-accent/15 text-ink shadow-[0_0_0_1px_rgba(59,130,246,0.25)]'
                          : 'border-line/80 bg-bg/40 text-muted hover:border-line hover:bg-hover hover:text-ink'
                      }`}
                    >
                      <span className="flex w-full items-center justify-between gap-1 text-[13px] font-extrabold">
                        {preset.label}
                        {active ? (
                          <CheckIcon className="h-3.5 w-3.5 shrink-0 text-accent-soft" />
                        ) : null}
                      </span>
                      <span className="mt-0.5 text-[10px] font-medium text-faint">
                        {preset.hint}
                      </span>
                    </button>
                  );
                })}
              </div>

              <p className="mt-4 rounded-xl border border-line/60 bg-bg/40 px-3 py-2.5 text-[11px] leading-relaxed text-muted">
                When the timer runs out, volume fades out smoothly over the final 3 seconds, then
                playback pauses with a toast. Choose <span className="font-bold text-ink/90">End
                of track</span> to finish the current song or chapter first.
              </p>
            </div>
          ) : null}

          {suiteSection === 'effects' ? (
            <div role="tabpanel" aria-label="Equalizer and audio effects">
              {/* FX status */}
              <div
                className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 ${
                  fxStatus === 'unavailable'
                    ? 'border-amber-400/30 bg-amber-400/[0.07]'
                    : 'border-line/70 bg-bg/50'
                }`}
              >
                <span
                  className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${
                    fxStatus === 'unavailable'
                      ? 'bg-amber-400/15 text-amber-300'
                      : 'bg-accent/15 text-accent-soft'
                  }`}
                >
                  {fxStatus === 'checking' ? (
                    <span
                      aria-hidden="true"
                      className="h-3 w-3 animate-spin rounded-full border-2 border-line border-t-accent-soft"
                    />
                  ) : (
                    <SparkleIcon className="h-3.5 w-3.5" />
                  )}
                </span>
                <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-muted">
                  {fxStatus === 'checking' ? (
                    'Checking whether this stream allows Web Audio processing…'
                  ) : fxStatus === 'unavailable' ? (
                    <>
                      <span className="font-bold text-amber-200">Bypassed for this stream.</span>{' '}
                      The source doesn't send CORS headers, so the EQ and spatial mode stay off to
                      keep audio playing normally. Try another source or local file.
                    </>
                  ) : fxStatus === 'active' ? (
                    <>
                      <span className="font-bold text-ink/90">Audio effects active.</span> Processed
                      live through Web Audio on this device.
                    </>
                  ) : (
                    'Pick a preset or move a slider to shape the sound. Saved on this device.'
                  )}
                </p>
              </div>

              {/* Presets */}
              <div className="mt-4 flex items-center justify-between">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-faint">
                  Presets
                </p>
                <button
                  type="button"
                  onClick={resetEq}
                  className="rounded-full px-2 py-0.5 text-[11px] font-bold text-muted transition-colors hover:bg-hover hover:text-ink"
                >
                  Reset
                </button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {EQ_PRESETS.map((preset) => {
                  const active = eqPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => selectEqPreset(preset.id)}
                      aria-pressed={active}
                      className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left transition-all duration-150 ${
                        active
                          ? 'border-accent/60 bg-accent/15 text-ink shadow-[0_0_0_1px_rgba(59,130,246,0.25)]'
                          : 'border-line/80 bg-bg/40 text-muted hover:border-line hover:bg-hover hover:text-ink'
                      } ${preset.id === 'spatial' ? 'col-span-2' : ''}`}
                    >
                      <span className="flex w-full items-center justify-between gap-1 text-[12px] font-extrabold leading-snug">
                        {preset.label}
                        {active ? (
                          <CheckIcon className="h-3.5 w-3.5 shrink-0 text-accent-soft" />
                        ) : null}
                      </span>
                      <span className="mt-0.5 text-[10px] font-medium text-faint">
                        {preset.description}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* 5-band EQ */}
              <div className="mt-4 flex items-center justify-between">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-faint">
                  5-band equalizer
                </p>
                <span className="text-[10px] font-semibold tabular-nums text-faint">
                  {eqPreset === 'custom' ? 'Custom' : 'Preset'} · −12 to +12 dB
                </span>
              </div>
              <div className="mt-2 space-y-2 rounded-xl border border-line/70 bg-bg/40 px-3 py-3">
                {EQ_FREQUENCIES.map((frequency, index) => {
                  const gain = eqBands[index] ?? 0;
                  const fill = `${((gain + 12) / 24) * 100}%`;
                  const label = `${formatFrequency(frequency)} ${BAND_LABELS[index] ?? ''}`;
                  return (
                    <div key={frequency} className="flex items-center gap-2.5">
                      <div className="w-[74px] shrink-0">
                        <span className="block text-[11px] font-bold leading-tight text-ink/90">
                          {formatFrequency(frequency)}
                        </span>
                        <span className="block text-[10px] font-medium leading-tight text-faint">
                          {BAND_LABELS[index]}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-12}
                        max={12}
                        step={0.5}
                        value={gain}
                        onChange={(event) => setEqBand(index, Number(event.target.value))}
                        aria-label={`${label} gain`}
                        aria-valuetext={`${gain > 0 ? '+' : ''}${gain} decibels`}
                        className="range min-w-0 flex-1"
                        style={{ '--fill': fill } as CSSProperties}
                      />
                      <span
                        className={`w-11 shrink-0 text-right text-[11px] font-bold tabular-nums ${
                          Math.abs(gain) > 0.01 ? 'text-accent-soft' : 'text-faint'
                        }`}
                      >
                        {gain > 0 ? '+' : ''}
                        {Number.isInteger(gain) ? gain : gain.toFixed(1)} dB
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Spatial audio */}
              <button
                type="button"
                onClick={toggleSpatial}
                role="switch"
                aria-checked={eqSpatial}
                className="mt-3 flex w-full items-center gap-3 rounded-xl border border-line/70 bg-bg/40 px-3 py-2.5 text-left transition-colors duration-150 hover:border-line hover:bg-hover/60"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-extrabold leading-snug text-ink">
                    Spatial Widener
                  </span>
                  <span className="mt-0.5 block text-[10px] leading-snug text-faint">
                    Stereo widener + a short spatial impulse for a wider, late-night room feel.
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 ${
                    eqSpatial ? 'bg-accent' : 'bg-line'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-150 ${
                      eqSpatial ? 'left-[18px]' : 'left-0.5'
                    }`}
                  />
                </span>
              </button>

              {/* Crossfade */}
              <p className="mt-5 text-[11px] font-extrabold uppercase tracking-[0.16em] text-faint">
                Crossfade
              </p>
              <div className="mt-2 grid grid-cols-5 gap-1.5">
                {CROSSFADE_OPTIONS.map((seconds) => {
                  const active = crossfadeSeconds === seconds;
                  return (
                    <button
                      key={seconds}
                      type="button"
                      onClick={() => setCrossfadeSeconds(seconds)}
                      aria-pressed={active}
                      title={seconds === 0 ? 'Crossfade off' : `Fade over ${seconds} seconds`}
                      className={`inline-flex h-9 items-center justify-center rounded-xl border text-[12px] font-extrabold tabular-nums transition-all duration-150 ${
                        active
                          ? 'border-highlight/60 bg-highlight/15 text-ink shadow-[0_0_0_1px_rgba(124,58,237,0.3)]'
                          : 'border-line/80 bg-bg/40 text-muted hover:border-line hover:bg-hover hover:text-ink'
                      }`}
                    >
                      {seconds === 0 ? 'Off' : `${seconds}s`}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                Fades the current track out over the final seconds and ramps the next one in
                smoothly. Auto-skipped when repeating a single track.
              </p>
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}

function formatRate(rate: number): string {
  const rounded = Math.round(rate * 100) / 100;
  return `${Number.isInteger(rounded) ? rounded : rounded.toString()}×`;
}

function formatFrequency(frequency: number): string {
  return frequency >= 1000 ? `${frequency / 1000} kHz` : `${frequency} Hz`;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
