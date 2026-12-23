import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { loadTest, nextAction, percentile, randomFrom } from './load-test.mjs';

test('the same seed asks for the same things, and --near 0 never sends a location', () => {
  const actions = (seed, near) => {
    const random = randomFrom(seed);
    return Array.from({ length: 200 }, () => nextAction(random, { near }));
  };
  assert.deepEqual(actions(1, 0.5), actions(1, 0.5));
  assert.notDeepEqual(actions(1, 0.5), actions(2, 0.5));
  assert.ok(JSON.stringify(actions(1, 1)).includes('"lat"'));
  assert.ok(!JSON.stringify(actions(1, 0)).includes('"lat"'));
});

test('percentile takes the value at that share of the list', () => {
  const list = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(list, 0.5), 51);
  assert.equal(percentile(list, 0.95), 96);
  assert.equal(percentile([], 0.5), 0);
});

test('counts every answer, also the refused ones, and asks for the files the page names', async () => {
  const asked = new Set();
  const server = createServer((req, res) => {
    asked.add(req.url);
    res.statusCode = req.url === '/api/hunts/search' ? 429 : 200;
    res.end('<script src="/assets/app.js"></script>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${String(server.address().port)}`;
    const { requests, statuses } = await loadTest({ url, seconds: 0.3, users: 2, near: 0.5, seed: 1 });
    assert.ok(requests > 0);
    assert.equal(
      [...statuses.values()].reduce((a, b) => a + b, 0),
      requests,
    );
    assert.ok(statuses.get(429) > 0);
    assert.ok(asked.has('/assets/app.js'));
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
