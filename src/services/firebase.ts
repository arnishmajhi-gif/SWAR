import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { getApp, getApps, initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth, signOut } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

/**
 * Firebase project for SWAR accounts, cloud library sync and the private beta
 * user cap.
 *
 * On live HTTPS web domains, `authDomain` follows the page hostname so OAuth
 * popups/redirects go through the same origin and Vercel's `/__/auth/*`
 * rewrite can proxy them to the Firebase auth handler. Localhost and the
 * Android Capacitor WebView keep using `firebaseapp.com`.
 */
function resolveAuthDomain(): string {
  if (typeof window === 'undefined') return 'firebaseapp.com';

  const { protocol, hostname } = window.location;
  const capacitor = (
    window as Window & {
      Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
    }
  ).Capacitor;
  const isCapacitor =
    capacitor?.isNativePlatform?.() === true ||
    capacitor?.getPlatform?.() === 'android' ||
    protocol === 'capacitor:' ||
    protocol === 'ionic:';
  const isLocalhost =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname === '::1';
  const isLiveHttpsWeb = protocol === 'https:' && !isLocalhost && !isCapacitor;

  return isLiveHttpsWeb ? hostname : 'firebaseapp.com';
}

const firebaseConfig = {
  apiKey: "AIzaSyDFTXZQZKrVB1GM9UxNvfiEitLrV7e71x8",
  authDomain: resolveAuthDomain(),
  projectId: "midnight-music-35760",
  storageBucket: "midnight-music-35760.firebasestorage.app",
  messagingSenderId: "260680404933",
  appId: "1:260680404933:web:7741c1295ec9da459245ac"
};

// Reuse an existing app instance across Vite HMR updates / StrictMode mounts.
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);

export const googleProvider = new GoogleAuthProvider();
// Always let the listener pick which Google account to use.
googleProvider.setCustomParameters({ prompt: 'select_account' });

/**
 * Signs out of Firebase JS Auth. On native Android it also clears the Google
 * Credential Manager state (`@capacitor-firebase/authentication`), so the next
 * 1-tap Google sign-in starts from a clean account picker.
 */
export async function signOutFirebase(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await FirebaseAuthentication.signOut();
    } catch {
      /* native credential cleanup is best-effort — never block JS sign-out */
    }
  }
  await signOut(auth);
}
