/// <reference types="vite/client" />

/** GitHub commit SHA baked into this bundle by the APK workflow. */
declare const __APP_BUILD_ID__: string;

interface SwarUpdaterBridge {
  /** Downloads the latest release APK and opens Android's installer. */
  downloadAndInstall: (apkUrl: string) => void;
}

interface Window {
  SwarUpdater?: SwarUpdaterBridge;
}
