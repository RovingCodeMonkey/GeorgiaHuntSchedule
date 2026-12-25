/** Storage port for the phones and computers that get notifications (personal data: not audited). */
import type { DeviceState, PushChoices, PushTarget } from '../push.js';

export interface DeviceStore {
  /**
   * The browser of this sign-in gets notifications from now on, in place of what this sign-in, or anyone else in the same
   * browser, had turned on. It goes when the sign-in ends, however that happens.
   */
  add(userId: string, sessionId: string, target: PushTarget): Promise<void>;
  ofSession(sessionId: string): Promise<DeviceState | null>;
  removeOfSession(sessionId: string): Promise<void>;
  /** The push service says it is gone. */
  remove(id: number): Promise<void>;
  choices(userId: string): Promise<PushChoices>;
  setChoices(userId: string, choices: PushChoices): Promise<void>;
}
