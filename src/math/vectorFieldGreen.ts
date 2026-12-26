/**
 * Pure TypeScript kernel for 2D Vector Fields, Line Integrals (Type I & Type II),
 * and Green's Theorem with general singularity / non-simply-connected detection.
 */

export interface Vec2Pt {
  x: number;
  y: number;
}

export interface VectorFieldPreset {
  id: string;
  label: string;
  exprP: string;
  exprQ: string;
  isConservative: boolean;
  hasOriginSingularity?: boolean;
  hint: string;
}

export const VECTOR_FIELD_PRESETS: readonly VectorFieldPreset[] = [
  {
    id: 'conservative_grad',
    label: '保守梯度场',
    exprP: 'x',
    exprQ: 'y',
    isConservative: true,
    hint: '旋度恒为 0，任意同起终点路径的第二类做功积分严格相等',
  },
  {
    id: 'vortex',
    label: '旋转涡旋场',
    exprP: '-y',
    exprQ: 'x',
    isConservative: false,
    hint: '常旋度 ∂Q/∂x − ∂P/∂y = 2，做功与路径所围面积紧密相关',
  },
  {
    id: 'saddle_potential',
    label: '双曲势场',
    exprP: 'y',
    exprQ: 'x',
    isConservative: true,
    hint: '势函数 φ(x, y) = xy，保守场路径无关',
  },
  {
    id: 'mixed_noncons',
    label: '混合非保守场',
    exprP: 'y^2',
    exprQ: '2*x*y + x',
    isConservative: false,
    hint: '旋度 ∂Q/∂x − ∂P/∂y = 1，沿不同路径做功不同',
  },
  {
    id: 'origin_vortex_sing',
    label: '原点奇点环流场',
    exprP: '-y / (x^2 + y^2)',
    exprQ: 'x / (x^2 + y^2)',
    isConservative: false,
    hasOriginSingularity: true,
    hint: '经典反例：非奇点处旋度恒为 0，但绕原点正向环流恒等于 2π',
  },
];

export type Scalar2DFn = (x: number, y: number) => number;

/** Normalizes floating-point noise near zero to exact +0 so "-0.0000" never appears. */
export function normalizeNearZero(v: number, eps = 1e-9): number {
  if (!Number.isFinite(v)) return v;
  return Math.abs(v) < eps ? 0 : v;
}

/** Formats a finite number with fixed decimals while eliminating "-0.000" / "-0.0000". */
export function formatCleanFixed(v: number, decimals = 4, eps = 1e-9): string {
  if (!Number.isFinite(v)) return '—';
  const threshold = Math.max(eps, 0.5 * 10 ** -decimals);
  return (Math.abs(v) < threshold ? 0 : v).toFixed(decimals);
}

export interface FieldArrow {
  x: number;
  y: number;
  ux: number;
  uy: number;
  magnitude: number;
  /** Smoothly capped arrow length in world units. */
  length: number;
  /** Normalized intensity in [0, 1] for heatmap coloring. */
  intensity: number;
}

/**
 * Samples vector field arrows with smooth length capping and singularity avoidance
 * so extreme values near poles never emit screen-filling fly-arrows.
 */
export function sampleVectorFieldArrows(
  P: Scalar2DFn,
  Q: Scalar2DFn,
  bounds: { xMin: number; xMax: number; yMin: number; yMax: number },
  cols = 15,
  rows = 11,
  excludeOriginRadius = 0,
): FieldArrow[] {
  const out: FieldArrow[] = [];
  const stepX = (bounds.xMax - bounds.xMin) / Math.max(1, cols);
  const stepY = (bounds.yMax - bounds.yMin) / Math.max(1, rows);
  const maxLen = Math.min(stepX, stepY) * 0.72;
  const minLen = maxLen * 0.24;

  for (let i = 0; i <= cols; i++) {
    const x = bounds.xMin + i * stepX;
    for (let j = 0; j <= rows; j++) {
      const y = bounds.yMin + j * stepY;
      if (excludeOriginRadius > 0 && Math.hypot(x, y) < excludeOriginRadius) continue;
      const px = P(x, y);
      const qy = Q(x, y);
      if (!Number.isFinite(px) || !Number.isFinite(qy)) continue;
      const mag = Math.hypot(px, qy);
      if (!Number.isFinite(mag) || mag > 1e4) continue;
      if (mag < 1e-6) continue;

      const intensity = Math.tanh(mag / 2.6);
      const length = minLen + (maxLen - minLen) * intensity;
      out.push({
        x,
        y,
        ux: px / mag,
        uy: qy / mag,
        magnitude: mag,
        length,
        intensity,
      });
    }
  }
  return out;
}

