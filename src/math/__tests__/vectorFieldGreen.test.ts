import { describe, expect, it } from 'vitest';
import {
  computeBezierPathIntegrals,
  computeGreenTheorem,
  formatCleanFixed,
  normalizeNearZero,
  sampleVectorFieldArrows,
} from '../vectorFieldGreen';

describe('vectorFieldGreen kernel', () => {
  it('verifies path independence for conservative field (x, y) and distinguishes Type I vs Type II', () => {
    const P = (x: number, _y: number) => x;
    const Q = (_x: number, y: number) => y;
    const A = { x: -2, y: -1 };
    const B = { x: 2, y: 1.5 };
    const c1 = computeBezierPathIntegrals(P, Q, A, { x: -1, y: 2.5 }, B, 200);
    const c2 = computeBezierPathIntegrals(P, Q, A, { x: 1.5, y: -2.2 }, B, 200);

    expect(c1.valid && c2.valid).toBe(true);
    // Exact potential difference: 0.5*(B^2 - A^2) = 0.5*(6.25 - 5) = 0.625
    expect(c1.type2Work).toBeCloseTo(0.625, 5);
    expect(c2.type2Work).toBeCloseTo(0.625, 5);
    expect(Math.abs(c1.type2Work - c2.type2Work)).toBeLessThan(1e-6);
    // Type I arc-length integrals MUST be strictly positive and differ for different curves
    expect(c1.type1ArcLength).toBeGreaterThan(c1.type2Work);
    expect(Math.abs(c1.type1ArcLength - c2.type1ArcLength)).toBeGreaterThan(0.1);
  });

  it('verifies Green theorem LHS = RHS on non-conservative vortex (-y, x) and nonlinear field', () => {
    const vortex = computeGreenTheorem(
      (_x, y) => -y,
      (x, _y) => x,
      { x1: -1.5, x2: 2.0, y1: -1.0, y2: 1.5 },
      4,
    );
    expect(vortex.hasSingularityInside).toBe(false);
    // Area = 3.5 * 2.5 = 8.75, curl = 2 => integral = 17.5
    expect(vortex.lhsBoundary).toBeCloseTo(17.5, 3);
    expect(vortex.rhsAreaCurl).toBeCloseTo(17.5, 3);
    expect(vortex.absDiff).toBeLessThan(1e-3);

    const mixed = computeGreenTheorem(
      (_x, y) => y * y,
      (x, y) => 2 * x * y + x,
      { x1: -1, x2: 2, y1: -1, y2: 2 },
      3,
    );
    expect(mixed.hasSingularityInside).toBe(false);
    // Curl = 2y + 1 - 2y = 1, Area = 9
    expect(mixed.lhsBoundary).toBeCloseTo(9, 3);
    expect(mixed.rhsAreaCurl).toBeCloseTo(9, 3);
    expect(mixed.absDiff).toBeLessThan(1e-3);
  });

  it('detects origin singularity vortex with 2π circulation when enclosing origin and 0 when avoiding it', () => {
    const P = (x: number, y: number) => {
      const r2 = x * x + y * y;
      return r2 < 1e-12 ? Number.NaN : -y / r2;
    };
    const Q = (x: number, y: number) => {
      const r2 = x * x + y * y;
      return r2 < 1e-12 ? Number.NaN : x / r2;
    };

    const enclose = computeGreenTheorem(P, Q, { x1: -1.6, x2: 1.6, y1: -1.6, y2: 1.6 }, 4);
    expect(enclose.hasSingularityInside).toBe(true);
    expect(enclose.singularityAtOrigin).toBe(true);
    expect(enclose.lhsBoundary).toBeCloseTo(Math.PI * 2, 3);
    expect(enclose.exactLhsPiLatex).toBe('2\\pi');
    expect(enclose.singularityReason).toContain('2π');

    const avoid = computeGreenTheorem(P, Q, { x1: 0.8, x2: 2.6, y1: 0.8, y2: 2.4 }, 3);
    expect(avoid.hasSingularityInside).toBe(false);
    expect(avoid.lhsBoundary).toBeCloseTo(0, 3);
    expect(avoid.rhsAreaCurl).toBeCloseTo(0, 3);
    expect(avoid.absDiff).toBeLessThan(1e-3);

    // Arrow capping near origin must never produce NaN or gigantic lengths
    const arrows = sampleVectorFieldArrows(P, Q, { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }, 12, 12, 0.25);
    expect(arrows.every((a) => Number.isFinite(a.length) && a.length < 1)).toBe(true);
  });

  it('safely catches arbitrary off-origin poles without emitting NaN', () => {
    const badP = (x: number, _y: number) => (Math.abs(x - 1) < 1e-6 ? Number.NaN : 1 / (x - 1));
    const badQ = (_x: number, y: number) => y;
    const res = computeGreenTheorem(badP, badQ, { x1: 0, x2: 2, y1: -1, y2: 1 }, 4);
    expect(res.hasSingularityInside).toBe(true);
    expect(res.singularityReason).toContain('格林公式不适用');
  });

  it('normalizes near-zero values to avoid "-0.0000" formatting', () => {
    expect(Object.is(normalizeNearZero(-0), 0)).toBe(true);
    expect(Object.is(normalizeNearZero(-1e-12), 0)).toBe(true);
    expect(formatCleanFixed(-0, 4)).toBe('0.0000');
    expect(formatCleanFixed(-1e-12, 4)).toBe('0.0000');
    expect(formatCleanFixed(-1e-7, 4)).toBe('0.0000');
    expect(formatCleanFixed(-0.00001, 4)).toBe('0.0000');
    expect(formatCleanFixed(-0.0002, 4)).toBe('-0.0002');

    // Origin singularity avoided domain must format as positive "0.0000" (never "-0.0000")
    const P = (x: number, y: number) => -y / (x * x + y * y);
    const Q = (x: number, y: number) => x / (x * x + y * y);
    const avoid = computeGreenTheorem(P, Q, { x1: 0.8, x2: 2.6, y1: 0.7, y2: 2.2 }, 4);
    expect(formatCleanFixed(avoid.lhsBoundary, 4)).toBe('0.0000');
    expect(formatCleanFixed(avoid.rhsAreaCurl, 4)).toBe('0.0000');
  });
});
