export interface EpsilonDeltaPreset {
  id: string;
  name: string;
  expr: string;
  x0: number;
  limitA: number;
  eps: number;
  delta: number;
  xRange: [number, number];
  yRange: [number, number];
  note: string;
}

export interface SqueezePreset {
  id: string;
  name: string;
  gExpr: string;
  fExpr: string;
  hExpr: string;
  x0: number;
  limitA: number;
  xRange: [number, number];
  yRange: [number, number];
  note: string;
}

export interface EpsilonDeltaCheckResult {
  allInside: boolean;
  testedCount: number;
  violationCount: number;
  violations: Array<{ x: number; y: number }>;
  suggestedDelta: number | null;
}

export const EPSILON_DELTA_PRESETS: readonly EpsilonDeltaPreset[] = [
  {
    id: 'removable',
    name: '可去间断 (x²-1)/(x-1)',
    expr: '(x^2 - 1)/(x - 1)',
    x0: 1,
    limitA: 2,
    eps: 0.4,
    delta: 0.35,
    xRange: [-0.8, 2.8],
    yRange: [0.2, 3.8],
    note: '虽然 f(1) 无定义，但极限只关心去心邻域 0 < |x - 1| < δ，只要取 δ ≤ ε 即可确保函数值全落入绿色 ε 带内。',
  },
  {
    id: 'quadratic',
    name: '连续函数 x²',
    expr: 'x^2',
    x0: 1,
    limitA: 1,
    eps: 0.5,
    delta: 0.2,
    xRange: [-0.5, 2.5],
    yRange: [-0.4, 3.2],
    note: '函数越陡峭，为了锁住同样窄的 ε 高度误差，所需的 δ 邻域必须随之收缩。',
  },
  {
    id: 'jump',
    name: '跳跃间断反例',
    expr: 'sign(x)',
    x0: 0,
    limitA: 0,
    eps: 0.5,
    delta: 0.4,
    xRange: [-1.8, 1.8],
    yRange: [-1.8, 1.8],
    note: '无论 δ 缩得多小，去心邻域左侧恒为 -1、右侧恒为 +1，当 ε < 1 时总有红点溢出绿色 ε 带，因此极限不存在！',
  },
  {
    id: 'oscillate',
    name: '高频振荡 sin(1/x)',
    expr: 'sin(1/x)',
    x0: 0,
    limitA: 0,
    eps: 0.6,
    delta: 0.25,
    xRange: [-0.8, 0.8],
    yRange: [-1.5, 1.5],
    note: '在 x = 0 的任意去心邻域内 sin(1/x) 都会无限次取遍 [-1, 1]，任何 ε < 1 都找不到满足条件的 δ。',
  },
];

export const SQUEEZE_PRESETS: readonly SqueezePreset[] = [
  {
    id: 'x2sin',
    name: 'x²·sin(1/x)',
    gExpr: '-x^2',
    fExpr: 'x^2 * sin(1/x)',
    hExpr: 'x^2',
    x0: 0,
    limitA: 0,
    xRange: [-1.0, 1.0],
    yRange: [-1.1, 1.1],
    note: '虽然 sin(1/x) 剧烈振荡，但被 -x² 与 x² 牢牢夹紧；两侧极限同为 0，故中心函数极限必为 0。',
  },
  {
    id: 'sinc',
    name: '重要极限 sin(x)/x',
    gExpr: 'cos(x)',
    fExpr: 'sin(x)/x',
    hExpr: '1',
    x0: 0,
    limitA: 1,
    xRange: [-2.2, 2.2],
    yRange: [-0.2, 1.35],
    note: '在原点对称的开区间内恒有 cos(x) ≤ sin(x) ÷ x ≤ 1，当 x → 0 时下界 cos(x) → 1，由夹逼准则即得极限为 1。',
  },
  {
    id: 'xcos',
    name: 'x·cos(1/x)',
    gExpr: '-abs(x)',
    fExpr: 'x * cos(1/x)',
    hExpr: 'abs(x)',
    x0: 0,
    limitA: 0,
    xRange: [-1.2, 1.2],
    yRange: [-1.2, 1.2],
    note: '上下界 -|x| 与 |x| 在原点尖角会师于 0，将剧烈振荡的中间曲线压向唯一极限 0。',
  },
];

/**
 * Evaluates a punctured δ-neighborhood (x0 - δ, x0) ∪ (x0, x0 + δ) densely
 * to detect any points where |f(x) - A| >= ε.
 */
export function checkEpsilonDelta(
  fn: (x: number) => number,
  x0: number,
  limitA: number,
  eps: number,
  delta: number,
  samplesPerSide = 220,
): EpsilonDeltaCheckResult {
  const safeDelta = Math.max(1e-4, delta);
  const violations: Array<{ x: number; y: number }> = [];
  let testedCount = 0;

  const probe = (x: number) => {
    const y = fn(x);
    if (!Number.isFinite(y)) return;
    testedCount += 1;
    if (Math.abs(y - limitA) >= eps) {
      violations.push({ x, y });
    }
  };

  for (let i = 1; i <= samplesPerSide; i++) {
    // Concentrate extra density close to x0 to catch sin(1/x) oscillations
    const t = i / samplesPerSide;
    const dist = safeDelta * (0.015 + 0.985 * t * t);
    probe(x0 - dist);
    probe(x0 + dist);
  }

  // Search for a suggested valid δ by shrinking from 1.0 down to 0.01
  let suggestedDelta: number | null = null;
  const candidates = [1.0, 0.75, 0.5, 0.35, 0.25, 0.18, 0.12, 0.08, 0.05, 0.03, 0.015];
  for (const cand of candidates) {
    let ok = true;
    let seen = 0;
    for (let i = 1; i <= 140; i++) {
      const t = i / 140;
      const d = cand * (0.01 + 0.99 * t * t);
      for (const sx of [x0 - d, x0 + d]) {
        const y = fn(sx);
        if (!Number.isFinite(y)) continue;
        seen += 1;
        if (Math.abs(y - limitA) >= eps) {
          ok = false;
          break;
        }
      }
      if (!ok) break;
    }
    if (ok && seen > 10) {
      suggestedDelta = cand;
      break;
    }
  }

  return {
    allInside: testedCount > 0 && violations.length === 0,
    testedCount,
    violationCount: violations.length,
    violations,
    suggestedDelta,
  };
}
