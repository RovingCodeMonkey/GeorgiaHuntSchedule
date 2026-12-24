/**
 * Processes and ports, per platform: who listens on a port, a process's command line, and
 * stopping a process with everything it started. Plain Node, no dependencies.
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WINDOWS = process.platform === 'win32';

/** True when the module at `moduleUrl` is the script node was started with (not imported by another). */
export function isMain(moduleUrl) {
  const started = process.argv[1];
  return started !== undefined && normalizePath(fileURLToPath(moduleUrl)) === normalizePath(resolve(started));
}

/** Blocks for `ms` milliseconds (these are short command-line tools; nothing else runs meanwhile). */
export function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** True while a process with this id exists (a process we may not signal still exists). */
export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

/**
 * A path or command line in one spelling, for "does this command line mention this folder":
 * forward slashes, file URLs as paths, and on Windows lower case (paths there ignore case).
 */
export function normalizePath(text, platform = process.platform) {
  const slashes = text
    .replaceAll('\\', '/')
    .replaceAll('%20', ' ')
    .replace(/file:\/\/\/?/gi, '');
  const trimmed = slashes.length > 1 ? slashes.replace(/\/+$/, '') : slashes;
  return platform === 'win32' ? trimmed.toLowerCase() : trimmed;
}

/**
 * Whether a command line belongs to this checkout: it names a file inside it (its node_modules,
 * a script). For the main checkout, a file inside one of its worktrees doesn't count: any of `worktrees`
 * (their folders, from `worktreesOf`), or one git has forgotten in the two folders worktrees are made in.
 */
export function commandInCheckout(
  commandLine,
  checkout,
  { main = false, worktrees = [], platform = process.platform } = {},
) {
  if (!commandLine) return false;
  const line = normalizePath(commandLine, platform);
  const dir = `${normalizePath(checkout, platform)}/`;
  if (!line.includes(dir)) return false;
  if (!main) return true;
  const others = worktrees.map((other) => `${normalizePath(other, platform)}/`).filter((other) => other !== dir);
  return ![`${dir}.claude/worktrees/`, `${dir}.worktrees/`, ...others].some((other) => line.includes(other));
}

/** The listening TCP sockets in `netstat -ano` output (Windows), as { port, pid }. */
export function parseNetstat(text) {
  const found = new Map();
  for (const line of text.split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    // TCP  <local>  <foreign>  <state>  <pid>; a listening socket's foreign address is port 0.
    // The state's name is translated on some Windows installs, so it isn't read.
    if (cols.length < 5 || cols[0] !== 'TCP' || !/:0$/.test(cols[2])) continue;
    const port = Number(cols[1].slice(cols[1].lastIndexOf(':') + 1));
    const pid = Number(cols[4]);
    if (Number.isInteger(port) && port > 0 && Number.isInteger(pid) && pid > 0)
      found.set(`${port}:${pid}`, { port, pid });
  }
  return [...found.values()];
}

/** The listening sockets in `lsof -nP -iTCP -sTCP:LISTEN -Fpn` output, as { port, pid }. */
export function parseLsof(text) {
  const found = new Map();
  let pid = 0;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid > 0) {
      const port = Number(line.slice(line.lastIndexOf(':') + 1));
      if (Number.isInteger(port) && port > 0) found.set(`${port}:${pid}`, { port, pid });
    }
  }
  return [...found.values()];
}

/** Every listening TCP socket on this machine, as { port, pid }. Empty when the tool is missing. */
export function listeners() {
  try {
    if (WINDOWS)
      return parseNetstat(
        execFileSync('netstat', ['-ano'], {
          encoding: 'utf8',
          windowsHide: true,
        }),
      );
    return parseLsof(
      execFileSync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    );
  } catch (err) {
    // lsof exits with 1 when nothing listens; its output is still there.
    if (typeof err?.stdout === 'string') return WINDOWS ? parseNetstat(err.stdout) : parseLsof(err.stdout);
    return [];
  }
}

/** Who listens on each of these ports: port → pids. */
export function listenersOn(ports) {
  const wanted = new Set(ports);
  const byPort = new Map(ports.map((p) => [p, []]));
  for (const { port, pid } of listeners()) if (wanted.has(port)) byPort.get(port).push(pid);
  return byPort;
}

/** "<pid>\t<command line>" lines (both tools are asked for that shape) → pid → command line. */
export function parseCommandLines(text) {
  const lines = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (match) lines.set(Number(match[1]), match[2].trim());
  }
  return lines;
}

