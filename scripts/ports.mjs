/**
 * Ports per checkout. The main checkout is slot 0 and keeps the usual ports (API 3000, Vite 5173,
 * e2e 3200 and 3100). Each worktree gets a slot from 1 to 99 for life, a block of ten ports from
 * 4000 (slot 1: 4010–4014), kept in a registry beside the shared .git folder:
 * .git/ga-hunts/slots.json. An explicit PORT, WEB_PORT, … always wins; GA_SLOT pins a slot.
 *   npm run ports        this checkout's slot, ports and what listens on them
 */
import { execFileSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { commandInCheckout, commandLines, isMain, listenersOn, normalizePath, sleepSync } from './proc.mjs';

export const MAX_SLOT = 99;

/** The ports' names, as `with-ports.mjs --ports` takes them. */
export const PORT_NAMES = ['api', 'web', 'preview', 'e2ePublic', 'e2eAdmin'];

const MAIN_PORTS = {
  api: 3000,
  web: 5173,
  preview: 4173,
  e2ePublic: 3200,
  e2eAdmin: 3100,
};

/** The ports of a slot: slot 0 is the main checkout's, slot n is 4000 + 10n … + 4. */
export function portsFor(slot) {
  if (slot === 0) return { ...MAIN_PORTS };
  const base = 4000 + 10 * slot;
  return {
    api: base,
    web: base + 1,
    preview: base + 2,
    e2ePublic: base + 3,
    e2eAdmin: base + 4,
  };
}

/** A slot from GA_SLOT, or null when it isn't set; anything but 0–99 is an error. */
export function pinnedSlot(env = process.env) {
  const text = env.GA_SLOT?.trim();
  if (!text) return null;
  const slot = Number(text);
  if (!Number.isInteger(slot) || slot < 0 || slot > MAX_SLOT) {
    throw new Error(`GA_SLOT must be a whole number from 0 to ${MAX_SLOT}, not "${text}"`);
  }
  return slot;
}

/**
 * The registry with `dir` in it: its slot kept, or the lowest free one taken. Entries whose folder
 * is gone are dropped first, so a removed worktree's slot is reused. Pure: `exists` checks folders.
 */
export function allocate(registry, dir, exists) {
  const slots = Object.fromEntries(
    Object.entries(registry.slots ?? {}).filter(([path]) => path === dir || exists(path)),
  );
  if (slots[dir] === undefined) {
    const taken = new Set(Object.values(slots));
    let free = 1;
    while (taken.has(free)) free += 1;
    if (free > MAX_SLOT) throw new Error(`Every worktree slot (1–${MAX_SLOT}) is taken: remove old worktrees`);
    slots[dir] = free;
  }
  return { slots };
}

/** The environment a server command needs: explicit values win, the rest come from the slot. */
export function portEnv(slot, env = process.env) {
  const ports = portsFor(slot);
  const given = (key, fallback) => {
    const value = env[key]?.trim();
    return value ? value : String(fallback);
  };
  const port = given('PORT', ports.api);
  return {
    GA_SLOT: String(slot),
    PORT: port,
    WEB_PORT: given('WEB_PORT', ports.web),
    WEB_PREVIEW_PORT: given('WEB_PREVIEW_PORT', ports.preview),
    API_URL: given('API_URL', `http://localhost:${port}`),
    E2E_PUBLIC_PORT: given('E2E_PUBLIC_PORT', ports.e2ePublic),
    E2E_ADMIN_PORT: given('E2E_ADMIN_PORT', ports.e2eAdmin),
  };
}

/** The ports a command will really use (after overrides), by name. */
export function resolvedPorts(env) {
  return {
    api: Number(env.PORT),
    web: Number(env.WEB_PORT),
    preview: Number(env.WEB_PREVIEW_PORT),
    e2ePublic: Number(env.E2E_PUBLIC_PORT),
    e2eAdmin: Number(env.E2E_ADMIN_PORT),
  };
}

/**
 * The checkout holding `cwd`: its folder, whether it is the main checkout, and the shared .git
 * folder (where the registry lives). null outside a git repository.
 */
export function checkoutOf(cwd = process.cwd()) {
  try {
    const out = execFileSync(
      'git',
      ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel'],
      {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      },
    );
    const [gitDir, commonDir, top] = out
      .trim()
      .split(/\r?\n/)
      .map((line) => resolve(line.trim()));
    if (!gitDir || !commonDir || !top) return null;
    return {
      dir: top,
      main: normalizePath(gitDir) === normalizePath(commonDir),
      commonDir,
    };
  } catch {
    return null;
  }
}

/** The worktrees in `git worktree list --porcelain` output. `locked` is the lock's reason ('' without one), or null. */
export function parseWorktrees(text) {
  return text
    .split(/\r?\n\r?\n/)
    .map((block) => block.split(/\r?\n/))
    .filter(([first]) => first?.startsWith('worktree '))
    .map((lines) => {
      const field = (name) =>
        lines.find((line) => line === name || line.startsWith(`${name} `))?.slice(name.length + 1);
      return {
        dir: resolve(field('worktree')),
        branch: field('branch')?.replace(/^refs\/heads\//, '') ?? null,
        locked: field('locked') ?? null,
      };
    });
}

/** Every checkout of this repository, the main one first. Empty when git can't say. */
export function worktreesOf(checkout) {
  try {
    const options = { cwd: checkout.dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true };
    return parseWorktrees(execFileSync('git', ['worktree', 'list', '--porcelain'], options));
  } catch {
    return [];
  }
}

/** The folders `commandInCheckout` needs to tell the main checkout's programs from its worktrees'. */
export function worktreeFolders(checkout) {
  return checkout.main ? worktreesOf(checkout).map(({ dir }) => dir) : [];
}

/** Where this repository keeps slots and run files: <shared .git>/ga-hunts. */
export function stateDir(checkout) {
  return join(checkout.commonDir, 'ga-hunts');
}

const registryKey = (dir) => normalizePath(dir);

function readRegistry(file) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    return data && typeof data.slots === 'object' && data.slots !== null ? data : { slots: {} };
  } catch {
    return { slots: {} };
  }
}

