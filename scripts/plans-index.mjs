/**
 * Lists the plans in docs/plans with their status, next step and model, read from the plans themselves. The list is only
 * printed: saved in docs/plans/README.md, it changed in nearly every PR and made the other open ones conflict.
 *
 * Each plan (docs/plans/*.md, or docs/plans/<folder>/README.md) carries a hidden block:
 *
 *   <!-- plan
 *   index: The plan's label in the list
 *   status: Todo | In progress | Parked
 *   next: The next step
 *   mockups: yes | no
 *   build: The next PR's model and effort (Opus or Sonnet, medium or high: "Opus, medium"), or none
 *   gemini: The next PR's Antigravity model ("Helium, high", "Orchestrator (Neon)", "Neon, high", "Neon, extra"), or none
 *   -->
 *
 * Both start with "later: " when a PR may follow but can't start now. How to choose: docs/architecture/model-choice.md.
 *
 * Usage: node scripts/plans-index.mjs          prints the list; fails when a plan's block is wrong
 *        node scripts/plans-index.mjs --check  only checks the blocks (npm run check does too, in plans-index.test.mjs)
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './proc.mjs';

export const PLANS_DIR = resolve(fileURLToPath(new URL('../docs/plans', import.meta.url)));

/** Statuses a plan in docs/plans may have, in the order of the list. A done plan moves to docs/history. */
export const STATUSES = ['In progress', 'Todo', 'Parked'];
/**
 * The levels of docs/architecture/model-choice.md: what a PR may be built with in Claude Code, and the Antigravity (Gemini 4)
 * settings for the same work. `none`: no PR comes from this plan (only for the owner or staff, or a shared design).
 */
export const LEVELS = {
  'Sonnet, medium': ['Helium, high'],
  'Sonnet, high': ['Helium, high'],
  'Opus, medium': ['Orchestrator (Neon)'],
  'Opus, high': ['Neon, high', 'Neon, extra'],
  none: ['none'],
};
export const BUILDS = Object.keys(LEVELS);
export const GEMINI_BUILDS = [...new Set(Object.values(LEVELS).flat())];
/** Before a setting: a PR may follow, but it can't start now. */
export const LATER = 'later: ';
const FIELDS = ['index', 'status', 'next', 'mockups', 'build', 'gemini'];
const GUIDE = 'see docs/architecture/model-choice.md';

/** Throws unless the `build` and `gemini` lines are settings of one level, and agree with the status and the build order. */
function checkSettings({ next, build, gemini }, status, text, file) {
  const later = build.startsWith(LATER);
  const claude = later ? build.slice(LATER.length) : build;
  const antigravity = gemini.startsWith(LATER) ? gemini.slice(LATER.length) : gemini;
  const quoted = (names) => names.map((name) => `"${name}"`).join(', ');
  if (!BUILDS.includes(claude)) throw new Error(`${file}: build "${build}" is not one of ${quoted(BUILDS)} (${GUIDE})`);
  if (!GEMINI_BUILDS.includes(antigravity)) {
    throw new Error(`${file}: gemini "${gemini}" is not one of ${quoted(GEMINI_BUILDS)} (${GUIDE})`);
  }
  if (later !== gemini.startsWith(LATER) || !LEVELS[claude].includes(antigravity)) {
    throw new Error(`${file}: build "${build}" and gemini "${gemini}" are not the same level (${GUIDE})`);
  }
  if (later && claude === 'none') throw new Error(`${file}: "${LATER}none" says nothing: use "none"`);
  if (status === 'Parked' && !later && claude !== 'none') {
    throw new Error(`${file}: a parked plan can't be built now: write "${LATER}${claude}"`);
  }
  // The build order names each PR as "`feat/x` (Opus, high / Neon, extra)": the one in `next` must have the block's setting.
  const branch = /`((?:feat|fix|chore|docs|refactor)\/[^`]+)`/.exec(next)?.[1];
  const order = branch === undefined ? -1 : text.indexOf(`\`${branch}\` (`);
  if (order < 0) return;
  const named = text.slice(order + branch.length + 4).split('\n')[0];
  const isSetting = BUILDS.some((name) => name !== 'none' && named.startsWith(`${name} / `));
  if (isSetting && !named.startsWith(`${claude} / ${antigravity})`)) {
    throw new Error(`${file}: the build order gives ${branch} another setting than the plan block (${GUIDE})`);
  }
}

