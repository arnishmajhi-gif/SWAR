import { useEffect, useState, type ReactNode } from 'react';
import { useApp } from '../store';
import { artForId } from '../data/catalog';
import {
  AUDIOBOOK_AUTHORS,
  AUDIOBOOK_SECTIONS,
  getAudiobookAuthorBooks,
  getAudiobookShelvesBatch,
  type AudiobookAuthor,
  type AudiobookShelfData,
} from '../services/musicApi';
import type { Playlist } from '../types';
import { CollectionCard } from './cards';
import { BookDownloadButton } from './DownloadControls';
import { Shelf } from './Shelf';
import { MusicNoteIcon, SparkleIcon } from './icons';

type HubPhase = 'batch1' | 'batch2' | 'ready' | 'error';

interface GenrePill {
  key: string;
  label: string;
}

const GENRE_PILLS: GenrePill[] = [
  { key: 'all', label: 'All Genres' },
  ...AUDIOBOOK_SECTIONS.map((section) => ({ key: section.key, label: section.pillLabel })),
];

const ERROR_BUTTON =
  'inline-flex h-9 items-center rounded-full border border-line bg-bg px-4 text-xs font-bold text-ink transition-colors duration-150 hover:border-accent-soft/50 hover:bg-hover';

function titleKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** One row never repeats an edition: dedupe by id first, then by normalized title. */
function uniqueBooks(list: Playlist[]): Playlist[] {
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const out: Playlist[] = [];
  for (const book of list) {
    if (!book) continue;
    const key = titleKey(book.title ?? '');
    if (seenIds.has(book.id) || (key && seenTitles.has(key))) continue;
    seenIds.add(book.id);
    if (key) seenTitles.add(key);
    out.push(book);
  }
  return out;
}

function mergeShelves(prev: AudiobookShelfData[], next: AudiobookShelfData[]): AudiobookShelfData[] {
  if (prev.length === 0) return next;
  const nextKeys = new Set(next.map((shelf) => shelf.key));
  return [...prev.filter((shelf) => !nextKeys.has(shelf.key)), ...next];
}

