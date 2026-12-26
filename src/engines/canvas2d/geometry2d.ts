/**
 * Universal 2D Interactive Geometry Construction & Measurement Engine (pure TS).
 * GeoGebra-style 3-tier smart magnetic snapping:
 *   Priority 1: Host anchors (vertices, foci, centers, zeros, extrema, intersections) <= 14px
 *   Priority 2: Host curves (polar conic, standard conics, circles, segments, lines, explicit/parametric/polar custom curves) <= 14px
 *   Priority 3: Free point in blank space (Alt temporarily disables snapping)
 */
import { formatDegAndRadLatex, radToDeg } from '../../math/angleFormat';
import {
  dist,
  interiorAngle,
  lineThroughPoints,
  midpoint,
  pointToLineDist,
  projectPointOntoLine,
  vecCross,
  vecSub,
  type Line2D,
  type Pt,
} from '../../math/planeGeometry';

export type ConstraintSpec =
  | { kind: 'segment'; id?: string; label?: string; p1: Pt; p2: Pt }
  | { kind: 'line'; id?: string; label?: string; line: Line2D }
  | { kind: 'circle'; id?: string; label?: string; center: Pt; radius: number }
  | { kind: 'ellipse'; id?: string; label?: string; a: number; b: number }
  | { kind: 'hyperbola'; id?: string; label?: string; a: number; b: number }
  | { kind: 'parabola'; id?: string; label?: string; p: number }
  | { kind: 'polar_conic'; id?: string; label?: string; p: number; e: number }
  | {
      kind: 'function_explicit';
      id: string;
      label?: string;
      evalY: (x: number) => number;
      xMin: number;
      xMax: number;
    }
  | {
      kind: 'parametric_custom';
      id: string;
      label?: string;
      evalPt: (t: number) => Pt;
      tMin: number;
      tMax: number;
    }
  | {
      kind: 'polar_custom';
      id: string;
      label?: string;
      evalR: (theta: number) => number;
      tMin: number;
      tMax: number;
    };

export interface GeoPointEntity {
  id: string;
  label: string;
  kind: 'free' | 'constrained';
  pos: Pt;
  /** Optional anchor binding ID for magnetic snapping to host-lab vertices/foci/midpoints. */
  snapAnchorId?: string;
  /** Live curve binding ID for dynamic re-evaluation when host curve parameters change. */
  curveId?: string;
  /** Serializable fallback spec when kind === 'constrained' (closures stripped on export). */
  constraint?: ConstraintSpec;
  /** Parametric coordinate along the host curve. */
  param?: number;
}

export type GeoLineKind = 'segment' | 'line' | 'perp' | 'tangent' | 'normal';

export interface GeoLineEntity {
  id: string;
  kind: GeoLineKind;
  p1Id: string;
  p2Id?: string;
  refLineId?: string;
}

export type GeoMeasureKind = 'length' | 'slope' | 'midpoint' | 'angle' | 'dist_pt_line' | 'area';

export interface GeoMeasureEntity {
  id: string;
  kind: GeoMeasureKind;
  pointIds: string[];
  lineId?: string;
}

export interface Geometry2DState {
  points: GeoPointEntity[];
  lines: GeoLineEntity[];
  measures: GeoMeasureEntity[];
}

export interface SnapAnchor {
  id: string;
  label: string;
  pt: Pt;
}

export const EMPTY_GEOMETRY_2D_STATE: Geometry2DState = {
  points: [],
  lines: [],
  measures: [],
};

const SUBSCRIPT_DIGITS: Readonly<Record<string, string>> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
};

function toSubscript(n: number): string {
  return String(n)
    .split('')
    .map((ch) => SUBSCRIPT_DIGITS[ch] ?? ch)
    .join('');
}

/** Strips non-serializable function closures from a ConstraintSpec before saving to JSON bookmarks. */
export function serializeConstraintForStorage(spec?: ConstraintSpec): ConstraintSpec | undefined {
  if (!spec) return undefined;
  if (
    spec.kind === 'function_explicit' ||
    spec.kind === 'parametric_custom' ||
    spec.kind === 'polar_custom'
  ) {
    return undefined;
  }
  return spec;
}

