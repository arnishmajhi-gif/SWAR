/** Small localStorage-backed UI preferences for collapsible sections. */

export const LISTENING_HISTORY_HIDDEN_KEY = 'midnight-listening-history-hidden';
export const RECENTLY_OPENED_HIDDEN_KEY = 'midnight-recently-opened-hidden';

export function readStoredFlag(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function writeStoredFlag(key: string, value: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value ? '1' : '0');
  } catch {
    /* storage can be unavailable — the toggle still works in memory */
  }
}
