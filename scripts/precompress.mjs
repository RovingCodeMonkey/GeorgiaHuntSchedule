/**
 * Writes a Brotli (`.br`) and a gzip (`.gz`) copy beside each text file of the built site, so the API serves them
 * (`mountWeb`) instead of a proxy compressing them again for every visitor. Runs at the end of `npm run build`, which
 * empties `dist` first, so no old copy stays behind.
 *
 *   node scripts/precompress.mjs [folder]   (default: Web/dist)
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const TEXT_FILES = new Set(['.js', '.css', '.html', '.svg']);
/** Below this a copy saves nothing: the answer fits in one packet either way. */
const MIN_BYTES = 1024;

const toBrotli = promisify(brotliCompress);
const toGzip = promisify(gzip);

/** Compresses every text file under `folder`; returns the bytes of the files and of their copies. */
export async function precompress(folder) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile() && TEXT_FILES.has(extname(e.name)))
    .map((e) => join(e.parentPath, e.name));
  const sizes = await Promise.all(files.map(compressFile));
  const sum = (key) => sizes.reduce((total, s) => total + (s?.[key] ?? 0), 0);
  return { files: sizes.filter(Boolean).length, plain: sum('plain'), gzip: sum('gzip'), brotli: sum('brotli') };
}

async function compressFile(path) {
  const body = await readFile(path);
  if (body.length < MIN_BYTES) return null;
  const [br, gz] = await Promise.all([
    toBrotli(body, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: body.length } }),
    toGzip(body, { level: constants.Z_BEST_COMPRESSION }),
  ]);
  await Promise.all([writeFile(`${path}.br`, br), writeFile(`${path}.gz`, gz)]);
  return { plain: body.length, gzip: gz.length, brotli: br.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = resolve(process.argv[2] ?? join(import.meta.dirname, '..', 'Web', 'dist'));
  const { files, plain, gzip: gz, brotli } = await precompress(folder);
  const kB = (bytes) => `${String(Math.round(bytes / 1000))} kB`;
  console.log(`compressed ${String(files)} files: ${kB(plain)} to ${kB(gz)} gzip, ${kB(brotli)} Brotli`);
}