/** Evaluates a point strictly on a constrained curve given parameter `t`. */
export function evaluateConstraint(spec: ConstraintSpec, param: number): Pt {
  if (spec.kind === 'segment') {
    const t = Math.max(0, Math.min(1, param));
    return {
      x: spec.p1.x + (spec.p2.x - spec.p1.x) * t,
      y: spec.p1.y + (spec.p2.y - spec.p1.y) * t,
    };
  }
  if (spec.kind === 'line') {
    const { a, b, c } = spec.line;
    const normSq = a * a + b * b;
    if (normSq < 1e-12) return { x: 0, y: 0 };
    const p0 = { x: (-a * c) / normSq, y: (-b * c) / normSq };
    const norm = Math.sqrt(normSq);
    const dir = { x: -b / norm, y: a / norm };
    return { x: p0.x + dir.x * param, y: p0.y + dir.y * param };
  }
  if (spec.kind === 'circle') {
    return {
      x: spec.center.x + spec.radius * Math.cos(param),
      y: spec.center.y + spec.radius * Math.sin(param),
    };
  }
  if (spec.kind === 'ellipse') {
    return { x: spec.a * Math.cos(param), y: spec.b * Math.sin(param) };
  }
  if (spec.kind === 'hyperbola') {
    const isLeft = param >= 5;
    const u = Math.max(-2.2, Math.min(2.2, isLeft ? param - 10 : param));
    return { x: (isLeft ? -1 : 1) * spec.a * Math.cosh(u), y: spec.b * Math.sinh(u) };
  }
  if (spec.kind === 'parabola') {
    const y = Math.max(-8, Math.min(8, param));
    return { x: (y * y) / (2 * Math.max(0.2, spec.p)), y };
  }
  if (spec.kind === 'polar_conic') {
    const safeP = Math.max(0.2, spec.p);
    const e = Math.max(0, Math.min(2.5, spec.e));
    let denom = 1 - e * Math.cos(param);
    if (Math.abs(denom) < 0.04) {
      denom = denom >= 0 ? 0.04 : -0.04;
    }
    const r = Math.max(-40, Math.min(40, safeP / denom));
    return { x: r * Math.cos(param), y: r * Math.sin(param) };
  }
  if (spec.kind === 'function_explicit') {
    const y = spec.evalY(param);
    return { x: param, y };
  }
  if (spec.kind === 'parametric_custom') {
    return spec.evalPt(param);
  }
  // polar_custom
  const r = spec.evalR(param);
  return { x: r * Math.cos(param), y: r * Math.sin(param) };
}

function isFiniteWorldPt(q: Pt, limit = 80): boolean {
  return Number.isFinite(q.x) && Number.isFinite(q.y) && Math.abs(q.x) <= limit && Math.abs(q.y) <= limit;
}

