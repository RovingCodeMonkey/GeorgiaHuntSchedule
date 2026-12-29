import { z } from 'zod';

export const ExportFormatSchema = z.enum(['json', 'csv', 'xlsx']);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;

/** Parses "11-23,32-57" into a sorted, de-duplicated list of 1-based page numbers. */
export const PageListSchema = z
  .string()
  .regex(/^\s*\d+(\s*-\s*\d+)?(\s*,\s*\d+(\s*-\s*\d+)?)*\s*$/, 'Expected a list like "11-23,32-57"')
  .transform((value): number[] => {
    const pages = new Set<number>();
    for (const part of value.split(',')) {
      const [start = 0, end = start] = part.split('-').map((n) => Number(n.trim()));
      for (let p = Math.min(start, end); p <= Math.max(start, end); p++) pages.add(p);
    }
    return [...pages].sort((x, y) => x - y);
  });

const booleanString = z.enum(['true', 'false']).transform((v) => v === 'true');

/** An uploaded PDF. Its name is stored with the job, the import and the change history, and shown on the staff pages. */
export const PdfFileSchema = z
  .instanceof(File, { error: 'A PDF file is required in the "file" field' })
  .refine((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'), 'File must be a PDF')
  .refine((f) => f.name.length <= 200, 'The file’s name is longer than 200 characters: rename it first');

/** multipart/form-data body for POST /api/admin/imports. */
export const ExtractFormSchema = z.object({
  file: PdfFileSchema,
  /** First calendar year of the regulation season (2026 for "2026–2027"). Auto-detected if omitted. */
  season_start_year: z.coerce.number().int().min(2000).max(2100).optional(),
  /** Override automatic page selection (1-based PDF page numbers). */
  pages: PageListSchema.optional(),
  /** Override automatic legend-page detection (1-based PDF page number). */
  legend_page: z.coerce.number().int().min(1).optional(),
  /** Set "false" to run the deterministic parser only (no LLM gap filling). */
  use_llm: booleanString.optional(),
  /** Set "true" to persist a booklet even when verification checks fail. */
  force: booleanString.optional(),
});
export type ExtractForm = z.infer<typeof ExtractFormSchema>;

/** A positive integer `:id` path parameter (public lands, hunts, imports; public and staff routes alike). */
export const IdParamSchema = z.object({ id: z.coerce.number().int().positive() });

/** Query string for GET /api/public-lands/near. */
export const NearQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
  radius_miles: z.coerce.number().positive().max(500).default(25),
  /** Only lands where this animal is generally available (e.g. "Deer"). */
  animal: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});
export type NearQuery = z.infer<typeof NearQuerySchema>;
