import { describe, expect, it } from 'vitest';
import {
  classifyExplicitInequality,
  computeParametricEnclosedArea,
  computePolarEnclosedArea,
  computeRevolutionMetrics,
  integrateInequalityRegion,
  sampleExplicitBoundaryPolylines,
} from '../areaAndRevolution';
import { computeCobweb, computeConstantSeries } from '../cobweb';
import { complexAdd, complexDiv, complexMul, computeNthRoots, eulerExp } from '../complex';
import { parseInequality } from '../expression';
import { checkEpsilonDelta } from '../limits';

describe('Phase 4 mathematical cores', () => {
  it('computes multi-constraint inequality area accurately via adaptive 2D raster grid', () => {
    // Unit circle x^2 + y^2 <= 1 => area = π
    const circle = parseInequality('x^2 + y^2 <= 1');
    expect(circle.ok).toBe(true);
    if (circle.ok) {
      const res = integrateInequalityRegion([circle.inequality.test], {}, -1.5, 1.5, -1.5, 1.5, 96, 96);
      expect(res.estimatedArea).toBeCloseTo(Math.PI, 1);
    }

    // Rectangle 0 <= x <= 2, -1 <= y <= 1.5 => area = 5.0
    const cs = [
      parseInequality('x >= 0'),
      parseInequality('x <= 2'),
      parseInequality('y >= -1'),
      parseInequality('y <= 1.5'),
    ];
    const tests = cs.map((c) => {
      if (!c.ok) throw new Error(c.error);
      return c.inequality.test;
    });
    const rect = integrateInequalityRegion(tests, {}, -1, 3, -2, 2, 96, 96);
    expect(rect.estimatedArea).toBeCloseTo(5.0, 1);
  });

  it('classifies explicit inequality boundaries and breaks odd & even poles cleanly', () => {
    const inv = parseInequality('y <= 1 / x');
    expect(inv.ok).toBe(true);
    if (inv.ok) {
      const cls = classifyExplicitInequality(inv.inequality);
      expect(cls.kind).toBe('y_of_x');
      if (cls.kind === 'y_of_x') {
        const branches = sampleExplicitBoundaryPolylines(
          (x) => cls.evalAt(x, {}),
          'y_of_x',
          -4,
          4,
          -4,
          4,
          560,
        );
        expect(branches.length).toBeGreaterThanOrEqual(2);
        // No branch may cross x = 0 with a vertical spike connecting negative and positive halves
        for (const poly of branches) {
          const hasNeg = poly.some((p) => p.x < -1e-4);
          const hasPos = poly.some((p) => p.x > 1e-4);
          expect(hasNeg && hasPos).toBe(false);
          for (const p of poly) {
            expect(Number.isFinite(p.x)).toBe(true);
            expect(Number.isFinite(p.y)).toBe(true);
          }
        }
      }
    }

    // Reversed explicit form: 1 / x^2 >= y (even-order pole at x = 0!)
    const evenPole = parseInequality('1 / x^2 >= y');
    expect(evenPole.ok).toBe(true);
    if (evenPole.ok) {
      const cls = classifyExplicitInequality(evenPole.inequality);
      expect(cls.kind).toBe('y_of_x');
      if (cls.kind === 'y_of_x') {
        const branches = sampleExplicitBoundaryPolylines(
          (x) => cls.evalAt(x, {}),
          'y_of_x',
          -4,
          4,
          -2,
          5,
          560,
        );
        expect(branches.length).toBeGreaterThanOrEqual(2);
        for (const poly of branches) {
          const hasNeg = poly.some((p) => p.x < -1e-4);
          const hasPos = poly.some((p) => p.x > 1e-4);
          expect(hasNeg && hasPos).toBe(false);
        }
      }
    }

    // Constant vertical line x >= -2 -> x_of_y
    const vert = parseInequality('x >= -2');
    expect(vert.ok).toBe(true);
    if (vert.ok) expect(classifyExplicitInequality(vert.inequality).kind).toBe('x_of_y');

    // True implicit circle x^2 + y^2 <= 4 -> implicit fallback
    const circle = parseInequality('x^2 + y^2 <= 4');
    expect(circle.ok).toBe(true);
    if (circle.ok) expect(classifyExplicitInequality(circle.inequality).kind).toBe('implicit');
  });

  it('computes polar and parametric enclosed areas accurately', () => {
    // Cardioid r = 1 + cos(theta) => area = 3π/2
    const cardioid = computePolarEnclosedArea(() => 0, (t) => 1 + Math.cos(t), 0, Math.PI * 2);
    expect(cardioid).toBeCloseTo(1.5 * Math.PI, 4);

    // Ellipse x = 2cos t, y = 1.5sin t => area = 3π
    const ellipse = computeParametricEnclosedArea(
      (t) => 2 * Math.cos(t),
      (t) => 1.5 * Math.sin(t),
      0,
      Math.PI * 2,
    );
    expect(ellipse).toBeCloseTo(3 * Math.PI, 2);
  });

  it('computes solid of revolution volume and surface area accurately (sphere & cone)', () => {
    // Sphere of radius R = 1: y = sqrt(1 - x^2) on [-1, 1] around x-axis
    const sphere = computeRevolutionMetrics(
      (x) => Math.sqrt(Math.max(0, 1 - x * x)),
      null,
      -1,
      1,
      'x',
    );
    expect(sphere.volume).toBeCloseTo((4 / 3) * Math.PI, 3);
    expect(sphere.surfaceArea).toBeCloseTo(4 * Math.PI, 1);

    // Cone of radius 2, height 2: y = x on [0, 2] around x-axis => V = (1/3)π r² h = 8π/3
    const cone = computeRevolutionMetrics((x) => x, null, 0, 2, 'x');
    expect(cone.volume).toBeCloseTo((8 * Math.PI) / 3, 3);

    // Shell method around y-axis for cylinder of radius 2, height 3: f=3 on [0, 2] => V = 12π
    const cyl = computeRevolutionMetrics(() => 3, null, 0, 2, 'y');
    expect(cyl.volume).toBeCloseTo(12 * Math.PI, 3);
  });

  it('validates complex operations, nth roots of unity, and Euler identity', () => {
    expect(complexAdd({ re: 1, im: 2 }, { re: 3, im: -1 })).toEqual({ re: 4, im: 1 });
    expect(complexMul({ re: 0, im: 1 }, { re: 0, im: 1 }).re).toBeCloseTo(-1, 10);
    expect(complexDiv({ re: 1, im: 0 }, { re: 0, im: 0 })).toBeNull();

    const roots = computeNthRoots(6);
    expect(roots).toHaveLength(6);
    const sumRe = roots.reduce((acc, r) => acc + r.re, 0);
    const sumIm = roots.reduce((acc, r) => acc + r.im, 0);
    expect(sumRe).toBeCloseTo(0, 10);
    expect(sumIm).toBeCloseTo(0, 10);

    const ePi = eulerExp(Math.PI);
    expect(ePi.re).toBeCloseTo(-1, 10);
    expect(ePi.im).toBeCloseTo(0, 10);
  });

  it('checks ε-δ neighborhoods accurately for removable vs oscillatory discontinuities', () => {
    const removable = checkEpsilonDelta((x) => (x * x - 1) / (x - 1), 1, 2, 0.4, 0.35);
    expect(removable.allInside).toBe(true);
    expect(removable.violationCount).toBe(0);

    const osc = checkEpsilonDelta((x) => Math.sin(1 / x), 0, 0, 0.5, 0.2);
    expect(osc.allInside).toBe(false);
    expect(osc.violationCount).toBeGreaterThan(0);
    expect(osc.suggestedDelta).toBeNull();
  });

  it('computes constant series and cobweb iteration sequences', () => {
    const alt = computeConstantSeries('alternating_harmonic', 1, 40);
    expect(alt.converges).toBe(true);
    expect(alt.points[39].partialSum).toBeCloseTo(Math.LN2, 1);

    const harm = computeConstantSeries('harmonic', 1, 20);
    expect(harm.converges).toBe(false);

    const geom = computeConstantSeries('geometric', 0.5, 30);
    expect(geom.converges).toBe(true);
    expect(geom.points[29].partialSum).toBeCloseTo(2, 5);

    const cob = computeCobweb((x) => 0.5 * (x + 2 / x), 1, 8);
    expect(cob.sequence[cob.sequence.length - 1]).toBeCloseTo(Math.SQRT2, 8);
  });
});
