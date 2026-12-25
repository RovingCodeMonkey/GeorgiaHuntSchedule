/** Notifications in tests: what a browser hands over, keys made for one run, and a pusher that keeps every message. */
import { createECDH, randomBytes } from 'node:crypto';
import type { DeviceState, Pusher, PushMessage } from '../../src/domain/push.js';

/** Made here, never a real site's. */
export function vapidEnv(): Record<'VAPID_PUBLIC_KEY' | 'VAPID_PRIVATE_KEY' | 'VAPID_SUBJECT', string> {
  const pair = createECDH('prime256v1');
  pair.generateKeys();
  // A key that starts with a zero byte comes out shorter.
  const secret = Buffer.concat([Buffer.alloc(32), pair.getPrivateKey()]).subarray(-32);
  return {
    VAPID_PUBLIC_KEY: pair.getPublicKey('base64url'),
    VAPID_PRIVATE_KEY: secret.toString('base64url'),
    VAPID_SUBJECT: 'mailto:owner@example.org',
  };
}

/** What `PushSubscription.toJSON()` holds. */
export function subscription(name: string, host = 'fcm.googleapis.com') {
  const pair = createECDH('prime256v1');
  return {
    endpoint: `https://${host}/fcm/send/${name}`,
    expirationTime: null,
    keys: { p256dh: pair.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') },
  };
}

export interface SentPush {
  /** The last part of the phone's address: the `name` given to `subscription`. */
  readonly to: string;
  readonly device: DeviceState;
  readonly message: PushMessage;
}

export function memoryPusher(): Pusher & { readonly sent: SentPush[]; answer: () => Promise<'sent' | 'gone'> } {
  const sent: SentPush[] = [];
  return {
    sent,
    answer: () => Promise.resolve('sent'),
    async send(device, message) {
      const outcome = await this.answer();
      if (outcome === 'sent') sent.push({ to: device.endpoint.split('/').at(-1) ?? '', device, message });
      return outcome;
    },
  };
}
