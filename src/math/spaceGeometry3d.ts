/**
 * Pure TypeScript kernel for Space Analytic Geometry:
 * 1) 6 classic quadric surfaces + exact analytical orthogonal traces (x=x0, y=y0, z=z0)
 * 2) Line-plane angle, dihedral angle, skew-lines common perpendicular
 * 3) 3D vector dot product projection, cross product area, scalar triple product volume
 */
import { normalizeZero, type Vec3Math } from '../engines/scene3d/mathZUp';
import { formatExactLatex } from './exactSymbolic';

export type QuadricType =
  | 'ellipsoid'
  | 'hyperboloid1'
  | 'hyperboloid2'
  | 'elliptic_paraboloid'
  | 'hyperbolic_paraboloid'
  | 'elliptic_cone';

export interface QuadricMeta {
  id: QuadricType;
  label: string;
  eqLatex: string;
  usesC: boolean;
  defaultA: number;
  defaultB: number;
  defaultC: number;
}

export const QUADRIC_LIST: readonly QuadricMeta[] = [
  { id: 'ellipsoid', label: '椭球面', eqLatex: '\\frac{x^2}{a^2}+\\frac{y^2}{b^2}+\\frac{z^2}{c^2}=1', usesC: true, defaultA: 1.8, defaultB: 1.3, defaultC: 1.1 },
  { id: 'hyperboloid1', label: '单叶双曲面', eqLatex: '\\frac{x^2}{a^2}+\\frac{y^2}{b^2}-\\frac{z^2}{c^2}=1', usesC: true, defaultA: 1.1, defaultB: 0.9, defaultC: 1.2 },
  { id: 'hyperboloid2', label: '双叶双曲面', eqLatex: '\\frac{x^2}{a^2}+\\frac{y^2}{b^2}-\\frac{z^2}{c^2}=-1', usesC: true, defaultA: 1.0, defaultB: 0.9, defaultC: 0.8 },
  { id: 'elliptic_paraboloid', label: '椭圆抛物面', eqLatex: 'z=\\frac{x^2}{a^2}+\\frac{y^2}{b^2}', usesC: false, defaultA: 1.2, defaultB: 1.0, defaultC: 1.0 },
  { id: 'hyperbolic_paraboloid', label: '双曲抛物面', eqLatex: 'z=\\frac{x^2}{a^2}-\\frac{y^2}{b^2}', usesC: false, defaultA: 1.3, defaultB: 1.2, defaultC: 1.0 },
  { id: 'elliptic_cone', label: '椭圆锥面', eqLatex: '\\frac{x^2}{a^2}+\\frac{y^2}{b^2}=\\frac{z^2}{c^2}', usesC: true, defaultA: 1.1, defaultB: 0.9, defaultC: 1.2 },
];

export type TraceAxis = 'x' | 'y' | 'z';

export interface QuadricTraceResult {
  axis: TraceAxis;
  v0: number;
  kindLabel: string;
  eqLatex: string;
  axisLabels2D: readonly [string, string];
  /** 2D polylines in the cut plane coordinates (u, v). */
  polylines2D: Array<Array<{ x: number; y: number }>>;
  /** 3D polylines in math Z-up coordinates (x, y, z). */
  polylines3D: Vec3Math[][];
  isEmpty: boolean;
}

function lift2DTo3D(axis: TraceAxis, v0: number, u: number, v: number): Vec3Math {
  if (axis === 'x') return { x: v0, y: u, z: v }; // (y, z)
  if (axis === 'y') return { x: u, y: v0, z: v }; // (x, z)
  return { x: u, y: v, z: v0 }; // (x, y)
}

function sampleEllipse(ru: number, rv: number, n = 96): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= n; i++) {
    const t = (Math.PI * 2 * i) / n;
    pts.push({ x: ru * Math.cos(t), y: rv * Math.sin(t) });
  }
  return pts;
}

