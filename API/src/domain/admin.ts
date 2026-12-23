/**
 * Request schemas for the staff API (`/api/admin/*`). Bodies are JSON; every edit names the
 * `version` it was based on, so a stale edit fails with 409 instead of overwriting.
 */
import { ClashAnswerInputSchema, StaffAntlersInputSchema } from './antlers.js';
import { z } from 'zod';
import { LandGeoJsonSchema } from './geojson.js';
import { RESERVED_GEOMETRY_SOURCES } from './land-outlines.js';
import { LocationTypeSchema } from './hunt.js';
import { ROLE_NAMES, type RoleName } from './permissions.js';
import { SearchFields, toSearchInput, type HuntSearchInput } from './hunt-search.js';
import { HUNT_ORIGINS, LOOKUP_KINDS, type HuntChange, type PublicLandInput } from './stores.js';
import { StaffAmenitiesSchema } from './wma-info.js';

const label = (max: number): z.ZodString => z.string().trim().min(1).max(max);
const id = z.coerce.number().int().positive();
const version = z.number().int().min(1);

export const VersionQuerySchema = z.object({ version: z.coerce.number().int().min(1) });

// ----- hunts ----------------------------------------------------------------

const HuntFields = z.object({
  location_type: LocationTypeSchema,
  location_name: label(300),
  public_land_id: z.number().int().positive().nullable(),
  counties: z.array(label(100)).max(200),
  animal: label(100),
  weapon_type: label(100),
  start_date: z.iso.date().nullable(),
  end_date: z.iso.date().nullable(),
  /** Canonical tags plus derived text ("Quota: 30"), as imported. */
  specifications: z.array(label(200)).max(50),
  bag_limit_notes: z.string().max(4000),
  source_page: z.number().int().min(1).max(10_000),
  source_text: z.string().max(10_000),
});

/** The same rules imported rows follow (see `HuntRecordSchema`), plus a sane date order. */
function huntRules(h: z.output<typeof HuntFields>, ctx: z.RefinementCtx): void {
  if ((h.start_date === null) !== (h.end_date === null)) {
    ctx.addIssue({ code: 'custom', path: ['end_date'], message: 'Give both dates, or neither' });
  }
  if (h.start_date !== null && h.end_date !== null && h.end_date < h.start_date) {
    ctx.addIssue({ code: 'custom', path: ['end_date'], message: 'The end date must be on or after the start date' });
  }
  if (
    h.start_date === null &&
    !h.specifications.includes('Dates Not Published') &&
    !h.specifications.includes('State Season')
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['specifications'],
      message: 'A hunt without dates must be tagged "Dates Not Published" or "State Season"',
    });
  }
}

export const HuntCreateSchema = HuntFields.extend({
  season_start_year: z.number().int().min(1900).max(2200),
}).superRefine(huntRules);
export const HuntUpdateSchema = HuntFields.extend({ version }).superRefine(huntRules);
export const VersionBodySchema = z.object({ version });

/** Staff's amenities for a land, with the land's version read. */
export const AmenitiesBodySchema = StaffAmenitiesSchema.extend({ version });

/** Staff's trophy antler score for a land, with the land's version read. */
export const AntlersBodySchema = StaffAntlersInputSchema.extend({ version });

/** `PUT /api/admin/data/loads/:id/choices`: staff's answer to each clash, by land id, with the staff score it answers. */
export const ClashChoicesBodySchema = z.object({
  choices: z.record(z.string().regex(/^\d+$/), ClashAnswerInputSchema).refine((c) => Object.keys(c).length <= 500, {
    error: 'At most 500 answers at once',
  }),
});

/**
 * `PUT /api/admin/public-lands/:id/feral-hogs`: staff's hog marks on the land ('' = the whole land)
 * or its sections (booklet location names); `status` null clears a mark (back to the evidence).
 */
