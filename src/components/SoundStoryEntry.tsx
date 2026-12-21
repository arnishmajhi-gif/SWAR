import { useApp } from '../store';
import {
  formatMinutesCompact,
  formatMinutesLong,
  getStorySnapshot,
  getTodaySummary,
  timeOfDayGreeting,
} from '../services/listeningStats';
import { CoverArt } from './CoverArt';
import { PlayIcon } from './icons';

const EQ_BAR_HEIGHTS = [52, 100, 72, 40] as const;

/** Tiny 4-bar wave: dances while audio plays, breathes gently when idle. */
function StoryEqWave({ playing }: { playing: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="mt-0.5 flex h-11 w-11 shrink-0 items-end justify-center gap-[3px] rounded-2xl border border-[#252A40] bg-[#0B0D14]/70 px-2 pb-2.5 pt-2"
    >
      {EQ_BAR_HEIGHTS.map((height, index) => (
        <span
          key={index}
          className={`w-[3px] rounded-full bg-gradient-to-t from-[#3B82F6] to-[#A78BFA] ${
            playing ? 'eq-bar' : 'story-bar-breathe'
          }`}
          style={{
            height: `${height}%`,
            animationDelay: `${index * 0.17}s`,
            animationDuration: playing ? `${0.82 + index * 0.11}s` : `${3 + index * 0.35}s`,
          }}
        />
      ))}
    </span>
  );
}

function StreakBadge({ streak, idleLabel }: { streak: number; idleLabel?: string }) {
  if (streak >= 1) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#FB923C]/25 bg-[#FB923C]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#FDBA74]">
        <span aria-hidden="true">🔥</span> {streak}-day streak
      </span>
    );
  }
  if (!idleLabel) return null;
  return (
    <span className="inline-flex items-center rounded-full border border-[#252A40] bg-[#0B0D14]/50 px-2.5 py-0.5 text-[11px] font-semibold text-[#94A3B8]">
      {idleLabel}
    </span>
  );
}

/**
 * Home companion banner (rendered right beside Swar Mixes): a live, breezy
 * summary of today's listening with quick replay of the week's #1 song and a
 * button that opens the full Sound Story deck.
 */
export function SoundStoryBanner() {
  const { listeningStats, isPlaying, openSoundStory, playStorySong } = useApp();
  const now = Date.now();
  const today = getTodaySummary(listeningStats, now);
  const week = getStorySnapshot(listeningStats, 'week', now);
  const streak = week.streakDays;

  const greetingLine = `${
    today.secondsListened > 0
      ? `${timeOfDayGreeting(now)} — ${formatMinutesLong(today.secondsListened)} listened today.`
      : `${timeOfDayGreeting(now)} — 0 min listened today.`
  }`;

  const detailLine = week.topArtist
    ? `Top artist this week: ${week.topArtist.name}${
        week.topSong ? ` · “${week.topSong.title}” is your #1 song.` : '.'
      }`
    : 'Play a few songs to shape your story — or preview a sample recap right now.';

  const topSong = week.topSong;

  return (
    <section aria-label="Your Sound Story">
      <div className="relative flex flex-col gap-4 overflow-hidden rounded-2xl border border-[#252A40] bg-gradient-to-r from-[#121521] via-[#161B2E] to-[#1C1636] p-5 transition-all hover:border-[#3B82F6]/60 sm:flex-row sm:items-center sm:justify-between">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-14 -top-24 h-52 w-52 rounded-full bg-[#7C3AED]/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-16 h-40 w-40 rounded-full bg-[#3B82F6]/10 blur-3xl"
        />

        <div className="relative flex min-w-0 items-start gap-4">
          <StoryEqWave playing={isPlaying} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-extrabold tracking-tight text-[#F1F5F9] sm:text-lg">
                Your Sound Story <span aria-hidden="true">✨</span>
              </h2>
              <StreakBadge streak={streak} />
            </div>
            <p className="mt-1.5 text-sm font-semibold text-[#CBD5E1]">{greetingLine}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">{detailLine}</p>
          </div>
        </div>

        <div className="relative flex flex-wrap items-center gap-2 sm:shrink-0">
          {topSong ? (
            <button
              type="button"
              onClick={() => playStorySong(topSong)}
              aria-label={`Play your number one song this week, ${topSong.title} by ${topSong.artist}`}
              title={`#1 this week · Play “${topSong.title}”`}
              className="inline-flex h-10 min-w-0 max-w-full items-center gap-2 rounded-full border border-[#252A40] bg-[#0B0D14]/60 py-1 pl-1 pr-3.5 text-left text-xs font-semibold text-[#CBD5E1] transition-colors hover:border-[#3B82F6]/50 hover:bg-[#1A1E2E] hover:text-[#F1F5F9] sm:max-w-[240px]"
            >
              <span className="relative h-8 w-8 shrink-0">
                <span className="absolute inset-0 block overflow-hidden rounded-full bg-[#1A1E2E] ring-1 ring-white/10">
                  <CoverArt art={topSong.art} />
                </span>
                <span className="absolute -bottom-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full bg-gradient-to-br from-[#3B82F6] to-[#7C3AED] text-white ring-2 ring-[#121521]">
                  <PlayIcon className="h-2 w-2" />
                </span>
              </span>
              <span className="min-w-0 truncate">
                <span className="text-[#A78BFA]">#1</span>
                <span className="mx-1 text-[#64748B]">·</span>
                {topSong.title}
              </span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => openSoundStory('week')}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#3B82F6] to-[#7C3AED] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#3B82F6]/25 transition hover:scale-[1.02] hover:shadow-[#7C3AED]/30"
          >
            Open Sound Story <span aria-hidden="true">✨</span>
          </button>
        </div>
      </div>
    </section>
  );
}

