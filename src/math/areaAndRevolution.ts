import {
  adaptiveSimpson,
  type AstNode,
  type CompiledInequality,
} from './expression';

function astUsesVariable(node: AstNode, targetVar: string): boolean {
  switch (node.type) {
    case 'number':
    case 'constant':
      return false;
    case 'variable':
      return node.name === targetVar;
    case 'unary':
      return astUsesVariable(node.operand, targetVar);
    case 'binary':
      return astUsesVariable(node.left, targetVar) || astUsesVariable(node.right, targetVar);
    case 'call':
      return node.args.some((arg) => astUsesVariable(arg, targetVar));
  }
}

export type ExplicitInequalityBoundary =
  | { kind: 'y_of_x'; evalAt: (x: number, params: Record<string, number>) => number }
  | { kind: 'x_of_y'; evalAt: (y: number, params: Record<string, number>) => number }
  | { kind: 'implicit' };

/**
 * Classifies whether an inequality can be plotted directly as an explicit 1D boundary curve
 * y = f(x) or x = g(y) (including constant horizontal/vertical lines) via pure AST inspection.
 */
export function classifyExplicitInequality(ineq: CompiledInequality): ExplicitInequalityBoundary {
  const lhsAst = ineq.lhs.ast;
  const rhsAst = ineq.rhs.ast;
  const lhsIsY = lhsAst.type === 'variable' && lhsAst.name === 'y';
  const rhsIsY = rhsAst.type === 'variable' && rhsAst.name === 'y';
  const lhsIsX = lhsAst.type === 'variable' && lhsAst.name === 'x';
  const rhsIsX = rhsAst.type === 'variable' && rhsAst.name === 'x';

  if (lhsIsY && !astUsesVariable(rhsAst, 'y')) {
    return { kind: 'y_of_x', evalAt: (x, params) => ineq.rhs.evaluate({ ...params, x }) };
  }
  if (rhsIsY && !astUsesVariable(lhsAst, 'y')) {
    return { kind: 'y_of_x', evalAt: (x, params) => ineq.lhs.evaluate({ ...params, x }) };
  }
  if (lhsIsX && !astUsesVariable(rhsAst, 'x')) {
    return { kind: 'x_of_y', evalAt: (y, params) => ineq.rhs.evaluate({ ...params, y }) };
  }
  if (rhsIsX && !astUsesVariable(lhsAst, 'x')) {
    return { kind: 'x_of_y', evalAt: (y, params) => ineq.lhs.evaluate({ ...params, y }) };
  }
  return { kind: 'implicit' };
}

/**
 * High-density 1D sampler for explicit inequality boundaries y = f(x) or x = g(y).
 * Breaks cleanly across both odd-order poles (e.g. 1/x, tan x) and even-order poles (e.g. 1/x^2),
 * as well as jump discontinuities (floor/ceil/sign) and domain gaps (sqrt x), eliminating hooks/spikes.
 */
