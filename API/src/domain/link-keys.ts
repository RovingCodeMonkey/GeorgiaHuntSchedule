/**
 * Keys in links that work without signing in: `<id>.<signature>`. The signature covers what the key is for, the row's id
 * and a random value in the row (its nonce), under a key made from the sign-in secret. So the database holds no working
 * link, a key for one purpose is worth nothing for another, and a new nonce ends every link made before it. Checking
 * tries each configured secret, so changing the secret cuts nobody off.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** `answer`: one "Are you back?" question. `follow`: one follower's page. `stop`: turns that follower's emails off. `stop_ask`: stops a nearby ask. */
export const LINK_PURPOSES = ['answer', 'follow', 'stop', 'stop_ask'] as const;
export type LinkPurpose = (typeof LINK_PURPOSES)[number];

export interface LinkKeys {
  sign(purpose: LinkPurpose, id: number, nonce: string): string;
  /** The row a key names, before anything of it is checked; null when it doesn't read as a key. */
  idOf(key: string): number | null;
  verify(purpose: LinkPurpose, key: string, nonce: string): boolean;
}

export const newNonce = (): string => randomBytes(18).toString('base64url');

const KEY = /^(\d{1,15})\.([\w-]{43})$/;

/** From the sign-in settings (`AuthConfig`): the versioned secrets, newest first, then the one from before them. */
export function linkKeys(auth: {
  readonly secret: string;
  readonly secrets: readonly { readonly value: string }[];
}): LinkKeys {
  const keys = [...auth.secrets.map((s) => s.value), auth.secret].map((secret) =>
    createHmac('sha256', secret).update('ga-hunts link keys, 1').digest(),
  );
  const signature = (key: Buffer, purpose: LinkPurpose, id: number, nonce: string): Buffer =>
    createHmac('sha256', key)
      .update([purpose, String(id), nonce].join('\n'))
      .digest();
  const idOf = (key: string): number | null => {
    const id = KEY.exec(key)?.[1];
    return id === undefined ? null : Number(id);
  };
  return {
    sign(purpose, id, nonce) {
      const [newest] = keys;
      if (!newest) throw new Error('Link keys need a sign-in secret');
      return `${String(id)}.${signature(newest, purpose, id, nonce).toString('base64url')}`;
    },
    idOf,
    verify(purpose, key, nonce) {
      const id = idOf(key);
      const given = Buffer.from(KEY.exec(key)?.[2] ?? '', 'base64url');
      if (id === null) return false;
      return keys.some((k) => {
        const right = signature(k, purpose, id, nonce);
        return given.length === right.length && timingSafeEqual(given, right);
      });
    },
  };
}
