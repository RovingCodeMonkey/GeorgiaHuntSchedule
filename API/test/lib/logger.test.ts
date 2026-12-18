import { describe, expect, it } from 'vitest';
import { logLine } from '../../src/lib/logger.js';

const parse = (line: string) => JSON.parse(line) as Record<string, unknown>;

describe('logLine', () => {
  it('writes an error with its cause chain, cut after five links', () => {
    let error = new Error('level 7');
    for (let level = 6; level >= 1; level--) error = new Error(`level ${String(level)}`, { cause: error });
    const { err } = parse(logLine({ msg: 'failed', err: error })) as { err: Record<string, unknown> };

    const messages: string[] = [];
    let link: unknown = err;
    while (typeof link === 'object' && link !== null) {
      const { message, cause } = link as { message: string; cause?: unknown };
      messages.push(message);
      link = cause;
    }
    expect(messages).toEqual(['level 1', 'level 2', 'level 3', 'level 4', 'level 5']);
    expect(link).toBe('[cause chain cut]');
    expect(err.stack).toContain('level 1');
  });

  it('keeps an error code and a cause that is not an Error', () => {
    const error = Object.assign(new Error('busy', { cause: { table: 'hunts' } }), { code: 'SQLITE_BUSY' });
    expect(parse(logLine({ err: error })).err).toMatchObject({
      name: 'Error',
      message: 'busy',
      code: 'SQLITE_BUSY',
      cause: { table: 'hunts' },
    });
  });

  it('writes BigInts as strings', () => {
    expect(parse(logLine({ rows: 12n }))).toEqual({ rows: '12' });
  });

  it('marks an object that contains itself, but not one seen twice side by side', () => {
    const loop: Record<string, unknown> = { name: 'loop' };
    loop.self = loop;
    const shared = { id: 1 };
    expect(parse(logLine({ loop, a: shared, b: shared }))).toEqual({
      loop: { name: 'loop', self: '[circular]' },
      a: { id: 1 },
      b: { id: 1 },
    });
  });

  it('marks an error that is its own cause', () => {
    const error = new Error('again');
    (error as { cause?: unknown }).cause = error;
    const { err } = parse(logLine({ err: error })) as { err: { message: string; cause: { message: string } } };
    expect(err.message).toBe('again');
    expect(err.cause.message).toBe('again');
  });

  it('still redacts secret fields, however deep', () => {
    expect(parse(logLine({ user: { email: 'a@b.c', password: 'hunter2' }, apiKey: 'k' }))).toEqual({
      user: { email: 'a@b.c', password: '[redacted]' },
      apiKey: '[redacted]',
    });
  });

  it('falls back to the message when a value cannot be written', () => {
    const awkward = {
      toJSON() {
        throw new Error('no');
      },
    };
    expect(parse(logLine({ time: 't', level: 'info', msg: 'hi', awkward }))).toEqual({
      time: 't',
      level: 'info',
      msg: 'hi',
      logError: 'no',
    });
  });
});
