import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REGRESSION_POINTS,
  LEAST_SQUARES_PRESETS,
  formatErrorScalar,
  solveLinearRegression2D,
  solveLinearSystemAndLeastSquares,
} from '../leastSquaresSubspaces';

function dot(a: readonly number[], b: readonly number[]): number {
  return a.reduce((s, v, i) => s + v * b[i], 0);
}

function matVec(m: ReadonlyArray<ReadonlyArray<number>>, v: readonly number[]): number[] {
  return m.map((row) => dot(row, v));
}

describe('leastSquaresSubspaces kernel', () => {
  it('solves unique 3x3 preset exactly with zero residual and valid subspaces', () => {
    const p = LEAST_SQUARES_PRESETS.find((x) => x.id === 'unique_3x3')!;
    const res = solveLinearSystemAndLeastSquares(p.matrix, p.b);
    expect(res.solutionStatus).toBe('unique');
    expect(res.hasSolution).toBe(true);
    expect(res.rank).toBe(3);
    expect(res.nullity).toBe(0);
    expect(res.isColumnFullRank).toBe(true);
    expect(res.warning).toBeNull();
    expect(res.xParticular).not.toBeNull();
    for (let i = 0; i < 3; i++) {
      expect(res.xParticular![i]).toBeCloseTo(1, 10);
      expect(res.xHat[i]).toBeCloseTo(1, 10);
      expect(res.residual[i]).toBeCloseTo(0, 10);
    }
    expect(res.subspaces.colDim + res.subspaces.leftNullDim).toBe(3);
    expect(res.subspaces.rowDim + res.subspaces.nullDim).toBe(3);
  });

  it('solves infinite 3x3 preset as affine shifted nullspace x_p + k*eta', () => {
    const p = LEAST_SQUARES_PRESETS.find((x) => x.id === 'infinite_3x3')!;
    const res = solveLinearSystemAndLeastSquares(p.matrix, p.b);
    expect(res.solutionStatus).toBe('infinite');
    expect(res.hasSolution).toBe(true);
    expect(res.rank).toBe(2);
    expect(res.nullity).toBe(1);
    expect(res.xParticular).not.toBeNull();
    expect(res.subspaces.nullBasis).toHaveLength(1);

    const eta = res.subspaces.nullBasis[0];
    const shifted = res.xParticular!.map((v, i) => v + 2.5 * eta[i]);
    const axp = matVec(p.matrix, res.xParticular!);
    const ashifted = matVec(p.matrix, shifted);
    for (let i = 0; i < 3; i++) {
      expect(axp[i]).toBeCloseTo(p.b[i], 9);
      expect(ashifted[i]).toBeCloseTo(p.b[i], 9);
    }
    expect(res.subspaces.colLeftNullMaxDot).toBeLessThan(1e-9);
    expect(res.subspaces.rowNullMaxDot).toBeLessThan(1e-9);
  });

  it('solves overdetermined 3x2 least-squares preset with orthogonal residual in Null(A^T)', () => {
    const p = LEAST_SQUARES_PRESETS.find((x) => x.id === 'ls_3x2')!;
    const res = solveLinearSystemAndLeastSquares(p.matrix, p.b);
    expect(res.solutionStatus).toBe('none');
    expect(res.hasSolution).toBe(false);
    expect(res.isColumnFullRank).toBe(true);
    expect(res.warning).toBeNull();
    expect(res.residualNorm).toBeGreaterThan(1e-3);
    expect(res.normalEqResidual).toBeLessThan(1e-9);
    expect(res.atResidualNorm).toBeLessThan(1e-9);
    expect(res.subspaces.colLeftNullMaxDot).toBeLessThan(1e-9);
    expect(res.subspaces.rowNullMaxDot).toBeLessThan(1e-9);

    for (const colVec of res.subspaces.colBasis) {
      expect(Math.abs(dot(colVec, res.residual))).toBeLessThan(1e-9);
    }
  });

  it('handles column-rank-deficient 3x2 matrix without NaN and returns minimum-norm LS solution', () => {
    const p = LEAST_SQUARES_PRESETS.find((x) => x.id === 'rank_def_3x2')!;
    const res = solveLinearSystemAndLeastSquares(p.matrix, p.b);
    expect(res.isColumnFullRank).toBe(false);
    expect(res.warning).toContain('列向量线性相关');
    expect(res.xHat.every((v) => Number.isFinite(v))).toBe(true);
    expect(res.bHat.every((v) => Number.isFinite(v))).toBe(true);
    expect(res.normalEqResidual).toBeLessThan(1e-9);
    expect(res.atResidualNorm).toBeLessThan(1e-9);

    // Minimum-norm solution lies in Row(A), so orthogonal to Null(A)
    for (const nVec of res.subspaces.nullBasis) {
      expect(Math.abs(dot(res.xHat, nVec))).toBeLessThan(1e-9);
    }
    // Verify bHat = A xHat
    const axHat = matVec(p.matrix, res.xHat);
    for (let i = 0; i < 3; i++) {
      expect(axHat[i]).toBeCloseTo(res.bHat[i], 9);
    }
  });

  it('handles zero matrix safely without NaN', () => {
    const res = solveLinearSystemAndLeastSquares(
      [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
      [1, 2, 3],
    );
    expect(res.solutionStatus).toBe('none');
    expect(res.rank).toBe(0);
    expect(res.nullity).toBe(3);
    expect(res.xHat).toEqual([0, 0, 0]);
    expect(res.bHat).toEqual([0, 0, 0]);
    expect(res.residual).toEqual([1, 2, 3]);
    expect(res.subspaces.leftNullDim).toBe(3);
  });

  it('verifies 2D linear regression normal equations and degeneracy guards', () => {
    const reg = solveLinearRegression2D(DEFAULT_REGRESSION_POINTS);
    expect(reg.valid).toBe(true);
    expect(Math.abs(reg.sumE)).toBeLessThan(1e-9);
    expect(Math.abs(reg.sumXE)).toBeLessThan(1e-9);
    expect(reg.sse).toBeGreaterThan(0);
    expect(reg.rSquared).toBeGreaterThan(0.95);
    expect(formatErrorScalar(1e-8)).toBe('0');

    // Less than 2 points
    const tooFew = solveLinearRegression2D([{ id: 1, x: 0, y: 1 }]);
    expect(tooFew.valid).toBe(false);
    expect(tooFew.reason).toContain('至少需要 2 个散点');

    // All equal x coordinates
    const vertical = solveLinearRegression2D([
      { id: 1, x: 1, y: -1 },
      { id: 2, x: 1, y: 2 },
      { id: 3, x: 1, y: 5 },
    ]);
    expect(vertical.valid).toBe(false);
    expect(vertical.reason).toContain('列秩亏');
  });
});
