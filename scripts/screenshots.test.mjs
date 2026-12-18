// The design screenshots stay in step with DESIGN.md: every picture in docs/design/screenshots is
// named there, every name there has its picture, and none is large. Git keeps every version of a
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

const design = readFileSync(join(ROOT, 'DESIGN.md'), 'utf8');
const files = readdirSync(DIR).filter((name) => !name.startsWith('.'));

test('every screenshot is named in DESIGN.md', () => {
  const unnamed = files.filter((name) => !design.includes(name));
  assert.deepEqual(unnamed, [], 'name each in DESIGN.md, or delete it');
});

test('every screenshot DESIGN.md names exists', () => {
  const named = new Set(design.match(/[a-z0-9]+(?:-[a-z0-9]+)*-(?:phone|desktop)\.png/g) ?? []);
  const missing = [...named].filter((name) => !files.includes(name));
  assert.deepEqual(missing, []);
});

test('screenshots are PNGs of a sensible size', () => {
  for (const name of files) {
    assert.match(name, /\.png$/, name);
    const bytes = statSync(join(DIR, name)).size;
    assert.ok(bytes <= MAX_SCREENSHOT_BYTES, `${name} is ${String(Math.round(bytes / 1024))} KB`);
  }
});