export function sampleExplicitBoundaryPolylines(
  evalAt: (t: number) => number,
  axis: 'y_of_x' | 'x_of_y',
  tMin: number,
  tMax: number,
  valMin: number,
  valMax: number,
  samples = 560,
): Array<Array<{ x: number; y: number }>> {
  const safeSamples = Math.max(64, Math.min(1200, Math.round(samples)));
  const tSpan = Math.max(1e-6, tMax - tMin);
  const valSpan = Math.max(1e-6, valMax - valMin);
  const clipPad = valSpan * 3.5;
  const clipMin = valMin - clipPad;
  const clipMax = valMax + clipPad;

  const toPt = (t: number, v: number) => (axis === 'y_of_x' ? { x: t, y: v } : { x: v, y: t });

  const polylines: Array<Array<{ x: number; y: number }>> = [];
  let current: Array<{ x: number; y: number }> = [];

  const flush = () => {
    if (current.length >= 2) polylines.push(current);
    current = [];
  };

  let prevT = Number.NaN;
  let prevV = Number.NaN;

  const isValidVal = (v: number) => Number.isFinite(v) && v >= clipMin && v <= clipMax;

  for (let i = 0; i <= safeSamples; i++) {
    const t = tMin + (i / safeSamples) * tSpan;
    const v = evalAt(t);

    if (!isValidVal(v)) {
      flush();
      prevT = Number.NaN;
      prevV = Number.NaN;
      continue;
    }

    if (current.length > 0 && Number.isFinite(prevV)) {
      const dv = Math.abs(v - prevV);
      const signFlip = prevV * v < 0;
      const farHigh =
        (Math.abs(prevV - valMax) > 0 && prevV > valMax + valSpan * 0.15) ||
        (v > valMax + valSpan * 0.15) ||
        (prevV < valMin - valSpan * 0.15) ||
        (v < valMin - valSpan * 0.15);

      let shouldBreak = false;

      // 1. Odd-order pole / massive jump with sign reversal (e.g., 1/x, tan x)
      if (signFlip && dv > valSpan * 0.55) {
        shouldBreak = true;
      }

      // 2. Steep transition OR high-magnitude segment (catches even-order poles like 1/x^2, floor/ceil steps)
      if (!shouldBreak && (dv > valSpan * 0.22 || farHigh || dv > valSpan * 0.85)) {
        const midT = 0.5 * (prevT + t);
        const midV = evalAt(midT);
        if (!isValidVal(midV)) {
          shouldBreak = true;
        } else {
          const lo = Math.min(prevV, v);
          const hi = Math.max(prevV, v);
          // Even-order pole blow-up (1/x^2): midpoint shoots outside [min(prev, cur), max(prev, cur)]!
          if (midV > hi + Math.max(0.25, dv * 0.15) || midV < lo - Math.max(0.25, dv * 0.15)) {
            shouldBreak = true;
          } else {
            // Also check a second probe closer to whichever side is steeper / symmetric poles
            const q1V = evalAt(prevT + 0.25 * (t - prevT));
            const q3V = evalAt(prevT + 0.75 * (t - prevT));
            if (
              !isValidVal(q1V) ||
              !isValidVal(q3V) ||
              Math.max(Math.abs(q1V - prevV), Math.abs(midV - q1V), Math.abs(q3V - midV), Math.abs(v - q3V)) >
                valSpan * 0.85
            ) {
              shouldBreak = true;
            }
          }
          // Step/discontinuity guard when a tiny step spans nearly the full viewport
          if (!shouldBreak && dv > valSpan * 1.15) {
            shouldBreak = true;
          }
        }
      }

      if (shouldBreak) {
        flush();
      }
    }

    current.push(toPt(t, v));
    prevT = t;
    prevV = v;
  }

  flush();
  return polylines;
}

export interface InequalityGridResult {
  cols: number;
  rows: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  /** Row-major binary occupancy mask (1 = inside all constraints, 0 = outside). */
  mask: Uint8Array;
  insideCount: number;
  estimatedArea: number;
  boundingWidth: number;
  boundingHeight: number;
  boundaryCells: number;
}

/**
 * Adaptive 2D raster/cell evaluation & numerical area integration for arbitrary custom inequalities.
 * Coarse pass flags interior/exterior/boundary cells; boundary cells are subdivided 3x3 for high accuracy.
 */
