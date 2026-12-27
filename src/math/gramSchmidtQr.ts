/**
 * Pure TypeScript kernel for Gram-Schmidt orthogonalization & QR decomposition in ℝ³.
 * Tracks every intermediate projection vector and guards cleanly against zero /
 * linearly dependent columns without ever producing NaN.
 */
import { normalizeZero, type Vec3Math } from '../engines/scene3d/mathZUp';
import { formatMatrixLatex, formatSmallNumberLatex } from './leastSquaresSubspaces';

export type Vec3Tuple = [number, number, number];

export interface GramSchmidtPreset {
  id: string;
  name: string;
  alphas: [Vec3Tuple, Vec3Tuple, Vec3Tuple];
  description: string;
}

export interface GramSchmidtResult {
  alphas: [Vec3Math, Vec3Math, Vec3Math];
  beta1: Vec3Math;
  beta2: Vec3Math;
  beta3: Vec3Math;
  q1: Vec3Math;
  q2: Vec3Math;
  q3: Vec3Math;
  valid1: boolean;
  valid2: boolean;
  valid3: boolean;
  normBeta1: number;
  normBeta2: number;
  normBeta3: number;
  c12: number;
  c13: number;
  c23: number;
  proj2On1: Vec3Math;
  proj3On1: Vec3Math;
  proj3On2: Vec3Math;
  proj3Total: Vec3Math;
  dependentIndices: number[];
  warnings: string[];
  matrixA: number[][];
  matrixQ: number[][];
  matrixR: number[][];
  qtq: number[][];
  qrProduct: number[][];
  frobeniusError: number;
  orthoError: number;
  matrixALatex: string;
  matrixQLatex: string;
  matrixRLatex: string;
  qtqLatex: string;
  qrLatex: string;
  step2FormulaLatex: string;
  step3FormulaLatex: string;
}

export const GRAM_SCHMIDT_PRESETS: readonly GramSchmidtPreset[] = [
  {
    id: 'oblique',
    name: '一般斜交基',
    alphas: [
      [2.0, 0.4, 0.2],
      [1.2, 1.8, 0.5],
      [0.8, 1.0, 2.0],
    ],
    description: '三个线性无关的斜交向量，完整展示两轮正交投影与单位球面归一化。',
  },
  {
    id: 'ill_conditioned',
    name: '近共线病态基',
    alphas: [
      [2.0, 0.0, 0.0],
      [2.0, 0.28, 0.0],
      [1.0, 0.16, 1.8],
    ],
    description: 'α₁ 与 α₂ 夹角极小，减去主投影后 β₂ 急剧缩短（经典施密特在数值上容易受舍入误差放大影响）。',
  },
  {
    id: 'coplanar',
    name: '共面线性相关反例',
    alphas: [
      [2.0, 0.0, 0.5],
      [0.5, 2.0, 0.5],
      [2.5, 2.0, 1.0],
    ],
    description: 'α₃ = α₁ + α₂ 位于 span(β₁, β₂) 平面内，正交化得到 β₃ = 0 并安全跳过单位化。',
  },
  {
    id: 'orthonormal',
    name: '标准正交基',
    alphas: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    description: '初始基已两两正交且模长为 1，因此 Q = I、R = I，零投影位移。',
  },
];

function dot3(a: Vec3Math, b: Vec3Math): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function norm3(a: Vec3Math): number {
  return Math.hypot(a.x, a.y, a.z);
}

function scale3(a: Vec3Math, s: number): Vec3Math {
  return {
    x: normalizeZero(a.x * s),
    y: normalizeZero(a.y * s),
    z: normalizeZero(a.z * s),
  };
}

function sub3(a: Vec3Math, b: Vec3Math): Vec3Math {
  return {
    x: normalizeZero(a.x - b.x),
    y: normalizeZero(a.y - b.y),
    z: normalizeZero(a.z - b.z),
  };
}

function add3(a: Vec3Math, b: Vec3Math): Vec3Math {
  return {
    x: normalizeZero(a.x + b.x),
    y: normalizeZero(a.y + b.y),
    z: normalizeZero(a.z + b.z),
  };
}

export function lerpVec3(a: Vec3Math, b: Vec3Math, t: number): Vec3Math {
  const s = Math.max(0, Math.min(1, t));
  return {
    x: normalizeZero(a.x + (b.x - a.x) * s),
    y: normalizeZero(a.y + (b.y - a.y) * s),
    z: normalizeZero(a.z + (b.z - a.z) * s),
  };
}

