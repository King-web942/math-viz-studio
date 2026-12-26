/**
 * Pure TypeScript numerical kernel for Mean Value Theorems (Rolle / Lagrange / Cauchy)
 * and Curve Shape Analysis (monotonicity, extrema, concavity, inflection points).
 * Zero eval() / new Function().
 */

export interface MvtPreset {
  id: string;
  label: string;
  expr: string;
  defaultA: number;
  defaultB: number;
  isCounterexample?: boolean;
  isRolle?: boolean;
  hint: string;
}

export const MVT_PRESETS: readonly MvtPreset[] = [
  {
    id: 'rolle_cubic',
    label: '罗尔：x³ − 3x',
    expr: 'x^3 - 3*x',
    defaultA: -Math.sqrt(3),
    defaultB: Math.sqrt(3),
    isRolle: true,
    hint: 'f(−√3) = f(√3) = 0，存在两个精确水平切点 ξ₁ = −1、ξ₂ = 1',
  },
  {
    id: 'rolle_sin',
    label: '罗尔：sin x',
    expr: 'sin(x)',
    defaultA: 0,
    defaultB: Math.PI,
    isRolle: true,
    hint: 'sin(0) = sin(π) = 0，唯一水平切点位于区间正中',
  },
  {
    id: 'cubic_lagrange',
    label: '拉格朗日：x³ − 3x',
    expr: 'x^3 - 3*x',
    defaultA: -2,
    defaultB: 2,
    hint: '弦斜率 k = 1，在区间内命中两个平行切点 ξ = ±2/√3',
  },
  {
    id: 'gauss_wave',
    label: 'x·e⁻ˣ²/²',
    expr: 'x * e^(-x^2/2)',
    defaultA: -2,
    defaultB: 2,
    hint: '光滑奇函数，含极大值 x=1、极小值 x=−1 与三个拐点',
  },
  {
    id: 'param_cubic',
    label: '含参 ax³ − 2x + 1',
    expr: 'a*x^3 - 2*x + 1',
    defaultA: -1.5,
    defaultB: 2,
    hint: '拖动参数 a 观察切点位置与极值结构动态演化',
  },
  {
    id: 'linear_case',
    label: '线性：0.8x + 0.5',
    expr: '0.8*x + 0.5',
    defaultA: -2,
    defaultB: 2,
    hint: '退化特例：区间内任意点导数均等于弦斜率',
  },
  {
    id: 'counter_cusp',
    label: '反例：|x|',
    expr: '|x|',
    defaultA: -2,
    defaultB: 2,
    isCounterexample: true,
    hint: '反例：在 x = 0 连续但尖点不可导，中值定理失效',
  },
  {
    id: 'counter_pole',
    label: '反例：1/x',
    expr: '1/x',
    defaultA: -2,
    defaultB: 2,
    isCounterexample: true,
    hint: '反例：在 x = 0 无定义且无穷间断，中值定理失效',
  },
  {
    id: 'counter_jump',
    label: '反例：⌊x⌋',
    expr: 'floor(x)',
    defaultA: -1.5,
    defaultB: 2.5,
    isCounterexample: true,
    hint: '反例：在整数点跳跃间断，不满足闭区间连续性',
  },
];

export interface CauchyPreset {
  id: string;
  label: string;
  exprG: string;
  exprF: string;
  defaultA: number;
  defaultB: number;
  isCounterexample?: boolean;
  hint: string;
}

export const CAUCHY_PRESETS: readonly CauchyPreset[] = [
  {
    id: 'ellipse_arc',
    label: '椭圆弧 (2cos t, sin t)',
    exprG: '2*cos(t)',
    exprF: 'sin(t)',
    defaultA: 0,
    defaultB: Math.PI / 2,
    hint: '包含竖直切点与常规斜率，防除零共线判据稳健命中',
  },
  {
    id: 'semi_circle',
    label: '圆弧 (cos t, sin t)',
    exprG: 'cos(t)',
    exprF: 'sin(t)',
    defaultA: -Math.PI / 2,
    defaultB: Math.PI / 2,
    hint: '端点弦为竖直线 x=0，中值切点恰好在 t=0 处呈竖直切线',
  },
  {
    id: 'poly_curve',
    label: '多项式 (t², t³)',
    exprG: 't^2',
    exprF: 't^3',
    defaultA: 0,
    defaultB: 2,
    hint: '经典柯西例题：ξ = 4/3',
  },
  {
    id: 'log_spiral',
    label: '对数螺线',
    exprG: 'e^(0.25*t)*cos(t)',
    exprF: 'e^(0.25*t)*sin(t)',
    defaultA: 0,
    defaultB: Math.PI,
    hint: '光滑旋转参数曲线，切线方向连续扫过端点弦方向',
  },
  {
    id: 'cauchy_cusp',
    label: '反例 (|t|, t²)',
    exprG: '|t|',
    exprF: 't^2',
    defaultA: -1.5,
    defaultB: 1.5,
    isCounterexample: true,
    hint: '反例：t = 0 处 g(t) 尖点不可导',
  },
];

export type ViolationKind = 'undefined' | 'jump' | 'cusp';

export interface HypothesisViolation {
  kind: ViolationKind;
  x: number;
  message: string;
}

