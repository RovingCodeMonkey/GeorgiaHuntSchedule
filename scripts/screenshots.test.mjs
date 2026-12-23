// The design screenshots stay in step with the design brief (DESIGN.md and docs/design/screens): every picture in
// docs/design/screenshots is named there, every name there has its picture, and none is large. Git keeps every version of a
// committed picture for good, so an unused or oversized one costs every clone from then on.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIR = join(ROOT, 'docs', 'design', 'screenshots');
/** Phone and desktop captures of the map land near 1 MB; a bigger one is probably full-page by mistake. */
const MAX_SCREENSHOT_BYTES = 1.25 * 1024 * 1024;

const SCREENS = join(ROOT, 'docs', 'design', 'screens');
const design = [
  join(ROOT, 'DESIGN.md'),
  ...readdirSync(SCREENS)
    .filter((name) => name.endsWith('.md'))
    .map((name) => join(SCREENS, name)),
]
  .map((path) => readFileSync(path, 'utf8'))
  .join('\n');
const files = readdirSync(DIR).filter((name) => !name.startsWith('.'));

// Whole names, so map-desktop.png isn't counted as named by dark-map-desktop.png.
const named = new Set(design.match(/[a-z0-9]+(?:-[a-z0-9]+)*-(?:phone|desktop)\.png/g) ?? []);

test('every screenshot is named in the design brief', () => {
  const unnamed = files.filter((name) => !named.has(name));
  assert.deepEqual(unnamed, [], 'name each in its screen file in docs/design/screens, or delete it');
});

test('every screenshot the design brief names exists', () => {
  const missing = [...named].filter((name) => !files.includes(name));
  assert.deepEqual(missing, []);
});

test('DESIGN.md lists every screen file', () => {
  const index = readFileSync(join(ROOT, 'DESIGN.md'), 'utf8');
  const unlisted = readdirSync(SCREENS).filter((name) => !index.includes(`(docs/design/screens/${name})`));
  assert.deepEqual(unlisted, []);
});

test('screenshots are PNGs of a sensible size', () => {
  for (const name of files) {
    assert.match(name, /\.png$/, name);
    const bytes = statSync(join(DIR, name)).size;
    assert.ok(bytes <= MAX_SCREENSHOT_BYTES, `${name} is ${String(Math.round(bytes / 1024))} KB`);
  }
});
