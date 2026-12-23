import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { precompress } from './precompress.mjs';

test('writes both copies beside each text file, in folders too, and none for small or binary files', async () => {
  const dist = mkdtempSync(join(tmpdir(), 'precompress-'));
  try {
    const script = 'console.log("hunts");\n'.repeat(200);
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'assets', 'app.js'), script);
    writeFileSync(join(dist, 'index.html'), '<!doctype html>');
    writeFileSync(join(dist, 'icon.png'), Buffer.alloc(5000));

    const result = await precompress(dist);
    assert.equal(result.files, 1);
    assert.ok(result.brotli < result.plain && result.gzip < result.plain);
    assert.deepEqual(readdirSync(join(dist, 'assets')).sort(), ['app.js', 'app.js.br', 'app.js.gz']);
    assert.equal(brotliDecompressSync(readFileSync(join(dist, 'assets', 'app.js.br'))).toString(), script);
    assert.equal(gunzipSync(readFileSync(join(dist, 'assets', 'app.js.gz'))).toString(), script);
    assert.deepEqual(readdirSync(dist).sort(), ['assets', 'icon.png', 'index.html']);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
