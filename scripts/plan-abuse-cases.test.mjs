// A plan whose next PR is `Careful` or `Critical` (docs/architecture/model-choice.md) says who could misuse it and what must
// happen instead, before anyone builds it ("A model and effort for each PR" in docs/plans/README.md).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { parsePlan, PLANS_DIR, planFiles } from './plans-index.mjs';

/** The one Claude Code setting of both levels; `later: ` before it means that nothing can be built yet. */
const RISKY = 'Opus, high';

/** Whether the plan can be built next, at a risky level, without a case under the heading. */
function lacksAbuseCases(text, file) {
  if (parsePlan(text, file).build !== RISKY) return false;
  const section = /^## Abuse and failure cases[ \t]*\r?\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text)?.[1] ?? '';
  return !/^(?:- |\d+\. |\|)/m.test(section);
}

test('every plan that can be built at a risky level lists its abuse and failure cases', () => {
  const lacking = planFiles().filter((path) => lacksAbuseCases(readFileSync(join(PLANS_DIR, path), 'utf8'), path));
  assert.deepEqual(
    lacking,
    [],
    'write "## Abuse and failure cases" with a list: who could misuse it, and what happens',
  );
});

test('the check sees a missing, an empty and a filled section, and leaves the other plans alone', () => {
  const plan = (build, gemini, rest) =>
    `# Plan: x\n\n<!-- plan\nindex: X\nstatus: Todo\nnext: Build\nmockups: no\nbuild: ${build}\ngemini: ${gemini}\n-->\n\n${rest}`;
  const lacks = (...args) => lacksAbuseCases(plan(...args), 'a.md');
  const risky = ['Opus, high', 'Neon, extra'];
  assert.equal(lacks(...risky, '## Tests\n\n- One.\n'), true);
  assert.equal(lacks(...risky, '## Abuse and failure cases\n\nNone yet.\n\n## Tests\n\n- One.\n'), true);
  assert.equal(lacks(...risky, '## Abuse and failure cases\n\n- A stranger asks: refused.\n'), false);
  assert.equal(
    lacks(...risky, '## Abuse and failure cases\r\n\r\n1. A stranger asks: refused.\r\n\r\n## Tests\r\n'),
    false,
  );
  assert.equal(lacks('Opus, medium', 'Orchestrator (Neon)', ''), false);
  assert.equal(lacks('later: Opus, high', 'later: Neon, high', ''), false);
});
