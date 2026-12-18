import assert from 'node:assert/strict';
import { test } from 'node:test';
import { continueRebase, MAX_REBASE_STEPS, ontoRef, strategy } from './sync-main.mjs';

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

/** A rebase that stops `stops` times before `git rebase --continue` finishes it. */
function fakeRebase(stops, { resolvable = true } = {}) {
  const calls = { resolve: 0, proceed: 0, warnings: [] };
  return {
    calls,
    resolve: () => {
      calls.resolve += 1;
      return Promise.resolve(resolvable);
    },
    proceed: () => {
      calls.proceed += 1;
      return calls.proceed > stops;
    },
    warn: (message) => calls.warnings.push(message),
  };
}

test('a rebase that stops on a few commits is stepped through, quietly', async () => {
  const rebase = fakeRebase(3);
  assert.equal(await continueRebase(rebase), true);
  assert.equal(rebase.calls.proceed, 4);
  assert.deepEqual(rebase.calls.warnings, []);
});

test('a conflict a person must resolve stops at once, without the step-limit message', async () => {
  const rebase = fakeRebase(5, { resolvable: false });
  assert.equal(await continueRebase(rebase), false);
  assert.equal(rebase.calls.proceed, 0);
  assert.deepEqual(rebase.calls.warnings, []);
});

test('at the step limit it gives up and says so, with the way out', async () => {
  const rebase = fakeRebase(Infinity);
  assert.equal(await continueRebase({ ...rebase, maxSteps: 4 }), false);
  assert.equal(rebase.calls.proceed, 4);
  assert.equal(rebase.calls.warnings.length, 1);
  assert.match(rebase.calls.warnings[0], /after 4 steps/);
  assert.match(rebase.calls.warnings[0], /git rebase --abort/);
  assert.equal(MAX_REBASE_STEPS, 200);
});
