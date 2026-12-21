/**
 * Copy helpers that keep third-party catalog branding out of user-visible
 * labels/descriptions while leaving artwork URLs and internal ids untouched.
 */

const BRAND_REPLACEMENTS: [RegExp, string][] = [
  [/\bjio\s*saavn\s+playlists?\b/gi, 'Curated Playlist'],
  [/\bjio\s*saavn\s+albums?\b/gi, 'Album'],
  [/\bjio\s*saavn\s+artists?\b/gi, 'Artist'],
  [/\bsaavn\s+playlists?\b/gi, 'Curated Playlist'],
  [/\bsaavn\s+albums?\b/gi, 'Album'],
  [/\bjio\s*saavn\b/gi, 'Music'],
  [/\bsaavn\b/gi, 'Music'],
];

/** Replaces catalog branding inside free-form copy with native wording. */
export function scrubBrandText(value: string | undefined | null): string {
  if (!value) return '';
  let out = value;
  for (const [pattern, replacement] of BRAND_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s+/g, ' ').trim();
}

const BRAND_TAG_RE = /jio\s*saavn|saavn/i;

export function isBrandTag(tag: string): boolean {
  return BRAND_TAG_RE.test(tag);
}

/** Drops branded tags (and duplicates) from a tag list. */
export function scrubBrandTags(tags: string[] | undefined | null): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim();
    if (!tag || isBrandTag(tag)) continue;
    if (!out.includes(tag)) out.push(tag);
  }
  return out;
}

/** Never let a bare source brand stand in as a creator/artist display name. */
export function scrubBrandName(value: string | undefined | null): string {
  const text = (value ?? '').trim();
  if (!text) return '';
  return /^(jio\s*saavn|saavn)$/i.test(text) ? 'Various Artists' : text;
}
