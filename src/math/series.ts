import { formatTaylorCoeffMagnitudeLatex } from './expression';

export interface TaylorFunctionDef {
  id: string;
  name: string;
  latex: string;
  centerRange: [number, number];
  defaultCenter: number;
  xRange: [number, number];
  yRange: [number, number];
  f: (x: number) => number;
  /** Returns coefficient c_k = f^(k)(x0) / k! */
  coeff: (x0: number, k: number) => number;
  /** Finite convergence radius around x0, or null if entire (+∞). */
  radius: (x0: number) => number | null;
  note: string;
}

export type FourierWaveId = 'square' | 'sawtooth' | 'triangle';

export interface EpicycleLink {
  order: number;
  freq: number;
  radius: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export interface FourierWaveDef {
  id: FourierWaveId;
  name: string;
  formulaLatex: string;
  target: (t: number) => number;
  harmonics: (numTerms: number) => Array<{ order: number; freq: number; amp: number }>;
  discontinuityT: number;
  idealGibbsPeak: number | null;
  note: string;
}

function factorial(k: number): number {
  let res = 1;
  for (let i = 2; i <= k; i++) res *= i;
  return res;
}

export const TAYLOR_FUNCTIONS: readonly TaylorFunctionDef[] = [
  {
    id: 'sin',
    name: 'sin(x)',
    latex: '\\sin(x)',
    centerRange: [-3.0, 3.0],
    defaultCenter: 0,
    xRange: [-6.5, 6.5],
    yRange: [-2.6, 2.6],
    f: (x) => Math.sin(x),
    coeff: (x0, k) => {
      const m = k % 4;
      const d =
        m === 0
          ? Math.sin(x0)
          : m === 1
            ? Math.cos(x0)
            : m === 2
              ? -Math.sin(x0)
              : -Math.cos(x0);
      return d / factorial(k);
    },
    radius: () => null,
    note: 'sin(x) 为整函数，收敛半径 R = +∞；阶数 N 越大，高次多项式贴合波峰波谷的范围越宽。',
  },
  {
    id: 'cos',
    name: 'cos(x)',
    latex: '\\cos(x)',
    centerRange: [-3.0, 3.0],
    defaultCenter: 0,
    xRange: [-6.5, 6.5],
    yRange: [-2.6, 2.6],
    f: (x) => Math.cos(x),
    coeff: (x0, k) => {
      const m = k % 4;
      const d =
        m === 0
          ? Math.cos(x0)
          : m === 1
            ? -Math.sin(x0)
            : m === 2
              ? -Math.cos(x0)
              : Math.sin(x0);
      return d / factorial(k);
    },
    radius: () => null,
    note: '在 x₀ = 0 处仅含偶次幂，阶数每增加 2 才带来一次显著贴合扩展。',
  },
  {
    id: 'exp',
    name: 'e^x',
    latex: 'e^x',
    centerRange: [-1.5, 1.5],
    defaultCenter: 0,
    xRange: [-4.5, 4.0],
    yRange: [-1.5, 9.0],
    f: (x) => Math.exp(x),
    coeff: (x0, k) => Math.exp(x0) / factorial(k),
    radius: () => null,
    note: '各阶导数在同一点恒相等；负半轴多项式阶数增高时交错震荡并逐步收敛到 0。',
  },
  {
    id: 'ln1p',
    name: 'ln(1+x)',
    latex: '\\ln(1+x)',
    centerRange: [-0.5, 1.5],
    defaultCenter: 0,
    xRange: [-1.8, 3.2],
    yRange: [-2.8, 2.4],
    f: (x) => (x > -1 ? Math.log(1 + x) : Number.NaN),
    coeff: (x0, k) => {
      if (k === 0) return Math.log(1 + x0);
      const sign = k % 2 === 1 ? 1 : -1;
      return sign / (k * Math.pow(1 + x0, k));
    },
    radius: (x0) => Math.abs(x0 + 1),
    note: '奇点位于 x = -1，收敛半径受其限制为 R = |x₀ + 1|；越过右侧边界 x₀ + R 后即使提升阶数 N 也会剧烈发散！',
  },
  {
    id: 'inv1mx',
    name: '1/(1-x)',
    latex: '\\frac{1}{1-x}',
    centerRange: [-1.2, 0.5],
    defaultCenter: 0,
    xRange: [-2.5, 2.2],
    yRange: [-3.5, 5.0],
    f: (x) => (Math.abs(1 - x) < 1e-4 ? Number.NaN : 1 / (1 - x)),
    coeff: (x0, k) => 1 / Math.pow(1 - x0, k + 1),
    radius: (x0) => Math.abs(1 - x0),
    note: '极点在 x = 1，x₀ = 0 时收敛区间为 (-1, 1)；观察左侧边界 x = -1 外侧，阶数 N 越大反而炸开越快。',
  },
];

export function getTaylorFunction(id: string): TaylorFunctionDef {
  return TAYLOR_FUNCTIONS.find((item) => item.id === id) ?? TAYLOR_FUNCTIONS[0];
}

export function evaluateTaylor(
  fn: TaylorFunctionDef,
  x0: number,
  order: number,
  x: number,
): number {
  const n = Math.max(0, Math.min(20, Math.round(order)));
  const dx = x - x0;
  let sum = 0;
  let pow = 1;
  for (let k = 0; k <= n; k++) {
    sum += fn.coeff(x0, k) * pow;
    pow *= dx;
  }
  return sum;
}

export function formatTaylorPolynomialLatex(
  fn: TaylorFunctionDef,
  x0: number,
  order: number,
  maxVisibleTerms = 5,
): string {
  const terms: string[] = [];
  const dxVar =
    Math.abs(x0) < 1e-3
      ? 'x'
      : x0 > 0
        ? `(x - ${x0.toFixed(1)})`
        : `(x + ${(-x0).toFixed(1)})`;

  for (let k = 0; k <= order; k++) {
    const c = fn.coeff(x0, k);
    if (Math.abs(c) < 1e-12) continue;
    const sign = terms.length === 0 ? (c < 0 ? '-' : '') : c < 0 ? ' - ' : ' + ';
    const mag = formatTaylorCoeffMagnitudeLatex(Math.abs(c));
    if (k === 0) {
      terms.push(`${sign}${mag || '0'}`);
    } else if (k === 1) {
      terms.push(`${sign}${mag === '1' ? '' : mag}${dxVar}`);
    } else {
      terms.push(`${sign}${mag === '1' ? '' : mag}${dxVar}^{${k}}`);
    }
    if (terms.length >= maxVisibleTerms && k < order) {
      terms.push(' + \\cdots');
      break;
    }
  }

  return terms.length > 0 ? `P_{${order}}(x) = ${terms.join('')}` : `P_{${order}}(x) = 0`;
}

export const FOURIER_WAVES: readonly FourierWaveDef[] = [
  {
    id: 'square',
    name: '方波',
    formulaLatex: 'S_N(t) = \\frac{4}{\\pi}\\sum_{k=1}^{N}\\frac{\\sin((2k-1)t)}{2k-1}',
    target: (t) => {
      const s = Math.sin(t);
      return s >= 0 ? 1 : -1;
    },
    harmonics: (numTerms) =>
      Array.from({ length: numTerms }, (_, i) => {
        const freq = 2 * i + 1;
        return { order: i + 1, freq, amp: 4 / (Math.PI * freq) };
      }),
    discontinuityT: 0,
    idealGibbsPeak: 1.17898,
    note: '仅含奇次谐波；在 t = 0, ±π 跳变点旁总会出现约 1.179 的过冲（占总跳变高度 2 的 ≈8.95%），称为吉布斯现象。',
  },
  {
    id: 'sawtooth',
    name: '锯齿波',
    formulaLatex: 'S_N(t) = \\frac{2}{\\pi}\\sum_{k=1}^{N}\\frac{(-1)^{k+1}\\sin(kt)}{k}',
    target: (t) => {
      const wrapped = ((((t + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
      return wrapped / Math.PI;
    },
    harmonics: (numTerms) =>
      Array.from({ length: numTerms }, (_, i) => {
        const freq = i + 1;
        const sign = i % 2 === 0 ? 1 : -1;
        return { order: i + 1, freq, amp: (sign * 2) / (Math.PI * freq) };
      }),
    discontinuityT: Math.PI,
    idealGibbsPeak: 1.17898,
    note: '包含全部整数次谐波，系数按 1/k 缓慢衰减；在 t = ±π 处同样呈现显著的吉布斯过冲。',
  },
  {
    id: 'triangle',
    name: '三角波',
    formulaLatex: 'S_N(t) = \\frac{8}{\\pi^2}\\sum_{k=1}^{N}\\frac{(-1)^{k-1}\\sin((2k-1)t)}{(2k-1)^2}',
    target: (t) => (2 / Math.PI) * Math.asin(Math.sin(t)),
    harmonics: (numTerms) =>
      Array.from({ length: numTerms }, (_, i) => {
        const freq = 2 * i + 1;
        const sign = i % 2 === 0 ? 1 : -1;
        return { order: i + 1, freq, amp: (sign * 8) / (Math.PI * Math.PI * freq * freq) };
      }),
    discontinuityT: Math.PI / 2,
    idealGibbsPeak: null,
    note: '三角波自身连续（仅在尖角处不可导），谐波系数按 1/k² 快速衰减，因此仅需几项即可高度逼近且无吉布斯过冲。',
  },
];

export function getFourierWave(id: FourierWaveId): FourierWaveDef {
  return FOURIER_WAVES.find((w) => w.id === id) ?? FOURIER_WAVES[0];
}

export function evaluateFourier(waveId: FourierWaveId, numTerms: number, t: number): number {
  const wave = getFourierWave(waveId);
  const n = Math.max(1, Math.min(40, Math.round(numTerms)));
  let sum = 0;
  for (const h of wave.harmonics(n)) {
    sum += h.amp * Math.sin(h.freq * t);
  }
  return sum;
}

export function computeEpicycles(
  waveId: FourierWaveId,
  numTerms: number,
  t: number,
): EpicycleLink[] {
  const wave = getFourierWave(waveId);
  const n = Math.max(1, Math.min(40, Math.round(numTerms)));
  const links: EpicycleLink[] = [];
  let x = 0;
  let y = 0;

  for (const h of wave.harmonics(n)) {
    const startX = x;
    const startY = y;
    x += h.amp * Math.cos(h.freq * t);
    y += h.amp * Math.sin(h.freq * t);
    links.push({
      order: h.order,
      freq: h.freq,
      radius: Math.abs(h.amp),
      startX,
      startY,
      endX: x,
      endY: y,
    });
  }

  return links;
}

export function computeGibbsPeak(waveId: FourierWaveId, numTerms: number): number {
  const wave = getFourierWave(waveId);
  const center = wave.discontinuityT;
  const span = 0.6;
  const samples = 400;
  let maxAbs = 0;

  for (let i = 0; i <= samples; i++) {
    const t = center - span + (i / samples) * (2 * span);
    const val = Math.abs(evaluateFourier(waveId, numTerms, t));
    if (val > maxAbs) maxAbs = val;
  }
  return maxAbs;
}
