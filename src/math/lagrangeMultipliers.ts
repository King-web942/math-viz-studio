/**
 * Pure TypeScript kernel for Constrained Extrema & Lagrange Multipliers:
 * - Generic 2D Marching Squares zero-level extractor with strict branch stitching (no cross-branch fly-lines).
 * - Automatic Lagrange solver locating all stationary/extrema points along g(x,y) = 0
 *   with Newton pull-back onto g = 0 and constant-objective guard (∇f × ∇g ≡ 0).
 * - Objective contour extractor for synced 2D view.
 */
import { normalizeZero } from '../engines/scene3d/mathZUp';

export interface Vec2 {
  x: number;
  y: number;
}

export interface LagrangePreset {
  id: string;
  label: string;
  exprF: string;
  exprG: string;
  domainHalf: number;
  hint: string;
}

export const LAGRANGE_PRESETS: readonly LagrangePreset[] = [
  {
    id: 'circle_linear',
    label: '圆上线性函数',
    exprF: '0.5*x + y',
    exprG: 'x^2 + y^2 - 4',
    domainHalf: 2.8,
    hint: '约束为圆 x²+y²=4，极值点在梯度与法向量同向/反向处',
  },
  {
    id: 'ellipse_xy',
    label: '椭圆上 xy',
    exprF: 'x*y',
    exprG: 'x^2/4 + y^2 - 1',
    domainHalf: 2.6,
    hint: '四个象限对称分布 2 个极大值 (+1) 与 2 个极小值 (−1)',
  },
  {
    id: 'line_dist',
    label: '点到直线最近点',
    exprF: '0.25*(x^2 + y^2)',
    exprG: 'x + 2*y - 3',
    domainHalf: 3.0,
    hint: '极小值即原点到直线 x+2y=3 的垂足 (3/5, 6/5)',
  },
  {
    id: 'hyperbola_dist',
    label: '双曲线 xy=1 最近点',
    exprF: '0.25*(x^2 + y^2)',
    exprG: 'x*y - 1',
    domainHalf: 3.0,
    hint: '两支双曲线严格分枝渲染，最近点在 (±1, ±1)',
  },
  {
    id: 'constant_deg',
    label: '退化：约束上恒定',
    exprF: 'x^2 + y^2',
    exprG: 'x^2 + y^2 - 2.25',
    domainHalf: 2.6,
    hint: '目标函数在约束圆上恒为 2.25，处处满足 ∇f ∥ ∇g',
  },
];

export interface ConstraintBranch {
  points: Vec2[];
  closed: boolean;
}