/** Projects any arbitrary world point onto the nearest point on a curve constraint. */
export function projectOntoConstraint(pt: Pt, spec: ConstraintSpec): { pos: Pt; param: number; distance: number } {
  if (spec.kind === 'segment') {
    const dx = spec.p2.x - spec.p1.x;
    const dy = spec.p2.y - spec.p1.y;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq < 1e-12 ? 0 : Math.max(0, Math.min(1, ((pt.x - spec.p1.x) * dx + (pt.y - spec.p1.y) * dy) / lenSq));
    const pos = evaluateConstraint(spec, t);
    return { pos, param: t, distance: dist(pt, pos) };
  }
  if (spec.kind === 'line') {
    const pos = projectPointOntoLine(pt, spec.line);
    const { a, b, c } = spec.line;
    const normSq = a * a + b * b;
    const p0 = { x: (-a * c) / Math.max(1e-12, normSq), y: (-b * c) / Math.max(1e-12, normSq) };
    const norm = Math.sqrt(Math.max(1e-12, normSq));
    const dir = { x: -b / norm, y: a / norm };
    const param = (pos.x - p0.x) * dir.x + (pos.y - p0.y) * dir.y;
    return { pos, param, distance: dist(pt, pos) };
  }
  if (spec.kind === 'circle') {
    const param = Math.atan2(pt.y - spec.center.y, pt.x - spec.center.x);
    const pos = evaluateConstraint(spec, param);
    return { pos, param, distance: dist(pt, pos) };
  }
  if (spec.kind === 'ellipse') {
    let bestT = Math.atan2(pt.y / Math.max(0.1, spec.b), pt.x / Math.max(0.1, spec.a));
    let bestPos = evaluateConstraint(spec, bestT);
    let bestD = dist(pt, bestPos);
    for (let k = -8; k <= 8; k++) {
      const t = bestT + k * 0.04;
      const q = evaluateConstraint(spec, t);
      const d = dist(pt, q);
      if (d < bestD) {
        bestD = d;
        bestT = t;
        bestPos = q;
      }
    }
    return { pos: bestPos, param: bestT, distance: bestD };
  }
  if (spec.kind === 'hyperbola') {
    const branchSign = pt.x < 0 ? -1 : 1;
    const estU = Math.asinh(pt.y / Math.max(0.1, spec.b));
    let bestU = Math.max(-2.2, Math.min(2.2, estU));
    let bestP = branchSign < 0 ? bestU + 10 : bestU;
    let bestPos = evaluateConstraint(spec, bestP);
    let bestD = dist(pt, bestPos);
    for (const s of [-1, 1]) {
      for (let k = -10; k <= 10; k++) {
        const u = Math.max(-2.2, Math.min(2.2, estU + k * 0.06));
        const candParam = s < 0 ? u + 10 : u;
        const q = evaluateConstraint(spec, candParam);
        const d = dist(pt, q);
        if (d < bestD) {
          bestD = d;
          bestU = u;
          bestP = candParam;
          bestPos = q;
        }
      }
    }
    void bestU;
    return { pos: bestPos, param: bestP, distance: bestD };
  }
  if (spec.kind === 'parabola') {
    let bestY = Math.max(-6, Math.min(6, pt.y));
    let bestPos = evaluateConstraint(spec, bestY);
    let bestD = dist(pt, bestPos);
    for (let k = -12; k <= 12; k++) {
      const y = Math.max(-6, Math.min(6, pt.y + k * 0.12));
      const q = evaluateConstraint(spec, y);
      const d = dist(pt, q);
      if (d < bestD) {
        bestD = d;
        bestY = y;
        bestPos = q;
      }
    }
    return { pos: bestPos, param: bestY, distance: bestD };
  }
  if (spec.kind === 'polar_conic') {
    const safeP = Math.max(0.2, spec.p);
    const e = Math.max(0, Math.min(2.5, spec.e));
    const sampleCount = 240;
    const step = (Math.PI * 2) / sampleCount;
    let bestT = 0;
    let bestPos: Pt = { x: safeP / Math.max(0.05, 1 - e), y: 0 };
    let bestD = Number.POSITIVE_INFINITY;
    for (let i = 0; i < sampleCount; i++) {
      const th = -Math.PI + i * step;
      const denom = 1 - e * Math.cos(th);
      if (Math.abs(denom) < 0.04) continue;
      const r = safeP / denom;
      if (!Number.isFinite(r) || Math.abs(r) > 40) continue;
      const q = { x: r * Math.cos(th), y: r * Math.sin(th) };
      const d = dist(pt, q);
      if (d < bestD) {
        bestD = d;
        bestT = th;
        bestPos = q;
      }
    }
    // 2-stage local refinement
    for (const delta of [step / 4, step / 20]) {
      for (let k = -6; k <= 6; k++) {
        const th = bestT + k * delta;
        const denom = 1 - e * Math.cos(th);
        if (Math.abs(denom) < 0.04) continue;
        const r = safeP / denom;
        if (!Number.isFinite(r) || Math.abs(r) > 40) continue;
        const q = { x: r * Math.cos(th), y: r * Math.sin(th) };
        const d = dist(pt, q);
        if (d < bestD) {
          bestD = d;
          bestT = th;
          bestPos = q;
        }
      }
    }
    return { pos: bestPos, param: bestT, distance: bestD };
  }
  if (spec.kind === 'function_explicit') {
    const span = Math.max(0.1, spec.xMax - spec.xMin);
    const samples = 240;
    const step = span / samples;
    let bestX = spec.xMin;
    let bestPos: Pt = { x: pt.x, y: Number.NaN };
    let bestD = Number.POSITIVE_INFINITY;
    for (let i = 0; i <= samples; i++) {
      const x = spec.xMin + i * step;
      const y = spec.evalY(x);
      if (!Number.isFinite(y) || Math.abs(y) > 80) continue;
      const q = { x, y };
      const d = dist(pt, q);
      if (d < bestD) {
        bestD = d;
        bestX = x;
        bestPos = q;
      }
    }
    if (!Number.isFinite(bestD)) {
      return { pos: pt, param: pt.x, distance: Number.POSITIVE_INFINITY };
    }
    const baseY = bestPos.y;
    for (const delta of [step / 4, step / 20]) {
      for (let k = -6; k <= 6; k++) {
        const x = Math.max(spec.xMin, Math.min(spec.xMax, bestX + k * delta));
        const y = spec.evalY(x);
        if (!Number.isFinite(y) || Math.abs(y) > 80 || Math.abs(y - baseY) > 20) continue;
        const q = { x, y };
        const d = dist(pt, q);
        if (d < bestD) {
          bestD = d;
          bestX = x;
          bestPos = q;
        }
      }
    }
    return { pos: bestPos, param: bestX, distance: bestD };
  }
  // parametric_custom or polar_custom
  const span = Math.max(0.05, spec.tMax - spec.tMin);
  const samples = 260;
  const step = span / samples;
  let bestT = spec.tMin;
  let bestPos: Pt = pt;
  let bestD = Number.POSITIVE_INFINITY;
  const evalAt = (t: number): Pt =>
    spec.kind === 'parametric_custom'
      ? spec.evalPt(t)
      : (() => {
          const r = spec.evalR(t);
          return Number.isFinite(r) ? { x: r * Math.cos(t), y: r * Math.sin(t) } : { x: NaN, y: NaN };
        })();
  for (let i = 0; i <= samples; i++) {
    const t = spec.tMin + i * step;
    const q = evalAt(t);
    if (!isFiniteWorldPt(q)) continue;
    const d = dist(pt, q);
    if (d < bestD) {
      bestD = d;
      bestT = t;
      bestPos = q;
    }
  }
  if (!Number.isFinite(bestD)) {
    return { pos: pt, param: spec.tMin, distance: Number.POSITIVE_INFINITY };
  }
  for (const delta of [step / 4, step / 20]) {
    for (let k = -6; k <= 6; k++) {
      const t = Math.max(spec.tMin, Math.min(spec.tMax, bestT + k * delta));
      const q = evalAt(t);
      if (!isFiniteWorldPt(q) || dist(q, bestPos) > 15) continue;
      const d = dist(pt, q);
      if (d < bestD) {
        bestD = d;
        bestT = t;
        bestPos = q;
      }
    }
  }
  return { pos: bestPos, param: bestT, distance: bestD };
}

