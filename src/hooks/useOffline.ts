import { useEffect, useState } from 'react';
import {
  getAllOfflineItems,
  isTrackDownloaded,
  subscribeOfflineChanges,
} from '../services/offlineStorage';

/** Live count of downloaded tracks/chapters on this device. */
export function useOfflineCount(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void getAllOfflineItems().then((items) => {
        if (alive) setCount(items.length);
      });
    };
    refresh();
    const unsubscribe = subscribeOfflineChanges(refresh);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);
  return count;
}

/** Live downloaded state for one track/chapter. */
export function useIsTrackDownloaded(trackId: string): boolean {
  const [downloaded, setDownloaded] = useState(false);
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void isTrackDownloaded(trackId).then((value) => {
        if (alive) setDownloaded(value);
      });
    };
    refresh();
    const unsubscribe = subscribeOfflineChanges(refresh);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [trackId]);
  return downloaded;
}

/** Tracks `navigator.onLine` so views can react to connectivity changes. */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    setOnline(navigator.onLine);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);
  return online;
}
