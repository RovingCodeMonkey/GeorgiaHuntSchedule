import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { countPage, countUse, forgetCounter, keepArrival, setCounter } from '../../src/stats/count';

const COUNTER = 'https://stats.example.org';
const track = vi.hoisted(() => ({
  loads: 0,
  fails: false,
  noteArrival: vi.fn(),
  setCounter: vi.fn(),
  countPage: vi.fn(),
  countUse: vi.fn(),
}));

vi.mock('../../src/stats/counter', () => ({
  ...track,
  // Read while the loaded file is first used: stands in for a download that breaks off.
  get setCounter() {
    track.loads += 1;
    if (track.fails) throw new Error('no signal');
    return track.setCounter;
  },
  ACTIONS: { share: 'Share' },
}));

beforeEach(() => {
  forgetCounter();
  vi.clearAllMocks();
  track.loads = 0;
  track.fails = false;
});
afterEach(forgetCounter);

it('keeps early counts, and loads nothing on a site without a counter', async () => {
  countPage('/hunt/georgia');
  setCounter(null);
  countUse((names) => names.ACTIONS.share);
  await Promise.resolve();
  await vi.dynamicImportSettled();
  expect(track.loads).toBe(0);
});

it('gives the counter what waited, after the visit’s arrival', async () => {
  keepArrival();
  countPage('/hunt/georgia');
  countUse((names) => names.ACTIONS.share);
  countUse(() => null);
  setCounter(COUNTER);
  await vi.waitFor(() => {
    expect(track.countUse).toHaveBeenCalledExactlyOnceWith('Share');
  });
  expect(track.noteArrival).toHaveBeenCalledExactlyOnceWith(window.location.href, document.referrer);
  expect(track.setCounter).toHaveBeenCalledExactlyOnceWith(COUNTER);
  expect(track.countPage).toHaveBeenCalledExactlyOnceWith('/hunt/georgia');
});

it('sends all of it with the next count when the code could not be loaded', async () => {
  track.fails = true;
  countPage('/hunt/georgia');
  setCounter(COUNTER);
  await vi.waitFor(() => {
    expect(track.loads).toBe(1);
  });
  expect(track.countPage).not.toHaveBeenCalled();
  track.fails = false;
  // The failed load is forgotten a moment later.
  await new Promise((resolve) => setTimeout(resolve, 0));
  countUse((names) => names.ACTIONS.share);
  await vi.waitFor(() => {
    expect(track.countUse).toHaveBeenCalledExactlyOnceWith('Share');
  });
  expect(track.countPage).toHaveBeenCalledExactlyOnceWith('/hunt/georgia');
});
