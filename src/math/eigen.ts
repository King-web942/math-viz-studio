import { applyMatrix2, type Matrix2 } from './linearTransform';

export interface EigenPreset {
  id: string;
  name: string;
  matrix: Matrix2;
  defaultV0: { x: number; y: number };
  description: string;
}

export type EigenKind =
  | 'distinct_real'
  | 'repeated_scalar'
  | 'repeated_defective'
  | 'complex';

export interface RealEigenPair {
  value: number;
  vector: { x: number; y: number };
}

export interface ComplexEigenInfo {
  real: number;
  imag: number;
  modulus: number;
  angleRad: number;
  stability: 'expanding' | 'decaying' | 'center';
}

export interface EigenAnalysis {
  kind: EigenKind;
  trace: number;
  det: number;
  discriminant: number;
  realPairs: RealEigenPair[];
  complex: ComplexEigenInfo | null;
  latexList: string[];
}

export interface PowerIterationStep {
  k: number;
  raw: { x: number; y: number };
  normalized: { x: number; y: number };
  norm: number;
  rayleighQuotient: number;
  angleDiffDeg: number | null;
}

export const EIGEN_PRESETS: readonly EigenPreset[] = [
  {
    id: 'distinct_positive',
    name: '对称双正特征值',
    matrix: [
      [2.2, 0.7],
      [0.7, 1.3],
    ],
    defaultV0: { x: 0.4, y: 1.3 },
    description: '对称矩阵具有两个互相正交的实特征向量轴，幂迭代迅速对齐主特征方向。',
  },
  {
    id: 'nonsymmetric_real',
    name: '非对称实特征值',
    matrix: [
      [2.4, 0.9],
      [0.3, 1.2],
    ],
    defaultV0: { x: -0.6, y: 1.4 },
    description: '一般实矩阵的特征向量通常不正交，但幂迭代仍按 |λ₁/λ₂|ᵏ 速度收敛到主特征方向。',
  },
  {
    id: 'negative_dominant',
    name: '负主特征值（反向振荡）',
    matrix: [
      [-2.2, 0.6],
      [0.4, 0.8],
    ],
    defaultV0: { x: 0.7, y: 1.2 },
    description: '主特征值 λ₁ < 0 且 |λ₁| > |λ₂|：迭代向量每步正负反向翻转，但方向轴仍稳步收敛至主特征直线。',
  },
  {
    id: 'complex_spiral',
    name: '复特征值（旋转螺旋）',
    matrix: [
      [0.78, -0.55],
      [0.55, 0.78],
    ],
    defaultV0: { x: 1.6, y: 0.3 },
    description: '判别式 Δ < 0，无实特征方向；矩阵对平面执行旋转与缩放复合，轨迹呈螺旋线。',
  },
  {
    id: 'defective_jordan',
    name: '亏损重特征值（剪切）',
    matrix: [
      [1.5, 1],
      [0, 1.5],
    ],
    defaultV0: { x: -0.8, y: 1.2 },
    description: '重特征值 λ = 1.5 仅有一个线性无关特征向量（Jordan 块），所有向量都会被切向推向水平轴。',
  },
  {
    id: 'singular',
    name: '奇异退化（λ₂ = 0）',
    matrix: [
      [2, 1],
      [1, 0.5],
    ],
    defaultV0: { x: -0.5, y: 1.5 },
    description: '零特征值对应的方向被直接压缩至原点，其余方向一次映射即落入主特征方向直线。',
  },
];

const MAX_RAW_NORM = 1e12;

function cleanZero(val: number, tol = 0): number {
  if (Math.abs(val) <= tol || Object.is(val, -0) || val === 0) {
    return 0;
  }
  return val;
}

function formatNum(val: number, digits = 2): string {
  const threshold = 0.5 * Math.pow(10, -digits);
  const cleaned = Math.abs(val) < threshold ? 0 : val;
  const fixed = cleaned.toFixed(digits);
  if (fixed.startsWith('-0') && Number(fixed) === 0) {
    return (0).toFixed(digits);
  }
  return fixed;
}

function canonicalUnitVector(vx: number, vy: number): { x: number; y: number } {
  const norm = Math.hypot(vx, vy);
  if (norm === 0) return { x: 1, y: 0 };
  let x = vx / norm;
  let y = vy / norm;
  if (x < -1e-9 || (Math.abs(x) <= 1e-9 && y < 0)) {
    x = -x;
    y = -y;
  }
  return { x: cleanZero(x), y: cleanZero(y) };
}

