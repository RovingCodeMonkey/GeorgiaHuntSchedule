/**
 * Watches a parent process (the launcher, scripts/with-ports.mjs, passed as GA_PARENT_PID) and
 * calls `onGone` once it no longer exists. On Windows a killed parent leaves its children running,
 * so this is how a development server stops with the command that started it.
 */

/** True while the process exists (one we may not signal still exists). */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err instanceof Error && 'code' in err && err.code === 'EPERM';
  }
}

export interface ParentWatchOptions {
  readonly intervalMs?: number;
  readonly isAlive?: (pid: number) => boolean;
}

/** Checks every `intervalMs` (2 s); returns a function that stops watching. The timer never keeps the process alive. */
export function watchParent(pid: number, onGone: () => void, options: ParentWatchOptions = {}): () => void {
  const isAlive = options.isAlive ?? processAlive;
  const timer = setInterval(() => {
    if (isAlive(pid)) return;
    clearInterval(timer);
    onGone();
  }, options.intervalMs ?? 2000);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}
