/**
 * Fails when a first visit has to download more than the budget: the scripts and styles that the built `index.html`
 * names, gzipped. The page shows nothing of the app until these have arrived, so on weak signal every kilobyte counts.
 * CI runs it after the build (`.github/workflows/check.yml`).
 *
 *   node scripts/bundle-budget.mjs [folder]   (default: Web/dist; build first)
 *
 * Over budget? Load the new code with the page that needs it (`lazy`, `lazyRouteComponent`, or a Mantine style imported
 * by that page). Raise a budget only when every visitor needs the code at once, and say why in the pull request.
 */
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

/** Gzipped kB (1 kB = 1000 bytes) of a first visit. */
export const BUDGET = { js: 317, css: 24 };

/** The files `index.html` makes the browser fetch before the app runs: its scripts, their preloads, its styles. */
export function firstLoadFiles(html) {
  const files = { js: new Set(), css: new Set() };
  for (const [tag, name] of html.matchAll(/<(script|link)\b[^>]*>/gi)) {
    const attribute = (key) => new RegExp(`\\s${key}\\s*=\\s*["']([^"']+)["']`, 'i').exec(tag)?.[1];
    const rel = attribute('rel')?.toLowerCase();
    if (name.toLowerCase() === 'script') files.js.add(attribute('src'));
    else if (rel === 'modulepreload') files.js.add(attribute('href'));
    else if (rel === 'stylesheet') files.css.add(attribute('href'));
  }
  // An inline script has no file.
  const local = (set) => [...set].filter((path) => path !== undefined);
  return { js: local(files.js), css: local(files.css) };
}

/** Reads and gzips each first-load file of a build. */
export async function measure(folder) {
  const { js, css } = firstLoadFiles(await readFile(join(folder, 'index.html'), 'utf8'));
  const sizes = (paths) =>
    Promise.all(
      paths.map(async (path) => {
        const body = await readFile(join(folder, path));
        return { path, raw: body.length, gzip: gzipSync(body, { level: 9 }).length };
      }),
    );
  return { js: await sizes(js), css: await sizes(css) };
}

/** What is over budget, in words; empty when the build fits. */
export function overBudget(measured, budget = BUDGET) {
  return Object.entries(budget).flatMap(([kind, limit]) => {
    const files = measured[kind];
    // A page without scripts means the build changed shape, not that it became free.
    if (files.length === 0) return [`no ${kind} files found in index.html`];
    const total = files.reduce((sum, file) => sum + file.gzip, 0) / 1000;
    return total > limit ? [`${kind}: ${total.toFixed(1)} kB is over the budget of ${String(limit)} kB`] : [];
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = resolve(process.argv[2] ?? join(import.meta.dirname, '..', 'Web', 'dist'));
  const measured = await measure(folder);
  const kB = (bytes) => (bytes / 1000).toFixed(1).padStart(7);
  for (const [kind, files] of Object.entries(measured)) {
    const total = (key) => files.reduce((sum, file) => sum + file[key], 0);
    for (const file of [...files].sort((a, b) => b.gzip - a.gzip)) console.log(`${kB(file.gzip)} kB  ${file.path}`);
    console.log(
      `${kB(total('gzip'))} kB  all ${kind}, gzipped (${kB(total('raw')).trim()} kB raw; budget ${String(BUDGET[kind])} kB)\n`,
    );
  }
  const problems = overBudget(measured);
  for (const problem of problems) console.error(`First load ${problem}`);
  if (problems.length > 0) process.exitCode = 1;
}
