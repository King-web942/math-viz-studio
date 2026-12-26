import { describe, expect, it } from 'vitest';
import {
  computeCurveTangentAndNormal,
  computeMeasureOutput,
  evaluateConstraint,
  findMagneticSnap,
  findSmartSnapTarget,
  nextPointLabel,
  projectOntoConstraint,
  resolveLineEquation,
  resolvePointPosition,
  type ConstraintSpec,
  type Geometry2DState,
} from '../../engines/canvas2d/geometry2d';
import { formatExactCoordLatex, parseMathScalarExpression } from '../exactSymbolic';

describe('geometry2d interactive construction & measurement engine', () => {
  it('evaluates and projects points onto segment, circle, ellipse, hyperbola (nearest branch), and parabola', () => {
    const seg: ConstraintSpec = { kind: 'segment', p1: { x: 0, y: 0 }, p2: { x: 4, y: 0 } };
    const pSeg = projectOntoConstraint({ x: 2.5, y: 3 }, seg);
    expect(pSeg.pos.x).toBeCloseTo(2.5, 6);
    expect(pSeg.pos.y).toBeCloseTo(0, 6);
    expect(pSeg.distance).toBeCloseTo(3, 6);

    // Clamping outside segment
    const pSegClamped = projectOntoConstraint({ x: 9, y: 0 }, seg);
    expect(pSegClamped.param).toBe(1);
    expect(pSegClamped.pos.x).toBeCloseTo(4, 6);

    const circle: ConstraintSpec = { kind: 'circle', center: { x: 1, y: -1 }, radius: 2 };
    const pCir = projectOntoConstraint({ x: 1, y: 5 }, circle);
    expect(pCir.pos.x).toBeCloseTo(1, 6);
    expect(pCir.pos.y).toBeCloseTo(1, 6);

    const ellipse: ConstraintSpec = { kind: 'ellipse', a: 3, b: 2 };
    const pEl = projectOntoConstraint({ x: 4.5, y: 0.2 }, ellipse);
    expect((pEl.pos.x / 3) ** 2 + (pEl.pos.y / 2) ** 2).toBeCloseTo(1, 6);

    // Hyperbola MUST snap to nearest branch (left vs right)
    const hyperbola: ConstraintSpec = { kind: 'hyperbola', a: 2, b: 1.5 };
    const pLeft = projectOntoConstraint({ x: -3.0, y: 0.5 }, hyperbola);
    const pRight = projectOntoConstraint({ x: 3.0, y: 0.5 }, hyperbola);
    expect(pLeft.pos.x).toBeLessThan(0);
    expect(pLeft.param).toBeGreaterThanOrEqual(5);
    expect(pRight.pos.x).toBeGreaterThan(0);
    expect(pRight.param).toBeLessThan(5);
    expect((pLeft.pos.x / 2) ** 2 - (pLeft.pos.y / 1.5) ** 2).toBeCloseTo(1, 6);
    expect((pRight.pos.x / 2) ** 2 - (pRight.pos.y / 1.5) ** 2).toBeCloseTo(1, 6);

    const parabola: ConstraintSpec = { kind: 'parabola', p: 2 };
    const pPar = projectOntoConstraint({ x: 1, y: 2 }, parabola);
    expect(pPar.pos.y ** 2).toBeCloseTo(2 * 2 * pPar.pos.x, 6);
    const evalPar = evaluateConstraint(parabola, pPar.param);
    expect(evalPar.x).toBeCloseTo(pPar.pos.x, 8);
  });

  it('safely handles vertical tangents at ellipse/hyperbola vertices and parabola origin without NaN', () => {
    const ellipse: ConstraintSpec = { kind: 'ellipse', a: 3, b: 2 };
    const tnEl = computeCurveTangentAndNormal(ellipse, { x: 3, y: 0 });
    expect(tnEl).not.toBeNull();
    // Vertical tangent x = 3 => b ≈ 0, a ≈ ±1
    expect(Math.abs(tnEl!.tangent.b)).toBeLessThan(1e-8);
    expect(Math.abs(tnEl!.normal.a)).toBeLessThan(1e-8);

    const hyperbola: ConstraintSpec = { kind: 'hyperbola', a: 2, b: 1.5 };
    const tnHyp = computeCurveTangentAndNormal(hyperbola, { x: -2, y: 0 });
    expect(tnHyp).not.toBeNull();
    expect(Math.abs(tnHyp!.tangent.b)).toBeLessThan(1e-8);
    expect(Math.abs(tnHyp!.normal.a)).toBeLessThan(1e-8);

    const parabola: ConstraintSpec = { kind: 'parabola', p: 2 };
    const tnPar = computeCurveTangentAndNormal(parabola, { x: 0, y: 0 });
    expect(tnPar).not.toBeNull();
    expect(Math.abs(tnPar!.tangent.b)).toBeLessThan(1e-8);
    expect(Math.abs(tnPar!.normal.a)).toBeLessThan(1e-8);
  });

  it('resolves magnetic snapping strictly within 14px screen radius', () => {
    const toScreen = (x: number, y: number) => ({ x: x * 100, y: y * 100 });
    const anchors = [
      { id: 'f1', label: 'F1', pt: { x: 1, y: 0 } },
      { id: 'f2', label: 'F2', pt: { x: 2, y: 0 } },
    ];
    expect(findMagneticSnap({ x: 112, y: 0 }, anchors, toScreen, 14)?.id).toBe('f1');
    expect(findMagneticSnap({ x: 116, y: 0 }, anchors, toScreen, 14)).toBeNull();
  });

  it('computes perp, tangent, normal lines and all live measurements with vertical slope & pi-fraction angles', () => {
    const state: Geometry2DState = {
      points: [
        { id: 'pA', label: 'A', kind: 'free', pos: { x: 0, y: 0 } },
        { id: 'pB', label: 'B', kind: 'free', pos: { x: 3, y: 0 } },
        { id: 'pC', label: 'C', kind: 'free', pos: { x: 3, y: 4 } },
        { id: 'pV', label: 'V', kind: 'free', pos: { x: 0, y: 3 } },
      ],
      lines: [
        { id: 'lAB', kind: 'segment', p1Id: 'pA', p2Id: 'pB' },
        { id: 'lPerp', kind: 'perp', p1Id: 'pC', refLineId: 'lAB' },
      ],
      measures: [],
    };

    const perp = resolveLineEquation(state.lines[1], state, [], []);
    expect(perp).not.toBeNull();
    // Foot of C(3,4) on y=0 is (3,0)
    expect(perp!.p2!.x).toBeCloseTo(3, 6);
    expect(perp!.p2!.y).toBeCloseTo(0, 6);

    const len = computeMeasureOutput({ id: 'm1', kind: 'length', pointIds: ['pA', 'pC'] }, state, [], []);
    expect(len?.latex).toContain('5.000');

    const slopeVert = computeMeasureOutput({ id: 'm2', kind: 'slope', pointIds: ['pB', 'pC'] }, state, [], []);
    expect(slopeVert?.latex).toContain('不存在');

    const mid = computeMeasureOutput({ id: 'm3', kind: 'midpoint', pointIds: ['pA', 'pC'] }, state, [], []);
    expect(mid?.foot?.x).toBeCloseTo(1.5, 6);
    expect(mid?.foot?.y).toBeCloseTo(2.0, 6);

    // Angle ∠VAB = 90° => must emit vertical KaTeX \frac{\pi}{2}, NO slash π/2
    const ang = computeMeasureOutput({ id: 'm4', kind: 'angle', pointIds: ['pV', 'pA', 'pB'] }, state, [], []);
    expect(ang?.latex).toContain('\\frac{\\pi}{2}');
    expect(ang?.latex).not.toContain('π/');

    const d = computeMeasureOutput(
      { id: 'm5', kind: 'dist_pt_line', pointIds: ['pC'], lineId: 'lAB' },
      state,
      [],
      [],
    );
    expect(d?.latex).toContain('4.000');

    const area = computeMeasureOutput({ id: 'm6', kind: 'area', pointIds: ['pA', 'pB', 'pC'] }, state, [], []);
    expect(area?.latex).toContain('6.000');
  });

  it('tracks snapped host anchor coordinates dynamically when host vertices move', () => {
    const state: Geometry2DState = {
      points: [
        { id: 'u1', label: 'P', kind: 'free', pos: { x: 0, y: 0 }, snapAnchorId: 'anchor-A' },
        { id: 'u2', label: 'Q', kind: 'free', pos: { x: 0, y: 0 } },
      ],
      lines: [],
      measures: [{ id: 'ml', kind: 'length', pointIds: ['u1', 'u2'] }],
    };
    const m = computeMeasureOutput(
      state.measures[0],
      state,
      [{ id: 'anchor-A', label: 'A', pt: { x: 3, y: 4 } }],
      [],
    );
    expect(m?.latex).toContain('5.000');
  });

  it('supports Phase 5C 3-tier smart snap (anchor > polar_conic/function curve > free), Alt bypass, live parameter tracking, discontinuity guards, and Q₁/Q₂ naming', () => {
    const toScreen = (x: number, y: number) => ({ x: x * 100, y: -y * 100 });
    const polarEllipse: ConstraintSpec = { kind: 'polar_conic', id: 'pc-1', label: '椭圆', p: 1.8, e: 0.6 };
    const sinCurve: ConstraintSpec = { kind: 'function_explicit', id: 'fn-sin', label: '#1', evalY: (x) => Math.sin(x), xMin: -5, xMax: 5 };
    const invCurve: ConstraintSpec = { kind: 'function_explicit', id: 'fn-inv', label: '#2', evalY: (x) => 1 / x, xMin: -5, xMax: 5 };

    // Anchor beats curve when both are within 14px
    const focusPt = { x: 0, y: 0 };
    const onSinPt = { x: 0, y: 0 };
    const hitAnchor = findSmartSnapTarget(
      toScreen(0.05, 0),
      { x: 0.05, y: 0 },
      [{ id: 'f1', label: 'F₁', pt: focusPt }],
      [sinCurve],
      toScreen,
    );
    expect(hitAnchor.kind).toBe('anchor');
    expect(hitAnchor.hint).toContain('F₁');

    // Near polar conic snaps to polar_conic curve
    const expectedPolar = evaluateConstraint(polarEllipse, 0); // (1.8/0.4, 0) = (4.5, 0)
    const hitPolar = findSmartSnapTarget(
      toScreen(expectedPolar.x, 0.08),
      { x: expectedPolar.x, y: 0.08 },
      [],
      [polarEllipse],
      toScreen,
    );
    expect(hitPolar.kind).toBe('curve');
    if (hitPolar.kind === 'curve') {
      expect(hitPolar.curveId).toBe('pc-1');
      expect(hitPolar.pos.x).toBeCloseTo(expectedPolar.x, 2);
      // Dynamic curve parameter tracking: change e from 0.6 -> 0.8
      const updatedPolar: ConstraintSpec = { kind: 'polar_conic', id: 'pc-1', label: '椭圆', p: 1.8, e: 0.8 };
      const tracked = resolvePointPosition(
        { id: 'q1', label: 'Q₁', kind: 'constrained', pos: hitPolar.pos, curveId: 'pc-1', param: hitPolar.param },
        [],
        [updatedPolar],
      );
      expect(tracked.x).toBeCloseTo(1.8 / (1 - 0.8 * Math.cos(hitPolar.param)), 2);
    }

    // Alt key disables snapping
    const altBypass = findSmartSnapTarget(
      toScreen(onSinPt.x, onSinPt.y),
      onSinPt,
      [{ id: 'f1', label: 'F₁', pt: focusPt }],
      [sinCurve],
      toScreen,
      { altKey: true },
    );
    expect(altBypass.kind).toBe('free');

    // Discontinuity guard: tangent of 1/x at x = 0 must return null (zero NaN/fly-line)
    expect(computeCurveTangentAndNormal(invCurve, { x: 0, y: 0 }, 0)).toBeNull();
    // Valid tangent of sin(x) at x = 0 has slope ≈ 1
    const tnSin = computeCurveTangentAndNormal(sinCurve, { x: 0, y: 0 }, 0);
    expect(tnSin).not.toBeNull();
    expect(Math.abs(tnSin!.tangent.a / tnSin!.tangent.b)).toBeCloseTo(1, 3);

    // Collision-free naming Q₁, Q₂... skipping reserved host labels
    expect(nextPointLabel([], ['P', 'F₁'])).toBe('Q₁');
    expect(nextPointLabel([{ id: '1', label: 'Q₁', kind: 'free', pos: { x: 0, y: 0 } }], ['P', 'Q₂'])).toBe('Q₃');
  });

  it('snaps ellipse bottom vertex (0, -b) with higher priority than curve and parses exact sqrt(3) coords', () => {
    const a = Math.sqrt(3);
    const b = 1;
    const toScreen = (x: number, y: number) => ({ x: x * 72, y: -y * 72 });
    const anchors = [
      { id: 'c-vx1', label: 'A₁', pt: { x: -a, y: 0 } },
      { id: 'c-vx2', label: 'A₂', pt: { x: a, y: 0 } },
      { id: 'c-vy1', label: 'B₁', pt: { x: 0, y: -b } },
      { id: 'c-vy2', label: 'B₂', pt: { x: 0, y: b } },
    ];
    const ellipse: ConstraintSpec = { kind: 'ellipse', id: 'std-ellipse', label: '椭圆', a, b };

    const hitBottom = findSmartSnapTarget(
      toScreen(0.03, -0.98),
      { x: 0.03, y: -0.98 },
      anchors,
      [ellipse],
      toScreen,
    );
    expect(hitBottom.kind).toBe('anchor');
    if (hitBottom.kind === 'anchor') {
      expect(hitBottom.anchor.id).toBe('c-vy1');
      expect(hitBottom.anchor.label).toBe('B₁');
    }

    // Manual coordinate exact scalar parsing & invalid expression rejection
    const px = parseMathScalarExpression('sqrt(3)');
    const py = parseMathScalarExpression('0');
    expect(px).not.toBeNull();
    expect(py).toBe(0);
    expect(Math.hypot(px! - a, py! - 0)).toBeLessThan(1e-3);
    expect(formatExactCoordLatex(px!, py!)).toBe('(\\sqrt{3},\\ 0)');
    expect(parseMathScalarExpression('1/0')).toBeNull();
    expect(parseMathScalarExpression('abc')).toBeNull();
  });
});
