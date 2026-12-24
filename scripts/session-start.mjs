/**
 * Claude Code's SessionStart hook (.claude/settings.json): a few facts a session otherwise finds out by a mistake. What it
 * prints goes into the session's context, so it stays short.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkoutOf, portsFor, readSlots } from './ports.mjs';
import { isMain, normalizePath } from './proc.mjs';
import { sessionFolder } from './stop.mjs';

/** The lines for a checkout: its branch, its ports, and what must happen before any work. */
export function facts({ dir, main, branch, slot, installed }) {
  const ports = slot === null ? 'none yet (taken by the first server command)' : String(slot);
  const lines = [`Checkout: ${dir}, branch ${branch || '(none)'}, port slot ${ports}.`];
  if (slot !== null) lines[0] += ` API :${String(portsFor(slot).api)}, Web :${String(portsFor(slot).web)}.`;
  if (main || branch === 'main')
    lines.push('Start a worktree before changing any file: edits and commits on main are refused.');
  else if (!installed) lines.push('node_modules is missing: run `npm ci` before any other npm command.');
  return lines;
}

function run() {
  const checkout = checkoutOf(sessionFolder());
  if (!checkout) return;
  const { dir, main } = checkout;
  const branch = execFileSync('git', ['branch', '--show-current'], { cwd: dir, encoding: 'utf8' }).trim();
  const slot = main ? 0 : (readSlots(checkout)[normalizePath(dir)] ?? null);
  const installed = existsSync(join(dir, 'node_modules', '.package-lock.json'));
  process.stdout.write(`${facts({ dir, main, branch, slot, installed }).join('\n')}\n`);
}

if (isMain(import.meta.url)) {
  try {
    run();
  } catch (err) {
    process.stderr.write(`session-start: ${String(err)}\n`); // never in the way of a session
  }
}