/** Extracts zero-level segments of h(x,y) = 0 via Marching Squares, skipping NaN/Inf cells. */
function extractLevelSegments(
  h: (x: number, y: number) => number,
  domainHalf: number,
  gridN = 64,
  level = 0,
): Array<[Vec2, Vec2]> {
  const step = (domainHalf * 2) / gridN;
  const vals = new Float64Array((gridN + 1) * (gridN + 1));
  for (let j = 0; j <= gridN; j++) {
    const y = -domainHalf + j * step;
    for (let i = 0; i <= gridN; i++) {
      const x = -domainHalf + i * step;
      const v = h(x, y);
      if (!Number.isFinite(v) || Math.abs(v) >= 1e6) {
        vals[j * (gridN + 1) + i] = Number.NaN;
      } else {
        const diff = v - level;
        // Standard ε-perturbation avoids degenerate splits when level hits grid corners (e.g. xy=1 at (1,1))
        vals[j * (gridN + 1) + i] = Math.abs(diff) < 1e-10 ? 1e-10 : diff;
      }
    }
  }

  const interp = (ax: number, ay: number, av: number, bx: number, by: number, bv: number): Vec2 => {
    const denom = av - bv;
    if (Math.abs(denom) < 1e-12) return { x: 0.5 * (ax + bx), y: 0.5 * (ay + by) };
    const t = Math.max(0, Math.min(1, av / denom));
    return { x: ax + t * (bx - ax), y: ay + t * (by - ay) };
  };

  const segs: Array<[Vec2, Vec2]> = [];
  for (let j = 0; j < gridN; j++) {
    const y0 = -domainHalf + j * step;
    const y1 = y0 + step;
    for (let i = 0; i < gridN; i++) {
      const x0 = -domainHalf + i * step;
      const x1 = x0 + step;
      const vBL = vals[j * (gridN + 1) + i];
      const vBR = vals[j * (gridN + 1) + i + 1];
      const vTR = vals[(j + 1) * (gridN + 1) + i + 1];
      const vTL = vals[(j + 1) * (gridN + 1) + i];
      if (!Number.isFinite(vBL) || !Number.isFinite(vBR) || !Number.isFinite(vTR) || !Number.isFinite(vTL)) {
        continue;
      }

      const mask =
        (vBL >= 0 ? 1 : 0) |
        (vBR >= 0 ? 2 : 0) |
        (vTR >= 0 ? 4 : 0) |
        (vTL >= 0 ? 8 : 0);
      if (mask === 0 || mask === 15) continue;

      const eB = () => interp(x0, y0, vBL, x1, y0, vBR);
      const eR = () => interp(x1, y0, vBR, x1, y1, vTR);
      const eT = () => interp(x1, y1, vTR, x0, y1, vTL);
      const eL = () => interp(x0, y1, vTL, x0, y0, vBL);

      // Disambiguate saddle cases (5 and 10) using center value
      const centerSign = () => {
        const cv = h(0.5 * (x0 + x1), 0.5 * (y0 + y1));
        return Number.isFinite(cv) ? cv - level >= 0 : true;
      };

      switch (mask) {
        case 1:
        case 14:
          segs.push([eL(), eB()]);
          break;
        case 2:
        case 13:
          segs.push([eB(), eR()]);
          break;
        case 3:
        case 12:
          segs.push([eL(), eR()]);
          break;
        case 4:
        case 11:
          segs.push([eR(), eT()]);
          break;
        case 5:
          if (centerSign()) {
            segs.push([eL(), eT()], [eB(), eR()]);
          } else {
            segs.push([eL(), eB()], [eR(), eT()]);
          }
          break;
        case 6:
        case 9:
          segs.push([eB(), eT()]);
          break;
        case 7:
        case 8:
          segs.push([eL(), eT()]);
          break;
        case 10:
          if (centerSign()) {
            segs.push([eL(), eB()], [eR(), eT()]);
          } else {
            segs.push([eL(), eT()], [eB(), eR()]);
          }
          break;
      }
    }
  }
  return segs;
}

/** Stitches unordered Marching Squares segments strictly by topological proximity into separate branches. */
function stitchSegments(segs: Array<[Vec2, Vec2]>, snapTol: number): ConstraintBranch[] {
  const distSq = (a: Vec2, b: Vec2) => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
  // Drop degenerate zero-length segments produced when level passes exactly through a grid corner
  const cleanSegs = segs.filter((s) => distSq(s[0], s[1]) > 1e-10);
  const used = new Uint8Array(cleanSegs.length);
  const branches: ConstraintBranch[] = [];
  const tolSq = snapTol * snapTol;

  for (let start = 0; start < cleanSegs.length; start++) {
    if (used[start]) continue;
    used[start] = 1;
    const chain: Vec2[] = [cleanSegs[start][0], cleanSegs[start][1]];

    // Extend forward
    let extended = true;
    while (extended) {
      extended = false;
      const tail = chain[chain.length - 1];
      let bestIdx = -1;
      let bestFlip = false;
      let bestD = tolSq;
      for (let i = 0; i < cleanSegs.length; i++) {
        if (used[i]) continue;
        const d0 = distSq(tail, cleanSegs[i][0]);
        const d1 = distSq(tail, cleanSegs[i][1]);
        if (d0 < bestD) { bestD = d0; bestIdx = i; bestFlip = false; }
        if (d1 < bestD) { bestD = d1; bestIdx = i; bestFlip = true; }
      }
      if (bestIdx !== -1) {
        used[bestIdx] = 1;
        const nextPt = bestFlip ? cleanSegs[bestIdx][0] : cleanSegs[bestIdx][1];
        if (distSq(tail, nextPt) > 1e-10) chain.push(nextPt);
        extended = true;
      }
    }

    // Extend backward
    extended = true;
    while (extended) {
      extended = false;
      const head = chain[0];
      let bestIdx = -1;
      let bestFlip = false;
      let bestD = tolSq;
      for (let i = 0; i < cleanSegs.length; i++) {
        if (used[i]) continue;
        const d0 = distSq(head, cleanSegs[i][0]);
        const d1 = distSq(head, cleanSegs[i][1]);
        if (d0 < bestD) { bestD = d0; bestIdx = i; bestFlip = false; }
        if (d1 < bestD) { bestD = d1; bestIdx = i; bestFlip = true; }
      }
      if (bestIdx !== -1) {
        used[bestIdx] = 1;
        const prevPt = bestFlip ? cleanSegs[bestIdx][0] : cleanSegs[bestIdx][1];
        if (distSq(head, prevPt) > 1e-10) chain.unshift(prevPt);
        extended = true;
      }
    }

    if (chain.length < 3) continue;
    const closed = distSq(chain[0], chain[chain.length - 1]) < tolSq * 4;
    if (closed) chain[chain.length - 1] = { ...chain[0] };
    branches.push({ points: chain, closed });
  }
  return branches;
}

