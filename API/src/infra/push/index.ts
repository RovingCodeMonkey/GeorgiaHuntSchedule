/**
 * Sends notifications to phones (`domain/push.ts`), one sender per kind of device. A browser's goes through its push service,
 * sealed for that browser and signed with this site's own keys (VAPID).
 */
import { createHash } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sendNotification, WebPushError } from 'web-push';
import type { PushConfig } from '../../config/env.js';
import type { DeviceKind, Pusher, PushMessage, PushPayload } from '../../domain/push.js';

type Sender = Pusher['send'];

/** Notices go out one after another, so a service that doesn't answer may not hold up the rest for long. */
const TIMEOUT_MS = 10_000;
/** The browser's address is no longer in use: its owner took the permission back, or cleared the site's data. */
const GONE: ReadonlySet<number> = new Set([404, 410]);

export function createPusher(config: PushConfig): Pusher {
  const senders: Record<DeviceKind, Sender> = {
    browser: config.outboxDir === null ? webSender(config) : fileSender(config.outboxDir),
  };
  return { send: (device, message) => senders[device.kind](device, message) };
}

const payloadOf = ({ title, body, tag, path, question }: PushMessage): PushPayload => ({
  title,
  body,
  tag,
  path,
  question,
});

/**
 * The name under which the push service lets a newer message take the place of one it still holds: at most 32 letters, and
 * the service can read it, so it says nothing.
 */
const topicOf = (tag: string): string => createHash('sha256').update(tag).digest('base64url').slice(0, 32);

function webSender({ publicKey, privateKey, subject }: PushConfig): Sender {
  return async ({ endpoint, p256dh, auth }, message) => {
    try {
      await sendNotification({ endpoint, keys: { p256dh, auth } }, JSON.stringify(payloadOf(message)), {
        vapidDetails: { subject, publicKey, privateKey },
        TTL: message.keepSeconds,
        urgency: message.urgent ? 'high' : 'normal',
        topic: topicOf(message.tag),
        timeout: TIMEOUT_MS,
      });
      return 'sent';
    } catch (error) {
      if (error instanceof WebPushError && GONE.has(error.statusCode)) return 'gone';
      throw error;
    }
  };
}

/** For the browser tests: each message becomes a file in `dir`, and nothing leaves this computer. */
function fileSender(dir: string): Sender {
  let written = 0;
  return async (device, message) => {
    await mkdir(dir, { recursive: true });
    const file = join(dir, `${String(Date.now())}-${String(++written)}.json`);
    await writeFile(`${file}.part`, JSON.stringify({ endpoint: device.endpoint, message: payloadOf(message) }));
    // Renamed once it is whole: a test that watches the folder never reads half a message.
    await rename(`${file}.part`, file);
    return 'sent';
  };
}