export interface HypothesisReport {
  valid: boolean;
  continuous: boolean;
  differentiable: boolean;
  violations: HypothesisViolation[];
  summary: string;
}

export function safeEval(fn: (x: number) => number, x: number): number {
  const v = fn(x);
  return Number.isFinite(v) && Math.abs(v) < 1e7 ? v : Number.NaN;
}

/** High-accuracy 5-point central stencil derivative (falls back to 2-point near bounds). */
export function deriv1HighAcc(fn: (x: number) => number, x: number, h = 1e-4): number {
  const fm2 = safeEval(fn, x - 2 * h);
  const fm1 = safeEval(fn, x - h);
  const fp1 = safeEval(fn, x + h);
  const fp2 = safeEval(fn, x + 2 * h);
  if (
    Number.isFinite(fm2) &&
    Number.isFinite(fm1) &&
    Number.isFinite(fp1) &&
    Number.isFinite(fp2)
  ) {
    return (fm2 - 8 * fm1 + 8 * fp1 - fp2) / (12 * h);
  }
  if (Number.isFinite(fm1) && Number.isFinite(fp1)) {
    return (fp1 - fm1) / (2 * h);
  }
  const f0 = safeEval(fn, x);
  if (Number.isFinite(f0) && Number.isFinite(fp1)) return (fp1 - f0) / h;
  if (Number.isFinite(f0) && Number.isFinite(fm1)) return (f0 - fm1) / h;
  return Number.NaN;
}

export function deriv2HighAcc(fn: (x: number) => number, x: number, h = 1e-3): number {
  const fm1 = safeEval(fn, x - h);
  const f0 = safeEval(fn, x);
  const fp1 = safeEval(fn, x + h);
  if (!Number.isFinite(fm1) || !Number.isFinite(f0) || !Number.isFinite(fp1)) {
    return Number.NaN;
  }
  return (fm1 - 2 * f0 + fp1) / (h * h);
}

/** Left/right one-sided derivative check to detect corners/cusps such as |x| at x = 0. */
function oneSidedDerivs(fn: (x: number) => number, x: number, h = 1e-4): { left: number; right: number } {
  const f0 = safeEval(fn, x);
  const fL1 = safeEval(fn, x - h);
  const fL2 = safeEval(fn, x - 2 * h);
  const fR1 = safeEval(fn, x + h);
  const fR2 = safeEval(fn, x + 2 * h);
  const left =
    Number.isFinite(f0) && Number.isFinite(fL1) && Number.isFinite(fL2)
      ? (3 * f0 - 4 * fL1 + fL2) / (2 * h)
      : Number.isFinite(f0) && Number.isFinite(fL1)
        ? (f0 - fL1) / h
        : Number.NaN;
  const right =
    Number.isFinite(f0) && Number.isFinite(fR1) && Number.isFinite(fR2)
      ? (-3 * f0 + 4 * fR1 - fR2) / (2 * h)
      : Number.isFinite(f0) && Number.isFinite(fR1)
        ? (fR1 - f0) / h
        : Number.NaN;
  return { left, right };
}

function addUniqueViolation(list: HypothesisViolation[], v: HypothesisViolation, eps = 0.08): void {
  if (list.some((existing) => existing.kind === v.kind && Math.abs(existing.x - v.x) < eps)) {
    return;
  }
  list.push(v);
}

function refineCusp(fn: (x: number) => number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  for (let i = 0; i < 28; i++) {
    const mid = 0.5 * (a + b);
    const dL = deriv1HighAcc(fn, a, 1e-4);
    const dM = deriv1HighAcc(fn, mid, 1e-4);
    if (!Number.isFinite(dL) || !Number.isFinite(dM)) return mid;
    if (Math.abs(dM - dL) > Math.abs(deriv1HighAcc(fn, b, 1e-4) - dM)) {
      b = mid;
    } else {
      a = mid;
    }
  }
  return 0.5 * (a + b);
}

/**
 * Diagnoses continuity on [a, b] and differentiability on (a, b).
 */