function ShelfSkeletonRow({ rows = 1 }: { rows?: number }) {
  return (
    <div aria-hidden="true" className="flex flex-col gap-10">
      {Array.from({ length: rows }, (_, row) => (
        <div key={row}>
          <div className="mb-4 h-6 w-56 animate-pulse rounded-md bg-hover" />
          <div className="flex gap-4 overflow-hidden sm:gap-5">
            {Array.from({ length: 6 }, (_, i) => (
              <div
                key={i}
                className="w-[142px] shrink-0 xs:w-[150px] sm:w-[162px] lg:w-[172px] xl:w-[180px]"
              >
                <div className="mb-3 aspect-square w-full animate-pulse rounded-lg bg-hover" />
                <div className="h-4 w-4/5 animate-pulse rounded bg-hover" />
                <div className="mt-2 h-3 w-3/5 animate-pulse rounded bg-hover/80" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export interface AudiobookHubProps {
  /** Increment to force a fresh reload of both batches from Internet Archive. */
  reloadToken?: number;
  /** Hide the intro card (used inside the Search tab, which has its own heading). */
  compact?: boolean;
  /** Optional escape hatch shown on the error state (Home passes "Back to All"). */
  onBackToAll?: () => void;
}

/**
 * The 12-row audiobook hub: six book shelves load first, then the remaining
 * five shelves plus the Famous Authors Spotlight arrive in a second batch.
 */
export function AudiobookHub({ reloadToken = 0, compact = false, onBackToAll }: AudiobookHubProps) {
  const { navigate, playPlaylist, notify } = useApp();
  const [phase, setPhase] = useState<HubPhase>('batch1');
  const [shelves, setShelves] = useState<AudiobookShelfData[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [genre, setGenre] = useState<string>('all');

  useEffect(() => {
    let alive = true;
    const force = reloadToken > 0 || retryNonce > 0;
    setPhase('batch1');
    setShelves([]);
    setErrorMsg(null);
    setGenre('all');

    (async () => {
      try {
        // Batch 1: Trending, Crime, Suspense, Romance, Mindset, Indian Heritage.
        const first = await getAudiobookShelvesBatch(1, force);
        if (!alive) return;
        const hasBooks = first.some((shelf) => shelf.kind === 'books' && shelf.books.length > 0);
        if (!hasBooks) {
          const detail = first.find((shelf) => shelf.error)?.error;
          throw new Error(
            detail
              ? `Internet Archive could not be reached (${detail})`
              : 'Internet Archive returned no audiobooks right now',
          );
        }
        setShelves(first);
        setPhase('batch2');

        // Batch 2: Sci-Fi, Horror, Authors, Adventure, History, Short Stories.
        const second = await getAudiobookShelvesBatch(2, force);
        if (!alive) return;
        setShelves((prev) => mergeShelves(prev, second));
        setPhase('ready');
      } catch (err) {
        if (!alive) return;
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : 'Audiobook shelves could not be loaded',
        );
        setPhase('error');
      }
    })();

    return () => {
      alive = false;
    };
  }, [reloadToken, retryNonce]);

  const openBook = (book: Playlist) => navigate({ type: 'playlist', id: book.id });
  const playBook = (book: Playlist) => void playPlaylist(book.id, { label: book.title });

  const playAuthor = async (author: AudiobookAuthor) => {
    try {
      const books = await getAudiobookAuthorBooks(author.name);
      const first = books[0];
      if (!first) {
        notify(`No audiobooks found for ${author.name}`);
        return;
      }
      await playPlaylist(first.id, { label: first.title });
    } catch {
      notify(`Could not start ${author.name} right now`);
    }
  };

  const bookCard = (book: Playlist, fluid: boolean, prefix: string) => (
    <CollectionCard
      key={`${prefix}-${fluid ? 'grid' : 'shelf'}-${book.id}`}
      fluid={fluid}
      title={book.title}
      subtitle={`${book.creator || 'LibriVox'} · Audiobook`}
      art={book.art}
      onOpen={() => openBook(book)}
      onPlay={() => playBook(book)}
      playLabel={`Play audiobook ${book.title}`}
      actions={<BookDownloadButton book={book} compact />}
    />
  );

  const authorCard = (author: AudiobookAuthor, fluid: boolean) => (
    <CollectionCard
      key={`author-${fluid ? 'grid' : 'shelf'}-${author.name}`}
      fluid={fluid}
      title={author.name}
      subtitle={author.blurb}
      art={artForId(`author:${author.name}`)}
      round
      onOpen={() => navigate({ type: 'author', name: author.name })}
      onPlay={() => void playAuthor(author)}
      playLabel={`Play audiobooks by ${author.name}`}
    />
  );

  const resetTag = `${reloadToken}:${retryNonce}`;

  const renderShelf = (shelf: AudiobookShelfData) => {
    if (shelf.kind === 'authors') {
      const authors = shelf.authors.length > 0 ? shelf.authors : AUDIOBOOK_AUTHORS;
      return (
        <Shelf
          key={shelf.key}
          title={shelf.title}
          hint={`${authors.length} iconic authors · ${shelf.hint}`}
          resetKey={`${shelf.key}:${authors.length}:${resetTag}`}
          allContent={authors.map((author) => authorCard(author, true))}
        >
          {authors.map((author) => authorCard(author, false))}
        </Shelf>
      );
    }

    const books = uniqueBooks(shelf.books);
    if (books.length === 0) {
      return (
        <section key={shelf.key} aria-label={shelf.title} className="scroll-mt-5">
          <div className="mb-4 flex items-baseline justify-between gap-4">
            <h2 className="text-[21px] font-extrabold leading-tight tracking-[-0.02em] text-ink sm:text-[24px]">
              {shelf.title}
            </h2>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-line bg-bg/40 px-4 py-4 text-sm text-muted">
            <span>
              {shelf.error
                ? `Couldn't load this shelf right now (${shelf.error}).`
                : 'No books came back for this shelf right now.'}
            </span>
            <button type="button" onClick={() => setRetryNonce((n) => n + 1)} className={ERROR_BUTTON}>
              Retry
            </button>
          </div>
        </section>
      );
    }

    return (
      <Shelf
        key={shelf.key}
        title={shelf.title}
        hint={`${books.length} books · ${shelf.hint}`}
        resetKey={`${shelf.key}:${books.length}:${resetTag}`}
        allContent={books.map((book) => bookCard(book, true, shelf.key))}
      >
        {books.map((book) => bookCard(book, false, shelf.key))}
      </Shelf>
    );
  };

  let content: ReactNode;
  if (phase === 'batch1') {
    content = (
      <div aria-live="polite" aria-busy="true">
        <div className="mb-4 flex items-center gap-2.5 text-xs font-semibold text-muted">
          <span
            aria-hidden="true"
            className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent-soft"
          />
          Opening curated audiobook shelves from Internet Archive…
        </div>
        <ShelfSkeletonRow rows={2} />
      </div>
    );
  } else if (phase === 'error') {
    content = (
      <div className="flex flex-col items-center rounded-xl border border-dashed border-line bg-card/50 px-6 py-12 text-center">
        <span className="grid h-14 w-14 place-items-center rounded-full border border-line bg-bg text-muted">
          <MusicNoteIcon className="h-6 w-6" />
        </span>
        <h2 className="mt-4 text-lg font-extrabold text-ink">
          Audiobook shelves could not be loaded
        </h2>
        <p className="mt-1.5 max-w-md text-sm text-muted">
          {errorMsg}. Internet Archive may be busy — try again
          {onBackToAll ? ' or switch back to All' : ''}.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setRetryNonce((n) => n + 1)}
            className="inline-flex h-9 items-center rounded-full bg-accent px-4 text-xs font-bold text-night shadow-glow transition-colors hover:bg-accent-soft"
          >
            Try again
          </button>
          {onBackToAll ? (
            <button type="button" onClick={onBackToAll} className={ERROR_BUTTON}>
              Back to All
            </button>
          ) : null}
        </div>
      </div>
    );
  } else {
    const selectedDef =
      genre === 'all' ? null : AUDIOBOOK_SECTIONS.find((section) => section.key === genre) ?? null;
    const visibleShelves = genre === 'all' ? shelves : shelves.filter((shelf) => shelf.key === genre);
    const pendingGenre = Boolean(selectedDef) && !shelves.some((shelf) => shelf.key === genre);

    content = (
      <div className="flex flex-col gap-11">
        {visibleShelves.map((shelf) => renderShelf(shelf))}

        {pendingGenre && selectedDef ? (
          <div aria-live="polite" aria-busy="true">
            <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="text-[21px] font-extrabold leading-tight tracking-[-0.02em] text-ink sm:text-[24px]">
                {selectedDef.title}
              </h2>
              <span className="text-xs font-semibold text-faint">{selectedDef.hint}</span>
            </div>
            <div className="mb-4 flex items-center gap-2.5 text-xs font-semibold text-muted">
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent-soft"
              />
              Loading this shelf from Internet Archive…
            </div>
            <ShelfSkeletonRow rows={1} />
          </div>
        ) : null}

        {genre === 'all' && phase === 'batch2' ? (
          <div aria-live="polite" aria-busy="true">
            <div className="mb-4 flex items-center gap-2.5 text-xs font-semibold text-muted">
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent-soft"
              />
              Loading the next six shelves — Sci-Fi &amp; Fantasy, Horror, Authors, Adventure, History
              and Short Stories…
            </div>
            <ShelfSkeletonRow rows={1} />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      {!compact ? (
        <div className="rounded-xl border border-line/70 bg-card/50 p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-[21px] font-extrabold leading-tight tracking-[-0.02em] text-ink sm:text-[24px]">
            <SparkleIcon className="h-5 w-5 text-accent-soft" />
            Audiobooks Library
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
            Twelve curated shelves — trending downloads, crime &amp; mystery, thrillers, romance,
            philosophy &amp; mindset, Indian classics, sci-fi &amp; fantasy, horror, famous authors,
            adventure, history &amp; biography and short stories. Every book streams free from
            Internet Archive.
          </p>
        </div>
      ) : null}

      <div
        role="group"
        aria-label="Filter audiobooks by genre"
        className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
      >
        {GENRE_PILLS.map((pill) => {
          const active = genre === pill.key;
          return (
            <button
              key={pill.key}
              type="button"
              aria-pressed={active}
              onClick={() => setGenre(pill.key)}
              className={`inline-flex h-9 shrink-0 items-center rounded-full px-4 text-xs font-bold transition-colors duration-150 ${
                active
                  ? 'bg-accent text-night shadow-glow'
                  : 'border border-line bg-card text-muted hover:border-accent-soft/40 hover:bg-hover hover:text-ink'
              }`}
            >
              {pill.label}
            </button>
          );
        })}
      </div>

      {content}
    </div>
  );
}
