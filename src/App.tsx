import { Component, useEffect, useRef, type ErrorInfo, type ReactNode } from 'react';
import { AppProvider, useApp } from './store';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { NowPlayingBar } from './components/NowPlayingBar';
import { MobileDock } from './components/MobileDock';
import { QueuePanel } from './components/QueuePanel';
import { LyricsPanel } from './components/LyricsPanel';
import { PlaybackSuitePanel } from './components/PlaybackSuitePanel';
import { MobilePlayerSheet } from './components/MobilePlayerSheet';
import { AddTracksModal, AuthModal, CreatePlaylistModal } from './components/Modals';
import { AppUpdatePrompt } from './components/AppUpdatePrompt';
import { ImportPlaylistModal } from './components/ImportPlaylistModal';
import { SoundStoryModal } from './components/SoundStoryModal';
import { ProfileView } from './components/ProfileView';
import { AccountView } from './components/AccountView';
import { RecentsView } from './components/RecentsView';
import { OfflineView } from './components/OfflineView';
import { SettingsView } from './components/SettingsView';
import { SparkleIcon } from './components/icons';
import { HomeView } from './views/HomeView';
import { SearchView } from './views/SearchView';
import { PlaylistView } from './views/PlaylistView';
import { AlbumView } from './views/AlbumView';
import { ArtistView } from './views/ArtistView';
import { AuthorView } from './views/AuthorView';

function CurrentView() {
  const { view } = useApp();
  switch (view.type) {
    case 'search':
      return <SearchView />;
    case 'playlist':
      return <PlaylistView key={`playlist:${view.id}`} id={view.id} />;
    case 'album':
      return <AlbumView key={`album:${view.id}`} id={view.id} />;
    case 'artist':
      return <ArtistView key={`artist:${view.id}`} id={view.id} />;
    case 'author':
      return <AuthorView key={`author:${view.name}`} name={view.name} />;
    case 'profile':
      return <ProfileView />;
    case 'account':
      return <AccountView />;
    case 'recents':
      return <RecentsView />;
    case 'offline':
      return <OfflineView />;
    case 'settings':
      return <SettingsView />;
    case 'home':
    default:
      return <HomeView />;
  }
}

interface ViewErrorBoundaryProps {
  children: ReactNode;
  onHome: () => void;
}

interface ViewErrorBoundaryState {
  error: Error | null;
}

/**
 * Keeps a single broken view from taking down the player shell. The parent
 * remounts this boundary with a `key` per view, so navigating away clears it.
 */
class ViewErrorBoundary extends Component<ViewErrorBoundaryProps, ViewErrorBoundaryState> {
  state: ViewErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ViewErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Keep the details in the console for debugging without crashing the app.
    console.error('View crashed:', error, info.componentStack);
  }

  private reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="flex min-h-full items-center justify-center px-4 py-16 sm:px-6">
        <div
          className="w-full max-w-lg rounded-2xl p-6 text-center shadow-elevated sm:p-8"
          style={{ backgroundColor: '#121521', border: '1px solid #252A40' }}
        >
          <span
            aria-hidden="true"
            className="mx-auto grid h-12 w-12 place-items-center rounded-full"
            style={{ backgroundColor: 'rgba(59, 130, 246, 0.12)', color: '#60A5FA' }}
          >
            <SparkleIcon className="h-6 w-6" />
          </span>
          <h2 className="mt-4 text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
            This view hit a wrong note
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Something in this page failed to render, but the player is still running. Reload the view
            or head back home and keep listening.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={this.reset}
              className="inline-flex h-10 items-center justify-center rounded-full px-5 text-sm font-bold text-white transition-opacity hover:opacity-90"
              style={{ backgroundColor: '#3B82F6' }}
            >
              Reload view
            </button>
            <button
              type="button"
              onClick={this.props.onHome}
              className="inline-flex h-10 items-center justify-center rounded-full px-5 text-sm font-bold text-ink transition-colors hover:bg-hover"
              style={{ border: '1px solid #252A40' }}
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}

function PlayerShell() {
  const { view, toast, isPlaying, currentTrack, navigate, storyOpen } = useApp();
  const mainRef = useRef<HTMLElement>(null);
  const viewKey =
    view.type === 'home' ||
    view.type === 'search' ||
    view.type === 'profile' ||
    view.type === 'account' ||
    view.type === 'recents' ||
    view.type === 'offline' ||
    view.type === 'settings'
      ? view.type
      : view.type === 'author'
        ? `author:${view.name}`
        : `${view.type}:${view.id}`;

  // Every new view starts at the top of the scrolling pane.
  useEffect(() => {
    const main = mainRef.current;
    if (main) main.scrollTop = 0;
  }, [viewKey]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-bg text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-full focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-night"
      >
        Skip to main content
      </a>

      <TopBar />

      <div className="flex min-h-0 flex-1 gap-2 px-2 pb-2">
        <Sidebar />
        <main
          ref={mainRef}
          id="main-content"
          tabIndex={-1}
          className="scroll-area relative min-w-0 flex-1 overflow-x-hidden overflow-y-auto rounded-lg border border-line/70 bg-bg pb-[calc(136px_+_env(safe-area-inset-bottom))] outline-none md:pb-0"
        >
          <ViewErrorBoundary key={viewKey} onHome={() => navigate({ type: 'home' })}>
            <CurrentView />
          </ViewErrorBoundary>
          <div className="px-4 sm:px-6 lg:px-8 xl:px-10">
            <footer className="mt-10 flex flex-col items-center justify-center gap-1.5 border-t border-[#252A40]/40 py-6 text-center text-xs text-[#94A3B8]/70 sm:flex-row sm:gap-4">
              <span>Built by Arnish Majhi</span>
              <span>Logo by Rishiraj Dutta</span>
            </footer>
          </div>
        </main>
      </div>

      <NowPlayingBar />
      <MobileDock />

      <QueuePanel />
      <MobilePlayerSheet />
      <LyricsPanel />
      <PlaybackSuitePanel />
      <CreatePlaylistModal />
      <AddTracksModal />
      <ImportPlaylistModal />
      {storyOpen ? <SoundStoryModal /> : null}
      <AuthModal />

      {/* Transient toast (above panels and modals) */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(132px_+_env(safe-area-inset-bottom))] z-[80] flex justify-center px-4 md:bottom-[104px] md:justify-start md:px-6"
      >
        {toast ? (
          <span className="animate-fade-in inline-flex max-w-full items-center gap-2 rounded-full border border-line bg-card px-4 py-2.5 text-[13px] font-semibold text-ink shadow-elevated">
            <SparkleIcon className="h-4 w-4 shrink-0 text-accent-soft" />
            <span className="truncate">{toast}</span>
          </span>
        ) : null}
      </div>

      {/* Polite announcement for track changes and play/pause */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {currentTrack
          ? isPlaying
            ? `Now playing ${currentTrack.title} by ${currentTrack.artist}`
            : `Paused ${currentTrack.title} by ${currentTrack.artist}`
          : 'Nothing playing'}
      </div>
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <PlayerShell />
      <AppUpdatePrompt />
    </AppProvider>
  );
}