export function extractConstraintBranches(
  evalG: (x: number, y: number) => number,
  domainHalf: number,
  gridN = 64,
): ConstraintBranch[] {
  const step = (domainHalf * 2) / gridN;
  const segs = extractLevelSegments(evalG, domainHalf, gridN, 0);
  return stitchSegments(segs, Math.max(1e-3, step * 0.25));
}

export function extractContourLines(
  evalF: (x: number, y: number) => number,
  domainHalf: number,
  level: number,
  gridN = 40,
): Vec2[][] {
  const step = (domainHalf * 2) / gridN;
  const segs = extractLevelSegments(evalF, domainHalf, gridN, level);
  return stitchSegments(segs, Math.max(0.02, step * 0.7)).map((b) => b.points);
}

function grad2D(fn: (x: number, y: number) => number, x: number, y: number, h = 1e-4): Vec2 {
  const fx = (fn(x + h, y) - fn(x - h, y)) / (2 * h);
  const fy = (fn(x, y + h) - fn(x, y - h)) / (2 * h);
  return { x: fx, y: fy };
}

function newtonPullBackToG(
  evalG: (x: number, y: number) => number,
  p: Vec2,
  iters = 6,
): Vec2 {
  let x = p.x;
  let y = p.y;
  for (let i = 0; i < iters; i++) {
    const g = evalG(x, y);
    if (!Number.isFinite(g) || Math.abs(g) < 1e-10) break;
    const gr = grad2D(evalG, x, y, 1e-4);
    const n2 = gr.x * gr.x + gr.y * gr.y;
    if (!Number.isFinite(n2) || n2 < 1e-12) break;
    const step = Math.max(-0.25, Math.min(0.25, g / n2));
    x -= step * gr.x;
    y -= step * gr.y;
  }
  return { x, y };
}

export interface ConstrainedExtremaPoint {
  x: number;
  y: number;
  z: number;
  lambda: number;
  kind: 'local_max' | 'local_min' | 'stationary';
  gradF: Vec2;
  gradG: Vec2;
  branchIndex: number;
  pointFraction: number;
}

export interface LagrangeSolveResult {
  branches: ConstraintBranch[];
  extrema: ConstrainedExtremaPoint[];
  isConstantOnConstraint: boolean;
  notice: string | null;
}