/**
 * Computes tangent & normal implicit lines (ax + by + c = 0) at a point on a constraint curve.
 * Safely handles vertical tangents and filters discontinuities / asymptotes (1/x, tan(x), sqrt(x)).
 */
export function computeCurveTangentAndNormal(
  spec: ConstraintSpec,
  pointOnCurve: Pt,
  param?: number,
): { tangent: Line2D; normal: Line2D } | null {
  let grad: Pt | null = null;
  if (spec.kind === 'circle') {
    grad = { x: pointOnCurve.x - spec.center.x, y: pointOnCurve.y - spec.center.y };
  } else if (spec.kind === 'ellipse') {
    grad = { x: pointOnCurve.x / (spec.a * spec.a), y: pointOnCurve.y / (spec.b * spec.b) };
  } else if (spec.kind === 'hyperbola') {
    grad = { x: pointOnCurve.x / (spec.a * spec.a), y: -pointOnCurve.y / (spec.b * spec.b) };
  } else if (spec.kind === 'parabola') {
    grad = { x: -spec.p, y: pointOnCurve.y };
  } else if (spec.kind === 'polar_conic') {
    const th = param ?? Math.atan2(pointOnCurve.y, pointOnCurve.x);
    const safeP = Math.max(0.2, spec.p);
    const e = Math.max(0, Math.min(2.5, spec.e));
    const denom = 1 - e * Math.cos(th);
    if (Math.abs(denom) < 0.04) return null;
    const r = safeP / denom;
    const dr = (-safeP * e * Math.sin(th)) / (denom * denom);
    const dx = dr * Math.cos(th) - r * Math.sin(th);
    const dy = dr * Math.sin(th) + r * Math.cos(th);
    grad = { x: -dy, y: dx };
  } else if (spec.kind === 'function_explicit') {
    const x0 = param ?? pointOnCurve.x;
    const h = 1e-4;
    const yL = spec.evalY(x0 - h);
    const yM = spec.evalY(x0);
    const yR = spec.evalY(x0 + h);
    if (!Number.isFinite(yL) || !Number.isFinite(yM) || !Number.isFinite(yR)) return null;
    if (Math.abs(yL) > 80 || Math.abs(yM) > 80 || Math.abs(yR) > 80) return null;
    const sL = (yM - yL) / h;
    const sR = (yR - yM) / h;
    if (!Number.isFinite(sL) || !Number.isFinite(sR)) return null;
    if (Math.max(Math.abs(sL), Math.abs(sR)) > 10 && Math.abs(sL - sR) / Math.max(1, Math.min(Math.abs(sL), Math.abs(sR))) > 15) {
      return null;
    }
    const slope = 0.5 * (sL + sR);
    if (Math.abs(slope) > 500) return null;
    // Tangent y - y0 = slope*(x - x0) => -slope*x + y + c = 0
    grad = { x: -slope, y: 1 };
  } else if (spec.kind === 'parametric_custom' || spec.kind === 'polar_custom') {
    const t0 = param ?? 0;
    const h = 1e-4;
    const evalAt = (t: number): Pt =>
      spec.kind === 'parametric_custom'
        ? spec.evalPt(t)
        : (() => {
            const r = spec.evalR(t);
            return Number.isFinite(r) ? { x: r * Math.cos(t), y: r * Math.sin(t) } : { x: NaN, y: NaN };
          })();
    const pL = evalAt(t0 - h);
    const pM = evalAt(t0);
    const pR = evalAt(t0 + h);
    if (!isFiniteWorldPt(pL) || !isFiniteWorldPt(pM) || !isFiniteWorldPt(pR)) return null;
    const dx = (pR.x - pL.x) / (2 * h);
    const dy = (pR.y - pL.y) / (2 * h);
    const speed = Math.hypot(dx, dy);
    if (!Number.isFinite(speed) || speed < 1e-8 || speed > 500) return null;
    grad = { x: -dy, y: dx };
  } else if (spec.kind === 'segment') {
    const l = lineThroughPoints(spec.p1, spec.p2);
    if (!l) return null;
    grad = { x: l.a, y: l.b };
  } else {
    grad = { x: spec.line.a, y: spec.line.b };
  }

  const len = Math.hypot(grad.x, grad.y);
  if (!Number.isFinite(len) || len < 1e-10) return null;
  const nx = grad.x / len;
  const ny = grad.y / len;
  const tangent: Line2D = { a: nx, b: ny, c: -(nx * pointOnCurve.x + ny * pointOnCurve.y) };
  const normal: Line2D = { a: -ny, b: nx, c: ny * pointOnCurve.x - nx * pointOnCurve.y };
  return { tangent, normal };
}