/** The plan block of one plan file: `{ index, status, next, mockups, build, gemini }`. Throws with the file's name when it is wrong. */
export function parsePlan(text, file) {
  const block = /<!--\s*plan\s*\n([\s\S]*?)-->/.exec(text);
  if (!block) throw new Error(`${file}: no <!-- plan … --> block`);
  const fields = {};
  for (const line of block[1].split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const at = line.indexOf(':');
    const key = at < 0 ? '' : line.slice(0, at).trim();
    if (!FIELDS.includes(key)) throw new Error(`${file}: unknown line in the plan block: ${line.trim()}`);
    fields[key] = line.slice(at + 1).trim();
  }
  for (const key of FIELDS) {
    if (!fields[key]) throw new Error(`${file}: the plan block has no ${key}`);
  }
  const status = STATUSES.find((s) => s.toLowerCase() === fields.status.toLowerCase());
  if (!status) {
    throw new Error(
      `${file}: status "${fields.status}" is not one of ${STATUSES.join(', ')} (a done plan moves to docs/history)`,
    );
  }
  if (!['yes', 'no'].includes(fields.mockups.toLowerCase())) throw new Error(`${file}: mockups must be yes or no`);
  checkSettings(fields, status, text, file);
  // The prose status line, when there is one, must say the same.
  const prose = /^Status: \*\*([^*]+)\*\*/m.exec(text);
  if (prose && prose[1].trim().toLowerCase() !== status.toLowerCase()) {
    throw new Error(`${file}: the plan block says ${status} but the Status line says ${prose[1].trim()}`);
  }
  const { index, next, build, gemini } = fields;
  return { index, status, next, mockups: fields.mockups.toLowerCase() === 'yes', build, gemini };
}

/** The list, grouped by status. `plans` are `{ path, index, status, next, mockups, build, gemini }`, `path` relative to docs/plans. */
export function renderList(plans) {
  const setting = (value) => (value === 'none' ? 'no PR' : value);
  const entry = (p) =>
    [
      `- ${p.index} (docs/plans/${p.path})`,
      `  Next: ${p.next}`,
      `  Claude: ${setting(p.build)} | Antigravity: ${setting(p.gemini)} | Mockups: ${p.mockups ? 'yes' : 'no'}`,
    ].join('\n');
  return STATUSES.flatMap((status) => {
    const group = plans.filter((p) => p.status === status).sort((a, b) => a.path.localeCompare(b.path));
    return group.length === 0 ? [] : [`${status} (${String(group.length)})`, ...group.map(entry)];
  }).join('\n\n');
}

/** Every plan file, relative to docs/plans. */
export function planFiles(dir = PLANS_DIR) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'README.md') out.push(entry.name);
    if (entry.isDirectory() && existsSync(join(dir, entry.name, 'README.md'))) out.push(`${entry.name}/README.md`);
  }
  return out.sort();
}

/** Every plan with what its block says. Throws one error that names every plan whose block is wrong. */
export function readPlans(dir = PLANS_DIR) {
  const plans = [];
  const wrong = [];
  for (const path of planFiles(dir)) {
    try {
      plans.push({ path, ...parsePlan(readFileSync(join(dir, path), 'utf8'), `docs/plans/${path}`) });
    } catch (error) {
      wrong.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (wrong.length > 0) throw new Error(wrong.join('\n'));
  return plans;
}

if (isMain(import.meta.url)) {
  try {
    const plans = readPlans();
    console.log(
      process.argv.includes('--check')
        ? `plans: the blocks of all ${String(plans.length)} are right.`
        : renderList(plans),
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
