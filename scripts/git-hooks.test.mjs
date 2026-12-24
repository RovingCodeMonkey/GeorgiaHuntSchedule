// The opt-in hooks in .githooks/, run by git itself in a throwaway repository in the temp folder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { facts } from './session-start.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const TEMP = mkdtempSync(join(tmpdir(), 'ga-hooks-'));
after(() => rmSync(TEMP, { recursive: true, force: true, maxRetries: 5 }));

const repo = join(TEMP, 'repo');
const git = (...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
const ok = (...args) => {
  const { status, stderr } = git(...args);
  assert.equal(status, 0, `git ${args.join(' ')}: ${stderr}`);
};
const refused = (why, ...args) => {
  const { status, stderr } = git(...args);
  assert.notEqual(status, 0, `git ${args.join(' ')} went through`);
  assert.match(stderr, why);
};
const commit = (name) => {
  writeFileSync(join(repo, name), name);
  ok('add', '--force', name);
  return ['commit', '--quiet', '-m', name];
};

test('commits on main, secrets, pushes to main and forced pushes are refused; ordinary work goes through', () => {
  spawnSync('git', ['init', '--quiet', '--bare', join(TEMP, 'origin.git')]);
  spawnSync('git', ['init', '--quiet', '-b', 'main', repo]);
  ok('config', 'user.name', 'Test');
  ok('config', 'user.email', 'test@example.com');
  ok('remote', 'add', 'origin', join(TEMP, 'origin.git'));
  ok(...commit('first.txt'));
  ok('config', 'core.hooksPath', join(ROOT, '.githooks'));

  refused(/never commit on main/, ...commit('second.txt'));
  refused(/never push to main/, 'push', 'origin', 'main');

  ok('switch', '--quiet', '-c', 'feat/x');
  ok('commit', '--quiet', '-m', 'second');
  ok('push', '--quiet', 'origin', 'feat/x');
  refused(/never push to main/, 'push', 'origin', 'HEAD:main');

  for (const secret of ['prod.tfvars', 'terraform.tfstate', 'ga-hunts-owner.pem', '.env.local']) {
    refused(/hold secrets/, ...commit(secret));
    ok('rm', '--quiet', '--cached', secret);
  }
  ok(...commit('.env.example'));
  ok('push', '--quiet', 'origin', 'feat/x');

  ok('commit', '--quiet', '--amend', '-m', 'rewritten');
  refused(/would replace commits/, 'push', '--force', 'origin', 'feat/x');
  ok('push', '--quiet', 'origin', '--delete', 'feat/x');
});

test('the hooks are marked as programs, which Linux and macOS need', () => {
  const { stdout } = spawnSync('git', ['ls-files', '-s', '.githooks'], { cwd: ROOT, encoding: 'utf8' });
  const modes = stdout
    .trim()
    .split('\n')
    .map((line) => line.split(' ')[0]);
  assert.deepEqual(modes, ['100755', '100755']);
});

test('a session starts with its branch and ports, and with what must come first', () => {
  const at = { dir: '/w', main: false, branch: 'feat/x', slot: 2, installed: true };
  assert.deepEqual(facts(at), ['Checkout: /w, branch feat/x, port slot 2. API :4020, Web :4021.']);
  assert.match(facts({ ...at, installed: false })[1], /npm ci/);
  assert.match(facts({ ...at, slot: null })[0], /none yet/);
  assert.match(facts({ ...at, main: true, branch: 'main', slot: 0 })[1], /Start a worktree/);
});
