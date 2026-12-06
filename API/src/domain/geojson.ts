/**
 * Validation for staff-uploaded GeoJSON (public land shapes). Accepts a FeatureCollection, a
 * Feature or a bare geometry, and flattens it to the shapes a land can store. Positions must be
 * WGS84 [longitude, latitude]; rings must be closed; sizes are capped so one upload can't
 * exhaust memory or the spatial index.
 */
import { z } from 'zod';
import type { LandGeometry } from './stores.js';

export const MAX_FEATURES = 2_000;
export const MAX_POSITIONS = 250_000;

type Position = [number, number];

/** [lon, lat] or [lon, lat, altitude]; altitude is dropped. */
const PositionSchema = z
  .tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)], z.number())
  .transform(([lon, lat]): Position => [lon, lat]);

const RingSchema = z
  .array(PositionSchema)
  .min(4, 'A polygon ring needs at least 4 positions')
  .refine(
    (ring) => {
      const [first, last] = [ring[0], ring.at(-1)];
      return first?.[0] === last?.[0] && first?.[1] === last?.[1];
    },
    { error: 'A polygon ring must end where it starts' },
  );

const PointSchema = z.object({ type: z.literal('Point'), coordinates: PositionSchema });
const MultiPointSchema = z.object({ type: z.literal('MultiPoint'), coordinates: z.array(PositionSchema).min(1) });
const PolygonSchema = z.object({ type: z.literal('Polygon'), coordinates: z.array(RingSchema).min(1) });
const MultiPolygonSchema = z.object({
  type: z.literal('MultiPolygon'),
  coordinates: z.array(z.array(RingSchema).min(1)).min(1),
});

/** A validated MultiPolygon (closed rings, WGS84 ranges), for committed outlines. */
export const MultiPolygonGeometrySchema = MultiPolygonSchema;

const ShapeSchema = z.discriminatedUnion('type', [PointSchema, MultiPointSchema, PolygonSchema, MultiPolygonSchema], {
  error: 'Shapes must be Point, MultiPoint, Polygon or MultiPolygon',
});

const GeometrySchema = z.union([
  ShapeSchema.transform((shape): LandGeometry[] => [shape]),
  z
    .object({ type: z.literal('GeometryCollection'), geometries: z.array(ShapeSchema).min(1) })
    .transform((g): LandGeometry[] => g.geometries),
]);

const FeatureSchema = z.object({
  type: z.literal('Feature'),
  geometry: GeometrySchema,
  properties: z.record(z.string(), z.unknown()).nullable().optional(),
});

/** Upload body → the shapes to store (at least one). */
export const LandGeoJsonSchema = z
  .union([
    z
      .object({ type: z.literal('FeatureCollection'), features: z.array(FeatureSchema).min(1).max(MAX_FEATURES) })
      .transform((fc) => fc.features.flatMap((f) => f.geometry)),
    FeatureSchema.transform((f) => f.geometry),
    GeometrySchema,
  ])
  .superRefine((shapes, ctx) => {
    const positions = shapes.reduce((sum, shape) => sum + positionCount(shape), 0);
    if (positions > MAX_POSITIONS) {
      ctx.addIssue({
        code: 'custom',
        message: `Too detailed: ${String(positions)} positions (at most ${String(MAX_POSITIONS)}); simplify the shapes first`,
      });
    }
  });

function positionCount(shape: LandGeometry): number {
  switch (shape.type) {
    case 'Point':
      return 1;
    case 'MultiPoint':
      return shape.coordinates.length;
    case 'Polygon':
      return shape.coordinates.reduce((n, ring) => n + ring.length, 0);
    case 'MultiPolygon':
      return shape.coordinates.reduce((n, poly) => n + poly.reduce((m, ring) => m + ring.length, 0), 0);
  }
}