export const FeralHogsBodySchema = z.object({
  version,
  marks: z
    .array(
      z.object({
        location_name: z.string().trim().max(300),
        status: z.enum(['yes', 'no']).nullable(),
        note: z.string().trim().max(500).nullish(),
      }),
    )
    .min(1)
    .max(200)
    .refine((marks) => new Set(marks.map((m) => m.location_name.toLowerCase())).size === marks.length, {
      error: 'Each section may appear once',
    }),
});

export function toHuntChange(body: z.output<typeof HuntFields>): HuntChange {
  return {
    location_type: body.location_type,
    location_name: body.location_name,
    counties: body.counties,
    animal: body.animal,
    weapon_type: body.weapon_type,
    start_date: body.start_date,
    end_date: body.end_date,
    specifications: body.specifications,
    bag_limit_notes: body.bag_limit_notes,
    source_page: body.source_page,
    source_text: body.source_text,
    publicLandId: body.public_land_id,
  };
}

/** The public search filters, plus origin, free text and "has newer booklet data waiting". */
export const AdminHuntSearchSchema = SearchFields.extend({
  origin: z.enum(HUNT_ORIGINS).optional(),
  q: z.string().trim().max(200).optional(),
  pending: z.boolean().optional(),
}).transform((input, ctx): HuntSearchInput => {
  const search = toSearchInput(input, ctx);
  return {
    ...search,
    filter: {
      ...search.filter,
      ...(input.origin === undefined ? {} : { origins: [input.origin] }),
      ...(input.q ? { text: input.q } : {}),
      ...(input.pending ? { pendingImport: true } : {}),
    },
  };
});

// ----- lookups --------------------------------------------------------------

export const LookupKindParamSchema = z.object({ kind: z.enum(LOOKUP_KINDS) });
export const LookupEntryParamSchema = z.object({ kind: z.enum(LOOKUP_KINDS), id });
export const LookupNameSchema = z.object({ name: label(100) });
export const LookupMergeSchema = z.object({ into: z.number().int().positive() });

// ----- public lands ---------------------------------------------------------

const PublicLandFields = z.object({
  name: label(200),
  location_type: LocationTypeSchema.nullable(),
  zones: z.array(label(50)).max(20),
  counties: z.array(label(100)).max(60),
  /** The land's map point (the locations-file point). */
  position: z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }).nullable(),
});

export const PublicLandCreateSchema = PublicLandFields;
export const PublicLandUpdateSchema = PublicLandFields.extend({ version });

export function toPublicLandInput(body: z.output<typeof PublicLandFields>): PublicLandInput {
  return {
    name: body.name,
    locationType: body.location_type,
    zones: body.zones,
    counties: body.counties,
    position: body.position,
  };
}

/** Where shapes came from, e.g. the uploaded file's name; uploads replace that source's shapes. */
const GeometrySource = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[\w .()-]+$/, 'Use letters, digits, spaces and . ( ) - _ only');

export const GeometryUploadSchema = z.object({
  version,
  source: GeometrySource.refine((s) => !RESERVED_GEOMETRY_SOURCES.includes(s), {
    error: 'That name is kept for the locations-file point and the published outline; rename the file',
  }),
  geojson: LandGeoJsonSchema,
});
/** Deleting the `seed` source hides the published outline; the locations-file point can't be deleted here. */
export const GeometryDeleteQuerySchema = z.object({
  version: z.coerce.number().int().min(1),
  source: GeometrySource.refine((s) => s !== 'csv', {
    error: "The locations-file point is changed with the land's position",
  }),
});

// ----- users ----------------------------------------------------------------

const RoleSchema = z.enum(ROLE_NAMES as [RoleName, ...RoleName[]]);

/** Better Auth user ids: random letters and digits. */
export const UserIdParamSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/),
});

export const InviteSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  name: label(100),
  role: RoleSchema,
});

export const SetRoleSchema = z.object({ role: RoleSchema });

export const DisableUserSchema = z.object({
  reason: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
});

// ----- audit ----------------------------------------------------------------

export const AuditQuerySchema = z.object({
  entity: z.string().trim().max(50).optional(),
  entity_id: z.string().trim().max(100).optional(),
  actor: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
