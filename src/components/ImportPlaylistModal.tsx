import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useApp } from '../store';
import { artForTrack, formatTime } from '../data/catalog';
import {
  detectImportPlatform,
  extractPlaylistFromUrl,
  isAbortError,
  isPlaylistImportError,
  looksLikeUrl,
  matchImportedTracks,
  normalizeImportInput,
  parseCsvTracks,
  parseTextTracks,
  type ExtractedPlaylist,
  type ImportPlaylistDraft,
  type ImportPlatform,
  type ImportedMatch,
} from '../services/playlistImporter';
import { CoverArt } from './CoverArt';
import { Modal } from './Modals';
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClipboardIcon,
  ExternalLinkIcon,
  ImportIcon,
  MusicNoteIcon,
  SparkleIcon,
  UploadIcon,
  XIcon,
} from './icons';

/* ------------------------------ Static configuration ------------------------------ */

type AppPlatform = Exclude<ImportPlatform, 'text'>;

const PLATFORM_ORDER: ImportPlatform[] = [
  'youtube',
  'youtube-music',
  'spotify',
  'apple-music',
  'text',
];

interface AppMeta {
  name: string;
  caption: string;
  openUrl: string;
  openLabel: string;
  placeholder: string;
  tileClass: string;
  cardHoverClass: string;
}

const APP_META: Record<ImportPlatform, AppMeta> = {
  youtube: {
    name: 'YouTube',
    caption: 'Playlist links & mixes',
    openUrl: 'https://www.youtube.com/feed/playlists',
    openLabel: 'Open YouTube',
    placeholder: 'https://www.youtube.com/playlist?list=…',
    tileClass: 'border-[#ff0033]/30 bg-[#ff0033]/15 text-[#ff7a8d]',
    cardHoverClass: 'hover:border-[#ff0033]/45',
  },
  'youtube-music': {
    name: 'YouTube Music',
    caption: 'Public & unlisted playlists',
    openUrl: 'https://music.youtube.com/library/playlists',
    openLabel: 'Open YouTube Music',
    placeholder: 'https://music.youtube.com/playlist?list=…',
    tileClass: 'border-[#ff4e6a]/30 bg-[#ff4e6a]/15 text-[#ff9bab]',
    cardHoverClass: 'hover:border-[#ff4e6a]/45',
  },
  spotify: {
    name: 'Spotify',
    caption: 'Public playlist links',
    openUrl: 'https://open.spotify.com/',
    openLabel: 'Open Spotify',
    placeholder: 'https://open.spotify.com/playlist/…',
    tileClass: 'border-[#1db954]/30 bg-[#1db954]/15 text-[#69e094]',
    cardHoverClass: 'hover:border-[#1db954]/45',
  },
  'apple-music': {
    name: 'Apple Music',
    caption: 'Shared playlist links',
    openUrl: 'https://music.apple.com/',
    openLabel: 'Open Apple Music',
    placeholder: 'https://music.apple.com/us/playlist/…',
    tileClass: 'border-[#fa2d48]/30 bg-[#fa2d48]/15 text-[#ff8a9a]',
    cardHoverClass: 'hover:border-[#fa2d48]/45',
  },
  text: {
    name: 'Paste Song List / CSV',
    caption: 'Any list of songs',
    openUrl: '',
    openLabel: '',
    placeholder: '',
    tileClass: 'border-highlight/30 bg-highlight/15 text-highlight-soft',
    cardHoverClass: 'hover:border-highlight-soft/50',
  },
};

const GUIDES: Record<AppPlatform, string[]> = {
  youtube: [
    'Open your playlist in YouTube → tap Edit and set privacy to **Unlisted** or **Public**.',
    'Tap **Share → Copy Link**, then tap **Paste Link** below.',
  ],
  'youtube-music': [
    'Open your playlist in YouTube → tap Edit and set privacy to **Unlisted** or **Public**.',
    'Tap **Share → Copy Link**, then tap **Paste Link** below.',
  ],
  spotify: [
    'Open your playlist in Spotify → tap **••• (Menu) → Make Public** (or **Share → Copy Link**).',
    'Tap **Paste Link** below.',
  ],
  'apple-music': [
    "Open your playlist in Apple Music → tap **••• → Share Playlist → Copy Link** (make sure 'Show on Profile' / public sharing is enabled).",
    'Tap **Paste Link** below.',
  ],
};

type Step = 'pick' | 'link' | 'preview';
type Phase = 'idle' | 'extracting' | 'matching' | 'ready';

interface ProgressState {
  completed: number;
  total: number;
  matched: number;
  currentTitle: string;
}

const EMPTY_PROGRESS: ProgressState = { completed: 0, total: 0, matched: 0, currentTitle: '' };

/* ------------------------------ Small presentational helpers ------------------------------ */

