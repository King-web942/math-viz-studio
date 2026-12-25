import { describe, expect, it } from 'vitest';
import { IDENTITY_2, type Matrix2 } from '../linearTransform';
import {
  computeSvd2x2,
  evaluateSvdStageMatrix,
  matMul2,
  SVD_PRESETS,
  transpose2,
} from '../svd';

function frobDiff(a: Matrix2, b: Matrix2): number {
  return Math.hypot(
    a[0][0] - b[0][0],
    a[0][1] - b[0][1],
    a[1][0] - b[1][0],
    a[1][1] - b[1][1],
  );
}

describe('svd math core', () => {
  it('reconstructs A = U * Sigma * V^T with orthogonal U, V and ordered singular values across all presets', () => {
    for (const preset of SVD_PRESETS) {
      const svd = computeSvd2x2(preset.matrix);
      expect(svd.sigma[0]).toBeGreaterThanOrEqual(svd.sigma[1]);
      expect(svd.sigma[1]).toBeGreaterThanOrEqual(0);
      expect(svd.detV).toBeCloseTo(1, 9);

      const uOrth = matMul2(transpose2(svd.U), svd.U);
      const vOrth = matMul2(transpose2(svd.V), svd.V);
      expect(frobDiff(uOrth, IDENTITY_2)).toBeLessThan(1e-9);
      expect(frobDiff(vOrth, IDENTITY_2)).toBeLessThan(1e-9);

      const sigmaMat: Matrix2 = [
        [svd.sigma[0], 0],
        [0, svd.sigma[1]],
      ];
      const reconstructed = matMul2(svd.U, matMul2(sigmaMat, svd.VT));
      expect(frobDiff(reconstructed, preset.matrix)).toBeLessThan(1e-9);
    }
  });

  it('handles zero, rank-1 singular, equal singular values, and negative-determinant edge cases', () => {
    const zeroSvd = computeSvd2x2([
      [0, 0],
      [0, 0],
    ]);
    expect(zeroSvd.sigma).toEqual([0, 0]);
    expect(zeroSvd.rank).toBe(0);
    expect(zeroSvd.conditionNumber).toBeNull();
    expect(zeroSvd.U).toEqual(IDENTITY_2);
    expect(zeroSvd.V).toEqual(IDENTITY_2);

    const rank1Mat: Matrix2 = [
      [1.6, 0.8],
      [0.8, 0.4],
    ];
    const rank1Svd = computeSvd2x2(rank1Mat);
    expect(rank1Svd.rank).toBe(1);
    expect(rank1Svd.conditionNumber).toBeNull();
    expect(rank1Svd.sigma[0]).toBeCloseTo(2, 9);
    expect(rank1Svd.sigma[1]).toBeCloseTo(0, 9);
    expect(frobDiff(rank1Svd.rank1Matrix, rank1Mat)).toBeLessThan(1e-9);

    const equalRot: Matrix2 = [
      [0, -2],
      [2, 0],
    ];
    const eqSvd = computeSvd2x2(equalRot);
    expect(eqSvd.sigma[0]).toBeCloseTo(2, 9);
    expect(eqSvd.sigma[1]).toBeCloseTo(2, 9);
    expect(eqSvd.conditionNumber).toBeCloseTo(1, 9);
    const eqReconstructed = matMul2(
      eqSvd.U,
      matMul2(
        [
          [eqSvd.sigma[0], 0],
          [0, eqSvd.sigma[1]],
        ],
        eqSvd.VT,
      ),
    );
    expect(frobDiff(eqReconstructed, equalRot)).toBeLessThan(1e-9);

    const negDetMat: Matrix2 = [
      [1.6, 0.5],
      [0.4, -1.2],
    ];
    const negSvd = computeSvd2x2(negDetMat);
    expect(negSvd.detV).toBeCloseTo(1, 9);
    expect(negSvd.detU).toBeCloseTo(-1, 9);

    // Ill-conditioned near-rank-1 with negative minor singular orientation
    const illCond: Matrix2 = [
      [1e6, 0],
      [0, -1e-6],
    ];
    const illSvd = computeSvd2x2(illCond);
    expect(illSvd.detU).toBeCloseTo(-1, 9);
    const illReconstructed = matMul2(
      illSvd.U,
      matMul2(
        [
          [illSvd.sigma[0], 0],
          [0, illSvd.sigma[1]],
        ],
        illSvd.VT,
      ),
    );
    expect(illReconstructed[0][0]).toBeCloseTo(1e6, 6);
    expect(illReconstructed[1][1]).toBeCloseTo(-1e-6, 12);
    expect(frobDiff(illReconstructed, illCond)).toBeLessThan(1e-9);
    expect(frobDiff(evaluateSvdStageMatrix(illSvd, 3), illCond)).toBeLessThan(1e-9);
  });

  it('evaluates exact stage endpoints at progress = 0, 1, 2, 3 including negative-det reflection and rank1Only', () => {
    for (const preset of SVD_PRESETS) {
      const svd = computeSvd2x2(preset.matrix);

      // Progress 0 -> I_2
      expect(frobDiff(evaluateSvdStageMatrix(svd, 0), IDENTITY_2)).toBeLessThan(1e-9);
      // Progress 1 -> V^T
      expect(frobDiff(evaluateSvdStageMatrix(svd, 1), svd.VT)).toBeLessThan(1e-9);
      // Progress 2 -> Sigma * V^T
      const stage2Expected = matMul2(
        [
          [svd.sigma[0], 0],
          [0, svd.sigma[1]],
        ],
        svd.VT,
      );
      expect(frobDiff(evaluateSvdStageMatrix(svd, 2), stage2Expected)).toBeLessThan(1e-9);
      // Progress 3 -> A
      expect(frobDiff(evaluateSvdStageMatrix(svd, 3), preset.matrix)).toBeLessThan(1e-9);

      // Rank-1 mode at progress 3 -> rank1Matrix
      expect(
        frobDiff(evaluateSvdStageMatrix(svd, 3, true), svd.rank1Matrix),
      ).toBeLessThan(1e-9);
    }

    // Check continuity across stage 2 -> 3 boundary for negative-determinant matrix
    const refl = SVD_PRESETS.find((p) => p.id === 'reflection')!;
    const reflSvd = computeSvd2x2(refl.matrix);
    const before = evaluateSvdStageMatrix(reflSvd, 2);
    const slightlyAfter = evaluateSvdStageMatrix(reflSvd, 2 + 1e-6);
    expect(frobDiff(before, slightlyAfter)).toBeLessThan(1e-4);
  });
});