export function checkIntervalHypothesis(
  fn: (x: number) => number,
  a: number,
  b: number,
  samples = 400,
): HypothesisReport {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a + 1e-6) {
    return {
      valid: false,
      continuous: false,
      differentiable: false,
      violations: [{ kind: 'undefined', x: a, message: '区间端点须满足 a < b' }],
      summary: '区间端点须满足 a < b',
    };
  }

  const violations: HypothesisViolation[] = [];
  const dx = (b - a) / samples;
  let prevX = a;
  let prevY = safeEval(fn, a);
  let prevSlope = Number.NaN;

  if (!Number.isFinite(prevY)) {
    addUniqueViolation(violations, {
      kind: 'undefined',
      x: a,
      message: `左端点 x = ${a.toFixed(2)} 处函数无定义或趋于无穷`,
    });
  }

  // Probe grid values & detect jumps / undefined / corners
  for (let i = 1; i <= samples; i++) {
    const x = i === samples ? b : a + i * dx;
    const y = safeEval(fn, x);

    if (!Number.isFinite(y)) {
      addUniqueViolation(violations, {
        kind: 'undefined',
        x,
        message: `在 x ≈ ${x.toFixed(2)} 处函数无定义或发生无穷间断`,
      });
      prevX = x;
      prevY = y;
      prevSlope = Number.NaN;
      continue;
    }

    if (Number.isFinite(prevY)) {
      const slope = (y - prevY) / (x - prevX);
      const jumpVal = Math.abs(y - prevY);
      // Detect jump discontinuity (like floor(x)) by bisecting [prevX, x] and checking whether
      // the step magnitude persists as the bracket shrinks (handles jumps landing on grid points too).
      if (jumpVal > 0.25 && Math.abs(slope) > 8) {
        let ja = prevX;
        let jb = x;
        let ya = prevY;
        let yb = y;
        let hitUndefined = false;
        let jUndefinedX = 0.5 * (ja + jb);
        for (let k = 0; k < 20; k++) {
          const jMid = 0.5 * (ja + jb);
          const yMid = safeEval(fn, jMid);
          if (!Number.isFinite(yMid)) {
            hitUndefined = true;
            jUndefinedX = jMid;
            break;
          }
          if (Math.abs(yMid - ya) >= Math.abs(yb - yMid)) {
            jb = jMid;
            yb = yMid;
          } else {
            ja = jMid;
            ya = yMid;
          }
        }
        const residualJump = hitUndefined ? Number.POSITIVE_INFINITY : Math.abs(yb - ya);
        if (hitUndefined || (residualJump > 0.2 && residualJump > jumpVal * 0.45)) {
          const jx = hitUndefined ? jUndefinedX : 0.5 * (ja + jb);
          const nearOrigin = Math.abs(jx) < 1e-2 ? 0 : jx;
          const yNear = safeEval(fn, nearOrigin);
          const yL = safeEval(fn, nearOrigin - 1e-4);
          const yR = safeEval(fn, nearOrigin + 1e-4);
          const isPole =
            hitUndefined ||
            !Number.isFinite(yNear) ||
            !Number.isFinite(yL) ||
            !Number.isFinite(yR) ||
            Math.abs(yR - yL) > 20;
          addUniqueViolation(violations, {
            kind: isPole ? 'undefined' : 'jump',
            x: nearOrigin,
            message: isPole
              ? `在 x ≈ ${nearOrigin.toFixed(2)} 处存在无穷间断点`
              : `在 x ≈ ${nearOrigin.toFixed(2)} 处存在跳跃间断点（不连续）`,
          });
          prevX = x;
          prevY = y;
          prevSlope = Number.NaN;
          continue;
        }
      }

      // Detect derivative corner/cusp inside (a, b)
      if (Number.isFinite(prevSlope) && i < samples) {
        const slopeJump = Math.abs(slope - prevSlope);
        if (slopeJump > 0.35) {
          const candX = refineCusp(fn, Math.max(a + 1e-3, prevX - dx), Math.min(b - 1e-3, x));
          const os = oneSidedDerivs(fn, candX, 1e-4);
          if (
            Number.isFinite(os.left) &&
            Number.isFinite(os.right) &&
            Math.abs(os.right - os.left) > 0.25 &&
            Math.abs(os.right - os.left) > Math.max(1, Math.min(Math.abs(os.left), Math.abs(os.right))) * 0.25
          ) {
            const cleanX = Math.abs(candX) < 5e-3 ? 0 : candX;
            addUniqueViolation(violations, {
              kind: 'cusp',
              x: cleanX,
              message: `在 x ≈ ${cleanX.toFixed(2)} 处连续但尖点不可导（f'₋ = ${os.left.toFixed(2)} ≠ f'₊ = ${os.right.toFixed(2)}）`,
            });
          }
        }
      }
      prevSlope = slope;
    }

    prevX = x;
    prevY = y;
  }

  // Exact check at x = 0 if inside (a, b) — catches |x| and 1/x cleanly even on even-step grids
  if (a < -1e-4 && b > 1e-4 && !violations.some((v) => Math.abs(v.x) < 0.05 && (v.kind === 'jump' || v.kind === 'undefined'))) {
    const f0 = safeEval(fn, 0);
    if (!Number.isFinite(f0)) {
      addUniqueViolation(violations, {
        kind: 'undefined',
        x: 0,
        message: '在 x = 0 处函数无定义或趋于无穷',
      });
    } else {
      const os0 = oneSidedDerivs(fn, 0, 1e-4);
      if (Number.isFinite(os0.left) && Number.isFinite(os0.right) && Math.abs(os0.right - os0.left) > 0.3) {
        addUniqueViolation(violations, {
          kind: 'cusp',
          x: 0,
          message: `在 x = 0 处连续但尖点不可导（f'₋ = ${os0.left.toFixed(2)} ≠ f'₊ = ${os0.right.toFixed(2)}）`,
        });
      }
    }
  }

  const continuous = !violations.some((v) => v.kind === 'undefined' || v.kind === 'jump');
  const differentiable = continuous && !violations.some((v) => v.kind === 'cusp');
  const valid = continuous && differentiable;
  const summary = valid
    ? '满足闭区间连续且开区间可导前提，中值定理成立'
    : violations[0]?.message ?? '区间内不满足中值定理前提条件';

  return { valid, continuous, differentiable, violations, summary };
}

