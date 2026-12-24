/**
 * Stops the servers a checkout of this repository has running, including leftovers.
 *   npm run stop                  this checkout's
 *   npm run stop -- --all         every checkout's: the main one and every worktree, also ones
 *                                 without a slot yet (servers started before the ports change)
 *   npm run stop -- --list        what each checkout has running; stops nothing
 *   node scripts/stop.mjs --session-end
 *                                 the Claude Code SessionEnd hook: the session's worktree only (never
 *                                 the main checkout); GA_KEEP_SERVERS=1 skips it
 *
 * First the launchers in the run files (with-ports.mjs, each with its whole tree), then any server
 * process whose command line runs files inside the checkout (isServerCommand), then whatever still
 * listens on the checkout's ports, if its command line is inside the checkout (or is a server run
 * with a relative path, as `npm start` runs `node dist/index.js`, which can't name its checkout but
 * holds one of this checkout's own ports). A port held by anything else is reported, never stopped.
 */
import { existsSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { checkoutOf, portsFor, readSlots, stateDir, updateRegistry, worktreeFolders, worktreesOf } from './ports.mjs';
import {
  allCommandLines,
  commandInCheckout,
  isAlive,
  isMain,
  isRelativeServerCommand,
  isServerCommand,
  killTree,
  listeners,
  normalizePath,
  waitGone,
} from './proc.mjs';

const WINDOWS = process.platform === 'win32';
const say = (line) => process.stdout.write(`${line}\n`);
const sameDir = (a, b) => normalizePath(a) === normalizePath(b);

/** The run files (one per launcher), with their path. */
function runFiles(state) {
  const dir = join(state, 'run');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .flatMap((name) => {
      const file = join(dir, name);
      try {
        return [{ file, ...JSON.parse(readFileSync(file, 'utf8')) }];
      } catch {
        return [{ file, pid: 0 }];
      }
    });
}

function remove(file) {
  try {
    unlinkSync(file);
  } catch {
    // Already gone.
  }
}

/** Run files whose launcher has gone, or whose checkout no longer exists, are deleted. */
function pruneRunFiles(state) {
  for (const run of runFiles(state)) {
    if (!run.pid || !isAlive(run.pid) || !run.checkout || !existsSync(run.checkout)) remove(run.file);
  }
}

/** Every process's command line and every listening socket, read once. */
function snapshot() {
  return { lines: allCommandLines(), listening: listeners() };
}

/** The ports of these slots, plus any a run file recorded (explicit overrides). */
export function portsOf(slots, runs) {
  const ports = new Set(slots.flatMap((slot) => (slot === null ? [] : Object.values(portsFor(slot)))));
  for (const run of runs)
    for (const port of Object.values(run.ports ?? {})) if (Number.isInteger(port)) ports.add(port);
  return ports;
}

/** Stops a launcher and its tree: POSIX lets it clean up (SIGTERM) first; Windows ends the tree. */
function stopLauncher(run) {
  if (WINDOWS) {
    killTree(run.pid);
    return;
  }
  try {
    process.kill(run.pid, 'SIGTERM');
  } catch {
    return;
  }
  if (waitGone([run.pid], 8000)) return;
  for (const target of [-run.childPid, run.pid]) {
    try {
      process.kill(target, 'SIGKILL');
    } catch {
      // Gone.
    }
  }
}

/**
 * Stops what a scope has running. A scope is a folder (`dir`; `main` leaves its `worktrees` out),
 * its run files and its ports.
 */
function stopScope(scope) {
  let stopped = 0;
  let snap = snapshot();

  // 1. Launchers, if the pid still is one (pids get reused).
  for (const run of scope.runs) {
    const line = snap.lines.get(run.pid);
    if (line?.includes('with-ports.mjs')) {
      say(`stopping ${run.command ?? 'a server'} in ${run.checkout} (pid ${run.pid})`);
      stopLauncher(run);
      stopped += 1;
    }
    remove(run.file);
  }

  // 2. Servers left without a launcher (started before the launcher existed, or orphaned).
  for (const { pid, line } of orphanServers(snap.lines, scope, process.pid)) {
    if (!isAlive(pid)) continue;
    say(`stopping pid ${pid}: ${line}`);
    killTree(pid);
    stopped += 1;
  }

  // 3. Whatever still listens on the scope's ports.
  if (stopped > 0) snap = snapshot();
  const holders = portHolders(snap.listening, snap.lines, scope);
  for (const { port, pid, line } of holders.stop) {
    say(`stopping pid ${pid} on port ${port}: ${line}`);
    killTree(pid);
    stopped += 1;
  }
  for (const { port, pid, line } of holders.leave) {
    say(
      `port ${port} is held by pid ${pid}, which isn't ${scope.whose}; left alone: ${line ?? '(command line not readable)'}`,
    );
  }
  if (stopped === 0) say(`Nothing of ${scope.whose} was running.`);
}

/** Server processes (pid → command line) that run files inside the scope's folder; never this process. */
export function orphanServers(lines, scope, selfPid, platform = process.platform) {
  return [...lines]
    .filter(
      ([pid, line]) =>
        pid !== selfPid &&
        isServerCommand(line, platform) &&
        commandInCheckout(line, scope.dir, { main: scope.main, worktrees: scope.worktrees, platform }),
    )
    .map(([pid, line]) => ({ pid, line }));
}

/**
 * Who listens on the scope's ports: to stop when the command line runs files inside the scope's
 * folder, or is a server with a relative path (`node dist/index.js` from `npm start`, which can't
 * name its folder) on one of the scope's own ports; anything else is left alone and reported.
 */
export function portHolders(listening, lines, scope, platform = process.platform) {
  const stop = [];
  const leave = [];
  for (const { port, pid } of listening) {
    if (!scope.ports.has(port)) continue;
    const line = lines.get(pid);
    const ours =
      commandInCheckout(line, scope.dir, { main: scope.main, worktrees: scope.worktrees, platform }) ||
      isRelativeServerCommand(line, platform);
    (ours ? stop : leave).push({ port, pid, line });
  }
  return { stop, leave };
}

/** What each checkout has running: launchers, servers without one, and who holds its ports. */
function list(state, here) {
  const snap = snapshot();
  const mainDir = dirname(here.commonDir);
  const runs = runFiles(state);
  const checkouts = [
    { dir: mainDir, main: true, slot: 0, worktrees: worktreesOf(here).map(({ dir }) => dir) },
    ...Object.entries(readSlots(here)).map(([dir, slot]) => ({
      dir,
      main: false,
      slot,
    })),
  ];
  for (const checkout of checkouts) {
    const exists = existsSync(checkout.dir);
    say(
      `${checkout.dir} (${checkout.main ? 'main checkout' : 'worktree'}, slot ${checkout.slot}${exists ? '' : ', folder gone'})`,
    );
    const own = runs.filter((run) => run.checkout && sameDir(run.checkout, checkout.dir));
    for (const run of own) say(`  running: ${run.command} (pid ${run.pid}, since ${run.started})`);
    const servers = orphanServers(snap.lines, checkout, process.pid);
    if (servers.length > 0) say(`  server processes: ${servers.map(({ pid }) => pid).join(', ')}`);
    const ports = portsOf([checkout.slot], own);
    for (const { port, pid } of [...snap.listening].sort((a, b) => a.port - b.port)) {
      if (!ports.has(port)) continue;
      const line = snap.lines.get(pid);
      const owner = commandInCheckout(line, checkout.dir, {
        main: checkout.main,
        worktrees: checkout.worktrees,
      })
        ? 'this checkout'
        : commandInCheckout(line, mainDir)
          ? 'another checkout of this repository'
          : 'not this repository';
      say(`  port ${port}: pid ${pid} (${owner})`);
    }
  }
}

/** The hook's JSON on stdin names the session's folder; without it, the current folder. */
export function sessionFolder() {
  if (process.stdin.isTTY) return process.cwd();
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    return typeof input?.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
  } catch {
    return process.cwd();
  }
}

