import { useState, type CSSProperties, type ReactNode } from 'react';
import { useApp } from '../store';
import { EQ_FREQUENCIES, EQ_PRESETS } from '../services/audioFx';
import type { DiscoveryLanguage, StreamingQuality } from '../types';
import {
  CheckIcon,
  ChevronDownIcon,
  DownloadIcon,
  ImportIcon,
  PencilIcon,
  RotateCcwIcon,
  SearchIcon,
  SlidersIcon,
  SparkleIcon,
  XIcon,
} from './icons';

const APK_DOWNLOAD_URL =
  import.meta.env.VITE_APK_DOWNLOAD_URL ||
  'https://github.com/arnishmajhi-gif/SWAR/releases/latest/download/SWAR.apk';
const APK_HELPER_NOTE = 'Tap Open after download, then tap Install';

const SECTION_LABEL =
  'mb-2 px-1 text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#94A3B8]';
const CARD =
  'overflow-hidden rounded-2xl border border-[#252A40] bg-[#121521] shadow-[0_18px_50px_-24px_rgba(0,0,0,0.8)]';
const ROW =
  'flex flex-col gap-3 border-b border-[#252A40] px-5 py-4 transition-colors duration-150 last:border-b-0 hover:bg-[#1A1E2E] sm:flex-row sm:items-center sm:justify-between';
const SELECT =
  'h-10 w-full appearance-none rounded-lg border border-[#252A40] bg-[#0B0D14] pl-3 pr-9 text-sm font-semibold text-[#F1F5F9] outline-none transition-colors hover:border-[#303757] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/25 sm:w-auto';
const PILL_BUTTON =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#252A40] bg-[#1A1E2E] px-4 text-xs font-bold text-[#F1F5F9] transition-colors duration-150 hover:border-[#3B82F6]/50 hover:bg-[#252A40] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]';

const LANGUAGE_OPTIONS: readonly { value: DiscoveryLanguage; label: string }[] = [
  { value: 'auto', label: 'Auto (Bengali + Hindi + English)' },
  { value: 'bengali', label: 'Bengali' },
  { value: 'hindi', label: 'Hindi' },
  { value: 'punjabi', label: 'Punjabi' },
  { value: 'english', label: 'English' },
];

const QUALITY_OPTIONS: readonly { value: StreamingQuality; label: string }[] = [
  { value: 'automatic', label: 'Automatic' },
  { value: 'high', label: 'High (320 kbps)' },
  { value: 'normal', label: 'Normal (160 kbps)' },
];

function formatBand(frequency: number): string {
  return frequency >= 1000 ? `${frequency / 1000}kHz` : `${frequency}Hz`;
}