function bisectRoot(fn: (x: number) => number, lo: number, hi: number, iters = 42): number | null {
  let a = lo;
  let b = hi;
  let fa = fn(a);
  let fb = fn(b);
  if (!Number.isFinite(fa) || !Number.isFinite(fb)) return null;
  if (Math.abs(fa) < 1e-11) return a;
  if (Math.abs(fb) < 1e-11) return b;
  if (fa * fb > 0) return null;
  for (let i = 0; i < iters; i++) {
    const mid = 0.5 * (a + b);
    const fm = fn(mid);
    if (!Number.isFinite(fm)) return null;
    if (Math.abs(fm) < 1e-11) return mid;
    if (fa * fm <= 0) {
      b = mid;
      fb = fm;
    } else {
      a = mid;
      fa = fm;
    }
  }
  return 0.5 * (a + b);
}

function isNearViolation(x: number, report: HypothesisReport, tol = 0.03): boolean {
  return report.violations.some((v) => Math.abs(x - v.x) < tol);
}

export interface LagrangePoint {
  x: number;
  y: number;
  slope: number;
}

export interface LagrangeResult {
  a: number;
  b: number;
  fa: number;
  fb: number;
  secantSlope: number;
  isRolle: boolean;
  isDegenerateLinear: boolean;
  notice: string | null;
  hypothesis: HypothesisReport;
  points: LagrangePoint[];
}

export function solveLagrangePoints(
  fn: (x: number) => number,
  rawA: number,
  rawB: number,
): LagrangeResult {
  const a = Math.min(rawA, rawB);
  const b = Math.max(rawA, rawB);
  const fa = safeEval(fn, a);
  const fb = safeEval(fn, b);
  const span = b - a;
  const hypothesis = checkIntervalHypothesis(fn, a, b, 400);

  if (!Number.isFinite(fa) || !Number.isFinite(fb) || span < 1e-6) {
    return {
      a,
      b,
      fa,
      fb,
      secantSlope: Number.NaN,
      isRolle: false,
      isDegenerateLinear: false,
      notice: '端点函数值无定义或区间长度过小',
      hypothesis,
      points: [],
    };
  }

  const secantSlope = (fb - fa) / span;
  const isRolle = Math.abs(fa - fb) < 1e-6;

  // Linear / constant function special-case guard
  if (hypothesis.valid) {
    let allFlat = true;
    const probeCount = 24;
    for (let i = 1; i < probeCount; i++) {
      const px = a + (span * i) / probeCount;
      const d = deriv1HighAcc(fn, px, 1e-4);
      if (!Number.isFinite(d) || Math.abs(d - secantSlope) >= 1e-5) {
        allFlat = false;
        break;
      }
    }
    if (allFlat) {
      const mid = 0.5 * (a + b);
      return {
        a,
        b,
        fa,
        fb,
        secantSlope,
        isRolle,
        isDegenerateLinear: true,
        notice: '线性/常函数：区间内任意点均满足中值定理',
        hypothesis,
        points: [{ x: mid, y: safeEval(fn, mid), slope: secantSlope }],
      };
    }
  }

  const residual = (x: number) => deriv1HighAcc(fn, x, 1e-4) - secantSlope;
  const scanCount = 500;
  const margin = Math.min(1e-4, span * 1e-4);
  const lo = a + margin;
  const hi = b - margin;
  const dx = (hi - lo) / scanCount;
  const roots: number[] = [];

  const pushUnique = (xi: number) => {
    if (!Number.isFinite(xi) || xi <= a + 1e-5 || xi >= b - 1e-5) return;
    if (isNearViolation(xi, hypothesis, 0.03)) return;
    const os = oneSidedDerivs(fn, xi, 1e-4);
    if (!Number.isFinite(os.left) || !Number.isFinite(os.right)) return;
    if (Math.abs(os.right - os.left) > 0.2) return;
    if (Math.abs(0.5 * (os.left + os.right) - secantSlope) > 0.05) return;
    if (roots.some((r) => Math.abs(r - xi) < 2e-3)) return;
    roots.push(xi);
  };

  let prevX = lo;
  let prevR = residual(lo);
  for (let i = 1; i <= scanCount; i++) {
    const x = i === scanCount ? hi : lo + i * dx;
    const r = residual(x);
    if (Number.isFinite(r) && Math.abs(r) < 1e-5) {
      pushUnique(x);
    } else if (Number.isFinite(prevR) && Number.isFinite(r) && prevR * r < 0 && Math.abs(r - prevR) < 50) {
      const root = bisectRoot(residual, prevX, x, 42);
      if (root !== null) pushUnique(root);
    }
    prevX = x;
    prevR = r;
  }

  roots.sort((u, v) => u - v);
  const points: LagrangePoint[] = roots.map((xi) => ({
    x: Math.abs(xi) < 1e-6 ? 0 : xi,
    y: safeEval(fn, xi),
    slope: secantSlope,
  }));

  const notice = !hypothesis.valid
    ? points.length > 0
      ? '区间违背定理前提；以下仅列其他光滑段内偶发满足的切点'
      : '区间不满足定理前提，不存在满足结论的光滑切点'
    : isRolle
      ? '罗尔定理特例：f(a) = f(b)，至少存在一点导数为 0'
      : null;

  return {
    a,
    b,
    fa,
    fb,
    secantSlope,
    isRolle,
    isDegenerateLinear: false,
    notice,
    hypothesis,
    points,
  };
}

