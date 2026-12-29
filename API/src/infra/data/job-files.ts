/**
 * The files of staff's background jobs, in a folder of the server's own disk: the uploaded PDF while its job waits or runs,
 * and a finished import's rows until the job is deleted (`JOB_KEEP_DAYS`). Named by the job's number, never by the upload.
 */
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { AppConfig } from '../../config/env.js';
import { JOB_ROW_FORMATS, type JobRowFormat } from '../../domain/jobs.js';

export interface JobFiles {
  uploadPath(jobId: number): string;
  saveUpload(jobId: number, bytes: Uint8Array): Promise<void>;
  saveRows(jobId: number, format: JobRowFormat, bytes: Uint8Array): Promise<void>;
  /** Null when there is no such file (any more). */
  rows(jobId: number, format: JobRowFormat): Promise<Uint8Array<ArrayBuffer> | null>;
  deleteUpload(jobId: number): Promise<void>;
  /** The upload and the rows. */
  deleteAll(jobId: number): Promise<void>;
  /** The jobs that have any file here. */
  jobIds(): Promise<number[]>;
}

/** Beside the source archive, on the same disk (production: the data volume, not the container's own). */
export const jobFilesDir = (config: Pick<AppConfig, 'sourceArchiveDir'>): string =>
  join(config.sourceArchiveDir, '.jobs');

const NAME = /^job-(\d+)(\.pdf|-rows\.(xlsx|csv))$/;

export function folderJobFiles(dir: string): JobFiles {
  const root = resolve(dir);
  const uploadPath = (jobId: number): string => join(root, `job-${String(jobId)}.pdf`);
  const rowsPath = (jobId: number, format: JobRowFormat): string => join(root, `job-${String(jobId)}-rows.${format}`);
  const save = async (path: string, bytes: Uint8Array): Promise<void> => {
    await mkdir(root, { recursive: true });
    await writeFile(path, bytes);
  };
  return {
    uploadPath,
    saveUpload: (jobId, bytes) => save(uploadPath(jobId), bytes),
    saveRows: (jobId, format, bytes) => save(rowsPath(jobId, format), bytes),
    rows: (jobId, format) =>
      orMissing(
        readFile(rowsPath(jobId, format)).then((b) => new Uint8Array(b)),
        null,
      ),
    deleteUpload: (jobId) => rm(uploadPath(jobId), { force: true }),
    deleteAll: async (jobId) => {
      for (const path of [uploadPath(jobId), ...JOB_ROW_FORMATS.map((f) => rowsPath(jobId, f))]) {
        await rm(path, { force: true });
      }
    },
    jobIds: async () => {
      const names = await orMissing(readdir(root), []);
      return [...new Set(names.flatMap((name) => NAME.exec(name)?.[1] ?? []).map(Number))];
    },
  };
}

async function orMissing<T, M>(work: Promise<T>, missing: M): Promise<T | M> {
  try {
    return await work;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return missing;
    throw err;
  }
}