/** Renders the tiny `**bold**` markers used by guide steps and error messages. */
function RichText({ text, strongClass = 'font-bold text-ink' }: { text: string; strongClass?: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, index) =>
        part.startsWith('**') && part.endsWith('**') ? (
          <strong key={index} className={strongClass}>
            {part.slice(2, -2)}
          </strong>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}

function PlatformGlyph({ platform, className = 'h-5 w-5' }: { platform: ImportPlatform; className?: string }) {
  if (platform === 'youtube') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
        <path d="M21.6 7.2a2.8 2.8 0 0 0-1.97-1.98C17.9 4.75 12 4.75 12 4.75s-5.9 0-7.63.47A2.8 2.8 0 0 0 2.4 7.2 29.3 29.3 0 0 0 1.93 12c0 1.62.16 3.23.47 4.8a2.8 2.8 0 0 0 1.97 1.98c1.73.47 7.63.47 7.63.47s5.9 0 7.63-.47a2.8 2.8 0 0 0 1.97-1.98c.31-1.57.47-3.18.47-4.8s-.16-3.23-.47-4.8ZM10.05 15.1V8.9L15.5 12l-5.45 3.1Z" />
      </svg>
    );
  }
  if (platform === 'youtube-music') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9.2" stroke="currentColor" strokeWidth="2" />
        <path d="M10 8.4 15.6 12 10 15.6V8.4Z" fill="currentColor" />
      </svg>
    );
  }
  if (platform === 'spotify') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9.4" stroke="currentColor" strokeWidth="1.8" />
        <path
          d="M7.4 9.5c3.1-.9 6.3-.6 9.1.8M7.9 12.6c2.6-.7 5.2-.4 7.5.7M8.4 15.5c2-.5 4-.3 5.8.6"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (platform === 'apple-music') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
        <path
          d="M9.5 17.2V6.4l8.2-1.7v10.6"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <ellipse cx="7.4" cy="17.3" rx="2.3" ry="1.9" fill="currentColor" />
        <ellipse cx="15.6" cy="15.4" rx="2.3" ry="1.9" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <path
        d="M8 6.5h11M8 11.5h11M8 16.5h7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="4" cy="6.5" r="1.2" fill="currentColor" />
      <circle cx="4" cy="11.5" r="1.2" fill="currentColor" />
      <circle cx="4" cy="16.5" r="1.2" fill="currentColor" />
    </svg>
  );
}

function platformLabel(platform: ImportPlatform): string {
  if (platform === 'text') return 'a song list';
  return APP_META[platform].name;
}

