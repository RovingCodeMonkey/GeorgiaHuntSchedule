import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { firstLoadFiles, measure, overBudget } from './bundle-budget.mjs';

const PAGE = `<!doctype html>
<html><head>
  <link rel="icon" href="/favicon.svg" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <script>document.documentElement.dataset.ready = 'yes';</script>
  <script type="module" crossorigin src="/assets/index-a.js"></script>
  <link rel="modulepreload" crossorigin href="/assets/react-b.js">
  <link rel="modulepreload" crossorigin href="/assets/react-b.js">
  <link rel="stylesheet" crossorigin href="/assets/index-c.css">
</head><body><div id="root"></div></body></html>`;

test('counts the scripts, their preloads and the styles, each once', () => {
  assert.deepEqual(firstLoadFiles(PAGE), {
    js: ['/assets/index-a.js', '/assets/react-b.js'],
    css: ['/assets/index-c.css'],
  });
});

test('measures a build gzipped, and leaves out files the page does not name', async () => {
  const dist = mkdtempSync(join(tmpdir(), 'bundle-budget-'));
  try {
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), PAGE);
    writeFileSync(join(dist, 'assets', 'index-a.js'), 'console.log("hunts");\n'.repeat(500));
    writeFileSync(join(dist, 'assets', 'react-b.js'), 'export {};\n');
    writeFileSync(join(dist, 'assets', 'index-c.css'), 'body { margin: 0 }\n');
    writeFileSync(join(dist, 'assets', 'admin-d.js'), 'export {};\n');

    const { js, css } = await measure(dist);
    assert.deepEqual(
      js.map((f) => f.path),
      ['/assets/index-a.js', '/assets/react-b.js'],
    );
    assert.equal(js[0].raw, 11_000);
    assert.ok(js[0].gzip < js[0].raw);
    assert.equal(css.length, 1);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('says what is over budget, and refuses a page without files', () => {
  const file = (gzip) => ({ path: '/x', raw: gzip, gzip });
  const budget = { js: 100, css: 20 };
  assert.deepEqual(overBudget({ js: [file(60_000), file(40_000)], css: [file(20_000)] }, budget), []);
  assert.deepEqual(overBudget({ js: [file(60_000), file(40_100)], css: [] }, budget), [
    'js: 100.1 kB is over the budget of 100 kB',
    'no css files found in index.html',
  ]);
});
