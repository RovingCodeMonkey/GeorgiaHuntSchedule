/**
 * Least-squares affine fit between two planes, for georeferencing a map from its corner points.
 * Pure. Over a few miles, a state plane map is affine in longitude and latitude to well under a metre.
 */

export type Pair = readonly [number, number];

export interface Affine {
  readonly apply: (x: number, y: number) => [number, number];
  /** The largest distance between a fitted point and its target, in the target's units. */
  readonly maxResidual: number;
}

/** Fits `to ≈ A·from + b` through three or more point pairs. */
export function fitAffine(from: readonly Pair[], to: readonly Pair[]): Affine {
  if (from.length !== to.length || from.length < 3) throw new Error('An affine fit needs three or more point pairs');
  // Normal equations for [a, b, c] in u = a·x + b·y + c (and again for v).
  const rows = from.map(([x, y]) => [x, y, 1]);
  const sum = (f: (row: number[], i: number) => number): number => rows.reduce((s, row, i) => s + f(row, i), 0);
  const m = [0, 1, 2].map((r) => [0, 1, 2].map((c) => sum((row) => (row[r] ?? 0) * (row[c] ?? 0))));
  const ru = [0, 1, 2].map((r) => sum((row, i) => (row[r] ?? 0) * (to[i]?.[0] ?? 0)));
  const rv = [0, 1, 2].map((r) => sum((row, i) => (row[r] ?? 0) * (to[i]?.[1] ?? 0)));
  const [a, b, c] = solve3(m, ru);
  const [d, e, f] = solve3(m, rv);
  const apply = (x: number, y: number): [number, number] => [a * x + b * y + c, d * x + e * y + f];
  const maxResidual = Math.max(
    ...from.map(([x, y], i) => {
      const [u, v] = apply(x, y);
      const [tu, tv] = to[i] ?? [0, 0];
      return Math.hypot(u - tu, v - tv);
    }),
  );
  return { apply, maxResidual };
}

/** Cramer's rule for a 3×3 system. */
function solve3(m: readonly (readonly number[])[], r: readonly number[]): [number, number, number] {
  const det = (k: readonly (readonly number[])[]): number => {
    const [[a = 0, b = 0, c = 0] = [], [d = 0, e = 0, f = 0] = [], [g = 0, h = 0, i = 0] = []] = k;
    return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  };
  const base = det(m);
  if (Math.abs(base) < 1e-12) throw new Error('The points are in a line: no affine fit');
  const col = (j: number): number[][] => m.map((row, i) => row.map((v, k) => (k === j ? (r[i] ?? 0) : v)));
  return [det(col(0)) / base, det(col(1)) / base, det(col(2)) / base];
}
