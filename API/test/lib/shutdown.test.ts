import { Agent, createServer, get, type IncomingMessage, type RequestListener, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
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
const ask = (port: number, agent?: Agent): Promise<number | string> =>
  new Promise((resolve) => {
    get({ port, host: '127.0.0.1', ...(agent && { agent }) }, (res: IncomingMessage) => {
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

  it('waits for what a finished request left running, but not for ever', async () => {
    const port = await listen((_req, res) => res.end('done'));
    let sent: (() => void) | undefined;
    const finish = vi.fn(() => new Promise<void>((resolve) => (sent = resolve)));
    const { shutdown, order } = shutdownOf({ drainMs: 5_000, finish });
    expect(await ask(port)).toBe(200);
    const ended = shutdown('SIGTERM');
    await vi.waitFor(() => {
      expect(finish).toHaveBeenCalledOnce();
    });
    expect(order).toEqual([]);
    sent?.();
    await ended;
    expect(order).toEqual(['database', 'exit 0']);

    // The first server has closed.
    await listen((_req, res) => res.end('done'));
    const stuck = shutdownOf({ finish: () => new Promise(() => undefined) });
    await stuck.shutdown('SIGTERM');
    expect(stuck.order).toEqual(['database', 'exit 0']);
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

  /** The answer's length, or how it broke off; reading starts after `pauseMs`. */
  const download = (port: number, pauseMs: number): Promise<number | string> =>
    new Promise((resolve) => {
      get({ port, host: '127.0.0.1', agent: new Agent({ keepAlive: true }) }, (res) => {
        let bytes = 0;
        setTimeout(() => {
          res.on('data', (chunk: Buffer) => (bytes += chunk.length));
        }, pauseMs);
        res.on('end', () => {
          resolve(bytes);
        });
        res.on('error', (err) => {
          resolve(err.message);
        });
      }).on('error', (err) => {
        resolve(err.message);
      });
    });

  it('sends an answer to its end when the handler is done but the bytes are still waiting', async () => {
    const size = 400_000;
    const done = once();
    const port = await listen((_req, res) => {
      res.writeHead(200, { 'Content-Length': size });
      res.write(Buffer.alloc(size / 2));
      res.end(Buffer.alloc(size / 2));
      done.now();
    });
    server.on('connection', (socket) => {
      // A slow connection: the bytes stay in Node for a while.
      const write = socket._write.bind(socket);
      socket._write = (chunk, encoding, callback) => {
        setTimeout(() => {
          write(chunk, encoding, callback);
        }, 400);
      };
      // Otherwise several pieces would go out in one call, past `_write`.
      Object.assign(socket, { _writev: null });
    });
    const { shutdown, order } = shutdownOf({ drainMs: 5_000 });
    const received = download(port, 0);
    await done.happened;
    await shutdown('SIGTERM');
    expect(await received).toBe(size);
    expect(order).toEqual(['database', 'exit 0']);
  });

  // On Windows the system holds back the end of an answer after the server's side is closed. Production runs Linux.
  it.skipIf(process.platform === 'win32')('waits until a slow reader has the whole answer', async () => {
    const size = 32 * 1024 * 1024;
    const done = once();
    const port = await listen((_req, res) => {
      res.end(Buffer.alloc(size));
      done.now();
    });
    const { shutdown, order } = shutdownOf({ drainMs: 10_000 });
    const received = download(port, 800);
    await done.happened;
    await shutdown('SIGTERM');
    expect(await received).toBe(size);
    expect(order).toEqual(['database', 'exit 0']);
  });

  it('does not wait for connections without a request', async () => {
    const port = await listen((_req, res) => res.end('done'));
    const { shutdown, order } = shutdownOf({ drainMs: 60_000 });
    // One that never asked anything, and one kept alive after its answer.
    const silent = connect(port, '127.0.0.1');
    await new Promise((resolve) => silent.once('connect', resolve));
    const agent = new Agent({ keepAlive: true });
    expect(await ask(port, agent)).toBe(200);
    await shutdown('SIGTERM');
    expect(order).toEqual(['database', 'exit 0']);
    silent.destroy();
    agent.destroy();
  });

  /** Sends a raw request; what came back once the connection has ended. */
  const raw = (port: number) => {
    const socket = connect(port, '127.0.0.1');
    let text = '';
    socket.on('data', (chunk: Buffer) => (text += chunk.toString()));
    socket.on('error', () => undefined);
    return {
      socket,
      // As the server sees it: one it hasn't taken yet is lost when it stops listening.
      connected: new Promise((resolve) => server.once('connection', resolve)),
      ended: new Promise<string>((resolve) =>
        socket.once('close', () => {
          resolve(text);
        }),
      ),
    };
  };
  const POST = 'POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\n\r\n';

  it('answers a request that was on its way', async () => {
    let handled = 0;
    const port = await listen((_req, res) => {
      handled++;
      res.end('saved');
    });
    const { shutdown, order } = shutdownOf({ drainMs: 5_000 });
    const client = raw(port);
    await client.connected;
    const ended = shutdown('SIGTERM');
    client.socket.write(POST);
    expect(await client.ended).toContain('saved');
    await ended;
    expect(handled).toBe(1);
    expect(order).toEqual(['database', 'exit 0']);
  });

  it('never runs a request it can no longer answer', async () => {
    let handled = 0;
    const port = await listen((_req, res) => {
      handled++;
      res.end('saved');
    });
    const { shutdown } = shutdownOf({ drainMs: 5_000 });
    const client = raw(port);
    await client.connected;
    const ended = shutdown('SIGTERM');
    client.socket.write(POST);
    // The answer's end and this request cross each other.
    client.socket.once('data', () => client.socket.write(POST));
    expect((await client.ended).match(/saved/g)).toHaveLength(1);
    await ended;
    expect(handled).toBe(1);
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
