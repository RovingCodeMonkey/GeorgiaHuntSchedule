import { z } from 'zod';

/**
 * A list in the URL. The app writes lists as JSON arrays (`?animal=["Deer"]`), but a link typed
 * by a person or another site often names one value plainly (`?animal=Deer`), which the router
 * reads as a single string or number. That single value counts as a list of one, so such a link
 * filters the way it reads instead of silently showing every hunt.
 */
export function oneOrMany<T extends z.ZodType>(item: T): z.ZodPreprocess<z.ZodArray<T>> {
  return z.preprocess(
    (value: unknown): unknown[] => (Array.isArray(value) ? (value as unknown[]) : [value]),
    z.array(item),
  );
}
