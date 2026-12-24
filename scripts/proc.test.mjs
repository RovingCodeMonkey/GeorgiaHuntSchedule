import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quoteArg, parseArgs } from './with-ports.mjs';
import {
  commandInCheckout,
  isRelativeServerCommand,
  isServerCommand,
  normalizePath,
  parseCommandLines,
  parseLsof,
  parseNetstat,
} from './proc.mjs';

// Recorded on Windows 10 (netstat -ano), trimmed.
const NETSTAT = `
Active Connections

  Proto  Local Address          Foreign Address        State           PID
  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1100
  TCP    127.0.0.1:4011         0.0.0.0:0              LISTENING       5678
  TCP    127.0.0.1:4011         127.0.0.1:50122        ESTABLISHED     5678
  TCP    127.0.0.1:50122        127.0.0.1:4011         ESTABLISHED     9000
  TCP    [::]:4010              [::]:0                 LISTENING       1234
  TCP    0.0.0.0:4010           0.0.0.0:0              LISTENING       1234
  TCP    [::1]:4014             [::]:0                 ABHÖREN         2222
  UDP    0.0.0.0:5353           *:*                                    3333
`;

test('netstat: listening TCP sockets, once per port and pid, whatever the state is called', () => {
  assert.deepEqual(parseNetstat(NETSTAT), [
    { port: 135, pid: 1100 },
    { port: 4011, pid: 5678 },
    { port: 4010, pid: 1234 },
    { port: 4014, pid: 2222 },
  ]);
});

// Recorded on Linux (lsof -nP -iTCP -sTCP:LISTEN -Fpn).
const LSOF = `p812
f3
n*:22
p4410
f21
n127.0.0.1:4011
p4402
f19
n*:4010
f20
n[::1]:4010
`;

test('lsof: listening sockets by pid', () => {
  assert.deepEqual(parseLsof(LSOF), [
    { port: 22, pid: 812 },
    { port: 4011, pid: 4410 },
    { port: 4010, pid: 4402 },
  ]);
});

test('command lines: "<pid> <text>" lines', () => {
  const lines = parseCommandLines('1234\tnode C:\\x\\vite.js\r\n  77 /usr/bin/node /w/x/src/index.ts\nnoise\n');
  assert.equal(lines.get(1234), 'node C:\\x\\vite.js');
  assert.equal(lines.get(77), '/usr/bin/node /w/x/src/index.ts');
  assert.equal(lines.size, 2);
});

test('paths compare in one spelling; Windows ignores case', () => {
  assert.equal(normalizePath('D:\\Projects\\Repo\\', 'win32'), 'd:/projects/repo');
  assert.equal(normalizePath('file:///D:/Projects/Repo/x.mjs', 'win32'), 'd:/projects/repo/x.mjs');
  assert.equal(normalizePath('/home/Me/repo/', 'linux'), '/home/Me/repo');
});

const MAIN = 'D:\\Projects\\Repo';
const WORKTREE = 'D:\\Projects\\Repo\\.claude\\worktrees\\ports';
const API_IN_WORKTREE =
  '"C:\\Program Files\\nodejs\\node.exe" --require D:\\Projects\\Repo\\.claude\\worktrees\\ports\\node_modules\\tsx\\dist\\preflight.cjs --import file:///D:/Projects/Repo/.claude/worktrees/ports/node_modules/tsx/dist/loader.mjs src/index.ts';
const VITE_IN_MAIN = '"C:\\Program Files\\nodejs\\node.exe" d:\\projects\\repo\\node_modules\\vite\\bin\\vite.js';

test('a command belongs to the checkout whose files it runs', () => {
  const win = { platform: 'win32' };
  assert.equal(commandInCheckout(API_IN_WORKTREE, WORKTREE, win), true);
  assert.equal(commandInCheckout(VITE_IN_MAIN, MAIN, { ...win, main: true }), true);
  assert.equal(commandInCheckout(VITE_IN_MAIN, WORKTREE, win), false);
  assert.equal(commandInCheckout(undefined, WORKTREE, win), false);
});

test("the main checkout never claims a worktree's server", () => {
  assert.equal(commandInCheckout(API_IN_WORKTREE, MAIN, { platform: 'win32', main: true }), false);
});

test('the main checkout knows worktrees made anywhere inside it, and ones git has forgotten', () => {
  const options = { platform: 'linux', main: true, worktrees: ['/w/repo', '/w/repo/tasks/a'] };
  const vite = (dir) => commandInCheckout(`node ${dir}/node_modules/vite/bin/vite.js`, '/w/repo', options);
  assert.equal(vite('/w/repo'), true);
  assert.equal(vite('/w/repo/tasks/a'), false);
  assert.equal(vite('/w/repo/.worktrees/gone'), false);
});

