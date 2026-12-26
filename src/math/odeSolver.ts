/**
 * Pure TypeScript ODE Solver Kernel:
 * 1) 1st-order slope field & bidirectional RK4 with finite-time blow-up protection.
 * 2) 2nd-order damped harmonic oscillator analytical solver with exact radical/complex roots.
 */
import { formatExactLatex } from './exactSymbolic';

export interface Ode1Preset {
  id: string;
  label: string;
  expr: string;
  defaultSeeds: ReadonlyArray<{ x: number; y: number }>;
  hint: string;
}

export const ODE1_PRESETS: readonly Ode1Preset[] = [
  {
    id: 'logistic',
    label: '逻辑斯蒂',
    expr: 'a*y*(1 - y/3)',
    defaultSeeds: [
      { x: -3, y: 0.4 },
      { x: -3, y: 1.5 },
      { x: -3, y: 4.0 },
    ],
    hint: '平衡解 y = 0（不稳定）与 y = 3（稳定环境容量）',
  },
  {
    id: 'exp_growth',
    label: '指数增长',
    expr: 'a*y',
    defaultSeeds: [
      { x: 0, y: 1 },
      { x: 0, y: -0.8 },
    ],
    hint: '解析通解 y = C·eᵃˣ，调节参数 a 观察增长与衰减',
  },
  {
    id: 'circle_family',
    label: '同心圆族',
    expr: '-x/y',
    defaultSeeds: [
      { x: 0, y: 2 },
      { x: 0, y: -2 },
      { x: 0, y: 3.2 },
    ],
    hint: '满足 x² + y² = R²，在 y = 0 处斜率铅直',
  },
  {
    id: 'blowup_y2',
    label: '爆破 y²',
    expr: 'y^2',
    defaultSeeds: [
      { x: 0, y: 1 },
      { x: -1, y: 0.5 },
    ],
    hint: '有限时间爆破：从 (0, 1) 出发在 x → 1⁻ 时发散至 +∞（已自动截断）',
  },
  {
    id: 'forced_decay',
    label: '受迫衰减',
    expr: 'sin(x) - 0.5*y',
    defaultSeeds: [
      { x: -4, y: 2.5 },
      { x: -4, y: -2.0 },
    ],
    hint: '任意初值轨迹最终都收敛到同一周期稳态解',
  },
];

export interface SlopeSegment {
  x: number;
  y: number;
  dx: number;
  dy: number;
  slope: number;
}

export function sampleSlopeField(
  f: (x: number, y: number) => number,
  bounds: { xMin: number; xMax: number; yMin: number; yMax: number },
  cols = 22,
  rows = 16,
): SlopeSegment[] {
  const out: SlopeSegment[] = [];
  const stepX = (bounds.xMax - bounds.xMin) / Math.max(1, cols);
  const stepY = (bounds.yMax - bounds.yMin) / Math.max(1, rows);
  const segLen = Math.min(stepX, stepY) * 0.62;

  for (let i = 0; i <= cols; i++) {
    const x = bounds.xMin + (i + 0.0) * stepX;
    for (let j = 0; j <= rows; j++) {
      const y = bounds.yMin + (j + 0.0) * stepY;
      const s = f(x, y);
      if (!Number.isFinite(s) || Math.abs(s) > 1e5) continue;
      const norm = Math.hypot(1, s);
      const ux = 1 / norm;
      const uy = s / norm;
      out.push({
        x,
        y,
        dx: ux * segLen * 0.5,
        dy: uy * segLen * 0.5,
        slope: s,
      });
    }
  }
  return out;
}

export interface OdeTrajectory {
  points: Array<{ x: number; y: number }>;
  hitBlowupForward: boolean;
  hitBlowupBackward: boolean;
}

export interface OdeRK4Options {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  step?: number;
  maxSteps?: number;
}

