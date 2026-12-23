import { createServer, get, type IncomingMessage, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/lib/logger.js';
import { createShutdown, type ShutdownOptions } from '../../src/lib/shutdown.js';
import { once } from '../helpers/signal.js';

const logger = createLogger('error');
let server: Server;

async function listen(handler: RequestListener): Promise<number> {
  server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

/** The answer's status, or how the connection ended. */
const ask = (port: number): Promise<number | string> =>
  new Promise((resolve) => {
    get({ port, host: '127.0.0.1' }, (res: IncomingMessage) => {
      res.resume();
      res.on('end', () => {
        resolve(res.statusCode ?? 0);
      });
    }).on('error', (err) => {
      resolve((err as NodeJS.ErrnoException).code ?? err.message);
    });
  });

function shutdownOf(options: Partial<ShutdownOptions> = {}) {
  const order: string[] = [];
  const closeDatabase = vi.fn(() => {
    order.push('database');
    return Promise.resolve();
  });
  const exit = vi.fn((code: number) => void order.push(`exit ${String(code)}`));
  const shutdown = createShutdown({ server, stop: [], closeDatabase, logger, exit, drainMs: 100, ...options });
  return { shutdown, closeDatabase, exit, order };
}

afterEach(() => {
  server.closeAllConnections();
  server.close();
});

describe('shutdown', () => {
  it('lets an open request finish, then closes the database, then exits', async () => {
    let answer: (() => void) | undefined;
    const arrived = once();
    const port = await listen((_req, res) => {
      answer = () => res.end('done');
      arrived.now();
    });
    const { shutdown, order, closeDatabase } = shutdownOf({ drainMs: 5_000 });
    const response = ask(port);
    await arrived.happened;

    const ended = shutdown('SIGTERM');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(closeDatabase).not.toHaveBeenCalled();
    answer?.();

    expect(await response).toBe(200);
    await ended;
    expect(order).toEqual(['database', 'exit 0']);
  });

  it('cuts off a request that never ends, and still closes the database', async () => {
    const arrived = once();
    const port = await listen(() => {
      arrived.now();
    });
    const { shutdown, order } = shutdownOf();
    const response = ask(port);
    await arrived.happened;

    await shutdown('SIGTERM');
    expect(await response).toBe('ECONNRESET');
    expect(order).toEqual(['database', 'exit 0']);
  });

  it('stops every job, and closes the database when one fails or never ends', async () => {
    await listen((_req, res) => res.end());
    const stopped: string[] = [];
    const { shutdown, order } = shutdownOf({
      stop: [
        () => {
          throw new Error('broken');
        },
        () => {
          stopped.push('second');
          return new Promise(() => undefined);
        },
        () => stopped.push('third'),
      ],
    });
    await shutdown('SIGTERM');
    expect(stopped).toEqual(['second', 'third']);
    expect(order).toEqual(['database', 'exit 0']);
  });

  it('runs once, however often it is asked', async () => {
    await listen((_req, res) => res.end());
    const { shutdown, order } = shutdownOf();
    await Promise.all([shutdown('SIGINT'), shutdown('SIGTERM')]);
    await shutdown('SIGTERM');
    expect(order).toEqual(['database', 'exit 0']);
  });

  it('exits with an error when the database could not be closed', async () => {
    await listen((_req, res) => res.end());
    const { shutdown, exit } = shutdownOf({ closeDatabase: () => Promise.reject(new Error('disk')) });
    await shutdown('SIGTERM');
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  });
});
