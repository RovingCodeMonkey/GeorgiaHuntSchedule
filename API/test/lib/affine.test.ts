import { describe, expect, it } from 'vitest';
import { fitAffine } from '../../src/lib/affine.js';

describe('fitAffine', () => {
  it('fits a frame’s corners exactly', () => {
    const fit = fitAffine(
      [
        [0, 1],
        [0, 0],
        [1, 0],
        [1, 1],
      ],
      [
        [-84.69638, 34.13269],
        [-84.69647, 34.14766],
        [-84.67793, 34.14774],
        [-84.67784, 34.13277],
      ],
    );
    expect(fit.maxResidual).toBeLessThan(1e-6);
    const [lon, lat] = fit.apply(0.5, 0.5);
    expect(lon).toBeCloseTo(-84.687155, 5);
    expect(lat).toBeCloseTo(34.14021, 5);
  });

  it('reports how far skewed points miss', () => {
    const fit = fitAffine(
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      [
        [0, 0],
        [1, 0],
        [1.2, 1],
        [0, 1],
      ],
    );
    expect(fit.maxResidual).toBeCloseTo(0.05, 6);
  });

  it('refuses points in a line', () => {
    expect(() =>
      fitAffine(
        [
          [0, 0],
          [1, 1],
          [2, 2],
        ],
        [
          [0, 0],
          [1, 1],
          [2, 2],
        ],
      ),
    ).toThrow(/line/);
  });
});
