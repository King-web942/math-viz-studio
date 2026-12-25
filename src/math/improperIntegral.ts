export type PTestKind = 'infinite' | 'singular';

export interface PIntegralState {
  kind: PTestKind;
  p: number;
  limitParam: number; // M for infinite [1, M], epsilon for singular [eps, 1]
  partialValue: number;
  converges: boolean;
  exactLimit: number | null;
}

export interface SubstitutionSlice {
  index: number;
  x0: number;
  x1: number;
  u0: number;
  u1: number;
  dx: number;
  du: number;
  areaX: number;
  areaU: number;
  jacobianMid: number;
  midX: number;
  midU: number;
}

export interface SubstitutionCase {
  id: string;
  name: string;
  xDomain: [number, number];
  uDomain: [number, number];
  /** Active finite slice window in u-coordinates for visual clarity. */
  uSliceWindow: [number, number];
  totalExact: number;
  totalLatex: string;
  transformLatex: string;
  fLatex: string;
  gLatex: string;
  jacobianLatex: string;
  note: string;
  f: (x: number) => number;
  g: (u: number) => number;
  xFromU: (u: number) => number;
  uFromX: (x: number) => number;
  jacobianFromU: (u: number) => number;
  /** Exact antiderivative of f(x) in x. */
  Fx: (x: number) => number;
  /** Exact antiderivative of g(u) in u. */
  Gu: (u: number) => number;
}

const P_ONE_EPS = 1e-4;

export function computePIntegralState(
  kind: PTestKind,
  rawP: number,
  rawLimitParam: number,
): PIntegralState {
  const p = Math.max(0.15, Math.min(3.0, rawP));
  const isOne = Math.abs(p - 1) < P_ONE_EPS;

  if (kind === 'infinite') {
    const M = Math.max(1.01, rawLimitParam);
    const partialValue = isOne
      ? Math.log(M)
      : (Math.pow(M, 1 - p) - 1) / (1 - p);
    const converges = p > 1 + P_ONE_EPS;
    return {
      kind,
      p,
      limitParam: M,
      partialValue,
      converges,
      exactLimit: converges ? 1 / (p - 1) : null,
    };
  }

  // Singular integral ∫_ε^1 x^(-p) dx
  const eps = Math.max(1e-4, Math.min(0.99, rawLimitParam));
  const partialValue = isOne
    ? -Math.log(eps)
    : (1 - Math.pow(eps, 1 - p)) / (1 - p);
  const converges = p < 1 - P_ONE_EPS;
  return {
    kind,
    p,
    limitParam: eps,
    partialValue,
    converges,
    exactLimit: converges ? 1 / (1 - p) : null,
  };
}