export interface CauchyPoint {
  t: number;
  gx: number;
  fy: number;
  dg: number;
  df: number;
}

export interface CauchyResult {
  a: number;
  b: number;
  ga: number;
  fa: number;
  gb: number;
  fb: number;
  isDegenerateLinear: boolean;
  notice: string | null;
  hypothesisG: HypothesisReport;
  hypothesisF: HypothesisReport;
  points: CauchyPoint[];
}

export function solveCauchyPoints(
  g: (t: number) => number,
  f: (t: number) => number,
  rawA: number,
  rawB: number,
): CauchyResult {
  const a = Math.min(rawA, rawB);
  const b = Math.max(rawA, rawB);
  const ga = safeEval(g, a);
  const fa = safeEval(f, a);
  const gb = safeEval(g, b);
  const fb = safeEval(f, b);
  const hypothesisG = checkIntervalHypothesis(g, a, b, 300);
  const hypothesisF = checkIntervalHypothesis(f, a, b, 300);

  if (!Number.isFinite(ga) || !Number.isFinite(fa) || !Number.isFinite(gb) || !Number.isFinite(fb) || b - a < 1e-6) {
    return {
      a,
      b,
      ga,
      fa,
      gb,
      fb,
      isDegenerateLinear: false,
      notice: '端点值无定义或参数区间过小',
      hypothesisG,
      hypothesisF,
      points: [],
    };
  }

  const dfSpan = fb - fa;
  const dgSpan = gb - ga;
  // Division-by-zero-free collinearity residual H(t) = (f(b)-f(a)) g'(t) - (g(b)-g(a)) f'(t)
  const residual = (t: number) => {
    const dg = deriv1HighAcc(g, t, 1e-4);
    const df = deriv1HighAcc(f, t, 1e-4);
    if (!Number.isFinite(dg) || !Number.isFinite(df)) return Number.NaN;
    return dfSpan * dg - dgSpan * df;
  };

  const validBoth = hypothesisG.valid && hypothesisF.valid;
  if (validBoth) {
    let allCollinear = true;
    for (let i = 1; i < 20; i++) {
      const t = a + ((b - a) * i) / 20;
      const hVal = residual(t);
      if (!Number.isFinite(hVal) || Math.abs(hVal) >= 1e-5) {
        allCollinear = false;
        break;
      }
    }
    if (allCollinear) {
      const mid = 0.5 * (a + b);
      return {
        a,
        b,
        ga,
        fa,
        gb,
        fb,
        isDegenerateLinear: true,
        notice: '共线/常值参数曲线：区间内任意点切线均与弦平行',
        hypothesisG,
        hypothesisF,
        points: [
          {
            t: mid,
            gx: safeEval(g, mid),
            fy: safeEval(f, mid),
            dg: deriv1HighAcc(g, mid, 1e-4),
            df: deriv1HighAcc(f, mid, 1e-4),
          },
        ],
      };
    }
  }

  const scanCount = 500;
  const span = b - a;
  const lo = a + Math.min(1e-4, span * 1e-4);
  const hi = b - Math.min(1e-4, span * 1e-4);
  const dx = (hi - lo) / scanCount;
  const roots: number[] = [];

  const pushUnique = (ti: number) => {
    if (!Number.isFinite(ti) || ti <= a + 1e-5 || ti >= b - 1e-5) return;
    if (isNearViolation(ti, hypothesisG, 0.03) || isNearViolation(ti, hypothesisF, 0.03)) return;
    const dg = deriv1HighAcc(g, ti, 1e-4);
    const df = deriv1HighAcc(f, ti, 1e-4);
    if (!Number.isFinite(dg) || !Number.isFinite(df)) return;
    if (dg * dg + df * df < 1e-10) return; // skip stationary singular points
    const chordNorm = Math.hypot(dgSpan, dfSpan);
    const tanNorm = Math.hypot(dg, df);
    if (chordNorm > 1e-6 && Math.abs(dfSpan * dg - dgSpan * df) / (chordNorm * tanNorm) > 0.02) {
      return;
    }
    if (roots.some((r) => Math.abs(r - ti) < 2e-3)) return;
    roots.push(ti);
  };

  let prevT = lo;
  let prevR = residual(lo);
  for (let i = 1; i <= scanCount; i++) {
    const t = i === scanCount ? hi : lo + i * dx;
    const r = residual(t);
    if (Number.isFinite(r) && Math.abs(r) < 1e-6) {
      pushUnique(t);
    } else if (Number.isFinite(prevR) && Number.isFinite(r) && prevR * r < 0 && Math.abs(r - prevR) < 50) {
      const root = bisectRoot(residual, prevT, t, 42);
      if (root !== null) pushUnique(root);
    }
    prevT = t;
    prevR = r;
  }

  roots.sort((u, v) => u - v);
  const points: CauchyPoint[] = roots.map((t) => ({
    t: Math.abs(t) < 1e-6 ? 0 : t,
    gx: safeEval(g, t),
    fy: safeEval(f, t),
    dg: deriv1HighAcc(g, t, 1e-4),
    df: deriv1HighAcc(f, t, 1e-4),
  }));

  return {
    a,
    b,
    ga,
    fa,
    gb,
    fb,
    isDegenerateLinear: false,
    notice: validBoth ? null : '参数曲线存在不连续或尖点不可导处，柯西定理前提失效',
    hypothesisG,
    hypothesisF,
    points,
  };
}

