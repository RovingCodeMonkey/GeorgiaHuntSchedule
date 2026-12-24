// The workflows that hold the server's keys (.github/workflows). They run only on main, so what can be checked before is
// checked here and by actionlint in CI.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const workflow = (name) => read(`.github/workflows/${name}.yml`);

test('deploy.yml passes on every setting of the server', () => {
  const names = [...read('deploy/.env.example').matchAll(/^([A-Z_]+)=/gm)].map((m) => m[1]);
  const passed = new Set([...workflow('deploy').matchAll(/^ {10}([A-Z_]+): /gm)].map((m) => m[1]));
  // deploy.sh keeps IMAGE_TAG itself.
  assert.deepEqual(
    names.filter((name) => name !== 'IMAGE_TAG' && !passed.has(name)),
    [],
  );
});

test('actions beside the keys are pinned to a commit, which a moved tag cannot change', () => {
  for (const name of ['release', 'deploy', 'rebuild', 'restore-test', 'seed-sync']) {
    const uses = [...workflow(name).matchAll(/uses: (\S+)/g)].map((m) => m[1]);
    const loose = uses.filter((action) => !action.startsWith('./') && !/@[0-9a-f]{40}$/.test(action));
    assert.deepEqual(loose, [], name);
  }
});

test('CI plans the server with the Terraform version that rebuilds it', () => {
  const version = (name) => /terraform_version: (\S+)/.exec(workflow(name))?.[1];
  assert.ok(version('check'));
  assert.equal(version('rebuild'), version('check'));
});

/** The jobs of check.yml: id → the text of its block. */
function checkJobs() {
  const text = workflow('check')
    .split('\njobs:\n')[1]
    .replaceAll(/^ *#.*\n/gm, '');
  return new Map([...text.matchAll(/^ {2}(\w+):\n((?: {4}.*\n|\n)+)/gm)].map((m) => [m[1], m[2]]));
}

test('CI runs the browser tests of every Playwright project', () => {
  const run = /project: \[(.+?)\]/.exec(checkJobs().get('browser'))?.[1].split(', ');
  const projects = read('Web/playwright.config.ts').split('projects: [')[1].split('webServer:')[0];
  assert.deepEqual(
    run,
    [...projects.matchAll(/\bname: '(\w+)'/g)].map((m) => m[1]),
  );
});

test("a job of check.yml runs even when `changes` fails, and skips a step only on that scope's `false`", () => {
  const scopes = { check: 'app', browser: 'app', image: 'image', infra: 'infra' };
  const jobs = checkJobs();
  assert.deepEqual([...jobs.keys()].sort(), ['changes', 'e2e', ...Object.keys(scopes)].sort());
  for (const [job, scope] of Object.entries(scopes)) {
    const block = jobs.get(job);
    // A skipped job counts as a passed check, so a job must never be skipped because `changes` broke.
    assert.match(block, /^ {4}if: \$\{\{ !cancelled\(\) \}\}$/m, job);
    const asked = [...block.matchAll(/needs\.changes\.outputs\.(\w+) (\S+) '(\w+)'/g)].map((m) => m.slice(1).join(' '));
    assert.ok(asked.length > 0, job);
    const allowed = [`${scope} != false`, ...(job === 'check' ? ['app == false'] : [])];
    assert.deepEqual(
      asked.filter((condition) => !allowed.includes(condition)),
      [],
      job,
    );
  }
  assert.match(jobs.get('e2e'), /needs: browser\n {4}if: always\(\)/);
});
