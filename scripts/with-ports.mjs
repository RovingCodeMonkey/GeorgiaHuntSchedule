/**
 * Runs a server command on this checkout's ports and owns everything it starts.
 *   node scripts/with-ports.mjs --ports api,web -- concurrently … "npm run dev -w API" "npm run dev -w Web"
 *
 * - Puts the slot's ports in the command's environment (PORT, WEB_PORT, WEB_PREVIEW_PORT, API_URL,
 *   E2E_PUBLIC_PORT, E2E_ADMIN_PORT, GA_SLOT; see ports.mjs), and GA_PARENT_PID: the servers stop
 *   by themselves once this process is gone, however it went.
 * - Checks the named ports are free first, and says who holds one that isn't.
 * - Writes a run file (.git/ga-hunts/run/<slot>-<pid>.json) for `npm run stop`, removed on exit.
 * - Stops the whole process tree when it stops (Ctrl+C, SIGTERM, a closed console) or the command ends.
 * - On Windows the command gets no console input, so Ctrl+C leaves no "Terminate batch job (Y/N)?"
 *   prompt waiting on the user's console (see the spawn below).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { checkoutOf, PORT_NAMES, portEnv, resolvedPorts, slotFor, stateDir, worktreeFolders } from './ports.mjs';
import { commandInCheckout, commandLines, isAlive, isMain, killTree, listenersOn } from './proc.mjs';

const WINDOWS = process.platform === 'win32';

/** `--ports a,b -- command…` → { names, command }. */
export function parseArgs(argv) {
  const split = argv.indexOf('--');
  const options = split === -1 ? [] : argv.slice(0, split);
  const command = split === -1 ? argv : argv.slice(split + 1);
  const names = [];
  for (let i = 0; i < options.length; i += 1) {
    if (options[i] === '--ports') names.push(...(options[++i] ?? '').split(',').filter(Boolean));
    else throw new Error(`Unknown option ${options[i]}`);
  }
  const unknown = names.filter((name) => !PORT_NAMES.includes(name));
  if (unknown.length > 0) throw new Error(`Unknown port name ${unknown.join(', ')} (known: ${PORT_NAMES.join(', ')})`);
  if (command.length === 0) throw new Error('No command given');
  return { names, command };
}

/** One argument for the shell the command runs in (cmd.exe on Windows, sh elsewhere). */
export function quoteArg(arg, platform = process.platform) {
  if (/^[\w@%+=:,./\\-]+$/.test(arg)) return arg;
  if (platform === 'win32') return `"${arg.replaceAll('"', '\\"')}"`;
  return `'${arg.replaceAll("'", "'\\''")}'`;
}

/**
 * The command's stdio. Windows: no console input. After Ctrl+C every batch wrapper in the tree
 * (npm.cmd, concurrently.cmd, tsx.cmd, vite.cmd) asks "Terminate batch job (Y/N)?"; given the
 * console it waits there alongside the shell the user types in, given none it reads end-of-file
 * and ends. The servers read no input, so only Vite's keyboard shortcuts are lost.
 */
export function childStdio(platform = process.platform) {
  return platform === 'win32' ? ['ignore', 'inherit', 'inherit'] : 'inherit';
}

/** Whether this machine lets us listen on `port` at `host`: 'free', 'busy' or 'reserved'. */
function probe(port, host) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE') resolve('busy');
      else if (err.code === 'EACCES') resolve('reserved');
      else resolve('free'); // e.g. no IPv6 on this machine
    });
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve('free')));
  });
}

async function portState(port) {
  for (const host of ['127.0.0.1', '::']) {
    const state = await probe(port, host);
    if (state !== 'free') return state;
  }
  return 'free';
}

const LABELS = {
  api: 'API',
  web: 'Vite',
  preview: 'Vite preview',
  e2ePublic: 'e2e public API',
  e2eAdmin: 'e2e staff API',
};

