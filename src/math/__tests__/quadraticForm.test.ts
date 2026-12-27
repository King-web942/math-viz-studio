import katex from 'katex';
import { describe, expect, it } from 'vitest';
import {
  QUADRATIC_2D_PRESETS,
  QUADRATIC_3D_PRESETS,
  analyzeQuadraticForm2,
  analyzeQuadraticForm3,
  evalQuadratic2,
  formatNormalFormLatex,
  formatQuadraticForm2Latex,
  formatQuadraticForm3Latex,
  sampleQuadratic2LevelCurves,
} from '../quadraticForm';

describe('quadraticForm kernel', () => {
  it('diagonalizes all 2D presets at optimal angle θ* and zeroes cross term', () => {
    for (const p of QUADRATIC_2D_PRESETS) {
      const res = analyzeQuadraticForm2(p.a11, p.a12, p.a22, 0);
      const diag = analyzeQuadraticForm2(p.a11, p.a12, p.a22, res.thetaStarRad);
      expect(Math.abs(diag.crossTerm)).toBeLessThan(1e-10);
      const diagVals = [diag.a11Prime, diag.a22Prime].sort((a, b) => b - a);
      expect(diagVals[0]).toBeCloseTo(res.lambda1, 9);
      expect(diagVals[1]).toBeCloseTo(res.lambda2, 9);
    }
  });

  it('classifies all 2D definiteness cases and handles repeated eigenvalue and zero matrix', () => {
    expect(analyzeQuadraticForm2(1.5, 0.7, 1.1).kind).toBe('positive_definite');
    expect(analyzeQuadraticForm2(-1.5, -0.6, -1.0).kind).toBe('negative_definite');
    expect(analyzeQuadraticForm2(-1.5, -0.6, -1.0).positiveLevelEmpty).toBe(true);
    expect(analyzeQuadraticForm2(0.8, 1.0, -0.6).kind).toBe('indefinite');
    expect(analyzeQuadraticForm2(1, 1, 1).kind).toBe('positive_semidefinite');
    expect(analyzeQuadraticForm2(-1, -1, -1).kind).toBe('negative_semidefinite');
    expect(analyzeQuadraticForm2(-1, -1, -1).positiveLevelEmpty).toBe(true);

    // Repeated eigenvalue guard (scalar multiple of identity)
    const rep = analyzeQuadraticForm2(2, 0, 2, 0.4);
    expect(rep.isRepeatedEigenvalue).toBe(true);
    expect(rep.thetaStarRad).toBe(0);
    expect(Math.abs(rep.crossTerm)).toBeLessThan(1e-10);

    // All-zero matrix guard
    const zero = analyzeQuadraticForm2(0, 0, 0, 0.3);
    expect(zero.kind).toBe('zero');
    expect(zero.highlightLevels).toEqual([]);
    expect(zero.originalLatex).toBe('0');
  });

  it('computes 3x3 Jacobi eigendecomposition accurately and catches semi-definite trap', () => {
    for (const p of QUADRATIC_3D_PRESETS) {
      const res = analyzeQuadraticForm3(p.matrix);
      expect(res.reconstructionError).toBeLessThan(1e-10);
      expect(res.posCount + res.negCount + res.zeroCount).toBe(3);

      // Q^T Q ≈ I_3
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          const d =
            res.eigenvectors[0][i] * res.eigenvectors[0][j] +
            res.eigenvectors[1][i] * res.eigenvectors[1][j] +
            res.eigenvectors[2][i] * res.eigenvectors[2][j];
          expect(d).toBeCloseTo(i === j ? 1 : 0, 9);
        }
      }
    }

    const trap = QUADRATIC_3D_PRESETS.find((x) => x.id === 'trap_indef')!;
    const trapRes = analyzeQuadraticForm3(trap.matrix);
    expect(trapRes.leadingMinors[0]).toBeGreaterThan(0);
    expect(trapRes.leadingMinors[1]).toBeCloseTo(0, 10);
    expect(trapRes.leadingMinors[2]).toBeCloseTo(0, 10);
    expect(trapRes.kind).toBe('indefinite');
    expect(trapRes.isSemiDefiniteTrap).toBe(true);
    expect(trapRes.posCount).toBe(1);
    expect(trapRes.negCount).toBe(1);
    expect(trapRes.zeroCount).toBe(1);
  });

  it('formats quadratic forms cleanly without + 0, + -, or leading 1 coefficients', () => {
    expect(formatQuadraticForm2Latex(1, 0, -1)).toBe('x_1^2 - x_2^2');
    expect(formatQuadraticForm2Latex(0, 0.5, 0)).toBe('x_1x_2');
    expect(formatQuadraticForm2Latex(0, 0, 0)).toBe('0');
    const f3 = formatQuadraticForm3Latex([
      [1, 0.5, 0],
      [0.5, -1, 0],
      [0, 0, 0],
    ]);
    expect(f3).toBe('x_1^2 - x_2^2 + x_1x_2');
    expect(f3).not.toContain('+ 0');
    expect(f3).not.toContain('+ -');
    expect(f3).not.toContain('1x_1');
  });

  it('formats strict ±1 normal form and ensures all generated LaTeX parses cleanly in KaTeX', () => {
    expect(formatNormalFormLatex(3, 0)).toBe('z_1^2 + z_2^2 + z_3^2');
    expect(formatNormalFormLatex(0, 3)).toBe('-z_1^2 - z_2^2 - z_3^2');
    expect(formatNormalFormLatex(1, 1)).toBe('z_1^2 - z_2^2');
    expect(formatNormalFormLatex(1, 0)).toBe('z_1^2');
    expect(formatNormalFormLatex(1, 2)).toBe('z_1^2 - z_2^2 - z_3^2');
    expect(formatNormalFormLatex(0, 0)).toBe('0');

    const trap = QUADRATIC_3D_PRESETS.find((x) => x.id === 'trap_indef')!;
    const trapRes = analyzeQuadraticForm3(trap.matrix);
    expect(trapRes.canonicalLatex).toBe('2y_1^2 - y_3^2');
    expect(trapRes.normalFormLatex).toBe('z_1^2 - z_2^2');

    // Verify KaTeX parses rotated primed quadratic form without double-superscript error
    for (const p of QUADRATIC_2D_PRESETS) {
      const r = analyzeQuadraticForm2(p.a11, p.a12, p.a22, Math.PI / 6);
      for (const expr of [r.originalLatex, r.rotatedLatex, r.canonicalLatex]) {
        expect(() => katex.renderToString(expr, { throwOnError: true, strict: 'ignore' })).not.toThrow();
      }
    }
    for (const p of QUADRATIC_3D_PRESETS) {
      const r = analyzeQuadraticForm3(p.matrix);
      for (const expr of [r.expandedLatex, r.canonicalLatex, r.normalFormLatex]) {
        expect(() => katex.renderToString(expr, { throwOnError: true, strict: 'ignore' })).not.toThrow();
      }
    }
  });

  it('samples exact analytic 2D level curves (ellipse, hyperbola, parallel lines, empty)', () => {
    const pos = analyzeQuadraticForm2(1.5, 0.7, 1.1);
    const ell = sampleQuadratic2LevelCurves(pos, 1, 3.6);
    expect(ell).toHaveLength(1);
    expect(ell[0].closed).toBe(true);
    expect(ell[0].pts).toHaveLength(181);
    for (const [x, y] of ell[0].pts) {
      expect(evalQuadratic2(pos.a11, pos.a12, pos.a22, x, y)).toBeCloseTo(1, 8);
    }

    const neg = analyzeQuadraticForm2(-1.5, -0.6, -1.0);
    expect(sampleQuadratic2LevelCurves(neg, 1, 3.6)).toEqual([]);
    const negEll = sampleQuadratic2LevelCurves(neg, -1, 3.6);
    expect(negEll).toHaveLength(1);
    expect(negEll[0].closed).toBe(true);
    for (const [x, y] of negEll[0].pts) {
      expect(evalQuadratic2(neg.a11, neg.a12, neg.a22, x, y)).toBeCloseTo(-1, 8);
    }

    const indef = analyzeQuadraticForm2(0.8, 1.0, -0.6);
    for (const lvl of [1, -1]) {
      const hyp = sampleQuadratic2LevelCurves(indef, lvl, 3.6);
      expect(hyp).toHaveLength(2);
      expect(hyp[0].closed).toBe(false);
      expect(hyp[0].pts).toHaveLength(121);
      for (const branch of hyp) {
        for (const [x, y] of branch.pts) {
          expect(evalQuadratic2(indef.a11, indef.a12, indef.a22, x, y)).toBeCloseTo(lvl, 6);
        }
      }
    }

    const posSemi = analyzeQuadraticForm2(1, 1, 1);
    const pLines = sampleQuadratic2LevelCurves(posSemi, 1, 3.6);
    expect(pLines).toHaveLength(2);
    expect(pLines[0].pts).toHaveLength(2);

    const negSemi = analyzeQuadraticForm2(-1, -1, -1);
    expect(sampleQuadratic2LevelCurves(negSemi, 1, 3.6)).toEqual([]);
    expect(sampleQuadratic2LevelCurves(negSemi, -1, 3.6)).toHaveLength(2);

    const zero = analyzeQuadraticForm2(0, 0, 0);
    expect(sampleQuadratic2LevelCurves(zero, 1, 3.6)).toEqual([]);
  });
});
