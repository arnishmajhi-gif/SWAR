import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store';
import { artForId } from '../data/catalog';
import { findAudiobookAuthor, getAudiobookAuthorBooks } from '../services/musicApi';
import type { Playlist } from '../types';
import { DetailHero } from '../components/DetailHero';
import { CollectionCard, PrimaryButton, SecondaryButton } from '../components/cards';
import { MusicNoteIcon, PlayIcon, ShuffleIcon } from '../components/icons';

type AuthorState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; books: Playlist[] };

function titleKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function uniqueBooks(list: Playlist[]): Playlist[] {
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const out: Playlist[] = [];
  for (const book of list) {
    if (!book || typeof book.id !== 'string') continue;
    const key = titleKey(book.title ?? '');
    if (seenIds.has(book.id) || (key && seenTitles.has(key))) continue;
    seenIds.add(book.id);
    if (key) seenTitles.add(key);
    out.push(book);
  }
  return out;
}

const RETRY_BUTTON =
  'inline-flex h-10 items-center justify-center rounded-full border border-line bg-white/[0.03] px-5 text-sm font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover';

/**
 * Author spotlight page: loads every available Internet Archive audiobook for
 * one author so listeners can browse and play the whole shelf.
 */
export function AuthorView({ name }: { name: string }) {
  const { navigate, playPlaylist } = useApp();
  const [state, setState] = useState<AuthorState>({ status: 'loading' });
  const [reloadNonce, setReloadNonce] = useState(0);

  const known = findAudiobookAuthor(name);
  const displayName = known?.name ?? name;
  const art = useMemo(() => artForId(`author:${name}`), [name]);

  useEffect(() => {
    let alive = true;
    setState({ status: 'loading' });
    getAudiobookAuthorBooks(name)
      .then((list) => {
        if (!alive) return;
        setState({ status: 'ready', books: uniqueBooks(Array.isArray(list) ? list : []) });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setState({
          status: 'error',
          message:
            err instanceof Error && err.message
              ? err.message
              : 'Internet Archive did not answer. Check your connection and try again.',
        });
      });
    return () => {
      alive = false;
    };
  }, [name, reloadNonce]);

  const retry = () => setReloadNonce((n) => n + 1);
  const books = state.status === 'ready' ? state.books : [];
  const first = books[0];

  const playBook = (book: Playlist) => {
    void playPlaylist(book.id, { label: book.title });
  };

  const shuffleBook = () => {
    if (books.length === 0) return;
    const pick = books[Math.floor(Math.random() * books.length)] ?? first;
    if (pick) playBook(pick);
  };

  const description =
    known?.blurb ??
    `Audiobooks by ${displayName}, streaming free from the Internet Archive.`;

  return (
    <div className="animate-fade-in pb-14">
      <DetailHero
        art={art}
        round
        eyebrow="Author · Audiobooks"
        title={displayName}
        description={`${description}. Explore every available book below and start listening from chapter one.`}
        meta={
          state.status === 'loading'
            ? 'Loading audiobooks from Internet Archive…'
            : state.status === 'error'
              ? 'Audiobooks from Internet Archive'
              : `${books.length} ${books.length === 1 ? 'audiobook' : 'audiobooks'} available · Free public listening`
        }
      >
        {first ? (
          <>
            <PrimaryButton
              onClick={() => playBook(first)}
              ariaLabel={`Play ${first.title} by ${displayName}`}
            >
              <PlayIcon className="h-5 w-5" />
              Play first book
            </PrimaryButton>
            {books.length > 1 ? (
              <SecondaryButton
                onClick={shuffleBook}
                ariaLabel={`Play a random audiobook by ${displayName}`}
              >
                <ShuffleIcon className="h-[18px] w-[18px]" />
                Shuffle
              </SecondaryButton>
            ) : null}
          </>
        ) : null}
        <SecondaryButton onClick={() => navigate({ type: 'home' })} ariaLabel="Back to Home">
          Back to Home
        </SecondaryButton>
      </DetailHero>

      <div className="px-4 pt-5 sm:px-6 lg:px-8 xl:px-10">
        <section aria-label={`Audiobooks by ${displayName}`}>
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-[21px] font-extrabold tracking-[-0.02em] text-ink sm:text-[24px]">
              All Audiobooks
            </h2>
            {state.status === 'ready' && books.length > 0 ? (
              <span className="text-xs font-semibold text-faint">
                Click any cover to open its chapters
              </span>
            ) : null}
          </div>

          {state.status === 'loading' ? (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-3 rounded-xl border border-line/70 bg-card/50 px-5 py-6"
            >
              <span
                aria-hidden="true"
                className="h-6 w-6 shrink-0 animate-spin rounded-full border-2 border-line border-t-accent-soft"
              />
              <div className="min-w-0">
                <p className="text-sm font-bold text-ink">
                  Loading audiobooks by {displayName}…
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Searching Internet Archive for every available title.
                </p>
              </div>
            </div>
          ) : state.status === 'error' ? (
            <div className="flex flex-col items-center rounded-xl border border-dashed border-line bg-card/50 px-6 py-12 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full border border-line bg-bg text-muted">
                <MusicNoteIcon className="h-6 w-6" />
              </span>
              <h3 className="mt-4 text-lg font-extrabold text-ink">
                Couldn&apos;t load audiobooks by {displayName}
              </h3>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{state.message}</p>
              <button type="button" onClick={retry} className={`${RETRY_BUTTON} mt-4`}>
                Try again
              </button>
            </div>
          ) : books.length === 0 ? (
            <div className="flex flex-col items-center rounded-xl border border-dashed border-line bg-card/50 px-6 py-12 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full border border-line bg-bg text-muted">
                <MusicNoteIcon className="h-6 w-6" />
              </span>
              <h3 className="mt-4 text-lg font-extrabold text-ink">
                No audiobooks found for {displayName} right now
              </h3>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">
                Internet Archive returned no audio books for this author. Try again in a moment, or
                explore another author spotlight from the Audiobooks hub.
              </p>
              <button type="button" onClick={retry} className={`${RETRY_BUTTON} mt-4`}>
                Try again
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
              {books.map((book) => (
                <CollectionCard
                  key={book.id}
                  fluid
                  title={book.title}
                  subtitle={`${book.creator || displayName} · Audiobook`}
                  art={book.art}
                  onOpen={() => navigate({ type: 'playlist', id: book.id })}
                  onPlay={() => playBook(book)}
                  playLabel={`Play audiobook ${book.title}`}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