/** Resolves a point's live world position respecting anchors AND dynamic host curve updates. */
export function resolvePointPosition(
  point: GeoPointEntity,
  anchors: ReadonlyArray<SnapAnchor>,
  curves: ReadonlyArray<ConstraintSpec> = [],
): Pt {
  if (point.snapAnchorId) {
    const anchor = anchors.find((a) => a.id === point.snapAnchorId);
    if (anchor) return anchor.pt;
  }
  if (point.kind === 'constrained' && point.param !== undefined) {
    const liveCurve =
      (point.curveId ? curves.find((c) => c.id === point.curveId) : undefined) ??
      (curves.length === 1 && (!point.constraint || curves[0].kind === point.constraint.kind)
        ? curves[0]
        : undefined) ??
      point.constraint;
    if (liveCurve) {
      const evaluated = evaluateConstraint(liveCurve, point.param);
      if (isFiniteWorldPt(evaluated)) return evaluated;
    }
  }
  return point.pos;
}

export function resolveLineEquation(
  line: GeoLineEntity,
  state: Geometry2DState,
  anchors: ReadonlyArray<SnapAnchor>,
  curves: ReadonlyArray<ConstraintSpec>,
): { line: Line2D; p1: Pt; p2?: Pt } | null {
  const pt1Entity = state.points.find((p) => p.id === line.p1Id);
  if (!pt1Entity) return null;
  const p1 = resolvePointPosition(pt1Entity, anchors, curves);

  if (line.kind === 'segment' || line.kind === 'line') {
    const pt2Entity = line.p2Id ? state.points.find((p) => p.id === line.p2Id) : undefined;
    if (!pt2Entity) return null;
    const p2 = resolvePointPosition(pt2Entity, anchors, curves);
    const eq = lineThroughPoints(p1, p2);
    return eq ? { line: eq, p1, p2 } : null;
  }

  if (line.kind === 'perp' && line.refLineId) {
    const ref = state.lines.find((l) => l.id === line.refLineId);
    if (!ref || ref.id === line.id) return null;
    const resolvedRef = resolveLineEquation(ref, state, anchors, curves);
    if (!resolvedRef) return null;
    const { a, b } = resolvedRef.line;
    const perpEq: Line2D = { a: -b, b: a, c: b * p1.x - a * p1.y };
    const foot = projectPointOntoLine(p1, resolvedRef.line);
    return { line: perpEq, p1, p2: foot };
  }

  if (line.kind === 'tangent' || line.kind === 'normal') {
    const spec =
      (pt1Entity.curveId ? curves.find((c) => c.id === pt1Entity.curveId) : undefined) ??
      pt1Entity.constraint ??
      curves[0];
    if (!spec) return null;
    const tn = computeCurveTangentAndNormal(spec, p1, pt1Entity.param);
    if (!tn) return null;
    return { line: line.kind === 'tangent' ? tn.tangent : tn.normal, p1 };
  }

  return null;
}

