import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ImageIcon, MoreVerticalIcon, TrashIcon, XIcon } from './icons';

export interface PlaylistMenuProps {
  playlistTitle: string;
  onDelete: () => void;
  /** Opens the cover picker. When omitted, "Change Cover Image" is hidden. */
  onChangeCover?: () => void;
  /** Removes the uploaded cover. Shown only when `hasCustomCover` is true. */
  onRemoveCover?: () => void;
  hasCustomCover?: boolean;
  /**
   * When true the trigger fades in on row hover/focus for hover-capable
   * devices and stays visible for touch/keyboard users.
   */
  revealOnHover?: boolean;
  /** Trigger button classes (size, colors, borders). */
  triggerClassName?: string;
}

const MENU_WIDTH = 224;
const VIEWPORT_GAP = 8;

/**
 * Vertical three-dots playlist actions menu. Rendered in a portal with fixed
 * positioning so it never clips inside the sidebar, library sheet or hero.
 * "Delete Playlist" asks for an inline confirmation before deleting.
 */
export function PlaylistMenu({
  playlistTitle,
  onDelete,
  onChangeCover,
  onRemoveCover,
  hasCustomCover = false,
  revealOnHover = false,
  triggerClassName = 'h-8 w-8 rounded-full text-muted hover:bg-hover hover:text-ink',
}: PlaylistMenuProps) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [placed, setPlaced] = useState(false);
  const [position, setPosition] = useState<CSSProperties>({ top: 0, left: 0, width: MENU_WIDTH });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    setConfirming(false);
    setPlaced(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const toggle = () => {
    if (open) {
      close();
      return;
    }
    setConfirming(false);
    setPlaced(false);
    setOpen(true);
  };

  // Outside click / Escape dismiss.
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
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close]);

  // Keep the menu anchored to the trigger while open, flipping above when needed.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const trigger = triggerRef.current;
      const menu = menuRef.current;
      if (!trigger || !menu) return;
      const rect = trigger.getBoundingClientRect();
      const menuRect = menu.getBoundingClientRect();
      const width = menuRect.width || MENU_WIDTH;
      const height = menuRect.height || 120;
      const below = window.innerHeight - rect.bottom - VIEWPORT_GAP;
      const openUp = below < height && rect.top > height + VIEWPORT_GAP;
      const top = openUp
        ? Math.max(VIEWPORT_GAP, rect.top - height - 6)
        : Math.min(window.innerHeight - height - VIEWPORT_GAP, rect.bottom + 6);
      const left = Math.min(
        Math.max(VIEWPORT_GAP, rect.right - width),
        window.innerWidth - width - VIEWPORT_GAP,
      );
      setPosition({ top, left, width });
      setPlaced(true);
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, confirming]);

  // Move keyboard focus into the menu when it opens or the confirmation appears.
  useEffect(() => {
    if (!open) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const selector = confirming ? '[data-confirm-cancel]' : '[role="menuitem"]';
      menuRef.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, confirming]);

  const handleAction = (action?: () => void) => {
    close();
    action?.();
  };

  const triggerVisibility = open
    ? 'opacity-100'
    : revealOnHover
      ? 'playlist-row-actions'
      : 'opacity-100';

  return (
    <span className="relative inline-flex shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-label={`More options for ${playlistTitle}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Playlist options"
        data-open={open ? 'true' : undefined}
        className={`relative inline-flex shrink-0 items-center justify-center transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70 ${triggerVisibility} ${triggerClassName}`}
      >
        <MoreVerticalIcon className="h-[18px] w-[18px]" />
      </button>

      {open
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={`Options for ${playlistTitle}`}
              style={{ position: 'fixed', ...position, zIndex: 90 }}
              className={`rounded-xl border border-line bg-card p-1.5 shadow-elevated transition-opacity duration-100 ${
                placed ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              {confirming ? (
                <div className="p-1.5" role="none">
                  <p className="break-words text-[13px] font-extrabold leading-snug text-ink">
                    Delete “{playlistTitle}”?
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted">
                    This removes the playlist from this device and your synced library.
                  </p>
                  <div className="mt-3 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      data-confirm-cancel
                      onClick={() => setConfirming(false)}
                      className="inline-flex h-8 items-center rounded-full border border-line px-3 text-xs font-bold text-muted transition-colors hover:bg-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft/70"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAction(onDelete)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-red-500/90 px-3.5 text-xs font-extrabold text-white transition-colors hover:bg-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300/70"
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-0.5">
                  {onChangeCover ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleAction(onChangeCover)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-bold text-ink transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
                    >
                      <ImageIcon className="h-4 w-4 shrink-0 text-accent-soft" />
                      Change Cover Image
                    </button>
                  ) : null}
                  {onRemoveCover && hasCustomCover ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleAction(onRemoveCover)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-bold text-ink transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
                    >
                      <XIcon className="h-4 w-4 shrink-0 text-muted" />
                      Remove Custom Cover
                    </button>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setConfirming(true)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-bold text-red-300 transition-colors hover:bg-red-500/10 focus-visible:bg-red-500/10 focus-visible:outline-none"
                  >
                    <TrashIcon className="h-4 w-4 shrink-0" />
                    Delete Playlist
                  </button>
                </div>
              )}
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}
