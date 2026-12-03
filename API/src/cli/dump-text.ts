/**
 * Dev tool: writes positioned text items for selected pages as JSON fixtures.
 *   npm run dump-text -- "path/to/booklet.pdf" 15,19,34 [--out=test/fixtures]
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { PageListSchema } from '../domain/api.js';
import { PdfSource } from '../infra/pdf/pdf-source.js';

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { out: { type: 'string', default: 'test/fixtures/pages' } },
  });
  const [path, pageList] = positionals;
  if (!path || !pageList) throw new Error('Usage: npm run dump-text -- <pdf> <pages e.g. 15,19,34-35> [--out=dir]');

  const wanted = new Set(PageListSchema.parse(pageList));
  const pdf = await PdfSource.load(new Uint8Array(await readFile(path)));
  const pages = (await pdf.pages()).filter((p) => wanted.has(p.page));

  await mkdir(values.out, { recursive: true });
  for (const page of pages) {
    const file = join(values.out, `page-${String(page.page).padStart(3, '0')}.json`);
    await writeFile(file, JSON.stringify(page) + '\n');
    console.log(`wrote ${file} (${page.items.length} items)`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
