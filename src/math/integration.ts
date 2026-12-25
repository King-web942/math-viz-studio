export type RiemannMethod = 'left' | 'right' | 'midpoint' | 'trapezoid';

export interface IntegrationFunction {
  id: string;
  name: string;
  latex: string;
  antiderivativeLatex: string | null;
  f: (x: number) => number;
  exactF?: (x: number) => number;
  domain: [number, number];
  defaultA: number;
  defaultB: number;
  defaultX: number;
  yCenter: number;
  fyCenter: number;
}

export interface RiemannSlice {
  x0: number;
  x1: number;
  sampleX: number;
  height: number;
  y0: number;
  y1: number;
  signedArea: number;
}

export interface RiemannResult {
  slices: RiemannSlice[];
  sum: number;
  exact: number;
  absError: number;
}

export interface FtcState {
  a: number;
  x: number;
  dx: number;
  Fx: number;
  FxPlusDx: number;
  deltaF: number;
  avgRate: number;
  fx: number;
  absDiff: number;
}

export const INTEGRATION_FUNCTIONS: readonly IntegrationFunction[] = [
  {
    id: 'cubic_wave',
    name: '三次波浪',
    latex: 'f(x) = \\tfrac{1}{4}x^3 - x + 1.2',
    antiderivativeLatex: 'F(x) = \\left[\\tfrac{1}{16}t^4 - \\tfrac{1}{2}t^2 + 1.2t\\right]_a^x',
    f: (x) => 0.25 * x * x * x - x + 1.2,
    exactF: (x) => 0.0625 * x * x * x * x - 0.5 * x * x + 1.2 * x,
    domain: [-2.8, 3.2],
    defaultA: -1.8,
    defaultB: 2.2,
    defaultX: 0.8,
    yCenter: 1.0,
    fyCenter: 1.5,
  },
  {
    id: 'sine_arch',
    name: '正弦拱波',
    latex: 'f(x) = \\sin(x) + 0.6',
    antiderivativeLatex: 'F(x) = \\left[-\\cos(t) + 0.6t\\right]_a^x',
    f: (x) => Math.sin(x) + 0.6,
    exactF: (x) => -Math.cos(x) + 0.6 * x,
    domain: [-Math.PI / 2, Math.PI * 2],
    defaultA: Math.PI / 2,
    defaultB: (3 * Math.PI) / 2,
    defaultX: (2 * Math.PI) / 3,
    yCenter: 0.6,
    fyCenter: 1.8,
  },
  {
    id: 'quadratic',
    name: '二次抛物线',
    latex: 'f(x) = 0.35x^2 + 0.25',
    antiderivativeLatex: 'F(x) = \\left[\\tfrac{0.35}{3}t^3 + 0.25t\\right]_a^x',
    f: (x) => 0.35 * x * x + 0.25,
    exactF: (x) => (0.35 / 3) * x * x * x + 0.25 * x,
    domain: [-2.5, 3.2],
    defaultA: -1.5,
    defaultB: 2.5,
    defaultX: 1.2,
    yCenter: 1.4,
    fyCenter: 1.6,
  },
  {
    id: 'decay_osc',
    name: '衰减振荡',
    latex: 'f(x) = e^{-0.25x}\\cos(2x) + 0.8',
    antiderivativeLatex: null,
    f: (x) => Math.exp(-0.25 * x) * Math.cos(2 * x) + 0.8,
    domain: [0, Math.PI * 2],
    defaultA: 0,
    defaultB: (4 * Math.PI) / 3,
    defaultX: (2 * Math.PI) / 3,
    yCenter: 0.9,
    fyCenter: 1.8,
  },
];

export function getIntegrationFunction(id: string): IntegrationFunction {
  return INTEGRATION_FUNCTIONS.find((item) => item.id === id) ?? INTEGRATION_FUNCTIONS[0];
}

function compositeSimpson(f: (x: number) => number, a: number, b: number, intervals = 200): number {
  if (Math.abs(b - a) < 1e-12) return 0;
  const n = intervals % 2 === 0 ? intervals : intervals + 1;
  const h = (b - a) / n;
  let sum = f(a) + f(b);
  for (let i = 1; i < n; i++) {
    sum += (i % 2 === 0 ? 2 : 4) * f(a + i * h);
  }
  return (sum * h) / 3;
}

export function computeExactIntegral(fn: IntegrationFunction, a: number, b: number): number {
  if (fn.exactF) {
    return fn.exactF(b) - fn.exactF(a);
  }
  return compositeSimpson(fn.f, a, b, 240);
}

export function computeRiemannSum(
  fn: IntegrationFunction,
  a: number,
  b: number,
  rawN: number,
  method: RiemannMethod,
): RiemannResult {
  const n = Math.max(1, Math.min(200, Math.round(rawN)));
  const dx = (b - a) / n;
  const slices: RiemannSlice[] = [];
  let sum = 0;

  for (let i = 0; i < n; i++) {
    const x0 = a + i * dx;
    const x1 = x0 + dx;
    const y0 = fn.f(x0);
    const y1 = fn.f(x1);
    let sampleX = x0;
    let height = y0;
    let signedArea = 0;

    if (method === 'left') {
      sampleX = x0;
      height = y0;
      signedArea = y0 * dx;
    } else if (method === 'right') {
      sampleX = x1;
      height = y1;
      signedArea = y1 * dx;
    } else if (method === 'midpoint') {
      sampleX = 0.5 * (x0 + x1);
      height = fn.f(sampleX);
      signedArea = height * dx;
    } else {
      sampleX = 0.5 * (x0 + x1);
      height = 0.5 * (y0 + y1);
      signedArea = height * dx;
    }

    sum += signedArea;
    slices.push({ x0, x1, sampleX, height, y0, y1, signedArea });
  }

  const exact = computeExactIntegral(fn, a, b);
  return {
    slices,
    sum,
    exact,
    absError: Math.abs(sum - exact),
  };
}

export function computeFtcState(
  fn: IntegrationFunction,
  a: number,
  x: number,
  dx: number,
): FtcState {
  const safeDx = Math.max(1e-4, Math.abs(dx));
  const Fx = computeExactIntegral(fn, a, x);
  const FxPlusDx = computeExactIntegral(fn, a, x + safeDx);
  const deltaF = FxPlusDx - Fx;
  const avgRate = deltaF / safeDx;
  const fx = fn.f(x);
  return {
    a,
    x,
    dx: safeDx,
    Fx,
    FxPlusDx,
    deltaF,
    avgRate,
    fx,
    absDiff: Math.abs(avgRate - fx),
  };
}