function cleanSharedTitle(raw: string): string {
  return raw
    .replace(/\s*[-–—|]\s*(?:YouTube Music|YouTube|Spotify|Apple Music|Playlist)\s*$/i, '')
    .replace(/\s+on\s+(?:YouTube Music|YouTube|Spotify|Apple Music)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatSeconds(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  return formatTime(Math.round(value));
}

/* ------------------------------ Preview cover ------------------------------ */

function PreviewCover({ src, title }: { src: string; title: string }) {
  return (
    <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-line bg-gradient-to-br from-accent/30 via-card to-highlight/35 shadow-card sm:h-28 sm:w-28">
      <div className="absolute inset-0 grid place-items-center text-accent-soft">
        <MusicNoteIcon className="h-9 w-9" />
      </div>
      {src ? (
        <img
          key={src}
          src={src}
          alt={`${title || 'Playlist'} cover`}
          className="absolute inset-0 h-full w-full object-cover"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={(event) => {
            event.currentTarget.style.display = 'none';
          }}
        />
      ) : null}
    </div>
  );
}

interface GuideCardProps {
  platform: AppPlatform;
}

function GuideCard({ platform }: GuideCardProps) {
  return (
    <div className="rounded-xl border border-line bg-bg/70 p-3.5 sm:p-4">
      <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-accent-soft">
        2-step guide
      </p>
      <ol className="mt-2.5 space-y-2.5">
        {GUIDES[platform].map((line, index) => (
          <li key={index} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-muted">
            <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent/15 text-[11px] font-extrabold text-accent-soft">
              {index + 1}
            </span>
            <span className="min-w-0">
              <RichText text={line} />
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function ImportPlaylistModal() {
  const { importOpen, importPrefill, closeImportModal, saveImportedPlaylist, navigate, authModal } =
    useApp();

  const [step, setStep] = useState<Step>('pick');
  const [phase, setPhase] = useState<Phase>('idle');
  const [platform, setPlatform] = useState<ImportPlatform | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [manualText, setManualText] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [playlist, setPlaylist] = useState<ExtractedPlaylist | null>(null);
  const [matches, setMatches] = useState<ImportedMatch[]>([]);
  const [included, setIncluded] = useState<Set<number>>(() => new Set());
  const [draftTitle, setDraftTitle] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [progress, setProgress] = useState<ProgressState>(EMPTY_PROGRESS);
  const [discoveryCount, setDiscoveryCount] = useState(0);
  const [saveNotice, setSaveNotice] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const manualRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const draftTitleRef = useRef<HTMLInputElement>(null);

  /* ------------------------------ Matching pipeline ------------------------------ */

  const beginMatching = useCallback(
    async (extracted: ExtractedPlaylist, seq: number, controller: AbortController) => {
      const tracks = extracted.tracks;
      if (tracks.length === 0) {
        setStep('link');
        setPhase('idle');
        setError('No songs were found in that playlist. Try another link or paste the song list below.');
        return;
      }
      setPlaylist({ ...extracted, tracks });
      setDraftTitle(extracted.title?.trim() || 'Imported Playlist');
      setCoverUrl(extracted.coverUrl ?? '');
      setMatches([]);
      setIncluded(new Set());
      setProgress({ completed: 0, total: tracks.length, matched: 0, currentTitle: tracks[0]?.title ?? '' });
      setError('');
      setSaveNotice('');
      setStep('preview');
      setPhase('matching');

      try {
        const results = await matchImportedTracks(
          tracks,
          (nextProgress) => {
            if (seqRef.current === seq) setProgress(nextProgress);
          },
          controller.signal,
        );
        if (seqRef.current !== seq || controller.signal.aborted) return;
        const nextIncluded = new Set<number>();
        results.forEach((match, index) => {
          if (match.track) nextIncluded.add(index);
        });
        setMatches(results);
        setIncluded(nextIncluded);
        setProgress((prev) => ({ ...prev, completed: tracks.length, matched: nextIncluded.size }));
        setPhase('ready');
      } catch (matchError) {
        if (seqRef.current !== seq || isAbortError(matchError)) return;
        setMatches(tracks.map((seed) => ({ seed, track: null, source: null })));
        setIncluded(new Set());
        setPhase('ready');
        setError('Matching stopped unexpectedly. Go back and try again, or paste your song list below.');
      }
    },
    [],
  );

  const startUrlExtract = useCallback(
    async (rawInput: string, platformHint?: ImportPlatform, titleOverride?: string) => {
      const cleaned = normalizeImportInput(rawInput);
      if (!cleaned) {
        setError('Paste a playlist link first, or tap Paste Link from Clipboard.');
        return;
      }
      const actualPlatform = detectImportPlatform(cleaned) ?? platformHint;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++seqRef.current;
      setError('');
      setSaveNotice('');
      setPlaylist(null);
      setMatches([]);
      setIncluded(new Set());
      setProgress(EMPTY_PROGRESS);
      setDiscoveryCount(0);
      setPhase('extracting');

      try {
        const extracted = await extractPlaylistFromUrl(
          cleaned,
          actualPlatform && actualPlatform !== 'text' ? actualPlatform : undefined,
          controller.signal,
          (found) => {
            if (seq === seqRef.current && !controller.signal.aborted) {
              setDiscoveryCount((prev) => (found > prev ? found : prev));
            }
          },
        );
        if (seq !== seqRef.current || controller.signal.aborted) return;
        setDiscoveryCount(extracted.tracks.length);
        const override = titleOverride ? cleanSharedTitle(titleOverride) : '';
        const next: ExtractedPlaylist = {
          ...extracted,
          title: override || extracted.title?.trim() || 'Imported Playlist',
        };
        void beginMatching(next, seq, controller);
      } catch (extractError) {
        if (seq !== seqRef.current || isAbortError(extractError)) return;
        setPhase('idle');
        if (isPlaylistImportError(extractError)) {
          setError(extractError.message);
          if (
            extractError.kind === 'blocked' &&
            (actualPlatform === 'spotify' || actualPlatform === 'apple-music')
          ) {
            // Private / blocked playlist: smoothly reveal and focus the
            // paste-song-list / upload-CSV fallback right inside this view.
            setShowManual(true);
            window.setTimeout(() => manualRef.current?.focus({ preventScroll: true }), 80);
          }
        } else {
          setError(
            "Couldn't reach that playlist right now. Check your connection and try again, or paste the song list below.",
          );
        }
      }
    },
    [beginMatching],
  );

  const startTextExtract = useCallback(
    (rawText: string, titleOverride?: string) => {
      const text = rawText.trim();
      if (!text) {
        setError('Paste at least one song first — one per line like “Kesariya - Arijit Singh”.');
        return;
      }
      const extracted = parseTextTracks(text, titleOverride?.trim() || 'Imported Playlist');
      if (extracted.tracks.length === 0) {
        setError('We couldn’t find any songs in that list. Use one song per line as “Song Title - Artist”.');
        return;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++seqRef.current;
      setError('');
      void beginMatching(extracted, seq, controller);
    },
    [beginMatching],
  );

  const startCsvExtract = useCallback(
    (rawText: string, name: string) => {
      if (!rawText.trim()) {
        setError('That file looks empty. Choose a .csv export or paste your songs instead.');
        return;
      }
      const baseTitle =
        name
          .replace(/\.[^.]+$/, '')
          .replace(/[_]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim() || 'Imported CSV';
      const isCsv = /\.csv$/i.test(name) || (rawText.split(/\r?\n/, 1)[0] ?? '').includes(',');
      const extracted = isCsv ? parseCsvTracks(rawText, baseTitle) : parseTextTracks(rawText, baseTitle);
      if (extracted.tracks.length === 0) {
        setError(
          'No songs found in that file. Use a CSV with “Track Name” and “Artist Name(s)” columns, or one song per line.',
        );
        return;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++seqRef.current;
      setError('');
      void beginMatching({ ...extracted, title: baseTitle }, seq, controller);
    },
    [beginMatching],
  );

  /* ------------------------------ Reset / prefill on open ------------------------------ */

  useEffect(() => {
    abortRef.current?.abort();
    seqRef.current += 1;
    if (!importOpen) return;

    setStep('pick');
    setPhase('idle');
    setPlatform(null);
    setUrlInput('');
    setManualText('');
    setShowManual(false);
    setFileName('');
    setError('');
    setPlaylist(null);
    setMatches([]);
    setIncluded(new Set());
    setDraftTitle('');
    setCoverUrl('');
    setProgress(EMPTY_PROGRESS);
    setDiscoveryCount(0);
    setSaveNotice('');

    const prefill = importPrefill;
    if (!prefill) return;

    const prefillUrl = prefill.url?.trim();
    const prefillText = prefill.text?.trim();
    const urlToUse =
      prefillUrl && prefillUrl.length > 0
        ? prefillUrl
        : prefillText && /https?:\/\//i.test(prefillText) && looksLikeUrl(prefillText)
          ? prefillText
          : '';

    if (urlToUse) {
      const detected = detectImportPlatform(urlToUse);
      const hint =
        detected ?? (prefill.platform && prefill.platform !== 'text' ? prefill.platform : undefined);
      setPlatform(hint ?? 'youtube');
      setUrlInput(normalizeImportInput(urlToUse));
      setStep('link');
      void startUrlExtract(urlToUse, hint, prefill.title);
      return;
    }
    if (prefillText) {
      setPlatform('text');
      setStep('link');
      setShowManual(true);
      setManualText(prefillText);
      void startTextExtract(prefillText, prefill.title || 'Imported Playlist');
    }
  }, [importOpen, importPrefill, startUrlExtract, startTextExtract]);

  // Move focus to the right field as the user advances through the steps.
  useEffect(() => {
    if (!importOpen || step !== 'link') return undefined;
    const timer = window.setTimeout(() => {
      if (platform === 'text' || showManual) {
        manualRef.current?.focus({ preventScroll: true });
      } else if (phase === 'idle') {
        urlInputRef.current?.focus({ preventScroll: true });
      }
    }, 50);
    return () => window.clearTimeout(timer);
  }, [importOpen, step, platform, showManual, phase]);

  // When the preview opens, land focus on the editable playlist name.
  useEffect(() => {
    if (!importOpen || step !== 'preview' || phase !== 'matching') return undefined;
    const timer = window.setTimeout(() => {
      draftTitleRef.current?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [importOpen, step, phase]);

  /* ------------------------------ Handlers ------------------------------ */

  const handleClose = useCallback(() => {
    abortRef.current?.abort();
    seqRef.current += 1;
    closeImportModal();
  }, [closeImportModal]);

  const selectPlatform = (next: ImportPlatform) => {
    abortRef.current?.abort();
    seqRef.current += 1;
    setPlatform(next);
    setPhase('idle');
    setError('');
    setSaveNotice('');
    setUrlInput('');
    setManualText('');
    setFileName('');
    setShowManual(next === 'text');
    setStep('link');
    setDiscoveryCount(0);
  };

  const backToPicker = () => {
    abortRef.current?.abort();
    seqRef.current += 1;
    setPhase('idle');
    setStep('pick');
    setError('');
    setPlaylist(null);
    setMatches([]);
    setIncluded(new Set());
    setProgress(EMPTY_PROGRESS);
    setDiscoveryCount(0);
    setShowManual(false);
  };

  const handlePasteClipboard = async () => {
    if (phase === 'extracting' || !platform || platform === 'text') return;
    setError('');
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        setError('Your clipboard is empty. Copy the playlist link first, then tap Paste Link again.');
        return;
      }
      if (!looksLikeUrl(clip)) {
        setError(
          'Your clipboard doesn’t contain a playlist link. Copy the playlist link (Share → Copy Link) and try again — or paste your song list below.',
        );
        setShowManual(true);
        return;
      }
      const cleaned = normalizeImportInput(clip);
      setUrlInput(cleaned);
      void startUrlExtract(cleaned, platform);
    } catch {
      setError(
        'Your browser blocked clipboard access. Paste the link into the box below (Ctrl+V, or long-press → Paste), or paste your song list below.',
      );
      urlInputRef.current?.focus();
    }
  };

  const handleUrlSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!platform || platform === 'text' || phase === 'extracting') return;
    const raw = urlInput.trim();
    if (!raw) {
      setError('Paste a playlist link first, or tap Paste Link from Clipboard.');
      urlInputRef.current?.focus();
      return;
    }
    void startUrlExtract(raw, platform);
  };

  const handleManualSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (phase === 'matching' || phase === 'extracting') return;
    startTextExtract(manualText);
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    if (file.size > 8 * 1024 * 1024) {
      setError('That file is larger than 8 MB. Try exporting just the track list as a .csv.');
      return;
    }
    try {
      const text = await file.text();
      setFileName(file.name);
      startCsvExtract(text, file.name);
    } catch {
      setError("We couldn't read that file. Save it as a .csv or paste the song list instead.");
    }
  };

  const toggleIncluded = (index: number) => {
    setIncluded((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
    setSaveNotice('');
  };

  const selectAllMatched = () => {
    const next = new Set<number>();
    matches.forEach((match, index) => {
      if (match.track) next.add(index);
    });
    setIncluded(next);
  };

  const clearSelection = () => setIncluded(new Set());

  const backToLink = () => {
    abortRef.current?.abort();
    seqRef.current += 1;
    setPhase('idle');
    setStep('link');
    setError('');
    setPlaylist(null);
    setMatches([]);
    setIncluded(new Set());
    setProgress(EMPTY_PROGRESS);
    setDiscoveryCount(0);
    setSaveNotice('');
    if (platform === 'text') setShowManual(true);
  };

  const handleSave = () => {
    if (!playlist || phase !== 'ready') return;
    const trackIds = matches
      .filter((match, index) => Boolean(match.track) && included.has(index))
      .map((match) => match.track!.id);
    if (trackIds.length === 0) {
      setError('Choose at least one matched song to save, or go back and try another playlist.');
      return;
    }
    const draft: ImportPlaylistDraft = {
      title: draftTitle.trim() || playlist.title || 'Imported Playlist',
      description: `Imported from ${platformLabel(playlist.platform)}`,
      trackIds,
      artwork: coverUrl.trim() || undefined,
    };
    const id = saveImportedPlaylist(draft);
    if (id) {
      abortRef.current?.abort();
      seqRef.current += 1;
      closeImportModal();
      navigate({ type: 'playlist', id });
      return;
    }
    // Signed out: Google sign-in opened; the store flushes this draft right after.
    setError('');
    setSaveNotice(
      'Sign in with Google to save this playlist — it will be added to My Library automatically right after.',
    );
  };

  /* ------------------------------ Derived state ------------------------------ */

  // While the Google sign-in prompt is open on top, unmount the modal shell so
  // Escape / scrim clicks affect only the sign-in dialog and the preview stays
  // intact underneath (component state lives here, not in the Modal).
  if (!importOpen || authModal) return null;

  const currentMeta = platform ? APP_META[platform] : null;
  const totalCount = playlist?.tracks.length ?? 0;
  const matchedCount = matches.reduce((count, match) => count + (match.track ? 1 : 0), 0);
  const includedCount = matches.reduce(
    (count, match, index) => count + (match.track && included.has(index) ? 1 : 0),
    0,
  );
  const progressPercent =
    progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0;
  const headerTitle =
    step === 'pick'
      ? 'Import Playlist'
      : step === 'link'
        ? platform === 'text'
          ? 'Paste Song List / CSV'
          : `Import from ${currentMeta?.name ?? 'Playlist'}`
        : 'Review & Save';
  const eyebrow = step === 'pick' ? 'Your Library' : step === 'link' ? 'Import Playlist · Step 2' : 'Import Playlist · Final step';

  /* ------------------------------ Shared pieces ------------------------------ */

  const hiddenFileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".csv,.txt,text/csv,text/plain"
      className="sr-only"
      aria-label="Upload playlist CSV or text file"
      tabIndex={-1}
      onChange={(event) => void handleFileChange(event)}
    />
  );

  const errorBanner: ReactNode = error ? (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-xl border border-highlight/40 bg-highlight/10 px-3.5 py-3 text-[13px] leading-relaxed text-ink"
    >
      <span
        aria-hidden="true"
        className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-highlight/25 text-[11px] font-extrabold text-highlight-soft"
      >
        !
      </span>
      <p className="min-w-0">
        <RichText text={error} />
      </p>
    </div>
  ) : null;

  const manualBox = (
    <div className="rounded-xl border border-line bg-bg/60 p-3.5 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold text-ink">Paste song names or upload a .csv</p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            One song per line —{' '}
            <span className="font-semibold text-ink">Song Title - Artist</span> works best.
            Exportify / Spotify CSV exports are supported too.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-line bg-card px-3 text-xs font-bold text-ink transition-colors hover:border-accent-soft/50 hover:bg-hover"
        >
          <UploadIcon className="h-4 w-4 text-accent-soft" />
          .CSV
        </button>
      </div>
      {fileName ? (
        <p className="mt-2 truncate text-[11px] font-semibold text-accent-soft">Loaded: {fileName}</p>
      ) : null}
      <textarea
        ref={manualRef}
        id="import-song-list"
        value={manualText}
        rows={5}
        spellCheck={false}
        placeholder={'Kesariya - Arijit Singh\nApna Bana Le - Arijit Singh\nUntil I Found You - Stephen Sanchez'}
        aria-label="Song list — one song per line"
        onChange={(event) => {
          setManualText(event.target.value);
          if (error) setError('');
        }}
        className="mt-3 w-full resize-y rounded-lg border border-line bg-bg px-3.5 py-2.5 text-[13px] font-medium leading-relaxed text-ink outline-none transition-colors placeholder:text-faint focus:border-accent-soft focus:ring-2 focus:ring-accent/25"
      />
      <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[11px] leading-snug text-faint">
          Numbered lists like “1. Kesariya - Arijit Singh” work too.
        </p>
        <button
          type="submit"
          disabled={phase === 'matching' || phase === 'extracting'}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-extrabold text-night shadow-glow transition-all duration-200 hover:bg-accent-soft active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55"
        >
          {phase === 'matching' || phase === 'extracting' ? (
            <>
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-night/30 border-t-night"
              />
              Matching in HD…
            </>
          ) : (
            <>
              <SparkleIcon className="h-[18px] w-[18px]" />
              Find HD matches
            </>
          )}
        </button>
      </div>
    </div>
  );

  /* ------------------------------ Step 1: picker ------------------------------ */

  const renderPicker = () => (
    <div>
      <p className="text-[13px] leading-relaxed text-muted">
        Bring playlists from any music app into your library. Pick a source below — Swar finds the
        best HD version of every song automatically.
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-6">
        {PLATFORM_ORDER.map((item) => {
          const meta = APP_META[item];
          const spanClass =
            item === 'text'
              ? 'col-span-2 sm:col-span-3'
              : item === 'apple-music'
                ? 'col-span-1 sm:col-span-3'
                : 'col-span-1 sm:col-span-2';
          return (
            <button
              key={item}
              type="button"
              data-autofocus={item === 'youtube' ? true : undefined}
              onClick={() => selectPlatform(item)}
              className={`group flex min-h-[104px] flex-col items-start rounded-xl border border-line bg-bg/70 p-3.5 text-left transition-all duration-150 hover:bg-hover/70 active:scale-[0.985] ${spanClass} ${meta.cardHoverClass}`}
            >
              <span
                className={`grid h-10 w-10 place-items-center rounded-xl border ${meta.tileClass}`}
              >
                <PlatformGlyph platform={item} className="h-[22px] w-[22px]" />
              </span>
              <span className="mt-3 flex w-full items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-extrabold leading-tight text-ink">
                    {meta.name}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] leading-snug text-muted">
                    {meta.caption}
                  </span>
                </span>
                <ChevronRightIcon className="h-4 w-4 shrink-0 text-faint transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-ink" />
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-3.5 rounded-xl border border-line/70 bg-bg/50 px-3.5 py-2.5 text-xs leading-relaxed text-faint">
        Works with private playlists too — just choose{' '}
        <span className="font-semibold text-muted">Paste Song List / CSV</span> and drop in the song
        names.
      </p>
    </div>
  );

  /* ------------------------------ Step 2: link / song list ------------------------------ */

  const renderLinkStep = () => {
    if (!platform || !currentMeta) return null;
    if (platform === 'text') {
      return (
        <div className="space-y-3.5">
          <button
            type="button"
            onClick={backToPicker}
            className="inline-flex items-center gap-1 rounded-md px-1 py-1 text-xs font-bold text-muted transition-colors hover:text-ink"
          >
            <ChevronLeftIcon className="h-4 w-4" />
            All sources
          </button>
          {errorBanner}
          <form onSubmit={handleManualSubmit} className="space-y-3">
            <div className="rounded-xl border border-highlight/25 bg-highlight/10 px-3.5 py-3 text-[13px] leading-relaxed text-muted">
              Paste your songs below — one per line.{' '}
              <span className="font-bold text-ink">Song Title - Artist</span> works best, and
              numbered lists like “1. Kesariya - Arijit Singh” are fine too.
            </div>
            {manualBox}
          </form>
        </div>
      );
    }

    return (
      <div className="space-y-3.5">
        <button
          type="button"
          onClick={backToPicker}
          className="inline-flex items-center gap-1 rounded-md px-1 py-1 text-xs font-bold text-muted transition-colors hover:text-ink"
        >
          <ChevronLeftIcon className="h-4 w-4" />
          All sources
        </button>

        {errorBanner}

        <GuideCard platform={platform} />

        <form onSubmit={handleUrlSubmit} noValidate className="space-y-2.5">
          <label htmlFor="import-playlist-url" className="block text-xs font-bold text-ink">
            Playlist link
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              ref={urlInputRef}
              id="import-playlist-url"
              data-autofocus
              type="url"
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={urlInput}
              placeholder={currentMeta.placeholder}
              aria-invalid={error ? true : undefined}
              onChange={(event) => {
                setUrlInput(event.target.value);
                if (error) setError('');
              }}
              className="h-11 min-w-0 flex-1 rounded-lg border border-line bg-bg px-3.5 text-sm font-medium text-ink outline-none transition-colors placeholder:text-faint focus:border-accent-soft focus:ring-2 focus:ring-accent/25"
            />
            <button
              type="button"
              onClick={() => void handlePasteClipboard()}
              disabled={phase === 'extracting'}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-accent to-highlight px-4 text-sm font-extrabold text-white shadow-glow transition-all duration-200 hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {phase === 'extracting' ? (
                <span
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin rounded-full border-2 border-white/35 border-t-white"
                />
              ) : (
                <ClipboardIcon className="h-[18px] w-[18px]" />
              )}
              Paste Link from Clipboard
            </button>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <a
              href={currentMeta.openUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 self-start rounded-md py-1 text-xs font-bold text-muted transition-colors hover:text-ink"
            >
              <ExternalLinkIcon className="h-4 w-4" />
              {currentMeta.openLabel}
            </a>
            <button
              type="submit"
              disabled={phase === 'extracting'}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full border border-accent/40 bg-accent/15 px-5 text-sm font-extrabold text-ink transition-all duration-200 hover:bg-accent/25 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {phase === 'extracting' ? (
                <>
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin rounded-full border-2 border-accent-soft/30 border-t-accent-soft"
                  />
                  Reading playlist…
                </>
              ) : (
                <>
                  <ImportIcon className="h-[18px] w-[18px] text-accent-soft" />
                  Import Playlist
                </>
              )}
            </button>
          </div>
        </form>

        {phase === 'extracting' ? (
          <p role="status" className="text-xs font-semibold text-muted">
            Discovering tracks in playlist... ({discoveryCount} found so far)
          </p>
        ) : null}

        <div className="border-t border-line/70 pt-3">
          <button
            type="button"
            onClick={() => setShowManual((open) => !open)}
            aria-expanded={showManual}
            aria-controls="import-manual-panel"
            className="flex w-full items-center justify-between gap-3 rounded-lg px-1 py-1.5 text-left text-[13px] font-bold text-ink transition-colors hover:text-accent-soft"
          >
            <span>Or paste song names / upload .CSV</span>
            <ChevronDownIcon
              className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 ${
                showManual ? 'rotate-180' : ''
              }`}
            />
          </button>
          {showManual ? (
            <div id="import-manual-panel" className="mt-2.5">
              <form onSubmit={handleManualSubmit}>{manualBox}</form>
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  /* ------------------------------ Step 3: preview ------------------------------ */

  const renderPreview = () => {
    if (!playlist) return null;
    return (
      <div className="space-y-3.5">
        <button
          type="button"
          onClick={backToLink}
          className="inline-flex items-center gap-1 rounded-md px-1 py-1 text-xs font-bold text-muted transition-colors hover:text-ink"
        >
          <ChevronLeftIcon className="h-4 w-4" />
          Back
        </button>

        {phase === 'matching' ? (
          <div className="rounded-xl border border-accent/25 bg-gradient-to-br from-accent/[0.14] via-bg to-highlight/[0.14] p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-extrabold text-ink">
                Importing &amp; matching {Math.min(progress.completed + 1, progress.total)} /{' '}
                {progress.total} songs...
              </p>
              <span className="shrink-0 text-xs font-bold tabular-nums text-accent-soft">
                {progressPercent}%
              </span>
            </div>
            <div
              className="mt-2.5 h-2 overflow-hidden rounded-full bg-line/80"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.completed}
              aria-label="Matching songs in HD"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-accent via-highlight-soft to-highlight transition-[width] duration-300 ease-out"
                style={{ width: `${Math.max(progressPercent, 4)}%` }}
              />
            </div>
            <p className="mt-2.5 truncate text-xs text-muted">
              Found <span className="font-bold text-ink">{progress.matched}</span>{' '}
              {progress.matched === 1 ? 'match' : 'matches'} so far
              {progress.currentTitle ? <> · checking “{progress.currentTitle}”</> : null}
            </p>
            <p className="mt-1 text-[11px] text-faint">
              Searching the HD catalog first, then YouTube, then Audius.
            </p>
          </div>
        ) : null}

        <div className="flex items-start gap-3.5">
          <PreviewCover src={coverUrl} title={draftTitle} />
          <div className="min-w-0 flex-1">
            <label htmlFor="import-draft-title" className="block text-xs font-bold text-ink">
              Playlist name
            </label>
            <input
              ref={draftTitleRef}
              id="import-draft-title"
              type="text"
              value={draftTitle}
              maxLength={60}
              placeholder="Name your imported playlist"
              autoComplete="off"
              onChange={(event) => setDraftTitle(event.target.value)}
              className="mt-1.5 h-11 w-full rounded-lg border border-line bg-bg px-3.5 text-sm font-bold text-ink outline-none transition-colors placeholder:text-faint focus:border-accent-soft focus:ring-2 focus:ring-accent/25"
            />
            <p className="mt-2 text-xs leading-relaxed text-muted">
              {phase === 'ready' ? (
                <>
                  <span className="font-bold text-ink">
                    {matchedCount} of {totalCount}
                  </span>{' '}
                  songs matched in HD · {platformLabel(playlist.platform)}
                </>
              ) : (
                <>
                  Found {totalCount} {totalCount === 1 ? 'song' : 'songs'} in{' '}
                  {platformLabel(playlist.platform)} · finding the best HD versions…
                </>
              )}
            </p>
          </div>
        </div>

        {errorBanner}

        <div className="overflow-hidden rounded-xl border border-line bg-bg/60">
          <div className="flex items-center justify-between gap-3 border-b border-line/70 px-3.5 py-2.5">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-muted">
              Songs
            </p>
            {phase === 'ready' ? (
              <div className="flex items-center gap-3 text-[11px] font-bold text-muted">
                <span className="tabular-nums text-faint">{includedCount} selected</span>
                <button
                  type="button"
                  onClick={selectAllMatched}
                  className="rounded px-1 py-0.5 transition-colors hover:text-ink"
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={clearSelection}
                  className="rounded px-1 py-0.5 transition-colors hover:text-ink"
                >
                  None
                </button>
              </div>
            ) : (
              <span className="text-[11px] font-semibold text-faint">HD matching in progress…</span>
            )}
          </div>

          {phase === 'matching' ? (
            <ul className="scroll-area max-h-[min(34dvh,280px)] divide-y divide-line/50 overflow-y-auto">
              {playlist.tracks.map((seed, index) => (
                <li key={`${index}-${seed.title}`} className="flex items-center gap-3 px-3.5 py-2.5">
                  <span className="h-4 w-4 shrink-0 animate-pulse rounded bg-line" />
                  <span className="h-10 w-10 shrink-0 animate-pulse rounded-md bg-line/80" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-bold text-muted">
                      {seed.title}
                    </span>
                    {seed.artist ? (
                      <span className="block truncate text-xs text-faint">{seed.artist}</span>
                    ) : null}
                  </span>
                  <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-accent-soft" />
                </li>
              ))}
            </ul>
          ) : (
            <ul className="scroll-area max-h-[min(38dvh,330px)] divide-y divide-line/50 overflow-y-auto">
              {matches.map((match, index) => {
                const track = match.track;
                if (!track) {
                  return (
                    <li
                      key={`${index}-${match.seed.title}`}
                      className="flex items-center gap-3 px-3.5 py-2.5 opacity-70"
                    >
                      <span
                        aria-hidden="true"
                        className="grid h-4 w-4 shrink-0 place-items-center rounded border border-line text-[10px] text-faint"
                      >
                        –
                      </span>
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md border border-line/70 bg-bg text-faint">
                        <MusicNoteIcon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-bold text-muted">
                          {match.seed.title}
                        </span>
                        <span className="block truncate text-xs text-faint">
                          {match.seed.artist ? `${match.seed.artist} · ` : ''}No close match found
                        </span>
                      </span>
                      <span className="shrink-0 rounded-full border border-line bg-hover/60 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-faint">
                        No match
                      </span>
                    </li>
                  );
                }
                const isChecked = included.has(index);
                const badgeLabel =
                  match.source === 'jiosaavn' ? 'HD' : match.source === 'youtube' ? 'YouTube' : 'Audius';
                const badgeClass =
                  match.source === 'jiosaavn'
                    ? 'border-accent/35 bg-accent/10 text-accent-soft'
                    : match.source === 'youtube'
                      ? 'border-[#ff0033]/35 bg-[#ff0033]/10 text-[#ff8a9d]'
                      : 'border-highlight/35 bg-highlight/10 text-highlight-soft';
                return (
                  <li
                    key={`${index}-${track.id}`}
                    className={`transition-opacity duration-150 ${isChecked ? '' : 'opacity-45'}`}
                  >
                    <label className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-hover/40">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleIncluded(index)}
                        aria-label={`${isChecked ? 'Exclude' : 'Include'} ${track.title} by ${track.artist}`}
                        className="h-4 w-4 shrink-0 cursor-pointer rounded border-line bg-bg accent-[#3b82f6]"
                      />
                      <span className="h-10 w-10 shrink-0 overflow-hidden rounded-md bg-bg shadow-card">
                        <CoverArt art={artForTrack(track, index)} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-bold text-ink">
                          {track.title}
                        </span>
                        <span className="block truncate text-xs text-muted">{track.artist}</span>
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${badgeClass}`}
                      >
                        {badgeLabel}
                      </span>
                      {track.duration ? (
                        <span className="hidden w-9 shrink-0 text-right text-[11px] tabular-nums text-faint sm:inline">
                          {formatSeconds(track.duration)}
                        </span>
                      ) : null}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {saveNotice ? (
          <p
            role="status"
            className="rounded-xl border border-accent/25 bg-accent/10 px-3.5 py-2.5 text-xs leading-relaxed text-muted"
          >
            {saveNotice}
          </p>
        ) : null}
      </div>
    );
  };

  /* ------------------------------ Modal shell ------------------------------ */

  return (
    <Modal
      labelledBy="import-playlist-title"
      onClose={handleClose}
      panelClassName="sm:max-w-[620px]"
    >
      {hiddenFileInput}

      <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-5 sm:px-6 sm:pt-6">
        <div className="min-w-0">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-accent-soft">
            {eyebrow}
          </p>
          <h2
            id="import-playlist-title"
            className="mt-1 text-xl font-extrabold tracking-tight text-ink sm:text-2xl"
          >
            {headerTitle}
          </h2>
        </div>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close import playlist dialog"
          title="Close"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-ink"
        >
          <XIcon className="h-[18px] w-[18px]" />
        </button>
      </div>

      <div className="scroll-area min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-1 sm:px-6">
        {step === 'pick' ? renderPicker() : null}
        {step === 'link' ? renderLinkStep() : null}
        {step === 'preview' ? renderPreview() : null}
      </div>

      {step === 'preview' ? (
        <div className="flex flex-col-reverse gap-2.5 border-t border-line/70 bg-card/95 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <button
            type="button"
            onClick={backToLink}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-line px-5 text-sm font-bold text-ink transition-colors duration-150 hover:bg-hover"
          >
            <ChevronLeftIcon className="h-4 w-4" />
            Back
          </button>
          <button
            type="button"
            data-autofocus={phase === 'ready' ? true : undefined}
            onClick={handleSave}
            disabled={phase !== 'ready' || includedCount === 0}
            title={
              phase === 'ready' && includedCount === 0
                ? 'Select at least one matched song to save'
                : undefined
            }
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-extrabold text-night shadow-glow transition-all duration-200 hover:bg-accent-soft active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
          >
            {phase === 'matching' ? (
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-night/30 border-t-night"
              />
            ) : (
              <ImportIcon className="h-[18px] w-[18px]" />
            )}
            Save Playlist to My Library
          </button>
        </div>
      ) : null}
    </Modal>
  );
}
