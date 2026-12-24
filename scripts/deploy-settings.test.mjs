// The names of the server's settings, which live in several files (deploy/). workflows.test.mjs checks deploy.yml.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const compose = read('deploy/compose.yaml');

test('compose.yaml and .env.example name the same settings', () => {
  const used = new Set([...compose.matchAll(/(?<!\$)\$\{([A-Z_]+)/g)].map((m) => m[1]));
  // Only the practice deploy sets it (deploy/test/stack.sh).
  used.delete('IMAGE_REPO');
  const named = [...read('deploy/.env.example').matchAll(/^([A-Z_]+)=/gm)].map((m) => m[1]);
  assert.deepEqual([...used].sort(), named.sort());
});

test('the app knows every setting compose.yaml gives it', () => {
  const app = /\n {2}app:\n([\s\S]*?)\n {2}\w+:\n/.exec(compose)?.[1] ?? '';
  const given = [.../\n {4}environment:\n((?: {6}.*\n)+)/.exec(app)[1].matchAll(/^ {6}([A-Z_]+):/gm)].map((m) => m[1]);
  assert.ok(given.length > 10);
  const known = new Set([...read('API/src/config/env.ts').matchAll(/^ {2}([A-Z_]+):/gm)].map((m) => m[1]));
  assert.deepEqual(
    // Node reads that one itself.
    given.filter((name) => name !== 'NODE_OPTIONS' && !known.has(name)),
    [],
  );
});

test('every service that keeps running has a memory limit, and together they leave the 2 GB server some', () => {
  const limits = Object.fromEntries(
    ['app', 'litestream', 'caddy', 'stats'].map((name) => {
      const service = new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  \\w[\\w-]*:\\n|\\n\\w)`).exec(compose)?.[1] ?? '';
      return [name, Number(/^ {4}mem_limit: (\d+)m$/m.exec(service)?.[1])];
    }),
  );
  const total = Object.values(limits).reduce((sum, mb) => sum + mb, 0);
  assert.ok(total > 0 && total <= 1750, JSON.stringify(limits));
});
