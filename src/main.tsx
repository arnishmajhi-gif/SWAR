import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

// Android APK: solid obsidian-navy system bars with crisp white icons.
// The native theme/MainActivity fallback covers cold start; this keeps the
// WebView-aligned state consistent after load. Best-effort only — never block
// app startup if the native plugin is unavailable.
if (Capacitor.isNativePlatform()) {
  void (async () => {
    try {
      await StatusBar.setOverlaysWebView({ overlay: false });
      await StatusBar.setStyle({ style: Style.Dark });
      await StatusBar.setBackgroundColor({ color: '#0B0D14' });
    } catch {
      /* status bar polish is optional */
    }
  })();
}

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root was not found');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