function nullVectorForShifted2x2(
  a: number,
  b: number,
  c: number,
  d: number,
  lambda: number,
): { x: number; y: number } {
  const m00 = a - lambda;
  const m11 = d - lambda;
  const cand0x = -b;
  const cand0y = m00;
  const cand1x = -m11;
  const cand1y = c;
  const norm0 = Math.hypot(cand0x, cand0y);
  const norm1 = Math.hypot(cand1x, cand1y);
  if (norm0 >= norm1 && norm0 > 0) {
    return canonicalUnitVector(cand0x, cand0y);
  }
  if (norm1 > 0) {
    return canonicalUnitVector(cand1x, cand1y);
  }
  return { x: 1, y: 0 };
}

function formatCharPolyLatex(trace: number, det: number): string {
  const trAbs = formatNum(Math.abs(trace));
  const trSign = trace >= 0 ? '-' : '+';
  const detAbs = formatNum(Math.abs(det));
  const detSign = det >= 0 ? '+' : '-';
  return `\\lambda^2 ${trSign} ${trAbs}\\lambda ${detSign} ${detAbs} = 0`;
}

export function analyzeEigen2x2(m: Matrix2, eps = 1e-8): EigenAnalysis {
  const a = m[0][0];
  const b = m[0][1];
  const c = m[1][0];
  const d = m[1][1];

  const trace = cleanZero(a + d);
  const det = cleanZero(a * d - b * c);
  const discriminant = cleanZero((a - d) * (a - d) + 4 * b * c);

  const maxAbs = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d));
  const charPoly = formatCharPolyLatex(trace, det);

  if (maxAbs === 0) {
    return {
      kind: 'repeated_scalar',
      trace: 0,
      det: 0,
      discriminant: 0,
      realPairs: [
        { value: 0, vector: { x: 1, y: 0 } },
        { value: 0, vector: { x: 0, y: 1 } },
      ],
      complex: null,
      latexList: [
        charPoly,
        '\\lambda_1 = \\lambda_2 = 0\\;\\text{（全平面均为特征方向）}',
      ],
    };
  }

  const scale = maxAbs;
  const discTol = eps * scale * scale;

  if (discriminant < -discTol) {
    const real = cleanZero(trace / 2);
    const imag = cleanZero(Math.sqrt(-discriminant) / 2);
    const modulus = cleanZero(Math.hypot(real, imag));
    const angleRad = cleanZero(Math.atan2(imag, real));
    let stability: 'expanding' | 'decaying' | 'center' = 'center';
    if (modulus > 1 + 1e-6) {
      stability = 'expanding';
    } else if (modulus < 1 - 1e-6) {
      stability = 'decaying';
    }

    const complex: ComplexEigenInfo = {
      real,
      imag,
      modulus,
      angleRad,
      stability,
    };

    return {
      kind: 'complex',
      trace,
      det,
      discriminant,
      realPairs: [],
      complex,
      latexList: [
        charPoly,
        `\\lambda_{1,2} = ${formatNum(real)} \\pm ${formatNum(imag)}i,\\quad |\\lambda| = ${formatNum(modulus, 3)}`,
      ],
    };
  }

  if (Math.abs(discriminant) <= discTol) {
    const lambda = cleanZero(trace / 2, eps * scale);
    const shiftedMax = Math.max(
      Math.abs(a - lambda),
      Math.abs(b),
      Math.abs(c),
      Math.abs(d - lambda),
    );

    if (shiftedMax <= eps * scale) {
      const realPairs: RealEigenPair[] = [
        { value: lambda, vector: { x: 1, y: 0 } },
        { value: lambda, vector: { x: 0, y: 1 } },
      ];
      return {
        kind: 'repeated_scalar',
        trace,
        det,
        discriminant: 0,
        realPairs,
        complex: null,
        latexList: [
          charPoly,
          `\\lambda_1 = \\lambda_2 = ${formatNum(lambda)}\\;\\text{（全平面均为特征方向）}`,
        ],
      };
    }

    const vec = nullVectorForShifted2x2(a, b, c, d, lambda);
    const realPairs: RealEigenPair[] = [{ value: lambda, vector: vec }];
    return {
      kind: 'repeated_defective',
      trace,
      det,
      discriminant: 0,
      realPairs,
      complex: null,
      latexList: [
        charPoly,
        `\\lambda = ${formatNum(lambda)},\\quad \\mathbf{v} = \\begin{bmatrix} ${formatNum(vec.x)} \\\\ ${formatNum(vec.y)} \\end{bmatrix}\\;\\text{（重根亏损）}`,
      ],
    };
  }

  const sqrtD = Math.sqrt(discriminant);
  const rawL1 = cleanZero(0.5 * (trace + sqrtD), eps * scale);
  const rawL2 = cleanZero(0.5 * (trace - sqrtD), eps * scale);

  const pair1: RealEigenPair = {
    value: rawL1,
    vector: nullVectorForShifted2x2(a, b, c, d, rawL1),
  };
  const pair2: RealEigenPair = {
    value: rawL2,
    vector: nullVectorForShifted2x2(a, b, c, d, rawL2),
  };

  const realPairs = [pair1, pair2].sort((p, q) => {
    const absDiff = Math.abs(q.value) - Math.abs(p.value);
    if (Math.abs(absDiff) > 1e-12 * scale) return absDiff;
    return q.value - p.value;
  });

  return {
    kind: 'distinct_real',
    trace,
    det,
    discriminant,
    realPairs,
    complex: null,
    latexList: [
      charPoly,
      ...realPairs.map(
        (pair, idx) =>
          `\\lambda_${idx + 1} = ${formatNum(pair.value)},\\quad \\mathbf{v}_${idx + 1} = \\begin{bmatrix} ${formatNum(pair.vector.x)} \\\\ ${formatNum(pair.vector.y)} \\end{bmatrix}`,
      ),
    ],
  };
}