/** Samples u^2/ru^2 - v^2/rv^2 = 1 (swap=false) or v^2/rv^2 - u^2/ru^2 = 1 (swap=true). */
function sampleHyperbola(ru: number, rv: number, swap: boolean, limit = 2.6, n = 70): Array<Array<{ x: number; y: number }>> {
  const tMax = Math.min(2.2, Math.acosh(Math.max(1.01, limit / Math.max(0.15, swap ? rv : ru))));
  const b1: Array<{ x: number; y: number }> = [];
  const b2: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= n; i++) {
    const t = -tMax + (2 * tMax * i) / n;
    const ch = Math.cosh(t);
    const sh = Math.sinh(t);
    if (!swap) {
      const u = ru * ch;
      const v = rv * sh;
      if (Math.abs(u) <= limit && Math.abs(v) <= limit) b1.push({ x: u, y: v });
      if (Math.abs(u) <= limit && Math.abs(v) <= limit) b2.push({ x: -u, y: v });
    } else {
      const u = ru * sh;
      const v = rv * ch;
      if (Math.abs(u) <= limit && Math.abs(v) <= limit) b1.push({ x: u, y: v });
      if (Math.abs(u) <= limit && Math.abs(v) <= limit) b2.push({ x: u, y: -v });
    }
  }
  return [b1, b2].filter((arr) => arr.length >= 2);
}

function sampleParabola(scaleU2: number, shiftV: number, limit = 2.4, n = 80): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= n; i++) {
    const u = -limit + (2 * limit * i) / n;
    const v = scaleU2 * u * u + shiftV;
    if (Math.abs(v) <= limit + 0.5) pts.push({ x: u, y: v });
  }
  return pts;
}

function fmtDenom(valSq: number): string {
  return formatExactLatex(valSq, 2);
}

function formatSignedOffset(shift: number): string {
  if (Math.abs(shift) < 1e-6) return '';
  const exact = formatExactLatex(shift, 2);
  return shift > 0 ? `+${exact}` : exact;
}

/**
 * Checks whether a 3D math point falls within the parametric mesh bounds
 * rendered by `buildQuadricSurfaceMesh` so trace curves never protrude outside
 * the visible surface or poke through the viewport floor.
 */
export function isPointInsideQuadricSurface(
  type: QuadricType,
  aRaw: number,
  bRaw: number,
  cRaw: number,
  p: Vec3Math,
): boolean {
  const a = Math.max(0.25, aRaw);
  const b = Math.max(0.25, bRaw);
  const c = Math.max(0.25, cRaw);
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return false;

  switch (type) {
    case 'ellipsoid':
      return Math.abs(p.x) <= a + 0.02 && Math.abs(p.y) <= b + 0.02 && Math.abs(p.z) <= c + 0.02;
    case 'hyperboloid1': {
      const zMax = c * Math.sinh(1.15) + 0.02;
      const r2Max = Math.cosh(1.15) * Math.cosh(1.15) + 0.05;
      return Math.abs(p.z) <= zMax && (p.x / a) ** 2 + (p.y / b) ** 2 <= r2Max;
    }
    case 'hyperboloid2': {
      const zMax = c * Math.cosh(1.3) + 0.02;
      return Math.abs(p.z) <= zMax;
    }
    case 'elliptic_paraboloid': {
      const r2Max = 1.45 * 1.45;
      return p.z >= -0.02 && p.z <= r2Max + 0.02 && (p.x / a) ** 2 + (p.y / b) ** 2 <= r2Max + 0.05;
    }
    case 'hyperbolic_paraboloid':
      return Math.abs(p.x) <= 1.82 && Math.abs(p.y) <= 1.82;
    case 'elliptic_cone':
      return Math.abs(p.z) <= 1.92;
  }
}

/**
 * Clips a 3D trace polyline strictly against the parametric surface mesh bounds.
 * When a curve exits and later re-enters the bounds, it is split into independent
 * sub-polylines so no straight connector ever bridges across out-of-bounds gaps.
 */
