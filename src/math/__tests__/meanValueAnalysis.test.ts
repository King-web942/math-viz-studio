import { describe, expect, it } from 'vitest';
import {
  analyzeCurveShape,
  checkIntervalHypothesis,
  solveCauchyPoints,
  solveLagrangePoints,
} from '../meanValueAnalysis';

describe('meanValueAnalysis kernel', () => {
  it('finds exact Rolle points ξ = ±1 for x³ − 3x on [−√3, √3]', () => {
    const f = (x: number) => x ** 3 - 3 * x;
    const res = solveLagrangePoints(f, -Math.sqrt(3), Math.sqrt(3));
    expect(res.hypothesis.valid).toBe(true);
    expect(res.isRolle).toBe(true);
    expect(res.isDegenerateLinear).toBe(false);
    expect(res.points).toHaveLength(2);
    expect(res.points[0].x).toBeCloseTo(-1, 5);
    expect(res.points[1].x).toBeCloseTo(1, 5);
  });

  it('finds both Lagrange points ξ = ±2/√3 for x³ − 3x on [−2, 2]', () => {
    const f = (x: number) => x ** 3 - 3 * x;
    const res = solveLagrangePoints(f, -2, 2);
    expect(res.hypothesis.valid).toBe(true);
    expect(res.secantSlope).toBeCloseTo(1, 8);
    expect(res.points).toHaveLength(2);
    expect(res.points[0].x).toBeCloseTo(-2 / Math.sqrt(3), 5);
    expect(res.points[1].x).toBeCloseTo(2 / Math.sqrt(3), 5);
  });

  it('handles linear/constant functions with single midpoint degenerate notice', () => {
    const lin = (x: number) => 0.8 * x + 0.5;
    const res = solveLagrangePoints(lin, -2, 2);
    expect(res.isDegenerateLinear).toBe(true);
    expect(res.points).toHaveLength(1);
    expect(res.points[0].x).toBeCloseTo(0, 6);
    expect(res.notice).toContain('线性/常函数');
  });

  it('detects cusp counterexample |x| and pole discontinuity 1/x', () => {
    const cusp = checkIntervalHypothesis((x) => Math.abs(x), -2, 2);
    expect(cusp.valid).toBe(false);
    expect(cusp.continuous).toBe(true);
    expect(cusp.differentiable).toBe(false);
    expect(cusp.violations.some((v) => v.kind === 'cusp' && Math.abs(v.x) < 0.05)).toBe(true);

    const pole = checkIntervalHypothesis((x) => (Math.abs(x) < 1e-9 ? Number.NaN : 1 / x), -2, 2);
    expect(pole.valid).toBe(false);
    expect(pole.continuous).toBe(false);
    expect(pole.violations.some((v) => v.kind === 'undefined')).toBe(true);

    const jump = checkIntervalHypothesis((x) => Math.floor(x), -1.5, 2.5);
    expect(jump.valid).toBe(false);
    expect(jump.continuous).toBe(false);
  });

  it('solves Cauchy MVT without division by zero including vertical tangent t = 0 on semicircle', () => {
    const res = solveCauchyPoints(
      (t) => Math.cos(t),
      (t) => Math.sin(t),
      -Math.PI / 2,
      Math.PI / 2,
    );
    expect(res.hypothesisG.valid).toBe(true);
    expect(res.hypothesisF.valid).toBe(true);
    expect(res.points.length).toBeGreaterThanOrEqual(1);
    expect(res.points[0].t).toBeCloseTo(0, 4);
    expect(res.points[0].gx).toBeCloseTo(1, 4);

    // Classic polynomial (t^2, t^3) on [0, 2] -> ξ = 4/3
    const poly = solveCauchyPoints((t) => t * t, (t) => t ** 3, 0, 2);
    expect(poly.points).toHaveLength(1);
    expect(poly.points[0].t).toBeCloseTo(4 / 3, 4);
  });

  it('analyzes extrema, inflection points, monotonicity, and concavity', () => {
    const shape = analyzeCurveShape((x) => x ** 3 - 3 * x, -2.5, 2.5);
    expect(shape.criticalPoints).toHaveLength(2);
    expect(shape.criticalPoints[0].kind).toBe('local_max');
    expect(shape.criticalPoints[0].x).toBeCloseTo(-1, 3);
    expect(shape.criticalPoints[1].kind).toBe('local_min');
    expect(shape.criticalPoints[1].x).toBeCloseTo(1, 3);
    expect(shape.inflectionPoints).toHaveLength(1);
    expect(shape.inflectionPoints[0].x).toBeCloseTo(0, 3);
    expect(shape.monotonicity.map((m) => m.label)).toEqual(['递增', '递减', '递增']);
    expect(shape.concavity.map((c) => c.label)).toEqual(['下凹', '上凹']);
    expect(shape.isZeroCurvature).toBe(false);
    expect(shape.annotatedPoints).toHaveLength(3);
  });

  it('eliminates false inflection points on linear 0.8x+0.5 and flat-top cos(x)+0.5x² and x⁴', () => {
    const linShape = analyzeCurveShape((x) => 0.8 * x + 0.5, -2, 2);
    expect(linShape.criticalPoints).toHaveLength(0);
    expect(linShape.inflectionPoints).toHaveLength(0);
    expect(linShape.isZeroCurvature).toBe(true);
    expect(linShape.concavity).toHaveLength(0);
    expect(linShape.annotatedPoints).toHaveLength(0);

    const cosQuad = analyzeCurveShape((x) => Math.cos(x) + 0.5 * x * x, -2, 2);
    expect(cosQuad.criticalPoints).toHaveLength(1);
    expect(cosQuad.criticalPoints[0].kind).toBe('local_min');
    expect(cosQuad.criticalPoints[0].x).toBeCloseTo(0, 3);
    expect(cosQuad.inflectionPoints).toHaveLength(0);
    expect(cosQuad.annotatedPoints).toHaveLength(1);
    expect(cosQuad.annotatedPoints[0].label).toBe('极小');

    const quartic = analyzeCurveShape((x) => x ** 4, -2, 2);
    expect(quartic.criticalPoints).toHaveLength(1);
    expect(quartic.criticalPoints[0].kind).toBe('local_min');
    expect(quartic.criticalPoints[0].x).toBeCloseTo(0, 3);
    expect(quartic.inflectionPoints).toHaveLength(0);
    expect(quartic.annotatedPoints).toHaveLength(1);
  });

  it('merges coinciding saddle and inflection point on x³ into a single 驻点/拐点', () => {
    const cubic = analyzeCurveShape((x) => x ** 3, -2, 2);
    expect(cubic.criticalPoints).toHaveLength(1);
    expect(cubic.criticalPoints[0].kind).toBe('saddle');
    expect(cubic.inflectionPoints).toHaveLength(1);
    expect(cubic.annotatedPoints).toHaveLength(1);
    expect(cubic.annotatedPoints[0].kind).toBe('saddle_inflection');
    expect(cubic.annotatedPoints[0].label).toBe('驻点/拐点');
    expect(cubic.annotatedPoints[0].x).toBeCloseTo(0, 3);
  });
});
