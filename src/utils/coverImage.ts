/**
 * Cover image intake for playlists.
 *
 * Local PNG / JPG / WEBP files are center-cropped to a square, resized to at
 * most 400×400 and encoded as a lightweight JPEG data URL so the custom cover
 * stays small enough to live in localStorage and a single Firestore document.
 */

export const COVER_IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp';
export const COVER_IMAGE_MAX_SIZE = 400;
const COVER_DATA_URL_SOFT_LIMIT = 220_000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result) resolve(reader.result);
      else reject(new Error('Could not read that image — try another file.'));
    };
    reader.onerror = () => reject(new Error('Could not read that image — try another file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('That image could not be opened — try a PNG, JPG or WEBP.'));
    image.src = src;
  });
}

export function isSupportedCoverFile(file: File): boolean {
  const type = file.type.toLowerCase();
  return (
    type === 'image/png' ||
    type === 'image/jpeg' ||
    type === 'image/webp' ||
    /\.(png|jpe?g|webp)$/i.test(file.name)
  );
}

export async function processPlaylistCover(
  file: File,
  maxSize = COVER_IMAGE_MAX_SIZE,
): Promise<string> {
  if (!isSupportedCoverFile(file)) {
    throw new Error('Choose a PNG, JPG or WEBP image for the cover.');
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('That image is too large — pick one under 25 MB.');
  }

  const sourceUrl = await readFileAsDataUrl(file);
  const image = await loadImage(sourceUrl);
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  if (!naturalWidth || !naturalHeight) {
    throw new Error('That image could not be opened — try a PNG, JPG or WEBP.');
  }

  // Center-crop to a square, then cap the longest side at 400px.
  const side = Math.min(naturalWidth, naturalHeight);
  const sourceX = (naturalWidth - side) / 2;
  const sourceY = (naturalHeight - side) / 2;
  const target = Math.max(1, Math.min(maxSize, side));

  const canvas = document.createElement('canvas');
  canvas.width = target;
  canvas.height = target;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser could not process that image.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // Flatten transparent pixels onto the midnight background before JPEG encoding.
  ctx.fillStyle = '#0B0D14';
  ctx.fillRect(0, 0, target, target);
  ctx.drawImage(image, sourceX, sourceY, side, side, 0, 0, target, target);

  let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  if (dataUrl.length > COVER_DATA_URL_SOFT_LIMIT) dataUrl = canvas.toDataURL('image/jpeg', 0.7);
  if (dataUrl.length > COVER_DATA_URL_SOFT_LIMIT) dataUrl = canvas.toDataURL('image/jpeg', 0.58);
  return dataUrl;
}