export interface CriticalPoint {
  x: number;
  y: number;
  kind: 'local_max' | 'local_min' | 'saddle';
}

export interface InflectionPoint {
  x: number;
  y: number;
}

export interface IntervalTag {
  from: number;
  to: number;
  label: '递增' | '递减' | '上凹' | '下凹';
}

export type ShapeFeatureKind =
  | 'local_max'
  | 'local_min'
  | 'saddle'
  | 'inflection'
  | 'saddle_inflection';

export interface ShapeFeaturePoint {
  x: number;
  y: number;
  kind: ShapeFeatureKind;
  label: '极大' | '极小' | '驻点' | '拐点' | '驻点/拐点';
}

export interface CurveShapeReport {
  criticalPoints: CriticalPoint[];
  inflectionPoints: InflectionPoint[];
  monotonicity: IntervalTag[];
  concavity: IntervalTag[];
  isZeroCurvature: boolean;
  annotatedPoints: ShapeFeaturePoint[];
}

interface RootCandidate {
  x: number;
  absVal: number;
  signChange: boolean;
}

function minimizeAbsOnInterval(
  target: (x: number) => number,
  lo: number,
  hi: number,
): { x: number; absVal: number } {
  const samples = 24;
  let bestX = 0.5 * (lo + hi);
  let bestVal = Math.abs(target(bestX));
  if (!Number.isFinite(bestVal)) bestVal = Number.POSITIVE_INFINITY;
  for (let i = 0; i <= samples; i++) {
    const x = lo + ((hi - lo) * i) / samples;
    const v = Math.abs(target(x));
    if (Number.isFinite(v) && v < bestVal) {
      bestVal = v;
      bestX = x;
    }
  }
  // Golden-section refinement around bestX
  const step = (hi - lo) / samples;
  let a = Math.max(lo, bestX - step);
  let b = Math.min(hi, bestX + step);
  const phi = (Math.sqrt(5) - 1) / 2;
  let c = b - phi * (b - a);
  let d = a + phi * (b - a);
  let fc = Math.abs(target(c));
  let fd = Math.abs(target(d));
  for (let iter = 0; iter < 30; iter++) {
    if (!Number.isFinite(fc) || !Number.isFinite(fd)) break;
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - phi * (b - a);
      fc = Math.abs(target(c));
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + phi * (b - a);
      fd = Math.abs(target(d));
    }
  }
  const xMin = 0.5 * (a + b);
  const vMin = Math.abs(target(xMin));
  return Number.isFinite(vMin) && vMin <= bestVal ? { x: xMin, absVal: vMin } : { x: bestX, absVal: bestVal };
}

function clusterCandidates(cands: RootCandidate[], clusterEps: number): RootCandidate[] {
  if (cands.length === 0) return [];
  const sorted = [...cands].sort((u, v) => u.x - v.x);
  const clusters: RootCandidate[][] = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const lastCluster = clusters[clusters.length - 1];
    if (cur.x - lastCluster[lastCluster.length - 1].x <= clusterEps) {
      lastCluster.push(cur);
    } else {
      clusters.push([cur]);
    }
  }
  return clusters.map((group) => {
    let best = group[0];
    for (let i = 1; i < group.length; i++) {
      const c = group[i];
      if (c.signChange && !best.signChange) best = c;
      else if (c.signChange === best.signChange && c.absVal < best.absVal) best = c;
    }
    return best;
  });
}

