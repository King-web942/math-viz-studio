import { describe, expect, it } from 'vitest';
import {
  computeFocalTriangle,
  computeMongeCircle,
  computeOpticalReflection,
  computeParabolaFocalChord,
  computePolarCrossChordConstruction,
  computePolarFixedPointForVerticalLine,
  computePolarLine,
  computeThirdDefinition,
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

  it('verifies Phase 5B focal perimeter, ellipse max angle, third definition, parabola reciprocal sum, and polar fixed point', () => {
    const el = computeFocalTriangle('ellipse', 3.0, 2.0, Math.PI / 2);
    const cEl = Math.sqrt(5);
    expect(el.perimeter).toBeCloseTo(2 * 3 + 2 * cEl, 8);
    expect(el.maxAngleRad).toBeCloseTo(el.thetaRad, 6);

    const hyp = computeFocalTriangle('hyperbola', 2.0, 1.5, Math.PI / 4);
    expect(hyp.maxAngleRad).toBeNull();

    // Third definition: k_PA * k_PB = e² - 1
    const tdEl = computeThirdDefinition('ellipse', 3.0, 2.0, 0.5, 1.7);
    expect(tdEl.residual).not.toBeNull();
    expect(tdEl.residual!).toBeLessThan(1e-8);
    expect(tdEl.eSquaredMinusOne).toBeCloseTo(-4 / 9, 8);

    const tdHyp = computeThirdDefinition('hyperbola', 3.0, 2.0, 0.6, 1.1);
    expect(tdHyp.residual).not.toBeNull();
    expect(tdHyp.residual!).toBeLessThan(1e-8);
    expect(tdHyp.eSquaredMinusOne).toBeCloseTo(4 / 9, 8);

    // Parabola focal chord: |AB| = x1 + x2 + p and 1/|AF| + 1/|BF| = 2/p
    for (const angle of [Math.PI / 6, Math.PI / 3, Math.PI / 2]) {
      const pf = computeParabolaFocalChord(2.4, angle);
      expect(pf.x1PlusX2PlusP).toBeCloseTo(pf.chordLength, 8);
      expect(pf.reciprocalResidual).toBeLessThan(1e-8);
      expect(pf.twoOverP).toBeCloseTo(2 / 2.4, 8);
    }

    // Polar fixed point when sliding along directrix
    const fpEl = computePolarFixedPointForVerticalLine('ellipse', 3.0, 2.0, 1.6, -9 / cEl);
    expect(fpEl.isDirectrix).toBe(true);
    expect(fpEl.fixedPoint!.x).toBeCloseTo(-cEl, 6);

    const fpPar = computePolarFixedPointForVerticalLine('parabola', 3.0, 2.0, 2.0, -1.0);
    expect(fpPar.isDirectrix).toBe(true);
    expect(fpPar.fixedPoint!.x).toBeCloseTo(1.0, 6);

    // Verify arbitrary pole on x = x0 yields a polar line strictly passing through fixedPoint
    const x0 = -5.0;
    const fpCustom = computePolarFixedPointForVerticalLine('ellipse', 3.0, 2.0, 1.6, x0);
    for (const y0 of [-1.5, 0.4, 2.8]) {
      const pol = computePolarLine('ellipse', 3.0, 2.0, 1.6, { x: x0, y: y0 });
      const evalLine =
        pol.line!.a * fpCustom.fixedPoint!.x + pol.line!.b * fpCustom.fixedPoint!.y + pol.line!.c;
      expect(Math.abs(evalLine)).toBeLessThan(1e-8);
    }

    // Phase 5C exact radical labelLatex for a=sqrt(3), b=1 directrix x=-3*sqrt(2)/2 -> focus (-sqrt(2), 0)
    const fpRoot = computePolarFixedPointForVerticalLine('ellipse', Math.sqrt(3), 1, 1.6, -1.5 * Math.SQRT2);
    expect(fpRoot.isDirectrix).toBe(true);
    expect(fpRoot.labelLatex).toContain('-\\sqrt{2}');
  });

  it('verifies Phase 5C pole-polar cross-chord construction for inside, outside, on-curve, and hyperbola/parabola guards', () => {
    const a = Math.sqrt(3);
    const b = 1;

    // 1. Inside pole Q(0.7, 0.4): opposite sides AB∩CD=P, AC∩BD=R must lie strictly on polar line
    const ccIn = computePolarCrossChordConstruction('ellipse', a, b, 1.6, { x: 0.7, y: 0.4 }, (25 * Math.PI) / 180, (115 * Math.PI) / 180);
    expect(ccIn.mode).toBe('inside');
    expect(ccIn.valid).toBe(true);
    if (ccIn.residual1 !== null && ccIn.residual1 !== undefined) expect(ccIn.residual1).toBeLessThan(1e-6);
    if (ccIn.residual2 !== null && ccIn.residual2 !== undefined) expect(ccIn.residual2).toBeLessThan(1e-6);

    // 2. Outside pole P0(-3*sqrt(2)/2, 1.2): cross-chords AD∩BC=Q, AC∩BD=R lie on polar line (chord of contact)
    const ccOut = computePolarCrossChordConstruction('ellipse', a, b, 1.6, { x: -1.5 * Math.SQRT2, y: 1.2 }, (30 * Math.PI) / 180, (120 * Math.PI) / 180);
    expect(ccOut.mode).toBe('outside');
    expect(ccOut.valid).toBe(true);
    if (ccOut.residual1 !== null && ccOut.residual1 !== undefined) expect(ccOut.residual1).toBeLessThan(1e-6);
    if (ccOut.residual2 !== null && ccOut.residual2 !== undefined) expect(ccOut.residual2).toBeLessThan(1e-6);

    // 3. Pole ON ellipse -> graceful Chinese degeneracy message, zero NaN
    const ccOn = computePolarCrossChordConstruction('ellipse', a, b, 1.6, { x: a, y: 0 }, 0.4, 1.5);
    expect(ccOn.mode).toBe('on_curve');
    expect(ccOn.valid).toBe(false);
    expect(ccOn.reason).toContain('退化为该点切线');

    // 4. Hyperbola asymptote-parallel / non-intersecting ray safely reports invalid without NaN
    const ccHyp = computePolarCrossChordConstruction('hyperbola', 2, 1, 1.6, { x: 0.2, y: 0.2 }, Math.atan2(1, 2), Math.atan2(1, 2) + 0.05);
    expect(ccHyp.valid).toBe(false);
    expect(ccHyp.reason).toBeTruthy();

    // 5. Parabola inside pole valid chords satisfy polar line residual < 1e-6
    const ccPar = computePolarCrossChordConstruction('parabola', 2, 1, 2.0, { x: 2.0, y: 0.2 }, 0.7, 2.2);
    expect(ccPar.valid).toBe(true);
    if (ccPar.residual1 !== null && ccPar.residual1 !== undefined) expect(ccPar.residual1).toBeLessThan(1e-6);
    if (ccPar.residual2 !== null && ccPar.residual2 !== undefined) expect(ccPar.residual2).toBeLessThan(1e-6);
  });
});
