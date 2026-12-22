import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useApp } from '../store';
import { tracksById } from '../data/catalog';
import {
  MOOD_META,
  TIME_OF_DAY_META,
  buildSampleStory,
  formatMinutesLong,
  formatMinutesText,
  getStorySnapshot,
  timeframeLabel,
  type StoryArtistEntry,
  type StorySnapshot,
  type StorySongEntry,
  type StoryTimeframe,
} from '../services/listeningStats';
import { CoverArt } from './CoverArt';
import {
  CheckIcon,
  ListPlusIcon,
  PlayIcon,
  SparkleIcon,
  VolumeHighIcon,
  VolumeMuteIcon,
  XIcon,
} from './icons';

const SLIDE_MS = 6000;
const SNIPPET_MS = 12_000;
const SLIDE_COUNT = 5;

const SLIDE_LABELS = [
  'Listening time',
  'Your number one song',
  'Top 5 countdown',
  'Your listening persona',
  'Keepsake and Top Mix',
] as const;

const TIMEFRAMES: readonly StoryTimeframe[] = ['week', 'month', 'year'];

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

type ChartTab = 'songs' | 'artists';
type SnippetStatus = 'idle' | 'loading' | 'playing' | 'blocked' | 'unavailable';

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function storyStreamUrl(song: StorySongEntry | null): string | undefined {
  if (!song) return undefined;
  const own = song.streams?.find((stream) => Boolean(stream?.url))?.url;
  if (own) return own;
  const live = tracksById[song.id];
  return live?.streams?.find((stream) => Boolean(stream?.url))?.url;
}

/** Counts up from 0 to `target` with an ease-out curve (instant for reduced motion). */
function useCountUp(target: number, durationMs = 1100): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (target <= 0) {
      setValue(0);
      return undefined;
    }
    const reduce =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setValue(target);
      return undefined;
    }
    const startedAt = performance.now();
    const timer = window.setInterval(() => {
      const t = Math.min(1, (performance.now() - startedAt) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(target * eased));
      if (t >= 1) window.clearInterval(timer);
    }, 33);
    return () => window.clearInterval(timer);
  }, [target, durationMs]);
  return value;
}

/* ------------------------------------------------------------------ */
/*  Small shared pieces                                                */
/* ------------------------------------------------------------------ */

function SampleBadge({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span className="inline-flex items-center rounded-full border border-[#A78BFA]/35 bg-[#A78BFA]/10 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.16em] text-[#C4B5FD]">
      Sample
    </span>
  );
}

function SlideEyebrow({
  snapshot,
  usingSample,
}: {
  snapshot: StorySnapshot;
  usingSample: boolean;
}) {
  const showRange = !snapshot.label.startsWith(snapshot.rangeLabel);
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#94A3B8]">
      <span>{snapshot.label}</span>
      {showRange ? (
        <>
          <span aria-hidden="true" className="h-1 w-1 rounded-full bg-[#64748B]" />
          <span className="normal-case tracking-[0.06em] text-[#64748B]">{snapshot.rangeLabel}</span>
        </>
      ) : null}
      <SampleBadge show={usingSample} />
    </div>
  );
}

function MiniBars() {
  return (
    <span aria-hidden="true" className="flex h-3.5 items-end gap-[3px]">
      {[0, 1, 2, 3, 4].map((index) => (
        <span
          key={index}
          className="eq-bar h-full w-[3px] rounded-full bg-gradient-to-t from-[#3B82F6] to-[#A78BFA]"
          style={{ animationDelay: `${index * 0.13}s`, animationDuration: `${0.78 + (index % 2) * 0.22}s` }}
        />
      ))}
    </span>
  );
}

interface PreviewSampleProps {
  usingSample: boolean;
  onPreviewSample: () => void;
}

function EmptySlide({
  snapshot,
  usingSample,
  onPreviewSample,
  emoji,
  title,
  body,
}: PreviewSampleProps & {
  snapshot: StorySnapshot;
  emoji: string;
  title: string;
  body: string;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-7 py-6 text-center">
      <SlideEyebrow snapshot={snapshot} usingSample={usingSample} />
      <span
        aria-hidden="true"
        className="mt-6 grid h-20 w-20 place-items-center rounded-3xl border border-dashed border-[#3B82F6]/40 bg-[#0B0D14]/60 text-3xl"
      >
        {emoji}
      </span>
      <h3 className="mt-4 text-lg font-extrabold tracking-tight text-[#F1F5F9]">{title}</h3>
      <p className="mt-1.5 max-w-[290px] text-[13px] leading-relaxed text-[#94A3B8]">{body}</p>
      {!usingSample ? (
        <button
          type="button"
          data-story-control
          onClick={onPreviewSample}
          className="pointer-events-auto mt-5 inline-flex items-center gap-1.5 rounded-full border border-[#A78BFA]/45 bg-[#7C3AED]/15 px-4 py-2 text-xs font-bold text-[#DDD6FE] transition-colors hover:bg-[#7C3AED]/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD]"
        >
          <SparkleIcon className="h-3.5 w-3.5" /> Preview Sample
        </button>
      ) : null}
    </div>
  );
}

