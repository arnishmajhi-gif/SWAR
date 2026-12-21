import type { CSSProperties } from 'react';
import { useApp } from '../store';
import { artForTrack, formatTime } from '../data/catalog';
import { sourceName } from '../services/musicApi';
import type { Art } from '../types';
import { CoverArt } from './CoverArt';
import { HeartButton } from './controls';
import { TransportControls } from './TransportControls';
import { SwarAtmosphereVisualizer } from './SwarAtmosphere';
import { useAtmosphere } from '../hooks/useAtmosphere';
import { atmosphereHalo, atmosphereWash } from '../services/atmosphere';
import { QueueIcon, BoltIcon, AtmosphereIcon, KaraokeIcon, MicIcon, MoonIcon, RadioIcon, SlidersIcon, VolumeHighIcon, VolumeLowIcon, VolumeMuteIcon } from './icons';

const PLACEHOLDER_ART: Art = { kind: 'waves', palette: 0 };

/**
 * Sticky desktop Now Playing bar. Drives the real HTML5 audio element owned
 * by the store; the mobile counterpart lives in MobileDock.
 */
export function NowPlayingBar() {
  const {
    currentTrack,
    queueIndex,
    currentTime,
    duration,
    buffering,
    streamQuality,
    seek,
    queueOpen,
    toggleQueue,
    volume,
    muted,
    setVolume,
    toggleMute,
    navigate,
    autoRadio,
    toggleAutoRadio,
    radioLoading,
    playbackRate,
    cyclePlaybackRate,
    sleepTimer,
    sleepRemaining,
    lyricsOpen,
    toggleLyrics,
    suiteOpen,
    suiteSection,
    openSuite,
    closeSuite,
    fxEnabled,
    karaokeMode,
    toggleKaraokeMode,
    readAtmosphereLevels,
    isPlaying,
    settings,
    updateSettings,
  } = useApp();

  const art = currentTrack ? artForTrack(currentTrack, queueIndex) : PLACEHOLDER_ART;
  const { palette: atmospherePalette, mood: atmosphereMood } = useAtmosphere(
    currentTrack,
    art.src,
  );
  const atmosphereOn = settings.swarAtmosphere && Boolean(currentTrack);
  const atmosphereAnimated = !settings.batteryFriendlyAtmosphere;
  const safeDuration = Math.max(1, duration);
  const fill = `${Math.min(100, Math.max(0, (currentTime / safeDuration) * 100))}%`;
  const shownVolume = muted ? 0 : volume;
  const volumePct = Math.round(shownVolume * 100);
  const volumeLabel = muted || volume === 0 ? 'Unmute' : 'Mute';
  const VolumeIcon =
    muted || volume === 0 ? VolumeMuteIcon : volume < 0.5 ? VolumeLowIcon : VolumeHighIcon;
  const badge = currentTrack
    ? [sourceName(currentTrack.source), streamQuality].filter(Boolean).join(' · ')
    : '';
  const sleepActive = sleepTimer.mode !== 'off';
  const sleepClock =
    sleepTimer.mode === 'time' ? formatCountdown(sleepRemaining ?? 0) : '';
  const sleepTitle =
    sleepTimer.mode === 'time'
      ? `Sleep timer · ${sleepClock} remaining`
      : sleepTimer.mode === 'track'
        ? 'Sleep timer · stops at end of track'
        : 'Sleep timer';
  const rateActive = Math.abs(playbackRate - 1) > 0.01;
  const fxButtonActive = (suiteOpen && suiteSection === 'effects') || fxEnabled;

  return (
    <footer
      aria-label="Now playing bar"
      style={atmosphereOn ? { backgroundImage: atmosphereWash(atmospherePalette, atmosphereMood) } : undefined}
      className="relative hidden h-[88px] shrink-0 border-t border-line bg-card md:grid md:grid-cols-[minmax(0,1fr)_minmax(280px,1.9fr)_minmax(0,1fr)] md:items-center md:gap-4 md:px-4 lg:gap-7 lg:px-5"
    >
      {atmosphereOn ? (
        <SwarAtmosphereVisualizer
          mood={atmosphereMood}
          palette={atmospherePalette}
          isPlaying={isPlaying}
          animated={atmosphereAnimated}
          readLevels={readAtmosphereLevels}
          className="pointer-events-none absolute left-1/2 top-1/2 z-0 h-14 w-[min(46%,360px)] -translate-x-1/2 -translate-y-1/2 opacity-50"
        />
      ) : null}
      {/* Current track */}
      <div className="relative z-10 flex min-w-0 items-center gap-3">
        <span
          style={atmosphereOn ? { filter: atmosphereHalo(atmospherePalette) } : undefined}
          className={`h-12 w-12 shrink-0 overflow-hidden rounded-md bg-bg shadow-card lg:h-14 lg:w-14 ${
            currentTrack ? '' : 'opacity-60'
          }`}
        >
          <CoverArt art={art} />
        </span>
        {currentTrack ? (
          <>
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => navigate({ type: 'album', id: currentTrack.albumId })}
                title={`${currentTrack.title} — ${currentTrack.album}`}
                className="block max-w-full truncate text-left text-sm font-bold leading-snug text-ink transition-colors hover:underline"
              >
                {currentTrack.title}
              </button>
              <button
                type="button"
                onClick={() => navigate({ type: 'artist', id: currentTrack.artistId })}
                title={currentTrack.artist}
                className="mt-0.5 block max-w-full truncate text-left text-xs leading-snug text-muted transition-colors hover:text-ink hover:underline"
              >
                {currentTrack.artist}
              </button>
            </div>
            {badge ? (
              <span
                title={buffering ? 'Buffering…' : `Streaming from ${badge}`}
                className="hidden shrink-0 items-center gap-1.5 rounded-full border border-line/80 bg-bg/60 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-faint xl:inline-flex"
              >
                {buffering ? (
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 animate-spin rounded-full border border-line border-t-accent-soft"
                  />
                ) : null}
                {badge}
              </span>
            ) : null}
            <button
              type="button"
              onClick={toggleLyrics}
              aria-label={lyricsOpen ? 'Close synced lyrics' : 'Open synced lyrics'}
              aria-pressed={lyricsOpen}
              aria-controls="lyrics-drawer"
              title={lyricsOpen ? 'Close live lyrics' : 'Live synced lyrics'}
              className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-full transition-colors duration-150 ${
                lyricsOpen
                  ? 'bg-accent/15 text-accent-soft'
                  : 'text-muted hover:bg-hover hover:text-ink'
              }`}
            >
              <MicIcon className="h-[19px] w-[19px]" />
              {lyricsOpen ? (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 h-1 w-1 rounded-full bg-accent-soft"
                />
              ) : null}
            </button>
            <button
              type="button"
              onClick={toggleKaraokeMode}
              aria-label="Karaoke Mode"
              aria-pressed={karaokeMode}
              title="Karaoke Mode (Vocal Remover)"
              className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-full transition-colors duration-150 ${
                karaokeMode
                  ? 'text-[#3B82F6] bg-[#3B82F6]/15 border border-[#3B82F6]/40'
                  : 'text-muted hover:bg-hover hover:text-ink'
              }`}
            >
              <KaraokeIcon className="h-[19px] w-[19px]" />
              {karaokeMode ? (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 h-1 w-1 rounded-full bg-[#3B82F6]"
                />
              ) : null}
            </button>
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
                  : 'text-muted hover:bg-hover hover:text-ink'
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
            <HeartButton trackId={currentTrack.id} className="mr-0.5" />
          </>
        ) : (
          <div className="min-w-0">
            <p className="truncate text-sm font-bold leading-snug text-ink/85">Nothing playing</p>
            <p className="mt-0.5 truncate text-xs leading-snug text-muted">
              Pick a track from Home or Search to start streaming
            </p>
          </div>
        )}
      </div>

      {/* Transport + seek */}
      <div className="relative z-10 flex min-w-0 flex-col items-center gap-1.5">
        <TransportControls variant="bar" />
        <div className="flex w-full max-w-[560px] items-center gap-2.5">
          <span className="w-9 shrink-0 text-right text-[11px] font-medium tabular-nums text-muted">
            {formatTime(currentTrack ? currentTime : 0)}
          </span>
          <input
            type="range"
            min={0}
            max={safeDuration}
            step={1}
            value={Math.min(currentTime, safeDuration)}
            disabled={!currentTrack}
            onChange={(event) => seek(Number(event.target.value))}
            aria-label="Seek position"
            aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
            className="range min-w-0 flex-1 disabled:opacity-50"
            style={{ '--fill': currentTrack ? fill : '0%' } as CSSProperties}
          />
          <span className="w-9 shrink-0 text-[11px] font-medium tabular-nums text-muted">
            {formatTime(currentTrack ? duration : 0)}
          </span>
        </div>
      </div>

      {/* Radio + queue + volume */}
      <div className="relative z-10 flex min-w-0 items-center justify-end gap-0.5">
        {/* Advanced playback suite controls */}
        <button
          type="button"
          onClick={cyclePlaybackRate}
          aria-label={`Playback speed ${formatRate(playbackRate)}. Click to cycle speed.`}
          title={`Playback speed ${formatRate(playbackRate)} — click to cycle (0.75×–2×)`}
          className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-extrabold tabular-nums transition-colors duration-150 ${
            rateActive
              ? 'border-accent/50 bg-accent/15 text-accent-soft'
              : 'border-line/80 bg-bg/60 text-ink/85 hover:border-accent/40 hover:bg-hover hover:text-ink'
          }`}
        >
          <BoltIcon
            className={`h-3 w-3 shrink-0 ${rateActive ? 'text-accent-soft' : 'text-highlight-soft'}`}
          />
          {formatRate(playbackRate)}
        </button>
        <button
          type="button"
          onClick={() =>
            suiteOpen && suiteSection === 'sleep' ? closeSuite() : openSuite('sleep')
          }
          aria-label={sleepTitle}
          aria-pressed={sleepActive}
          title={sleepTitle}
          className={`inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-full transition-colors duration-150 ${
            sleepActive
              ? 'bg-highlight/15 px-2 text-highlight-soft'
              : 'w-9 text-muted hover:bg-hover hover:text-ink'
          }`}
        >
          <MoonIcon className="h-[19px] w-[19px]" />
          {sleepActive ? (
            <span className="hidden text-[10px] font-extrabold tabular-nums lg:inline">
              {sleepTimer.mode === 'track' ? 'End' : sleepClock}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          onClick={() =>
            suiteOpen && suiteSection === 'effects' ? closeSuite() : openSuite('effects')
          }
          aria-label="Equalizer and audio effects"
          aria-pressed={suiteOpen && suiteSection === 'effects'}
          aria-controls="playback-suite-panel"
          title="Equalizer, spatial audio & crossfade"
          className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-full transition-colors duration-150 ${
            fxButtonActive ? 'text-accent-soft' : 'text-muted hover:bg-hover hover:text-ink'
          } ${suiteOpen && suiteSection === 'effects' ? 'bg-hover' : ''}`}
        >
          <SlidersIcon className="h-[19px] w-[19px]" />
          {fxEnabled && !(suiteOpen && suiteSection === 'effects') ? (
            <span
              aria-hidden="true"
              className="absolute bottom-0 h-1 w-1 rounded-full bg-accent-soft"
            />
          ) : null}
        </button>
        <button
          type="button"
          onClick={toggleAutoRadio}
          aria-label={autoRadio ? 'Turn Auto-Play Similar Songs off' : 'Turn Auto-Play Similar Songs on'}
          aria-pressed={autoRadio}
          title={autoRadio ? 'Auto-Play Similar Songs: on' : 'Auto-Play Similar Songs: off'}
          className={`relative hidden h-9 w-9 shrink-0 place-items-center rounded-full transition-colors duration-150 2xl:grid ${
            autoRadio ? 'text-accent-soft hover:bg-hover' : 'text-muted hover:bg-hover hover:text-ink'
          }`}
        >
          {radioLoading ? (
            <span
              aria-hidden="true"
              className="h-[17px] w-[17px] animate-spin rounded-full border-2 border-line border-t-accent-soft"
            />
          ) : (
            <RadioIcon className="h-[19px] w-[19px]" />
          )}
          {autoRadio ? (
            <span aria-hidden="true" className="absolute bottom-0 h-1 w-1 rounded-full bg-accent-soft" />
          ) : null}
        </button>
        <button
          type="button"
          onClick={toggleQueue}
          aria-label={queueOpen ? 'Close queue' : 'Open queue'}
          aria-expanded={queueOpen}
          aria-controls="queue-panel"
          title="Queue"
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition-colors duration-150 ${
            queueOpen
              ? 'bg-hover text-accent-soft'
              : 'text-muted hover:bg-hover hover:text-ink'
          }`}
        >
          <QueueIcon className="h-[19px] w-[19px]" />
        </button>
        <button
          type="button"
          onClick={toggleMute}
          aria-label={volumeLabel}
          aria-pressed={muted || volume === 0}
          title={volumeLabel}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-hover hover:text-ink"
        >
          <VolumeIcon className="h-[19px] w-[19px]" />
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
          className="range w-20 min-w-0 lg:w-24 xl:w-28"
          style={{ '--fill': `${volumePct}%` } as CSSProperties}
        />
      </div>
    </footer>
  );
}

function formatRate(rate: number): string {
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