export function clipPolyline3DToSurface(
  type: QuadricType,
  a: number,
  b: number,
  c: number,
  poly: readonly Vec3Math[],
): Vec3Math[][] {
  if (poly.length === 0) return [];
  if (poly.length === 1) {
    return isPointInsideQuadricSurface(type, a, b, c, poly[0]) ? [[poly[0]]] : [];
  }

  const bisectBoundary = (insidePt: Vec3Math, outsidePt: Vec3Math): Vec3Math => {
    let lo = insidePt;
    let hi = outsidePt;
    for (let k = 0; k < 8; k++) {
      const mid: Vec3Math = {
        x: (lo.x + hi.x) * 0.5,
        y: (lo.y + hi.y) * 0.5,
        z: (lo.z + hi.z) * 0.5,
      };
      if (isPointInsideQuadricSurface(type, a, b, c, mid)) lo = mid;
      else hi = mid;
    }
    return lo;
  };

  const out: Vec3Math[][] = [];
  let current: Vec3Math[] = [];
  let prev = poly[0];
  let prevIn = isPointInsideQuadricSurface(type, a, b, c, prev);
  if (prevIn) current.push(prev);

  for (let i = 1; i < poly.length; i++) {
    const curr = poly[i];
    const currIn = isPointInsideQuadricSurface(type, a, b, c, curr);
    if (prevIn && currIn) {
      current.push(curr);
    } else if (prevIn && !currIn) {
      const edge = bisectBoundary(prev, curr);
      if (current.length === 0 || Math.hypot(edge.x - prev.x, edge.y - prev.y, edge.z - prev.z) > 1e-5) {
        current.push(edge);
      }
      if (current.length >= 2) out.push(current);
      current = [];
    } else if (!prevIn && currIn) {
      const edge = bisectBoundary(curr, prev);
      current = [edge];
      if (Math.hypot(curr.x - edge.x, curr.y - edge.y, curr.z - edge.z) > 1e-5) {
        current.push(curr);
      }
    }
    prev = curr;
    prevIn = currIn;
  }
  if (current.length >= 2) out.push(current);
  return out;
}

/**
 * Analytical quadric trace solver: intersects any of the 6 quadrics with x=v0, y=v0, or z=v0.
 */