function computeAngleDiffDeg(
  q: { x: number; y: number },
  domVec: { x: number; y: number } | null,
): number | null {
  if (!domVec) return null;
  const dot = Math.min(1, Math.max(0, Math.abs(q.x * domVec.x + q.y * domVec.y)));
  return cleanZero((Math.acos(dot) * 180) / Math.PI);
}

export function computePowerIteration(
  m: Matrix2,
  v0: { x: number; y: number },
  maxSteps = 16,
  eps = 1e-10,
): PowerIterationStep[] {
  const norm0 = Math.hypot(v0.x, v0.y);
  if (!Number.isFinite(norm0) || norm0 <= eps) {
    return [
      {
        k: 0,
        raw: { x: 0, y: 0 },
        normalized: { x: 0, y: 0 },
        norm: 0,
        rayleighQuotient: 0,
        angleDiffDeg: null,
      },
    ];
  }

  const analysis = analyzeEigen2x2(m);
  const domVec =
    analysis.realPairs.length > 0 ? analysis.realPairs[0].vector : null;

  let q = {
    x: cleanZero(v0.x / norm0),
    y: cleanZero(v0.y / norm0),
  };

  let rawVec =
    norm0 > MAX_RAW_NORM
      ? { x: cleanZero(q.x * MAX_RAW_NORM), y: cleanZero(q.y * MAX_RAW_NORM) }
      : { x: cleanZero(v0.x), y: cleanZero(v0.y) };
  let currentNorm = Math.min(norm0, MAX_RAW_NORM);

  const aq0 = applyMatrix2(m, q);
  const rq0 = cleanZero(q.x * aq0.x + q.y * aq0.y);

  const steps: PowerIterationStep[] = [
    {
      k: 0,
      raw: { ...rawVec },
      normalized: { ...q },
      norm: cleanZero(currentNorm),
      rayleighQuotient: rq0,
      angleDiffDeg: computeAngleDiffDeg(q, domVec),
    },
  ];

  const maxAbs = Math.max(
    Math.abs(m[0][0]),
    Math.abs(m[0][1]),
    Math.abs(m[1][0]),
    Math.abs(m[1][1]),
  );
  const aqTol = eps * (maxAbs > 0 ? maxAbs : 1);

  const totalSteps = Math.max(0, Math.floor(maxSteps));
  for (let k = 1; k <= totalSteps; k++) {
    const aq = applyMatrix2(m, q);
    const aqNorm = Math.hypot(aq.x, aq.y);
    if (!Number.isFinite(aqNorm) || aqNorm <= aqTol) {
      steps.push({
        k,
        raw: { x: 0, y: 0 },
        normalized: { x: 0, y: 0 },
        norm: 0,
        rayleighQuotient: 0,
        angleDiffDeg: null,
      });
      break;
    }

    const nextQ = {
      x: cleanZero(aq.x / aqNorm),
      y: cleanZero(aq.y / aqNorm),
    };

    const rawCand = applyMatrix2(m, rawVec);
    const rawCandNorm = Math.hypot(rawCand.x, rawCand.y);
    if (!Number.isFinite(rawCandNorm) || rawCandNorm > MAX_RAW_NORM) {
      rawVec = {
        x: cleanZero(nextQ.x * MAX_RAW_NORM),
        y: cleanZero(nextQ.y * MAX_RAW_NORM),
      };
      currentNorm = MAX_RAW_NORM;
    } else {
      rawVec = {
        x: cleanZero(rawCand.x),
        y: cleanZero(rawCand.y),
      };
      currentNorm = cleanZero(rawCandNorm);
    }

    const nextAq = applyMatrix2(m, nextQ);
    const rq = cleanZero(nextQ.x * nextAq.x + nextQ.y * nextAq.y);

    steps.push({
      k,
      raw: { ...rawVec },
      normalized: { ...nextQ },
      norm: currentNorm,
      rayleighQuotient: rq,
      angleDiffDeg: computeAngleDiffDeg(nextQ, domVec),
    });

    q = nextQ;
  }

  return steps;
}
