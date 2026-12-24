/**
 * Reads a booklet's listings and statewide tables (the excerpts each hunt's Details show) for a hunt year the
 * database already holds, stores them (after a backup) and writes `seed/booklet-YYYY.json` (commit it beside
 * `hunts-YYYY.json`). Triage and the parsers only: no LLM, and no hunt row, id, mark or staff edit changes.
 *
 *   npm run extract-booklet -- "data/2025-2026 Hunting and Fishing Regulations.pdf" [--no-save]
 *
 * The PDF must be the one the year's hunts came from (same SHA-256 as its latest import or seed load);
 * a re-downloaded booklet may differ, and then the hunts need `verify-booklets` first. Prints coverage:
 * the year's hunts with and without an excerpt, links that matched no hunt, and the longest listings.
 * `--no-save` prints the same without storing or writing anything. Saving also draws the booklet's page
 * pictures for staff into the source archive (`services/booklet-pages.ts`), unless they are there already.
 */
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { BOOKLET_SEED_FORMAT, identityKey, type BookletSeed } from '../domain/booklet.js';
import { bookletSeedFiles } from '../infra/data/booklet-files.js';
import { createSourceArchive } from '../infra/data/source-archive.js';
import { pdfPageRenderer } from '../infra/pdf/page-pictures.js';
import { PdfSource } from '../infra/pdf/pdf-source.js';
import { createLogger } from '../lib/logger.js';
import { storeBooklet } from '../services/booklet.js';
import { drawBookletPages } from '../services/booklet-pages.js';
import { extractForImport } from '../services/import-booklet.js';

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { 'no-save': { type: 'boolean', default: false } },
  });
  const [path] = positionals;
  if (!path) throw new Error('Usage: npm run extract-booklet -- <booklet.pdf> [--no-save]');
  const save = !values['no-save'];

  const config = loadConfig();
  const logger = createLogger('warn');
  const bytes = new Uint8Array(await readFile(path));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const file = basename(path);
  const stores = await openStores(config, georgiaProfile, logger);
  try {
    const extraction = await extractForImport(
      await PdfSource.load(bytes),
      { profile: georgiaProfile, llm: null, stores, logger },
      {
        triageMode: config.triageMode,
        useLlm: false,
        pagesPerChunk: config.pagesPerChunk,
        concurrency: config.extractionConcurrency,
      },
    );
    const { result } = extraction;
    const season = result.seasonStartYear;
    console.log(`${String(season)}–${String(season + 1)} booklet: ${file}`);

    const runs = (await stores.hunts.listImports()).filter((r) => r.seasonStartYear === season);
    const held = runs.reduce<(typeof runs)[number] | null>((a, b) => (a === null || b.id > a.id ? b : a), null);
    if (!held) throw new Error(`The database holds no ${String(season)} hunts: import the booklet first`);
    if (held.fileSha256 !== sha256) {
      throw new Error(
        `This PDF is not the booklet the ${String(season)} hunts came from (${held.sourceFile}, ` +
          `sha256 ${held.fileSha256.slice(0, 12)}…, this file ${sha256.slice(0, 12)}…): run verify-booklets first`,
      );
    }

    // Coverage against the stored year: which hunts find their lines, which links find no hunt.
    const { booklet } = result;
    const stored = await stores.hunts.exportSeason(season);
    const linkKeys = new Set(booklet.links.map((l) => identityKey(l)));
    const storedKeys = new Set(stored.records.map((r) => identityKey(r)));
    const byType = new Map<string, { hunts: number; linked: number }>();
    for (const record of stored.records) {
      const row = byType.get(record.location_type) ?? { hunts: 0, linked: 0 };
      row.hunts++;
      if (linkKeys.has(identityKey(record))) row.linked++;
      byType.set(record.location_type, row);
    }
    console.log(`  ${String(booklet.excerpts.length)} excerpts, ${String(booklet.links.length)} links`);
    console.log('  Hunts with an excerpt, by location type (booklet and staff rows, by their current values):');
    for (const [type, row] of [...byType].sort((a, b) => a[0].localeCompare(b[0]))) {
      console.log(`    ${type}: ${String(row.linked)} of ${String(row.hunts)}`);
    }
    const orphans = booklet.links.filter((l) => !storedKeys.has(identityKey(l)));
    if (orphans.length > 0) {
      console.log(`  Links that match no stored hunt (${String(orphans.length)}; parser drift since the import?):`);
      for (const l of orphans.slice(0, 20)) {
        console.log(
          `    ${l.location_name} · ${l.animal} · ${l.weapon_type} · ${l.start_date ?? '—'}–${l.end_date ?? '—'}`,
        );
      }
    }
    const longest = booklet.excerpts
      .flatMap((e) => (e.body.kind === 'listing' ? [{ name: e.body.name, lines: e.body.lines.length, e }] : []))
      .sort((a, b) => b.lines - a.lines)
      .slice(0, 10);
    console.log('  Longest listings:');
    for (const l of longest) {
      console.log(`    ${l.name}: ${String(l.lines)} lines, pages ${String(l.e.page_from)}–${String(l.e.page_to)}`);
    }

    if (!save) {
      console.log('  --no-save: nothing stored or written');
      return;
    }
    const backup = await stores.backup(`before-extract-booklet-${String(season)}`);
    if (backup) console.log(`  Backed up the database to ${backup}`);
    const seed: BookletSeed = {
      format: BOOKLET_SEED_FORMAT,
      seasonStartYear: season,
      source: { file, sha256 },
      excerpts: [...booklet.excerpts],
      links: [...booklet.links],
    };
    const written = await bookletSeedFiles(config.seedDir).write(seed);
    // Stored with the file's hash, so start-up doesn't load the same excerpts again.
    const counts = await storeBooklet(stores, season, booklet, { file, sha256 }, await fileSha(written));
    console.log(
      `  Stored ${String(counts.excerpts)} excerpts and ${String(counts.links)} links in ${config.databaseUrl}`,
    );
    for (const row of await stores.booklet.coverage(season)) {
      console.log(
        `    ${row.locationType} (${row.origin}): ${String(row.linked)} of ${String(row.hunts)} with an excerpt`,
      );
    }
    console.log(`  Wrote ${written}`);
    // Staff's printed page pictures, kept in the source archive (skipped when this booklet's are stored).
    const pictures = await drawBookletPages(
      { stores, archive: createSourceArchive(config), renderer: pdfPageRenderer(), logger },
      season,
      bytes,
    );
    console.log(
      pictures.skipped
        ? '  Page pictures: already stored for this booklet'
        : `  Page pictures: ${String(pictures.drawn)} drawn into ${config.sourceBucket?.bucket ?? config.sourceArchiveDir}` +
            (pictures.failed.length > 0 ? `, pages ${pictures.failed.join(', ')} failed` : ''),
    );
  } finally {
    await stores.close();
  }
}

async function fileSha(path: string): Promise<string> {
  return createHash('sha256')
    .update(await readFile(path))
    .digest('hex');
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
