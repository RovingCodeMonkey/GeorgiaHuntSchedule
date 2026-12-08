import { afterEach, describe, expect, it, vi } from 'vitest';
import { processAlive, watchParent } from '../../src/lib/parent-watch.js';

describe('watchParent', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('calls back once, after the parent is gone', () => {
    vi.useFakeTimers();
    let alive = true;
    const onGone = vi.fn();
    watchParent(42, onGone, { intervalMs: 1000, isAlive: () => alive });
    vi.advanceTimersByTime(3000);
    expect(onGone).not.toHaveBeenCalled();
    alive = false;
    vi.advanceTimersByTime(1000);
    vi.advanceTimersByTime(5000);
    expect(onGone).toHaveBeenCalledTimes(1);
  });

  it('stops watching when asked', () => {
    vi.useFakeTimers();
    const onGone = vi.fn();
    const stop = watchParent(42, onGone, { intervalMs: 1000, isAlive: () => false });
    stop();
    vi.advanceTimersByTime(5000);
    expect(onGone).not.toHaveBeenCalled();
  });
});

describe('processAlive', () => {
  it('knows this process exists', () => {
    expect(processAlive(process.pid)).toBe(true);
  });

  it('knows a process id nobody has', () => {
    expect(processAlive(2 ** 22 + 7)).toBe(false);
  });
});
