/**
 * The test every antler estimate must pass (trophy plan, section 2): predict each scored area from
 * all the others and compare the average miss. A new source goes into the estimate only if it lowers
 * the miss by this test. Pure; `npm run antler-test` runs it on the database.
 */

/** One scored area, with what an estimate could use. */
export interface BacktestPoint {
  readonly name: string;
  /** The area's best buck, in inches. */
  readonly score: number;
  /** The highest record of its counties (list or registry), in inches; null when none. */
  readonly countyRecord: number | null;
  /** ln(1 + registry bucks per 100 sq mi), averaged over its counties. */
  readonly logDensity: number;
  /** Bucks checked in per season; null without check-in data. */
  readonly checkins: number | null;
}

export interface BacktestResult {
  readonly method: string;
  /** Average miss, inches. */
  readonly miss: number;
  readonly areas: number;
}

/** Least squares with an intercept: coefficients [b0, b1, …]. Null when the system is singular. */
export function leastSquares(rows: readonly (readonly number[])[], ys: readonly number[]): number[] | null {
  const k = (rows[0]?.length ?? 0) + 1;
  // The normal equations [XᵀX | Xᵀy], k rows of k + 1 cells.
  const a: number[][] = [];
  for (let r = 0; r < k; r++) a.push(new Array<number>(k + 1).fill(0));
  const get = (r: number, c: number): number => a[r]?.[c] ?? 0;
  const add = (r: number, c: number, v: number): void => {
    const row = a[r];
    if (row) row[c] = (row[c] ?? 0) + v;
  };
  rows.forEach((row, i) => {
    const x = [1, ...row];
    const y = ys[i] ?? 0;
    for (let r = 0; r < k; r++) {
      const xr = x[r] ?? 0;
      for (let c = 0; c < k; c++) add(r, c, xr * (x[c] ?? 0));
      add(r, k, xr * y);
    }
  });
  for (let col = 0; col < k; col++) {
    let pivot = col;
    for (let r = col + 1; r < k; r++) {
      if (Math.abs(get(r, col)) > Math.abs(get(pivot, col))) pivot = r;
    }
    if (Math.abs(get(pivot, col)) < 1e-12) return null;
    const [top, best] = [a[col], a[pivot]];
    if (top && best) [a[col], a[pivot]] = [best, top];
    for (let r = 0; r < k; r++) {
      if (r === col) continue;
      const f = get(r, col) / get(col, col);
      for (let c = col; c <= k; c++) add(r, c, -f * get(col, c));
    }
  }
  // Gauss–Jordan leaves the matrix diagonal: each unknown is its row's right side over its pivot.
  return a.map((_, r) => get(r, k) / get(r, r));
}

/** Leave-one-out average miss of each way to estimate, best first. */
export function backtest(points: readonly BacktestPoint[], defaultCheckins: number): BacktestResult[] {
  const withRecord = points.filter((p) => p.countyRecord !== null);
  const checkins = (p: BacktestPoint): number => Math.log1p(p.checkins ?? defaultCheckins);
  const methods: {
    method: string;
    set: readonly BacktestPoint[];
    predict: (train: BacktestPoint[], p: BacktestPoint) => number | null;
  }[] = [
    {
      method: 'The brief’s rule (81.5% of the county record)',
      set: withRecord,
      predict: (_t, p) => 0.815 * (p.countyRecord ?? 0),
    },
    { method: '75% of the county record', set: withRecord, predict: (_t, p) => 0.75 * (p.countyRecord ?? 0) },
    {
      method: 'The average score of all areas',
      set: withRecord,
      predict: (t) => t.reduce((s, q) => s + q.score, 0) / t.length,
    },
    {
      method: 'A line fitted to the county record',
      set: withRecord,
      predict: (t, p) =>
        fitted(
          t.map((q) => [q.countyRecord ?? 0]),
          t,
          [p.countyRecord ?? 0],
        ),
    },
    {
      method: 'Registry bucks for the county’s size',
      set: withRecord,
      predict: (t, p) =>
        fitted(
          t.map((q) => [q.logDensity]),
          t,
          [p.logDensity],
        ),
    },
    {
      method: 'Registry bucks for the county’s size, and bucks checked in on the area',
      set: withRecord,
      predict: (t, p) =>
        fitted(
          t.map((q) => [q.logDensity, checkins(q)]),
          t,
          [p.logDensity, checkins(p)],
        ),
    },
  ];
  return methods
    .map(({ method, set, predict }) => {
      let total = 0;
      let n = 0;
      set.forEach((p, i) => {
        const guess = predict(
          set.filter((_q, j) => j !== i),
          p,
        );
        if (guess === null) return;
        total += Math.abs(guess - p.score);
        n++;
      });
      return { method, miss: n > 0 ? total / n : Number.NaN, areas: n };
    })
    .sort((a, b) => a.miss - b.miss);
}

function fitted(
  xs: readonly (readonly number[])[],
  train: readonly BacktestPoint[],
  x: readonly number[],
): number | null {
  const b = leastSquares(
    xs,
    train.map((q) => q.score),
  );
  return b ? x.reduce((sum, v, i) => sum + v * (b[i + 1] ?? 0), b[0] ?? 0) : null;
}
