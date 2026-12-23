import { parentPort } from 'node:worker_threads';
import type { HuntExportJob } from '../../domain/hunt-export.js';
import { buildHuntExport } from '../../services/hunt-export.js';

/** The worker's answer to one job: the pool sends the next only after it. */
export type ExportWorkerReply =
  { readonly file: Uint8Array<ArrayBuffer>; readonly error?: undefined } | { readonly error: unknown };

const port = parentPort;
if (!port) throw new Error('export-worker.ts runs only as a worker thread');

port.on('message', (job: HuntExportJob) => {
  buildHuntExport(job).then(
    (file) => {
      port.postMessage({ file } satisfies ExportWorkerReply, [file.buffer]);
    },
    (error: unknown) => {
      port.postMessage({ error } satisfies ExportWorkerReply);
    },
  );
});
