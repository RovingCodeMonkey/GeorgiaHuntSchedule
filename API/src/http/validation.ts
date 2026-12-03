import { ValidationError } from '../domain/errors.js';

interface ValidationOutcome {
  readonly success: boolean;
  readonly error?: { readonly issues: readonly { readonly path: readonly PropertyKey[]; readonly message: string }[] };
}

/** zValidator hook: turns a failed Zod validation into the app's 400 error (rendered by the error handler). */
export const rejectInvalid = (result: ValidationOutcome): void => {
  if (result.success) return;
  const issues = result.error?.issues ?? [];
  const message = issues.map((i) => `${i.path.map(String).join('.') || 'body'}: ${i.message}`).join('; ');
  throw new ValidationError(message || 'Invalid request');
};