export function integrateInequalityRegion(
  tests: ReadonlyArray<(scope: Record<string, number>) => boolean>,
  params: Record<string, number>,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  cols = 96,
  rows = 96,
): InequalityGridResult {
  const safeCols = Math.max(16, Math.min(200, Math.round(cols)));
  const safeRows = Math.max(16, Math.min(200, Math.round(rows)));
  const width = Math.max(1e-6, xMax - xMin);
  const height = Math.max(1e-6, yMax - yMin);
  const dx = width / safeCols;
  const dy = height / safeRows;
  const cellArea = dx * dy;

  const evalAll = (x: number, y: number): boolean => {
    if (tests.length === 0) return false;
    const scope = { ...params, x, y };
    for (const test of tests) {
      if (!test(scope)) return false;
    }
    return true;
  };

  const mask = new Uint8Array(safeCols * safeRows);
  let insideCount = 0;
  let areaSum = 0;
  let boundaryCells = 0;

  for (let r = 0; r < safeRows; r++) {
    const cy = yMax - (r + 0.5) * dy;
    const yTop = yMax - r * dy;
    const yBot = yTop - dy;
    for (let c = 0; c < safeCols; c++) {
      const cx = xMin + (c + 0.5) * dx;
      const xL = xMin + c * dx;
      const xR = xL + dx;

      const cMid = evalAll(cx, cy);
      const cTL = evalAll(xL, yTop);
      const cTR = evalAll(xR, yTop);
      const cBL = evalAll(xL, yBot);
      const cBR = evalAll(xR, yBot);

      const hits =
        (cMid ? 1 : 0) + (cTL ? 1 : 0) + (cTR ? 1 : 0) + (cBL ? 1 : 0) + (cBR ? 1 : 0);

      if (cMid) {
        mask[r * safeCols + c] = 1;
        insideCount += 1;
      }

      if (hits === 5) {
        areaSum += cellArea;
      } else if (hits > 0) {
        // Adaptive 3x3 sub-cell refinement on boundary cells
        boundaryCells += 1;
        let subHits = 0;
        const subN = 3;
        for (let sr = 0; sr < subN; sr++) {
          const sy = yBot + ((sr + 0.5) / subN) * dy;
          for (let sc = 0; sc < subN; sc++) {
            const sx = xL + ((sc + 0.5) / subN) * dx;
            if (evalAll(sx, sy)) subHits += 1;
          }
        }
        areaSum += cellArea * (subHits / (subN * subN));
      }
    }
  }

  return {
    cols: safeCols,
    rows: safeRows,
    xMin,
    xMax,
    yMin,
    yMax,
    mask,
    insideCount,
    estimatedArea: areaSum,
    boundingWidth: width,
    boundingHeight: height,
    boundaryCells,
  };
}

export function computePolarEnclosedArea(
  rInner: (theta: number) => number,
  rOuter: (theta: number) => number,
  thetaStart: number,
  thetaEnd: number,
): number {
  return adaptiveSimpson(
    (theta) => {
      const a = rInner(theta);
      const b = rOuter(theta);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
      return 0.5 * Math.abs(b * b - a * a);
    },
    thetaStart,
    thetaEnd,
    1e-6,
    12,
  );
}

export function computeParametricEnclosedArea(
  xFn: (t: number) => number,
  yFn: (t: number) => number,
  tStart: number,
  tEnd: number,
  samples = 480,
): number {
  // Green's theorem: Area = 1/2 |∮ (x dy - y dx)|
  const dt = (tEnd - tStart) / samples;
  let sum = 0;
  let px = xFn(tStart);
  let py = yFn(tStart);

  for (let i = 1; i <= samples; i++) {
    const t = tStart + i * dt;
    const cx = xFn(t);
    const cy = yFn(t);
    if (Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(cx) && Number.isFinite(cy)) {
      sum += px * cy - cx * py;
    }
    px = cx;
    py = cy;
  }
  return Math.abs(sum) * 0.5;
}

export type RevolutionAxis = 'x' | 'y' | 'y=c' | 'x=c';

export interface RevolutionMetrics {
  volume: number;
  surfaceArea: number;
  hasUndefined: boolean;
  hasSelfIntersection: boolean;
  warning: string | null;
}

/**
 * Computes exact numerical volume and lateral surface area of a solid of revolution
 * generated by rotating the region between f(x) and g(x) over [a, b] around a specified axis.
 */