/** The command lines of these processes (pid → text); a process that has gone, or that we can't read, is left out. */
export function commandLines(pids) {
  const ids = [...new Set(pids)].filter((pid) => Number.isInteger(pid) && pid > 0);
  if (ids.length === 0) return new Map();
  try {
    if (WINDOWS) {
      const filter = ids.map((pid) => `ProcessId=${pid}`).join(' OR ');
      const script = `Get-CimInstance Win32_Process -Filter '${filter}' | ForEach-Object { [string]$_.ProcessId + [char]9 + $_.CommandLine }`;
      return parseCommandLines(
        execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
          encoding: 'utf8',
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'ignore'],
        }),
      );
    }
    return parseCommandLines(
      execFileSync('ps', ['-o', 'pid=,args=', '-p', ids.join(',')], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    );
  } catch (err) {
    // ps exits with 1 when some of the processes have gone; the rest are still listed.
    return typeof err?.stdout === 'string' ? parseCommandLines(err.stdout) : new Map();
  }
}

/** Every process on this machine (pid → command line), in one call. Empty when the tool is missing. */
export function allCommandLines() {
  try {
    if (WINDOWS) {
      const script =
        'Get-CimInstance Win32_Process | ForEach-Object { [string]$_.ProcessId + [char]9 + $_.CommandLine }';
      return parseCommandLines(
        execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
          encoding: 'utf8',
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'ignore'],
        }),
      );
    }
    return parseCommandLines(execFileSync('ps', ['-A', '-o', 'pid=,args='], { encoding: 'utf8' }));
  } catch {
    return new Map();
  }
}

/**
 * Whether a command line is one of the servers the root scripts start (or their launchers):
 * with-ports.mjs, concurrently, the API under tsx (dev or an e2e server), the built API
 * (`npm start`), Vite (not a build), and Playwright's test runner.
 */
export function isServerCommand(commandLine, platform = process.platform) {
  const line = normalizePath(commandLine, platform).toLowerCase();
  if (line.includes('scripts/with-ports.mjs')) return true;
  if (line.includes('/node_modules/concurrently/')) return true;
  if (/\/node_modules\/tsx\/.*(src\/index\.ts|e2e\/support\/(public|admin)-server\.ts)/.test(line)) return true;
  if (/\/node_modules\/vite\/bin\/vite\.js/.test(line) && !/vite\.js"?\s+build\b/.test(line)) return true;
  if (isBuiltApi(line)) return true;
  return /\/node_modules\/(@playwright\/test|playwright)\/cli\.js/.test(line);
}

/**
 * The built API as `npm start` runs it: `node dist/index.js` (from API/, so the path is relative)
 * or `node <…>/API/dist/index.js`. Never a package's own `node_modules/<pkg>/dist/index.js`.
 */
function isBuiltApi(line) {
  const match = /(?:^|[\s"/])node(?:\.exe)?"?\s+(?:-\S+\s+)*"?((?:[^\s"]*\/)?)dist\/index\.js(?=["\s]|$)/i.exec(line);
  if (!match) return false;
  const folder = match[1] ?? '';
  return folder === '' || (/(^|\/)api\/$/i.test(folder) && !folder.includes('/node_modules/'));
}

/** A server command whose script path is relative (`node dist/index.js`): it can't name its checkout. */
export function isRelativeServerCommand(commandLine, platform = process.platform) {
  if (!commandLine || !isServerCommand(commandLine, platform)) return false;
  const line = normalizePath(commandLine, platform);
  return isBuiltApi(line) && !/(?:^|[\s"])(?:[a-z]:)?\/[^\s"]*dist\/index\.js/i.test(line);
}

/** Waits up to `ms` for every one of these processes to be gone. True if they all went. */
export function waitGone(pids, ms) {
  const until = Date.now() + ms;
  for (;;) {
    if (pids.every((pid) => !isAlive(pid))) return true;
    if (Date.now() >= until) return false;
    sleepSync(100);
  }
}

/**
 * Stops a process and everything it started. Windows: `taskkill /T /F` (the tree as it stands).
 * Elsewhere: SIGTERM to its process group (or the process, if it leads none), SIGKILL after `graceMs`.
 */
export function killTree(pid, { graceMs = 5000 } = {}) {
  if (!isAlive(pid)) return;
  if (WINDOWS) {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch {
      // Already gone, or not ours to stop: isAlive below tells the caller.
    }
    waitGone([pid], 2000);
    return;
  }
  const signal = (sig) => {
    try {
      process.kill(-pid, sig);
    } catch {
      try {
        process.kill(pid, sig);
      } catch {
        // Gone.
      }
    }
  };
  // The group outlives its leader while any member runs.
  const running = () => isAlive(pid) || isAlive(-pid);
  signal('SIGTERM');
  const until = Date.now() + graceMs;
  while (running() && Date.now() < until) sleepSync(100);
  if (running()) signal('SIGKILL');
}
