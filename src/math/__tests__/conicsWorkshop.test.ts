import { describe, expect, it } from 'vitest';
import {
  computeFocalTriangle,
  computeMongeCircle,
  computeOpticalReflection,
  computeParabolaFocalChord,
  computePolarLine,
  intersectLineWithConic,
} from '../conicsWorkshop';

describe('conicsWorkshop analytic geometry kernel', () => {
  it('verifies focal triangle definition and area formulas for ellipse and hyperbola', () => {
    const el = computeFocalTriangle('ellipse', 3.0, 2.0, Math.PI / 3);
    expect(el.combined).toBeCloseTo(6.0, 8);
    expect(el.formulaResidual).toBeLessThan(1e-8);

    const hyp = computeFocalTriangle('hyperbola', 2.0, 1.5, Math.PI / 4);
    expect(hyp.combined).toBeCloseTo(4.0, 8);
    expect(hyp.formulaResidual).toBeLessThan(1e-8);
  });

  it('computes chords, midpoint-chord laws, and guards hyperbola asymptote-parallel lines', () => {
    const elChord = intersectLineWithConic('ellipse', 3, 2, 1.5, 0.5, 0.8);
    expect(elChord.relation).toBe('secant');
    expect(elChord.midpointLawResidual).toBeLessThan(1e-8);
    expect(elChord.midpointLawTheory).toBeCloseTo(-4 / 9, 8);

    const hypChord = intersectLineWithConic('hyperbola', 3, 2, 1.5, 0.2, 0.6);
    expect(hypChord.relation).toBe('secant');
    expect(hypChord.midpointLawResidual).toBeLessThan(1e-8);
    expect(hypChord.midpointLawTheory).toBeCloseTo(4 / 9, 8);

    // Parallel to hyperbola asymptote k = b/a = 2/3 -> single intersection, zero NaN
    const asym = intersectLineWithConic('hyperbola', 3, 2, 1.5, 2 / 3, 1.0);
    expect(asym.relation).toBe('asymptote_parallel');
    expect(asym.intersections).toHaveLength(1);
    expect(Number.isFinite(asym.intersections[0].x)).toBe(true);
    expect(Number.isFinite(asym.intersections[0].y)).toBe(true);

    const parChord = intersectLineWithConic('parabola', 3, 2, 1.6, 0.8, -0.5);
    expect(parChord.relation).toBe('secant');
    expect(parChord.midpointLawResidual).toBeLessThan(1e-8);
  });

  it('verifies parabola focal chord length and directrix circle tangency (including vertical latus rectum)', () => {
    for (const angle of [Math.PI / 6, Math.PI / 3, Math.PI / 2, (2 * Math.PI) / 3]) {
      const res = computeParabolaFocalChord(2.0, angle);
      expect(res.af).toBeCloseTo(res.distDirectrixA, 8);
      expect(res.bf).toBeCloseTo(res.distDirectrixB, 8);
      expect(res.chordLength).toBeCloseTo(res.theoryLength, 8);
      expect(res.tangencyResidual).toBeLessThan(1e-8);
    }
  });

  it('verifies optical reflection equal angles for ellipse, hyperbola, and parabola', () => {
    for (const kind of ['ellipse', 'hyperbola', 'parabola'] as const) {
      const opt = computeOpticalReflection(kind, 3.0, 2.0, 1.6, Math.PI / 4);
      expect(opt.angleResidual).toBeLessThan(1e-8);
    }
  });

  it('classifies pole-polar positions accurately (outside / on / inside / center)', () => {
    // Ellipse x²/9 + y²/4 = 1
    const out = computePolarLine('ellipse', 3, 2, 1.6, { x: 4.5, y: 2.0 });
    expect(out.position).toBe('outside');
    expect(out.tangentPoints).toHaveLength(2);

    const on = computePolarLine('ellipse', 3, 2, 1.6, { x: 3, y: 0 });
    expect(on.position).toBe('on');
    expect(on.tangentPoints).toHaveLength(1);

    const inside = computePolarLine('ellipse', 3, 2, 1.6, { x: 1.0, y: 0.5 });
    expect(inside.position).toBe('inside');
    expect(inside.tangentPoints).toHaveLength(0);

    const center = computePolarLine('ellipse', 3, 2, 1.6, { x: 0, y: 0 });
    expect(center.position).toBe('center_degenerate');
  });

  it('verifies Monge circle radius for ellipse, hyperbola a>b, hyperbola a<=b guard, and parabola directrix', () => {
    const el = computeMongeCircle('ellipse', 3, 2, 1.6, Math.PI / 6);
    expect(el.exists).toBe(true);
    expect(el.radius).toBeCloseTo(Math.sqrt(13), 8);
    expect(Math.hypot(el.intersection!.x, el.intersection!.y)).toBeCloseTo(Math.sqrt(13), 8);

    const hypOk = computeMongeCircle('hyperbola', 3, 2, 1.6, Math.PI / 4);
    expect(hypOk.exists).toBe(true);
    expect(hypOk.radius).toBeCloseTo(Math.sqrt(5), 8);
    expect(Math.hypot(hypOk.intersection!.x, hypOk.intersection!.y)).toBeCloseTo(Math.sqrt(5), 8);

    // Angle outside valid asymptote window (b/a < |tan θ| < a/b) cleanly reports null intersection
    const hypWindow = computeMongeCircle('hyperbola', 3, 2, 1.6, 0.15);
    expect(hypWindow.exists).toBe(true);
    expect(hypWindow.intersection).toBeNull();
    expect(hypWindow.reason).toBeTruthy();

    const hypNo = computeMongeCircle('hyperbola', 2, 3, 1.6, 0.2);
    expect(hypNo.exists).toBe(false);
    expect(hypNo.reason).toBeTruthy();

    const par = computeMongeCircle('parabola', 3, 2, 1.8, Math.PI / 3);
    expect(par.isParabolaDirectrix).toBe(true);
    expect(par.intersection!.x).toBeCloseTo(-0.9, 8);
  });
});
