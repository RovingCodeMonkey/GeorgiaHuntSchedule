import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ontoRef, strategy } from './sync-main.mjs';

test('syncs with origin/main unless --onto names another branch', () => {
  assert.equal(ontoRef([]), 'origin/main');
  assert.equal(ontoRef(['--onto', 'origin/fix/x']), 'origin/fix/x');
  assert.throws(() => ontoRef(['--onto']), /--onto needs a branch/);
  assert.throws(() => ontoRef(['--onto', '--quiet']), /--onto needs a branch/);
});

test('a pushed branch merges main in; one never pushed rebases', () => {
  assert.equal(strategy({ pushed: true }), 'merge');
  assert.equal(strategy({ pushed: false }), 'rebase');
});