export interface ComputedMeasure {
  id: string;
  kind: GeoMeasureKind;
  label: string;
  latex: string;
  foot?: Pt;
  p1?: Pt;
  p2?: Pt;
  p3?: Pt;
}

export function computeMeasureOutput(
  measure: GeoMeasureEntity,
  state: Geometry2DState,
  anchors: ReadonlyArray<SnapAnchor>,
  curves: ReadonlyArray<ConstraintSpec>,
): ComputedMeasure | null {
  const pts = measure.pointIds
    .map((id) => state.points.find((p) => p.id === id))
    .filter((p): p is GeoPointEntity => Boolean(p))
    .map((p) => ({ entity: p, pos: resolvePointPosition(p, anchors, curves) }));

  if (measure.kind === 'length' && pts.length === 2) {
    const d = dist(pts[0].pos, pts[1].pos);
    return {
      id: measure.id,
      kind: 'length',
      label: `|${pts[0].entity.label}${pts[1].entity.label}|`,
      latex: `|${pts[0].entity.label}${pts[1].entity.label}| = ${d.toFixed(3)}`,
      p1: pts[0].pos,
      p2: pts[1].pos,
    };
  }

  if (measure.kind === 'slope' && pts.length === 2) {
    const dx = pts[1].pos.x - pts[0].pos.x;
    const dy = pts[1].pos.y - pts[0].pos.y;
    const name = `${pts[0].entity.label}${pts[1].entity.label}`;
    const slopeLatex = Math.abs(dx) < 1e-6
      ? `k_{${name}} \\text{ 不存在（竖直线）}`
      : `k_{${name}} = ${(dy / dx).toFixed(3)}`;
    return {
      id: measure.id,
      kind: 'slope',
      label: `斜率 ${name}`,
      latex: slopeLatex,
      p1: pts[0].pos,
      p2: pts[1].pos,
    };
  }

  if (measure.kind === 'midpoint' && pts.length === 2) {
    const m = midpoint(pts[0].pos, pts[1].pos);
    return {
      id: measure.id,
      kind: 'midpoint',
      label: `中点 ${pts[0].entity.label}${pts[1].entity.label}`,
      latex: `M_{${pts[0].entity.label}${pts[1].entity.label}} = (${m.x.toFixed(2)}, ${m.y.toFixed(2)})`,
      p1: pts[0].pos,
      p2: pts[1].pos,
      foot: m,
    };
  }

  if (measure.kind === 'angle' && pts.length === 3) {
    const ang = interiorAngle(pts[1].pos, pts[0].pos, pts[2].pos);
    const title = `\\angle ${pts[0].entity.label}${pts[1].entity.label}${pts[2].entity.label}`;
    return {
      id: measure.id,
      kind: 'angle',
      label: `∠${pts[0].entity.label}${pts[1].entity.label}${pts[2].entity.label}`,
      latex: `${title} = ${formatDegAndRadLatex(ang, { degDecimals: 1 })}`,
      p1: pts[0].pos,
      p2: pts[1].pos,
      p3: pts[2].pos,
    };
  }

  if (measure.kind === 'dist_pt_line' && pts.length >= 1 && measure.lineId) {
    const lineEntity = state.lines.find((l) => l.id === measure.lineId);
    if (!lineEntity) return null;
    const eq = resolveLineEquation(lineEntity, state, anchors, curves);
    if (!eq) return null;
    const d = pointToLineDist(pts[0].pos, eq.line);
    const foot = projectPointOntoLine(pts[0].pos, eq.line);
    return {
      id: measure.id,
      kind: 'dist_pt_line',
      label: `d(${pts[0].entity.label}, L)`,
      latex: `d(${pts[0].entity.label}, L) = ${d.toFixed(3)}`,
      p1: pts[0].pos,
      foot,
    };
  }

  if (measure.kind === 'area' && pts.length === 3) {
    const s = 0.5 * Math.abs(vecCross(vecSub(pts[1].pos, pts[0].pos), vecSub(pts[2].pos, pts[0].pos)));
    const name = `${pts[0].entity.label}${pts[1].entity.label}${pts[2].entity.label}`;
    return {
      id: measure.id,
      kind: 'area',
      label: `△${name}`,
      latex: `S_{\\triangle ${name}} = ${s.toFixed(3)}`,
      p1: pts[0].pos,
      p2: pts[1].pos,
      p3: pts[2].pos,
    };
  }

  return null;
}