test('a sibling folder with the same prefix is not the checkout', () => {
  assert.equal(
    commandInCheckout('node /w/repo-old/node_modules/vite/bin/vite.js', '/w/repo', { platform: 'linux' }),
    false,
  );
});

test('server commands: launchers, the API under tsx, Vite, Playwright; not builds or other tools', () => {
  const win = 'win32';
  assert.equal(isServerCommand('node scripts/with-ports.mjs --ports api -- npm start', win), true);
  assert.equal(isServerCommand('node D:\\r\\node_modules\\concurrently\\dist\\bin\\concurrently.js', win), true);
  assert.equal(isServerCommand(API_IN_WORKTREE, win), true);
  assert.equal(isServerCommand('node D:\\r\\node_modules\\tsx\\dist\\cli.mjs watch src/index.ts', win), true);
  assert.equal(isServerCommand('node D:\\r\\node_modules\\tsx\\dist\\cli.mjs e2e/support/admin-server.ts', win), true);
  assert.equal(isServerCommand(VITE_IN_MAIN, win), true);
  assert.equal(isServerCommand('node D:\\r\\node_modules\\@playwright\\test\\cli.js test', win), true);
  assert.equal(isServerCommand('node D:\\r\\node_modules\\vite\\bin\\vite.js build', win), false);
  assert.equal(isServerCommand('node D:\\r\\node_modules\\tsx\\dist\\cli.mjs src/cli/seed.ts', win), false);
  assert.equal(isServerCommand('node D:\\r\\node_modules\\typescript\\lib\\tsserver.js', win), false);
  assert.equal(isServerCommand('node D:\\r\\node_modules\\vitest\\vitest.mjs run', win), false);
});

test('the built API (npm start) is a server; a package’s own dist/index.js is not', () => {
  const win = 'win32';
  assert.equal(isServerCommand('node dist/index.js', win), true);
  assert.equal(isServerCommand('"C:\\nvm4w\\nodejs\\node.exe" dist/index.js', win), true);
  assert.equal(isServerCommand('node --enable-source-maps dist\\index.js', win), true);
  assert.equal(isServerCommand('node D:\\r\\API\\dist\\index.js', win), true);
  assert.equal(isServerCommand('node /home/r/API/dist/index.js', 'linux'), true);
  assert.equal(isServerCommand('node D:\\r\\node_modules\\some-tool\\dist\\index.js', win), false);
  assert.equal(isServerCommand('node /home/r/node_modules/api/dist/index.js', 'linux'), false);
  assert.equal(isServerCommand('node D:\\r\\Web\\dist\\index.js', win), false);
  assert.equal(isServerCommand('node dist/index.json', win), false);

  assert.equal(isRelativeServerCommand('node dist/index.js', win), true);
  assert.equal(isRelativeServerCommand('node D:\\r\\API\\dist\\index.js', win), false);
  assert.equal(isRelativeServerCommand('node /home/r/API/dist/index.js', 'linux'), false);
  assert.equal(isRelativeServerCommand(API_IN_WORKTREE, win), false);
  assert.equal(isRelativeServerCommand(undefined, win), false);
});

test('launcher arguments: --ports names, then the command', () => {
  assert.deepEqual(parseArgs(['--ports', 'api,web', '--', 'concurrently', 'npm run dev -w API']), {
    names: ['api', 'web'],
    command: ['concurrently', 'npm run dev -w API'],
  });
  assert.deepEqual(parseArgs(['npm', 'start']), {
    names: [],
    command: ['npm', 'start'],
  });
  assert.throws(() => parseArgs(['--ports', 'db', '--', 'x']), /Unknown port name db/);
  assert.throws(() => parseArgs(['--ports', 'api', '--']), /No command/);
});

test('arguments are quoted for the shell only when they need it', () => {
  assert.equal(quoteArg('--kill-others', 'win32'), '--kill-others');
  assert.equal(quoteArg('npm run dev -w API', 'win32'), '"npm run dev -w API"');
  assert.equal(quoteArg('npm run dev -w API', 'linux'), "'npm run dev -w API'");
  assert.equal(quoteArg("it's", 'linux'), "'it'\\''s'");
  assert.equal(quoteArg('blue,green', 'linux'), 'blue,green');
});
