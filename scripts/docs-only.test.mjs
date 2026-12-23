import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { changedPaths, docsOnly } from './docs-only.mjs';

test('Markdown, pictures and mockups under docs/ are documents', () => {
  assert.equal(
    docsOnly([
      'README.md',
      'CLAUDE.md',
      'API/CLAUDE.md',
      'Web/CLAUDE.md',
      'AGENTS.md',
      'GEMINI.md',
      'API/AGENTS.md',
      'Web/AGENTS.md',
      '.agents/skills/ship-pr/SKILL.md',
      '.claude/rules/api-http.md',
      '.claude/skills/ship-pr/SKILL.md',
      '.gemini/skills/ship-pr/SKILL.md',
      'docs/plans/2026-12-trips/README.md',
      'docs/design/screenshots/map-phone.png',
      'docs/plans/2026-12-trips/mockups/PlanMap.html',
      'docs/plans/2026-12-trips/mockups/trips.css',
    ]),
    true,
  );
});

test('one other file runs everything', () => {
  for (const path of [
    'API/src/domain/trips.ts',
    'API/test/fixtures/table.md',
    'API/seed/hunts-2026.json',
    'Web/public/icon.png',
    'Web/index.html',
    'package.json',
    'package-lock.json',
    'scripts/docs-only.mjs',
    '.github/workflows/check.yml',
    '.claude/settings.json',
    '.gemini/settings.json',
    '.agents/skills/ship-pr/run.mjs',
    'API/src/AGENTS.md',
    'docs/tool.mjs',
    'docs/page.html',
    'notdocs/a.png',
  ]) {
    assert.equal(docsOnly(['README.md', path]), false, path);
  }
});

test('no changed files is a doubt, so everything runs', () => {
  assert.equal(docsOnly([]), false);
});

test('code moved into docs/ still counts as a code change', () => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-only-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  const commit = (message) => {
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-m', message);
  };
  try {
    git('init');
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'code.ts'), 'export const a = 1;\n');
    commit('one');
    renameSync(join(dir, 'code.ts'), join(dir, 'docs', 'été.md'));
    commit('two');
    const paths = changedPaths('HEAD^1', dir);
    assert.deepEqual(paths.sort(), ['code.ts', 'docs/été.md']);
    assert.equal(docsOnly(paths), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
