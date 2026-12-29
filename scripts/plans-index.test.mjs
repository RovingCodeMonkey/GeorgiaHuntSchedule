import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PLANS_DIR, parsePlan, readPlans, renderList } from './plans-index.mjs';

const plan = (block, rest = '') => `# Plan: x\n\n<!-- plan\n${block}\n-->\n\n${rest}`;
const BLOCK =
  'index: Hide the filters\nstatus: todo\nnext: Build as `feat/x`: one PR\nmockups: no\nbuild: Opus, medium\ngemini: Orchestrator (Neon)';

test('a plan block gives the label, status, next step (colons kept), mockups and what to build with', () => {
  assert.deepEqual(parsePlan(plan(BLOCK, 'Status: **Todo** (Dec 8, 2026).'), 'a.md'), {
    index: 'Hide the filters',
    status: 'Todo',
    next: 'Build as `feat/x`: one PR',
    mockups: false,
    build: 'Opus, medium',
    gemini: 'Orchestrator (Neon)',
  });
});

test('a plan block that is missing, incomplete, done or contradicted by its Status line is refused', () => {
  assert.throws(() => parsePlan('# Plan: x\n\nStatus: **Todo**.', 'a.md'), /a\.md: no <!-- plan/);
  assert.throws(() => parsePlan(plan('index: X\nstatus: Todo\nmockups: no'), 'a.md'), /no next/);
  assert.throws(() => parsePlan(plan(BLOCK.replace('todo', 'Done')), 'a.md'), /docs\/history/);
  assert.throws(() => parsePlan(plan(`${BLOCK}\nowner: me`), 'a.md'), /unknown line/);
  assert.throws(() => parsePlan(plan(BLOCK, 'Status: **parked** (Dec 3).'), 'a.md'), /Status line says parked/);
});

test('a plan block must say what the next PR is built with for Claude and Gemini', () => {
  assert.throws(() => parsePlan(plan(BLOCK.replace('\nbuild: Opus, medium', '')), 'a.md'), /a\.md: .*no build/);
  assert.throws(() => parsePlan(plan(BLOCK.replace('Opus, medium', 'Opus')), 'a.md'), /build "Opus" is not one of/);
  assert.throws(() => parsePlan(plan(BLOCK.replace('Opus, medium', 'Haiku, high')), 'a.md'), /not one of/);
  assert.throws(
    () => parsePlan(plan(BLOCK.replace('\ngemini: Orchestrator (Neon)', '')), 'a.md'),
    /a\.md: .*no gemini/,
  );
  assert.throws(
    () => parsePlan(plan(BLOCK.replace('Orchestrator (Neon)', 'Gemini Pro, medium')), 'a.md'),
    /gemini "Gemini Pro, medium" is not one of/,
  );
  assert.throws(
    () => parsePlan(plan(BLOCK.replace('Orchestrator (Neon)', 'Gemini')), 'a.md'),
    /gemini "Gemini" is not one of/,
  );
});

/** The plan block with other `build` and `gemini` lines (and, when given, another status). */
const built = (build, gemini, status = 'todo') =>
  BLOCK.replace('Opus, medium', build).replace('Orchestrator (Neon)', gemini).replace('todo', status);

test('build and gemini are settings of the same level, now, later or never', () => {
  for (const [build, gemini] of [
    ['Sonnet, medium', 'Helium, high'],
    ['Sonnet, high', 'Helium, high'],
    ['Opus, high', 'Neon, high'],
    ['Opus, high', 'Neon, extra'],
    ['later: Opus, high', 'later: Neon, extra'],
    ['none', 'none'],
  ]) {
    const parsed = parsePlan(plan(built(build, gemini)), 'a.md');
    assert.deepEqual([parsed.build, parsed.gemini], [build, gemini]);
  }
  for (const [build, gemini] of [
    ['Opus, medium', 'Neon, extra'],
    ['Opus, high', 'Orchestrator (Neon)'],
    ['Opus, high', 'none'],
    ['later: Opus, high', 'Neon, extra'],
    ['Opus, high', 'later: Neon, extra'],
  ]) {
    assert.throws(() => parsePlan(plan(built(build, gemini)), 'a.md'), /not the same level .*model-choice\.md/);
  }
  assert.throws(() => parsePlan(plan(built('later: none', 'later: none')), 'a.md'), /use "none"/);
  assert.throws(
    () => parsePlan(plan(built('later: Opus', 'later: Neon, high')), 'a.md'),
    /"later: Opus" is not one of/,
  );
});

