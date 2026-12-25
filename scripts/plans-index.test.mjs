import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  END,
  PLANS_DIR,
  START,
  builtIndex,
  conflictsOnlyInTable,
  parsePlan,
  renderTable,
  replaceBlock,
  withoutTableConflicts,
} from './plans-index.mjs';
import { ontoRef, selfResolvable, strategy } from './sync-main.mjs';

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

test('the table lists plans in progress first, then todo, then parked, each by file name', () => {
  const row = (path, status) => ({
    path,
    index: path,
    status,
    next: 'n | m',
    mockups: status === 'Parked',
    build: status === 'Parked' ? 'none' : 'Opus, high',
    gemini: status === 'Parked' ? 'none' : 'Neon, extra',
  });
  const table = renderTable([
    row('b.md', 'Todo'),
    row('p.md', 'Parked'),
    { ...row('q.md', 'Parked'), build: 'later: Opus, high', gemini: 'later: Neon, high' },
    row('a.md', 'Todo'),
    row('i.md', 'In progress'),
  ]);
  assert.deepEqual(table.split('\n'), [
    '| Plan | Status | Next step | Mockups | Claude | Antigravity (Gemini) |',
    '| --- | --- | --- | --- | --- | --- |',
    '| [i.md](i.md) | In progress | n \\| m | No | Opus, high | Neon, extra |',
    '| [a.md](a.md) | Todo | n \\| m | No | Opus, high | Neon, extra |',
    '| [b.md](b.md) | Todo | n \\| m | No | Opus, high | Neon, extra |',
    '| [p.md](p.md) | Parked | n \\| m | Yes | No PR | No PR |',
    '| [q.md](q.md) | Parked | n \\| m | Yes | Later: Opus, high | Later: Neon, high |',
  ]);
});

test('the table replaces only what lies between the markers', () => {
  const readme = `# Plans\n\nIntro.\n\n${START}\n\nold\n\n${END}\n\n## Status\n`;
  assert.equal(replaceBlock(readme, 'new'), `# Plans\n\nIntro.\n\n${START}\n\nnew\n\n${END}\n\n## Status\n`);
  assert.throws(() => replaceBlock('# Plans\n', 'new'), /markers are missing/);
});

test('only conflicts inside the table can be fixed by regenerating it', () => {
  const conflict = '<<<<<<< HEAD\n| a |\n=======\n| b |\n>>>>>>> origin/main';
  const inTable = `${START}\n\n${conflict}\n\n${END}\n\n## Status\n`;
  const outside = `${START}\n\n| a |\n\n${END}\n\n${conflict}\n`;
  assert.equal(conflictsOnlyInTable(inTable), true);
  assert.equal(conflictsOnlyInTable(outside), false);
  assert.equal(conflictsOnlyInTable(`${START}\n\n| a |\n\n${END}\n`), false);
  // One side's last row next to the end marker pulls the marker into the conflict (as on PR #91).
  const pastEnd = `${START}\n\n| x |\n<<<<<<< HEAD\n| a |\n\n${END}\n=======\n| b |\n| c |\n>>>>>>> origin/main\n\n## Status\n`;
  assert.equal(conflictsOnlyInTable(pastEnd), true);
  assert.equal(withoutTableConflicts(pastEnd), `${START}\n\n| x |\n${END}\n\n## Status\n`);
  assert.equal(replaceBlock(withoutTableConflicts(pastEnd) ?? '', 'new'), `${START}\n\nnew\n\n${END}\n\n## Status\n`);
  // Prose inside a conflict is never thrown away.
  assert.equal(withoutTableConflicts(`${START}\n<<<<<<< HEAD\n| a |\n=======\nSome prose\n>>>>>>> x\n${END}\n`), null);
  assert.equal(withoutTableConflicts(`<<<<<<< HEAD\n| a |\n=======\n| b |\n>>>>>>> x\n${START}\n\n${END}\n`), null);
  assert.equal(
    selfResolvable(['docs/plans/README.md'], () => inTable),
    true,
  );
  assert.equal(
    selfResolvable(['docs/plans/README.md', 'CLAUDE.md'], () => inTable),
    false,
  );
});

test('a branch never pushed rebases onto main; a pushed one merges main in (pushes are never forced)', () => {
  assert.equal(strategy({ pushed: false }), 'rebase');
  assert.equal(strategy({ pushed: true }), 'merge');
});

test('sync goes onto origin/main unless --onto names another branch', () => {
  assert.equal(ontoRef([]), 'origin/main');
  assert.equal(ontoRef(['--onto', 'origin/feat/x']), 'origin/feat/x');
  assert.throws(() => ontoRef(['--onto']), /needs a branch/);
});

test('the committed plans table is up to date', async () => {
  assert.equal(await builtIndex(), readFileSync(join(PLANS_DIR, 'README.md'), 'utf8'), 'run `npm run plans`');
});
