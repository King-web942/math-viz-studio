export interface IvtFunction {
  id: string;
  name: string;
  isContinuous: boolean;
  paramLabel: string;
  paramSymbol: string;
  paramRange: [number, number];
  paramStep: number;
  defaultParam: number;
  xRange: [number, number];
  defaultA: number;
  defaultB: number;
  defaultC: number;
  eval: (x: number, param: number) => number;
  jumpPoint?: (param: number) => number;
  leftLimitAtJump?: (param: number) => number;
  latex: (param: number) => string;
  description: string;
}

export type IvtStatusCode =
  | 'valid_bracket'
  | 'exact_endpoint'
  | 'same_sign'
  | 'discontinuous_gap'
  | 'invalid_interval';

export interface IvtStatus {
  code: IvtStatusCode;
  label: string;
  fa: number;
  fb: number;
  ga: number;
  gb: number;
  hasJumpInInterval: boolean;
  jumpX: number | null;
}

export interface BisectionStep {
  n: number;
  left: number;
  right: number;
  mid: number;
  fMid: number;
  gMid: number;
  width: number;
  decision: 'left' | 'right' | 'exact' | 'stopped';
  nearJump: boolean;
}

export interface BisectionResult {
  status: IvtStatus;
  steps: BisectionStep[];
  convergedToJump: boolean;
}

export const IVT_FUNCTIONS: readonly IvtFunction[] = [
  {
    id: 'cubic',
    name: '三次多项式',
    isContinuous: true,
    paramLabel: '一次项系数',
    paramSymbol: 'p',
    paramRange: [-1.5, 4.0],
    paramStep: 0.1,
    defaultParam: 2.2,
    xRange: [-2.6, 2.6],
    defaultA: 0.2,
    defaultB: 2.2,
    defaultC: 0.0,
    eval: (x, p) => x * x * x - p * x - 0.5,
    latex: (p) => `f(x) = x^3 ${p >= 0 ? '-' : '+'} ${Math.abs(p).toFixed(1)}x - 0.5`,
    description: '多项式在整个实数轴上连续；调节 p 可改变极值起伏，使区间内出现 1 个或多个交点。',
  },
  {
    id: 'trig_mix',
    name: '三角线性混合',
    isContinuous: true,
    paramLabel: '角频率',
    paramSymbol: 'p',
    paramRange: [0.6, 3.0],
    paramStep: 0.1,
    defaultParam: 1.6,
    xRange: [-3.0, 3.0],
    defaultA: -1.8,
    defaultB: 1.6,
    defaultC: 0.2,
    eval: (x, p) => Math.sin(p * x) + 0.35 * x - 0.2,
    latex: (p) => `f(x) = \\sin(${p.toFixed(1)}x) + 0.35x - 0.2`,
    description: '连续但非单调的函数同样满足介值定理，二分法会在其中找到至少一个满足 f(x)=c 的根。',
  },
  {
    id: 'log_shift',
    name: '对数平移函数',
    isContinuous: true,
    paramLabel: '定义域平移',
    paramSymbol: 'p',
    paramRange: [1.6, 5.0],
    paramStep: 0.1,
    defaultParam: 2.5,
    xRange: [-1.4, 3.4],
    defaultA: -1.2,
    defaultB: 2.8,
    defaultC: 0.2,
    eval: (x, p) => Math.log(x + p) - 0.5,
    latex: (p) => `f(x) = \\ln(x + ${p.toFixed(1)}) - 0.5`,
    description: '在定义域 x > -p 上连续且严格单调递增，介值存在唯一解。',
  },
  {
    id: 'jump_counterexample',
    name: '跳跃间断（反例）',
    isContinuous: false,
    paramLabel: '间断点位置',
    paramSymbol: 'p',
    paramRange: [-1.2, 1.2],
    paramStep: 0.1,
    defaultParam: 0.0,
    xRange: [-2.6, 2.6],
    defaultA: -2.0,
    defaultB: 2.0,
    defaultC: 0.0,
    eval: (x, p) =>
      x < p ? 0.4 * (x - p + 1.5) - 1.5 : 0.4 * (x - p - 1.5) + 1.5,
    jumpPoint: (p) => p,
    leftLimitAtJump: () => -0.9,
    latex: (p) =>
      `f(x) = \\begin{cases} 0.4(x - ${p.toFixed(1)} + 1.5) - 1.5, & x < ${p.toFixed(1)} \\\\ 0.4(x - ${p.toFixed(1)} - 1.5) + 1.5, & x \\ge ${p.toFixed(1)} \\end{cases}`,
    description: '在 x = p 处发生高度为 1.8 的跳跃间断；当 c 落在 (-0.9, 0.9) 内时，虽然 f(a) < c < f(b)，却不存在任何 x 使 f(x)=c！',
  },
];

