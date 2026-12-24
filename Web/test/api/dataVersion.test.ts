import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkedVersion,
  forgetVersion,
  heardVersion,
  nextRequest,
  onOutdated,
  ROUND_GAP_MS,
  startFromVersion,
} from '../../src/api/dataVersion';

describe('the version of the public data', () => {
  const outdated = vi.fn();
  let stop: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    forgetVersion();
    outdated.mockClear();
    stop = onOutdated(outdated);
  });
  afterEach(() => {
    stop();
    forgetVersion();
    vi.useRealTimers();
  });

  const hear = (version: string | null, request = nextRequest()): void => {
    heardVersion(version, request);
    vi.advanceTimersByTime(0);
  };

  it('says nothing on a first visit, for the same version, or for an answer without one', () => {
    hear('a');
    hear('a');
    hear(null);
    expect(outdated).not.toHaveBeenCalled();
    expect(checkedVersion()).toBe('a');
  });

  it('says once that the copies are old when another version is heard', () => {
    hear('a');
    hear('b');
    hear('b');
    expect(outdated).toHaveBeenCalledTimes(1);
    expect(checkedVersion()).toBe('b');
  });

  it('compares the first answer with the version a saved copy belongs to', () => {
    startFromVersion('a');
    hear('a');
    expect(outdated).not.toHaveBeenCalled();
    startFromVersion('a');
    hear('b');
    expect(outdated).toHaveBeenCalledTimes(1);
  });

  it('remembers the version of an answer that came before the saved copy was read', () => {
    hear('b');
    startFromVersion('a');
    expect(checkedVersion()).toBe('a');
    vi.advanceTimersByTime(0);
    expect(outdated).toHaveBeenCalledTimes(1);
    expect(checkedVersion()).toBe('b');
  });

  it('checks a saved copy that names no version', () => {
    startFromVersion(null);
    hear('a');
    expect(outdated).toHaveBeenCalledTimes(1);
  });

  it('asks again when an older request brings an older version late, and keeps the newer one', () => {
    const slow = nextRequest();
    hear('b');
    hear('a', slow);
    expect(outdated).toHaveBeenCalledTimes(1);
    expect(checkedVersion()).toBe('b');
    vi.advanceTimersByTime(ROUND_GAP_MS);
    hear('b');
    expect(outdated).toHaveBeenCalledTimes(1);
  });

  it('asks at most once in ten seconds while an import keeps changing the data, and ends on the last version', () => {
    hear('v0');
    for (let i = 1; i <= 20; i++) {
      hear(`v${String(i)}`);
      vi.advanceTimersByTime(1000);
    }
    expect(outdated.mock.calls.length).toBeLessThanOrEqual(3);
    // Until the next round the copies belong to the version before it, and are saved as such.
    hear('last');
    expect(checkedVersion()).not.toBe('last');
    vi.advanceTimersByTime(ROUND_GAP_MS);
    expect(checkedVersion()).toBe('last');
  });
});