test('a parked plan names what it would be built with later, or none', () => {
  assert.throws(
    () => parsePlan(plan(built('Opus, medium', 'Orchestrator (Neon)', 'parked')), 'a.md'),
    /write "later: Opus, medium"/,
  );
  for (const [build, gemini] of [
    ['later: Opus, medium', 'later: Orchestrator (Neon)'],
    ['none', 'none'],
  ]) {
    assert.equal(parsePlan(plan(built(build, gemini, 'parked')), 'a.md').build, build);
  }
});

test('the plan block says the same as the build order for the PR that comes next', () => {
  const order = (setting) => `1. \`feat/w\` (Opus, high / Neon, extra): first.\n2. \`feat/x\` (${setting}): next.\n`;
  assert.throws(() => parsePlan(plan(BLOCK, order('Opus, high / Neon, extra')), 'a.md'), /build order gives feat\/x/);
  assert.equal(parsePlan(plan(BLOCK, order('Opus, medium / Orchestrator (Neon)')), 'a.md').build, 'Opus, medium');
  // Brackets after a branch that hold something else say nothing about the model.
  assert.equal(parsePlan(plan(BLOCK, order('API only')), 'a.md').build, 'Opus, medium');
});

test('the list has plans in progress first, then todo, then parked, each by file name', () => {
  const row = (path, status) => ({
    path,
    index: `Plan ${path}`,
    status,
    next: 'Build as `feat/x`',
    mockups: status === 'Parked',
    build: status === 'Parked' ? 'none' : 'Opus, high',
    gemini: status === 'Parked' ? 'none' : 'Neon, extra',
  });
  const list = renderList([
    row('b.md', 'Todo'),
    row('p.md', 'Parked'),
    { ...row('q.md', 'Parked'), build: 'later: Opus, high', gemini: 'later: Neon, high' },
    row('a.md', 'Todo'),
    row('i/README.md', 'In progress'),
  ]);
  const next = '  Next: Build as `feat/x`';
  const now = '  Claude: Opus, high | Antigravity: Neon, extra | Mockups: no';
  assert.deepEqual(list.split('\n\n'), [
    'In progress (1)',
    `- Plan i/README.md (docs/plans/i/README.md)\n${next}\n${now}`,
    'Todo (2)',
    `- Plan a.md (docs/plans/a.md)\n${next}\n${now}`,
    `- Plan b.md (docs/plans/b.md)\n${next}\n${now}`,
    'Parked (2)',
    `- Plan p.md (docs/plans/p.md)\n${next}\n  Claude: no PR | Antigravity: no PR | Mockups: yes`,
    `- Plan q.md (docs/plans/q.md)\n${next}\n  Claude: later: Opus, high | Antigravity: later: Neon, high | Mockups: yes`,
  ]);
  assert.equal(renderList([row('a.md', 'Todo')]).startsWith('Todo (1)'), true);
});

test('plans are read from files and folders, and every wrong block is named at once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'plans-'));
  try {
    mkdirSync(join(dir, 'folder'));
    writeFileSync(join(dir, 'README.md'), '# Plans\n');
    writeFileSync(join(dir, 'folder', 'README.md'), plan(BLOCK));
    writeFileSync(join(dir, 'a.md'), plan(BLOCK));
    assert.deepEqual(
      readPlans(dir).map((p) => p.path),
      ['a.md', 'folder/README.md'],
    );
    writeFileSync(join(dir, 'b.md'), '# No block\n');
    writeFileSync(join(dir, 'c.md'), plan(BLOCK.replace('todo', 'Done')));
    assert.throws(() => readPlans(dir), /plans\/b\.md: no <!-- plan[^]*plans\/c\.md: status "Done"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every plan's block is right", () => {
  assert.ok(readPlans().length > 0);
});

test('docs/plans/README.md holds no saved list: it made nearly every open PR conflict', () => {
  const readme = readFileSync(join(PLANS_DIR, 'README.md'), 'utf8');
  assert.doesNotMatch(readme, /plans-index:(start|end)|^\| Plan +\|/m, 'take the table out: `npm run plans` prints it');
});
