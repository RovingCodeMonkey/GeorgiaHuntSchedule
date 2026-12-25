import { userNameProblem } from '@ga-hunts/api/user-names';
import { z } from 'zod';

/** A person's own name, with the server's rules. */
export const userNameSchema = z
  .string()
  .trim()
  .superRefine((name, ctx) => {
    const problem = userNameProblem(name);
    if (problem !== null) ctx.addIssue({ code: 'custom', message: problem });
  });
