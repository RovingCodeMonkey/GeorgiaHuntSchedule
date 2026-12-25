import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { changedPaths, maySkip, scopesFor } from './ci-changes.mjs';

/** The scopes needed, as a list: `['app', 'image']`. */
const needed = (...paths) =>
  Object.entries(scopesFor(paths))
    .filter(([, on]) => on)
    .map(([scope]) => scope);

const ALL = ['app', 'image', 'infra'];

/** Runs `use` in a throwaway git repository. */
function inRepository(use) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-changes-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  const commit = (message) => {
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-m', message);
  };
  try {
    git('init');
    use({ dir, commit });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('documents and the tools for them need no scope', () => {
  for (const path of [
    'README.md',
    'AGENTS.md',
    'API/AGENTS.md',
    'API/CLAUDE.md',
    'Web/CLAUDE.md',
    '.agents/skills/ship-pr/SKILL.md',
    '.claude/skills/ship-pr/SKILL.md',
    '.agents/rules/api-http.md',
    '.claude/rules/api-http.md',
    '.gemini/settings.json',
    '.prettierrc.json',
    'docs/plans/2026-12-trips/README.md',
    'docs/plans/2026-12-trips/mockups/PlanMap.html',
    'docs/design/screenshots/map-phone.png',
    'scripts/plans-index.mjs',
    'scripts/plans-index.test.mjs',
    'scripts/screenshots.test.mjs',
    'scripts/agent-docs.test.mjs',
    'scripts/sync-main.mjs',
    'scripts/worktree.mjs',
    'scripts/agent-guard.test.mjs',
    'scripts/git-hooks.test.mjs',
    'scripts/session-start.mjs',
    '.claude/settings.json',
    '.githooks/pre-push',
  ]) {
    assert.deepEqual(needed(path), [], path);
  }
});

test('the app needs its own checks and the image, not Terraform', () => {
  for (const path of [
    'API/src/domain/trips.ts',
    'API/test/fixtures/table.md',
    'API/src/AGENTS.md',
    'API/seed/hunts-2026.json',
    'Web/public/icon.png',
    'Web/.prettierrc.json',
    'package.json',
    'package-lock.json',
    '.nvmrc',
    'tsconfig.base.json',
    'scripts/bundle-budget.mjs',
    'scripts/precompress.mjs',
    'scripts/precompress.test.mjs',
    'scripts/ports.mjs',
    'scripts/proc.mjs',
    'scripts/with-ports.mjs',
  ]) {
    assert.deepEqual(needed(path), ['app', 'image'], path);
  }
});

test('the image, the deploy files, the workflows and Terraform', () => {
  assert.deepEqual(needed('Dockerfile'), ['image']);
  assert.deepEqual(needed('.dockerignore'), ['image']);
  assert.deepEqual(needed('deploy/compose.yaml'), ['image', 'infra']);
  assert.deepEqual(needed('deploy/test/server.sh'), ['image', 'infra']);
  assert.deepEqual(needed('.github/workflows/release.yml'), ['image', 'infra']);
  assert.deepEqual(needed('infra/terraform/box/main.tf'), ['infra']);
  assert.deepEqual(needed('infra/terraform/README.md'), ['infra']);
  assert.deepEqual(needed('.github/workflows/check.yml'), ALL);
  assert.deepEqual(needed('scripts/ci-changes.mjs'), ALL);
});

test('several files need what each of them needs', () => {
  assert.deepEqual(needed('README.md', 'infra/terraform/box/main.tf'), ['infra']);
  assert.deepEqual(needed('Web/src/main.tsx', 'README.md'), ['app', 'image']);
  assert.deepEqual(needed('Web/src/main.tsx', 'infra/terraform/box/main.tf'), ALL);
});

test('a path no rule names, or no changed files, runs everything', () => {
  for (const path of [
    'new-folder/a.md',
    'notdocs/a.png',
    'something.toml',
    '.gitattributes',
    '.github/CODEOWNERS',
    'scripts/new-tool.mjs',
    'scripts/stop.mjs',
  ]) {
    assert.deepEqual(needed('README.md', path), ALL, path);
  }
  assert.deepEqual(needed(), ALL);
});

test('only a pull request into main may skip checks', () => {
  assert.equal(maySkip('pull_request', 'main'), true);
  assert.equal(maySkip('pull_request', 'feat/below'), false);
  // release.yml calls check.yml on a push to main, where there is no base branch.
  assert.equal(maySkip('push', ''), false);
  assert.equal(maySkip('push', 'main'), false);
});

test('code moved into docs/ still counts as a code change', () => {
  inRepository(({ dir, commit }) => {
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'code.ts'), 'export const a = 1;\n');
    commit('one');
    renameSync(join(dir, 'code.ts'), join(dir, 'docs', 'été.md'));
    commit('two');
    const paths = changedPaths('HEAD^1', dir);
    assert.deepEqual(paths.sort(), ['code.ts', 'docs/été.md']);
    assert.deepEqual(needed(...paths), ALL);
  });
});

test('the command writes the answer for GitHub, and everything when it cannot tell', () => {
  inRepository(({ dir, commit }) => {
    const output = join(dir, 'output');
    const run = (env = {}) => {
      writeFileSync(output, '');
      execFileSync(process.execPath, [fileURLToPath(new URL('./ci-changes.mjs', import.meta.url))], {
        cwd: dir,
        stdio: 'ignore',
        env: { ...process.env, EVENT_NAME: 'pull_request', BASE_REF: 'main', GITHUB_OUTPUT: output, ...env },
      });
      return readFileSync(output, 'utf8');
    };
    const everything = 'app=true\nimage=true\ninfra=true\n';
    writeFileSync(join(dir, '.gitignore'), 'output\n');
    commit('one');
    assert.equal(run(), everything, 'HEAD has no parent, so git fails');
    writeFileSync(join(dir, 'README.md'), 'Hello\n');
    commit('two');
    assert.equal(run(), 'app=false\nimage=false\ninfra=false\n');
    assert.equal(run({ BASE_REF: 'feat/below' }), everything, 'a stacked PR');
    assert.equal(run({ EVENT_NAME: 'push', BASE_REF: '' }), everything, 'a merge');
  });
});
