/** Authenticator-app codes (RFC 6238), as phones compute them. Pure. */
import { createHmac } from 'node:crypto';

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s). */
export function totp(secret: Uint8Array, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0xf;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** RFC 4648 base32 without padding, as authenticator apps take a key typed in. */
export function base32Encode(bytes: Uint8Array): string {
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i < bits.length; i += 5) out += BASE32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)] ?? '';
  return out;
}

/** RFC 4648 base32 (an `otpauth://` link's `secret`), padding optional. */
export function base32Decode(text: string): Uint8Array {
  const alphabet = BASE32;
  let bits = '';
  for (const ch of text.replace(/=+$/, '').toUpperCase()) {
    const v = alphabet.indexOf(ch);
    if (v < 0) throw new Error(`bad base32 "${ch}"`);
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Uint8Array.from(bytes);
}

/** The key an `otpauth://` link carries, as the bytes a code is computed from. */
export function keyFromTotpUri(totpURI: string): Uint8Array {
  return base32Decode(new URL(totpURI).searchParams.get('secret') ?? '');
}

/**
 * The key from Better Auth's decrypted `two_factor.secret`: its own secrets are used as text,
 * ones imported from other apps are stored as `base32:<key>`.
 */
export function keyFromStoredSecret(decrypted: string): Uint8Array {
  return decrypted.startsWith('base32:')
    ? base32Decode(decrypted.slice('base32:'.length))
    : new TextEncoder().encode(decrypted);
}