export function numericalCurl(P: Scalar2DFn, Q: Scalar2DFn, x: number, y: number, h = 1e-4): number {
  const qR = Q(x + h, y);
  const qL = Q(x - h, y);
  const pU = P(x, y + h);
  const pD = P(x, y - h);
  if (!Number.isFinite(qR) || !Number.isFinite(qL) || !Number.isFinite(pU) || !Number.isFinite(pD)) {
    return Number.NaN;
  }
  const dQdx = (qR - qL) / (2 * h);
  const dPdy = (pU - pD) / (2 * h);
  return dQdx - dPdy;
}

// =========================================================================
// Quadratic Bézier Paths & Two Types of Line Integrals
// =========================================================================

export function evalBezier(A: Vec2Pt, M: Vec2Pt, B: Vec2Pt, t: number): Vec2Pt {
  const s = 1 - t;
  return {
    x: s * s * A.x + 2 * s * t * M.x + t * t * B.x,
    y: s * s * A.y + 2 * s * t * M.y + t * t * B.y,
  };
}

export function evalBezierDeriv(A: Vec2Pt, M: Vec2Pt, B: Vec2Pt, t: number): Vec2Pt {
  const s = 1 - t;
  return {
    x: 2 * s * (M.x - A.x) + 2 * t * (B.x - M.x),
    y: 2 * s * (M.y - A.y) + 2 * t * (B.y - M.y),
  };
}

export interface PathIntegralResult {
  /** Type I (scalar arc-length integral): ∫_C ||F|| ds */
  type1ArcLength: number;
  /** Type II (work / circulation integral): ∫_C P dx + Q dy */
  type2Work: number;
  /** Geometric length of the curve. */
  arcLength: number;
  /** False if path passes through a singularity / undefined point. */
  valid: boolean;
}

export function computeBezierPathIntegrals(
  P: Scalar2DFn,
  Q: Scalar2DFn,
  A: Vec2Pt,
  M: Vec2Pt,
  B: Vec2Pt,
  segments = 200,
): PathIntegralResult {
  const n = segments % 2 === 0 ? segments : segments + 1;
  const h = 1 / n;
  let sumType1 = 0;
  let sumType2 = 0;
  let sumLen = 0;

  for (let i = 0; i <= n; i++) {
    const t = i * h;
    const pt = evalBezier(A, M, B, t);
    const d = evalBezierDeriv(A, M, B, t);
    const px = P(pt.x, pt.y);
    const qy = Q(pt.x, pt.y);
    const speed = Math.hypot(d.x, d.y);
    if (!Number.isFinite(px) || !Number.isFinite(qy) || Math.hypot(px, qy) > 1e4) {
      return { type1ArcLength: Number.NaN, type2Work: Number.NaN, arcLength: Number.NaN, valid: false };
    }
    const w = i === 0 || i === n ? 1 : i % 2 === 1 ? 4 : 2;
    sumType1 += w * Math.hypot(px, qy) * speed;
    sumType2 += w * (px * d.x + qy * d.y);
    sumLen += w * speed;
  }

  return {
    type1ArcLength: normalizeNearZero((sumType1 * h) / 3),
    type2Work: normalizeNearZero((sumType2 * h) / 3),
    arcLength: normalizeNearZero((sumLen * h) / 3),
    valid: true,
  };
}

// =========================================================================
// Green's Theorem on Rectangular Domain D = [x1, x2] × [y1, y2]
// =========================================================================

