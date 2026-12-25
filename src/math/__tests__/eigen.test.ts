import { describe, expect, it } from 'vitest';
import {
  analyzeEigen2x2,
  computePowerIteration,
  EIGEN_PRESETS,
} from '../eigen';
import { applyMatrix2, type Matrix2 } from '../linearTransform';

describe('eigen math core', () => {
  it('solves distinct real eigenvalues and eigenvectors satisfying A*v = lambda*v', () => {
    const m: Matrix2 = [
      [2.4, 0.9],
      [0.3, 1.2],
    ];
    const analysis = analyzeEigen2x2(m);
    expect(analysis.kind).toBe('distinct_real');
    expect(analysis.complex).toBeNull();
    expect(analysis.realPairs).toHaveLength(2);
    expect(Math.abs(analysis.realPairs[0].value)).toBeGreaterThanOrEqual(
      Math.abs(analysis.realPairs[1].value),
    );

    for (const pair of analysis.realPairs) {
      expect(Math.hypot(pair.vector.x, pair.vector.y)).toBeCloseTo(1, 10);
      const av = applyMatrix2(m, pair.vector);
      expect(av.x).toBeCloseTo(pair.value * pair.vector.x, 8);
      expect(av.y).toBeCloseTo(pair.value * pair.vector.y, 8);
    }
  });

  it('converges angleDiffDeg to 0 under negative dominant eigenvalue despite sign flips', () => {
    const negPreset = EIGEN_PRESETS.find((p) => p.id === 'negative_dominant')!;
    const analysis = analyzeEigen2x2(negPreset.matrix);
    expect(analysis.kind).toBe('distinct_real');
    expect(analysis.realPairs[0].value).toBeLessThan(0);

    const steps = computePowerIteration(negPreset.matrix, negPreset.defaultV0, 20);
    const last = steps[steps.length - 1];
    expect(last.angleDiffDeg).not.toBeNull();
    expect(last.angleDiffDeg!).toBeLessThan(0.1);
    expect(last.rayleighQuotient).toBeCloseTo(analysis.realPairs[0].value, 3);
    // Check sign flip between consecutive steps on raw/normalized
    expect(
      steps[steps.length - 1].normalized.x * steps[steps.length - 2].normalized.x +
        steps[steps.length - 1].normalized.y * steps[steps.length - 2].normalized.y,
    ).toBeLessThan(0);
  });

  it('analyzes complex conjugate eigenvalues and stability classification', () => {
    const decaying: Matrix2 = [
      [0.78, -0.55],
      [0.55, 0.78],
    ];
    const decRes = analyzeEigen2x2(decaying);
    expect(decRes.kind).toBe('complex');
    expect(decRes.realPairs).toHaveLength(0);
    expect(decRes.complex?.real).toBeCloseTo(0.78, 8);
    expect(decRes.complex?.imag).toBeCloseTo(0.55, 8);
    expect(decRes.complex?.modulus).toBeCloseTo(Math.hypot(0.78, 0.55), 8);
    expect(decRes.complex?.stability).toBe('decaying');

    const expanding: Matrix2 = [
      [0.9, -0.6],
      [0.6, 0.9],
    ];
    expect(analyzeEigen2x2(expanding).complex?.stability).toBe('expanding');

    const center: Matrix2 = [
      [0, -1],
      [1, 0],
    ];
    expect(analyzeEigen2x2(center).complex?.stability).toBe('center');

    const spiralSteps = computePowerIteration(decaying, { x: 1.5, y: 0 }, 16);
    expect(spiralSteps).toHaveLength(17);
    for (const s of spiralSteps) {
      expect(s.angleDiffDeg).toBeNull();
      expect(Number.isFinite(s.norm)).toBe(true);
    }
  });

  it('handles repeated defective Jordan blocks, scalar multiples, singular, and zero matrices', () => {
    const jordan: Matrix2 = [
      [1.5, 1],
      [0, 1.5],
    ];
    const jordanRes = analyzeEigen2x2(jordan);
    expect(jordanRes.kind).toBe('repeated_defective');
    expect(jordanRes.realPairs).toHaveLength(1);
    expect(jordanRes.realPairs[0].value).toBeCloseTo(1.5, 8);
    expect(Math.abs(jordanRes.realPairs[0].vector.x)).toBeCloseTo(1, 8);
    expect(jordanRes.realPairs[0].vector.y).toBeCloseTo(0, 8);

    const scalar: Matrix2 = [
      [2.5, 0],
      [0, 2.5],
    ];
    const scalarRes = analyzeEigen2x2(scalar);
    expect(scalarRes.kind).toBe('repeated_scalar');
    expect(scalarRes.realPairs).toHaveLength(2);
    expect(scalarRes.realPairs[0].value).toBeCloseTo(2.5, 8);

    const zeroMat: Matrix2 = [
      [0, 0],
      [0, 0],
    ];
    const zeroRes = analyzeEigen2x2(zeroMat);
    expect(zeroRes.kind).toBe('repeated_scalar');
    expect(zeroRes.realPairs[0].value).toBe(0);

    const singular: Matrix2 = [
      [2, 1],
      [1, 0.5],
    ];
    const singRes = analyzeEigen2x2(singular);
    expect(singRes.kind).toBe('distinct_real');
    expect(singRes.realPairs[0].value).toBeCloseTo(2.5, 8);
    expect(singRes.realPairs[1].value).toBeCloseTo(0, 8);
  });

  it('handles zero initial vector, finite-step nullspace collapse, and large-eigenvalue overflow safely', () => {
    const m: Matrix2 = [
      [2, 0],
      [0, 1],
    ];
    const zeroV0 = computePowerIteration(m, { x: 0, y: 0 }, 10);
    expect(zeroV0).toHaveLength(1);
    expect(zeroV0[0].norm).toBe(0);
    expect(zeroV0[0].angleDiffDeg).toBeNull();
    expect(Number.isNaN(zeroV0[0].rayleighQuotient)).toBe(false);

    // Nullspace collapse in 1 step
    const proj: Matrix2 = [
      [2, 0],
      [0, 0],
    ];
    const collapse = computePowerIteration(proj, { x: 0, y: 1.5 }, 10);
    expect(collapse).toHaveLength(2);
    expect(collapse[1].norm).toBe(0);
    expect(collapse[1].normalized).toEqual({ x: 0, y: 0 });
    expect(collapse[1].angleDiffDeg).toBeNull();

    // Large eigenvalue bounded raw growth without Infinity/NaN
    const huge: Matrix2 = [
      [1e4, 0],
      [0, 1],
    ];
    const hugeSteps = computePowerIteration(huge, { x: 1, y: 1 }, 20);
    for (const step of hugeSteps) {
      expect(Number.isFinite(step.norm)).toBe(true);
      expect(Number.isFinite(step.raw.x)).toBe(true);
      expect(Number.isFinite(step.raw.y)).toBe(true);
      expect(Math.hypot(step.normalized.x, step.normalized.y)).toBeCloseTo(1, 10);
    }
  });

  it('preserves distinct eigenvalues and eigenvectors for small-scale matrices', () => {
    const small: Matrix2 = [
      [1e-9, 0],
      [0, 2e-9],
    ];
    const res = analyzeEigen2x2(small);
    expect(res.kind).toBe('distinct_real');
    expect(res.realPairs).toHaveLength(2);
    expect(res.realPairs[0].value).toBeCloseTo(2e-9, 18);
    expect(Math.abs(res.realPairs[0].vector.y)).toBeCloseTo(1, 8);
    expect(res.realPairs[1].value).toBeCloseTo(1e-9, 18);
    expect(Math.abs(res.realPairs[1].vector.x)).toBeCloseTo(1, 8);

    const steps = computePowerIteration(small, { x: 1, y: 1 }, 16);
    expect(steps).toHaveLength(17);
    expect(steps[steps.length - 1].angleDiffDeg).not.toBeNull();
    expect(steps[steps.length - 1].angleDiffDeg!).toBeLessThan(0.1);
  });
});