function scanFlatBandRoots(
  target: (x: number) => number,
  a: number,
  b: number,
  lo: number,
  hi: number,
  scanCount: number,
  bandEps: number,
  acceptNonSignEps: number,
  clusterEps: number,
  hypothesis: HypothesisReport,
): number[] {
  const dx = (hi - lo) / scanCount;
  const xs: number[] = new Array(scanCount + 1);
  const ys: number[] = new Array(scanCount + 1);
  for (let i = 0; i <= scanCount; i++) {
    const x = i === scanCount ? hi : lo + i * dx;
    xs[i] = x;
    const val = target(x);
    ys[i] = Number.isFinite(val) && Math.abs(val) < 1e5 ? val : Number.NaN;
  }

  const cands: RootCandidate[] = [];
  const pushCand = (xi: number, signChange: boolean) => {
    if (!Number.isFinite(xi) || xi <= a + 1e-4 || xi >= b - 1e-4) return;
    if (isNearViolation(xi, hypothesis, 0.04)) return;
    let snapped = Math.abs(xi) < 1e-4 ? 0 : xi;
    if (snapped === 0) {
      const v0 = Math.abs(target(0));
      const vX = Math.abs(target(xi));
      if (!Number.isFinite(v0) || (Number.isFinite(vX) && v0 > vX * 1.5 + 1e-7)) {
        snapped = xi;
      }
    }
    const v = Math.abs(target(snapped));
    if (!Number.isFinite(v)) return;
    cands.push({ x: snapped, absVal: v, signChange });
  };

  let i = 0;
  while (i <= scanCount) {
    const y = ys[i];
    if (!Number.isFinite(y)) {
      i++;
      continue;
    }
    // Flat zero band: merge entire contiguous run of |y| < bandEps into one candidate
    if (Math.abs(y) < bandEps) {
      const sIdx = i;
      while (i + 1 <= scanCount && Number.isFinite(ys[i + 1]) && Math.abs(ys[i + 1]) < bandEps) {
        i++;
      }
      const eIdx = i;
      const leftBound = sIdx > 0 ? xs[sIdx - 1] : Math.max(a + 1e-5, xs[sIdx] - dx);
      const rightBound = eIdx < scanCount ? xs[eIdx + 1] : Math.min(b - 1e-5, xs[eIdx] + dx);
      const vBefore = sIdx > 0 ? ys[sIdx - 1] : target(leftBound);
      const vAfter = eIdx < scanCount ? ys[eIdx + 1] : target(rightBound);

      if (
        Number.isFinite(vBefore) &&
        Number.isFinite(vAfter) &&
        vBefore * vAfter < 0 &&
        Math.abs(vAfter - vBefore) < 120
      ) {
        const root = bisectRoot(target, leftBound, rightBound, 48);
        if (root !== null) pushCand(root, true);
        else pushCand(0.5 * (xs[sIdx] + xs[eIdx]), true);
      } else {
        const minRes = minimizeAbsOnInterval(target, xs[sIdx], xs[eIdx]);
        if (minRes.absVal < acceptNonSignEps) {
          pushCand(minRes.x, false);
        }
      }
      i++;
      continue;
    }

    // Normal sign-change crossing outside flat bands
    if (i > 0 && Number.isFinite(ys[i - 1]) && Math.abs(ys[i - 1]) >= bandEps) {
      const py = ys[i - 1];
      if (py * y < 0 && Math.abs(y - py) < 80) {
        const root = bisectRoot(target, xs[i - 1], xs[i], 42);
        if (root !== null && Math.abs(target(root)) < Math.max(0.05, acceptNonSignEps * 10)) {
          pushCand(root, true);
        }
      }
    }
    i++;
  }

  return clusterCandidates(cands, clusterEps).map((c) => c.x);
}

