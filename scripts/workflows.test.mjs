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
  for (const name of ['release', 'deploy', 'rebuild', 'restore-test']) {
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
