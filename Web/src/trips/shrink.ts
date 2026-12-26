/**
 * Client-side photo shrinking before upload: redraws each image onto a clean canvas at up to 1600 px (full)
 * and 320 px (thumbnail) and encodes both as JPEG, stripping embedded metadata/GPS and normalizing orientation.
 * Refuses unsupported formats (such as HEIC on some Android browsers) with a sentence explaining how to fix it.
 */
import { MAX_PHOTO_BYTES, PHOTO_FULL_MAX_PX, PHOTO_THUMB_MAX_PX } from '@ga-hunts/api/photos';

export const HEIC_UNSUPPORTED_MESSAGE =
  'This browser can’t open HEIC photos. Change your camera format to Most Compatible (JPEG), or share the photo as JPEG and try again.';
export const UNREADABLE_PHOTO_MESSAGE =
  'This browser can’t open that photo. Try saving or sharing it as a JPEG and try again.';

export class UnsupportedPhotoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedPhotoError';
  }
}

export interface ShrunkPhoto {
  readonly full: Blob;
  readonly thumb: Blob;
  readonly width: number;
  readonly height: number;
}

/** Scales `(width, height)` down to fit inside `maxPx × maxPx`, preserving aspect ratio and never upscaling. */
export function fitWithin(
  width: number,
  height: number,
  maxPx: number,
): { readonly width: number; readonly height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxPx || longest <= 0) {
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  }
  const scale = maxPx / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function isHeicLike(file: Pick<Blob, 'type'> & { readonly name?: string }): boolean {
  const type = file.type.toLowerCase();
  if (type.includes('heic') || type.includes('heif')) return true;
  const name = (file.name ?? '').toLowerCase();
  return name.endsWith('.heic') || name.endsWith('.heif');
}

function drawAndEncode(source: CanvasImageSource, width: number, height: number, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Canvas is unavailable'));
      return;
    }
    ctx.drawImage(source, 0, 0, width, height);
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not encode JPEG'));
      },
      'image/jpeg',
      quality,
    );
  });
}

async function decodeImage(file: Blob): Promise<{
  readonly source: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  readonly close: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => {
        bitmap.close();
      },
    };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => {
        resolve(el);
      };
      el.onerror = () => {
        reject(new Error('Image load failed'));
      };
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => {
        URL.revokeObjectURL(url);
      },
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

export async function shrinkPhoto(file: Blob & { readonly name?: string }): Promise<ShrunkPhoto> {
  let decoded: Awaited<ReturnType<typeof decodeImage>>;
  try {
    decoded = await decodeImage(file);
  } catch {
    throw new UnsupportedPhotoError(isHeicLike(file) ? HEIC_UNSUPPORTED_MESSAGE : UNREADABLE_PHOTO_MESSAGE);
  }
  try {
    const fullSize = fitWithin(decoded.width, decoded.height, PHOTO_FULL_MAX_PX);
    const thumbSize = fitWithin(decoded.width, decoded.height, PHOTO_THUMB_MAX_PX);
    let full = await drawAndEncode(decoded.source, fullSize.width, fullSize.height, 0.82);
    if (full.size > MAX_PHOTO_BYTES * 0.9) {
      full = await drawAndEncode(decoded.source, fullSize.width, fullSize.height, 0.68);
    }
    const thumb = await drawAndEncode(decoded.source, thumbSize.width, thumbSize.height, 0.78);
    return { full, thumb, width: fullSize.width, height: fullSize.height };
  } finally {
    decoded.close();
  }
}