/** Every named port that isn't free, explained; empty when all are free. */
async function portProblems(names, ports, checkout) {
  const problems = [];
  for (const name of names) {
    const port = ports[name];
    const state = await portState(port);
    if (state === 'reserved') {
      problems.push(
        `Port ${port} (${LABELS[name]}) is reserved by Windows (see: netsh interface ipv4 show excludedportrange protocol=tcp).\n` +
          '  Pick another slot for this checkout: set GA_SLOT to a free slot number (1–99).',
      );
    } else if (state === 'busy') {
      const pids = listenersOn([port]).get(port) ?? [];
      const lines = commandLines(pids);
      const holders = pids.map((pid) => `  pid ${pid}: ${lines.get(pid) ?? '(command line not readable)'}`);
      const ours = pids.some((pid) =>
        commandInCheckout(lines.get(pid), checkout?.dir ?? '', {
          main: checkout?.main,
          worktrees: checkout ? worktreeFolders(checkout) : [],
        }),
      );
      problems.push(
        [
          `Port ${port} (${LABELS[name]}) is in use.`,
          ...holders,
          ours
            ? "  It is this checkout's: stop it with npm run stop."
            : "  It isn't this checkout's. npm run stop -- --all stops servers left by any checkout of this repository; anything else is left alone.",
        ].join('\n'),
      );
    }
  }
  return problems;
}

async function main() {
  const { names, command } = parseArgs(process.argv.slice(2));
  const checkout = checkoutOf();
  const slot = slotFor(checkout);
  const env = {
    ...process.env,
    ...portEnv(slot),
    GA_PARENT_PID: String(process.pid),
  };
  const ports = resolvedPorts(env);

  const problems = await portProblems(names, ports, checkout);
  if (problems.length > 0) {
    process.stderr.write(`${problems.join('\n')}\n`);
    process.exit(1);
  }
  const shown = names.map((name) => `${LABELS[name]} :${ports[name]}`).join(', ');
  process.stdout.write(`[ports] slot ${slot}${shown ? `: ${shown}` : ''} (npm run ports)\n`);

  const commandLine = command.map((arg) => quoteArg(arg)).join(' ');
  // POSIX: its own process group, so the whole tree can be signalled at once. Windows has no
  // groups to speak of; taskkill /T walks the tree instead.
  const child = spawn(commandLine, {
    shell: true,
    stdio: childStdio(),
    env,
    detached: !WINDOWS,
  });

  let runFile = null;
  if (checkout && child.pid !== undefined) {
    const dir = join(stateDir(checkout), 'run');
    mkdirSync(dir, { recursive: true });
    runFile = join(dir, `${slot}-${process.pid}.json`);
    const run = {
      pid: process.pid,
      childPid: child.pid,
      slot,
      checkout: checkout.dir,
      command: commandLine,
      ports,
      started: new Date().toISOString(),
    };
    writeFileSync(runFile, `${JSON.stringify(run, null, 2)}\n`);
  }
  const removeRunFile = () => {
    if (runFile === null) return;
    try {
      unlinkSync(runFile);
    } catch {
      // Already gone (npm run stop removes it too).
    }
    runFile = null;
  };

  /** What the command left running: the whole tree (Windows: as far as it still hangs together). */
  const sweep = (force) => {
    if (child.pid === undefined) return;
    if (WINDOWS) {
      if (isAlive(child.pid)) killTree(child.pid);
      return;
    }
    try {
      process.kill(-child.pid, force ? 'SIGKILL' : 'SIGTERM');
    } catch {
      // The group is empty.
    }
  };

  const exited = new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  let stopping = false;

  const stop = async (signal) => {
    if (stopping) return;
    stopping = true;
    if (WINDOWS) {
      // Ctrl+C reached every process in the console already; give them time to close cleanly.
      if (signal !== 'SIGINT') killTree(child.pid);
    } else if (child.pid !== undefined) {
      try {
        process.kill(-child.pid, signal === 'SIGINT' ? 'SIGINT' : 'SIGTERM');
      } catch {
        // Gone.
      }
    }
    const done = await Promise.race([exited, new Promise((resolve) => setTimeout(() => resolve(null), 5000))]);
    sweep(true);
    removeRunFile();
    const codes = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129, SIGBREAK: 149 };
    process.exit(done?.code ?? codes[signal] ?? 1);
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', ...(WINDOWS ? ['SIGBREAK'] : [])]) {
    process.on(signal, () => void stop(signal));
  }

  void exited.then(({ code, signal }) => {
    if (stopping) return;
    stopping = true;
    sweep(false);
    removeRunFile();
    process.exit(code ?? (signal ? 1 : 0));
  });

  // Last resort when exiting any other way: nothing of ours may outlive this process.
  process.on('exit', () => {
    removeRunFile();
    if (child.pid !== undefined && isAlive(child.pid)) sweep(true);
  });
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
