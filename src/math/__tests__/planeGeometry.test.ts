import { describe, expect, it } from 'vitest';
import {
  buildHalfAngleModel,
  buildHandInHandModel,
  buildKShapeModel,
  circlePower,
  computeApolloniusCircle,
  computeApolloniusWeightedMin,
  computeCentroidMedianRatios,
  computeChordPerpendicular,
  computeExcenters,
  computeGeneralDrinkHorse,
  computeHandInHandLineAngle,
  computeHuBuGui,
  computeInscribedArcCircle,
  computePolarization,
  computePolarizationCircleExtrema,
  computePtolemy,
  computeTriangleGeometry,
  dist,
  evaluatePolygonMovingPoint,
  interiorAngle,
  lineCircleIntersections,
  lineThroughPoints,
  pointOnCircle,
  pointToLineDist,
  pt,
  rotateScalePoint,
  tangentsFromPointToCircle,
} from '../planeGeometry';

describe('planeGeometry core kernel', () => {
  it('computes triangle centers, nine-point circle, Euler line GH=2GO, and sine/cosine laws', () => {
    const tri = computeTriangleGeometry(pt(-0.8, 2.7), pt(-3.0, -1.6), pt(3.2, -1.6));
    expect(tri.degenerate).toBe(false);
    expect(tri.kind).toBe('acute');
    expect(tri.eulerResidual).toBeLessThan(1e-8);
    expect(tri.distGH).toBeCloseTo(2 * tri.distGO, 8);
    expect(tri.sineLaw.maxDiff).toBeLessThan(1e-8);
    expect(tri.cosineLawResidual).toBeLessThan(1e-8);

    // Every one of the 9 characteristic points lies strictly on the nine-point circle
    for (const p of [...tri.midpoints, ...tri.altitudeFeet, ...tri.eulerMidpoints]) {
      expect(dist(p, tri.ninePointCenter)).toBeCloseTo(tri.ninePointRadius, 8);
    }
  });

  it('guards equilateral coincidence and collinear degeneracy cleanly', () => {
    const s = 3;
    const eq = computeTriangleGeometry(pt(0, Math.sqrt(3) * (s / 2)), pt(-s / 2, 0), pt(s / 2, 0));
    expect(eq.isEquilateral).toBe(true);
    expect(dist(eq.circumcenter, eq.centroid)).toBeLessThan(1e-8);
    expect(dist(eq.circumcenter, eq.orthocenter)).toBeLessThan(1e-8);
    expect(dist(eq.circumcenter, eq.incenter)).toBeLessThan(1e-8);
    expect(eq.eulerLine).toBeNull();

    const col = computeTriangleGeometry(pt(0, 0), pt(1, 1), pt(2, 2));
    expect(col.degenerate).toBe(true);
    expect(col.area).toBe(0);
    expect(Number.isFinite(col.centroid.x)).toBe(true);
  });

  it('classifies right and obtuse triangles accurately with orthocenter outside obtuse triangle', () => {
    const right = computeTriangleGeometry(pt(0, 3), pt(0, 0), pt(4, 0));
    expect(right.kind).toBe('right');
    expect(dist(right.orthocenter, pt(0, 0))).toBeLessThan(1e-8);
    expect(dist(right.circumcenter, pt(2, 1.5))).toBeLessThan(1e-8);

    const obtuse = computeTriangleGeometry(pt(-2.8, 1.5), pt(-1.1, -1.6), pt(3.4, -1.6));
    expect(obtuse.kind).toBe('obtuse');
    expect(obtuse.orthocenter.y).toBeLessThan(-1.6); // outside BC
  });

  it('verifies circle power conservation for intersecting chords, secants, and tangent-secants', () => {
    const circle = { center: pt(0, 0), radius: 2.5 };

    // Inside point: intersecting chords
    const mIn = pt(0.7, 0.4);
    const l1 = lineThroughPoints(mIn, pt(2.7, 1.4))!;
    const l2 = lineThroughPoints(mIn, pt(0.2, 2.4))!;
    const p1 = lineCircleIntersections(l1, circle);
    const p2 = lineCircleIntersections(l2, circle);
    const expectedIn = Math.abs(circlePower(mIn, circle));
    expect(dist(mIn, p1[0]) * dist(mIn, p1[1])).toBeCloseTo(expectedIn, 8);
    expect(dist(mIn, p2[0]) * dist(mIn, p2[1])).toBeCloseTo(expectedIn, 8);

    // Outside point: secant & tangent
    const mOut = pt(4.2, 0.5);
    const ls = lineThroughPoints(mOut, pt(0.2, 0.3))!;
    const ps = lineCircleIntersections(ls, circle);
    const ts = tangentsFromPointToCircle(mOut, circle);
    const expectedOut = Math.abs(circlePower(mOut, circle));
    expect(dist(mOut, ps[0]) * dist(mOut, ps[1])).toBeCloseTo(expectedOut, 8);
    expect(dist(mOut, ts[0]) ** 2).toBeCloseTo(expectedOut, 8);
    expect(dist(mOut, ts[0])).toBeCloseTo(dist(mOut, ts[1]), 8);
  });

  it('sorts cyclic quad vertices CCW to prevent self-intersection and verifies Ptolemy', () => {
    // Deliberately pass unsorted/crossed angles
    const pto = computePtolemy(pt(0, 0), 3.0, [2.8, 0.3, 4.9, 1.5]);
    expect(pto.residual).toBeLessThan(1e-8);
    expect(pto.angleA + pto.angleC).toBeCloseTo(Math.PI, 8);
    expect(pto.angleB + pto.angleD).toBeCloseTo(Math.PI, 8);
  });

  it('computes General Drink Horse minimum, Apollonius circle (+ k=1 bisector), Guadou, and Polarization', () => {
    // General Drink Horse across y = -1
    const dh = computeGeneralDrinkHorse(pt(-2, 1), pt(2, 1), { a: 0, b: 1, c: 1 });
    expect(dh.optimalP.x).toBeCloseTo(0, 8);
    expect(dh.optimalP.y).toBeCloseTo(-1, 8);
    expect(dh.minSum).toBeCloseTo(Math.hypot(4, 4), 8);

    // Apollonius k = 2
    const ap2 = computeApolloniusCircle(pt(-2, 0), pt(1, 0), 2);
    expect(ap2.kind).toBe('circle');
    if (ap2.kind === 'circle') {
      const sample = pointOnCircle(ap2.center, ap2.radius, 0.7);
      expect(dist(sample, pt(-2, 0)) / dist(sample, pt(1, 0))).toBeCloseTo(2, 8);
    }

    // Apollonius k = 1 -> perpendicular bisector
    const ap1 = computeApolloniusCircle(pt(-2, 0), pt(2, 0), 1);
    expect(ap1.kind).toBe('line');

    // Guadou rotation-homothety preserves distance ratio
    const o = pt(-1, -1);
    const p1 = pt(1, 0);
    const p2 = pt(2, 3);
    const q1 = rotateScalePoint(o, p1, Math.PI / 3, 1.5);
    const q2 = rotateScalePoint(o, p2, Math.PI / 3, 1.5);
    expect(dist(q1, q2) / dist(p1, p2)).toBeCloseTo(1.5, 8);

    // Polarization identity
    const pol = computePolarization(pt(1.2, 2.3), pt(-2, -1), pt(3, 0.5));
    expect(pol.residual).toBeLessThan(1e-8);
  });

  it('verifies classic Hand-in-Hand, Half-Angle, and K-shape models', () => {
    const hih = buildHandInHandModel(pt(0, 0), 0, Math.PI / 2, Math.PI / 3, 2, 3, 1.25);
    expect(hih.lenRatio).toBeCloseTo(1.25, 8);

    const ha = buildHalfAngleModel(3, Math.PI / 9);
    expect(ha.ef).toBeCloseTo(ha.bePlusDf, 8);
    expect(ha.eg).toBeCloseTo(ha.ef, 8);

    const ks = buildKShapeModel(0.2, 2.0, 1.5, 1.3);
    expect(ks.ratio1).toBeCloseTo(1.3, 8);
    expect(ks.ratio2).toBeCloseTo(1.3, 8);
  });

  it('verifies Phase 5B excenters, centroid 2:1 ratios, chord-perp theorem, and hand-in-hand line angle', () => {
    const A = pt(-0.8, 2.6);
    const B = pt(-3.0, -1.5);
    const C = pt(3.2, -1.5);
    const tri = computeTriangleGeometry(A, B, C);
    const excenters = computeExcenters(A, B, C);
    expect(excenters).toHaveLength(3);
    const lBC = lineThroughPoints(B, C)!;
    const lCA = lineThroughPoints(C, A)!;
    const lAB = lineThroughPoints(A, B)!;
    for (const ex of excenters) {
      expect(pointToLineDist(ex.center, lBC)).toBeCloseTo(ex.radius, 8);
      expect(pointToLineDist(ex.center, lCA)).toBeCloseTo(ex.radius, 8);
      expect(pointToLineDist(ex.center, lAB)).toBeCloseTo(ex.radius, 8);
    }

    const mr = computeCentroidMedianRatios(tri);
    expect(mr.ratioA).toBeCloseTo(2.0, 8);
    expect(mr.ratioB).toBeCloseTo(2.0, 8);
    expect(mr.ratioC).toBeCloseTo(2.0, 8);

    const cp = computeChordPerpendicular(pt(0, 0), 3.0, 0.4, 2.3);
    expect(cp.am).toBeCloseTo(cp.bm, 8);
    expect(cp.pythagoreanResidual).toBeLessThan(1e-8);

    for (const apex of [Math.PI / 3, Math.PI / 2, (2 * Math.PI) / 3]) {
      const hih = buildHandInHandModel(pt(0, 0), 0.2, 1.4, apex, 2.0, 2.8, 1.0);
      const angInfo = computeHandInHandLineAngle(hih, apex);
      expect(angInfo.intersection).not.toBeNull();
      expect(angInfo.matchedAngleRad).toBeCloseTo(apex, 6);
    }
  });

  it('verifies Phase 5B HuBuGui, Apollonius inversion weighted min, inscribed arc, polygon S(t), and polarization circle extrema', () => {
    // HuBuGui: |PQ| = sin(alpha) * |PB| identically
    const hb = computeHuBuGui(pt(-2.6, 2.0), pt(2.6, 0), 0, Math.PI / 6, -0.5);
    expect(hb.k).toBeCloseTo(0.5, 8);
    expect(hb.identityResidual).toBeLessThan(1e-8);
    expect(hb.weightedCurrent).toBeGreaterThanOrEqual(hb.weightedMin - 1e-8);

    // Rigorous Apollonius inversion weighted min: |OC|·|OB|=r² and |k·PB - PC| < 1e-6 for ALL theta
    for (const th of [0.1, 1.0, 2.3, 4.1, 5.7]) {
      const am = computeApolloniusWeightedMin(pt(-1, 0), 1.6, pt(-2.2, 2.4), pt(3.4, 0), th);
      expect(am.inversionResidual).toBeLessThan(1e-6);
      expect(am.similarityResidual).toBeLessThan(1e-6);
      expect(am.weightedCurrent).toBeGreaterThanOrEqual(am.weightedMin - 1e-6);
    }

    // Fixed-chord fixed-angle hidden circle: ∠APB stays strictly constant along upper arc
    const A = pt(-2, 0);
    const B = pt(2, 0);
    const theta = Math.PI / 3;
    const cir = computeInscribedArcCircle(A, B, theta)!;
    const sampleTop = pointOnCircle(cir.center, cir.radius, Math.PI / 2);
    expect(interiorAngle(sampleTop, A, B)).toBeCloseTo(theta, 6);

    // Moving polygon area function S(t) on rectangle: strictly 0 at t=0 and t=1, plateau on top edge
    const r0 = evaluatePolygonMovingPoint('rectangle', 0);
    const rMid = evaluatePolygonMovingPoint('rectangle', 0.5);
    const r1 = evaluatePolygonMovingPoint('rectangle', 1);
    expect(r0.area).toBeCloseTo(0, 8);
    expect(rMid.area).toBeGreaterThan(4.5);
    expect(r1.area).toBeCloseTo(0, 8);

    // Polarization circle extrema
    const ex = computePolarizationCircleExtrema(pt(-2, -1), pt(2, -1), pt(1.5, 2), 1.0);
    expect(ex.dotMin).toBeLessThan(ex.dotMax);
    expect(computePolarization(ex.pMin, pt(-2, -1), pt(2, -1)).dot).toBeCloseTo(ex.dotMin, 6);
    expect(computePolarization(ex.pMax, pt(-2, -1), pt(2, -1)).dot).toBeCloseTo(ex.dotMax, 6);
  });
});