function tupleToVec(t: Vec3Tuple): Vec3Math {
  return {
    x: Number.isFinite(t[0]) ? normalizeZero(t[0]) : 0,
    y: Number.isFinite(t[1]) ? normalizeZero(t[1]) : 0,
    z: Number.isFinite(t[2]) ? normalizeZero(t[2]) : 0,
  };
}

function colsToMatrix(c1: Vec3Math, c2: Vec3Math, c3: Vec3Math): number[][] {
  return [
    [normalizeZero(c1.x), normalizeZero(c2.x), normalizeZero(c3.x)],
    [normalizeZero(c1.y), normalizeZero(c2.y), normalizeZero(c3.y)],
    [normalizeZero(c1.z), normalizeZero(c2.z), normalizeZero(c3.z)],
  ];
}

function matMul3(a: number[][], b: number[][]): number[][] {
  const out: number[][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += a[i][k] * b[k][j];
      out[i][j] = normalizeZero(s);
    }
  }
  return out;
}

function transpose3(a: number[][]): number[][] {
  return [
    [a[0][0], a[1][0], a[2][0]],
    [a[0][1], a[1][1], a[2][1]],
    [a[0][2], a[1][2], a[2][2]],
  ];
}

const ZERO_VEC: Vec3Math = { x: 0, y: 0, z: 0 };

function formatSubtractedProjTerm(coef: number, vecLatex: string): string | null {
  const c = normalizeZero(coef, 1e-9);
  if (Math.abs(c) < 1e-9) return null;
  const isNeg = c < 0;
  const absC = Math.abs(c);
  const mag = Math.abs(absC - 1) < 1e-6 ? '' : formatSmallNumberLatex(absC, 3);
  return `${isNeg ? '+' : '-'} ${mag}${vecLatex}`;
}