/**
 * Profile summary card (below the Profile action bar): Today / This Week /
 * This Year minutes, active streak and a launch button for the Sound Story.
 */
export function SoundStorySummaryCard() {
  const { listeningStats, openSoundStory } = useApp();
  const now = Date.now();
  const today = getTodaySummary(listeningStats, now);
  const week = getStorySnapshot(listeningStats, 'week', now);
  const year = getStorySnapshot(listeningStats, 'year', now);

  const cells = [
    { label: 'Today', minutes: today.minutesListened },
    { label: 'This Week', minutes: week.minutesListened },
    { label: 'This Year', minutes: year.minutesListened },
  ];

  return (
    <section
      aria-label="Your Sound Story summary"
      className="relative mt-5 overflow-hidden rounded-2xl border border-[#252A40] bg-gradient-to-r from-[#121521] via-[#161B2E] to-[#1C1636] p-5 transition-all hover:border-[#3B82F6]/60 sm:p-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-16 -top-24 h-52 w-52 rounded-full bg-[#3B82F6]/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 right-0 h-52 w-52 rounded-full bg-[#7C3AED]/20 blur-3xl"
      />

      <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-extrabold tracking-tight text-[#F1F5F9]">
              Your Sound Story <span aria-hidden="true">✨</span>
            </h2>
            <StreakBadge streak={week.streakDays} idleLabel="Start your streak today" />
          </div>
          <p className="mt-1.5 text-xs text-[#94A3B8]">
            Weekly, monthly and yearly recaps of the music and stories you love.
          </p>

          <dl className="mt-4 grid max-w-md grid-cols-3 gap-2.5">
            {cells.map((cell) => (
              <div
                key={cell.label}
                className="rounded-xl border border-[#252A40] bg-[#0B0D14]/55 px-3 py-2.5"
              >
                <dt className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#94A3B8]">
                  {cell.label}
                </dt>
                <dd className="mt-1 flex items-baseline gap-1">
                  <span className="text-lg font-extrabold tabular-nums text-[#F1F5F9] sm:text-xl">
                    {formatMinutesCompact(cell.minutes)}
                  </span>
                  <span className="text-[11px] font-semibold text-[#94A3B8]">min</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <button
          type="button"
          onClick={() => openSoundStory('week')}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-full bg-gradient-to-r from-[#3B82F6] to-[#7C3AED] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#3B82F6]/25 transition hover:scale-[1.02] hover:shadow-[#7C3AED]/30 lg:self-center"
        >
          Open Sound Story <span aria-hidden="true">✨</span>
        </button>
      </div>
    </section>
  );
}
