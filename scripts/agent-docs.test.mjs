// The guides coding agents read (Claude Code, Gemini CLI, Antigravity) stay in step: one shared text, thin files that point to
// it, a table of contents that names every section, and no line so long that one search result fills the reader's context.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MAX_LINE = 800;
/** How far a size in the table may be from the file's real one before it has to be corrected. */
const SIZE_TOLERANCE = 0.25;

const read = (path) => readFileSync(join(ROOT, path), 'utf8').replaceAll('\r\n', '\n');
const markdownIn = (dir) =>
  readdirSync(join(ROOT, dir), { recursive: true })
    .map((name) => `${dir}/${String(name).replaceAll('\\', '/')}`)
    .filter((path) => path.endsWith('.md'));

const ARCHITECTURE = 'docs/architecture';
const GUIDES = ['AGENTS.md', 'API/AGENTS.md', 'Web/AGENTS.md'];
const SHIMS = ['CLAUDE.md', 'API/CLAUDE.md', 'Web/CLAUDE.md'];
const RULES = markdownIn('.claude/rules');
const AGY_RULES_DIR = '.agents/rules';
const AGY_RULES = markdownIn(AGY_RULES_DIR);
const AGY_RULE_LIMIT = 24_000;
const AGY_TRIGGERS = new Set(['always_on', 'glob', 'model_decision', 'manual']);
const unquote = (value) => value.replace(/^(['"])(.*)\1$/, '$2');
const SKILLS = readdirSync(join(ROOT, '.agents/skills'));

/** The one-line fields between the --- markers at the top of a file. */
function frontmatter(path) {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(read(path));
  assert.ok(block, `${path} starts with a --- block`);
  const lines = block[1].split('\n').filter((line) => /^[a-z-]+:/.test(line));
  return Object.fromEntries(
    lines.map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]),
  );
}

test(`no line in the guides is over ${String(MAX_LINE)} characters`, () => {
  const paths = [
    ...GUIDES,
    ...SHIMS,
    'GEMINI.md',
    ...RULES,
    ...AGY_RULES,
    ...markdownIn('.agents/skills'),
    ...markdownIn('.claude/skills'),
    ...markdownIn(ARCHITECTURE),
  ];
  const long = paths.flatMap((path) =>
    read(path)
      .split('\n')
      .flatMap((line, i) => (line.length > MAX_LINE ? [`${path}:${String(i + 1)} (${String(line.length)})`] : [])),
  );
  assert.deepEqual(long, [], 'break each into a short list');
});

test('each CLAUDE.md starts by importing the AGENTS.md beside it', () => {
  for (const path of SHIMS) {
    assert.equal(read(path).split('\n')[0], '@AGENTS.md', path);
    assert.ok(existsSync(join(ROOT, dirname(path), 'AGENTS.md')), path);
  }
});

test('Gemini CLI loads the shared guide once', () => {
  const { context } = JSON.parse(read('.gemini/settings.json'));
  assert.deepEqual(context.fileName, ['AGENTS.md', 'GEMINI.md']);
  assert.doesNotMatch(read('GEMINI.md'), /^@/m, 'GEMINI.md must not import AGENTS.md: it is loaded already');
});

test('every rule file has paths, and AGENTS.md names it for tools that do not load it', () => {
  const guide = read('AGENTS.md');
  for (const path of RULES) {
    assert.ok('paths' in frontmatter(path), `${path} has no paths`);
    assert.ok(guide.includes(`(${path})`), `${path} is not in the table in AGENTS.md`);
  }
});

test('every folder a rule covers exists', () => {
  for (const path of RULES) {
    const globs = [...read(path).matchAll(/^ {2}- '(.+)'$/gm)].map((match) => match[1]);
    assert.ok(globs.length > 0, path);
    for (const glob of globs) {
      const fixed = glob.replace(/\/?(?:[^/]*[*{].*)$/, '');
      assert.ok(existsSync(join(ROOT, fixed)), `${path}: ${glob}`);
    }
  }
});

test('.agents/rules is flat, has valid frontmatter, and keeps every expanded rule under 24 KB', () => {
  const entries = readdirSync(join(ROOT, AGY_RULES_DIR), { withFileTypes: true });
  const nested = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  assert.deepEqual(nested, [], 'Antigravity ignores nested rule folders unless registered in .agents/rules.json');
  assert.ok(AGY_RULES.length > 0, `${AGY_RULES_DIR} must not be empty`);

  const includedTargets = new Set();
  for (const path of AGY_RULES) {
    const fm = frontmatter(path);
    assert.ok(
      AGY_TRIGGERS.has(fm.trigger),
      `${path}: trigger "${String(fm.trigger)}" must be one of ${[...AGY_TRIGGERS].join(', ')}`,
    );
    if (fm.trigger === 'glob') {
      assert.ok(fm.globs, `${path}: trigger: glob requires globs`);
      assert.match(fm.globs, /^(['"]).+\1$/, `${path}: globs must be quoted in YAML`);
      const rawGlobs = unquote(fm.globs);
      assert.doesNotMatch(rawGlobs, /\{[^}]+\}/, `${path}: expand brace expressions in globs`);
      const globs = rawGlobs
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean);
      assert.ok(globs.length > 0, `${path}: globs must list at least one pattern`);
      for (const glob of globs) {
        const fixed = glob.replace(/\/?(?:[^/]*[*{].*)$/, '');
        assert.ok(existsSync(join(ROOT, fixed)), `${path}: ${glob}`);
      }
    }
    if (fm.trigger === 'model_decision') {
      assert.ok(
        unquote(fm.description ?? '').trim().length > 0,
        `${path}: trigger: model_decision requires description`,
      );
    }

    const targets = [...read(path).matchAll(/@\[[^\]]+\]\(([^)]+)\)/g)].map((match) => match[1]);
    let expandedBytes = statSync(join(ROOT, path)).size;
    for (const target of targets) {
      const absTarget = resolve(dirname(join(ROOT, path)), target);
      assert.ok(existsSync(absTarget), `${path}: missing inline target ${target}`);
      expandedBytes += statSync(absTarget).size;
      includedTargets.add(relative(ROOT, absTarget).replaceAll('\\', '/'));
    }
    assert.ok(
      expandedBytes < AGY_RULE_LIMIT,
      `${path}: expanded size ${String(expandedBytes)} bytes must be under ${String(AGY_RULE_LIMIT)}`,
    );
  }

  for (const required of ['API/AGENTS.md', 'Web/AGENTS.md', ...RULES]) {
    assert.ok(includedTargets.has(required), `${AGY_RULES_DIR} is missing a wrapper including ${required}`);
  }
});

test('every session guide in docs/architecture/ is listed in .claude/rules/agent-tooling.md', () => {
  const rule = read('.claude/rules/agent-tooling.md');
  const sessionDocs = readdirSync(join(ROOT, ARCHITECTURE)).filter((name) => name.endsWith('-sessions.md'));
  assert.ok(sessionDocs.length > 0, 'expected at least one *-sessions.md guide');
  for (const file of sessionDocs) {
    const path = `${ARCHITECTURE}/${file}`;
    assert.ok(rule.includes(path), `.claude/rules/agent-tooling.md must reference ${path}`);
  }
});

test('each shared skill has a Claude Code file with the same name and description that points to it', () => {
  assert.deepEqual(readdirSync(join(ROOT, '.claude/skills')).sort(), [...SKILLS].sort());
  for (const name of SKILLS) {
    const shared = `.agents/skills/${name}/SKILL.md`;
    const claude = `.claude/skills/${name}/SKILL.md`;
    assert.equal(frontmatter(shared).name, name);
    assert.equal(frontmatter(claude).name, name);
    assert.equal(frontmatter(claude).description, frontmatter(shared).description, name);
    assert.ok(read(claude).includes(`\`${shared}\``), `${claude} does not point to ${shared}`);
  }
});

test('docs/architecture/README.md lists every file with its sections and about its size', () => {
  const rows = new Map(
    [
      ...read(`${ARCHITECTURE}/README.md`).matchAll(
        /^\| \[[^\]]+\]\(([a-z0-9-]+\.md)\)\s*\| (\d+) KB\s*\| (.*?)\s*\|$/gm,
      ),
    ].map(([, file, size, sections]) => [file, { size: Number(size), sections }]),
  );
  const files = readdirSync(join(ROOT, ARCHITECTURE)).filter((name) => name !== 'README.md');
  assert.deepEqual([...rows.keys()].sort(), files.sort());
  for (const [file, { size, sections }] of rows) {
    const path = `${ARCHITECTURE}/${file}`;
    const headings = [...read(path).matchAll(/^## (.+)$/gm)].map((match) => match[1].replace(/ \(.*\)$/, ''));
    assert.equal(sections, headings.join(' · ') || 'One list of commands', file);
    const kb = statSync(join(ROOT, path)).size / 1000;
    assert.ok(
      Math.abs(size - kb) <= Math.max(1, kb * SIZE_TOLERANCE),
      `${file} is ${kb.toFixed(0)} KB, not ${String(size)}`,
    );
  }
});