export const SUBSTITUTION_CASES: readonly SubstitutionCase[] = [
  {
    id: 'inv_arctan',
    name: '倒数换元 1/(1+x²)',
    xDomain: [1, 10],
    uDomain: [0, 1],
    uSliceWindow: [0.1, 1.0],
    totalExact: Math.PI / 4,
    totalLatex: '\\int_1^{+\\infty} \\frac{1}{1+x^2}\\,dx = \\int_0^1 \\frac{1}{1+u^2}\\,du = \\frac{\\pi}{4}',
    transformLatex: 'u = \\tfrac{1}{x},\\quad dx = -\\tfrac{1}{u^2}\\,du',
    fLatex: 'f(x) = \\frac{1}{1+x^2}',
    gLatex: 'g(u) = \\frac{1}{1+u^2}',
    jacobianLatex: '\\left|\\frac{dx}{du}\\right| = \\frac{1}{u^2}',
    note: '将无穷区间 [1, +∞) 压缩进有限区间 (0, 1]；越靠右侧宽大的 x 微元，在 u=0 附近被压缩得越窄，但高度被雅可比因子 1/u² 等比放大。',
    f: (x) => 1 / (1 + x * x),
    g: (u) => 1 / (1 + u * u),
    xFromU: (u) => 1 / Math.max(1e-4, u),
    uFromX: (x) => 1 / Math.max(1e-4, x),
    jacobianFromU: (u) => 1 / (u * u),
    Fx: (x) => Math.atan(x),
    Gu: (u) => Math.atan(u),
  },
  {
    id: 'inv_square',
    name: '倒数换元 1/x²',
    xDomain: [1, 10],
    uDomain: [0, 1],
    uSliceWindow: [0.1, 1.0],
    totalExact: 1,
    totalLatex: '\\int_1^{+\\infty} \\frac{1}{x^2}\\,dx = \\int_0^1 1\\,du = 1',
    transformLatex: 'u = \\tfrac{1}{x},\\quad dx = -\\tfrac{1}{u^2}\\,du',
    fLatex: 'f(x) = \\frac{1}{x^2}',
    gLatex: 'g(u) = 1',
    jacobianLatex: '\\left|\\frac{dx}{du}\\right| = \\frac{1}{u^2}',
    note: '雅可比因子 1/u² 与被积函数 f(1/u) = u² 恰好完全抵消，无穷衰减长尾被严丝合缝地折叠成单位正方形 [0,1]×[0,1]！',
    f: (x) => 1 / (x * x),
    g: () => 1,
    xFromU: (u) => 1 / Math.max(1e-4, u),
    uFromX: (x) => 1 / Math.max(1e-4, x),
    jacobianFromU: (u) => 1 / (u * u),
    Fx: (x) => -1 / x,
    Gu: (u) => u,
  },
  {
    id: 'trig_arcsin',
    name: '三角代换 1/√(1-x²)',
    xDomain: [0, 1],
    uDomain: [0, Math.PI / 2],
    uSliceWindow: [0, Math.PI / 2],
    totalExact: Math.PI / 2,
    totalLatex: '\\int_0^1 \\frac{1}{\\sqrt{1-x^2}}\\,dx = \\int_0^{\\frac{\\pi}{2}} 1\\,du = \\frac{\\pi}{2}',
    transformLatex: 'x = \\sin u,\\quad dx = \\cos u\\,du',
    fLatex: 'f(x) = \\frac{1}{\\sqrt{1-x^2}}',
    gLatex: 'g(u) = 1',
    jacobianLatex: '\\left|\\frac{dx}{du}\\right| = \\cos u',
    note: '在瑕点 x = 1 左侧附近被积函数飙升至正无穷，而三角代换的雅可比 cos u 同步趋于 0，刚好抵消奇性，还原为有限矩形面积。',
    f: (x) => {
      const inside = 1 - x * x;
      return inside <= 1e-6 ? Number.POSITIVE_INFINITY : 1 / Math.sqrt(inside);
    },
    g: () => 1,
    xFromU: (u) => Math.sin(u),
    uFromX: (x) => Math.asin(Math.max(-1, Math.min(1, x))),
    jacobianFromU: (u) => Math.cos(u),
    Fx: (x) => Math.asin(Math.max(-1, Math.min(1, x))),
    Gu: (u) => u,
  },
];

export function getSubstitutionCase(id: string): SubstitutionCase {
  return SUBSTITUTION_CASES.find((item) => item.id === id) ?? SUBSTITUTION_CASES[0];
}

export function buildSubstitutionSlices(
  subCase: SubstitutionCase,
  count = 8,
): SubstitutionSlice[] {
  const n = Math.max(2, Math.min(20, Math.round(count)));
  const [uStart, uEnd] = subCase.uSliceWindow;
  const du = (uEnd - uStart) / n;
  const slices: SubstitutionSlice[] = [];

  for (let i = 0; i < n; i++) {
    const u0 = uStart + i * du;
    const u1 = u0 + du;
    const xa = subCase.xFromU(u0);
    const xb = subCase.xFromU(u1);
    const x0 = Math.min(xa, xb);
    const x1 = Math.max(xa, xb);
    const midU = 0.5 * (u0 + u1);
    const midX = subCase.xFromU(midU);
    const areaX = subCase.Fx(x1) - subCase.Fx(x0);
    const areaU = subCase.Gu(u1) - subCase.Gu(u0);

    slices.push({
      index: i,
      x0,
      x1,
      u0,
      u1,
      dx: x1 - x0,
      du: u1 - u0,
      areaX,
      areaU,
      jacobianMid: subCase.jacobianFromU(midU),
      midX,
      midU,
    });
  }
  return slices;
}
