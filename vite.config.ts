import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Google sign-in opens a popup on the project's `*.firebaseapp.com` host and
// relies on `window.closed` / `postMessage` to hand credentials back here.
// `same-origin` would sever that opener link, so dev + preview explicitly
// opt into `same-origin-allow-popups` instead.
const oauthHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
};

// base './' keeps the built site portable when served from any sub-path.
export default defineConfig({
  base: './',
  define: {
    __APP_BUILD_ID__: JSON.stringify(process.env.VITE_APP_BUILD_ID || 'dev'),
  },
  plugins: [react(), tailwindcss()],
  server: {
    headers: oauthHeaders,
  },
  preview: {
    headers: oauthHeaders,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
