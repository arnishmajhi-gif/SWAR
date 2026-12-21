import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ChevronLeftIcon, ChevronRightIcon } from './icons';

export interface ShelfProps {
  title: string;
  /** Optional small line beside the heading. */
  hint?: string;
  children: ReactNode;
  /** Optional controls rendered on the right side of the heading (e.g. Hide / Show). */
  headerAction?: ReactNode;
  /** Collapses only the shelf body, leaving the heading and headerAction visible. */
  collapsed?: boolean;
  /** Optional id for the collapsible body, useful for aria-controls. */
  contentId?: string;
  /** Change this value to force scroll-button bounds to recompute. */
  resetKey?: string;
  /** External "Show all" action (for example, switching a search filter). */
  onShowAll?: () => void;
  /**
   * When provided, "Show all" expands this shelf in place into a full grid
   * rendered from this content (use fluid cards inside it).
   */
  allContent?: ReactNode;
  /** Loads another batch while the full grid is open. */
  onLoadMore?: () => void;
  /** Whether another batch is available. */
  hasMore?: boolean;
  loadingMore?: boolean;
}

/**
 * Horizontally scrolling shelf: the mouse/trackpad, touch swipe, keyboard
 * scrolling and the floating edge chevron buttons all move the same row.
 * The page itself never scrolls sideways. Optional `allContent` lets the same
 * shelf open as a full grid with a Back button and additional loading.
 */
export function Shelf({
  title,
  hint,
  children,
  headerAction,
  collapsed = false,
  contentId,
  resetKey,
  onShowAll,
  allContent,
  onLoadMore,
  hasMore = true,
  loadingMore = false,
}: ShelfProps) {
  const headingId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const canExpand = allContent !== undefined && allContent !== null;

  const update = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    if (expanded) return undefined;
    const el = scrollerRef.current;
    if (!el) return undefined;
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    for (const child of Array.from(el.children)) observer.observe(child);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [update, children, resetKey, expanded]);

  // A refreshed shelf always returns to its compact horizontal form.
  useEffect(() => {
    setExpanded(false);
  }, [resetKey]);

  // Collapsing the shelf while the "Show all" grid is open returns it to the
  // compact horizontal row for the next time it is expanded.
  useEffect(() => {
    if (collapsed) setExpanded(false);
  }, [collapsed]);

  const scrollByDirection = (direction: 1 | -1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const amount = Math.round(el.clientWidth * 0.75);
    if (amount <= 0) return;
    el.scrollBy({ left: direction * amount, behavior: 'smooth' });
  };

  const arrowClass =
    'hidden sm:flex absolute top-1/2 z-20 h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[#252A40] bg-[#0B0D14]/90 text-[#F1F5F9] shadow-xl backdrop-blur-md opacity-0 pointer-events-none transition-all duration-200 group-hover/row:opacity-80 group-hover/row:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] hover:!opacity-100 hover:scale-105 hover:bg-[#1A1E2E] hover:border-[#3B82F6]';

  const edgeFadeClass =
    'pointer-events-none absolute inset-y-0 z-10 hidden w-16 opacity-0 transition-opacity duration-200 group-hover/row:opacity-100 sm:block';

  const showAll = () => {
    if (canExpand) {
      setExpanded(true);
      window.requestAnimationFrame(() => {
        sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return;
    }
    onShowAll?.();
  };

  const showAllVisible = canExpand || Boolean(onShowAll);
  const compactControls = !expanded && !collapsed;

  return (
    <section ref={sectionRef} aria-labelledby={headingId} className="group/shelf relative scroll-mt-5">
      <div className={`${collapsed ? 'mb-0' : 'mb-4'} flex items-center justify-between gap-4`}>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          {expanded && !collapsed ? (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-xs font-bold text-ink transition-colors duration-150 hover:border-accent-soft/50 hover:bg-hover"
            >
              <ChevronLeftIcon className="h-4 w-4" />
              Back
            </button>
          ) : null}
          <h2
            id={headingId}
            className="text-[21px] font-extrabold leading-tight tracking-[-0.02em] text-ink sm:text-[24px]"
          >
            {title}
          </h2>
          {hint && !collapsed ? (
            <span className="hidden text-xs font-semibold text-faint sm:inline">{hint}</span>
          ) : null}
        </div>
        {headerAction || (showAllVisible && compactControls) ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {headerAction}
            {showAllVisible && compactControls ? (
              <button
                type="button"
                onClick={showAll}
                className="shrink-0 rounded-full px-2 py-1 text-xs font-bold text-muted transition-colors duration-150 hover:bg-hover hover:text-ink"
              >
                Show all
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div
        id={contentId}
        aria-hidden={collapsed || undefined}
        className={`grid grid-cols-1 transition-[grid-template-rows,opacity] duration-300 ease-out ${
          collapsed ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100'
        }`}
      >
        <div
          className={`min-h-0 min-w-0 ${collapsed ? 'overflow-hidden' : ''}`}
          inert={collapsed || undefined}
        >
          {expanded && !collapsed ? (
            <div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                {allContent}
              </div>
              {onLoadMore && hasMore ? (
                <div className="mt-7 flex justify-center">
                  <button
                    type="button"
                    onClick={onLoadMore}
                    disabled={loadingMore}
                    className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-card px-5 text-xs font-bold text-ink transition-colors duration-150 hover:border-accent-soft/50 hover:bg-hover disabled:cursor-wait disabled:opacity-70"
                  >
                    {loadingMore ? (
                      <span
                        aria-hidden="true"
                        className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-line border-t-accent-soft"
                      />
                    ) : null}
                    {loadingMore ? 'Loading more…' : 'Load more'}
                  </button>
                </div>
              ) : null}
              {!onLoadMore || !hasMore ? (
                <div className="mt-7 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setExpanded(false)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-card px-4 text-xs font-bold text-muted transition-colors duration-150 hover:border-accent-soft/40 hover:bg-hover hover:text-ink"
                  >
                    <ChevronLeftIcon className="h-4 w-4" />
                    Back to {title}
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="group/row relative">
              {compactControls && canLeft ? (
                <div
                  aria-hidden="true"
                  className={`${edgeFadeClass} left-0 bg-gradient-to-r from-[#0B0D14]/95 via-[#0B0D14]/55 to-transparent`}
                />
              ) : null}
              {compactControls && canRight ? (
                <div
                  aria-hidden="true"
                  className={`${edgeFadeClass} right-0 bg-gradient-to-l from-[#0B0D14]/95 via-[#0B0D14]/55 to-transparent`}
                />
              ) : null}
              {compactControls && canLeft ? (
                <button
                  type="button"
                  aria-label={`Scroll ${title} backward`}
                  title={`Scroll ${title} backward`}
                  onClick={() => scrollByDirection(-1)}
                  className={`${arrowClass} left-2`}
                >
                  <ChevronLeftIcon className="h-4 w-4" />
                </button>
              ) : null}
              {compactControls && canRight ? (
                <button
                  type="button"
                  aria-label={`Scroll ${title} forward`}
                  title={`Scroll ${title} forward`}
                  onClick={() => scrollByDirection(1)}
                  className={`${arrowClass} right-2`}
                >
                  <ChevronRightIcon className="h-4 w-4" />
                </button>
              ) : null}
              <div
                ref={scrollerRef}
                onScroll={update}
                className="no-scrollbar -mx-1 flex snap-x gap-4 overflow-x-auto scroll-px-1 px-1 pb-2 sm:gap-5"
              >
                {children}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
