// Only the text of these commands is looked at: nothing here runs one.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { commandProblem, commandsIn, editProblem, problemWith, resolvePath } from './agent-guard.mjs';

const REPO = {
  contains: (file) => file.replaceAll('\\', '/').includes('/repo/'),
  ignored: (file) => file.endsWith('settings.local.json'),
  branchAt: (dir) => {
    const path = `${dir.replaceAll('\\', '/')}/`;
    if (!path.includes('/repo/')) return null;
    return path.includes('/repo/wt/') ? 'feat/x' : 'main';
  },
};
const problem = (text, { cwd = '/repo/wt', ...options } = {}) =>
  commandProblem(text, { cwd, repo: REPO, platform: 'linux', ...options });

const refused = (text, why, options) => assert.match(problem(text, options) ?? '(allowed)', why, text);
const allowed = (text, options) => assert.equal(problem(text, options), null, text);

test('a command line is split into its commands, without quotes, wrappers and heredoc bodies', () => {
  assert.deepEqual(commandsIn('FOO=1 time git push && (cd "a b"; ls | wc -l) 2>&1'), [
    ['git', 'push'],
    ['('],
    ['cd', 'a b'],
    ['ls'],
    ['wc', '-l'],
    [')'],
    ['>', '1'],
  ]);
  assert.deepEqual(commandsIn("cat <<'EOF' > notes.md\nit's `git push -f`\nEOF\nls"), [
    ['cat', '<<EOF', '>', 'notes.md'],
    ['ls'],
  ]);
  assert.deepEqual(commandsIn('git diff stash@{0} \\\n  --stat'), [['git', 'diff', 'stash@{0}', '--stat']]);
});

test('a commit on main is refused, wherever the command goes to make it', () => {
  refused('git commit -m x', /Never commit on main/, { cwd: '/repo' });
  refused('git -C /repo commit -m x', /Never commit on main/);
  refused('cd /repo && git add . && git commit -m x', /Never commit on main/);
  allowed('git commit -m x');
  allowed('cd /repo/wt && git commit -m x', { cwd: '/repo' });
  allowed('(cd /repo && git log); git commit -m x');
  allowed('pushd /repo; ls; popd; git commit -m x');
  refused('(cd /repo/wt && ls); git commit -m x', /Never commit on main/, { cwd: '/repo' });
  refused('pushd /repo/wt; popd; git commit -m x', /Never commit on main/, { cwd: '/repo' });
  allowed('git commit -m x', { cwd: '/elsewhere' });
  allowed('cd "$SOMEWHERE" && git commit -m x', { cwd: '/repo' });
});

test('a push to main is refused in every spelling', () => {
  for (const push of [
    'git push origin main',
    'git -C . push origin main',
    'git push origin HEAD:main',
    'git push origin feat/x:refs/heads/main',
    'git push --all',
    'git push origin :main',
  ]) {
    refused(push, /Never push to main/);
  }
  refused('git push', /Never push to main/, { cwd: '/repo' });
  refused('git push origin HEAD', /Never push to main/, { cwd: '/repo' });
  refused('git push 2>&1', /Never push to main/, { cwd: '/repo' });
  refused('git push origin 2>&1 | tail -5', /Never push to main/, { cwd: '/repo' });
  allowed('git push origin feat/x 2>&1 | tail -5');
  allowed('git push -u origin feat/x');
  allowed('git push origin fix/main-map');
  allowed('git push');
  allowed('git push origin main', { cwd: '/elsewhere' });
});

test('a forced push is refused in every spelling', () => {
  for (const flag of ['-f', '-uf', '--force', '--force-with-lease', '--force-with-lease=x', '--force-if-includes']) {
    refused(`git -C . push ${flag} origin feat/x`, /Never force-push/);
  }
  refused('git push origin +feat/x', /Never force-push/);
  refused('git push origin feat/x --force', /Never force-push/, { powershell: true });
  allowed('git push --follow-tags origin feat/x');
});

test('merging a pull request, terraform apply and destroy are refused', () => {
  refused('gh pr merge 12 --merge', /only the owner merges/);
  refused('gh -R a/b pr merge 12', /only the owner merges/);
  refused('gh api -X PUT repos/a/b/pulls/12/merge', /only the owner merges/);
  allowed('gh pr view 12');
  refused('terraform -chdir=infra/terraform/box apply -auto-approve', /Never run terraform apply/);
  refused('terraform.exe destroy', /Never run terraform destroy/, { powershell: true });
  allowed('terraform -chdir=infra/terraform/box plan -destroy');
  allowed('terraform fmt -check');
});

