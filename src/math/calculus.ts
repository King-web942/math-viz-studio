export interface CalculusFunction {
  id: string;
  name: string;
  latex: string;
  derivativeLatex: string;
  f: (x: number) => number;
  df: (x: number) => number;
  xRange: [number, number];
  defaultX0: number;
  defaultCenterY: number;
  defaultDerivativeCenterY: number;
  intuition: string;
}

export interface SecantState {
  x0: number;
  y0: number;
  dx: number;
  x1: number;
  y1: number;
  dy: number;
  tangentSlope: number;
  secantSlope: number;
  absError: number;
  isLimit: boolean;
}

export const CALCULUS_FUNCTIONS: readonly CalculusFunction[] = [
  {
    id: 'cubic',
    name: '三次多项式',
    latex: 'f(x) = \\tfrac{1}{4}x^3 - x + 0.5',
    derivativeLatex: "f'(x) = \\tfrac{3}{4}x^2 - 1",
    f: (x) => 0.25 * x * x * x - x + 0.5,
    df: (x) => 0.75 * x * x - 1,
    xRange: [-3.2, 3.2],
    defaultX0: 0.8,
    defaultCenterY: 0.3,
    defaultDerivativeCenterY: 0.8,
    intuition: '在极值点 x ≈ ±1.15 处切线水平、导函数 f\'(x) 穿过横轴；导数为正时原函数单调递增，为负时单调递减。',
  },
  {
    id: 'quadratic',
    name: '二次函数',
    latex: 'f(x) = \\tfrac{1}{2}x^2 - 1',
    derivativeLatex: "f'(x) = x",
    f: (x) => 0.5 * x * x - 1,
    df: (x) => x,
    xRange: [-3.5, 3.5],
    defaultX0: 1.0,
    defaultCenterY: 0.8,
    defaultDerivativeCenterY: 0,
    intuition: '抛物线的斜率随 x 线性均匀增加，因此其导函数是一条过原点的直线 f\'(x)=x，且割线斜率恰好等于区间中点处的导数值。',
  },
  {
    id: 'exp',
    name: '指数函数',
    latex: 'f(x) = e^{0.5x} - 1',
    derivativeLatex: "f'(x) = 0.5e^{0.5x}",
    f: (x) => Math.exp(0.5 * x) - 1,
    df: (x) => 0.5 * Math.exp(0.5 * x),
    xRange: [-3.5, 3.0],
    defaultX0: 1.0,
    defaultCenterY: 0.9,
    defaultDerivativeCenterY: 1.0,
    intuition: '指数函数的变化率永远与自身当前高度成正比，曲线越向右越陡峭，导函数图像保持相同的指数增长形态。',
  },
  {
    id: 'trig',
    name: '三角复合',
    latex: 'f(x) = \\sin(x) + 0.25\\cos(2x)',
    derivativeLatex: "f'(x) = \\cos(x) - 0.5\\sin(2x)",
    f: (x) => Math.sin(x) + 0.25 * Math.cos(2 * x),
    df: (x) => Math.cos(x) - 0.5 * Math.sin(2 * x),
    xRange: [-4.5, 4.5],
    defaultX0: 0.6,
    defaultCenterY: 0,
    defaultDerivativeCenterY: 0,
    intuition: '周期函数的导数依然是周期函数；观察每个波峰和波谷正下方，导函数值均精准等于 0。',
  },
];

export const LIMIT_EPS = 1e-6;

export function getCalculusFunction(id: string): CalculusFunction {
  return CALCULUS_FUNCTIONS.find((fn) => fn.id === id) ?? CALCULUS_FUNCTIONS[0];
}

export function computeSecantState(
  fn: CalculusFunction,
  x0: number,
  dx: number,
): SecantState {
  const y0 = fn.f(x0);
  const tangentSlope = fn.df(x0);

  if (Math.abs(dx) < LIMIT_EPS) {
    return {
      x0,
      y0,
      dx: 0,
      x1: x0,
      y1: y0,
      dy: 0,
      tangentSlope,
      secantSlope: tangentSlope,
      absError: 0,
      isLimit: true,
    };
  }

  const x1 = x0 + dx;
  const y1 = fn.f(x1);
  const dy = y1 - y0;
  const secantSlope = dy / dx;
  const absError = Math.abs(secantSlope - tangentSlope);

  return {
    x0,
    y0,
    dx,
    x1,
    y1,
    dy,
    tangentSlope,
    secantSlope,
    absError,
    isLimit: false,
  };
}
