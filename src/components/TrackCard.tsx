import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../store';
import { artForTrack } from '../data/catalog';
import type { Track } from '../types';
import { CollectionCard } from './cards';
import { TrackDownloadButton } from './DownloadControls';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  HeartIcon,
  ListPlusIcon,
  MoreVerticalIcon,
  QueueIcon,
} from './icons';

export interface TrackCardProps {
  track: Track;
  /** Ordered ids of the collection this card belongs to (the play context). */
  contextIds: string[];
  /** Label shown in the player for this collection. */
  label: string;
  /** Stretch to the grid cell instead of the fixed shelf width. */
  fluid?: boolean;
}

const MENU_WIDTH = 236;
const VIEWPORT_GAP = 8;

function MenuRow({
  icon,
  label,
  onClick,
  trailing,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  trailing?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-bold text-ink transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
    >
      <span className="shrink-0 text-accent-soft">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing}
    </button>
  );
}

/**
 * Song card with a shared hover Play button, a ••• menu and right-click
 * actions: Add to Queue, Save/Remove from Liked Songs and Add to Playlist.
 */
export function TrackCard({ track, contextIds, label, fluid = false }: TrackCardProps) {
  const {
    navigate,
    playTrackInList,
    addToQueue,
    isLiked,
    toggleLike,
    customPlaylists,
    addTrackToPlaylist,
    notify,
  } = useApp();

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'root' | 'playlists'>('root');
  const [placed, setPlaced] = useState(false);
  const [position, setPosition] = useState<CSSProperties>({
    top: 0,
    left: 0,
    width: MENU_WIDTH,
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<{ x: number; y: number } | null>(null);

  const liked = isLiked(track.id);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    setView('root');
    setPlaced(false);
    anchorRef.current = null;
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const openFromTrigger = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (open) {
      close();
      return;
    }
    anchorRef.current = null;
    setView('root');
    setPlaced(false);
    setOpen(true);
  };

  const openFromContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    anchorRef.current = { x: event.clientX, y: event.clientY };
    setView('root');
    setPlaced(false);
    setOpen(true);
  };

  // Outside pointerdown / Escape dismiss.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close(true);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, close]);

  // Anchor the menu to the trigger (or right-click point) and keep it in the viewport.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const scrollTargets: { target: EventTarget; capture: boolean }[] = [];
    const place = () => {
      const menu = menuRef.current;
      if (!menu) return;
      const menuRect = menu.getBoundingClientRect();
      const width = menuRect.width || MENU_WIDTH;
      const height = menuRect.height || 160;
      const maxTop = Math.max(VIEWPORT_GAP, window.innerHeight - height - VIEWPORT_GAP);
      const anchor = anchorRef.current;
      let top: number;
      let left: number;
      if (anchor) {
        left = Math.min(Math.max(VIEWPORT_GAP, anchor.x), window.innerWidth - width - VIEWPORT_GAP);
        const opensDown = anchor.y + height <= window.innerHeight - VIEWPORT_GAP;
        top = opensDown ? anchor.y : Math.max(VIEWPORT_GAP, anchor.y - height);
      } else {
        const trigger = triggerRef.current;
        if (!trigger) return;
        const rect = trigger.getBoundingClientRect();
        const below = window.innerHeight - rect.bottom - VIEWPORT_GAP;
        const openUp = below < height && rect.top > height + VIEWPORT_GAP;
        top = openUp
          ? Math.max(VIEWPORT_GAP, rect.top - height - 6)
          : Math.min(maxTop, rect.bottom + 6);
        left = Math.min(
          Math.max(VIEWPORT_GAP, rect.right - width),
          window.innerWidth - width - VIEWPORT_GAP,
        );
      }
      top = Math.min(Math.max(VIEWPORT_GAP, top), maxTop);
      setPosition({ top, left: Math.max(VIEWPORT_GAP, left), width });
      setPlaced(true);
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    scrollTargets.push({ target: window, capture: true });
    // The app scrolls inside panels (not the window), so listen on every ancestor too.
    let node: HTMLElement | null = triggerRef.current?.parentElement ?? null;
    while (node && node !== document.body && node !== document.documentElement) {
      node.addEventListener('scroll', place, { passive: true });
      scrollTargets.push({ target: node, capture: false });
      node = node.parentElement;
    }
    return () => {
      window.removeEventListener('resize', place);
      for (const { target, capture } of scrollTargets) {
        target.removeEventListener('scroll', place, capture);
      }
    };
  }, [open, view]);

  // Move keyboard focus into the menu whenever it opens or changes view.
  useEffect(() => {
    if (!open) return undefined;
    const frame = window.requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, view]);

  const runAction = (action: () => void) => {
    close();
    action();
  };

  const addTrackTo = (playlistId: string, title: string, alreadyIn: boolean) => {
    if (alreadyIn) {
      close();
      notify(`Already in “${title}”`);
      return;
    }
    close();
    addTrackToPlaylist(playlistId, track.id);
    notify(`Added “${track.title}” to “${title}”`);
  };

  const triggerVisibility = open
    ? 'opacity-100'
    : 'opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100';

  return (
    <div
      className={`group relative ${
        fluid
          ? 'w-full min-w-0'
          : 'w-[142px] shrink-0 snap-start xs:w-[150px] sm:w-[162px] lg:w-[172px] xl:w-[180px]'
      }`}
      onContextMenu={openFromContextMenu}
    >
      <CollectionCard
        fluid={fluid}
        title={track.title}
        subtitle={`${track.artist} · ${track.album}`}
        art={artForTrack(track)}
        onOpen={() => navigate({ type: 'album', id: track.albumId })}
        onPlay={() => playTrackInList(contextIds, track.id, label)}
        playLabel={`Play ${track.title} by ${track.artist}`}
        actions={
          <div className="flex items-center gap-1.5">
            <TrackDownloadButton
              track={track}
              size="sm"
              overlay
              className={triggerVisibility}
            />
            <button
              ref={triggerRef}
              type="button"
              onClick={openFromTrigger}
              aria-label={`More options for ${track.title}`}
              aria-haspopup="menu"
              aria-expanded={open}
              title="Track options"
              data-open={open ? 'true' : undefined}
              className={`grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-night/70 text-white shadow-card backdrop-blur-sm transition-all duration-150 hover:bg-night hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70 ${triggerVisibility}`}
            >
              <MoreVerticalIcon className="h-[18px] w-[18px]" />
            </button>
          </div>
        }
      />

      {open
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={`Options for ${track.title}`}
              style={{ position: 'fixed', ...position, zIndex: 95 }}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
              }}
              className={`rounded-xl border border-line bg-card p-1.5 shadow-elevated transition-opacity duration-100 ${
                placed ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              {view === 'root' ? (
                <div className="flex flex-col gap-0.5">
                  <MenuRow
                    icon={<QueueIcon className="h-4 w-4" />}
                    label="Add to Queue"
                    onClick={() => runAction(() => addToQueue(track.id))}
                  />
                  <MenuRow
                    icon={<HeartIcon className="h-4 w-4" filled={liked} />}
                    label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                    onClick={() => runAction(() => toggleLike(track.id))}
                  />
                  <MenuRow
                    icon={<ListPlusIcon className="h-4 w-4" />}
                    label="Add to Playlist"
                    onClick={() => setView('playlists')}
                    trailing={<ChevronRightIcon className="h-4 w-4 shrink-0 text-faint" />}
                  />
                </div>
              ) : (
                <div className="flex flex-col gap-0.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setView('root')}
                    className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-2 text-left text-[12px] font-extrabold uppercase tracking-[0.12em] text-muted transition-colors hover:bg-hover hover:text-ink focus-visible:bg-hover focus-visible:text-ink focus-visible:outline-none"
                  >
                    <ChevronLeftIcon className="h-4 w-4 shrink-0" />
                    Back
                  </button>
                  <div className="mx-1 my-1 h-px bg-line/70" role="none" />
                  <p className="px-2.5 pb-1 pt-0.5 text-[10px] font-extrabold uppercase tracking-[0.16em] text-faint">
                    Add to playlist
                  </p>
                  {customPlaylists.length === 0 ? (
                    <p className="px-2.5 pb-1.5 pt-1 text-xs leading-relaxed text-muted">
                      No playlists yet — create one in Your Library first.
                    </p>
                  ) : (
                    <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
                      {[...customPlaylists].reverse().map((playlist) => {
                        const inPlaylist = playlist.trackIds.includes(track.id);
                        return (
                          <button
                            key={playlist.id}
                            type="button"
                            role="menuitem"
                            onClick={() => addTrackTo(playlist.id, playlist.title, inPlaylist)}
                            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-bold text-ink transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
                          >
                            <ListPlusIcon className="h-4 w-4 shrink-0 text-accent-soft" />
                            <span className="min-w-0 flex-1 truncate">{playlist.title}</span>
                            {inPlaylist ? (
                              <CheckIcon className="h-4 w-4 shrink-0 text-accent-soft" />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
