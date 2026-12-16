/**
 * Where each Corps project's hunting areas come from: `seed/corps-map-sources.json`, read by
 * `npm run import-corps-maps`, which writes `seed/corps-hunting-areas.geojson` (`domain/corps-areas.ts`).
 * Committed, so the areas can be read again from the same maps the same way.
 *
 * Three kinds of source:
 *  - `geopdf`: a Mobile District GeoPDF (one area a map, its coordinates in the file);
 *  - `fit`: a map without coordinates (a print map, a photo), put on the ground by control points fitted
 *    by hand to the lake's shoreline or the map's printed coordinates; its areas are read by colour, as
 *    filled areas or as what an outline drawn in a colour encloses. Close, not exact (`approximate`);
 *  - `layer`: a Corps district's ArcGIS layer of hunting areas, fetched each run.
 * Map files aren't committed (the Corps' sites refuse automated requests): each is named by its SHA-256
 * and looked up in the folder given to the command.
 */
import { z } from 'zod';

export const CORPS_MAP_SOURCES_FORMAT = 'ga-hunts/corps-map-sources/v1';

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const ColorSchema = z.string().regex(/^#[0-9a-f]{6}$/);
const UrlSchema = z.url({ protocol: /^https?$/ });

const MapFileFields = {
  /** Our public land's name, exactly. */
  land: z.string().min(1),
  /** The page the map is linked from (credited on each area). */
  url: UrlSchema,
  /** The map's file name as published, for people. */
  file: z.string().min(1),
  sha256: Sha256Schema,
};

const GeoPdfSourceSchema = z.object({
  kind: z.literal('geopdf'),
  ...MapFileFields,
  /** Replaces the map's own note as the area's designation. */
  designation: z.string().min(1).nullable().default(null),
});

/** [x1, y1, x2, y2] in map pixels: a stretch of outline a label or the frame hides. */
const BridgeSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);

const FitAreaSchema = z
  .object({
    name: z.string().min(1),
    designation: z.string().min(1),
    /** Part of the land's outline (hunting is allowed only inside the project's areas). */
    outline: z.boolean(),
    /** The area is every pixel of these colours… */
    fill: z.array(ColorSchema).min(1).optional(),
    /** …or what an outline drawn in this colour encloses. */
    line: ColorSchema.optional(),
    /** RGB distance from the colours that still counts. */
    tolerance: z.number().positive().max(255).default(24),
    /** Gaps up to twice this many pixels are closed over. */
    close_radius: z.number().int().min(0).max(10).default(2),
    bridges: z.array(BridgeSchema).default([]),
    bridge_width: z.number().int().min(1).max(15).default(3),
  })
  .refine((a) => (a.fill === undefined) !== (a.line === undefined), 'An area takes either fill colours or a line');

const FitSourceSchema = z.object({
  kind: z.literal('fit'),
  ...MapFileFields,
  /** [x, y, longitude, latitude]: map pixels (from the top-left) and where they lie. */
  control_points: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])).min(3),
  /** Only pixels in [x0, y0, x1, y1] are read (the map frame, without legend or margins). */
  crop: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable().default(null),
  /** How the control points were found, for whoever reads the map again. */
  note: z.string().min(1),
  areas: z.array(FitAreaSchema).min(1),
});

const LayerSourceSchema = z
  .object({
    kind: z.literal('layer'),
    land: z.string().min(1),
    /** The page or map viewer the layer is shown in (credited on each area). */
    url: UrlSchema,
    /** The layer (…/FeatureServer/9). */
    layer: UrlSchema,
    /** The layer's unique id field, for paging. */
    id_field: z.string().min(1),
    /** Each area's name from this field (pieces with the same name are one area)… */
    name_field: z.string().min(1).nullable().default(null),
    /** …or one name for every piece. */
    name: z.string().min(1).nullable().default(null),
    /** The designation from this field, through `designations`… */
    designation_field: z.string().min(1).nullable().default(null),
    /** Field value → designation; null leaves such pieces out. Values not listed are an error. */
    designations: z.record(z.string(), z.string().min(1).nullable()).default({}),
    /** …or one designation for every piece. */
    designation: z.string().min(1).nullable().default(null),
    outline: z.boolean(),
  })
  .refine((l) => (l.name_field === null) !== (l.name === null), 'A layer takes a name field or a name')
  .refine(
    (l) => (l.designation_field === null) !== (l.designation === null),
    'A layer takes a designation field or a designation',
  );

export const CorpsMapSourceSchema = z.discriminatedUnion('kind', [
  GeoPdfSourceSchema,
  FitSourceSchema,
  LayerSourceSchema,
]);
export type CorpsMapSource = z.infer<typeof CorpsMapSourceSchema>;
export type FitSource = z.infer<typeof FitSourceSchema>;
export type FitArea = z.infer<typeof FitAreaSchema>;
export type LayerSource = z.infer<typeof LayerSourceSchema>;

export const CorpsMapSourcesSchema = z.object({
  format: z.literal(CORPS_MAP_SOURCES_FORMAT),
  sources: z.array(CorpsMapSourceSchema).min(1),
});
export type CorpsMapSources = z.infer<typeof CorpsMapSourcesSchema>;
