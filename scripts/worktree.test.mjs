// Worktrees are made and removed for real, in throwaway repositories in the temp folder.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { checkoutOf, parseWorktrees, readSlots, worktreesOf } from './ports.mjs';
import { create, describeLock, findWorktree, includedFiles, parseArgs, reasonsToKeep, remove } from './worktree.mjs';

const TEMP = realpathSync.native(mkdtempSync(join(tmpdir(), 'ga-worktree-')));
after(() => rmSync(TEMP, { recursive: true, force: true, maxRetries: 5 }));

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const NOBODY = { commandLines: new Map(), here: TEMP };

let made = 0;
/** A main checkout with a remote, an ignored file to copy, and one worktree made by `create`. */
function setUp() {
  made += 1;
  const origin = join(TEMP, `origin-${String(made)}.git`);
  const main = join(TEMP, `main-${String(made)}`);
  git(TEMP, 'init', '--quiet', '--bare', '-b', 'main', origin);
  git(TEMP, 'init', '--quiet', '-b', 'main', main);
  git(main, 'config', 'user.name', 'Test');
  git(main, 'config', 'user.email', 'test@example.com');
  git(main, 'config', 'core.autocrlf', 'false');
  writeFileSync(join(main, '.gitignore'), 'local.txt\nnotes.txt\nnode_modules/\n/.worktrees/\n');
  writeFileSync(join(main, '.worktreeinclude'), '# copied\nlocal.txt\nmissing.txt\n');
  writeFileSync(join(main, 'local.txt'), 'private');
  git(main, 'add', '.gitignore', '.worktreeinclude');
  git(main, 'commit', '--quiet', '-m', 'first');
  git(main, 'remote', 'add', 'origin', origin);
  git(main, 'push', '--quiet', 'origin', 'main');
  git(main, 'fetch', '--quiet', 'origin');
  const here = checkoutOf(main);
  const dir = create(here, parseArgs(['fix/thing']), { install: false });
  return { main, here, dir, worktree: () => findWorktree(worktreesOf(here), 'thing') };
}

test('arguments: a name with its type, an optional base, --list and --remove', () => {
  assert.deepEqual(parseArgs(['fix/zone-popup']), {
    action: 'create',
    folder: 'zone-popup',
    branch: 'fix/zone-popup',
    base: 'origin/main',
  });
  assert.equal(parseArgs(['zone-popup', 'origin/feat/x']).branch, 'worktree-zone-popup');
  assert.equal(parseArgs(['zone-popup', 'origin/feat/x']).base, 'origin/feat/x');
  assert.deepEqual(parseArgs(['--remove', 'x']), { action: 'remove', name: 'x' });
  assert.deepEqual(parseArgs(['--list']), { action: 'list' });
  for (const wrong of [[], ['--remove'], ['--force', 'x'], ['--remove', 'x', '--force'], ['../x'], ['x', '--detach']]) {
    assert.throws(() => parseArgs(wrong), undefined, wrong.join(' '));
  }
});

test('.worktreeinclude: plain paths only, a pattern is an error', () => {
  assert.deepEqual(includedFiles('# why\n\nAPI/.env\r\n/x.txt\n'), ['API/.env', 'x.txt']);
  for (const odd of ['*.env', '!x', 'dir/', '../x']) assert.throws(() => includedFiles(odd), /plain paths/, odd);
});

test('git worktree list: folders, branches and locks', () => {
  const text =
    'worktree /r\nHEAD 1\nbranch refs/heads/main\n\nworktree /r/w\nHEAD 2\ndetached\nlocked by me (pid 7)\n\nworktree /r/v\nHEAD 3\nlocked\n';
  assert.deepEqual(
    parseWorktrees(text).map(({ branch, locked }) => ({ branch, locked })),
    [
      { branch: 'main', locked: null },
      { branch: null, locked: 'by me (pid 7)' },
      { branch: null, locked: '' },
    ],
  );
});

test('a new worktree has its branch, its copied files and a port slot', () => {
  const { main, here, dir } = setUp();
  assert.equal(dir, join(main, '.worktrees', 'thing'));
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'fix/thing');
  assert.equal(readFileSync(join(dir, 'local.txt'), 'utf8'), 'private');
  assert.deepEqual(Object.values(readSlots(here)), [1]);
  assert.equal(git(main, 'status', '--porcelain'), '');
  assert.throws(() => create(here, parseArgs(['feat/thing']), { install: false }), /exists already/);
});

