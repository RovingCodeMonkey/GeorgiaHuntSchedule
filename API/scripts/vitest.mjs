// Launches Vitest from the canonical on-disk path. On Windows a lower-case drive
// letter in cwd ("d:\" vs "D:\") makes Vitest load two copies of itself.
// With npm workspaces Vitest is hoisted to the repo root, so search upwards for it.
import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

const cwd = realpathSync.native(process.cwd());

let bin = null;
for (let dir = cwd; bin === null; dir = dirname(dir)) {
  const candidate = join(dir, 'node_modules', 'vitest', 'vitest.mjs');
  if (existsSync(candidate)) bin = candidate;
  else if (dirname(dir) === dir) throw new Error(`vitest not found in node_modules above ${cwd}`);
}

const { status } = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(status ?? 1);