export function getIvtFunction(id: string): IvtFunction {
  return IVT_FUNCTIONS.find((item) => item.id === id) ?? IVT_FUNCTIONS[0];
}

export function checkIvtStatus(
  fn: IvtFunction,
  param: number,
  a: number,
  b: number,
  c: number,
): IvtStatus {
  const fa = fn.eval(a, param);
  const fb = fn.eval(b, param);
  const ga = fa - c;
  const gb = fb - c;
  const jumpX = !fn.isContinuous && fn.jumpPoint ? fn.jumpPoint(param) : null;
  const hasJumpInInterval = jumpX !== null && jumpX > a && jumpX < b;

  if (
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    !Number.isFinite(c) ||
    !Number.isFinite(param) ||
    !Number.isFinite(fa) ||
    !Number.isFinite(fb)
  ) {
    return {
      code: 'invalid_interval',
      label: '端点或参数超出函数定义域（非有限数值）',
      fa,
      fb,
      ga,
      gb,
      hasJumpInInterval: false,
      jumpX,
    };
  }

  if (!(a < b)) {
    return {
      code: 'invalid_interval',
      label: '区间无效（需满足 a < b）',
      fa,
      fb,
      ga,
      gb,
      hasJumpInInterval: false,
      jumpX,
    };
  }

  if (Math.abs(ga) < 1e-6 || Math.abs(gb) < 1e-6) {
    return {
      code: 'exact_endpoint',
      label: '端点恰好命中目标值 c',
      fa,
      fb,
      ga,
      gb,
      hasJumpInInterval,
      jumpX,
    };
  }

  if (ga * gb > 0) {
    return {
      code: 'same_sign',
      label: 'f(a) 与 f(b) 同侧，不满足变号条件',
      fa,
      fb,
      ga,
      gb,
      hasJumpInInterval,
      jumpX,
    };
  }

  if (hasJumpInInterval) {
    return {
      code: 'discontinuous_gap',
      label: '区间内含跳跃间断点，介值定理失效',
      fa,
      fb,
      ga,
      gb,
      hasJumpInInterval: true,
      jumpX,
    };
  }

  return {
    code: 'valid_bracket',
    label: '连续且异号：至少存在一个解 ξ ∈ (a, b)',
    fa,
    fb,
    ga,
    gb,
    hasJumpInInterval: false,
    jumpX,
  };
}

export function computeBisection(
  fn: IvtFunction,
  param: number,
  a: number,
  b: number,
  c: number,
  maxSteps = 14,
): BisectionResult {
  const status = checkIvtStatus(fn, param, a, b, c);
  const steps: BisectionStep[] = [];

  if (status.code === 'invalid_interval' || status.code === 'same_sign') {
    return { status, steps, convergedToJump: false };
  }

  let left = a;
  let right = b;
  let gLeft = status.ga;
  const jumpX = status.jumpX;

  for (let n = 1; n <= maxSteps; n++) {
    const mid = 0.5 * (left + right);
    const fMid = fn.eval(mid, param);
    const gMid = fMid - c;
    const width = right - left;
    const nearJump = jumpX !== null && Math.abs(mid - jumpX) < Math.max(width, 0.01);

    if (Math.abs(gMid) < 1e-9) {
      steps.push({ n, left, right, mid, fMid, gMid, width, decision: 'exact', nearJump });
      break;
    }

    if (gLeft * gMid < 0) {
      steps.push({ n, left, right, mid, fMid, gMid, width, decision: 'left', nearJump });
      right = mid;
    } else {
      steps.push({ n, left, right, mid, fMid, gMid, width, decision: 'right', nearJump });
      left = mid;
      gLeft = gMid;
    }
  }

  const last = steps[steps.length - 1];
  let convergedToJump = false;
  if (last && jumpX !== null && status.code === 'discontinuous_gap' && status.hasJumpInInterval) {
    const straddlesJump = last.left <= jumpX + 1e-6 && last.right >= jumpX - 1e-6;
    if (straddlesJump) {
      if (fn.leftLimitAtJump) {
        const leftLim = fn.leftLimitAtJump(param);
        const rightLim = fn.eval(jumpX, param);
        convergedToJump =
          Number.isFinite(leftLim) &&
          Number.isFinite(rightLim) &&
          (leftLim - c) * (rightLim - c) < 0;
      } else {
        convergedToJump =
          Math.abs(last.mid - jumpX) < Math.max(last.width * 1.5, 0.02) &&
          Math.abs(last.gMid) > 0.15;
      }
    }
  }

  return { status, steps, convergedToJump };
}