export interface GreenRect {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

export interface GreenCell {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  cx: number;
  cy: number;
  curl: number;
  cellCirculation: number;
  isSingular: boolean;
}

export interface GreenResult {
  rect: GreenRect;
  cells: GreenCell[];
  /** Outer CCW boundary circulation ∮_{∂D} P dx + Q dy */
  lhsBoundary: number;
  /** Area integral of curl ∬_D (∂Q/∂x - ∂P/∂y) dA */
  rhsAreaCurl: number;
  absDiff: number;
  hasSingularityInside: boolean;
  singularityAtOrigin: boolean;
  singularityReason: string | null;
  /** Non-null when boundary circulation matches exact integer multiple of π (e.g. 2\pi). */
  exactLhsPiLatex: string | null;
}

function integrateSegmentWork(
  P: Scalar2DFn,
  Q: Scalar2DFn,
  a: Vec2Pt,
  b: Vec2Pt,
  panels = 120,
): number {
  const n = panels % 2 === 0 ? panels : panels + 1;
  const h = 1 / n;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let sum = 0;

  for (let i = 0; i <= n; i++) {
    const t = i * h;
    const x = a.x + t * dx;
    const y = a.y + t * dy;
    const px = P(x, y);
    const qy = Q(x, y);
    if (!Number.isFinite(px) || !Number.isFinite(qy) || Math.hypot(px, qy) > 1e5) {
      return Number.NaN;
    }
    const w = i === 0 || i === n ? 1 : i % 2 === 1 ? 4 : 2;
    sum += w * (px * dx + qy * dy);
  }
  return (sum * h) / 3;
}

const GL4_NODES = [-0.8611363115940526, -0.3399810435848563, 0.3399810435848563, 0.8611363115940526];
const GL4_WEIGHTS = [0.3478548451374538, 0.6521451548625461, 0.6521451548625461, 0.3478548451374538];

function matchExactPiMultiple(val: number): string | null {
  if (!Number.isFinite(val)) return null;
  if (Math.abs(val) < 1e-4) return '0';
  for (const k of [-4, -2, -1, 1, 2, 4]) {
    if (Math.abs(val - k * Math.PI) < 2e-3) {
      if (k === 1) return '\\pi';
      if (k === -1) return '-\\pi';
      return `${k}\\pi`;
    }
  }
  return null;
}

export function computeGreenTheorem(
  P: Scalar2DFn,
  Q: Scalar2DFn,
  rawRect: GreenRect,
  gridN: number,
): GreenResult {
  const x1 = Math.min(rawRect.x1, rawRect.x2);
  const x2 = Math.max(rawRect.x1, rawRect.x2);
  const y1 = Math.min(rawRect.y1, rawRect.y2);
  const y2 = Math.max(rawRect.y1, rawRect.y2);
  const n = Math.max(1, Math.min(10, Math.round(gridN)));
  const dx = (x2 - x1) / n;
  const dy = (y2 - y1) / n;

  // General singularity probe across interior D (catches poles, origin vortex, |x| cusps, etc.)
  const originInside = x1 < -1e-4 && x2 > 1e-4 && y1 < -1e-4 && y2 > 1e-4;
  let singularityAtOrigin = false;
  let hasSingularityInside = false;

  if (originInside) {
    const p0 = P(0, 0);
    const q0 = Q(0, 0);
    const c0 = numericalCurl(P, Q, 0, 0, 1e-4);
    if (
      !Number.isFinite(p0) ||
      !Number.isFinite(q0) ||
      Math.hypot(p0, q0) > 1e4 ||
      !Number.isFinite(c0) ||
      Math.abs(c0) > 1e5
    ) {
      singularityAtOrigin = true;
      hasSingularityInside = true;
    }
  }

  // Dense interior scan for arbitrary custom field singularities
  const scanN = 18;
  for (let i = 1; i < scanN && !hasSingularityInside; i++) {
    const sx = x1 + ((x2 - x1) * i) / scanN;
    for (let j = 1; j < scanN; j++) {
      const sy = y1 + ((y2 - y1) * j) / scanN;
      const pv = P(sx, sy);
      const qv = Q(sx, sy);
      if (!Number.isFinite(pv) || !Number.isFinite(qv) || Math.hypot(pv, qv) > 1e4) {
        hasSingularityInside = true;
        break;
      }
      const cv = numericalCurl(P, Q, sx, sy, 1e-4);
      if (!Number.isFinite(cv) || Math.abs(cv) > 1e5) {
        hasSingularityInside = true;
        break;
      }
    }
  }

  // Compute outer CCW boundary circulation: bottom -> right -> top -> left
  const wBottom = integrateSegmentWork(P, Q, { x: x1, y: y1 }, { x: x2, y: y1 }, 120);
  const wRight = integrateSegmentWork(P, Q, { x: x2, y: y1 }, { x: x2, y: y2 }, 120);
  const wTop = integrateSegmentWork(P, Q, { x: x2, y: y2 }, { x: x1, y: y2 }, 120);
  const wLeft = integrateSegmentWork(P, Q, { x: x1, y: y2 }, { x: x1, y: y1 }, 120);
  const lhsBoundary = normalizeNearZero(wBottom + wRight + wTop + wLeft);

  // Compute cells & 2D Gauss-Legendre double integral of curl
  const cells: GreenCell[] = [];
  let rhsAreaCurl = 0;

  for (let i = 0; i < n; i++) {
    const cx1 = x1 + i * dx;
    const cx2 = cx1 + dx;
    for (let j = 0; j < n; j++) {
      const cy1 = y1 + j * dy;
      const cy2 = cy1 + dy;
      const cx = 0.5 * (cx1 + cx2);
      const cy = 0.5 * (cy1 + cy2);
      const cellHasOrigin = cx1 <= 0 && cx2 >= 0 && cy1 <= 0 && cy2 >= 0 && singularityAtOrigin;
      const cCurl = cellHasOrigin ? Number.NaN : numericalCurl(P, Q, cx, cy, 1e-4);
      const isSingular =
        cellHasOrigin || !Number.isFinite(cCurl) || Math.abs(cCurl) > 1e5;

      if (isSingular) {
        hasSingularityInside = true;
      }

      // Compute exact cell boundary circulation via short Simpson (robust even near poles)
      const cellCirc = isSingular
        ? Number.NaN
        : integrateSegmentWork(P, Q, { x: cx1, y: cy1 }, { x: cx2, y: cy1 }, 8) +
          integrateSegmentWork(P, Q, { x: cx2, y: cy1 }, { x: cx2, y: cy2 }, 8) +
          integrateSegmentWork(P, Q, { x: cx2, y: cy2 }, { x: cx1, y: cy2 }, 8) +
          integrateSegmentWork(P, Q, { x: cx1, y: cy2 }, { x: cx1, y: cy1 }, 8);

      // 4×4 Gauss-Legendre curl area integral over non-singular cell
      let cellIntegral = 0;
      if (!isSingular) {
        const hx = 0.5 * dx;
        const hy = 0.5 * dy;
        for (let gi = 0; gi < 4; gi++) {
          const gx = cx + hx * GL4_NODES[gi];
          for (let gj = 0; gj < 4; gj++) {
            const gy = cy + hy * GL4_NODES[gj];
            const cv = numericalCurl(P, Q, gx, gy, 1e-4);
            if (!Number.isFinite(cv) || Math.abs(cv) > 1e5) {
              hasSingularityInside = true;
            } else {
              cellIntegral += GL4_WEIGHTS[gi] * GL4_WEIGHTS[gj] * cv;
            }
          }
        }
        cellIntegral *= hx * hy;
        rhsAreaCurl += cellIntegral;
      }

      cells.push({
        x1: cx1,
        x2: cx2,
        y1: cy1,
        y2: cy2,
        cx,
        cy,
        curl: isSingular ? 0 : normalizeNearZero(cCurl),
        cellCirculation: Number.isFinite(cellCirc) ? normalizeNearZero(cellCirc) : 0,
        isSingular,
      });
    }
  }

  rhsAreaCurl = normalizeNearZero(rhsAreaCurl);
  const exactLhsPiLatex = matchExactPiMultiple(lhsBoundary);
  const absDiff =
    Number.isFinite(lhsBoundary) && Number.isFinite(rhsAreaCurl)
      ? normalizeNearZero(Math.abs(lhsBoundary - rhsAreaCurl))
      : Number.NaN;

  const singularityReason = hasSingularityInside
    ? singularityAtOrigin
      ? `非单连通导致格林公式失效：外边界环流 = ${exactLhsPiLatex === '2\\pi' ? '2π' : exactLhsPiLatex === '-2\\pi' ? '-2π' : Number.isFinite(lhsBoundary) ? lhsBoundary.toFixed(3) : '发散'}，而区域内非奇点旋度恒为 0`
      : '区域内存在奇点或不可微点，格林公式不适用'
    : null;

  return {
    rect: { x1, x2, y1, y2 },
    cells,
    lhsBoundary,
    rhsAreaCurl,
    absDiff,
    hasSingularityInside,
    singularityAtOrigin,
    singularityReason,
    exactLhsPiLatex,
  };
}