/** Shown for listeners with zero real plays instead of seeded sample stats. */
function EmptyStoryState() {
  return (
    <div className="flex min-h-full flex-col items-center justify-center px-6 py-10 text-center sm:px-8">
      <span
        aria-hidden="true"
        className="grid h-20 w-20 place-items-center rounded-3xl border border-[#252A40] bg-gradient-to-br from-[#3B82F6]/15 to-[#7C3AED]/15 text-3xl shadow-inner"
      >
        🎧
      </span>
      <p className="mt-5 text-[10px] font-extrabold uppercase tracking-[0.22em] text-[#60A5FA]">
        Your Sound Story
      </p>
      <h3 className="mt-2 text-2xl font-extrabold tracking-tight text-[#F1F5F9]">
        No listening history yet
      </h3>
      <p className="mt-2 max-w-[300px] text-sm leading-relaxed text-[#94A3B8]">
        Play a few songs to unlock your Sound Story. Your minutes, top tracks, artists, and persona
        will appear here once you start listening.
      </p>
      <p className="mt-4 max-w-[300px] rounded-2xl border border-[#252A40] bg-[#0B0D14]/60 px-4 py-3 text-xs font-medium leading-relaxed text-[#94A3B8]">
        Nothing is pre-filled or estimated — this space reflects only what you actually play.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Slide 1 — Listening time roll-up                                   */
/* ------------------------------------------------------------------ */

function TimeSlide({
  snapshot,
  usingSample,
  onPreviewSample,
}: PreviewSampleProps & { snapshot: StorySnapshot }) {
  const counted = useCountUp(snapshot.minutesListened);
  const minutesLabel = formatMinutesText(counted);
  const nothingPlayed = snapshot.tracksPlayed === 0 && snapshot.audiobooksPlayed === 0;

  const songWord = snapshot.tracksPlayed === 1 ? 'song' : 'songs';
  const bookWord = snapshot.audiobooksPlayed === 1 ? 'audiobook' : 'audiobooks';
  const subline =
    snapshot.tracksPlayed > 0 && snapshot.audiobooksPlayed > 0
      ? `Across ${snapshot.tracksPlayed.toLocaleString('en-US')} ${songWord} and ${snapshot.audiobooksPlayed.toLocaleString('en-US')} ${bookWord}.`
      : snapshot.tracksPlayed > 0
        ? `Across ${snapshot.tracksPlayed.toLocaleString('en-US')} ${songWord}.`
        : snapshot.audiobooksPlayed > 0
          ? `Across ${snapshot.audiobooksPlayed.toLocaleString('en-US')} ${bookWord}.`
          : 'Press play and your story starts with the very first note.';

  return (
    <div className="flex h-full flex-col items-center justify-center px-6 pb-2 pt-3 text-center sm:px-8">
      <SlideEyebrow snapshot={snapshot} usingSample={usingSample} />

      <p className="mt-6 text-[11px] font-extrabold uppercase tracking-[0.22em] text-[#94A3B8]">
        You listened for
      </p>
      <div className="relative mt-2 flex items-center justify-center">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute h-28 w-64 rounded-full bg-[#3B82F6]/30 blur-3xl"
        />
        <p
          className="text-gradient relative text-[62px] font-extrabold leading-none tracking-[-0.045em] drop-shadow-[0_0_34px_rgba(96,165,250,0.45)] sm:text-[74px]"
          aria-label={`${minutesLabel} listened`}
        >
          {minutesLabel}
        </p>
      </div>
      <p className="mt-3 max-w-[300px] text-sm font-medium leading-relaxed text-[#CBD5E1]">
        {subline}
      </p>

      <div className="mt-5 grid w-full max-w-[330px] grid-cols-2 gap-2.5">
        <div className="rounded-2xl border border-[#252A40] bg-[#0B0D14]/55 px-3.5 py-3">
          <p className="text-xl font-extrabold tabular-nums leading-none text-[#F1F5F9]">
            {snapshot.tracksPlayed.toLocaleString('en-US')}
          </p>
          <p className="mt-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#94A3B8]">
            {snapshot.tracksPlayed === 1 ? 'Song played' : 'Songs played'}
          </p>
        </div>
        <div className="rounded-2xl border border-[#252A40] bg-[#0B0D14]/55 px-3.5 py-3">
          <p className="text-xl font-extrabold tabular-nums leading-none text-[#F1F5F9]">
            {snapshot.audiobooksPlayed.toLocaleString('en-US')}
          </p>
          <p className="mt-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#94A3B8]">
            {snapshot.audiobooksPlayed === 1 ? 'Audiobook played' : 'Audiobooks played'}
          </p>
        </div>
      </div>

      <p className="mt-5 max-w-[330px] rounded-2xl border border-[#252A40] bg-[#0B0D14]/60 px-4 py-3 text-xs font-semibold leading-relaxed text-[#94A3B8]">
        {snapshot.comparison}
      </p>

      {usingSample ? (
        <p className="mt-3 text-[11px] font-medium text-[#64748B]">
          Sample preview — your real minutes fill in as you listen.
        </p>
      ) : nothingPlayed ? (
        <button
          type="button"
          data-story-control
          onClick={onPreviewSample}
          className="pointer-events-auto mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#A78BFA]/45 bg-[#7C3AED]/15 px-4 py-1.5 text-[11px] font-bold text-[#DDD6FE] transition-colors hover:bg-[#7C3AED]/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD]"
        >
          <SparkleIcon className="h-3 w-3" /> Preview Sample
        </button>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Slide 2 — Your #1 song + automatic snippet                         */
/* ------------------------------------------------------------------ */

function TopSongSlide({
  snapshot,
  usingSample,
  onPreviewSample,
  muted,
  snippetStatus,
  onRetrySnippet,
  onPlaySong,
}: PreviewSampleProps & {
  snapshot: StorySnapshot;
  muted: boolean;
  snippetStatus: SnippetStatus;
  onRetrySnippet: () => void;
  onPlaySong: (song: StorySongEntry) => void;
}) {
  const song = snapshot.topSong;
  if (!song) {
    return (
      <EmptySlide
        snapshot={snapshot}
        usingSample={usingSample}
        onPreviewSample={onPreviewSample}
        emoji="🎵"
        title="Your #1 song will land here"
        body="Play a song or two this period and the track you kept coming back to takes center stage."
      />
    );
  }

  const playWord = song.plays === 1 ? 'play' : 'plays';

  return (
    <div className="flex h-full flex-col items-center justify-center px-6 pb-2 pt-2 text-center sm:px-8">
      <SlideEyebrow snapshot={snapshot} usingSample={usingSample} />

      <div className="relative mb-3 mt-5 flex items-center justify-center">
        <span
          aria-hidden="true"
          className="story-glow pointer-events-none absolute -inset-7 rounded-full blur-2xl"
          style={{
            background:
              'radial-gradient(circle, rgba(96,165,250,0.55) 0%, rgba(124,58,237,0.4) 46%, transparent 72%)',
          }}
        />
        <div className="story-float relative">
          <div className="relative h-[164px] w-[164px] overflow-hidden rounded-2xl border border-white/10 bg-[#1A1E2E] shadow-2xl sm:h-[176px] sm:w-[176px]">
            <CoverArt art={song.art} label={`${song.title} artwork`} />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-white/10"
            />
          </div>
          <span className="absolute -left-3 -top-3 inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#3B82F6] to-[#7C3AED] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.14em] text-white shadow-lg shadow-[#3B82F6]/30">
            <SparkleIcon className="h-3 w-3" /> Your #1
          </span>
        </div>
      </div>

      <h3 className="line-clamp-2 max-w-[330px] text-xl font-extrabold leading-tight tracking-tight text-[#F1F5F9] sm:text-2xl">
        {song.title}
      </h3>
      <p className="mt-1 truncate max-w-[300px] text-sm font-semibold text-[#94A3B8]">{song.artist}</p>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
        <span className="rounded-full border border-[#3B82F6]/25 bg-[#3B82F6]/10 px-3 py-1 text-[11px] font-bold text-[#93C5FD]">
          {song.plays.toLocaleString('en-US')} {playWord}
        </span>
        <span className="rounded-full border border-[#7C3AED]/25 bg-[#7C3AED]/10 px-3 py-1 text-[11px] font-bold text-[#C4B5FD]">
          {formatMinutesLong(song.seconds)} listened
        </span>
      </div>

      <div className="mt-3 flex min-h-[28px] items-center justify-center" aria-live="polite">
        {snippetStatus === 'playing' ? (
          <span className="inline-flex items-center gap-2 rounded-full border border-[#3B82F6]/30 bg-[#0B0D14]/70 px-3 py-1 text-[11px] font-bold text-[#BFDBFE]">
            <MiniBars /> Playing a 12-second snippet…
          </span>
        ) : snippetStatus === 'loading' ? (
          <span className="inline-flex items-center gap-2 rounded-full border border-[#252A40] bg-[#0B0D14]/70 px-3 py-1 text-[11px] font-semibold text-[#94A3B8]">
            <MiniBars /> Cueing up the best part…
          </span>
        ) : snippetStatus === 'blocked' ? (
          <button
            type="button"
            data-story-control
            onClick={onRetrySnippet}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[#3B82F6]/45 bg-[#3B82F6]/15 px-3.5 py-1.5 text-[11px] font-bold text-[#BFDBFE] transition-colors hover:bg-[#3B82F6]/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD]"
          >
            <PlayIcon className="h-3 w-3" /> Tap to hear a snippet
          </button>
        ) : snippetStatus === 'unavailable' ? (
          <span className="text-[11px] font-medium text-[#64748B]">
            No preview snippet for this track — press play to hear it all.
          </span>
        ) : muted ? (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#64748B]">
            <VolumeMuteIcon className="h-3.5 w-3.5" /> Preview muted — unmute to hear a snippet.
          </span>
        ) : (
          <span className="text-[11px] font-medium text-[#64748B]">
            A short preview plays while you’re on this slide.
          </span>
        )}
      </div>

      <button
        type="button"
        data-story-control
        onClick={() => onPlaySong(song)}
        className="pointer-events-auto mt-2 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#3B82F6] to-[#7C3AED] px-6 text-sm font-bold text-white shadow-lg shadow-[#3B82F6]/25 transition hover:scale-[1.03] hover:shadow-[#7C3AED]/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD]"
      >
        <PlayIcon className="h-4 w-4" /> Play Full Song
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Slide 3 — Top 5 countdown                                          */
/* ------------------------------------------------------------------ */

function ChartsSlide({
  snapshot,
  usingSample,
  onPreviewSample,
  onPlaySong,
  onPlayArtist,
}: PreviewSampleProps & {
  snapshot: StorySnapshot;
  onPlaySong: (song: StorySongEntry) => void;
  onPlayArtist: (artist: StoryArtistEntry) => void;
}) {
  const [tab, setTab] = useState<ChartTab>('songs');
  const songs = snapshot.topSongs.slice(0, 5);
  const artists = snapshot.topArtists.slice(0, 5);
  const tabButton = (active: boolean) =>
    `rounded-full px-3.5 py-1.5 text-[11px] font-bold leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD] ${
      active
        ? 'bg-gradient-to-r from-[#3B82F6] to-[#7C3AED] text-white shadow-md shadow-[#3B82F6]/20'
        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
    }`;

  return (
    <div className="flex h-full flex-col px-5 pb-2 pt-3 text-left sm:px-7">
      <SlideEyebrow snapshot={snapshot} usingSample={usingSample} />
      <h3 className="mt-3 text-center text-lg font-extrabold tracking-tight text-[#F1F5F9] sm:text-xl">
        Your Top 5 Countdown
      </h3>

      <div
        role="tablist"
        aria-label="Top 5 chart"
        className="mx-auto mt-3 inline-flex rounded-full border border-[#252A40] bg-[#0B0D14]/70 p-1"
      >
        <button
          type="button"
          role="tab"
          data-story-control
          aria-selected={tab === 'songs'}
          onClick={() => setTab('songs')}
          className={tabButton(tab === 'songs')}
        >
          Top 5 Songs
        </button>
        <button
          type="button"
          role="tab"
          data-story-control
          aria-selected={tab === 'artists'}
          onClick={() => setTab('artists')}
          className={tabButton(tab === 'artists')}
        >
          Top 5 Artists
        </button>
      </div>

      <div key={tab} role="tabpanel" className="mt-3.5 flex flex-1 flex-col justify-center gap-1.5">
        {tab === 'songs' ? (
          songs.length === 0 ? (
            <div className="flex flex-col items-center py-5 text-center">
              <p className="text-[13px] font-semibold text-[#94A3B8]">
                No songs played yet in this period.
              </p>
              {!usingSample ? (
                <button
                  type="button"
                  data-story-control
                  onClick={onPreviewSample}
                  className="pointer-events-auto mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#A78BFA]/45 bg-[#7C3AED]/15 px-4 py-1.5 text-[11px] font-bold text-[#DDD6FE] transition-colors hover:bg-[#7C3AED]/25"
                >
                  <SparkleIcon className="h-3 w-3" /> Preview Sample
                </button>
              ) : null}
            </div>
          ) : (
            songs.map((song, index) => (
              <button
                key={song.id}
                type="button"
                data-story-control
                onClick={() => onPlaySong(song)}
                style={{ animationDelay: `${110 + index * 90}ms` }}
                className="animate-fade-up group pointer-events-auto flex w-full items-center gap-3 rounded-2xl border border-transparent bg-[#0B0D14]/45 px-2.5 py-2 text-left transition-colors duration-150 hover:border-[#3B82F6]/45 hover:bg-[#1A1E2E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD]/70"
              >
                <span className="w-5 shrink-0 text-center text-base font-extrabold tabular-nums text-[#3B82F6]/80 transition-colors group-hover:text-[#93C5FD]">
                  {index + 1}
                </span>
                <span className="relative block h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[#1A1E2E] ring-1 ring-white/10">
                  <CoverArt art={song.art} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold text-[#F1F5F9]">
                    {song.title}
                  </span>
                  <span className="block truncate text-[11px] font-medium text-[#94A3B8]">
                    {song.artist}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-xs font-extrabold tabular-nums text-[#CBD5E1]">
                    {song.plays.toLocaleString('en-US')} {song.plays === 1 ? 'play' : 'plays'}
                  </span>
                  <span className="block text-[10px] font-semibold text-[#64748B]">
                    {formatMinutesLong(song.seconds)}
                  </span>
                </span>
              </button>
            ))
          )
        ) : artists.length === 0 ? (
          <div className="flex flex-col items-center py-5 text-center">
            <p className="text-[13px] font-semibold text-[#94A3B8]">
              Play a song to crown your top artist.
            </p>
            {!usingSample ? (
              <button
                type="button"
                data-story-control
                onClick={onPreviewSample}
                className="pointer-events-auto mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#A78BFA]/45 bg-[#7C3AED]/15 px-4 py-1.5 text-[11px] font-bold text-[#DDD6FE] transition-colors hover:bg-[#7C3AED]/25"
              >
                <SparkleIcon className="h-3 w-3" /> Preview Sample
              </button>
            ) : null}
          </div>
        ) : (
          artists.map((artist, index) => (
            <button
              key={artist.key}
              type="button"
              data-story-control
              onClick={() => onPlayArtist(artist)}
              style={{ animationDelay: `${110 + index * 90}ms` }}
              className="animate-fade-up group pointer-events-auto flex w-full items-center gap-3 rounded-2xl border border-transparent bg-[#0B0D14]/45 px-2.5 py-2 text-left transition-colors duration-150 hover:border-[#7C3AED]/50 hover:bg-[#1A1E2E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD]/70"
            >
              <span className="w-5 shrink-0 text-center text-base font-extrabold tabular-nums text-[#7C3AED]/90 transition-colors group-hover:text-[#C4B5FD]">
                {index + 1}
              </span>
              <span className="relative block h-11 w-11 shrink-0 overflow-hidden rounded-full bg-[#1A1E2E] ring-1 ring-white/10">
                <CoverArt art={artist.art} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-bold text-[#F1F5F9]">
                  {artist.name}
                </span>
                <span className="block truncate text-[11px] font-medium text-[#94A3B8]">
                  {artist.plays.toLocaleString('en-US')} {artist.plays === 1 ? 'play' : 'plays'}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-xs font-extrabold tabular-nums text-[#CBD5E1]">
                  {formatMinutesLong(artist.seconds)}
                </span>
                <span className="block text-[10px] font-semibold text-[#64748B]">listened</span>
              </span>
            </button>
          ))
        )}
      </div>

      <p className="mt-2 text-center text-[10px] font-semibold text-[#64748B]">
        Tap any row to start playing it right away.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Slide 4 — Persona aura                                             */
/* ------------------------------------------------------------------ */

const AURA_ORBIT_OUTER =
  'conic-gradient(from 0deg, rgba(59,130,246,0) 0deg, rgba(96,165,250,0.75) 110deg, rgba(196,181,253,0.85) 190deg, rgba(124,58,237,0.65) 260deg, rgba(59,130,246,0) 360deg)';
const AURA_ORBIT_INNER =
  'conic-gradient(from 180deg, rgba(255,255,255,0.85), rgba(255,255,255,0) 30%, rgba(196,181,253,0.7) 55%, rgba(255,255,255,0) 78%, rgba(147,197,253,0.85) 100%)';
const AURA_ORB =
  'radial-gradient(circle at 32% 28%, #BFDBFE 0%, #60A5FA 15%, #3B82F6 33%, #6D28D9 64%, #1E1B4B 100%)';
const AURA_RING_MASK = 'radial-gradient(circle, transparent 58%, black 61%)';

function VibeSlide({ snapshot, usingSample }: { snapshot: StorySnapshot; usingSample: boolean }) {
  const mood = MOOD_META[snapshot.dominantMood];
  const peak = TIME_OF_DAY_META[snapshot.peakTimeOfDay];
  const hasSignal = snapshot.hasData;
  const peakPct = Math.round(snapshot.peakTimeOfDayShare * 100);
  const moodPct = Math.round(snapshot.dominantMoodShare * 100);

  return (
    <div className="flex h-full flex-col items-center justify-center px-6 pb-2 pt-3 text-center sm:px-8">
      <SlideEyebrow snapshot={snapshot} usingSample={usingSample} />

      <div
        className="relative mt-3 grid h-40 w-40 place-items-center sm:h-44 sm:w-44"
        role="img"
        aria-label={`${snapshot.personaTitle} aura`}
      >
        <div
          aria-hidden="true"
          className="story-aura-spin absolute -inset-5 rounded-full opacity-70 blur-xl"
          style={{ background: AURA_ORBIT_OUTER }}
        />
        <div
          aria-hidden="true"
          className="story-aura-spin-reverse absolute -inset-1 rounded-full opacity-50 blur-md"
          style={{ background: AURA_ORBIT_OUTER }}
        />
        <div
          aria-hidden="true"
          className="story-aura-breathe absolute inset-2.5 rounded-full shadow-[0_0_60px_rgba(59,130,246,0.5),inset_0_0_36px_rgba(255,255,255,0.14)]"
          style={{ background: AURA_ORB }}
        />
        <div
          aria-hidden="true"
          className="story-aura-spin absolute inset-2.5 rounded-full opacity-70"
          style={{
            background: AURA_ORBIT_INNER,
            WebkitMaskImage: AURA_RING_MASK,
            maskImage: AURA_RING_MASK,
          }}
        />
        <span className="relative text-[52px] leading-none drop-shadow-[0_6px_18px_rgba(11,13,20,0.55)] sm:text-[58px]">
          {snapshot.personaEmoji}
        </span>
        <span
          aria-hidden="true"
          className="absolute left-2 top-5 h-1.5 w-1.5 rounded-full bg-white/90 shadow-[0_0_10px_rgba(255,255,255,0.95)]"
        />
        <span
          aria-hidden="true"
          className="absolute bottom-5 right-2 h-1 w-1 rounded-full bg-[#BAE6FD] shadow-[0_0_8px_rgba(186,230,253,0.95)]"
        />
        <span
          aria-hidden="true"
          className="absolute right-4 top-9 h-1 w-1 rounded-full bg-[#DDD6FE] shadow-[0_0_8px_rgba(221,214,254,0.95)]"
        />
      </div>

      <p className="mt-3 text-[10px] font-extrabold uppercase tracking-[0.22em] text-[#A78BFA]">
        Your listening persona
      </p>
      <h3 className="text-gradient mt-1 text-[25px] font-extrabold leading-tight tracking-tight sm:text-[28px]">
        {snapshot.personaTitle}
      </h3>
      <p className="mt-1.5 max-w-[330px] text-[13px] leading-relaxed text-[#94A3B8]">
        {snapshot.personaBlurb}
      </p>

      <div className="mt-4 grid w-full max-w-[340px] grid-cols-2 gap-2.5 text-left">
        <div className="rounded-2xl border border-[#252A40] bg-[#0B0D14]/55 px-3.5 py-2.5">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.13em] text-[#64748B]">
            Peak listening time
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-[13px] font-extrabold text-[#F1F5F9]">
            <span aria-hidden="true">{peak.emoji}</span>
            {peak.label}
          </p>
          <p className="mt-0.5 text-[11px] font-semibold leading-snug text-[#94A3B8]">
            {hasSignal ? `${peakPct}% of listens · ${peak.range}` : 'Shows up after your first listen'}
          </p>
        </div>
        <div className="rounded-2xl border border-[#252A40] bg-[#0B0D14]/55 px-3.5 py-2.5">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.13em] text-[#64748B]">
            Dominant mood
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-[13px] font-extrabold text-[#F1F5F9]">
            <span aria-hidden="true">{mood.emoji}</span>
            {mood.label}
          </p>
          <p className="mt-0.5 text-[11px] font-semibold leading-snug text-[#94A3B8]">
            {hasSignal ? `${moodPct}% of your listening time` : 'Your vibe appears as you play'}
          </p>
        </div>
      </div>

      {usingSample ? (
        <p className="mt-2.5 text-[11px] font-medium text-[#64748B]">Sample preview persona</p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Slide 5 — Keepsake + Save My Top Mix                               */
/* ------------------------------------------------------------------ */

function KeepsakeRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-[10px] font-extrabold uppercase tracking-[0.13em] text-[#64748B]">
        {label}
      </dt>
      <dd className="min-w-0 truncate text-right text-xs font-bold text-[#F1F5F9]" title={value}>
        {value}
      </dd>
    </div>
  );
}

function KeepsakeSlide({
  snapshot,
  usingSample,
  onPreviewSample,
  saved,
  onSave,
}: PreviewSampleProps & {
  snapshot: StorySnapshot;
  saved: boolean;
  onSave: () => void;
}) {
  const topSong = snapshot.topSong;
  const topArtist = snapshot.topArtist;
  const mixCount = Math.min(20, snapshot.topSongs.length);
  const canSave = mixCount > 0;
  const bookPart =
    snapshot.audiobooksPlayed > 0
      ? ` · ${snapshot.audiobooksPlayed.toLocaleString('en-US')} ${
          snapshot.audiobooksPlayed === 1 ? 'audiobook' : 'audiobooks'
        }`
      : '';

  return (
    <div className="flex h-full flex-col items-center justify-center px-5 pb-2 pt-3 text-center sm:px-8">
      <SlideEyebrow snapshot={snapshot} usingSample={usingSample} />
      <h3 className="mt-3 text-xl font-extrabold tracking-tight text-[#F1F5F9] sm:text-[22px]">
        Your keepsake card <span aria-hidden="true">💌</span>
      </h3>
      <p className="mt-1 text-xs font-semibold text-[#94A3B8]">
        A little time capsule from{' '}
        {snapshot.label.startsWith('This') ? snapshot.label.toLowerCase() : `your ${snapshot.label} recap`}.
      </p>

      <div className="relative mt-3.5 w-full max-w-[352px] overflow-hidden rounded-2xl border border-[#252A40] bg-gradient-to-br from-[#151A2C] via-[#121521] to-[#1C1636] p-4 text-left shadow-card">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full bg-[#7C3AED]/25 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-14 -left-10 h-32 w-32 rounded-full bg-[#3B82F6]/15 blur-2xl"
        />
        <dl className="relative space-y-2.5">
          <KeepsakeRow label="Time listened" value={formatMinutesText(snapshot.minutesListened)} />
          <KeepsakeRow
            label="Songs played"
            value={`${snapshot.tracksPlayed.toLocaleString('en-US')}${bookPart}`}
          />
          <KeepsakeRow label="Top artist" value={topArtist ? topArtist.name : '—'} />
          <KeepsakeRow
            label="#1 song"
            value={topSong ? `${topSong.title} — ${topSong.artist}` : '—'}
          />
          <KeepsakeRow label="Your persona" value={`${snapshot.personaEmoji} ${snapshot.personaTitle}`} />
          <KeepsakeRow
            label="Active streak"
            value={
              snapshot.streakDays > 0
                ? `🔥 ${snapshot.streakDays}-day streak`
                : 'Starts with today’s listen'
            }
          />
        </dl>
      </div>

      <button
        type="button"
        data-story-control
        onClick={onSave}
        disabled={!canSave && !saved}
        className={`pointer-events-auto mt-4 inline-flex h-11 w-full max-w-[352px] items-center justify-center gap-2 rounded-full px-6 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD] ${
          saved
            ? 'border border-[#34D399]/45 bg-[#34D399]/10 text-[#6EE7B7] hover:bg-[#34D399]/15'
            : 'bg-gradient-to-r from-[#3B82F6] to-[#7C3AED] text-white shadow-lg shadow-[#3B82F6]/25 hover:scale-[1.02] hover:shadow-[#7C3AED]/30 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:scale-100'
        }`}
      >
        {saved ? (
          <>
            <CheckIcon className="h-4 w-4" /> Saved to Your Playlists ✓
          </>
        ) : (
          <>
            <ListPlusIcon className="h-4 w-4" /> Save My Top Mix
          </>
        )}
      </button>

      <p className="mt-2.5 max-w-[330px] text-[11px] font-medium leading-relaxed text-[#64748B]">
        {saved
          ? 'Tap again to open your saved playlist in Your Playlists.'
          : canSave
            ? `${
                usingSample ? 'Saves these sample songs as' : 'Saves'
              } a real, playable playlist of your top ${mixCount} ${
                mixCount === 1 ? 'song' : 'songs'
              } in Your Playlists.`
            : 'Play a few songs first — then your Top Mix can be saved.'}
      </p>

      {!canSave && !usingSample ? (
        <button
          type="button"
          data-story-control
          onClick={onPreviewSample}
          className="pointer-events-auto mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-[#A78BFA]/45 bg-[#7C3AED]/15 px-4 py-1.5 text-[11px] font-bold text-[#DDD6FE] transition-colors hover:bg-[#7C3AED]/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD]"
        >
          <SparkleIcon className="h-3 w-3" /> Preview Sample
        </button>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Modal shell                                                        */
/* ------------------------------------------------------------------ */

export function SoundStoryModal() {
  const {
    listeningStats,
    storyTimeframe,
    closeSoundStory,
    playStorySong,
    playArtist,
    saveStoryMix,
    pauseMainForPreview,
    resumeMainAfterPreview,
    clearPreviewPause,
    navigate,
    muted,
    toggleMute,
    notify,
    catalogVersion,
  } = useApp();

  const panelRef = useRef<HTMLDivElement>(null);
  const slideRef = useRef(0);
  const progressRef = useRef(0);

  const [slide, setSlide] = useState(0);
  const [progress, setProgress] = useState(0);
  const [timerEpoch, setTimerEpoch] = useState(0);
  const [timeframe, setTimeframe] = useState<StoryTimeframe>(storyTimeframe);
  const [sampleMode, setSampleMode] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [holding, setHolding] = useState(false);
  const [hoveredControl, setHoveredControl] = useState(false);
  const [focusedControl, setFocusedControl] = useState(false);
  const [snippetStatus, setSnippetStatus] = useState<SnippetStatus>('idle');
  const [snippetNonce, setSnippetNonce] = useState(0);
  const [savedMix, setSavedMix] = useState<{ key: string; id: string } | null>(null);

  /* ---------------- Snapshots ---------------- */

  // Keep the period labels (and "today") fresh if the deck stays open across midnight.
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [storyTimeframe]);

  const realSnapshot = useMemo(
    () => getStorySnapshot(listeningStats, timeframe, now),
    [listeningStats, timeframe, now],
  );
  const usingSample = sampleMode;
  // `catalogVersion` lets an explicit sample preview reuse freshly fetched songs.
  const sampleSnapshot = useMemo(
    () => (usingSample ? buildSampleStory(timeframe, now) : null),
    [usingSample, timeframe, now, catalogVersion],
  );
  const snapshot = sampleSnapshot ?? realSnapshot;
  const showEmptyState = !usingSample && !realSnapshot.hasData;

  const topSong = snapshot.topSong;
  const topSongId = topSong?.id ?? '';
  const previewUrl = slide === 1 ? storyStreamUrl(topSong) : undefined;

  /* ---------------- Slide navigation & auto-advance ---------------- */

  const goToSlide = useCallback((index: number) => {
    const next = Math.max(0, Math.min(SLIDE_COUNT - 1, index));
    if (next === slideRef.current) return;
    slideRef.current = next;
    progressRef.current = 0;
    setProgress(0);
    setSlide(next);
  }, []);

  const goNext = useCallback(() => goToSlide(slideRef.current + 1), [goToSlide]);
  const goPrev = useCallback(() => goToSlide(slideRef.current - 1), [goToSlide]);

  /** Restarts the current slide's timer (timeframe / sample changes, progress bar tap). */
  const resetProgress = useCallback(() => {
    progressRef.current = 0;
    setProgress(0);
    setTimerEpoch((value) => value + 1);
  }, []);

  const paused = holding || hoveredControl || focusedControl || showEmptyState;

  useEffect(() => {
    if (paused) return undefined;
    let last = performance.now();
    // A short interval (instead of rAF) keeps the countdown honest even if the
    // tab is briefly occluded or the browser throttles frame callbacks.
    const timer = window.setInterval(() => {
      const stamp = performance.now();
      const dt = Math.min(150, Math.max(0, stamp - last));
      last = stamp;
      progressRef.current = Math.min(1, progressRef.current + dt / SLIDE_MS);
      setProgress(progressRef.current);
      if (progressRef.current >= 1) {
        // The last slide fills its bar and rests there; earlier slides advance.
        if (slideRef.current < SLIDE_COUNT - 1) {
          goToSlide(slideRef.current + 1);
        } else {
          window.clearInterval(timer);
        }
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [paused, slide, timerEpoch, goToSlide]);

  // Press-and-hold anywhere on the deck pauses the countdown until release.
  useEffect(() => {
    if (!holding) return undefined;
    const release = () => setHolding(false);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
    };
  }, [holding]);

  /* ---------------- Focus, keyboard & cleanup ---------------- */

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        closeSoundStory();
        return;
      }
      if (event.key === 'ArrowRight') {
        if (showEmptyState) return;
        event.preventDefault();
        goNext();
        return;
      }
      if (event.key === 'ArrowLeft') {
        if (showEmptyState) return;
        event.preventDefault();
        goPrev();
        return;
      }
      if (event.key !== 'Tab') return;

      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) =>
          el.getAttribute('aria-hidden') !== 'true' &&
          el.tabIndex !== -1 &&
          el.getClientRects().length > 0,
      );
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!active || !panel.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeSoundStory, goNext, goPrev, showEmptyState]);

  /* ---------------- Slide 2 automatic preview snippet ---------------- */

  useEffect(() => {
    if (slide !== 1) return undefined;
    if (muted) {
      setSnippetStatus('idle');
      return undefined;
    }
    if (!topSongId || !previewUrl) {
      setSnippetStatus('unavailable');
      return undefined;
    }

    // Hold the main player where it is; it resumes when the snippet ends or
    // the listener leaves this slide (unless they start new playback instead).
    pauseMainForPreview();
    setSnippetStatus('loading');

    let cancelled = false;
    let sought = false;
    let started = false;
    let stopTimer = 0;
    let fadeTimer = 0;

    const audio = new Audio(previewUrl);
    audio.preload = 'auto';
    audio.muted = false;
    audio.volume = 1;

    const clearTimers = () => {
      if (stopTimer) window.clearTimeout(stopTimer);
      if (fadeTimer) window.clearInterval(fadeTimer);
      stopTimer = 0;
      fadeTimer = 0;
    };

    const seekToHook = () => {
      if (cancelled || sought) return;
      sought = true;
      try {
        const duration = audio.duration;
        if (Number.isFinite(duration) && duration > 2) {
          const startAt = duration > 26 ? duration * 0.25 : Math.min(duration * 0.15, 6);
          audio.currentTime = Math.max(0, Math.min(startAt, Math.max(0, duration - 2)));
        }
      } catch {
        /* seeking is best-effort — playback just starts from the top */
      }
    };

    const fadeOutAndStop = () => {
      if (cancelled || !started) {
        clearTimers();
        return;
      }
      if (fadeTimer) return;
      fadeTimer = window.setInterval(() => {
        if (cancelled) return;
        const nextVolume = Math.max(0, audio.volume - 0.085);
        try {
          audio.volume = nextVolume;
        } catch {
          /* ignore */
        }
        if (nextVolume <= 0.001) {
          clearTimers();
          try {
            audio.pause();
          } catch {
            /* ignore */
          }
        }
      }, 60);
    };

    const onLoadedMetadata = () => seekToHook();
    const onError = () => {
      if (cancelled) return;
      clearTimers();
      try {
        audio.pause();
      } catch {
        /* ignore */
      }
      setSnippetStatus('unavailable');
    };
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('error', onError);

    const attempt = audio.play();
    if (attempt && typeof attempt.then === 'function') {
      attempt
        .then(() => {
          if (cancelled) {
            try {
              audio.pause();
            } catch {
              /* ignore */
            }
            return;
          }
          started = true;
          seekToHook();
          setSnippetStatus('playing');
          stopTimer = window.setTimeout(fadeOutAndStop, SNIPPET_MS);
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          const name = (error as { name?: string } | null)?.name;
          if (name === 'AbortError') return;
          clearTimers();
          setSnippetStatus(name === 'NotAllowedError' ? 'blocked' : 'unavailable');
        });
    }

    return () => {
      cancelled = true;
      clearTimers();
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('error', onError);
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {
        /* ignore */
      }
      resumeMainAfterPreview();
    };
  }, [slide, muted, topSongId, previewUrl, snippetNonce, pauseMainForPreview, resumeMainAfterPreview]);

  /* ---------------- Handlers ---------------- */

  const handleTimeframe = (next: StoryTimeframe) => {
    if (next === timeframe) return;
    setTimeframe(next);
    setNow(Date.now());
    resetProgress();
  };

  const handleToggleSample = () => {
    setSampleMode(!usingSample);
    resetProgress();
  };

  const handlePreviewSample = () => {
    setSampleMode(true);
    resetProgress();
  };

  /** Stops any snippet without letting it resume the old track, then plays `song`. */
  const handlePlaySong = (song: StorySongEntry) => {
    clearPreviewPause();
    playStorySong(song);
    closeSoundStory();
  };

  const handlePlayArtist = (artist: StoryArtistEntry) => {
    if (!artist.artistId) {
      notify(`No playable songs found for ${artist.name}`);
      return;
    }
    clearPreviewPause();
    closeSoundStory();
    void playArtist(artist.artistId, { label: artist.name });
  };

  const mixKey = `${timeframe}:${usingSample ? 'sample' : 'real'}`;
  const isSaved = savedMix?.key === mixKey;

  const handleSaveMix = () => {
    if (savedMix && savedMix.key === mixKey) {
      navigate({ type: 'playlist', id: savedMix.id });
      closeSoundStory();
      return;
    }
    const label = timeframeLabel(timeframe, now);
    const count = snapshot.topSongs.length;
    const title = `My Top Mix · ${label}`;
    const description = usingSample
      ? `A sample Sound Story Top Mix of ${count} ${count === 1 ? 'song' : 'songs'} from your ${label} preview.`
      : `Your top ${count} ${count === 1 ? 'song' : 'songs'} from Your Sound Story · ${label}.`;
    const id = saveStoryMix(snapshot.topSongs, title, description);
    if (!id) {
      notify('Play a few songs first — then your Top Mix can be saved');
      return;
    }
    setSavedMix({ key: mixKey, id });
    notify('✨ Saved your Top Mix to Your Playlists');
  };

  const handleRetrySnippet = () => setSnippetNonce((value) => value + 1);

  /* ---------------- Pointer helpers (hold / hover / focus pause) ---------------- */

  const handleControlOver = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest?.('[data-story-control]')) setHoveredControl(true);
  };
  const handleControlOut = (event: ReactPointerEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as HTMLElement | null;
    if (!next || !next.closest?.('[data-story-control]')) setHoveredControl(false);
  };
  const handleControlFocus = (event: ReactFocusEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (!target?.matches?.(':focus-visible')) return;
    if (target.closest?.('[data-story-control]')) setFocusedControl(true);
  };
  const handleControlBlur = (event: ReactFocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as HTMLElement | null;
    if (!next || !next.closest?.('[data-story-control]')) setFocusedControl(false);
  };

  /** Body click zones: left 30% goes back, right 70% moves forward. */
  const handleBodyClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (showEmptyState) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest?.('button, a, input, [data-story-control]')) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = (event.clientX - rect.left) / rect.width;
    if (ratio < 0.3) goPrev();
    else goNext();
  };

  const currentIndex = Math.min(SLIDE_COUNT - 1, slide);

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-3 sm:p-5">
      <div
        aria-hidden="true"
        onClick={closeSoundStory}
        className="animate-fade-in absolute inset-0 bg-[#05070D]/80 backdrop-blur-md"
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sound-story-title"
        tabIndex={-1}
        onPointerDown={() => setHolding(true)}
        onPointerOver={handleControlOver}
        onPointerOut={handleControlOut}
        onPointerLeave={() => setHoveredControl(false)}
        onFocus={handleControlFocus}
        onBlur={handleControlBlur}
        className="animate-pop relative z-10 flex max-h-[92dvh] min-h-[560px] w-full max-w-md flex-col justify-between overflow-hidden rounded-3xl border border-[#252A40] bg-[#121521] shadow-2xl outline-none"
      >
        {/* Ambient midnight glows */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 h-64 w-72 -translate-x-1/2 rounded-full bg-[#3B82F6]/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -right-16 h-64 w-64 rounded-full bg-[#7C3AED]/20 blur-3xl"
        />

        {/* Header: progress bars, timeframe pills, sample & mute toggles, close */}
        <header className="relative z-20 shrink-0 px-5 pt-5 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <p
              id="sound-story-title"
              className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#94A3B8]"
            >
              <SparkleIcon className="h-3.5 w-3.5 text-[#60A5FA]" /> Your Sound Story
            </p>
            <button
              type="button"
              data-story-control
              onClick={closeSoundStory}
              aria-label="Close Sound Story"
              title="Close (Esc)"
              className="grid h-8 w-8 place-items-center rounded-full border border-[#252A40] bg-[#0B0D14]/60 text-[#94A3B8] transition-colors hover:border-[#3B82F6]/50 hover:bg-[#1A1E2E] hover:text-[#F1F5F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD]"
            >
              <XIcon className="h-4 w-4" />
            </button>
          </div>

          {!showEmptyState ? (
            <div className="mt-3 flex items-center gap-1.5" role="group" aria-label="Story progress">
              {SLIDE_LABELS.map((label, index) => {
                const fill = index < currentIndex ? 1 : index === currentIndex ? progress : 0;
                return (
                  <button
                    key={label}
                    type="button"
                    data-story-control
                    onClick={() => {
                      resetProgress();
                      goToSlide(index);
                    }}
                    aria-label={`Slide ${index + 1} of ${SLIDE_COUNT}: ${label}`}
                    aria-current={index === currentIndex ? 'step' : undefined}
                    className="group flex h-4 flex-1 items-center rounded-full focus-visible:outline-none"
                  >
                    <span className="relative h-1.5 w-full overflow-hidden rounded-full bg-[#252A40] transition-colors group-hover:bg-[#343B58]">
                      <span
                        className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#3B82F6] to-[#A78BFA]"
                        style={{ width: `${Math.max(0, Math.min(1, fill)) * 100}%` }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
            <div
              role="group"
              aria-label="Story timeframe"
              className="inline-flex rounded-full border border-[#252A40] bg-[#0B0D14]/70 p-1"
            >
              {TIMEFRAMES.map((item) => {
                const active = timeframe === item;
                return (
                  <button
                    key={item}
                    type="button"
                    data-story-control
                    aria-pressed={active}
                    onClick={() => handleTimeframe(item)}
                    className={`rounded-full px-2.5 py-1.5 text-[11px] font-bold leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD] ${
                      active
                        ? 'bg-gradient-to-r from-[#3B82F6] to-[#7C3AED] text-white shadow-md shadow-[#3B82F6]/20'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {timeframeLabel(item, now)}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-story-control
                aria-pressed={usingSample}
                onClick={handleToggleSample}
                title="Switch between your real listening story and a rich sample"
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-bold leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD] ${
                  usingSample
                    ? 'border-[#A78BFA]/50 bg-[#7C3AED]/20 text-[#DDD6FE] hover:bg-[#7C3AED]/30'
                    : 'border-[#252A40] bg-[#0B0D14]/60 text-[#94A3B8] hover:border-[#A78BFA]/40 hover:text-[#F1F5F9]'
                }`}
              >
                <SparkleIcon className="h-3 w-3" /> Preview Sample
              </button>
              <button
                type="button"
                data-story-control
                aria-pressed={muted}
                onClick={toggleMute}
                aria-label={muted ? 'Unmute preview' : 'Mute preview'}
                title={muted ? 'Unmute preview (M)' : 'Mute preview (M)'}
                className="grid h-8 w-8 place-items-center rounded-full border border-[#252A40] bg-[#0B0D14]/60 text-[#94A3B8] transition-colors hover:border-[#3B82F6]/50 hover:bg-[#1A1E2E] hover:text-[#F1F5F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD]"
              >
                {muted ? (
                  <VolumeMuteIcon className="h-4 w-4" />
                ) : (
                  <VolumeHighIcon className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Slide body: tap the left 30% to go back, the right 70% to go forward */}
        <div
          onClick={showEmptyState ? undefined : handleBodyClick}
          className="no-scrollbar relative z-10 min-h-0 flex-1 select-none overflow-y-auto"
        >
          {showEmptyState ? (
            <EmptyStoryState />
          ) : (
            <div
              key={`${timeframe}:${usingSample ? 'sample' : 'real'}:${slide}`}
              className="animate-fade-in pointer-events-none relative flex min-h-full flex-col justify-center"
            >
              {slide === 0 ? (
                <TimeSlide
                  snapshot={snapshot}
                  usingSample={usingSample}
                  onPreviewSample={handlePreviewSample}
                />
              ) : null}

              {slide === 1 ? (
                <TopSongSlide
                  snapshot={snapshot}
                  usingSample={usingSample}
                  onPreviewSample={handlePreviewSample}
                  muted={muted}
                  snippetStatus={snippetStatus}
                  onRetrySnippet={handleRetrySnippet}
                  onPlaySong={handlePlaySong}
                />
              ) : null}

              {slide === 2 ? (
                <ChartsSlide
                  snapshot={snapshot}
                  usingSample={usingSample}
                  onPreviewSample={handlePreviewSample}
                  onPlaySong={handlePlaySong}
                  onPlayArtist={handlePlayArtist}
                />
              ) : null}

              {slide === 3 ? <VibeSlide snapshot={snapshot} usingSample={usingSample} /> : null}

              {slide === 4 ? (
                <KeepsakeSlide
                  snapshot={snapshot}
                  usingSample={usingSample}
                  onPreviewSample={handlePreviewSample}
                  saved={isSaved}
                  onSave={handleSaveMix}
                />
              ) : null}
            </div>
          )}
        </div>

        {/* Footer hint */}
        <footer className="relative z-20 shrink-0 px-5 pb-4 pt-2 text-center text-[10px] font-semibold tracking-wide text-[#64748B]">
          {showEmptyState ? (
            <span>Play a few songs to unlock your story · Preview Sample is optional</span>
          ) : (
            <>
              <span className="hidden sm:inline">Tap the sides or use ← → to flip · Hold anywhere to pause</span>
              <span className="sm:hidden">Tap sides to flip · Hold to pause</span>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