test('sed -i and heredocs may not write code of this repository', () => {
  refused("sed -i 's/a/b/' scripts/x.mjs", /file-editing tool/);
  refused("sed -Ei.bak 's/a/b/' src/*.ts", /file-editing tool/);
  refused("git grep -l a -- '*.tsx' | xargs sed -i 's/a/b/'", /file-editing tool/);
  refused('cat <<EOF > src/x.ts\na\nEOF', /file-editing tool/);
  refused('tee src/x.tsx <<EOF\na\nEOF', /file-editing tool/);
  allowed("sed -i 's/a/b/' README.md && node scripts/x.mjs");
  allowed("sed -n '1,5p' scripts/x.mjs");
  allowed('cat <<EOF > notes.md\nsrc/x.ts\nEOF');
  allowed('cat <<EOF > /tmp/x.mjs\na\nEOF');
  allowed('cat <<EOF > "$SCRATCH/x.mjs"\na\nEOF');
  allowed('node x.mjs > out.txt');
});

test('text that only mentions a refused command is let through', () => {
  allowed('git commit -m "docs: never git push --force; gh pr merge is the owner\'s"');
  allowed("git commit -F - <<'EOF'\ngit push origin main\nsed -i x.ts\nEOF");
  allowed('git commit -m "$(cat <<\'EOF\'\nIt\'s "quoted"\ngh pr merge 1\nEOF\n)"');
  allowed("git commit -m @'\ngit push --force\n'@", { powershell: true });
  allowed('echo terraform apply # git push -f');
});

test('Git Bash writes drives as /d/', () => {
  if (process.platform === 'win32')
    assert.equal(resolvePath('C:\\', '/d/repo/x', 'win32'), 'D:\\repo\\x'.replace('D', 'd'));
  assert.equal(resolvePath('/a', '$HOME/x', 'linux'), null);
  assert.equal(resolvePath(null, 'x', 'linux'), null);
});

test('a file in a checkout on main may not be changed, unless git ignores it', () => {
  assert.match(editProblem('/repo/src/x.ts', REPO), /npm run worktree/);
  assert.equal(editProblem('/repo/wt/src/x.ts', REPO), null);
  assert.equal(editProblem('/repo/.claude/settings.local.json', REPO), null);
  assert.equal(editProblem('/elsewhere/x.ts', REPO), null);
  for (const [tool_name, key] of [
    ['Edit', 'file_path'],
    ['NotebookEdit', 'notebook_path'],
  ]) {
    assert.ok(problemWith({ tool_name, tool_input: { [key]: '/repo/x' }, cwd: '/' }, REPO), tool_name);
  }
});

const run = (input) =>
  spawnSync(process.execPath, [join(import.meta.dirname, 'agent-guard.mjs')], { input, encoding: 'utf8' });

test('as a hook: 2 refuses with the reason, 0 lets through, also when it cannot read the call', () => {
  const call = (command) => JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: import.meta.dirname });
  const no = run(call('git push --force'));
  assert.equal(no.status, 2);
  assert.match(no.stderr, /Never force-push/);
  assert.equal(run(call('ls')).status, 0);
  assert.equal(run('not json').status, 0);
});

test('the settings run the guard, and refuse the same in Bash and PowerShell', () => {
  const settings = JSON.parse(readFileSync(join(import.meta.dirname, '../.claude/settings.json'), 'utf8'));
  const [guard] = settings.hooks.PreToolUse;
  assert.equal(guard.matcher, 'Bash|PowerShell|Edit|Write|NotebookEdit');
  assert.match(guard.hooks[0].args[0], /agent-guard\.mjs$/);
  const rules = (tool, list) =>
    list.filter((rule) => rule.startsWith(`${tool}(`)).map((rule) => rule.slice(tool.length));
  const { allow, deny } = settings.permissions;
  assert.deepEqual(rules('Bash', deny), rules('PowerShell', deny));
  assert.deepEqual(rules('Bash', allow), rules('PowerShell', allow));
  // The exception only reaches rules listed before it.
  assert.ok(deny.indexOf('Read(!**/.env.example)') > deny.indexOf('Read(**/.env.*)'));
});
