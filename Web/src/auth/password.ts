import { z } from 'zod';

/** Longest password the server accepts. */
export const MAX_PASSWORD_LENGTH = 128;

export interface NewPasswordValues {
  password: string;
  confirm: string;
}

/**
 * Password policy (NIST SP 800-63B-4): length only, no composition rules. The server also
 * rejects passwords found in breaches.
 */
export function newPasswordSchema(minLength: number): z.ZodType<NewPasswordValues> {
  return z
    .object({
      password: z
        .string()
        .min(minLength, `Use at least ${minLength} characters`)
        .max(MAX_PASSWORD_LENGTH, `Use at most ${MAX_PASSWORD_LENGTH} characters`),
      confirm: z.string(),
    })
    .refine((v) => v.password === v.confirm, { path: ['confirm'], error: 'The passwords don’t match' });
}
