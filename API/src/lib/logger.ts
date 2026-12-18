export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Readonly<Record<LogLevel, number>> = { debug: 10, info: 20, warn: 30, error: 40 };

export type LogFields = Readonly<Record<string, unknown>>;

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  child(fields: LogFields): Logger;
}

/**
 * Minimal structured (JSON-line) logger. Never pass secrets or document contents as fields;
 * fields named like secrets (password, token, cookie…) are redacted as a safety net.
 */
export function createLogger(level: LogLevel, base: LogFields = {}): Logger {
  const threshold = LEVEL_ORDER[level];

  const write = (lvl: LogLevel, msg: string, fields?: LogFields): void => {
    if (LEVEL_ORDER[lvl] < threshold) return;
    const line = logLine({ time: new Date().toISOString(), level: lvl, msg, ...base, ...fields });
    if (lvl === 'error' || lvl === 'warn') process.stderr.write(line + '\n');
    else process.stdout.write(line + '\n');
  };

  return {
    debug: (msg, fields) => {
      write('debug', msg, fields);
    },
    info: (msg, fields) => {
      write('info', msg, fields);
    },
    warn: (msg, fields) => {
      write('warn', msg, fields);
    },
    error: (msg, fields) => {
      write('error', msg, fields);
    },
    child: (fields) => createLogger(level, { ...base, ...fields }),
  };
}

/** Field names whose values never reach the log, however deeply nested. */
const SECRET_KEY = /pass(word)?|secret|token|cookie|authori[sz]ation|api[-_]?key|backup[-_]?codes?/i;

/** How many `cause` links of an error chain are logged before the rest is cut. */
const MAX_CAUSE_DEPTH = 5;

/**
 * Turns one log record into a JSON line that can't throw: secrets redacted, errors expanded
 * (with their `cause` chain, to {@link MAX_CAUSE_DEPTH}), BigInts as strings, and an object
 * that contains itself written as "[circular]".
 */
export function logLine(record: LogFields): string {
  try {
    return JSON.stringify(record, errorReplacer());
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return JSON.stringify({ time: record.time, level: record.level, msg: record.msg, logError: reason });
  }
}

function errorReplacer(): (this: unknown, key: string, value: unknown) => unknown {
  // The objects on the path from the root to the value being written: meeting one again is a cycle.
  const parents: object[] = [];
  return function replace(this: unknown, key: string, value: unknown): unknown {
    while (parents.length > 0 && parents[parents.length - 1] !== this) parents.pop();
    if (key !== '' && SECRET_KEY.test(key) && value !== undefined && value !== null) return '[redacted]';
    if (typeof value === 'bigint') return value.toString();
    if (value === null || typeof value !== 'object') return value;
    if (parents.includes(value)) return '[circular]';
    parents.push(value);
    if (!(value instanceof Error)) return value;
    // The error's fields are written from the plain copy, so that copy is their parent.
    const described = describeError(value, 0);
    parents.push(described);
    return described;
  };
}

function describeError(error: Error, depth: number): Record<string, unknown> {
  const described: Record<string, unknown> = { name: error.name, message: error.message, stack: error.stack };
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string' || typeof code === 'number') described.code = code;
  const cause: unknown = error.cause;
  if (cause === undefined) return described;
  if (depth + 1 >= MAX_CAUSE_DEPTH) described.cause = '[cause chain cut]';
  else if (cause instanceof Error) described.cause = describeError(cause, depth + 1);
  else described.cause = cause;
  return described;
}