function main() {
  const args = new Set(process.argv.slice(2));
  const sessionEnd = args.has('--session-end');
  if (sessionEnd && process.env.GA_KEEP_SERVERS === '1') return;

  const here = checkoutOf(sessionEnd ? sessionFolder() : process.cwd());
  if (!here) {
    if (!sessionEnd) say('Not inside a git checkout of this repository.');
    return;
  }
  // The owner may leave the main checkout's servers running on purpose.
  if (sessionEnd && here.main) return;

  const state = stateDir(here);
  pruneRunFiles(state);
  if (args.has('--list')) {
    list(state, here);
    return;
  }
  const slots = updateRegistry(here).slots; // also drops removed worktrees
  const runs = runFiles(state);
  if (args.has('--all')) {
    // The whole repository: its folder with every worktree in it, every slot's ports.
    stopScope({
      dir: dirname(here.commonDir),
      main: false,
      whose: 'this repository',
      runs,
      ports: portsOf([0, ...Object.values(slots)], runs),
    });
    return;
  }
  const slot = here.main ? 0 : (slots[normalizePath(here.dir)] ?? null);
  const own = runs.filter((run) => run.checkout && sameDir(run.checkout, here.dir));
  stopScope({
    dir: here.dir,
    main: here.main,
    worktrees: worktreeFolders(here),
    whose: 'this checkout',
    runs: own,
    ports: portsOf([slot], own),
  });
}

if (isMain(import.meta.url)) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    // The SessionEnd hook must never fail the session's exit.
    process.exit(process.argv.includes('--session-end') ? 0 : 1);
  }
}
