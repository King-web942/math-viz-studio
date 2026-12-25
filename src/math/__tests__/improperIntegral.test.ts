import { describe, expect, it } from 'vitest';
import {
  SUBSTITUTION_CASES,
  buildSubstitutionSlices,
  computePIntegralState,
  getSubstitutionCase,
} from '../improperIntegral';

describe('improper integral & substitution math core', () => {
  it('classifies infinite p-integrals accurately for p > 1, p = 1, and p < 1', () => {
    const conv = computePIntegralState('infinite', 2.0, 100);
    expect(conv.converges).toBe(true);
    expect(conv.exactLimit).toBeCloseTo(1.0, 10);
    expect(conv.partialValue).toBeCloseTo(0.99, 10);

    const crit = computePIntegralState('infinite', 1.0, Math.E * Math.E);
    expect(crit.converges).toBe(false);
    expect(crit.exactLimit).toBeNull();
    expect(Number.isFinite(crit.partialValue)).toBe(true);
    expect(crit.partialValue).toBeCloseTo(2.0, 10);

    const div = computePIntegralState('infinite', 0.5, 9);
    expect(div.converges).toBe(false);
    expect(div.exactLimit).toBeNull();
    expect(div.partialValue).toBeCloseTo(4.0, 10);
  });

  it('classifies singular p-integrals accurately for p < 1, p = 1, and p > 1', () => {
    const conv = computePIntegralState('singular', 0.5, 0.01);
    expect(conv.converges).toBe(true);
    expect(conv.exactLimit).toBeCloseTo(2.0, 10);
    expect(conv.partialValue).toBeCloseTo(1.8, 10);

    const crit = computePIntegralState('singular', 1.0, 1 / Math.E);
    expect(crit.converges).toBe(false);
    expect(crit.exactLimit).toBeNull();
    expect(Number.isFinite(crit.partialValue)).toBe(true);
    expect(crit.partialValue).toBeCloseTo(1.0, 10);

    const div = computePIntegralState('singular', 2.0, 0.01);
    expect(div.converges).toBe(false);
    expect(div.exactLimit).toBeNull();
    expect(div.partialValue).toBeCloseTo(99.0, 10);
  });

  it('preserves exact area invariance (areaX === areaU) across all slices of all substitution cases', () => {
    for (const subCase of SUBSTITUTION_CASES) {
      const slices = buildSubstitutionSlices(subCase, 12);
      expect(slices).toHaveLength(12);
      for (const slice of slices) {
        expect(Math.abs(slice.areaX - slice.areaU)).toBeLessThan(1e-10);
        expect(slice.areaX).toBeGreaterThan(0);
      }
    }
  });

  it('sums trig_arcsin slices on [0, pi/2] to exact totalExact = pi/2', () => {
    const trigCase = getSubstitutionCase('trig_arcsin');
    const slices = buildSubstitutionSlices(trigCase, 16);
    const totalX = slices.reduce((acc, s) => acc + s.areaX, 0);
    const totalU = slices.reduce((acc, s) => acc + s.areaU, 0);

    expect(totalX).toBeCloseTo(trigCase.totalExact, 10);
    expect(totalU).toBeCloseTo(trigCase.totalExact, 10);
  });
});