export function computeRevolutionMetrics(
  f: (x: number) => number,
  g: ((x: number) => number) | null,
  a: number,
  b: number,
  axis: RevolutionAxis,
  axisOffset = 0,
): RevolutionMetrics {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  if (hi - lo < 1e-5) {
    return {
      volume: 0,
      surfaceArea: 0,
      hasUndefined: false,
      hasSelfIntersection: false,
      warning: '区间过窄，体积为 0',
    };
  }

  const c = axis === 'x' || axis === 'y' ? 0 : axisOffset;
  let hasUndefined = false;
  let hasSelfIntersection = false;

  // Quick validation scan across [lo, hi]
  const scanN = 80;
  let prevSign = 0;
  for (let i = 0; i <= scanN; i++) {
    const x = lo + (i / scanN) * (hi - lo);
    const y1 = f(x);
    const y2 = g ? g(x) : c;
    if (!Number.isFinite(y1) || !Number.isFinite(y2)) {
      hasUndefined = true;
      continue;
    }
    if (axis === 'x' || axis === 'y=c') {
      const d1 = y1 - c;
      const d2 = g ? y2 - c : 0;
      if ((d1 > 1e-3 && d2 < -1e-3) || (d1 < -1e-3 && d2 > 1e-3)) {
        hasSelfIntersection = true;
      }
      if (!g) {
        const s = Math.abs(d1) < 1e-3 ? 0 : d1 > 0 ? 1 : -1;
        if (s !== 0) {
          if (prevSign !== 0 && prevSign !== s) hasSelfIntersection = true;
          prevSign = s;
        }
      }
    } else {
      const rx = x - c;
      const s = Math.abs(rx) < 1e-3 ? 0 : rx > 0 ? 1 : -1;
      if (s !== 0) {
        if (prevSign !== 0 && prevSign !== s) hasSelfIntersection = true;
        prevSign = s;
      }
    }
  }

  let volume = 0;
  let surfaceArea = 0;
  const hDeriv = 1e-4;

  const arcFactor = (fn: (x: number) => number, x: number): number => {
    const xL = Math.max(lo, x - hDeriv);
    const xR = Math.min(hi, x + hDeriv);
    const span = xR - xL;
    if (span < 1e-8) return 1;
    const yL = fn(xL);
    const yR = fn(xR);
    if (!Number.isFinite(yL) || !Number.isFinite(yR)) return 0;
    const dy = (yR - yL) / span;
    return Number.isFinite(dy) && Math.abs(dy) < 500 ? Math.hypot(1, dy) : 0;
  };

  if (axis === 'x' || axis === 'y=c') {
    // Washer method: V = π ∫ |R² - r²| dx
    volume = adaptiveSimpson(
      (x) => {
        const y1 = f(x);
        const y2 = g ? g(x) : c;
        if (!Number.isFinite(y1) || !Number.isFinite(y2)) return 0;
        const r1 = y1 - c;
        const r2 = g ? y2 - c : 0;
        return Math.PI * Math.abs(r1 * r1 - r2 * r2);
      },
      lo,
      hi,
      1e-5,
      11,
    );

    surfaceArea = adaptiveSimpson(
      (x) => {
        const y1 = f(x);
        const s1 = Number.isFinite(y1) ? 2 * Math.PI * Math.abs(y1 - c) * arcFactor(f, x) : 0;
        if (!g) return s1;
        const y2 = g(x);
        const s2 = Number.isFinite(y2) ? 2 * Math.PI * Math.abs(y2 - c) * arcFactor(g, x) : 0;
        return s1 + s2;
      },
      lo,
      hi,
      1e-4,
      10,
    );
  } else {
    // Shell method around vertical axis x = c: V = 2π ∫ |x - c| |f(x) - g(x)| dx
    volume = adaptiveSimpson(
      (x) => {
        const y1 = f(x);
        const y2 = g ? g(x) : 0;
        if (!Number.isFinite(y1) || !Number.isFinite(y2)) return 0;
        return 2 * Math.PI * Math.abs(x - c) * Math.abs(y1 - y2);
      },
      lo,
      hi,
      1e-5,
      11,
    );

    surfaceArea = adaptiveSimpson(
      (x) => {
        const r = Math.abs(x - c);
        const y1 = f(x);
        const s1 = Number.isFinite(y1) ? 2 * Math.PI * r * arcFactor(f, x) : 0;
        if (!g) return s1;
        const y2 = g(x);
        const s2 = Number.isFinite(y2) ? 2 * Math.PI * r * arcFactor(g, x) : 0;
        return s1 + s2;
      },
      lo,
      hi,
      1e-4,
      10,
    );
  }

  let warning: string | null = null;
  if (hasUndefined && hasSelfIntersection) {
    warning = '检测到定义域缺失与曲线穿越旋转轴（自交），已安全截断并按有效半径估算。';
  } else if (hasUndefined) {
    warning = '区间内部分采样点无定义或溢出，已安全跳过并截断网格。';
  } else if (hasSelfIntersection) {
    warning = '曲线穿越旋转轴，旋转体可能发生重叠自交；当前面积/体积按绝对半径估算。';
  }

  return {
    volume: Number.isFinite(volume) ? volume : 0,
    surfaceArea: Number.isFinite(surfaceArea) ? surfaceArea : 0,
    hasUndefined,
    hasSelfIntersection,
    warning,
  };
}
