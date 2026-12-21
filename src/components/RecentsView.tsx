import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../store';
import { artForId, tracksById } from '../data/catalog';
import type { HistoryEntry } from '../services/cloudSync';
import type { PlaylistActivityEntry } from '../types';
import { CoverArt } from './CoverArt';
import { PlaylistCover } from './PlaylistCover';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  ClockIcon,
  DotsIcon,
  PlayIcon,
  TrashIcon,
} from './icons';

interface RecentTrack {
  id: string;
  title: string;
  artist: string;
  at: number;
  artwork?: string;
}

interface AlbumGroupEntry {
  kind: 'album';
  key: string;
  at: number;
  album: string;
  artist: string;
  coverSeed: string;
  artwork?: string;
  tracks: RecentTrack[];
}

interface SingleEntry {
  kind: 'single';
  key: string;
  at: number;
  track: RecentTrack;
  album?: string;
}

interface ActivityRecentEntry {
  kind: 'activity';
  key: string;
  at: number;
  activity: PlaylistActivityEntry;
}

type RecentEntry = AlbumGroupEntry | SingleEntry | ActivityRecentEntry;

type RawRecent =
  | { kind: 'history'; at: number; entry: HistoryEntry }
  | { kind: 'activity'; at: number; entry: PlaylistActivityEntry };