export function solveLagrangeConstrained(
  evalF: (x: number, y: number) => number,
  evalG: (x: number, y: number) => number,
  domainHalf: number,
  gridN = 64,
): LagrangeSolveResult {
  const branches = extractConstraintBranches(evalG, domainHalf, gridN);
  if (branches.length === 0) {
    return {
      branches: [],
      extrema: [],
      isConstantOnConstraint: false,
      notice: '当前视口内未检测到有效的约束曲线 g(x, y) = 0',
    };
  }

  let globalMinF = Infinity;
  let globalMaxF = -Infinity;
  let maxSinAngle = 0;
  const rawPts: ConstrainedExtremaPoint[] = [];

  for (let bi = 0; bi < branches.length; bi++) {
    const pts = branches[bi].points;
    const n = pts.length;
    const crossVals: number[] = new Array(n);

    for (let i = 0; i < n; i++) {
      const p = newtonPullBackToG(evalG, pts[i], 3);
      const fv = evalF(p.x, p.y);
      if (Number.isFinite(fv)) {
        if (fv < globalMinF) globalMinF = fv;
        if (fv > globalMaxF) globalMaxF = fv;
      }
      const gf = grad2D(evalF, p.x, p.y);
      const gg = grad2D(evalG, p.x, p.y);
      const cr = gf.x * gg.y - gf.y * gg.x;
      crossVals[i] = cr;
      const denom = Math.hypot(gf.x, gf.y) * Math.hypot(gg.x, gg.y);
      if (denom > 1e-6) {
        maxSinAngle = Math.max(maxSinAngle, Math.abs(cr) / denom);
      }
    }

    const pushCandidate = (pInit: Vec2, idxFrac: number) => {
      const p = newtonPullBackToG(evalG, pInit, 6);
      const z = evalF(p.x, p.y);
      const gCheck = evalG(p.x, p.y);
      if (!Number.isFinite(z) || !Number.isFinite(gCheck) || Math.abs(gCheck) > 0.05) return;
      if (Math.abs(p.x) > domainHalf || Math.abs(p.y) > domainHalf) return;
      if (rawPts.some((e) => Math.hypot(e.x - p.x, e.y - p.y) < 0.14)) return;

      const gf = grad2D(evalF, p.x, p.y);
      const gg = grad2D(evalG, p.x, p.y);
      const gg2 = gg.x * gg.x + gg.y * gg.y;
      const lambda = gg2 > 1e-9 ? normalizeZero((gf.x * gg.x + gf.y * gg.y) / gg2) : 0;

      // Classify local max / min by comparing neighbor f values along the same branch
      const idx = Math.min(n - 1, Math.max(0, Math.round(idxFrac * (n - 1))));
      const prevIdx = branches[bi].closed ? (idx - 3 + n) % n : Math.max(0, idx - 3);
      const nextIdx = branches[bi].closed ? (idx + 3) % n : Math.min(n - 1, idx + 3);
      const fL = evalF(pts[prevIdx].x, pts[prevIdx].y);
      const fR = evalF(pts[nextIdx].x, pts[nextIdx].y);
      let kind: ConstrainedExtremaPoint['kind'] = 'stationary';
      if (Number.isFinite(fL) && Number.isFinite(fR)) {
        if (z > fL + 1e-5 && z > fR + 1e-5) kind = 'local_max';
        else if (z < fL - 1e-5 && z < fR - 1e-5) kind = 'local_min';
      }

      rawPts.push({
        x: normalizeZero(p.x),
        y: normalizeZero(p.y),
        z: normalizeZero(z),
        lambda,
        kind,
        gradF: { x: normalizeZero(gf.x), y: normalizeZero(gf.y) },
        gradG: { x: normalizeZero(gg.x), y: normalizeZero(gg.y) },
        branchIndex: bi,
        pointFraction: idxFrac,
      });
    };

    for (let i = 0; i < n - 1; i++) {
      const c0 = crossVals[i];
      const c1 = crossVals[i + 1];
      if (!Number.isFinite(c0) || !Number.isFinite(c1)) continue;
      if (c0 * c1 < 0) {
        // Bisect along segment [pts[i], pts[i+1]] pulled back onto g = 0
        let tLo = 0;
        let tHi = 1;
        let sLo = c0;
        for (let iter = 0; iter < 16; iter++) {
          const tm = 0.5 * (tLo + tHi);
          const pm = newtonPullBackToG(
            evalG,
            {
              x: pts[i].x + tm * (pts[i + 1].x - pts[i].x),
              y: pts[i].y + tm * (pts[i + 1].y - pts[i].y),
            },
            3,
          );
          const gf = grad2D(evalF, pm.x, pm.y);
          const gg = grad2D(evalG, pm.x, pm.y);
          const cm = gf.x * gg.y - gf.y * gg.x;
          if (Math.abs(cm) < 1e-8) { tLo = tm; tHi = tm; break; }
          if (sLo * cm <= 0) tHi = tm;
          else { tLo = tm; sLo = cm; }
        }
        const t = 0.5 * (tLo + tHi);
        pushCandidate(
          {
            x: pts[i].x + t * (pts[i + 1].x - pts[i].x),
            y: pts[i].y + t * (pts[i + 1].y - pts[i].y),
          },
          (i + t) / Math.max(1, n - 1),
        );
      }
    }
  }

  // Constant-objective degeneracy guard (e.g. f = x²+y² on x²+y² = R²)
  const isConstantOnConstraint = maxSinAngle < 1e-2 && globalMaxF - globalMinF < 1e-2;
  if (isConstantOnConstraint) {
    return {
      branches,
      extrema: [],
      isConstantOnConstraint: true,
      notice: '目标函数在约束曲线上恒为定值，曲线上每一点均满足 ∇f ∥ ∇g',
    };
  }

  rawPts.sort((a, b) => b.z - a.z);
  return {
    branches,
    extrema: rawPts,
    isConstantOnConstraint: false,
    notice: rawPts.length === 0 ? '当前视口约束分支上未检测到条件驻点' : null,
  };
}