export function computeQuadricTrace(
  type: QuadricType,
  aRaw: number,
  bRaw: number,
  cRaw: number,
  axis: TraceAxis,
  v0Raw: number,
  clipLimit = 2.4,
): QuadricTraceResult {
  const a = Math.max(0.25, aRaw);
  const b = Math.max(0.25, bRaw);
  const c = Math.max(0.25, cRaw);
  const v0 = normalizeZero(v0Raw);
  const axisLabels2D: readonly [string, string] =
    axis === 'x' ? ['y', 'z'] : axis === 'y' ? ['x', 'z'] : ['x', 'y'];
  const [uSym, vSym] = axisLabels2D;
  let polylines2D: Array<Array<{ x: number; y: number }>> = [];
  let kindLabel = '无实交线';
  let eqLatex = `\\text{空集}`;

  const wrap = (p2: Array<Array<{ x: number; y: number }>>): QuadricTraceResult => ({
    axis,
    v0,
    kindLabel,
    eqLatex,
    axisLabels2D,
    polylines2D: p2,
    polylines3D: p2.flatMap((line) =>
      clipPolyline3DToSurface(
        type,
        a,
        b,
        c,
        line.map((p) => lift2DTo3D(axis, v0, p.x, p.y)),
      ),
    ),
    isEmpty: p2.length === 0,
  });

  if (type === 'ellipsoid') {
    const [du, dv, dw] = axis === 'x' ? [b, c, a] : axis === 'y' ? [a, c, b] : [a, b, c];
    const rhs = 1 - (v0 * v0) / (dw * dw);
    if (rhs < -1e-4) {
      kindLabel = '无实交线（切平面在曲面外）';
      eqLatex = `\\frac{${uSym}^2}{${fmtDenom(du * du)}}+\\frac{${vSym}^2}{${fmtDenom(dv * dv)}}=${formatExactLatex(rhs, 2)}<0`;
    } else if (Math.abs(rhs) <= 1e-4) {
      kindLabel = '退化单点（切点）';
      eqLatex = `${uSym}=0,\\ ${vSym}=0`;
      polylines2D = [[{ x: 0, y: 0 }]];
    } else {
      const s = Math.sqrt(rhs);
      kindLabel = Math.abs(du - dv) < 1e-3 ? '圆' : '椭圆';
      eqLatex = `\\frac{${uSym}^2}{${fmtDenom(du * du * rhs)}}+\\frac{${vSym}^2}{${fmtDenom(dv * dv * rhs)}}=1`;
      polylines2D = [sampleEllipse(du * s, dv * s)];
    }
    return wrap(polylines2D);
  }

  if (type === 'hyperboloid1') {
    if (axis === 'z') {
      const rhs = 1 + (v0 * v0) / (c * c);
      const s = Math.sqrt(rhs);
      kindLabel = Math.abs(a - b) < 1e-3 ? '圆' : '椭圆';
      eqLatex = `\\frac{x^2}{${fmtDenom(a * a * rhs)}}+\\frac{y^2}{${fmtDenom(b * b * rhs)}}=1`;
      polylines2D = [sampleEllipse(a * s, b * s)];
    } else {
      const [du, dw] = axis === 'x' ? [b, a] : [a, b];
      const rhs = 1 - (v0 * v0) / (dw * dw);
      if (Math.abs(rhs) < 1e-3) {
        kindLabel = '相交直线（直母线）';
        eqLatex = `z = \\pm \\frac{${formatExactLatex(c, 2)}}{${formatExactLatex(du, 2)}}${uSym}`;
        const m = c / du;
        polylines2D = [
          [{ x: -clipLimit, y: -m * clipLimit }, { x: clipLimit, y: m * clipLimit }],
          [{ x: -clipLimit, y: m * clipLimit }, { x: clipLimit, y: -m * clipLimit }],
        ];
      } else if (rhs > 0) {
        const s = Math.sqrt(rhs);
        kindLabel = '双曲线（左右两支）';
        eqLatex = `\\frac{${uSym}^2}{${fmtDenom(du * du * rhs)}}-\\frac{z^2}{${fmtDenom(c * c * rhs)}}=1`;
        polylines2D = sampleHyperbola(du * s, c * s, false, clipLimit);
      } else {
        const s = Math.sqrt(-rhs);
        kindLabel = '双曲线（上下两支）';
        eqLatex = `\\frac{z^2}{${fmtDenom(c * c * -rhs)}}-\\frac{${uSym}^2}{${fmtDenom(du * du * -rhs)}}=1`;
        polylines2D = sampleHyperbola(du * s, c * s, true, clipLimit);
      }
    }
    return wrap(polylines2D);
  }

  if (type === 'hyperboloid2') {
    if (axis === 'z') {
      const rhs = (v0 * v0) / (c * c) - 1;
      if (rhs < -1e-4) {
        kindLabel = '无实交线（双叶间隙内）';
        eqLatex = `\\frac{x^2}{${fmtDenom(a * a)}}+\\frac{y^2}{${fmtDenom(b * b)}}=${formatExactLatex(rhs, 2)}<0`;
      } else if (Math.abs(rhs) <= 1e-4) {
        kindLabel = '退化单点（双叶顶点）';
        eqLatex = `x=0,\\ y=0`;
        polylines2D = [[{ x: 0, y: 0 }]];
      } else {
        const s = Math.sqrt(rhs);
        kindLabel = Math.abs(a - b) < 1e-3 ? '圆' : '椭圆';
        eqLatex = `\\frac{x^2}{${fmtDenom(a * a * rhs)}}+\\frac{y^2}{${fmtDenom(b * b * rhs)}}=1`;
        polylines2D = [sampleEllipse(a * s, b * s)];
      }
    } else {
      const [du, dw] = axis === 'x' ? [b, a] : [a, b];
      const rhs = 1 + (v0 * v0) / (dw * dw);
      const s = Math.sqrt(rhs);
      kindLabel = '双曲线（上下两叶）';
      eqLatex = `\\frac{z^2}{${fmtDenom(c * c * rhs)}}-\\frac{${uSym}^2}{${fmtDenom(du * du * rhs)}}=1`;
      polylines2D = sampleHyperbola(du * s, c * s, true, clipLimit);
    }
    return wrap(polylines2D);
  }

  if (type === 'elliptic_paraboloid') {
    if (axis === 'z') {
      if (v0 < -1e-4) {
        kindLabel = '无实交线（低于顶点）';
        eqLatex = `\\frac{x^2}{${fmtDenom(a * a)}}+\\frac{y^2}{${fmtDenom(b * b)}}=${formatExactLatex(v0, 2)}<0`;
      } else if (Math.abs(v0) <= 1e-4) {
        kindLabel = '退化单点（顶点）';
        eqLatex = `x=0,\\ y=0`;
        polylines2D = [[{ x: 0, y: 0 }]];
      } else {
        const s = Math.sqrt(v0);
        kindLabel = Math.abs(a - b) < 1e-3 ? '圆' : '椭圆';
        eqLatex = `\\frac{x^2}{${fmtDenom(a * a * v0)}}+\\frac{y^2}{${fmtDenom(b * b * v0)}}=1`;
        polylines2D = [sampleEllipse(a * s, b * s)];
      }
    } else {
      const [du, dw] = axis === 'x' ? [b, a] : [a, b];
      const shift = (v0 * v0) / (dw * dw);
      kindLabel = '开口向上抛物线';
      eqLatex = `z=\\frac{${uSym}^2}{${fmtDenom(du * du)}}${formatSignedOffset(shift)}`;
      const line = sampleParabola(1 / (du * du), shift, clipLimit);
      polylines2D = line.length >= 2 ? [line] : [];
    }
    return wrap(polylines2D);
  }

  if (type === 'hyperbolic_paraboloid') {
    if (axis === 'z') {
      if (Math.abs(v0) <= 1e-3) {
        kindLabel = '相交直线（鞍点十字）';
        eqLatex = `y=\\pm\\frac{${formatExactLatex(b, 2)}}{${formatExactLatex(a, 2)}}x`;
        const m = b / a;
        polylines2D = [
          [{ x: -clipLimit, y: -m * clipLimit }, { x: clipLimit, y: m * clipLimit }],
          [{ x: -clipLimit, y: m * clipLimit }, { x: clipLimit, y: -m * clipLimit }],
        ];
      } else if (v0 > 0) {
        const s = Math.sqrt(v0);
        kindLabel = '双曲线（沿 X 开口）';
        eqLatex = `\\frac{x^2}{${fmtDenom(a * a * v0)}}-\\frac{y^2}{${fmtDenom(b * b * v0)}}=1`;
        polylines2D = sampleHyperbola(a * s, b * s, false, clipLimit);
      } else {
        const s = Math.sqrt(-v0);
        kindLabel = '双曲线（沿 Y 开口）';
        eqLatex = `\\frac{y^2}{${fmtDenom(b * b * -v0)}}-\\frac{x^2}{${fmtDenom(a * a * -v0)}}=1`;
        polylines2D = sampleHyperbola(a * s, b * s, true, clipLimit);
      }
    } else if (axis === 'x') {
      const shift = (v0 * v0) / (a * a);
      kindLabel = '开口向下抛物线';
      eqLatex = `z=-\\frac{y^2}{${fmtDenom(b * b)}}${formatSignedOffset(shift)}`;
      const line = sampleParabola(-1 / (b * b), shift, clipLimit);
      polylines2D = line.length >= 2 ? [line] : [];
    } else {
      const shift = -(v0 * v0) / (b * b);
      kindLabel = '开口向上抛物线';
      eqLatex = `z=\\frac{x^2}{${fmtDenom(a * a)}}${formatSignedOffset(shift)}`;
      const line = sampleParabola(1 / (a * a), shift, clipLimit);
      polylines2D = line.length >= 2 ? [line] : [];
    }
    return wrap(polylines2D);
  }

  // elliptic_cone: x^2/a^2 + y^2/b^2 = z^2/c^2
  if (axis === 'z') {
    if (Math.abs(v0) <= 1e-3) {
      kindLabel = '退化单点（锥顶）';
      eqLatex = `x=0,\\ y=0`;
      polylines2D = [[{ x: 0, y: 0 }]];
    } else {
      const s = Math.abs(v0) / c;
      kindLabel = Math.abs(a - b) < 1e-3 ? '圆' : '椭圆';
      eqLatex = `\\frac{x^2}{${fmtDenom(a * a * s * s)}}+\\frac{y^2}{${fmtDenom(b * b * s * s)}}=1`;
      polylines2D = [sampleEllipse(a * s, b * s)];
    }
  } else {
    const [du, dw] = axis === 'x' ? [b, a] : [a, b];
    if (Math.abs(v0) <= 1e-3) {
      kindLabel = '相交直线（过锥顶母线）';
      const m = c / du;
      eqLatex = `z=\\pm\\frac{${formatExactLatex(c, 2)}}{${formatExactLatex(du, 2)}}${uSym}`;
      polylines2D = [
        [{ x: -clipLimit, y: -m * clipLimit }, { x: clipLimit, y: m * clipLimit }],
        [{ x: -clipLimit, y: m * clipLimit }, { x: clipLimit, y: -m * clipLimit }],
      ];
    } else {
      const s = Math.abs(v0) / dw;
      kindLabel = '双曲线（上下两支）';
      eqLatex = `\\frac{z^2}{${fmtDenom(c * c * s * s)}}-\\frac{${uSym}^2}{${fmtDenom(du * du * s * s)}}=1`;
      polylines2D = sampleHyperbola(du * s, c * s, true, clipLimit);
    }
  }
  return wrap(polylines2D);
}

