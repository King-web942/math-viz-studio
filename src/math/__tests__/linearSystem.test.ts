import { describe, expect, it } from 'vitest';
import {
  combineBasisVectors,
  computeRref,
  HOMOGENEOUS_PRESETS,
  solveHomogeneous3x3,
} from '../linearSystem';
import { applyMatrix3, type Matrix3 } from '../linearTransform';

function maxAbsResidual(m: Matrix3, v: [number, number, number]): number {
  const out = applyMatrix3(m, { x: v[0], y: v[1], z: v[2] });
  return Math.max(Math.abs(out.x), Math.abs(out.y), Math.abs(out.z));
}

describe('linearSystem math core', () => {
  it('solves all 4 homogeneous presets matching expected ranks and nullspace properties', () => {
    for (const preset of HOMOGENEOUS_PRESETS) {
      const sol = solveHomogeneous3x3(preset.matrix);
      expect(sol.rank).toBe(preset.expectedRank);
      expect(sol.rank + sol.nullity).toBe(3);
      expect(sol.basis).toHaveLength(sol.nullity);
      expect(sol.basisLatexList).toHaveLength(sol.nullity);

      if (preset.expectedRank === 3) {
        expect(sol.generalSolutionLatex).toBe('x = \\mathbf{0}');
      }

      for (const eta of sol.basis) {
        expect(maxAbsResidual(preset.matrix, eta)).toBeLessThan(1e-7);
      }

      const zeroRows = sol.equationPlanes.filter((p) => p.isZeroRow).length;
      if (preset.expectedRank === 0) {
        expect(zeroRows).toBe(3);
      } else {
        expect(zeroRows).toBe(0);
      }
    }
  });

  it('handles non-trivial row swaps and fractional pivots in computeRref', () => {
    const mat = [
      [0, 3, -6, 6],
      [2, 4, -2, 8],
      [1, 2, -1, 4],
    ];
    const res = computeRref(mat);
    expect(res.rank).toBe(2);
    expect(res.nullity).toBe(2);
    expect(res.pivotCols).toEqual([0, 1]);
    expect(res.freeCols).toEqual([2, 3]);

    // Row 0: x0 + 3 x2 + 0 x3 = 0 -> [1, 0, 3, 0]
    // Row 1: x1 - 2 x2 + 2 x3 = 0 -> [0, 1, -2, 2]
    // Wait: let's verify: [2, 4, -2, 8]/2 = [1, 2, -1, 4]; row0 / 3 = [0, 1, -2, 2];
    // row0 eliminated from row1: [1, 0, 3, 0]!
    expect(res.rref[0][0]).toBeCloseTo(1, 10);
    expect(res.rref[0][1]).toBeCloseTo(0, 10);
    expect(res.rref[0][2]).toBeCloseTo(3, 10);
    expect(res.rref[0][3]).toBeCloseTo(0, 10);

    expect(res.rref[1][0]).toBeCloseTo(0, 10);
    expect(res.rref[1][1]).toBeCloseTo(1, 10);
    expect(res.rref[1][2]).toBeCloseTo(-2, 10);
    expect(res.rref[1][3]).toBeCloseTo(2, 10);

    expect(res.rref[2]).toEqual([0, 0, 0, 0]);
  });

  it('produces linearly independent basis vectors for rank-1 and rank-2 systems with row swaps', () => {
    const rank1Swapped: Matrix3 = [
      [0, 0, 0],
      [0, 2, -4],
      [0, -3, 6],
    ];
    const sol1 = solveHomogeneous3x3(rank1Swapped);
    expect(sol1.rank).toBe(1);
    expect(sol1.nullity).toBe(2);
    expect(sol1.basis).toHaveLength(2);
    for (const eta of sol1.basis) {
      expect(maxAbsResidual(rank1Swapped, eta)).toBeLessThan(1e-7);
    }
    // Cross product of two basis vectors must be non-zero (linearly independent)
    const [a, b] = sol1.basis;
    const crossNorm = Math.hypot(
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    );
    expect(crossNorm).toBeGreaterThan(0.1);

    const rank2Fractional: Matrix3 = [
      [0, 2, 3],
      [3, 1, -2],
      [3, 3, 1],
    ];
    const sol2 = solveHomogeneous3x3(rank2Fractional);
    expect(sol2.rank).toBe(2);
    expect(sol2.nullity).toBe(1);
    expect(maxAbsResidual(rank2Fractional, sol2.basis[0])).toBeLessThan(1e-7);

    const combined = combineBasisVectors(sol1.basis, [1.5, -0.75]);
    expect(maxAbsResidual(rank1Swapped, combined)).toBeLessThan(1e-7);
  });

  it('handles heterogeneous-scale matrices in solveHomogeneous3x3 without false rank loss', () => {
    const fullHetero: Matrix3 = [
      [1, 1e9, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    const solFull = solveHomogeneous3x3(fullHetero);
    expect(solFull.rank).toBe(3);
    expect(solFull.nullity).toBe(0);
    expect(solFull.basis).toEqual([]);

    const mixedScale: Matrix3 = [
      [1e-7, 1e-7, 0],
      [0, 1e4, 1e4],
      [1e-7, 1e4 + 1e-7, 1e4],
    ];
    const solMixed = solveHomogeneous3x3(mixedScale);
    expect(solMixed.rank).toBe(2);
    expect(solMixed.nullity).toBe(1);
    expect(solMixed.basis).toHaveLength(1);
    expect(maxAbsResidual(mixedScale, solMixed.basis[0])).toBeLessThan(1e-7);

    const mixedSwapped: Matrix3 = [
      [1e-7, 1e4 + 1e-7, 1e4],
      [0, 1e4, 1e4],
      [1e-7, 1e-7, 0],
    ];
    const solSwapped = solveHomogeneous3x3(mixedSwapped);
    expect(solSwapped.rank).toBe(2);
    expect(solSwapped.nullity).toBe(1);
    expect(maxAbsResidual(mixedSwapped, solSwapped.basis[0])).toBeLessThan(1e-7);
  });

  it('avoids -0.00 in LaTeX outputs', () => {
    const mat: Matrix3 = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 0],
    ];
    const sol = solveHomogeneous3x3(mat);
    expect(sol.rrefLatex).not.toContain('-0');
    expect(sol.generalSolutionLatex).not.toContain('-0');
  });
});
