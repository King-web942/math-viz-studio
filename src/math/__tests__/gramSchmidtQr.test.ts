import { describe, expect, it } from 'vitest';
import { GRAM_SCHMIDT_PRESETS, computeGramSchmidtQr } from '../gramSchmidtQr';

describe('gramSchmidtQr kernel', () => {
  it('produces orthonormal Q and exact A = QR for full-rank presets', () => {
    for (const id of ['oblique', 'ill_conditioned', 'orthonormal']) {
      const p = GRAM_SCHMIDT_PRESETS.find((x) => x.id === id)!;
      const res = computeGramSchmidtQr(p.alphas);
      expect(res.valid1).toBe(true);
      expect(res.valid2).toBe(true);
      expect(res.valid3).toBe(true);
      expect(res.warnings).toHaveLength(0);
      expect(res.orthoError).toBeLessThan(1e-10);
      expect(res.frobeniusError).toBeLessThan(1e-10);

      // Verify R is strictly upper triangular with positive diagonal
      expect(Math.abs(res.matrixR[1][0])).toBeLessThan(1e-12);
      expect(Math.abs(res.matrixR[2][0])).toBeLessThan(1e-12);
      expect(Math.abs(res.matrixR[2][1])).toBeLessThan(1e-12);
      expect(res.matrixR[0][0]).toBeGreaterThan(0);
      expect(res.matrixR[1][1]).toBeGreaterThan(0);
      expect(res.matrixR[2][2]).toBeGreaterThan(0);
    }
  });

  it('truncates cleanly on coplanar dependent preset with zero NaN and accurate warning', () => {
    const p = GRAM_SCHMIDT_PRESETS.find((x) => x.id === 'coplanar')!;
    const res = computeGramSchmidtQr(p.alphas);
    expect(res.valid1).toBe(true);
    expect(res.valid2).toBe(true);
    expect(res.valid3).toBe(false);
    expect(res.dependentIndices).toEqual([2]);
    expect(res.warnings.length).toBeGreaterThan(0);
    expect(res.warnings[0]).toContain('α₃');
    expect(res.q3).toEqual({ x: 0, y: 0, z: 0 });
    expect(res.orthoError).toBeLessThan(1e-10);
    expect(res.frobeniusError).toBeLessThan(1e-10);
  });

  it('handles collinear α₂ and zero α₁ safely without NaN', () => {
    const collinear = computeGramSchmidtQr([
      [1, 1, 0],
      [2, 2, 0],
      [0, 0, 1],
    ]);
    expect(collinear.valid1).toBe(true);
    expect(collinear.valid2).toBe(false);
    expect(collinear.valid3).toBe(true);
    expect(collinear.warnings.some((w) => w.includes('α₂'))).toBe(true);
    expect(collinear.orthoError).toBeLessThan(1e-10);
    expect(collinear.frobeniusError).toBeLessThan(1e-10);

    const zeroFirst = computeGramSchmidtQr([
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    ]);
    expect(zeroFirst.valid1).toBe(false);
    expect(zeroFirst.valid2).toBe(true);
    expect(zeroFirst.valid3).toBe(true);
    expect(zeroFirst.warnings.some((w) => w.includes('α₁'))).toBe(true);
    expect(Number.isFinite(zeroFirst.frobeniusError)).toBe(true);
    expect(zeroFirst.orthoError).toBeLessThan(1e-10);
  });

  it('formats projection formulas cleanly without redundant parens, 1-coefficients, or - (-c)', () => {
    const unitProj = computeGramSchmidtQr([
      [1, 0, 0],
      [1, 1, 0],
      [-1, 1, 1],
    ]);
    expect(unitProj.step2FormulaLatex).not.toContain('(1)');
    expect(unitProj.step2FormulaLatex).toContain('\\alpha_2 - \\beta_1');
    expect(unitProj.step3FormulaLatex).toBe('\\beta_3 = \\alpha_3 + \\beta_1 - \\beta_2');

    const coplanar = computeGramSchmidtQr(GRAM_SCHMIDT_PRESETS.find((x) => x.id === 'coplanar')!.alphas);
    expect(coplanar.step2FormulaLatex).not.toMatch(/\(\d/);
    expect(coplanar.step3FormulaLatex).not.toMatch(/\(\d/);
    expect(coplanar.step3FormulaLatex).not.toContain('- (-');
  });
});
