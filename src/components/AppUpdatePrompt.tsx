import { Capacitor } from '@capacitor/core';
import { useEffect, useState } from 'react';
import { DownloadIcon } from './icons';

/** Latest APK published by the Build Android APK workflow. */
const APK_URL = 'https://github.com/arnishmajhi-gif/SWAR/releases/latest/download/SWAR.apk';
const RELEASE_API = 'https://api.github.com/repos/arnishmajhi-gif/SWAR/releases/tags/latest';

interface ReleasePayload {
  body?: string | null;
}

/**
 * Native-only "Update Available" prompt. The APK workflow stamps each web
 * bundle with the commit SHA and writes `build:<sha>` into the `latest` GitHub
 * release body, so a running install can detect a newer APK without an app
 * store. Every network failure is silent (offline, rate-limited, no release).
 */
export function AppUpdatePrompt() {
  const [available, setAvailable] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || __APP_BUILD_ID__ === 'dev') return undefined;

    let alive = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch(RELEASE_API, {
            cache: 'no-store',
            headers: { Accept: 'application/vnd.github+json' },
          });
          if (!response.ok) return;
          const data = (await response.json()) as ReleasePayload;
          const match =
            typeof data.body === 'string' ? data.body.match(/build:([0-9a-f]{7,40})/i) : null;
          const remoteBuild = match?.[1]?.toLowerCase();
          if (!alive || !remoteBuild) return;
          if (remoteBuild === __APP_BUILD_ID__.toLowerCase()) return;
          setAvailable(true);
        } catch {
          // Offline or rate-limited: no prompt, no noise.
        }
      })();
    }, 2500);

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const onProgress = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (typeof detail !== 'number' || !Number.isFinite(detail)) return;
      setDownloading(true);
      setProgress(Math.max(0, Math.min(100, Math.round(detail))));
    };
    const onError = () => {
      setDownloading(false);
      setProgress(0);
    };
    window.addEventListener('swar-update-progress', onProgress);
    window.addEventListener('swar-update-error', onError);
    return () => {
      window.removeEventListener('swar-update-progress', onProgress);
      window.removeEventListener('swar-update-error', onError);
    };
  }, []);

  const startUpdate = () => {
    setDownloading(true);
    setProgress(0);

    const updater = window.SwarUpdater;
    if (updater?.downloadAndInstall) {
      try {
        updater.downloadAndInstall(APK_URL);
        return;
      } catch {
        // Fall through to the system browser if the native bridge rejects.
      }
    }

    setDownloading(false);
    window.open(APK_URL, '_system');
  };

  if (!available) return null;

  return (
    <div
      className="fixed inset-0 z-[200] flex items-end justify-center bg-[#05070D]/80 px-4 pb-[calc(24px_+_env(safe-area-inset-bottom))] pt-6 backdrop-blur-md sm:items-center sm:p-6"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="swar-update-title"
        aria-describedby="swar-update-copy"
        className="animate-panel-rise w-full max-w-md overflow-hidden rounded-2xl border border-[#252A40] p-5 shadow-elevated sm:p-6"
        style={{ backgroundColor: '#121521' }}
      >
        <div className="flex items-start gap-4">
          <span
            aria-hidden="true"
            className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white shadow-glow"
            style={{ backgroundImage: 'linear-gradient(135deg, #3B82F6 0%, #7C3AED 100%)' }}
          >
            <DownloadIcon className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <h2
              id="swar-update-title"
              className="text-xl font-extrabold tracking-tight text-ink"
            >
              Update Available
            </h2>
            <p id="swar-update-copy" className="mt-1.5 text-sm leading-relaxed text-muted">
              A new version of SWAR is ready. Tap Update to install automatically—your playlists
              and downloads stay safe.
            </p>
          </div>
        </div>

        {downloading ? (
          <div className="mt-5" aria-live="polite">
            <div className="flex items-center justify-between text-xs font-semibold text-muted">
              <span>{progress >= 100 ? 'Opening installer…' : 'Downloading update…'}</span>
              <span className="tabular-nums text-ink">{progress}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#252A40]">
              <div
                className="h-full rounded-full transition-[width] duration-200 ease-out"
                style={{
                  width: `${progress}%`,
                  backgroundImage: 'linear-gradient(90deg, #3B82F6 0%, #7C3AED 100%)',
                }}
              />
            </div>
          </div>
        ) : null}

        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => setAvailable(false)}
            className="inline-flex h-11 items-center justify-center rounded-full border border-[#252A40] px-5 text-sm font-bold text-muted transition-colors hover:bg-[#1A1E2E] hover:text-ink"
          >
            Later
          </button>
          <button
            type="button"
            onClick={startUpdate}
            disabled={downloading}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-extrabold text-white shadow-glow transition-transform duration-150 hover:scale-[1.02] active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 disabled:hover:scale-100"
            style={{ backgroundImage: 'linear-gradient(135deg, #3B82F6 0%, #7C3AED 100%)' }}
          >
            <DownloadIcon className="h-[18px] w-[18px]" />
            {downloading ? (progress >= 100 ? 'Opening…' : 'Downloading…') : 'Update'}
          </button>
        </div>
      </div>
    </div>
  );
}
