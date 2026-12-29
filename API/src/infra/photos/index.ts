/**
 * Trip photo storage factory: S3 in production (`TRIP_PHOTOS_BUCKET`), else a local folder (`TRIP_PHOTOS_DIR`)
 * for development, tests, and e2e.
 */
import type { AppConfig } from '../../config/env.js';
import type { PhotoStore } from '../../domain/photos.js';
import { folderPhotoStore } from './folder-photo-store.js';
import { s3PhotoStore } from './s3-photo-store.js';

export function createPhotoStore(config: Pick<AppConfig, 'tripPhotosDir' | 'tripPhotosBucket'>): PhotoStore {
  return config.tripPhotosBucket ? s3PhotoStore(config.tripPhotosBucket) : folderPhotoStore(config.tripPhotosDir);
}

export { folderPhotoStore } from './folder-photo-store.js';
export { s3PhotoStore } from './s3-photo-store.js';
export {
  clearLeftUploads,
  sanitizeUploadToTempFile,
  uploadTempDir,
  type SanitizedTempFile,
} from './stream-sanitize.js';
