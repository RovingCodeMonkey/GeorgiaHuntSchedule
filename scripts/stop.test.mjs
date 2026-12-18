import assert from 'node:assert/strict';
import { test } from 'node:test';
import { portsFor } from './ports.mjs';
import { orphanServers, portHolders, portsOf } from './stop.mjs';

const win = 'win32';
const MAIN = 'D:\\r';
const TREE = 'D:\\r\\.claude\\worktrees\\fix-x';
const tree = { dir: TREE, main: false, ports: new Set([4270, 4271, 4272, 4273, 4274]) };
const main = { dir: MAIN, main: true, ports: new Set([3000, 5173]) };

const TREE_API = `node ${TREE}\\node_modules\\tsx\\dist\\cli.mjs watch src/index.ts`;
const MAIN_VITE = `node ${MAIN}\\node_modules\\vite\\bin\\vite.js --port 5173`;
const TREE_LAUNCHER = `node ${TREE}\\scripts\\with-ports.mjs --ports api -- npm start`;
const OTHER_REPO_API = 'node E:\\other\\node_modules\\tsx\\dist\\cli.mjs watch src/index.ts';
const EDITOR = `node ${TREE}\\node_modules\\typescript\\lib\\tsserver.js`;
const SELF = `node ${TREE}\\scripts\\with-ports.mjs --ports api -- npm run stop`;

test('ports: every slot’s five, plus ports a run file recorded; no slot, no ports', () => {
  const ports = portsOf([27], [{ ports: { api: 9123, web: 'x' } }]);
  for (const port of Object.values(portsFor(27))) assert.ok(ports.has(port));
  assert.ok(ports.has(9123));
  assert.equal(ports.size, 6);
  assert.equal(portsOf([null], []).size, 0);
});

test('servers without a launcher: this checkout’s own, never this process, editors or other folders', () => {
  const lines = new Map([
    [10, TREE_API],
    [11, TREE_LAUNCHER],
    [12, OTHER_REPO_API],
    [13, EDITOR],
    [14, MAIN_VITE],
    [99, SELF],
  ]);
  assert.deepEqual(
    orphanServers(lines, tree, 99, win).map(({ pid }) => pid),
    [10, 11],
  );
  // The main checkout never claims a worktree's servers, and a worktree never the main one's.
  assert.deepEqual(
    orphanServers(lines, main, 99, win).map(({ pid }) => pid),
    [14],
  );
});

test('port holders: this checkout’s files, or npm start’s relative server on its own port; nothing else', () => {
  const lines = new Map([
    [20, TREE_API],
    [21, 'node dist/index.js'],
    [22, 'C:\\Program Files\\Postgres\\bin\\postgres.exe'],
    [23, OTHER_REPO_API],
    [24, 'node dist/index.js'],
    [25, MAIN_VITE],
  ]);
  const listening = [
    { port: 4270, pid: 20 },
    { port: 4271, pid: 21 },
    { port: 4272, pid: 22 },
    { port: 4273, pid: 23 },
    { port: 4274, pid: 26 }, // command line not readable
    { port: 8080, pid: 24 }, // not this checkout's port: never looked at
    { port: 5173, pid: 25 },
  ];
  const { stop, leave } = portHolders(listening, lines, tree, win);
  assert.deepEqual(
    stop.map(({ pid }) => pid),
    [20, 21],
  );
  assert.deepEqual(
    leave.map(({ pid }) => pid),
    [22, 23, 26],
  );

  const forMain = portHolders(listening, lines, main, win);
  assert.deepEqual(
    forMain.stop.map(({ pid }) => pid),
    [25],
  );
  assert.deepEqual(forMain.leave, []);
});