/** Runs `fn` holding the registry's lock file (created exclusively; a lock older than 30 s is stale). */
function withLock(dir, fn) {
  const lock = join(dir, 'slots.lock');
  const until = Date.now() + 5000;
  for (;;) {
    try {
      closeSync(openSync(lock, 'wx'));
      break;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      try {
        if (Date.now() - statSync(lock).mtimeMs > 30_000) unlinkSync(lock);
      } catch {
        // Released meanwhile.
      }
      if (Date.now() > until)
        throw new Error(`The port registry is locked (${lock}); delete the file if no command is running`);
      sleepSync(50);
    }
  }
  try {
    return fn();
  } finally {
    try {
      unlinkSync(lock);
    } catch {
      // Already gone.
    }
  }
}

/** Reads the registry, lets `change` rewrite it, and saves it (pruned), under the lock. Returns the saved registry. */
export function updateRegistry(checkout, change = (registry) => registry) {
  const dir = stateDir(checkout);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'slots.json');
  return withLock(dir, () => {
    const before = readRegistry(file);
    const pruned = {
      slots: Object.fromEntries(Object.entries(before.slots).filter(([path]) => existsSync(path))),
    };
    const after = change(pruned);
    const text = `${JSON.stringify(after, null, 2)}\n`;
    if (text !== `${JSON.stringify(before, null, 2)}\n`) {
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, text);
      renameSync(temp, file);
    }
    return after;
  });
}

/** The registry as it stands, without taking a slot. */
export function readSlots(checkout) {
  return readRegistry(join(stateDir(checkout), 'slots.json')).slots;
}

/**
 * This checkout's slot: GA_SLOT if set, 0 for the main checkout (or outside git), else the
 * worktree's slot in the registry, taken now if it has none.
 */
export function slotFor(checkout, env = process.env) {
  const pinned = pinnedSlot(env);
  if (pinned !== null) return pinned;
  if (!checkout || checkout.main) return 0;
  const key = registryKey(checkout.dir);
  const registry = updateRegistry(checkout, (current) => allocate(current, key, existsSync));
  return registry.slots[key];
}

const LABELS = {
  api: 'API',
  web: 'Web (npm run dev)',
  preview: 'Web (vite preview)',
  e2ePublic: 'e2e public API',
  e2eAdmin: 'e2e staff API',
};

/** One line per port: its URL and who listens on it (this checkout's or something else). */
export function describePorts(checkout, ports, { main }) {
  const holders = listenersOn(Object.values(ports));
  const lines = commandLines([...holders.values()].flat());
  const worktrees = main ? worktreeFolders(checkout) : [];
  return PORT_NAMES.map((name) => {
    const port = ports[name];
    const host = name.startsWith('e2e') ? '127.0.0.1' : 'localhost';
    const pids = holders.get(port) ?? [];
    const who =
      pids.length === 0
        ? 'free'
        : pids
            .map((pid) => {
              const owner = commandInCheckout(lines.get(pid), checkout.dir, {
                main,
                worktrees,
              })
                ? 'this checkout'
                : 'not this checkout';
              return `in use by pid ${pid} (${owner})`;
            })
            .join(', ');
    return `  ${LABELS[name].padEnd(20)} http://${host}:${port}  ${who}`;
  });
}

function main() {
  const checkout = checkoutOf();
  if (!checkout) {
    process.stdout.write('Not inside a git checkout: the usual ports (slot 0).\n');
    return;
  }
  const slot = slotFor(checkout);
  const env = portEnv(slot);
  const kind = checkout.main ? 'main checkout' : 'worktree';
  process.stdout.write(`${checkout.dir} (${kind}, slot ${slot})\n`);
  process.stdout.write(`${describePorts(checkout, resolvedPorts(env), { main: checkout.main }).join('\n')}\n`);
  process.stdout.write(
    "Stop this checkout's servers with npm run stop; every checkout's with npm run stop -- --all.\n",
  );
}

if (isMain(import.meta.url)) main();