export function analyzeCurveShape(
  fn: (x: number) => number,
  rawA: number,
  rawB: number,
): CurveShapeReport {
  const a = Math.min(rawA, rawB);
  const b = Math.max(rawA, rawB);
  const span = b - a;
  if (span < 1e-4) {
    return {
      criticalPoints: [],
      inflectionPoints: [],
      monotonicity: [],
      concavity: [],
      isZeroCurvature: true,
      annotatedPoints: [],
    };
  }

  const hypothesis = checkIntervalHypothesis(fn, a, b, 300);
  const d1 = (x: number) => deriv1HighAcc(fn, x, 1e-4);
  const d2 = (x: number) => deriv2HighAcc(fn, x, 2e-3);

  const scanCount = 400;
  const lo = a + Math.min(1e-3, span * 1e-3);
  const hi = b - Math.min(1e-3, span * 1e-3);
  const dx = (hi - lo) / scanCount;
  const clusterEps = Math.max(0.06, span * 0.025);

  // Measure derivative magnitude norms safely (skipping singular/discontinuity bands)
  let maxAbsD1 = 0;
  let maxAbsD2 = 0;
  for (let i = 0; i <= scanCount; i++) {
    const x = i === scanCount ? hi : lo + i * dx;
    if (isNearViolation(x, hypothesis, 0.04)) continue;
    const v1 = d1(x);
    if (Number.isFinite(v1) && Math.abs(v1) < 1e5) {
      if (Math.abs(v1) > maxAbsD1) maxAbsD1 = Math.abs(v1);
    }
    const v2 = d2(x);
    if (Number.isFinite(v2) && Math.abs(v2) < 1e5) {
      if (Math.abs(v2) > maxAbsD2) maxAbsD2 = Math.abs(v2);
    }
  }

  // 1) Critical points with flat zero-band merging
  const critXs =
    maxAbsD1 <= 1e-4
      ? []
      : scanFlatBandRoots(
          d1,
          a,
          b,
          lo,
          hi,
          scanCount,
          Math.max(2e-4, 1e-3 * Math.min(maxAbsD1, 20)),
          Math.max(1e-4, 1e-3 * maxAbsD1),
          clusterEps,
          hypothesis,
        );

  const violXs = hypothesis.violations.map((v) => v.x).filter((x) => x > a && x < b);
  const allBarriers = [a, b, ...violXs].sort((u, v) => u - v);

  const safeGap = (x: number, extra: number[]): number => {
    let gap = Math.min(x - a, b - x);
    for (const bx of [...allBarriers, ...extra]) {
      const dist = Math.abs(bx - x);
      if (dist > 1e-6 && dist < gap) gap = dist;
    }
    return gap;
  };

  const criticalPoints: CriticalPoint[] = critXs.map((x) => {
    const nearest = safeGap(x, critXs);
    const probeDelta = Math.min(Math.max(0.025 * span, 0.08), nearest * 0.45);
    const lSlope = d1(x - probeDelta);
    const rSlope = d1(x + probeDelta);
    let kind: CriticalPoint['kind'] = 'saddle';
    if (Number.isFinite(lSlope) && Number.isFinite(rSlope)) {
      if (lSlope > 0 && rSlope < 0) kind = 'local_max';
      else if (lSlope < 0 && rSlope > 0) kind = 'local_min';
    }
    return { x, y: safeEval(fn, x), kind };
  });

  // 2) Strict dual-scale inflection point detection (eliminates linear noise & flat-top false positives)
  const isZeroCurvature = maxAbsD2 <= 1e-4;
  const d2NoiseEps = 1e-4 * Math.max(1, maxAbsD2);

  const rawInflXs = isZeroCurvature
    ? []
    : scanFlatBandRoots(
        d2,
        a,
        b,
        lo,
        hi,
        scanCount,
        Math.max(3e-4, 1e-3 * Math.min(maxAbsD2, 40)),
        Math.max(2e-4, 1e-3 * maxAbsD2),
        clusterEps,
        hypothesis,
      );

  const inflectionPoints: InflectionPoint[] = rawInflXs
    .filter((x0) => {
      const y0 = safeEval(fn, x0);
      if (!Number.isFinite(y0) || isNearViolation(x0, hypothesis, 0.04)) return false;
      const barrierGap = safeGap(x0, []);
      const dScale1 = Math.min(Math.max(0.01 * span, 0.02), barrierGap * 0.4);
      const dScale2 = Math.min(Math.max(0.025 * span, 0.05), barrierGap * 0.75);
      if (dScale1 < 1e-3 || dScale2 < 2e-3) return false;

      const checkScale = (delta: number): boolean => {
        if (x0 - delta <= a + 1e-4 || x0 + delta >= b - 1e-4) return false;
        const l = d2(x0 - delta);
        const r = d2(x0 + delta);
        if (!Number.isFinite(l) || !Number.isFinite(r)) return false;
        if (l * r >= 0) return false;
        return Math.min(Math.abs(l), Math.abs(r)) > d2NoiseEps;
      };

      return checkScale(dScale1) && checkScale(dScale2);
    })
    .map((x) => ({ x, y: safeEval(fn, x) }));

  // 3) Mutually exclusive merged annotatedPoints (never duplicate/overlap markers at the same x)
  const mergeTol = Math.max(0.05, span * 0.02);
  const usedInfl = new Set<number>();
  const annotatedPoints: ShapeFeaturePoint[] = [];

  for (const cp of criticalPoints) {
    let matchedInflIdx = -1;
    for (let j = 0; j < inflectionPoints.length; j++) {
      if (usedInfl.has(j)) continue;
      if (Math.abs(inflectionPoints[j].x - cp.x) <= mergeTol) {
        matchedInflIdx = j;
        break;
      }
    }
    if (matchedInflIdx !== -1) usedInfl.add(matchedInflIdx);

    if (cp.kind === 'local_max') {
      annotatedPoints.push({ x: cp.x, y: cp.y, kind: 'local_max', label: '极大' });
    } else if (cp.kind === 'local_min') {
      annotatedPoints.push({ x: cp.x, y: cp.y, kind: 'local_min', label: '极小' });
    } else if (matchedInflIdx !== -1) {
      annotatedPoints.push({ x: cp.x, y: cp.y, kind: 'saddle_inflection', label: '驻点/拐点' });
    } else {
      annotatedPoints.push({ x: cp.x, y: cp.y, kind: 'saddle', label: '驻点' });
    }
  }

  for (let j = 0; j < inflectionPoints.length; j++) {
    if (usedInfl.has(j)) continue;
    const ip = inflectionPoints[j];
    annotatedPoints.push({ x: ip.x, y: ip.y, kind: 'inflection', label: '拐点' });
  }
  annotatedPoints.sort((u, v) => u.x - v.x);

  // Build monotonicity segments across critical points + violation points
  const monoCuts = Array.from(new Set([a, b, ...critXs, ...violXs])).sort((u, v) => u - v);

  const monotonicity: IntervalTag[] = [];
  for (let i = 0; i < monoCuts.length - 1; i++) {
    const from = monoCuts[i];
    const to = monoCuts[i + 1];
    if (to - from < 0.02) continue;
    const midSlope = d1(0.5 * (from + to));
    if (Number.isFinite(midSlope) && Math.abs(midSlope) > 1e-4) {
      monotonicity.push({ from, to, label: midSlope > 0 ? '递增' : '递减' });
    }
  }

  // Build concavity segments across strict inflection points + violation points
  const concavity: IntervalTag[] = [];
  if (!isZeroCurvature) {
    const concCuts = Array.from(
      new Set([a, b, ...inflectionPoints.map((p) => p.x), ...violXs]),
    ).sort((u, v) => u - v);

    for (let i = 0; i < concCuts.length - 1; i++) {
      const from = concCuts[i];
      const to = concCuts[i + 1];
      if (to - from < 0.02) continue;
      const midCurv = d2(0.5 * (from + to));
      if (Number.isFinite(midCurv) && Math.abs(midCurv) > d2NoiseEps) {
        concavity.push({ from, to, label: midCurv > 0 ? '上凹' : '下凹' });
      }
    }
  }

  return {
    criticalPoints,
    inflectionPoints,
    monotonicity,
    concavity,
    isZeroCurvature,
    annotatedPoints,
  };
}
