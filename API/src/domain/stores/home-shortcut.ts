/** Storage port for the key a user's phone calls with when it gets home (personal data: not audited). */
import type { HomeShortcut, PhoneHomeEffect } from '../home-shortcut.js';

export interface HomeShortcutStore {
  of(userId: string): Promise<HomeShortcut | null>;
  /** A new key in place of the one before, which stops working at once. */
  replace(userId: string, tokenHash: string, now: Date): Promise<HomeShortcut>;
  remove(userId: string): Promise<void>;
  /**
   * The phone whose key has this hash got home: on every trip its owner is out on, what `phoneHomeMove` says, all in one
   * transaction. Gives what it did; null for a key that is wrong, was replaced, or whose account is disabled.
   */
  arrived(tokenHash: string, now: Date): Promise<readonly PhoneHomeEffect[] | null>;
}
