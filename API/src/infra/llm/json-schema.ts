import { z } from 'zod';

/** Converts a Zod schema to a plain JSON Schema object suitable for provider structured-output APIs. */
export function toProviderJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { target: 'draft-2020-12' }) as Record<string, unknown>;
  return rest;
}
