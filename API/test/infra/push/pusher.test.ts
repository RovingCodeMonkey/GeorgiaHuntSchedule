/** What goes to a browser's push service, with `web-push` itself replaced: nothing leaves this process. */
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sendNotification, WebPushError } from 'web-push';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DeviceState, PushMessage } from '../../../src/domain/push.js';
import { createPusher } from '../../../src/infra/push/index.js';

vi.mock('web-push', async (original) => ({ ...(await original()), sendNotification: vi.fn() }));
const send = vi.mocked(sendNotification);

const config = { publicKey: 'public', privateKey: 'private', subject: 'mailto:owner@example.org', outboxDir: null };
const device: DeviceState = {
  id: 1,
  kind: 'browser',
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  p256dh: 'p',
  auth: 'a',
  createdAt: '2026-12-27T19:48:00.000Z',
};
const message: PushMessage = {
  title: 'Sam is home safe',
  body: 'Bucks',
  tag: 'trip-7-user-Sam',
  path: '/trips/7',
  question: null,
  urgent: false,
  keepSeconds: 60,
};
const payload = { title: message.title, body: message.body, tag: message.tag, path: message.path, question: null };

afterEach(() => {
  send.mockReset();
});

describe('createPusher', () => {
  it('sends the words, signed, for as long as they are worth keeping', async () => {
    await expect(createPusher(config).send(device, message)).resolves.toBe('sent');
    const [target, body, options] = send.mock.calls[0] ?? [];
    expect(target).toEqual({ endpoint: device.endpoint, keys: { p256dh: 'p', auth: 'a' } });
    expect(JSON.parse(String(body))).toEqual(payload);
    expect(options).toMatchObject({
      vapidDetails: { subject: config.subject, publicKey: 'public', privateKey: 'private' },
      TTL: 60,
      urgency: 'normal',
    });
    // The push service reads this one: letters only, and nothing of the trip in it.
    expect(options?.topic).toMatch(/^[\w-]{32}$/);
  });

  it('tells a phone that is gone from a service that is down', async () => {
    const failed = (status: number) => new WebPushError('no', status, {}, '', device.endpoint);
    for (const status of [404, 410]) {
      send.mockRejectedValueOnce(failed(status));
      await expect(createPusher(config).send(device, message)).resolves.toBe('gone');
    }
    for (const error of [failed(403), failed(500), new Error('socket')]) {
      send.mockRejectedValueOnce(error);
      await expect(createPusher(config).send(device, message)).rejects.toBe(error);
    }
  });

  it('writes files in place of sending, for the browser tests', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'push-outbox-'));
    try {
      await createPusher({ ...config, outboxDir: dir }).send(device, message);
      const [file] = await readdir(dir);
      expect(JSON.parse(await readFile(join(dir, file ?? ''), 'utf8'))).toEqual({
        endpoint: device.endpoint,
        message: payload,
      });
      expect(send).not.toHaveBeenCalled();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
