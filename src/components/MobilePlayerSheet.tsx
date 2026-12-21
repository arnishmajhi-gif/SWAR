import { useEffect, useRef, type CSSProperties } from 'react';
import { useApp } from '../store';
import { artForTrack, formatTime } from '../data/catalog';
import { sourceName } from '../services/musicApi';
import type { View } from '../types';
import { CoverArt, heroGradient } from './CoverArt';
import { HeartButton } from './controls';
import { TransportControls } from './TransportControls';
import { SwarAtmosphereVisualizer } from './SwarAtmosphere';
import { useAtmosphere } from '../hooks/useAtmosphere';
import { atmosphereHalo, atmosphereWash } from '../services/atmosphere';
import {
  AtmosphereIcon,
  BoltIcon,
  ChevronDownIcon,
  KaraokeIcon,
  MicIcon,
  MoonIcon,
  MusicNoteIcon,
  PlayIcon,
  QueueIcon,
  RadioIcon,
  SlidersIcon,
  VolumeHighIcon,
  VolumeLowIcon,
  VolumeMuteIcon,
} from './icons';

/**
 * Full-screen mobile Now Playing view, opened from the mini player.
 * Shares the same real HTML5 audio playback state as the desktop bar.
 */
export function MobilePlayerSheet() {
  const {
    mobilePlayerOpen,
    setMobilePlayerOpen,
    currentTrack,
    queueIndex,
    currentTime,
    duration,
    buffering,
    streamQuality,
    seek,
    isPlaying,
    togglePlay,
    navigate,
    sourceLabel,
    volume,
    muted,
    setVolume,
    toggleMute,
    queueOpen,
    toggleQueue,
    autoRadio,
    toggleAutoRadio,
    radioLoading,
    playbackRate,
    cyclePlaybackRate,
    lyricsOpen,
    toggleLyrics,
    suiteOpen,
    suiteSection,
    openSuite,
    closeSuite,
    sleepTimer,
    sleepRemaining,
    fxEnabled,
    karaokeMode,
    toggleKaraokeMode,
    readAtmosphereLevels,
    settings,
    updateSettings,
  } = useApp();
  const hookArt = currentTrack ? artForTrack(currentTrack, queueIndex) : null;
  const { palette: atmospherePalette, mood: atmosphereMood } = useAtmosphere(
    currentTrack,
    hookArt?.src,
  );
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobilePlayerOpen) return undefined;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobilePlayerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [mobilePlayerOpen, setMobilePlayerOpen]);

  if (!mobilePlayerOpen) return null;

  const goTo = (next: View) => {
    setMobilePlayerOpen(false);
    navigate(next);
  };

  const openQueue = () => {
    setMobilePlayerOpen(false);
    if (!queueOpen) toggleQueue();
  };

  if (!currentTrack) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Now playing"
        className="animate-slide-up fixed inset-0 z-[60] flex flex-col overflow-hidden bg-bg text-ink md:hidden"
      >
        <div className="relative z-10 flex items-center justify-between gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <button
            ref={closeRef}
            type="button"
            onClick={() => setMobilePlayerOpen(false)}
            aria-label="Close now playing"
            title="Close"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink transition-colors hover:bg-white/10"
          >
            <ChevronDownIcon className="h-6 w-6" />
          </button>
          <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-faint">
            Now playing
          </p>
          <span className="h-10 w-10" aria-hidden="true" />
        </div>
        <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-8 text-center">
          <span className="grid h-20 w-20 place-items-center rounded-full accent-gradient text-white shadow-glow">
            <MusicNoteIcon className="h-9 w-9" />
          </span>
          <h2 className="mt-5 text-xl font-extrabold tracking-tight text-ink">Nothing playing yet</h2>
          <p className="mt-2 max-w-[260px] text-sm leading-relaxed text-muted">
            Browse Home or Search for a song, playlist or artist to start streaming.
          </p>
          <button
            type="button"
            onClick={() => goTo({ type: 'home' })}
            className="mt-5 inline-flex h-10 items-center justify-center rounded-full bg-accent px-5 text-sm font-extrabold text-night shadow-glow transition-colors hover:bg-accent-soft"
          >
            Browse Home
          </button>
        </div>
      </div>
    );
  }

  const art = artForTrack(currentTrack, queueIndex);
  const safeDuration = Math.max(1, duration);
  const fill = `${Math.min(100, Math.max(0, (currentTime / safeDuration) * 100))}%`;
  const shownVolume = muted ? 0 : volume;
  const volumePct = Math.round(shownVolume * 100);
  const volumeLabel = muted || volume === 0 ? 'Unmute' : 'Mute';
  const VolumeIcon =
    muted || volume === 0 ? VolumeMuteIcon : volume < 0.5 ? VolumeLowIcon : VolumeHighIcon;
  const badge = [sourceName(currentTrack.source), streamQuality].filter(Boolean).join(' · ');
  const sleepActive = sleepTimer.mode !== 'off';
  const sleepClock =
    sleepTimer.mode === 'time' ? formatCountdown(sleepRemaining ?? 0) : '';
  const rateActive = Math.abs(playbackRate - 1) > 0.01;
  const fxActive = fxEnabled || (suiteOpen && suiteSection === 'effects');
  const atmosphereOn = settings.swarAtmosphere;
  const atmosphereAnimated = !settings.batteryFriendlyAtmosphere;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Now playing"
      className="animate-slide-up fixed inset-0 z-[60] flex flex-col overflow-hidden bg-bg text-ink md:hidden"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ backgroundImage: heroGradient(art) }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_70%_at_50%_0%,rgba(59,130,246,0.16),transparent_58%)]"
      />
      {atmosphereOn ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{ backgroundImage: atmosphereWash(atmospherePalette, atmosphereMood) }}
        />
      ) : null}

      {/* Header: collapse, source, queue */}
      <div className="relative z-10 flex items-center justify-between gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button
          ref={closeRef}
          type="button"
          onClick={() => setMobilePlayerOpen(false)}
          aria-label="Close now playing"
          title="Close"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink transition-colors hover:bg-white/10"
        >
          <ChevronDownIcon className="h-6 w-6" />
        </button>
        <div className="min-w-0 text-center">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-faint">
            Playing from
          </p>
          <p className="mt-0.5 truncate text-xs font-bold text-ink">{sourceLabel}</p>
        </div>
        <button
          type="button"
          onClick={openQueue}
          aria-label="Show queue"
          title="Queue"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink transition-colors hover:bg-white/10"
        >
          <QueueIcon className="h-[22px] w-[22px]" />
        </button>
      </div>

      {/* Artwork, track details, seek, transport, volume */}
      <div className="scroll-area relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-4 pt-3">
        <div className="my-auto flex w-full flex-col">
          <div className="relative mx-auto aspect-square w-full max-w-[min(74vw,330px)]">
            {atmosphereOn ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-3 rounded-[32px] opacity-70 blur-2xl"
                style={{
                  background: `radial-gradient(closest-side, ${atmospherePalette.primary}66, ${atmospherePalette.secondary}33 58%, transparent 78%)`,
                }}
              />
            ) : null}
            <div
              style={atmosphereOn ? { filter: atmosphereHalo(atmospherePalette) } : undefined}
              className="relative aspect-square w-full overflow-hidden rounded-2xl bg-card shadow-elevated"
            >
              <CoverArt art={art} label={`${currentTrack.album} cover`} />
              {!isPlaying ? (
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={`Resume ${currentTrack.title}`}
                  className="absolute inset-0 grid place-items-center bg-night/45 backdrop-blur-[1.5px] transition-colors hover:bg-night/35"
                >
                  <span className="grid h-16 w-16 place-items-center rounded-full bg-white/95 text-night shadow-elevated">
                    {buffering ? (
                      <span
                        aria-hidden="true"
                        className="h-7 w-7 animate-spin rounded-full border-[3px] border-night/20 border-t-night"
                      />
                    ) : (
                      <PlayIcon className="h-7 w-7 translate-x-[2px]" />
                    )}
                  </span>
                </button>
              ) : null}
            </div>
          </div>

          <div className="mt-6 flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => goTo({ type: 'album', id: currentTrack.albumId })}
                title={`${currentTrack.title} — ${currentTrack.album}`}
                className="block max-w-full truncate text-left text-[22px] font-extrabold leading-tight tracking-[-0.02em] text-ink transition-colors hover:text-accent-soft"
              >
                {currentTrack.title}
              </button>
              <button
                type="button"
                onClick={() => goTo({ type: 'artist', id: currentTrack.artistId })}
                className="mt-1 block max-w-full truncate text-left text-[15px] font-semibold text-muted transition-colors hover:text-ink hover:underline"
              >
                {currentTrack.artist}
              </button>
              <p className="mt-1.5 flex items-center gap-1.5 truncate text-[11px] font-medium text-faint">
                {buffering && isPlaying ? (
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 animate-spin rounded-full border border-line border-t-accent-soft"
                  />
                ) : null}
                <span className="truncate">
                  {buffering && isPlaying ? 'Buffering…' : badge || 'Streaming'}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => updateSettings({ swarAtmosphere: !settings.swarAtmosphere })}
              aria-label="Swar Atmosphere"
              aria-pressed={settings.swarAtmosphere}
              title={
                settings.swarAtmosphere
                  ? 'Swar Atmosphere: on — ambient album glow'
                  : 'Swar Atmosphere: off'
              }
              className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full transition-colors duration-150 ${
                settings.swarAtmosphere
                  ? 'border border-[#3B82F6]/35 bg-[#3B82F6]/12 text-[#93C5FD]'
                  : 'border border-line/70 bg-card/60 text-muted'
              }`}
            >
              <AtmosphereIcon className="h-[17px] w-[17px]" />
              {settings.swarAtmosphere ? (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 h-1 w-1 rounded-full bg-[#93C5FD]"
                />
              ) : null}
            </button>
            <HeartButton trackId={currentTrack.id} size="lg" className="-mr-1" />
          </div>

          {/* Seek */}
          <div className="mt-5">
            <input
              type="range"
              min={0}
              max={safeDuration}
              step={1}
              value={Math.min(currentTime, safeDuration)}
              onChange={(event) => seek(Number(event.target.value))}
              aria-label="Seek position"
              aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
              className="range"
              style={{ '--fill': fill } as CSSProperties}
            />
            <div className="mt-1 flex items-center justify-between text-[11px] font-medium tabular-nums text-muted">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          {/* Transport */}
          <div className="relative mt-3 flex justify-center">
            {atmosphereOn ? (
              <SwarAtmosphereVisualizer
                mood={atmosphereMood}
                palette={atmospherePalette}
                isPlaying={isPlaying}
                animated={atmosphereAnimated}
                readLevels={readAtmosphereLevels}
                className="pointer-events-none absolute inset-x-8 top-1/2 z-0 h-20 -translate-y-1/2 opacity-45"
              />
            ) : null}
            <div className="relative z-10">
              <TransportControls variant="sheet" />
            </div>
          </div>

          {/* Advanced playback suite */}
          <div className="mt-4 grid grid-cols-4 gap-2">
            <div className="relative grid min-w-0">
              <button
                type="button"
                onClick={toggleLyrics}
                aria-label={lyricsOpen ? 'Close synced lyrics' : 'Open synced lyrics'}
                aria-pressed={lyricsOpen}
                className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-2 transition-colors duration-150 ${
                  lyricsOpen
                    ? 'border-accent/60 bg-accent/15 text-accent-soft'
                    : 'border-line/70 bg-card/60 text-muted hover:border-line hover:bg-hover hover:text-ink'
                }`}
              >
                <MicIcon className="h-[18px] w-[18px]" />
                <span className="text-[11px] font-extrabold leading-tight text-ink">Lyrics</span>
                <span className="text-[9px] font-bold uppercase tracking-[0.08em] text-faint">
                  Live sync
                </span>
              </button>
              <button
                type="button"
                onClick={toggleKaraokeMode}
                aria-label="Karaoke Mode"
                aria-pressed={karaokeMode}
                title="Karaoke Mode (Vocal Remover)"
                className={`absolute right-0.5 top-0.5 z-10 grid h-6 w-6 place-items-center rounded-full transition-colors duration-150 ${
                  karaokeMode
                    ? 'text-[#3B82F6] bg-[#3B82F6]/15 border border-[#3B82F6]/40'
                    : 'border border-line/70 bg-bg/70 text-muted hover:text-ink'
                }`}
              >
                <KaraokeIcon className="h-3.5 w-3.5" />
                {karaokeMode ? (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0.5 right-0.5 h-1 w-1 rounded-full bg-[#3B82F6]"
                  />
                ) : null}
              </button>
            </div>
            <button
              type="button"
              onClick={cyclePlaybackRate}
              aria-label={`Playback speed ${rateText(playbackRate)}. Tap to cycle speed.`}
              title="Tap to cycle playback speed"
              className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-2 transition-colors duration-150 ${
                rateActive
                  ? 'border-accent/60 bg-accent/15 text-accent-soft'
                  : 'border-line/70 bg-card/60 text-muted hover:border-line hover:bg-hover hover:text-ink'
              }`}
            >
              <BoltIcon className="h-[18px] w-[18px]" />
              <span className="text-[11px] font-extrabold tabular-nums leading-tight text-ink">
                {rateText(playbackRate)}
              </span>
              <span className="text-[9px] font-bold uppercase tracking-[0.08em] text-faint">
                Speed
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                suiteOpen && suiteSection === 'sleep' ? closeSuite() : openSuite('sleep')
              }
              aria-label={
                sleepTimer.mode === 'time'
                  ? `Sleep timer, ${sleepClock} remaining`
                  : sleepTimer.mode === 'track'
                    ? 'Sleep timer stops at end of track'
                    : 'Set a sleep timer'
              }
              aria-pressed={sleepActive}
              className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-2 transition-colors duration-150 ${
                sleepActive
                  ? 'border-highlight/55 bg-highlight/15 text-highlight-soft'
                  : 'border-line/70 bg-card/60 text-muted hover:border-line hover:bg-hover hover:text-ink'
              }`}
            >
              <MoonIcon className="h-[18px] w-[18px]" />
              <span className="text-[11px] font-extrabold tabular-nums leading-tight text-ink">
                {sleepTimer.mode === 'time'
                  ? sleepClock
                  : sleepTimer.mode === 'track'
                    ? 'End'
                    : 'Off'}
              </span>
              <span className="text-[9px] font-bold uppercase tracking-[0.08em] text-faint">
                Sleep
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                suiteOpen && suiteSection === 'effects' ? closeSuite() : openSuite('effects')
              }
              aria-label="Equalizer and audio effects"
              aria-pressed={suiteOpen && suiteSection === 'effects'}
              className={`relative flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-1.5 transition-colors duration-150 ${
                fxActive
                  ? 'border-accent/60 bg-accent/15 text-accent-soft'
                  : 'border-line/70 bg-card/60 text-muted hover:border-line hover:bg-hover hover:text-ink'
              }`}
            >
              <span className="flex items-center gap-1">
                <SlidersIcon className="h-[18px] w-[18px]" />
                {fxEnabled ? (
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent-soft" />
                ) : null}
              </span>
              <span className="text-[11px] font-extrabold leading-tight text-ink">
                {fxEnabled ? 'On' : 'Off'}
              </span>
              <span className="text-[9px] font-bold uppercase tracking-[0.08em] text-faint">
                EQ &amp; FX
              </span>
            </button>
          </div>

          {/* Auto-Play Similar Songs */}
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-line/70 bg-card/60 px-3 py-2">
            <span className="flex min-w-0 items-center gap-2.5">
              <span
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border ${
                  autoRadio ? 'border-accent/40 bg-accent/10 text-accent-soft' : 'border-line bg-bg text-muted'
                }`}
              >
                {radioLoading ? (
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent-soft"
                  />
                ) : (
                  <RadioIcon className="h-4 w-4" />
                )}
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-bold text-ink">Auto-Play Similar Songs</span>
                <span className="mt-0.5 block truncate text-[11px] text-muted">
                  {radioLoading
                    ? 'Finding similar tracks…'
                    : autoRadio
                      ? 'Radio keeps playing when the queue ends'
                      : 'Off — stops at the end of the queue'}
                </span>
              </span>
            </span>
            <button
              type="button"
              onClick={toggleAutoRadio}
              role="switch"
              aria-checked={autoRadio}
              aria-label="Auto-Play Similar Songs"
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${
                autoRadio ? 'bg-accent' : 'bg-line'
              }`}
            >
              <span
                className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-150 ${
                  autoRadio ? 'left-[22px]' : 'left-0.5'
                }`}
              />
            </button>
          </div>

          {/* Volume */}
          <div className="mt-4 flex items-center gap-3">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={volumeLabel}
              aria-pressed={muted || volume === 0}
              title={volumeLabel}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition-colors hover:text-ink"
            >
              <VolumeIcon className="h-5 w-5" />
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={shownVolume}
              onChange={(event) => setVolume(Number(event.target.value))}
              aria-label="Volume"
              aria-valuetext={`${volumePct} percent`}
              className="range min-w-0 flex-1"
              style={{ '--fill': `${volumePct}%` } as CSSProperties}
            />
            <span className="w-9 shrink-0 text-right text-[11px] font-medium tabular-nums text-muted">
              {volumePct}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function rateText(rate: number): string {
  const rounded = Math.round(rate * 100) / 100;
  return `${rounded}×`;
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
