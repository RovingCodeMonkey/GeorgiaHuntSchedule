/**
 * Claude Code's PreToolUse hook (.claude/settings.json): refuses what AGENTS.md says a session never does, and says what to
 * do instead. It catches the spellings the `deny` list there can't, such as `git -C <folder> push` and
 * `terraform -chdir=<folder> apply`:
 *
 *   - changing a file, or `git commit`, in a checkout of this repository that is on main
 *   - pushing to main, any forced push, merging a pull request, `terraform apply` and `destroy`
 *   - `sed -i` or a heredoc writing a code file of this repository (they corrupt backslashes on Windows)
 *
 * It is a guard against mistakes, not a security boundary: a command hidden in a script or a variable gets past. GitHub's
 * ruleset and the opt-in .githooks/ stand behind it. Anything it can't read, it lets through, so a fault here never stops a
 * session. Reads the hook's JSON on stdin; exit code 2 refuses, with the reason on stderr.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { checkoutOf } from './ports.mjs';
import { isMain, normalizePath } from './proc.mjs';

const CODE_FILE = /\.[cm]?[jt]sx?$/i;
const NEW_WORKTREE = 'Start a worktree first (EnterWorktree, or `npm run worktree -- <type>/<name>`) and work there.';

/** Bash text without the bodies of its heredocs: they are data, and often hold quotes or example commands. */
export function withoutHeredocs(text) {
  const kept = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    kept.push(lines[i]);
    for (const [, dash, , word] of lines[i].matchAll(/(?<!<)<<(-?)\s*(['"]?)([A-Za-z_]\w*)\2/g)) {
      const isEnd = (line) => (dash ? line.replace(/^\t+/, '') : line) === word;
      const end = lines.findIndex((line, at) => at > i && isEnd(line));
      if (end !== -1) i = end;
    }
  }
  return kept.join('\n');
}

/** PowerShell text without the bodies of its here-strings (@'…'@ and @"…"@). */
function withoutHereStrings(text) {
  return text.replace(/@(['"])\r?\n[\s\S]*?\r?\n\1@/g, "''");
}

/**
 * The simple commands in a command line, each a list of words with their quotes removed. `|` starts a new command like `;`
 * does, and each parenthesis is one of its own: a `cd` inside ends with it. Redirections stay as words (`>`, then the target). Good enough to recognise a command, not a full shell parser.
 */
export function commandsIn(text, { powershell = false } = {}) {
  const source = powershell ? withoutHereStrings(text) : withoutHeredocs(text);
  const escape = powershell ? '`' : '\\';
  const commands = [];
  let words = [];
  let word = null;
  let quote = null;
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (quote) {
      if (char === quote) quote = null;
      else if (char === escape && quote === '"' && next !== undefined && (powershell || '"\\$`'.includes(next))) {
        word += next;
        i += 1;
      } else word += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      word ??= '';
    } else if (char === escape && next !== undefined) {
      // An escaped line break joins two lines; anything else escaped is itself.
      if (next === '\r' && source[i + 2] === '\n') i += 1;
      else if (next !== '\n') word = (word ?? '') + next;
      i += 1;
    } else if (char === '#' && word === null) {
      while (i + 1 < source.length && source[i + 1] !== '\n') i += 1;
    } else if (char === '>') {
      // `2>` and `&>`: the number belongs to the redirection, not to the words.
      if (word !== null && /^\d$/.test(word)) word = null;
      endWord();
      words.push('>');
      while (source[i + 1] === '>' || source[i + 1] === '|') i += 1;
      if (source[i + 1] === '&') i += 1;
    } else if (';|&\n(){}'.includes(char)) {
      if (char === '{' || char === '}') {
        // `{a,b}` and `stash@{0}` are part of a word; a lone brace opens or closes a group.
        if (word !== null || (char === '{' && next !== undefined && !/\s/.test(next))) {
          word = (word ?? '') + char;
          continue;
        }
      }
      if (!(char === '&' && next === '>')) endCommand();
      if (char === '(' || char === ')') commands.push([char]);
    } else if (/\s/.test(char)) endWord();
    else word = (word ?? '') + char;
  }
  endCommand();
  return commands.map(withoutWrappers).filter((command) => command.length > 0);
}

const WRAPPERS = new Set(['sudo', 'command', 'builtin', 'exec', 'time', 'nice', 'nohup', 'env', 'rtk', 'bypass']);
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'while', 'until', 'do', '!']);

/** `FOO=1 time git push` → `git push`: what a command runs, whatever stands in front of it. */
function withoutWrappers(words) {
  let at = 0;
  while (at < words.length) {
    if (words[at] === 'timeout') {
      at += 1;
      while (words[at]?.startsWith('-')) at += 1;
      at += 1; // its duration
    } else if (WRAPPERS.has(words[at])) {
      at += 1;
      while (words[at]?.startsWith('-')) at += 1;
    } else if (KEYWORDS.has(words[at]) || /^[A-Za-z_]\w*=/.test(words[at])) at += 1;
    else break;
  }
  return words.slice(at);
}

const program = (words) =>
  basename((words[0] ?? '').replaceAll('\\', '/'))
    .replace(/\.exe$/i, '')
    .toLowerCase();

/** A path as typed in a command, from `dir`; null when it depends on a variable or a wildcard. */
export function resolvePath(dir, path, platform = process.platform) {
  if (dir === null || /[$`*?%]|^~/.test(path)) return null;
  // Git Bash writes D:\x as /d/x.
  const drive = platform === 'win32' ? /^\/([a-z])(\/.*)?$/i.exec(path) : null;
  return resolve(dir, drive ? `${drive[1]}:${drive[2] ?? '/'}` : path);
}

/** A git command's folder (`-C`), subcommand and the rest: `git -C x push -f` → { path: 'x', name: 'push', args: ['-f'] }. */
function gitCommand(words) {
  let path = '.';
  let at = 1;
  for (; at < words.length && words[at].startsWith('-'); at += 1) {
    if (words[at] === '-C') path = words[++at] ?? '.';
    else if (['-c', '--git-dir', '--work-tree', '--namespace'].includes(words[at])) at += 1;
  }
  return { path, name: words[at], args: words.slice(at + 1) };
}

/** Why this `git push` is refused, or null. `branch` is what a push without a branch name would send. */
function pushProblem(words, branch) {
  // `2>&1` and `> file` aren't a remote or a branch.
  const args = words.filter((word, at) => word !== '>' && words[at - 1] !== '>');
  const forced = args.some((arg) => arg.startsWith('--force') || /^-[a-z]*f/i.test(arg) || /^\+./.test(arg));
  if (forced || args.includes('--mirror')) {
    return 'Never force-push here. If the remote branch has commits you lack, run `npm run sync` (it merges them), then push.';
  }
  const places = args.filter((arg) => !arg.startsWith('-'));
  const targets = places.slice(1).map((ref) => (ref.includes(':') ? ref.slice(ref.lastIndexOf(':') + 1) : ref));
  const toMain =
    targets.some((ref) => /^(refs\/heads\/|heads\/)?main$/.test(ref)) ||
    args.includes('--all') ||
    args.includes('--branches') ||
    (branch === 'main' && (targets.length === 0 || targets.includes('HEAD') || targets.includes('@')));
  return toMain ? 'Never push to main: push your own branch and open a pull request, which the owner merges.' : null;
}

/** Code files of a command that `sed -i` or a heredoc writes to. `whole` is every word of the line, for `… | xargs sed -i`. */
function shellWrites(words, whole, heredoc) {
  const name = program(words);
  const sed = name === 'xargs' ? words.findIndex((word) => /(^|\/)sed$/.test(word)) : name === 'sed' ? 0 : -1;
  if (sed !== -1) {
    const inPlace = words.slice(sed + 1).some((word) => /^-[a-zA-Z]*i/.test(word) || word.startsWith('--in-place'));
    // With xargs the files come from the command before it (`git grep -l x -- '*.ts' | xargs sed -i …`).
    return inPlace ? (name === 'xargs' ? whole : words.slice(1)).filter((word) => CODE_FILE.test(word)) : [];
  }
  if (!heredoc) return [];
  const targets = words.filter((word, at) => words[at - 1] === '>' || (name === 'tee' && at > 0));
  return targets.filter((word) => CODE_FILE.test(word));
}

/**
 * Why a command is refused, or null. `repo` answers for a folder or file (null when it can't be told): `branchAt(folder)` is
 * the branch of this repository checked out there (null outside it), `contains(file)` whether the file is in this repository.
 */
export function commandProblem(text, { cwd, powershell = false, repo, platform = process.platform }) {
  const commands = commandsIn(text, { powershell });
  const heredoc = !powershell && /(?<!<)<<-?\s*['"]?[A-Za-z_]/.test(text);
  let dir = cwd;
  const groups = []; // the folder outside each open parenthesis
  const visited = []; // the folders `popd` goes back to
  for (const words of commands) {
    const name = program(words);
    const rest = words.slice(1);
    if (name === '(') groups.push(dir);
    if (name === ')' && groups.length > 0) dir = groups.pop();
    if (name === 'popd' || name === 'pop-location') dir = visited.pop() ?? null;
    if (name === 'pushd' || name === 'push-location') visited.push(dir);
    if (['cd', 'pushd', 'set-location', 'push-location', 'sl'].includes(name)) {
      const target = rest.find((word) => !word.startsWith('-'));
      dir = target === undefined ? null : resolvePath(dir, target, platform);
      continue;
    }
    if (name === 'git') {
      const git = gitCommand(words);
      const at = resolvePath(dir, git.path, platform);
      const branch = at === null ? null : repo.branchAt(at);
      if (git.name === 'commit' && branch === 'main') return `Never commit on main. ${NEW_WORKTREE}`;
      // A push from another repository's folder isn't ours to judge.
      if (git.name === 'push' && (at === null || branch !== null)) {
        const problem = pushProblem(git.args, branch);
        if (problem) return problem;
      }
    }
    if (name === 'gh') {
      const places = rest.filter((word) => !word.startsWith('-'));
      const merges = places.some((word, i) => word === 'pr' && places[i + 1] === 'merge');
      const viaApi = places.some((word) => /pulls\/\d+\/merge$/.test(word)) && rest.some((word) => /PUT$/i.test(word));
      if (merges || viaApi) return 'Never merge a pull request: only the owner merges.';
    }
    if (name === 'terraform') {
      const action = rest.find((word) => !word.startsWith('-'));
      if (action === 'apply' || action === 'destroy') {
        return `Never run terraform ${action} from a session: it can replace the live server. The owner runs it.`;
      }
    }
    if (!powershell) {
      const files = shellWrites(words, commands.flat(), heredoc);
      const ours = files.find((file) => {
        // A wildcard names files where the command runs.
        const path = resolvePath(dir, file.replace(/[^/]*[*?].*$/, 'x.ts'), platform);
        return path !== null && repo.contains(path);
      });
      if (ours) {
        return `Change ${ours} with your file-editing tool: sed -i and heredocs corrupt backslashes in code on Windows.`;
      }
    }
  }
  return null;
}

/** Why changing this file is refused, or null: it is in a checkout of this repository on main, and git doesn't ignore it. */
export function editProblem(file, repo) {
  if (!repo.contains(file) || repo.branchAt(dirname(file)) !== 'main' || repo.ignored(file)) return null;
  return `${file} is in a checkout on main, which no session changes. ${NEW_WORKTREE}`;
}

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
}

/** The nearest folder that exists: a new file's folder may not yet. */
function existing(dir) {
  let at = dir;
  while (!existsSync(at) && dirname(at) !== at) at = dirname(at);
  return at;
}

/** Answers about the repository this script belongs to, whichever of its checkouts a path is in. */
export function repository(home = import.meta.dirname) {
  const own = checkoutOf(home);
  const checkoutAt = (dir) => {
    const checkout = own && checkoutOf(existing(dir));
    return checkout && normalizePath(checkout.commonDir) === normalizePath(own.commonDir) ? checkout : null;
  };
  return {
    contains: (file) => checkoutAt(dirname(file)) !== null,
    branchAt: (dir) => (checkoutAt(dir) ? git(existing(dir), 'branch', '--show-current').trim() : null),
    ignored: (file) => {
      try {
        git(existing(dirname(file)), 'check-ignore', '--quiet', file);
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** Why a tool call is refused, or null. `input` is what Claude Code sends the hook. */
export function problemWith(input, repo = repository()) {
  const { tool_name: tool, tool_input: call = {} } = input;
  const cwd = input.cwd ?? process.cwd();
  if (tool === 'Bash' || tool === 'PowerShell') {
    return commandProblem(call.command ?? '', { cwd, powershell: tool === 'PowerShell', repo });
  }
  const file = call.file_path ?? call.notebook_path;
  return typeof file === 'string' ? editProblem(resolve(cwd, file), repo) : null;
}

if (isMain(import.meta.url)) {
  try {
    const problem = problemWith(JSON.parse(readFileSync(0, 'utf8')));
    if (problem) {
      process.stderr.write(`${problem}\n`);
      process.exitCode = 2;
    }
  } catch (err) {
    process.stderr.write(`agent-guard could not check this call, so it went through: ${String(err)}\n`);
  }
}