/** Finds nearest magnetic snap anchor within `snapRadiusPx` screen pixels. */
export function findMagneticSnap(
  screenPt: Pt,
  anchors: ReadonlyArray<SnapAnchor>,
  toScreen: (x: number, y: number) => Pt,
  snapRadiusPx = 14,
): SnapAnchor | null {
  let best: SnapAnchor | null = null;
  let bestDist = snapRadiusPx;
  for (const anchor of anchors) {
    const s = toScreen(anchor.pt.x, anchor.pt.y);
    const d = Math.hypot(screenPt.x - s.x, screenPt.y - s.y);
    if (d <= bestDist) {
      bestDist = d;
      best = anchor;
    }
  }
  return best;
}

export type SmartSnapResult =
  | { kind: 'anchor'; anchor: SnapAnchor; pos: Pt; screenDist: number; hint: string }
  | { kind: 'curve'; curve: ConstraintSpec; curveId?: string; param: number; pos: Pt; screenDist: number; hint: string }
  | { kind: 'free'; pos: Pt; hint: string | null };

/**
 * GeoGebra-style 3-tier smart magnetic snap:
 *   1. Host key anchor (<= 14px)
 *   2. Nearest curve constraint (<= 14px)
 *   3. Free point (or Alt key temporarily disables snapping)
 */