export function computeGramSchmidtQr(
  rawAlphas: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple],
  eps = 1e-6,
): GramSchmidtResult {
  const a1 = tupleToVec(rawAlphas[0]);
  const a2 = tupleToVec(rawAlphas[1]);
  const a3 = tupleToVec(rawAlphas[2]);
  const alphas: [Vec3Math, Vec3Math, Vec3Math] = [a1, a2, a3];

  const warnings: string[] = [];
  const dependentIndices: number[] = [];

  // Step 1: β₁ = α₁
  const beta1 = a1;
  const normBeta1 = normalizeZero(norm3(beta1));
  const valid1 = normBeta1 >= eps;
  const q1 = valid1 ? scale3(beta1, 1 / normBeta1) : ZERO_VEC;
  if (!valid1) {
    dependentIndices.push(0);
    warnings.push('向量 α₁ 为零向量（‖β₁‖ < 10⁻⁶），已跳过对其投影与单位化。');
  }

  // Step 2: β₂ = α₂ - proj_{β₁}(α₂)
  const bb1 = dot3(beta1, beta1);
  const c12 = valid1 && bb1 > eps * eps ? normalizeZero(dot3(a2, beta1) / bb1) : 0;
  const proj2On1 = valid1 ? scale3(beta1, c12) : ZERO_VEC;
  const beta2 = sub3(a2, proj2On1);
  const normBeta2 = normalizeZero(norm3(beta2));
  const valid2 = normBeta2 >= eps;
  const q2 = valid2 ? scale3(beta2, 1 / normBeta2) : ZERO_VEC;
  if (!valid2) {
    dependentIndices.push(1);
    warnings.push(
      valid1
        ? '向量 α₂ 可由 α₁ 线性表出（共线或为零，‖β₂‖ < 10⁻⁶），已安全截断并跳过 q₂ 单位化。'
        : '向量 α₂ 为零向量（‖β₂‖ < 10⁻⁶），已跳过单位化。',
    );
  }

  // Step 3: β₃ = α₃ - proj_{β₁}(α₃) - proj_{β₂}(α₃)
  const c13 = valid1 && bb1 > eps * eps ? normalizeZero(dot3(a3, beta1) / bb1) : 0;
  const bb2 = dot3(beta2, beta2);
  const c23 = valid2 && bb2 > eps * eps ? normalizeZero(dot3(a3, beta2) / bb2) : 0;
  const proj3On1 = valid1 ? scale3(beta1, c13) : ZERO_VEC;
  const proj3On2 = valid2 ? scale3(beta2, c23) : ZERO_VEC;
  const proj3Total = add3(proj3On1, proj3On2);
  const beta3 = sub3(a3, proj3Total);
  const normBeta3 = normalizeZero(norm3(beta3));
  const valid3 = normBeta3 >= eps;
  const q3 = valid3 ? scale3(beta3, 1 / normBeta3) : ZERO_VEC;
  if (!valid3) {
    dependentIndices.push(2);
    if (valid1 && valid2) {
      warnings.push('向量 α₃ 位于 span(β₁, β₂) 平面内，可由前两个向量线性表出（‖β₃‖ < 10⁻⁶），已安全截断并跳过 q₃ 单位化。');
    } else if (valid1 || valid2) {
      warnings.push('向量 α₃ 与已有非零正交基线性相关（‖β₃‖ < 10⁻⁶），已安全截断并跳过 q₃ 单位化。');
    } else {
      warnings.push('向量 α₃ 为零向量（‖β₃‖ < 10⁻⁶），已跳过单位化。');
    }
  }

  // Matrices A, Q, R
  const matrixA = colsToMatrix(a1, a2, a3);
  const matrixQ = colsToMatrix(q1, q2, q3);
  const qs = [q1, q2, q3];
  const valids = [valid1, valid2, valid3];
  const matrixR: number[][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i++) {
    if (!valids[i]) continue;
    for (let j = i; j < 3; j++) {
      matrixR[i][j] = normalizeZero(dot3(qs[i], alphas[j]));
    }
  }

  const qtq = matMul3(transpose3(matrixQ), matrixQ);
  const qrProduct = matMul3(matrixQ, matrixR);

  let frobSq = 0;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const diff = matrixA[i][j] - qrProduct[i][j];
      frobSq += diff * diff;
    }
  }
  const frobeniusError = normalizeZero(Math.sqrt(frobSq));

  let orthoError = 0;
  for (let i = 0; i < 3; i++) {
    if (!valids[i]) continue;
    for (let j = 0; j < 3; j++) {
      if (!valids[j]) continue;
      const target = i === j ? 1 : 0;
      const err = Math.abs(qtq[i][j] - target);
      if (err > orthoError) orthoError = err;
    }
  }
  orthoError = normalizeZero(orthoError);

  const step2Term = valid1 ? formatSubtractedProjTerm(c12, '\\beta_1') : null;
  const step2FormulaLatex = valid1
    ? step2Term
      ? `\\beta_2 = \\alpha_2 - \\frac{\\langle \\alpha_2, \\beta_1 \\rangle}{\\langle \\beta_1, \\beta_1 \\rangle}\\beta_1 = \\alpha_2 ${step2Term}`
      : `\\beta_2 = \\alpha_2 - \\frac{\\langle \\alpha_2, \\beta_1 \\rangle}{\\langle \\beta_1, \\beta_1 \\rangle}\\beta_1 = \\alpha_2`
    : '\\beta_1 = \\mathbf{0},\\quad \\beta_2 = \\alpha_2';

  const term1 = valid1 ? formatSubtractedProjTerm(c13, '\\beta_1') : null;
  const term2 = valid2 ? formatSubtractedProjTerm(c23, '\\beta_2') : null;
  const projTerms = [term1, term2].filter((t): t is string => t !== null).join(' ');
  const step3FormulaLatex = projTerms
    ? `\\beta_3 = \\alpha_3 ${projTerms}`
    : '\\beta_3 = \\alpha_3';

  return {
    alphas,
    beta1,
    beta2,
    beta3,
    q1,
    q2,
    q3,
    valid1,
    valid2,
    valid3,
    normBeta1,
    normBeta2,
    normBeta3,
    c12,
    c13,
    c23,
    proj2On1,
    proj3On1,
    proj3On2,
    proj3Total,
    dependentIndices,
    warnings,
    matrixA,
    matrixQ,
    matrixR,
    qtq,
    qrProduct,
    frobeniusError,
    orthoError,
    matrixALatex: formatMatrixLatex(matrixA),
    matrixQLatex: formatMatrixLatex(matrixQ),
    matrixRLatex: formatMatrixLatex(matrixR),
    qtqLatex: formatMatrixLatex(qtq),
    qrLatex: formatMatrixLatex(qrProduct),
    step2FormulaLatex,
    step3FormulaLatex,
  };
}