// =========================================================================
// Vector Algebra Utilities (Pure TS)
// =========================================================================

export function vAdd(a: Vec3Math, b: Vec3Math): Vec3Math {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
export function vSub(a: Vec3Math, b: Vec3Math): Vec3Math {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
export function vScale(a: Vec3Math, s: number): Vec3Math {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}
export function vDot(a: Vec3Math, b: Vec3Math): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
export function vCross(a: Vec3Math, b: Vec3Math): Vec3Math {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
export function vLen(a: Vec3Math): number {
  return Math.hypot(a.x, a.y, a.z);
}
export function vNorm(a: Vec3Math): Vec3Math {
  const l = vLen(a);
  return l < 1e-9 ? { x: 0, y: 0, z: 0 } : { x: a.x / l, y: a.y / l, z: a.z / l };
}

// =========================================================================
// Line-Plane Angle, Dihedral Angle & Skew Lines Common Perpendicular
// =========================================================================

export interface LinePlaneAngleResult {
  angleRad: number;
  lineUnit: Vec3Math;
  normalUnit: Vec3Math;
  projUnit: Vec3Math;
  /** Foot of perpendicular from tip of lineUnit onto the plane through origin. */
  foot: Vec3Math;
  isDegenerate: boolean;
}

export function computeLinePlaneAngle(dir: Vec3Math, normal: Vec3Math): LinePlaneAngleResult {
  const d = vNorm(dir);
  const n = vNorm(normal);
  if (vLen(d) < 1e-6 || vLen(n) < 1e-6) {
    return {
      angleRad: 0,
      lineUnit: { x: 1, y: 0, z: 0 },
      normalUnit: { x: 0, y: 0, z: 1 },
      projUnit: { x: 1, y: 0, z: 0 },
      foot: { x: 1, y: 0, z: 0 },
      isDegenerate: true,
    };
  }
  const dn = vDot(d, n);
  // Orient d into positive-normal half-space so acute angle reads cleanly above the plane
  const orientedD = dn < 0 ? vScale(d, -1) : d;
  const sinTheta = Math.min(1, Math.max(0, Math.abs(dn)));
  const angleRad = normalizeZero(Math.asin(sinTheta));
  const foot = vSub(orientedD, vScale(n, vDot(orientedD, n)));
  const projLen = vLen(foot);
  return {
    angleRad,
    lineUnit: orientedD,
    normalUnit: n,
    projUnit: projLen > 1e-6 ? vScale(foot, 1 / projLen) : { x: 0, y: 0, z: 0 },
    foot,
    isDegenerate: false,
  };
}

export interface DihedralAngleResult {
  angleRad: number;
  edgeDir: Vec3Math;
  n1Unit: Vec3Math;
  n2Unit: Vec3Math;
  ray1: Vec3Math;
  ray2: Vec3Math;
  isParallel: boolean;
}

export function computeDihedralAngle(n1Raw: Vec3Math, n2Raw: Vec3Math): DihedralAngleResult {
  const n1 = vNorm(n1Raw);
  const n2 = vNorm(n2Raw);
  const edgeRaw = vCross(n1, n2);
  const edgeLen = vLen(edgeRaw);
  if (edgeLen < 1e-6) {
    return {
      angleRad: 0,
      edgeDir: { x: 1, y: 0, z: 0 },
      n1Unit: n1,
      n2Unit: n2,
      ray1: { x: 0, y: 1, z: 0 },
      ray2: { x: 0, y: 1, z: 0 },
      isParallel: true,
    };
  }
  const edgeDir = vScale(edgeRaw, 1 / edgeLen);
  const dot = Math.max(-1, Math.min(1, vDot(n1, n2)));
  const n2Pos = dot < 0 ? vScale(n2, -1) : n2;
  const angleRad = normalizeZero(Math.acos(Math.abs(dot)));
  const ray1 = vNorm(vCross(edgeDir, n1));
  let ray2 = vNorm(vCross(edgeDir, n2Pos));
  if (vDot(ray1, ray2) < 0) ray2 = vScale(ray2, -1);
  return { angleRad, edgeDir, n1Unit: n1, n2Unit: n2Pos, ray1, ray2, isParallel: false };
}

export interface SkewLinesResult {
  kind: 'skew' | 'intersecting' | 'parallel';
  distance: number;
  q1: Vec3Math;
  q2: Vec3Math;
  perpUnit: Vec3Math;
  orthoResidual1: number;
  orthoResidual2: number;
}

export function computeSkewLinesPerpendicular(
  p1: Vec3Math,
  d1Raw: Vec3Math,
  p2: Vec3Math,
  d2Raw: Vec3Math,
): SkewLinesResult {
  const d1 = vNorm(d1Raw);
  const d2 = vNorm(d2Raw);
  const n = vCross(d1, d2);
  const nLen = vLen(n);
  const w0 = vSub(p1, p2);

  if (nLen < 1e-6) {
    const proj = vSub(w0, vScale(d1, vDot(w0, d1)));
    const dist = normalizeZero(vLen(proj));
    return {
      kind: 'parallel',
      distance: dist,
      q1: p1,
      q2: vAdd(p2, vScale(d2, vDot(vSub(p1, p2), d2))),
      perpUnit: dist > 1e-6 ? vNorm(proj) : { x: 0, y: 0, z: 1 },
      orthoResidual1: 0,
      orthoResidual2: 0,
    };
  }

  // Solve (w0 + t1*d1 - t2*d2) · d1 = 0 and · d2 = 0
  const a = vDot(d1, d1);
  const b = vDot(d1, d2);
  const c = vDot(d2, d2);
  const d = vDot(d1, w0);
  const e = vDot(d2, w0);
  const denom = a * c - b * b;
  const t1 = (b * e - c * d) / denom;
  const t2 = (a * e - b * d) / denom;
  const q1 = vAdd(p1, vScale(d1, t1));
  const q2 = vAdd(p2, vScale(d2, t2));
  const diff = vSub(q2, q1);
  const distance = normalizeZero(vLen(diff));
  const perpUnit = distance > 1e-6 ? vNorm(diff) : vNorm(n);

  return {
    kind: distance < 1e-4 ? 'intersecting' : 'skew',
    distance,
    q1,
    q2,
    perpUnit,
    orthoResidual1: normalizeZero(Math.abs(vDot(diff, d1))),
    orthoResidual2: normalizeZero(Math.abs(vDot(diff, d2))),
  };
}

export interface VectorOps3DResult {
  dot: number;
  angleRad: number;
  projAB: Vec3Math;
  crossAB: Vec3Math;
  parallelogramArea: number;
  tripleProduct: number;
  parallelepipedVolume: number;
  isCoplanar: boolean;
  isDegenerateAB: boolean;
}

export function computeVectorOps3D(a: Vec3Math, b: Vec3Math, c: Vec3Math): VectorOps3DResult {
  const lenA = vLen(a);
  const lenB = vLen(b);
  const dot = normalizeZero(vDot(a, b));
  const crossAB = vCross(a, b);
  const area = normalizeZero(vLen(crossAB));
  const triple = normalizeZero(vDot(crossAB, c));
  const vol = normalizeZero(Math.abs(triple));
  const isDegenerateAB = lenA < 1e-6 || lenB < 1e-6;
  const cosT = isDegenerateAB ? 1 : Math.max(-1, Math.min(1, dot / (lenA * lenB)));
  const angleRad = normalizeZero(Math.acos(cosT));
  const projScale = lenB < 1e-6 ? 0 : dot / (lenB * lenB);
  const projAB = vScale(b, projScale);

  return {
    dot,
    angleRad,
    projAB,
    crossAB: { x: normalizeZero(crossAB.x), y: normalizeZero(crossAB.y), z: normalizeZero(crossAB.z) },
    parallelogramArea: area,
    tripleProduct: triple,
    parallelepipedVolume: vol,
    isCoplanar: Math.abs(triple) < 1e-5,
    isDegenerateAB,
  };
}