export function findSmartSnapTarget(
  screenPt: Pt,
  worldPt: Pt,
  anchors: ReadonlyArray<SnapAnchor>,
  curves: ReadonlyArray<ConstraintSpec>,
  toScreen: (x: number, y: number) => Pt,
  options: { snapRadiusPx?: number; altKey?: boolean; curveOnly?: boolean } = {},
): SmartSnapResult {
  const radius = options.snapRadiusPx ?? 14;

  if (options.altKey && !options.curveOnly) {
    return { kind: 'free', pos: worldPt, hint: '已按住 Alt 临时关闭磁吸' };
  }

  // Priority 1: key anchor
  if (!options.curveOnly) {
    let bestAnchor: SnapAnchor | null = null;
    let bestADist = radius;
    for (const anchor of anchors) {
      const s = toScreen(anchor.pt.x, anchor.pt.y);
      const d = Math.hypot(screenPt.x - s.x, screenPt.y - s.y);
      if (d <= bestADist) {
        bestADist = d;
        bestAnchor = anchor;
      }
    }
    if (bestAnchor) {
      return {
        kind: 'anchor',
        anchor: bestAnchor,
        pos: bestAnchor.pt,
        screenDist: bestADist,
        hint: `锁定到点 ${bestAnchor.label}`,
      };
    }
  }

  // Priority 2: nearest curve
  let bestCurve: { curve: ConstraintSpec; param: number; pos: Pt; screenDist: number } | null = null;
  for (const curve of curves) {
    const proj = projectOntoConstraint(worldPt, curve);
    if (!Number.isFinite(proj.distance) || !isFiniteWorldPt(proj.pos)) continue;
    const s = toScreen(proj.pos.x, proj.pos.y);
    const sd = Math.hypot(screenPt.x - s.x, screenPt.y - s.y);
    if (sd <= radius && (!bestCurve || sd < bestCurve.screenDist)) {
      bestCurve = { curve, param: proj.param, pos: proj.pos, screenDist: sd };
    }
  }
  if (bestCurve) {
    return {
      kind: 'curve',
      curve: bestCurve.curve,
      curveId: bestCurve.curve.id,
      param: bestCurve.param,
      pos: bestCurve.pos,
      screenDist: bestCurve.screenDist,
      hint: bestCurve.curve.label ? `锁定到曲线 ${bestCurve.curve.label}` : '锁定到曲线',
    };
  }

  return { kind: 'free', pos: worldPt, hint: null };
}

export function formatAngleShort(rad: number): string {
  return `${radToDeg(rad).toFixed(1)}°`;
}

/** Generates collision-free subscript point names (Q₁, Q₂, Q₃...) avoiding host reserved labels. */
export function nextPointLabel(
  points: ReadonlyArray<GeoPointEntity>,
  reservedLabels: ReadonlyArray<string> = [],
): string {
  const used = new Set<string>([...reservedLabels, ...points.map((p) => p.label)]);
  for (let i = 1; i <= 99; i++) {
    const cand = `Q${toSubscript(i)}`;
    if (!used.has(cand)) return cand;
  }
  return `Q${points.length + 1}`;
}