interface RecentBucket {
  key: string;
  label: string;
  entries: RecentEntry[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

function toTimestamp(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function formatClock(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  return new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function bucketOf(timestamp: number, now: Date, yesterdayStart: number, todayStart: number): { key: string; label: string } {
  if (timestamp <= 0) return { key: 'earlier', label: 'Earlier' };
  const date = new Date(timestamp);
  const dayStart = startOfDay(date);
  if (dayStart === todayStart) return { key: 'today', label: 'Today' };
  if (dayStart === yesterdayStart) return { key: 'yesterday', label: 'Yesterday' };
  const label = date.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
  return { key: `day-${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`, label };
}

function albumKeyOf(entry: HistoryEntry): string {
  const albumId = typeof entry.albumId === 'string' ? entry.albumId.trim() : '';
  if (albumId) return `id:${albumId}`;
  const album = typeof entry.album === 'string' ? entry.album.trim() : '';
  if (!album) return '';
  return `name:${album.toLowerCase()}|${(entry.artist ?? '').trim().toLowerCase()}`;
}

function songWord(count: number): string {
  return count === 1 ? 'song' : 'songs';
}

function activityMeta(activity: PlaylistActivityEntry): string {
  const count = Number.isFinite(activity.addedCount) && activity.addedCount > 0
    ? activity.addedCount
    : activity.tracks.length;
  switch (activity.kind) {
    case 'imported':
      return `Playlist • ${count} ${songWord(count)} imported`;
    case 'tracks-added':
      return `Playlist • ${count} ${songWord(count)} added`;
    case 'restored':
      return `Playlist • Restored${count > 0 ? ` • ${count} ${songWord(count)}` : ''}`;
    case 'created':
    default:
      return `Playlist • Created${count > 0 ? ` • ${count} ${songWord(count)}` : ''}`;
  }
}

function activityTracks(activity: PlaylistActivityEntry): RecentTrack[] {
  if (!Array.isArray(activity.tracks)) return [];
  const fallbackAt = toTimestamp(activity.at);
  return activity.tracks
    .filter((track) => track && typeof track.id === 'string' && track.id)
    .map((track) => {
      const item: RecentTrack = {
        id: track.id,
        title: track.title || 'Unknown song',
        artist: track.artist || 'Unknown artist',
        at: toTimestamp(track.at) || fallbackAt,
      };
      if (track.artwork) item.artwork = track.artwork;
      return item;
    });
}

function EntryMenu({
  label,
  onPlay,
  onRemove,
}: {
  label: string;
  onPlay: () => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={`More actions for ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        className="grid h-8 w-8 place-items-center rounded-full text-[#94A3B8] transition-colors duration-150 hover:bg-[#252A40] hover:text-[#F1F5F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
      >
        <DotsIcon className="h-[18px] w-[18px]" />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label={`Actions for ${label}`}
          className="animate-pop absolute right-0 top-[calc(100%+4px)] z-30 w-44 rounded-xl border border-[#252A40] bg-[#121521] p-1.5 shadow-2xl"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onPlay();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-[#F1F5F9] transition-colors hover:bg-[#1A1E2E]"
          >
            <PlayIcon className="h-4 w-4 text-[#94A3B8]" />
            Play
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onRemove();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-red-200 transition-colors hover:bg-red-500/10"
          >
            <TrashIcon className="h-4 w-4 text-red-300" />
            Remove entry
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function RecentsView() {
  const {
    authUser,
    recentHistory,
    recentActivity,
    customPlaylists,
    clearRecents,
    removeRecentEntries,
    removeActivityEntry,
    navigate,
    playCollection,
    openAuthModal,
    notify,
  } = useApp();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const rawItems = useMemo<RawRecent[]>(() => {
    const out: RawRecent[] = [];
    for (const entry of recentHistory ?? []) {
      if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id) continue;
      out.push({ kind: 'history', at: toTimestamp(entry.playedAt), entry });
    }
    for (const entry of recentActivity ?? []) {
      if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id) continue;
      out.push({ kind: 'activity', at: toTimestamp(entry.at), entry });
    }
    out.sort((a, b) => b.at - a.at);
    return out;
  }, [recentHistory, recentActivity]);

  const entries = useMemo<RecentEntry[]>(() => {
    const out: RecentEntry[] = [];
    let index = 0;
    while (index < rawItems.length) {
      const current = rawItems[index];
      if (current.kind === 'activity') {
        out.push({
          kind: 'activity',
          key: `activity-${current.entry.id}`,
          at: current.at,
          activity: current.entry,
        });
        index += 1;
        continue;
      }

      const key = albumKeyOf(current.entry);
      let end = index + 1;
      if (key) {
        while (end < rawItems.length) {
          const next = rawItems[end];
          if (!next || next.kind !== 'history') break;
          if (albumKeyOf(next.entry) !== key) break;
          end += 1;
        }
      }
      const run = rawItems.slice(index, end);
      const historyRun = run
        .filter((item): item is { kind: 'history'; at: number; entry: HistoryEntry } => item.kind === 'history');

      if (historyRun.length >= 2) {
        const first = historyRun[0].entry;
        const last = historyRun[historyRun.length - 1].entry;
        const artist = first.artist || 'Various artists';
        const album: AlbumGroupEntry = {
          kind: 'album',
          key: `album-${first.id}-${last.id}-${historyRun[0].at}`,
          at: historyRun[0].at,
          album: first.album?.trim() || artist,
          artist,
          coverSeed: first.id,
          tracks: historyRun.map(({ entry, at }) => {
            const track: RecentTrack = {
              id: entry.id,
              title: entry.title || 'Unknown song',
              artist: entry.artist || 'Unknown artist',
              at,
            };
            if (entry.artwork) track.artwork = entry.artwork;
            return track;
          }),
        };
        if (first.artwork) album.artwork = first.artwork;
        out.push(album);
      } else {
        const item = historyRun[0];
        const single: SingleEntry = {
          kind: 'single',
          key: `history-${item.entry.id}`,
          at: item.at,
          track: {
            id: item.entry.id,
            title: item.entry.title || 'Unknown song',
            artist: item.entry.artist || 'Unknown artist',
            at: item.at,
            ...(item.entry.artwork ? { artwork: item.entry.artwork } : {}),
          },
        };
        if (item.entry.album?.trim()) single.album = item.entry.album.trim();
        out.push(single);
      }
      index = end;
    }
    return out;
  }, [rawItems]);

  const buckets = useMemo<RecentBucket[]>(() => {
    const now = new Date();
    const todayStart = startOfDay(now);
    const yesterdayStart = todayStart - 24 * 60 * 60 * 1000;
    const map = new Map<string, RecentBucket>();
    const list: RecentBucket[] = [];
    for (const entry of entries) {
      const bucket = bucketOf(entry.at, now, yesterdayStart, todayStart);
      let existing = map.get(bucket.key);
      if (!existing) {
        existing = { key: bucket.key, label: bucket.label, entries: [] };
        map.set(bucket.key, existing);
        list.push(existing);
      }
      existing.entries.push(entry);
    }
    return list;
  }, [entries]);

  const toggleExpanded = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (!authUser) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="flex flex-col items-center rounded-2xl border border-[#252A40] bg-[#121521] px-6 py-10 text-center shadow-2xl">
          <span className="grid h-16 w-16 place-items-center rounded-full border border-[#252A40] bg-[#1A1E2E] text-[#60A5FA]">
            <ClockIcon className="h-8 w-8" />
          </span>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-[#F1F5F9]">
            Sign in to see your Recents
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
            Your listening history and playlist activity follow you across devices once you sign
            in with Google.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal()}
            className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-[#3B82F6] px-6 text-sm font-bold text-white transition-colors hover:bg-[#2563EB]"
          >
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  const livePlaylist = (playlistId: string) =>
    customPlaylists.find((playlist) => playlist.id === playlistId);

  const playTrack = (track: RecentTrack) => {
    if (!tracksById[track.id]) {
      notify('That song is not in the live catalog right now');
      return;
    }
    playCollection([track.id], { label: `${track.title} — ${track.artist}` });
  };

  const playEntry = (entry: RecentEntry) => {
    if (entry.kind === 'single') {
      playTrack(entry.track);
      return;
    }
    if (entry.kind === 'album') {
      const ids = entry.tracks.map((track) => track.id).filter((id) => Boolean(tracksById[id]));
      if (ids.length === 0) {
        notify('Those songs are not in the live catalog right now');
        return;
      }
      playCollection(ids, { startTrackId: ids[0], label: `${entry.album} — ${entry.artist}` });
      return;
    }
    const live = livePlaylist(entry.activity.playlistId);
    const ids = (live ? live.trackIds : entry.activity.tracks.map((track) => track.id)).filter(
      (id) => Boolean(tracksById[id]),
    );
    if (ids.length === 0) {
      notify('Nothing to play from that playlist yet');
      return;
    }
    playCollection(ids, { startTrackId: ids[0], label: entry.activity.title });
  };

  const openTitle = (entry: RecentEntry) => {
    if (entry.kind === 'activity' && livePlaylist(entry.activity.playlistId)) {
      navigate({ type: 'playlist', id: entry.activity.playlistId });
      return;
    }
    playEntry(entry);
  };

  const removeEntry = (entry: RecentEntry) => {
    if (entry.kind === 'single') removeRecentEntries([entry.track.id]);
    else if (entry.kind === 'album') removeRecentEntries(entry.tracks.map((track) => track.id));
    else removeActivityEntry(entry.activity.id);
    notify('Removed from Recents');
  };

  const totalCount = rawItems.length;
  const hasEntries = entries.length > 0;

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#F1F5F9]">Recents</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Songs you played and playlists you created, imported or updated.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            clearRecents();
            setExpanded(new Set());
            notify('Recents cleared');
          }}
          disabled={totalCount === 0}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[#252A40] bg-[#121521] px-4 text-xs font-bold text-[#CBD5E1] transition-colors duration-150 hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <TrashIcon className="h-3.5 w-3.5" />
          Clear recents
        </button>
      </header>

      {!hasEntries ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-[#252A40] bg-[#121521] px-6 py-16 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-full border border-[#252A40] bg-[#1A1E2E] text-[#60A5FA]">
            <ClockIcon className="h-6 w-6" />
          </span>
          <h2 className="mt-4 text-lg font-extrabold text-[#F1F5F9]">Nothing here yet</h2>
          <p className="mt-1 max-w-sm text-sm leading-relaxed text-[#94A3B8]">
            Play a song, create a playlist or import one and it will show up in your Recents.
          </p>
          <button
            type="button"
            onClick={() => navigate({ type: 'home' })}
            className="mt-5 inline-flex h-10 items-center rounded-full bg-[#3B82F6] px-5 text-sm font-bold text-white transition-colors hover:bg-[#2563EB]"
          >
            Explore music
          </button>
        </div>
      ) : (
        buckets.map((bucket) => (
          <section key={bucket.key} aria-label={bucket.label} className="mb-6 last:mb-0">
            <h2 className="mb-2 px-1 text-xs font-extrabold uppercase tracking-[0.16em] text-[#94A3B8]">
              {bucket.label}
            </h2>
            <div className="rounded-2xl border border-[#252A40] bg-[#121521] shadow-[0_18px_50px_-24px_rgba(0,0,0,0.8)]">
              {bucket.entries.map((entry) => {
                const isExpanded = expanded.has(entry.key);
                const title =
                  entry.kind === 'album'
                    ? entry.album
                    : entry.kind === 'single'
                      ? entry.track.title
                      : entry.activity.title;
                const meta =
                  entry.kind === 'album'
                    ? `Album • ${entry.artist} • ${entry.tracks.length} songs played`
                    : entry.kind === 'single'
                      ? `Song • ${entry.track.artist}${entry.album ? ` • ${entry.album}` : ''}`
                      : activityMeta(entry.activity);
                const tracks: RecentTrack[] =
                  entry.kind === 'album'
                    ? entry.tracks
                    : entry.kind === 'activity'
                      ? activityTracks(entry.activity)
                      : [];
                const coverSeed =
                  entry.kind === 'album'
                    ? entry.coverSeed
                    : entry.kind === 'single'
                      ? entry.track.id
                      : entry.activity.playlistId;
                const artwork =
                  entry.kind === 'album'
                    ? entry.artwork
                    : entry.kind === 'single'
                      ? entry.track.artwork
                      : undefined;
                const canExpand = tracks.length > 0;

                return (
                  <div
                    key={entry.key}
                    className="border-b border-[#252A40] last:border-b-0"
                  >
                    <div className="flex items-start gap-3 px-4 py-3 transition-colors duration-150 hover:bg-[#1A1E2E] sm:px-5">
                      <button
                        type="button"
                        onClick={() => openTitle(entry)}
                        aria-label={
                          entry.kind === 'activity' && livePlaylist(entry.activity.playlistId)
                            ? `Open playlist ${title}`
                            : `Play ${title}`
                        }
                        className="block h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#0B0D14] shadow-lg transition-transform duration-150 hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
                      >
                        {entry.kind === 'activity' ? (
                          <PlaylistCover
                            art={entry.activity.art}
                            trackIds={tracks.map((track) => track.id)}
                            customCover={entry.activity.customCover}
                            label={`${entry.activity.title} cover`}
                          />
                        ) : (
                          <CoverArt art={artForId(coverSeed, artwork)} />
                        )}
                      </button>

                      <div className="min-w-0 flex-1 self-center">
                        <button
                          type="button"
                          onClick={() => openTitle(entry)}
                          className="block max-w-full truncate text-left text-sm font-bold text-[#F1F5F9] transition-colors hover:text-[#93C5FD] hover:underline focus-visible:outline-none focus-visible:underline"
                        >
                          {title}
                        </button>
                        <p className="mt-0.5 truncate text-xs text-[#94A3B8]">{meta}</p>
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5 self-center sm:gap-1.5">
                        <span className="hidden text-[11px] font-medium tabular-nums text-[#64748B] sm:inline">
                          {formatClock(entry.at)}
                        </span>
                        {canExpand ? (
                          <button
                            type="button"
                            onClick={() => toggleExpanded(entry.key)}
                            aria-expanded={isExpanded}
                            aria-label={isExpanded ? `Hide songs in ${title}` : `Show songs in ${title}`}
                            title={isExpanded ? 'Hide songs' : `Show ${tracks.length} ${songWord(tracks.length)}`}
                            className="grid h-8 w-8 place-items-center rounded-full text-[#94A3B8] transition-colors duration-150 hover:bg-[#252A40] hover:text-[#F1F5F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
                          >
                            {isExpanded ? (
                              <ChevronUpIcon className="h-[18px] w-[18px]" />
                            ) : (
                              <ChevronDownIcon className="h-[18px] w-[18px]" />
                            )}
                          </button>
                        ) : null}
                        <EntryMenu
                          label={title}
                          onPlay={() => playEntry(entry)}
                          onRemove={() => removeEntry(entry)}
                        />
                      </div>
                    </div>

                    {canExpand && isExpanded ? (
                      <div className="border-t border-[#252A40]/70 bg-[#0B0D14]/50 px-4 pb-3 pt-2 sm:pl-[76px] sm:pr-5">
                        <ul className="space-y-0.5">
                          {tracks.map((track, index) => {
                            const playable = Boolean(tracksById[track.id]);
                            return (
                              <li key={`${track.id}-${track.at}-${index}`}>
                                <button
                                  type="button"
                                  disabled={!playable}
                                  onClick={() => playTrack(track)}
                                  title={
                                    playable
                                      ? `Play ${track.title}`
                                      : `${track.title} is not in the live catalog`
                                  }
                                  className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors duration-150 hover:bg-[#1A1E2E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <span className="w-4 shrink-0 text-right text-[11px] font-semibold tabular-nums text-[#64748B]">
                                    {index + 1}
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[13px] font-semibold text-[#F1F5F9]">
                                      {track.title}
                                    </span>
                                    <span className="block truncate text-[11px] text-[#94A3B8]">
                                      {track.artist}
                                    </span>
                                  </span>
                                  <span className="shrink-0 text-[11px] font-medium tabular-nums text-[#64748B]">
                                    {formatClock(track.at)}
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
