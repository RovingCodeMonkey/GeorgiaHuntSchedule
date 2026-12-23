import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markAlive } from '../../src/infra/db/sqlite/health.js';
import { openSqlite } from '../../src/infra/db/sqlite/client.js';
import { DataVersion } from '../../src/infra/db/sqlite/data-version.js';
import type { Logger } from '../../src/lib/logger.js';
import { startHeartbeat } from '../../src/services/heartbeat.js';

const logger = { warn: vi.fn() } as unknown as Logger;

describe('heartbeat', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2027-01-01T00:00:00Z') }));
  afterEach(() => vi.useRealTimers());

  it('marks the database at the start and every hour, until stopped', async () => {
    const marks: string[] = [];
    const markAliveAt = (at: Date) => {
      marks.push(at.toISOString());
      return Promise.resolve();
    };
    const heartbeat = startHeartbeat({ markAlive: markAliveAt }, logger);
    await vi.advanceTimersByTimeAsync(3_600_000);
    heartbeat.stop();
    await vi.advanceTimersByTimeAsync(7_200_000);
    expect(marks).toEqual(['2027-01-01T00:00:00.000Z', '2027-01-01T01:00:00.000Z']);
  });

  it('goes on after a write that failed', async () => {
    const markFails = vi.fn(() => Promise.reject(new Error('database is locked')));
    const heartbeat = startHeartbeat({ markAlive: markFails }, logger);
    await vi.advanceTimersByTimeAsync(3_600_000);
    heartbeat.stop();
    expect(markFails).toHaveBeenCalledTimes(2);
  });

  it('writes the minute into the file, and leaves the public data version alone', () => {
    const connection = openSqlite(':memory:');
    try {
      let cleared = 0;
      const version = new DataVersion(connection.sqlite, () => cleared++);
      const before = version.read();
      markAlive(connection.sqlite, new Date('2027-01-01T00:00:59Z'));
      expect(connection.sqlite.pragma('user_version', { simple: true })).toBe(Date.UTC(2027, 0, 1) / 60_000);
      expect(version.read()).toBe(before);
      expect(cleared).toBe(0);
    } finally {
      connection.close();
    }
  });
});