function stepRK4Single(
  f: (x: number, y: number) => number,
  x: number,
  y: number,
  h: number,
): { yNext: number; ok: boolean; maxSlope: number } {
  const k1 = f(x, y);
  if (!Number.isFinite(k1) || Math.abs(k1) > 1e4) {
    return { yNext: Number.NaN, ok: false, maxSlope: Math.abs(k1) };
  }
  const k2 = f(x + 0.5 * h, y + 0.5 * h * k1);
  if (!Number.isFinite(k2) || Math.abs(k2) > 1e4) {
    return { yNext: Number.NaN, ok: false, maxSlope: Math.abs(k2) };
  }
  const k3 = f(x + 0.5 * h, y + 0.5 * h * k2);
  if (!Number.isFinite(k3) || Math.abs(k3) > 1e4) {
    return { yNext: Number.NaN, ok: false, maxSlope: Math.abs(k3) };
  }
  const k4 = f(x + h, y + h * k3);
  if (!Number.isFinite(k4) || Math.abs(k4) > 1e4) {
    return { yNext: Number.NaN, ok: false, maxSlope: Math.abs(k4) };
  }

  const maxSlope = Math.max(Math.abs(k1), Math.abs(k2), Math.abs(k3), Math.abs(k4));
  const yNext = y + (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
  if (!Number.isFinite(yNext)) {
    return { yNext: Number.NaN, ok: false, maxSlope };
  }
  return { yNext, ok: true, maxSlope };
}

function integrateOneDirection(
  f: (x: number, y: number) => number,
  x0: number,
  y0: number,
  dir: 1 | -1,
  opts: OdeRK4Options,
): { pts: Array<{ x: number; y: number }>; blowup: boolean } {
  const baseH = opts.step ?? 0.025;
  const maxSteps = opts.maxSteps ?? 900;
  const yPad = (opts.yMax - opts.yMin) * 0.35 + 1.5;
  const yLo = opts.yMin - yPad;
  const yHi = opts.yMax + yPad;
  const maxStepJump = Math.max(1.5, (opts.yMax - opts.yMin) * 0.35);

  const pts: Array<{ x: number; y: number }> = [];
  let x = x0;
  let y = y0;
  let blowup = false;

  for (let i = 0; i < maxSteps; i++) {
    if ((dir === 1 && x >= opts.xMax) || (dir === -1 && x <= opts.xMin)) break;

    const curSlope = f(x, y);
    if (!Number.isFinite(curSlope) || Math.abs(curSlope) > 1e4) {
      blowup = true;
      break;
    }

    // Adaptive substepping in steep regions to preserve accuracy near blow-up
    const hMag = Math.abs(curSlope) > 8 ? Math.max(0.002, baseH / Math.min(12, Math.abs(curSlope) / 2)) : baseH;
    const h = dir * hMag;
    const res = stepRK4Single(f, x, y, h);
    if (!res.ok || res.yNext < yLo || res.yNext > yHi || Math.abs(res.yNext - y) > maxStepJump) {
      if (!res.ok || res.maxSlope > 120 || res.yNext < yLo || res.yNext > yHi) {
        blowup = true;
      }
      break;
    }

    x += h;
    y = res.yNext;
    pts.push({ x, y });
  }

  return { pts, blowup };
}

/**
 * Bidirectional 4th-order Runge-Kutta integrator with strict blow-up/overflow truncation.
 */
export function integrateOdeRK4(
  f: (x: number, y: number) => number,
  x0: number,
  y0: number,
  opts: OdeRK4Options,
): OdeTrajectory {
  if (!Number.isFinite(x0) || !Number.isFinite(y0)) {
    return { points: [], hitBlowupForward: false, hitBlowupBackward: false };
  }
  const back = integrateOneDirection(f, x0, y0, -1, opts);
  const fwd = integrateOneDirection(f, x0, y0, 1, opts);
  const points = [...back.pts.reverse(), { x: x0, y: y0 }, ...fwd.pts];
  return {
    points,
    hitBlowupForward: fwd.blowup,
    hitBlowupBackward: back.blowup,
  };
}

// =========================================================================
// 2nd-Order Damped Harmonic Oscillator: m*y'' + c*y' + k*y = 0
// =========================================================================

export type DampingRegime = 'undamped' | 'underdamped' | 'critical' | 'overdamped';

export interface DampingPreset {
  id: DampingRegime;
  label: string;
  m: number;
  c: number;
  k: number;
  y0: number;
  v0: number;
}

export const DAMPING_PRESETS: readonly DampingPreset[] = [
  { id: 'undamped', label: '无阻尼', m: 1, c: 0, k: 4, y0: 1.5, v0: 0 },
  { id: 'underdamped', label: '欠阻尼', m: 1, c: 0.8, k: 4, y0: 1.5, v0: 0 },
  { id: 'critical', label: '临界阻尼', m: 1, c: 4, k: 4, y0: 1.5, v0: 0 },
  { id: 'overdamped', label: '过阻尼', m: 1, c: 4, k: 2, y0: 1.5, v0: 0 },
];

export interface OscillatorSolution {
  regime: DampingRegime;
  regimeLabel: string;
  discriminant: number;
  discriminantLatex: string;
  charEqLatex: string;
  rootsLatex: string;
  solutionLatex: string;
  evalAt: (t: number) => { y: number; v: number };
  envelopeAt: ((t: number) => number) | null;
}

function intGcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

function intLcm(a: number, b: number): number {
  const x = Math.abs(Math.round(a));
  const y = Math.abs(Math.round(b));
  if (x === 0 || y === 0) return 0;
  return Math.round((x / intGcd(x, y)) * y);
}

function extractSquareFactor(nRaw: number): { out: number; rad: number } {
  let n = Math.abs(Math.round(nRaw));
  if (n <= 1) return { out: n, rad: 1 };
  let out = 1;
  let d = 2;
  while (d * d <= n) {
    while (n % (d * d) === 0) {
      out *= d;
      n = Math.round(n / (d * d));
    }
    d += d === 2 ? 1 : 2;
  }
  return { out, rad: n };
}

function decimalToRational(val: number, maxDenom = 1000, tol = 1e-7): { num: number; den: number } | null {
  if (!Number.isFinite(val)) return null;
  if (Math.abs(val) < tol) return { num: 0, den: 1 };
  for (let den = 1; den <= maxDenom; den++) {
    const num = Math.round(val * den);
    if (Math.abs(val - num / den) < tol) {
      const g = intGcd(num, den);
      return { num: Math.round(num / g), den: Math.round(den / g) };
    }
  }
  return null;
}

function formatSignedRationalLatex(num: number, den: number): string {
  if (num === 0) return '0';
  const g = intGcd(num, den);
  const sn = Math.round(num / g);
  const sd = Math.round(den / g);
  if (sd === 1) return String(sn);
  const sign = sn < 0 ? '-' : '';
  return `${sign}\\frac{${Math.abs(sn)}}{${sd}}`;
}

function formatRadTerm(coeff: number, rad: number): string {
  if (rad === 1) return String(coeff);
  return coeff === 1 ? `\\sqrt{${rad}}` : `${coeff}\\sqrt{${rad}}`;
}

function formatCleanNumber(val: number): string {
  if (!Number.isFinite(val)) return '0';
  if (Math.abs(val) < 1e-9) return '0';
  const r = Number(val.toFixed(4));
  return String(r);
}

function formatUnsignedRationalRadicalLatex(coeff: number, rad: number, den: number): string {
  const g = intGcd(coeff, den);
  const q = Math.round(coeff / g);
  const d = Math.round(den / g);
  const numLatex = formatRadTerm(q, rad);
  return d === 1 ? numLatex : `\\frac{${numLatex}}{${d}}`;
}

function formatCoeffTerm(val: number, sym: string): string {
  if (Math.abs(val - 1) < 1e-6) return sym;
  return `${formatCleanNumber(val)}${sym}`;
}

export function solveDampedOscillator(
  mRaw: number,
  cRaw: number,
  kRaw: number,
  y0: number,
  v0: number,
): OscillatorSolution {
  const m = Math.max(0.1, mRaw);
  const c = Math.max(0, cRaw);
  const k = Math.max(0.1, kRaw);
  const deltaRaw = c * c - 4 * m * k;
  const delta = Math.abs(deltaRaw) < 1e-9 ? 0 : deltaRaw;

  const mStr = Math.abs(m - 1) < 1e-6 ? '' : formatCleanNumber(m);
  const cTerm = c <= 1e-6 ? '' : ` + ${formatCoeffTerm(c, '\\lambda')}`;
  const kTerm = ` + ${formatCleanNumber(k)}`;
  const charEqLatex = `${mStr}\\lambda^2${cTerm}${kTerm} = 0`;

  // Exact integer quadratic clearing denominators: A*λ² + B*λ + C = 0
  const mRat = decimalToRational(m);
  const cRat = decimalToRational(c);
  const kRat = decimalToRational(k);

  let exactQuad: { A: number; B: number; C: number; D: number } | null = null;
  let discriminantLatex = formatCleanNumber(Number(delta.toFixed(2)));

  if (mRat && cRat && kRat) {
    // Exact Δ = c² - 4mk
    const dNumRaw = cRat.num * cRat.num * mRat.den * kRat.den - 4 * mRat.num * kRat.num * cRat.den * cRat.den;
    const dDenRaw = cRat.den * cRat.den * mRat.den * kRat.den;
    if (Number.isSafeInteger(dNumRaw) && Number.isSafeInteger(dDenRaw)) {
      const dg = intGcd(dNumRaw, dDenRaw);
      const dn = Math.round(dNumRaw / dg);
      const dd = Math.round(dDenRaw / dg);
      if (dd === 1) {
        discriminantLatex = String(dn);
      } else if (dd <= 100) {
        discriminantLatex = `${formatSignedRationalLatex(dn, dd)} = ${formatCleanNumber(delta)}`;
      }
    }

    const commonDen = intLcm(intLcm(mRat.den, cRat.den), kRat.den);
    if (commonDen > 0 && commonDen <= 1000) {
      let A = Math.round((mRat.num * commonDen) / mRat.den);
      let B = Math.round((cRat.num * commonDen) / cRat.den);
      let C = Math.round((kRat.num * commonDen) / kRat.den);
      const gAll = intGcd(intGcd(A, B), C);
      A = Math.round(A / gAll);
      B = Math.round(B / gAll);
      C = Math.round(C / gAll);
      const D = B * B - 4 * A * C;
      if (Number.isSafeInteger(A) && Number.isSafeInteger(B) && Number.isSafeInteger(C) && Number.isSafeInteger(D)) {
        exactQuad = { A, B, C, D };
      }
    }
  }

  // Case 1: Undamped (c = 0)
  if (c <= 1e-6) {
    const omega0 = Math.sqrt(k / m);
    const c1 = y0;
    const c2 = v0 / omega0;
    const amp = Math.hypot(c1, c2);
    let wLatex = formatExactLatex(omega0, 2);
    let rootsLatex = `\\lambda_{1,2} = \\pm ${wLatex === '1' ? '' : wLatex}i`;

    if (exactQuad) {
      const { A, C } = exactQuad;
      const { out, rad } = extractSquareFactor(A * C);
      const g = intGcd(out, A);
      const q = Math.round(out / g);
      const d = Math.round(A / g);
      if (d <= 100 && rad <= 500) {
        wLatex = d === 1 ? formatRadTerm(q, rad) : `\\frac{${formatRadTerm(q, rad)}}{${d}}`;
        const wShow = wLatex === '1' ? '' : wLatex;
        const needsApprox = rad > 1 || d > 1;
        rootsLatex = needsApprox
          ? `\\lambda_{1,2} = \\pm ${wShow}i \\approx \\pm ${omega0.toFixed(2)}i`
          : `\\lambda_{1,2} = \\pm ${wShow}i`;
      }
    }

    const wSol = omega0.toFixed(2) === '1.00' ? '' : formatCleanNumber(omega0);
    const exactSimpleW = !wLatex.includes('\\frac') && (!wLatex.includes('\\sqrt') || exactQuad !== null);
    const wArg = exactSimpleW && wLatex.length <= 12 ? (wLatex === '1' ? '' : wLatex) : wSol;
    return {
      regime: 'undamped',
      regimeLabel: '无阻尼简谐振动',
      discriminant: delta,
      discriminantLatex,
      charEqLatex,
      rootsLatex,
      solutionLatex: `y(t) = ${formatExactLatex(c1, 2)}\\cos(${wArg}t)${
        Math.abs(c2) < 1e-4
          ? ''
          : `${c2 >= 0 ? ' + ' : ' - '}${formatExactLatex(Math.abs(c2), 2)}\\sin(${wArg}t)`
      }`,
      evalAt: (t) => ({
        y: c1 * Math.cos(omega0 * t) + c2 * Math.sin(omega0 * t),
        v: -c1 * omega0 * Math.sin(omega0 * t) + c2 * omega0 * Math.cos(omega0 * t),
      }),
      envelopeAt: amp > 1e-5 ? () => amp : null,
    };
  }

  // Case 2: Underdamped (Δ < 0)
  if (delta < -1e-5) {
    const alpha = c / (2 * m);
    const omegaD = Math.sqrt(-delta) / (2 * m);
    const c1 = y0;
    const c2 = (v0 + alpha * y0) / omegaD;
    const amp = Math.hypot(c1, c2);

    let rootsLatex = `\\lambda_{1,2} \\approx ${(-alpha).toFixed(2)} \\pm ${omegaD.toFixed(2)}i`;
    let aExp = (-alpha).toFixed(2);
    let wArg = omegaD.toFixed(2);
    let isExactSol = false;

    if (exactQuad && exactQuad.D < 0) {
      const { A, B, D } = exactQuad;
      const twoA = 2 * A;
      const { out, rad } = extractSquareFactor(-D);
      const rg = intGcd(B, twoA);
      const realDen = Math.round(twoA / rg);
      const realNum = -Math.round(B / rg);
      const ig = intGcd(out, twoA);
      const imagDen = Math.round(twoA / ig);
      const imagNum = Math.round(out / ig);

      if (realDen <= 100 && imagDen <= 100 && rad <= 500) {
        const realL = formatSignedRationalLatex(realNum, realDen);
        const imagMagL = formatUnsignedRationalRadicalLatex(imagNum, rad, imagDen);
        const imagPart = imagMagL === '1' ? 'i' : `${imagMagL}i`;
        rootsLatex = `\\lambda_{1,2} = ${realL} \\pm ${imagPart} \\approx ${(-alpha).toFixed(2)} \\pm ${omegaD.toFixed(2)}i`;
        if (realDen === 1 && imagDen === 1 && rad <= 50) {
          aExp = realL;
          wArg = imagMagL === '1' ? '' : imagMagL;
          isExactSol = true;
        }
      }
    }

    const eqSign = isExactSol ? '=' : '\\approx';
    return {
      regime: 'underdamped',
      regimeLabel: '欠阻尼衰减振荡',
      discriminant: delta,
      discriminantLatex,
      charEqLatex,
      rootsLatex,
      solutionLatex: `y(t) ${eqSign} e^{${aExp}t}\\left(${c1.toFixed(2)}\\cos(${wArg}t)${
        c2 >= 0 ? ' + ' : ' - '
      }${Math.abs(c2).toFixed(2)}\\sin(${wArg}t)\\right)`,
      evalAt: (t) => {
        const expT = Math.exp(-alpha * t);
        const ct = Math.cos(omegaD * t);
        const st = Math.sin(omegaD * t);
        const y = expT * (c1 * ct + c2 * st);
        const v = expT * ((-alpha * c1 + c2 * omegaD) * ct + (-alpha * c2 - c1 * omegaD) * st);
        return { y, v };
      },
      envelopeAt: (t) => amp * Math.exp(-alpha * t),
    };
  }

  // Case 3: Critical damping (Δ = 0)
  if (Math.abs(delta) <= 1e-5) {
    const r = -c / (2 * m);
    const c1 = y0;
    const c2 = v0 - r * y0;
    let rL = r.toFixed(2);
    let rootsLatex = `\\lambda_1 = \\lambda_2 \\approx ${rL}`;
    let isExactSol = false;

    if (exactQuad) {
      const twoA = 2 * exactQuad.A;
      const g = intGcd(exactQuad.B, twoA);
      const rn = -Math.round(exactQuad.B / g);
      const rd = Math.round(twoA / g);
      if (rd <= 100) {
        rL = formatSignedRationalLatex(rn, rd);
        rootsLatex =
          rd === 1
            ? `\\lambda_1 = \\lambda_2 = ${rL}`
            : `\\lambda_1 = \\lambda_2 = ${rL} \\approx ${r.toFixed(2)}`;
        if (rd === 1) isExactSol = true;
      }
    }

    const eqSign = isExactSol ? '=' : '\\approx';
    return {
      regime: 'critical',
      regimeLabel: '临界阻尼（最快无振荡回稳）',
      discriminant: 0,
      discriminantLatex: '0',
      charEqLatex,
      rootsLatex,
      solutionLatex: `y(t) ${eqSign} (${c1.toFixed(2)}${c2 >= 0 ? ' + ' : ' - '}${Math.abs(c2).toFixed(2)}t)e^{${rL}t}`,
      evalAt: (t) => {
        const expT = Math.exp(r * t);
        return {
          y: (c1 + c2 * t) * expT,
          v: (c2 + r * (c1 + c2 * t)) * expT,
        };
      },
      envelopeAt: null,
    };
  }

  // Case 4: Overdamped (Δ > 0): two distinct real negative roots
  const sqrtD = Math.sqrt(delta);
  const r1 = (-c + sqrtD) / (2 * m);
  const r2 = (-c - sqrtD) / (2 * m);
  const denom = r1 - r2;
  const c1 = (v0 - r2 * y0) / denom;
  const c2 = y0 - c1;

  let rootsLatex = `\\lambda_1 \\approx ${r1.toFixed(3)},\\ \\lambda_2 \\approx ${r2.toFixed(3)}`;
  let solutionLatex = `y(t) \\approx ${c1.toFixed(2)}e^{${r1.toFixed(2)}t}${
    c2 >= 0 ? ' + ' : ' - '
  }${Math.abs(c2).toFixed(2)}e^{${r2.toFixed(2)}t}`;

  if (exactQuad && exactQuad.D > 0) {
    const { A, B, D } = exactQuad;
    const twoA = 2 * A;
    const { out, rad } = extractSquareFactor(D);

    if (rad === 1) {
      // Exact rational roots
      const n1 = -B + out;
      const n2 = -B - out;
      const g1 = intGcd(n1, twoA);
      const g2 = intGcd(n2, twoA);
      const d1 = Math.round(twoA / g1);
      const d2 = Math.round(twoA / g2);
      if (d1 <= 100 && d2 <= 100) {
        const l1 = formatSignedRationalLatex(Math.round(n1 / g1), d1);
        const l2 = formatSignedRationalLatex(Math.round(n2 / g2), d2);
        rootsLatex =
          d1 === 1 && d2 === 1
            ? `\\lambda_1 = ${l1},\\ \\lambda_2 = ${l2}`
            : `\\lambda_1 = ${l1},\\ \\lambda_2 = ${l2} \\approx ${r1.toFixed(2)},\\ ${r2.toFixed(2)}`;
        if (d1 === 1 && d2 === 1) {
          solutionLatex = `y(t) = ${c1.toFixed(2)}e^{${l1}t}${
            c2 >= 0 ? ' + ' : ' - '
          }${Math.abs(c2).toFixed(2)}e^{${l2}t}`;
        }
      }
    } else {
      const g = intGcd(intGcd(B, out), twoA);
      const p = -Math.round(B / g);
      const q = Math.round(out / g);
      const den = Math.round(twoA / g);
      if (den <= 100 && rad <= 500) {
        const radTerm = formatRadTerm(q, rad);
        rootsLatex =
          den === 1
            ? `\\lambda_{1,2} = ${p} \\pm ${radTerm} \\approx ${r1.toFixed(2)},\\ ${r2.toFixed(2)}`
            : `\\lambda_{1,2} = \\frac{${p} \\pm ${radTerm}}{${den}} \\approx ${r1.toFixed(2)},\\ ${r2.toFixed(2)}`;
        if (den === 1 && rad <= 50) {
          const r1Exp = `(${p}+${radTerm})`;
          const r2Exp = `(${p}-${radTerm})`;
          solutionLatex = `y(t) = ${c1.toFixed(2)}e^{${r1Exp}t}${
            c2 >= 0 ? ' + ' : ' - '
          }${Math.abs(c2).toFixed(2)}e^{${r2Exp}t}`;
        }
      }
    }
  }

  return {
    regime: 'overdamped',
    regimeLabel: '过阻尼单调衰减',
    discriminant: delta,
    discriminantLatex,
    charEqLatex,
    rootsLatex,
    solutionLatex,
    evalAt: (t) => {
      const e1 = Math.exp(r1 * t);
      const e2 = Math.exp(r2 * t);
      return {
        y: c1 * e1 + c2 * e2,
        v: c1 * r1 * e1 + c2 * r2 * e2,
      };
    },
    envelopeAt: null,
  };
}

export interface OscillatorSample {
  t: number;
  y: number;
  v: number;
  env: number | null;
}

export function sampleOscillator(
  sol: OscillatorSolution,
  tMax = 10,
  steps = 280,
): OscillatorSample[] {
  const out: OscillatorSample[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (tMax * i) / steps;
    const { y, v } = sol.evalAt(t);
    out.push({
      t,
      y,
      v,
      env: sol.envelopeAt ? sol.envelopeAt(t) : null,
    });
  }
  return out;
}