test('a finished worktree is removed with its branch, and what npm linked to stays', () => {
  const { main, here, dir } = setUp();
  const linked = join(dir, '..', 'linked');
  mkdirSync(linked);
  writeFileSync(join(linked, 'keep.txt'), 'x');
  mkdirSync(join(dir, 'node_modules', '@ga-hunts'), { recursive: true });
  symlinkSync(linked, join(dir, 'node_modules', '@ga-hunts', 'api'), 'junction');
  // Deeper than the 260 characters Windows allows a path by default.
  mkdirSync(join(dir, 'node_modules', ...Array(6).fill('a'.repeat(50))), { recursive: true });
  remove(here, 'thing', NOBODY);
  assert.equal(existsSync(dir), false);
  assert.equal(git(main, 'branch', '--list', 'fix/thing'), '');
  assert.equal(readFileSync(join(linked, 'keep.txt'), 'utf8'), 'x');
});

/** Tries to remove the worktree: it must refuse for this reason, and leave everything as it was. */
function keeps({ here, dir }, reason, options = NOBODY) {
  assert.throws(() => remove(here, 'thing', options), reason);
  assert.equal(readFileSync(join(dir, 'local.txt'), 'utf8').length > 0, true);
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'fix/thing');
}

test('a worktree with work in it is kept', () => {
  const at = setUp();
  writeFileSync(join(at.dir, 'new.txt'), 'x');
  keeps(at, /uncommitted or untracked/);
  git(at.dir, 'add', 'new.txt');
  keeps(at, /uncommitted or untracked/);
  git(at.dir, 'commit', '--quiet', '-m', 'work');
  keeps(at, /aren't on origin\/main/);
  // Merged on GitHub: this checkout finds out by fetching.
  git(at.dir, 'push', '--quiet', 'origin', 'HEAD:main');
  git(at.main, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  writeFileSync(join(at.dir, 'notes.txt'), 'x');
  keeps(at, /exist nowhere else: notes\.txt/);
  rmSync(join(at.dir, 'notes.txt'));
  writeFileSync(join(at.dir, 'local.txt'), 'changed here');
  keeps(at, /exist nowhere else: local\.txt/);
  writeFileSync(join(at.dir, 'local.txt'), 'private');
  remove(at.here, 'thing', NOBODY);
  assert.equal(existsSync(at.dir), false);
});

test('a worktree in use or locked is kept, and its lock stays', () => {
  const at = setUp();
  keeps(at, /you are in it/, { ...NOBODY, here: join(at.dir, 'src') });
  keeps(at, /programs are running in it \(pid 4242\)/, {
    ...NOBODY,
    commandLines: new Map([[4242, `node ${join(at.dir, 'server.js')}`]]),
  });
  git(at.main, 'worktree', 'lock', '--reason', 'claude agent bridge-x (pid 999999999)', at.dir);
  keeps(at, /it is locked \(claude agent bridge-x .*has gone\).*git worktree unlock/);
  assert.match(at.worktree().locked, /bridge-x/);
});

test('the main checkout and an unknown name are refused', () => {
  const { main, here } = setUp();
  assert.deepEqual(reasonsToKeep(main, { dir: main, locked: null }, NOBODY), ['it is the main checkout']);
  assert.throws(() => remove(here, 'nothing', NOBODY), /No worktree is called/);
});

test('a lock is described with its process, which may outlive the session', () => {
  const lock = { dir: '/w', locked: 'claude agent bridge-x (pid 7)' };
  assert.match(
    describeLock(lock, () => true),
    /pid 7 is running, which for Remote Control goes on after a session ends/,
  );
  assert.match(describeLock({ dir: '/w', locked: '' }), /no reason given/);
});

test('the script has no way to force or unlock', () => {
  const code = readFileSync(join(import.meta.dirname, 'worktree.mjs'), 'utf8').replace(/^\s*(\/\*\*|\*|\/\/).*$/gm, '');
  assert.doesNotMatch(code, /'(--force|-f|-D|unlock|rm)'|rmSync|rmdir/);
});
