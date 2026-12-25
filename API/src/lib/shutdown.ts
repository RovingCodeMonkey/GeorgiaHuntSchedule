/**
 * Stops the server in order, and always closes the database: open requests get a while to finish, then their connections
 * are cut, and closing the database comes last. Litestream stops after the app, and copies the last writes from the WAL.
 */
import type { RequestListener, Server } from 'node:http';
import { Server as NetServer, type Socket } from 'node:net';
import type { Logger } from './logger.js';

/** Open requests and running jobs may take this long. */
export const DRAIN_MS = 7_500;
/** What cut connections and jobs get to end by themselves, before the database closes under them. */
const SETTLE_MS = 500;
/**
 * The process ends by now whatever is still waited for. Only closing the database can take longer, up to its 5 s wait
 * for a lock; Docker kills after 15 s (`deploy/compose.yaml`).
 */
const DEADLINE_MS = 10_000;
/** A connection without a request stays open this long, for one that was already on its way. */
const QUIET_MS = 250;

export interface ShutdownOptions {
  /** Handed over before its first connection. */
  readonly server: Server;
  /**
   * Called at once: stops timers and tells running work to end. A returned promise is waited for, no longer than open
   * requests are. A WebSocket has no open request, so its connection ends just after this: say goodbye on it here.
   */
  readonly stop: readonly (() => unknown)[];
  /** Called once every open request has ended, for what they left running (sign-in emails). Waited for as long as they are. */
  readonly finish?: () => Promise<void>;
  readonly closeDatabase: () => Promise<void>;
  readonly logger: Logger;
  readonly exit?: (code: number) => void;
  readonly drainMs?: number;
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * Ends each connection once its answers are sent, and waits for the other side to end it too: only then has a slow reader
 * everything, and a container that stops takes unsent bytes with it. Node's own `closeIdleConnections`, which `http.Server.close` calls too,
 * takes an answer for sent when the handler is done with it, and would cut off a slow reader in the middle of a download.
 */
function trackConnections(server: Server): { readonly close: () => Promise<void>; readonly cut: () => void } {
  /** Every open connection, with how many answers it still waits for. */
  const open = new Map<Socket, number>();
  let closing = false;
  const endIfDone = (socket: Socket): void => {
    if (closing && open.get(socket) === 0) socket.end();
  };

  server.on('connection', (socket: Socket) => {
    open.set(socket, 0);
    socket.once('close', () => open.delete(socket));
  });
  const handlers = server.listeners('request') as RequestListener[];
  server.removeAllListeners('request');
  server.on('request', (req, res) => {
    const { socket } = req;
    // Too late: its answer could no longer be sent, so what it asks for must not happen either.
    if (socket.writableEnded) {
      socket.destroy();
      return;
    }
    open.set(socket, (open.get(socket) ?? 0) + 1);
    // After the last byte went out, or the connection broke.
    res.once('close', () => {
      const left = open.get(socket);
      if (left === undefined) return;
      open.set(socket, left - 1);
      endIfDone(socket);
    });
    for (const handle of handlers) handle(req, res);
  });

  return {
    close: () =>
      new Promise((resolve) => {
        closing = true;
        // Stops listening, and calls back once every connection has ended; without the HTTP part described above.
        NetServer.prototype.close.call(server, () => {
          resolve();
        });
        setTimeout(() => {
          for (const socket of [...open.keys()]) endIfDone(socket);
        }, QUIET_MS).unref();
      }),
    cut: () => {
      for (const socket of [...open.keys()]) socket.destroy();
    },
  };
}

/** The function that shuts down; calling it again changes nothing. */
export function createShutdown(options: ShutdownOptions): (reason: string) => Promise<void> {
  const { logger } = options;
  const connections = trackConnections(options.server);
  const exit = options.exit ?? ((code: number) => process.exit(code));
  let running: Promise<void> | null = null;

  const drain = async (): Promise<void> => {
    let cut: NodeJS.Timeout | undefined;
    let giveUp: NodeJS.Timeout | undefined;
    try {
      // Each in a promise of its own, so one that throws stops neither the others nor the shutdown.
      const jobs = options.stop.map(async (stop) => {
        try {
          await stop();
        } catch (err) {
          logger.warn('could not stop a job cleanly', { error: messageOf(err) });
        }
      });
      const requests = connections.close().then(options.finish);
      const outOfTime = new Promise<void>((resolve) => {
        cut = setTimeout(() => {
          logger.warn('shutdown: cutting off what is still open');
          connections.cut();
          giveUp = setTimeout(resolve, SETTLE_MS);
        }, options.drainMs ?? DRAIN_MS);
      });
      await Promise.race([Promise.all([requests, ...jobs]), outOfTime]);
    } finally {
      clearTimeout(cut);
      clearTimeout(giveUp);
    }
  };

  const run = async (reason: string): Promise<void> => {
    logger.info('shutting down', { signal: reason });
    const deadline = setTimeout(() => {
      exit(1);
    }, DEADLINE_MS).unref();
    let code = 0;
    try {
      await drain();
    } catch (err) {
      code = 1;
      logger.error('shutdown: draining failed', { error: messageOf(err) });
    }
    try {
      await options.closeDatabase();
      logger.info('database closed');
    } catch (err) {
      code = 1;
      logger.error('could not close the database', { error: messageOf(err) });
    }
    clearTimeout(deadline);
    exit(code);
  };

  return (reason) => (running ??= run(reason));
}
