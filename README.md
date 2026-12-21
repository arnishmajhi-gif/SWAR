# Midnight Villain Player

A high-fidelity, fully client-side rebuild of a desktop music-streaming web player in a moody midnight blue / violet theme ("Refined Midnight Villain"). Built with **React 19 + TypeScript + Vite 8 + Tailwind CSS v4**.

> Everything in this app is a local, original placeholder: fictional artists, albums, tracks and playlists, plus hand-drawn SVG/CSS cover art. There is no backend, no accounts and no real audio — "playback" is a simulated timer.

## Quick start

```bash
npm install
npm run dev        # Vite dev server on http://localhost:5173 (exposed on the local network)
npm run build      # type-check (tsc --noEmit) + production build into dist/
npm run preview    # serve the production build locally
npm run typecheck  # type-check only
```

### Static hosting

`vite.config.ts` uses `base: './'`, so everything in `dist/` is relative and can be dropped onto any static host or sub-folder (GitHub Pages, Netlify, S3, `npx serve dist`, …). No server-side runtime is required.

## What's inside

- **Desktop layout** — fixed left sidebar (Home, Search, Your Library, Create Playlist, pinned Liked Songs, playlist list) + main content with a sticky top bar (working Back / Forward history, instant search box, profile pill) + sticky Now Playing bar at the bottom.
- **Mobile layout** — the sidebar collapses into a bottom dock (Home, Search, Library, Create) with a compact mini-player above it, a full-screen Now Playing sheet, a queue panel, a library sheet and bottom-sheet modals.
- **Views** — Home (time-aware greeting, quick-access pills, "Made For You", "Trending Now", "Popular Artists" shelves), Search (live results across playlists, albums, artists and tracks with filter chips and mood tiles), playlist / album / artist detail views, and Liked Songs.
- **Playback (simulated)** — play / pause, next / previous, shuffle, repeat (off → all → one), seekable progress with timestamps, queue panel with jump-to-track, volume slider and mute. All driven by a timer; no audio is streamed.
- **Likes & playlists** — liking a track syncs it into Liked Songs; custom playlists can be created, named, described, and have catalog tracks added or removed. All persisted in `localStorage`.
- **Accessibility** — semantic landmarks, ARIA labels on icon-only controls, focus trapping and focus restore in modals/sheets, Escape closes overlays, visible focus rings, a skip-to-content link and `prefers-reduced-motion` support.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `/` | Focus the search box |
| `Escape` | Close the top-most overlay (queue, sheet, modal, popover) and return focus to its trigger |

## Local data

State is saved under the `localStorage` key `midnight-villain-player-v1`. Only two things are persisted: liked track IDs and custom playlists (with their name, description and track IDs). Everything else — navigation history, current track, queue, search — resets on reload. Clear the key (or site data) to get a clean slate.

## Project structure

```
app/
├─ index.html
├─ vite.config.ts
├─ src/
│  ├─ main.tsx            # entry: mounts <App/> inside <AppProvider/>
│  ├─ App.tsx             # shell, view switching, overlays, toast + live announcer
│  ├─ store.tsx           # catalog + all app state and actions (reducer + context)
│  ├─ types.ts            # shared TypeScript types
│  ├─ data/catalog.ts     # fictional artists, albums, tracks, playlists, palettes
│  ├─ index.css           # Tailwind v4 import, theme tokens, keyframes, utilities
│  ├─ views/              # HomeView, SearchView, PlaylistView (curated, Liked Songs, custom),
│  │                      # AlbumView, ArtistView
│  └─ components/         # Sidebar, TopBar, NowPlayingBar, TransportControls, QueuePanel,
│                         # TrackList, Shelf, DetailHero, MobileDock, MobilePlayerSheet,
│                         # Modals, cards, controls, CoverArt, icons
```

## Theme tokens

Defined in `src/index.css` under `@theme`:

| Token | Value | Use |
| --- | --- | --- |
| `night` | `#0B0D14` | App background |
| `panel` | `#121521` | Sidebar, cards, player |
| `hover` | `#1A1E2E` | Hover surfaces |
| `line` | `#252A40` | Borders / dividers |
| `accent` | `#3B82F6` | Primary buttons, progress fill |
| `accent-soft` | `#60A5FA` | Active / liked icons |
| `violet` | `#7C3AED` | Highlights, gradients |
| `ink` | `#F1F5F9` | Primary text |
| `muted` | `#94A3B8` | Secondary text |

Accent-filled buttons use dark text (`text-night`) for contrast. The UI font is **Plus Jakarta Sans Variable** (bundled locally via `@fontsource-variable/plus-jakarta-sans`, no network calls), with Helvetica / Arial fallbacks.

## Notes on the design

- The theme follows the requested midnight blue/violet palette rather than Spotify's green, so it intentionally does not look like the green logged-out landing page.
- The catalog is 100% original placeholder content (7 artists, 7 albums, 28 tracks, 6 curated playlists, 8 cover palettes, 11 SVG cover motifs).
- Playback, search, likes and playlists are real interactive features, but they run entirely in the browser against the local catalog.
