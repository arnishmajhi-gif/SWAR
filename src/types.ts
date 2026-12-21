export type ArtKind =
  | 'eclipse'
  | 'monolith'
  | 'waves'
  | 'rings'
  | 'grid'
  | 'prism'
  | 'aurora'
  | 'skyline'
  | 'orbit'
  | 'bloom'
  | 'liked';

export interface Art {
  kind: ArtKind;
  /** Index into the local midnight palette list (0-7). */
  palette: number;
  /** Optional real cover/photo URL. Local SVG art is used as the fallback. */
  src?: string;
}

/** Where a playable track originally comes from. */
export type SourceKind = 'jiosaavn' | 'youtube' | 'audius' | 'archive' | 'local';

/** One playable audio URL for a track (quality / mirror variants stack in order). */
export interface StreamSource {
  url: string;
  /** Short label such as "320kbps" or "m4a · 160k". */
  quality?: string;
}

export interface Track {
  id: string;
  title: string;
  artistId: string;
  artist: string;
  albumId: string;
  album: string;
  /** Seconds */
  duration: number;
  trackNo: number;
  tags: string[];
  /** Origin source + source-native id (video id, Audius id, IA file, …). */
  source?: SourceKind;
  sourceId?: string;
  /** Real cover art URL (500x500 where available). */
  artwork?: string;
  /** Ordered stream candidates — first playable URL wins. */
  streams?: StreamSource[];
  /** Original page URL when the source provides one. */
  sourceUrl?: string;
  language?: string;
  year?: string;
  /** Play count / popularity score used for "trending" sorting. */
  popularity?: number;
  /** Extra artist ids when a track credits multiple performers. */
  artistIds?: string[];
}

export interface Artist {
  id: string;
  name: string;
  art: Art;
  bio: string;
  listeners: string;
  tags: string[];
  source?: SourceKind;
  sourceId?: string;
  sourceUrl?: string;
}

export interface Album {
  id: string;
  title: string;
  artistId: string;
  artist: string;
  year: number;
  art: Art;
  description: string;
  tags: string[];
  source?: SourceKind;
  sourceId?: string;
  sourceUrl?: string;
  /** True once tracks have been attached (registry can check getAlbumTrackIds too). */
  loaded?: boolean;
}

export interface Playlist {
  id: string;
  title: string;
  description: string;
  art: Art;
  trackIds: string[];
  tags: string[];
  creator: string;
  source?: SourceKind;
  sourceId?: string;
  sourceUrl?: string;
  /** The themed shelf/query this playlist was fetched for on Home. */
  category?: string;
  /** True once the full track list has been fetched from the playlist endpoint. */
  loaded?: boolean;
  /** Marks an auto-curated Swar Mix generated from the listener's taste. */
  swarMix?: boolean;
  /** Short editorial subtitle for curated collections. */
  subtitle?: string;
}

export interface CustomPlaylist {
  id: string;
  title: string;
  description: string;
  art: Art;
  trackIds: string[];
  createdAt: number;
  /** Optional user-uploaded cover, stored as a compressed JPEG data URL. */
  customCover?: string;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type DiscoveryLanguage = 'auto' | 'bengali' | 'hindi' | 'punjabi' | 'english';
export type StreamingQuality = 'automatic' | 'high' | 'normal';

export interface AppSettings {
  discoveryLanguage: DiscoveryLanguage;
  streamingQuality: StreamingQuality;
  normalizeVolume: boolean;
  compactLibrary: boolean;
  showQueueOnPlay: boolean;
  keyboardShortcuts: boolean;
  trackListeningActivity: boolean;
  showCreatedPlaylists: boolean;
  /** Ambient album-coloured glow on the Now Playing surfaces. */
  swarAtmosphere: boolean;
  /** Keeps the colour tint but disables animated atmosphere motion. */
  batteryFriendlyAtmosphere: boolean;
}

export interface UserProfileInfo {
  /** Optional display-name override; falls back to the Google name. */
  displayName?: string;
  bio?: string;
  /** Custom avatar stored as a compressed image data URL. */
  avatar?: string;
}

export interface DeletedPlaylist extends CustomPlaylist {
  deletedAt: number;
}

export interface PlaylistActivityTrack {
  id: string;
  title: string;
  artist: string;
  artwork?: string;
  at: number;
}

/** A library event shown alongside listening history in Recents. */
export interface PlaylistActivityEntry {
  id: string;
  playlistId: string;
  title: string;
  kind: 'created' | 'imported' | 'tracks-added' | 'restored';
  at: number;
  addedCount: number;
  art: Art;
  customCover?: string;
  tracks: PlaylistActivityTrack[];
}

export type View =
  | { type: 'home' }
  | { type: 'search' }
  | { type: 'playlist'; id: string }
  | { type: 'album'; id: string }
  | { type: 'artist'; id: string }
  | { type: 'author'; name: string }
  | { type: 'profile' }
  | { type: 'account' }
  | { type: 'recents' }
  | { type: 'offline' }
  | { type: 'settings' };

export type SearchFilter = 'all' | 'tracks' | 'playlists' | 'albums' | 'artists';

/** Source tabs available on the Search screen. */
export type SearchSource = 'all' | 'youtube' | 'audius' | 'audiobooks' | 'local';
