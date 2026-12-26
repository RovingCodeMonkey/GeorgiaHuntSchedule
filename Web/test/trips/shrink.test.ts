import { describe, expect, it } from 'vitest';
import { fitWithin, HEIC_UNSUPPORTED_MESSAGE, isHeicLike } from '../../src/trips/shrink';

describe('shrink helpers', () => {
  it('scales wide images down preserving aspect ratio', () => {
    expect(fitWithin(4000, 2000, 1600)).toEqual({ width: 1600, height: 800 });
    expect(fitWithin(4000, 2000, 320)).toEqual({ width: 320, height: 160 });
  });

  it('scales tall images down preserving aspect ratio', () => {
    expect(fitWithin(2000, 4000, 1600)).toEqual({ width: 800, height: 1600 });
    expect(fitWithin(2000, 4000, 320)).toEqual({ width: 160, height: 320 });
  });

  it('never upscales small images', () => {
    expect(fitWithin(640, 480, 1600)).toEqual({ width: 640, height: 480 });
    expect(fitWithin(200, 100, 320)).toEqual({ width: 200, height: 100 });
  });

  it('detects HEIC/HEIF by mime type or file extension', () => {
    expect(isHeicLike({ type: 'image/heic', name: 'IMG_1234.bin' })).toBe(true);
    expect(isHeicLike({ type: 'image/heif', name: 'photo.jpg' })).toBe(true);
    expect(isHeicLike({ type: '', name: 'IMG_1234.HEIC' })).toBe(true);
    expect(isHeicLike({ type: 'image/jpeg', name: 'IMG_1234.jpg' })).toBe(false);
    expect(HEIC_UNSUPPORTED_MESSAGE).toMatch(/HEIC/i);
    expect(HEIC_UNSUPPORTED_MESSAGE).toMatch(/JPEG/i);
  });
});