function formatGain(gain: number): string {
  if (Math.abs(gain) < 0.005) return '0';
  const text = Number.isInteger(gain) ? `${gain}` : gain.toFixed(1);
  return gain > 0 ? `+${text}` : text;
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#121521] ${
        checked ? 'bg-[#3B82F6]' : 'bg-[#252A40]'
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.45)] transition-all duration-150 ${
          checked ? 'left-[22px]' : 'left-0.5'
        }`}
      />
    </button>
  );
}

function RowCopy({
  htmlFor,
  title,
  description,
}: {
  htmlFor?: string;
  title: string;
  description: ReactNode;
}) {
  const titleClass = 'block text-sm font-bold text-[#F1F5F9]';
  return (
    <div className="min-w-0">
      {htmlFor ? (
        <label htmlFor={htmlFor} className={`${titleClass} cursor-pointer`}>
          {title}
        </label>
      ) : (
        <p className={titleClass}>{title}</p>
      )}
      <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">{description}</p>
    </div>
  );
}

function SelectShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative w-full shrink-0 sm:w-auto">
      {children}
      <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
    </div>
  );
}

export function SettingsView() {
  const {
    navigate,
    authUser,
    profile,
    settings,
    updateSettings,
    autoRadio,
    toggleAutoRadio,
    crossfadeSeconds,
    setCrossfadeSeconds,
    eqBands,
    eqPreset,
    eqSpatial,
    fxStatus,
    setEqBand,
    selectEqPreset,
    toggleSpatial,
    resetEq,
    openImportModal,
  } = useApp();
  const [filter, setFilter] = useState('');

  const query = filter.trim().toLowerCase();
  const matches = (...parts: Array<string | undefined>) =>
    !query || parts.some((part) => (part ?? '').toLowerCase().includes(query));

  // Section + row visibility for the live search filter.
  const showAccount = matches(
    'Account',
    'Edit profile & login info',
    'display name bio photo Google sign-in email',
  );
  const showLanguage = matches(
    'Language & Region',
    'Preferred regional mix & discovery language',
    'Bengali Hindi Punjabi English regional discovery auto',
  );
  const showQuality = matches(
    'Audio Quality & Playback',
    'Streaming quality',
    'bitrate high normal automatic 320 kbps 160 kbps data',
  );
  const showNormalize = matches(
    'Audio Quality & Playback',
    'Normalize volume',
    'loudness compressor quiet loud levels',
  );
  const showCrossfade = matches(
    'Audio Quality & Playback',
    'Crossfade songs',
    'fade transition seconds slider 0s 12s',
  );
  const showAutoplay = matches(
    'Audio Quality & Playback',
    'Autoplay similar songs',
    'auto play radio continue queue',
  );
  const showCompact = matches(
    'Your Library',
    'Use compact library layout',
    'sidebar slim single-line rows density',
  );
  const showImport = matches(
    'Your Library',
    'Import music from other apps',
    'Import library CSV share link files playlist',
  );
  const showQueue = matches(
    'Display & Controls',
    'Show queue panel on click of play',
    'queue panel open playback',
  );
  const showShortcuts = matches(
    'Display & Controls',
    'Enable keyboard shortcuts',
    'keyboard hotkeys space arrow keys seek mute',
  );
  const showAtmosphere = matches(
    'Display & Controls',
    'Swar Atmosphere (Ambient Player Glow)',
    'ambient player glow album colors cover wash visualizer atmosphere mood',
  );
  const showBatteryAtmosphere = matches(
    'Display & Controls',
    'Battery-Friendly Atmosphere Mode',
    'battery saver reduced motion static tint ambient atmosphere animation',
  );
  const showEq = matches(
    'Playback Equalizer',
    'Equalizer 5-band EQ Spatial Audio',
    '60Hz 230Hz 910Hz 3.6kHz 14kHz -12dB +12dB bass vocal warm flat preset reset',
  );
  const showTrackActivity = matches(
    'Listening Activity & Privacy',
    'Track listening activity & recaps',
    'history recents privacy',
  );
  const showCreatedPlaylists = matches(
    'Listening Activity & Privacy',
    'Show created playlists on profile',
    'profile playlists visibility',
  );
  const showAndroidApp = matches(
    'Android App',
    'Get Android App (.apk)',
    'download install apk android app mobile phone',
  );

  const anyVisible =
    showAccount ||
    showLanguage ||
    showQuality ||
    showNormalize ||
    showCrossfade ||
    showAutoplay ||
    showCompact ||
    showImport ||
    showQueue ||
    showShortcuts ||
    showAtmosphere ||
    showBatteryAtmosphere ||
    showEq ||
    showTrackActivity ||
    showCreatedPlaylists ||
    showAndroidApp;

  const listenerName = profile.displayName || authUser?.displayName || 'Swar listener';
  const accountDescription = authUser
    ? `Signed in as ${listenerName}${authUser.email ? ` · ${authUser.email}` : ''}. Update your display name, bio, photo and sign-in info.`
    : 'Sign in with Google, then update your display name, bio and profile photo.';

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-6">
      {/* Header + live filter */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#F1F5F9]">Settings</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Tune your sound, library layout, language and privacy.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Search settings"
            aria-label="Search settings"
            autoComplete="off"
            spellCheck={false}
            className="h-10 w-full rounded-full border border-[#252A40] bg-[#121521] pl-9 pr-9 text-sm font-medium text-[#F1F5F9] outline-none transition-colors placeholder:text-[#64748B] hover:border-[#303757] focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/25 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
          />
          {filter ? (
            <button
              type="button"
              onClick={() => setFilter('')}
              aria-label="Clear settings search"
              className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-[#94A3B8] transition-colors hover:bg-[#1A1E2E] hover:text-[#F1F5F9]"
            >
              <XIcon className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </header>

      {/* Account */}
      {showAccount ? (
        <section aria-label="Account">
          <h2 className={SECTION_LABEL}>Account</h2>
          <div className={CARD}>
            <div className={ROW}>
              <RowCopy title="Edit profile & login info" description={accountDescription} />
              <button
                type="button"
                onClick={() => navigate({ type: 'account' })}
                className={PILL_BUTTON}
              >
                <PencilIcon className="h-3.5 w-3.5" />
                Edit
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {/* Language & Region */}
      {showLanguage ? (
        <section aria-label="Language and region">
          <h2 className={SECTION_LABEL}>Language &amp; Region</h2>
          <div className={CARD}>
            <div className={ROW}>
              <RowCopy
                htmlFor="setting-discovery-language"
                title="Preferred regional mix & discovery language"
                description="Chooses the headline language for your regional Swar Mix and the languages used to discover fresh songs for you."
              />
              <SelectShell>
                <select
                  id="setting-discovery-language"
                  value={settings.discoveryLanguage}
                  onChange={(event) =>
                    updateSettings({
                      discoveryLanguage: event.target.value as DiscoveryLanguage,
                    })
                  }
                  className={SELECT}
                >
                  {LANGUAGE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </SelectShell>
            </div>
          </div>
        </section>
      ) : null}

      {/* Audio Quality & Playback */}
      {showQuality || showNormalize || showCrossfade || showAutoplay ? (
        <section aria-label="Audio quality and playback">
          <h2 className={SECTION_LABEL}>Audio Quality &amp; Playback</h2>
          <div className={CARD}>
            {showQuality ? (
              <div className={ROW}>
                <RowCopy
                  htmlFor="setting-streaming-quality"
                  title="Streaming quality"
                  description="Prefers the matching bitrate when a track offers several streams. Higher quality uses more data."
                />
                <SelectShell>
                  <select
                    id="setting-streaming-quality"
                    value={settings.streamingQuality}
                    onChange={(event) =>
                      updateSettings({
                        streamingQuality: event.target.value as StreamingQuality,
                      })
                    }
                    className={SELECT}
                  >
                    {QUALITY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </SelectShell>
              </div>
            ) : null}

            {showNormalize ? (
              <div className={ROW}>
                <RowCopy
                  title="Normalize volume"
                  description="Keeps quiet and loud tracks at a steadier level using a gentle compressor while audio effects are active."
                />
                <Toggle
                  checked={settings.normalizeVolume}
                  onChange={() => updateSettings({ normalizeVolume: !settings.normalizeVolume })}
                  label="Normalize volume"
                />
              </div>
            ) : null}

            {showCrossfade ? (
              <div className={ROW}>
                <RowCopy
                  title="Crossfade songs"
                  description="Fade the end of the current song into the next one over 0 to 12 seconds."
                />
                <div className="w-full shrink-0 sm:w-64">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-bold tabular-nums text-[#94A3B8]">
                    <span className={crossfadeSeconds > 0 ? 'text-[#93C5FD]' : ''}>
                      {crossfadeSeconds === 0 ? 'Off' : `${crossfadeSeconds}s`}
                    </span>
                    <span>
                      {crossfadeSeconds === 0
                        ? 'No fade'
                        : `Fade over ${crossfadeSeconds} ${crossfadeSeconds === 1 ? 'second' : 'seconds'}`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={12}
                    step={1}
                    value={crossfadeSeconds}
                    onChange={(event) => setCrossfadeSeconds(Number(event.target.value))}
                    aria-label="Crossfade songs in seconds"
                    aria-valuetext={crossfadeSeconds === 0 ? 'Off' : `${crossfadeSeconds} seconds`}
                    className="range mt-1.5 w-full"
                    style={{ '--fill': `${(crossfadeSeconds / 12) * 100}%` } as CSSProperties}
                  />
                  <div className="flex justify-between text-[10px] font-semibold tabular-nums text-[#64748B]">
                    <span>0s</span>
                    <span>12s</span>
                  </div>
                </div>
              </div>
            ) : null}

            {showAutoplay ? (
              <div className={ROW}>
                <RowCopy
                  title="Autoplay similar songs"
                  description="When the queue runs out, keep the music going with similar tracks picked from your taste."
                />
                <Toggle
                  checked={autoRadio}
                  onChange={toggleAutoRadio}
                  label="Autoplay similar songs"
                />
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Your Library */}
      {showCompact || showImport ? (
        <section aria-label="Your library">
          <h2 className={SECTION_LABEL}>Your Library</h2>
          <div className={CARD}>
            {showCompact ? (
              <div className={ROW}>
                <RowCopy
                  title="Use compact library layout"
                  description="Show playlists in the sidebar as slimmer single-line rows so more of your library fits on screen."
                />
                <Toggle
                  checked={settings.compactLibrary}
                  onChange={() => updateSettings({ compactLibrary: !settings.compactLibrary })}
                  label="Use compact library layout"
                />
              </div>
            ) : null}

            {showImport ? (
              <div className={ROW}>
                <div className="min-w-0">
                  <p className="block text-sm font-bold text-[#F1F5F9]">
                    Import music from other apps
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">
                    Bring playlists across from a share link, CSV export, pasted track list or your
                    own files.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openImportModal()}
                  className={PILL_BUTTON}
                >
                  <ImportIcon className="h-4 w-4 text-[#60A5FA]" />
                  Import library
                </button>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Display & Controls */}
      {showQueue || showShortcuts || showAtmosphere || showBatteryAtmosphere ? (
        <section aria-label="Display and controls">
          <h2 className={SECTION_LABEL}>Display &amp; Controls</h2>
          <div className={CARD}>
            {showQueue ? (
              <div className={ROW}>
                <RowCopy
                  title="Show queue panel on click of play"
                  description="Open the play queue automatically whenever you start a playlist, album or mix."
                />
                <Toggle
                  checked={settings.showQueueOnPlay}
                  onChange={() => updateSettings({ showQueueOnPlay: !settings.showQueueOnPlay })}
                  label="Show queue panel on click of play"
                />
              </div>
            ) : null}

            {showShortcuts ? (
              <div className={ROW}>
                <div className="min-w-0">
                  <p className="block text-sm font-bold text-[#F1F5F9]">Enable keyboard shortcuts</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">
                    Control playback while you browse, unless you are typing in a field.
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-medium text-[#94A3B8]">
                    <span className="inline-flex items-center gap-1.5">
                      <kbd className="rounded-md border border-[#303757] bg-[#0B0D14] px-1.5 py-0.5 font-sans font-bold text-[#E2E8F0]">
                        Space
                      </kbd>
                      Play / pause
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <kbd className="rounded-md border border-[#303757] bg-[#0B0D14] px-1.5 py-0.5 font-sans font-bold text-[#E2E8F0]">
                        ←
                      </kbd>
                      <kbd className="rounded-md border border-[#303757] bg-[#0B0D14] px-1.5 py-0.5 font-sans font-bold text-[#E2E8F0]">
                        →
                      </kbd>
                      Seek 5 seconds
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <kbd className="rounded-md border border-[#303757] bg-[#0B0D14] px-1.5 py-0.5 font-sans font-bold text-[#E2E8F0]">
                        M
                      </kbd>
                      Mute
                    </span>
                  </div>
                </div>
                <Toggle
                  checked={settings.keyboardShortcuts}
                  onChange={() => updateSettings({ keyboardShortcuts: !settings.keyboardShortcuts })}
                  label="Enable keyboard shortcuts"
                />
              </div>
            ) : null}

            {showAtmosphere ? (
              <div className={ROW}>
                <RowCopy
                  title="Swar Atmosphere (Ambient Player Glow)"
                  description="Adds a soft album-coloured ambient wash, cover halo and gentle mood-matched motion to the Now Playing bar and mobile player while a track is playing."
                />
                <Toggle
                  checked={settings.swarAtmosphere}
                  onChange={() => updateSettings({ swarAtmosphere: !settings.swarAtmosphere })}
                  label="Swar Atmosphere (Ambient Player Glow)"
                />
              </div>
            ) : null}

            {showBatteryAtmosphere ? (
              <div className={ROW}>
                <RowCopy
                  title="Battery-Friendly Atmosphere Mode"
                  description="Keeps the soft album-art colour tint while turning off animated wave and breathing motion. Also respects reduced-motion preferences."
                />
                <Toggle
                  checked={settings.batteryFriendlyAtmosphere}
                  onChange={() =>
                    updateSettings({
                      batteryFriendlyAtmosphere: !settings.batteryFriendlyAtmosphere,
                    })
                  }
                  label="Battery-Friendly Atmosphere Mode"
                />
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Playback Equalizer */}
      {showEq ? (
        <section aria-label="Playback equalizer">
          <h2 className={SECTION_LABEL}>Playback Equalizer</h2>
          <div className="rounded-2xl border border-[#252A40] bg-[#121521] p-5 shadow-[0_18px_50px_-24px_rgba(0,0,0,0.8)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#252A40] bg-[#1A1E2E] text-[#60A5FA]">
                  <SlidersIcon className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-[#F1F5F9]">5-Band Equalizer</h3>
                  <p className="mt-0.5 max-w-md text-xs leading-relaxed text-[#94A3B8]">
                    Shape five frequency bands from -12 dB to +12 dB. Changes apply live and are
                    saved on this device.
                  </p>
                </div>
              </div>
              <button type="button" onClick={resetEq} className={PILL_BUTTON}>
                <RotateCcwIcon className="h-3.5 w-3.5" />
                Reset EQ
              </button>
            </div>

            <p className="mt-5 text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#64748B]">
              Preset
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {EQ_PRESETS.map((preset) => {
                const active = eqPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => selectEqPreset(preset.id)}
                    aria-pressed={active}
                    title={preset.description}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                      active
                        ? 'border-[#3B82F6]/60 bg-[#3B82F6]/15 text-[#BFDBFE]'
                        : 'border-[#252A40] bg-[#0B0D14]/60 text-[#94A3B8] hover:border-[#303757] hover:bg-[#1A1E2E] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {active ? <CheckIcon className="h-3.5 w-3.5" /> : null}
                    {preset.label}
                  </button>
                );
              })}
              {eqPreset === 'custom' ? (
                <span className="inline-flex h-8 items-center rounded-full border border-[#7C3AED]/45 bg-[#7C3AED]/15 px-3 text-xs font-bold text-[#DDD6FE]">
                  Custom
                </span>
              ) : null}
            </div>

            <div className="mt-5 flex items-center justify-between text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#64748B]">
              <span>5 bands</span>
              <span>-12 dB to +12 dB</span>
            </div>
            <div className="mt-2 space-y-2.5 rounded-xl border border-[#252A40] bg-[#0B0D14]/60 px-3.5 py-3.5">
              {EQ_FREQUENCIES.map((frequency, index) => {
                const gain = eqBands[index] ?? 0;
                const fill = `${((gain + 12) / 24) * 100}%`;
                const band = formatBand(frequency);
                const boosted = Math.abs(gain) > 0.01;
                return (
                  <div key={frequency} className="flex items-center gap-3">
                    <span className="w-14 shrink-0 text-xs font-extrabold tabular-nums text-[#F1F5F9]">
                      {band}
                    </span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={gain}
                      onChange={(event) => setEqBand(index, Number(event.target.value))}
                      aria-label={`${band} band gain`}
                      aria-valuetext={`${formatGain(gain)} decibels`}
                      className="range min-w-0 flex-1"
                      style={{ '--fill': fill } as CSSProperties}
                    />
                    <span
                      className={`w-16 shrink-0 text-right text-[11px] font-bold tabular-nums ${
                        boosted ? 'text-[#93C5FD]' : 'text-[#64748B]'
                      }`}
                    >
                      {formatGain(gain)} dB
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 flex flex-col gap-3 rounded-xl border border-[#252A40] bg-[#0B0D14]/60 px-3.5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-bold text-[#F1F5F9]">
                  <SparkleIcon className="h-4 w-4 text-[#60A5FA]" />
                  Spatial Audio
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">
                  Widens the stereo image with a short spatial impulse for a late-night room feel.
                  Works best with headphones.
                </p>
              </div>
              <Toggle checked={eqSpatial} onChange={toggleSpatial} label="Spatial Audio" />
            </div>

            <p className="mt-3 text-[11px] leading-relaxed text-[#64748B]">
              {fxStatus === 'checking'
                ? 'Checking whether this stream allows Web Audio processing…'
                : fxStatus === 'active'
                  ? 'Audio effects active — processed live through Web Audio on this device.'
                  : fxStatus === 'unavailable' || fxStatus === 'bypassed'
                    ? 'Bypassed for this stream — the current source does not allow Web Audio processing, so audio keeps playing normally.'
                    : 'Pick a preset or move a slider to shape the sound. Saved on this device.'}
            </p>
          </div>
        </section>
      ) : null}

      {/* Listening Activity & Privacy */}
      {showTrackActivity || showCreatedPlaylists ? (
        <section aria-label="Listening activity and privacy">
          <h2 className={SECTION_LABEL}>Listening Activity &amp; Privacy</h2>
          <div className={CARD}>
            {showTrackActivity ? (
              <div className={ROW}>
                <RowCopy
                  title="Track listening activity & recaps"
                  description="Save played songs to Recents and use them to shape your Swar Mixes and listening recaps."
                />
                <Toggle
                  checked={settings.trackListeningActivity}
                  onChange={() =>
                    updateSettings({ trackListeningActivity: !settings.trackListeningActivity })
                  }
                  label="Track listening activity & recaps"
                />
              </div>
            ) : null}

            {showCreatedPlaylists ? (
              <div className={ROW}>
                <RowCopy
                  title="Show created playlists on profile"
                  description="Display the playlists you created and imported in the Your Playlists section of your profile."
                />
                <Toggle
                  checked={settings.showCreatedPlaylists}
                  onChange={() =>
                    updateSettings({ showCreatedPlaylists: !settings.showCreatedPlaylists })
                  }
                  label="Show created playlists on profile"
                />
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Android App */}
      {showAndroidApp ? (
        <section aria-label="Android app">
          <h2 className={SECTION_LABEL}>Android App</h2>
          <div className={CARD}>
            <div className={ROW}>
              <RowCopy
                title="SWAR for Android"
                description="Install the SWAR Android app for background playback and lock-screen controls."
              />
              <div className="flex shrink-0 flex-col items-start gap-1.5 sm:items-end">
                <a
                  href={APK_DOWNLOAD_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${PILL_BUTTON} whitespace-nowrap`}
                >
                  <DownloadIcon className="h-3.5 w-3.5" />
                  Get Android App (.apk)
                </a>
                <p className="text-[10px] leading-snug text-[#94A3B8]">{APK_HELPER_NOTE}</p>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {!anyVisible ? (
        <div className="rounded-2xl border border-dashed border-[#252A40] bg-[#121521] px-6 py-12 text-center">
          <SearchIcon className="mx-auto h-6 w-6 text-[#64748B]" />
          <p className="mt-3 text-sm font-bold text-[#F1F5F9]">
            No settings match “{filter.trim()}”
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
            Try “equalizer”, “crossfade”, “language”, “privacy” or “shortcuts”.
          </p>
          <button
            type="button"
            onClick={() => setFilter('')}
            className="mt-4 inline-flex h-9 items-center rounded-full border border-[#252A40] bg-[#1A1E2E] px-4 text-xs font-bold text-[#F1F5F9] transition-colors hover:bg-[#252A40]"
          >
            Clear search
          </button>
        </div>
      ) : null}
    </div>
  );
}
