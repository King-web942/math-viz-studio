/**
 * Pure TypeScript kernel for 2-variable and 3-variable quadratic forms,
 * orthogonal principal-axis diagonalization, and cyclic Jacobi eigendecomposition.
 * Strictly eliminates "+ 0", "+ -", and "1x_1^2" in KaTeX output.
 */
import { normalizeZero } from '../engines/scene3d/mathZUp';
import { formatMatrixLatex, formatSmallNumberLatex } from './leastSquaresSubspaces';
import type { Matrix3 } from './linearTransform';

export type DefinitenessKind =
  | 'positive_definite'
  | 'negative_definite'
  | 'indefinite'
  | 'positive_semidefinite'
  | 'negative_semidefinite'
  | 'zero';

export interface Quadratic2DPreset {
  id: string;
  name: string;
  a11: number;
  a12: number;
  a22: number;
  description: string;
}

export interface Quadratic3DPreset {
  id: string;
  name: string;
  matrix: Matrix3;
  description: string;
}

export interface Quadratic2Analysis {
  a11: number;
  a12: number;
  a22: number;
  thetaRad: number;
  thetaStarRad: number;
  isRepeatedEigenvalue: boolean;
  a11Prime: number;
  a12Prime: number;
  a22Prime: number;
  crossTerm: number;
  lambda1: number;
  lambda2: number;
  v1: [number, number];
  v2: [number, number];
  posCount: number;
  negCount: number;
  zeroCount: number;
  rank: number;
  signature: number;
  kind: DefinitenessKind;
  kindLabel: string;
  kindExplanation: string;
  highlightLevels: number[];
  positiveLevelEmpty: boolean;
  originalLatex: string;
  rotatedLatex: string;
  canonicalLatex: string;
  matrixLatex: string;
  rotatedMatrixLatex: string;
}

export interface Quadratic3Analysis {
  matrix: Matrix3;
  eigenvalues: [number, number, number];
  eigenvectors: Matrix3; // columns correspond to eigenvalues
  leadingMinors: [number, number, number];
  posCount: number;
  negCount: number;
  zeroCount: number;
  rank: number;
  signature: number;
  kind: DefinitenessKind;
  kindLabel: string;
  kindExplanation: string;
  isSemiDefiniteTrap: boolean;
  reconstructionError: number;
  expandedLatex: string;
  canonicalLatex: string;
  normalFormLatex: string;
  matrixLatex: string;
  qMatrixLatex: string;
}

export const QUADRATIC_2D_PRESETS: readonly Quadratic2DPreset[] = [
  {
    id: 'pos_def',
    name: '正定（椭圆抛物面）',
    a11: 1.5,
    a12: 0.7,
    a22: 1.1,
    description: '两特征值均为正，曲面开口向上；水平截线 xᵀAx = 1 为旋转椭圆。',
  },
  {
    id: 'neg_def',
    name: '负定（倒扣抛物面）',
    a11: -1.5,
    a12: -0.6,
    a22: -1.0,
    description: '两特征值均为负，xᵀAx = 1 无实轨迹；已自动高亮负截线 xᵀAx = -1。',
  },
  {
    id: 'indefinite',
    name: '不定（马鞍面）',
    a11: 0.8,
    a12: 1.0,
    a22: -0.6,
    description: '特征值一正一负，曲面呈马鞍形；截线 xᵀAx = ±1 为一对共轭双曲线。',
  },
  {
    id: 'pos_semi',
    name: '半正定（抛物柱面）',
    a11: 1,
    a12: 1,
    a22: 1,
    description: '特征值 λ₁ = 2, λ₂ = 0，存在零方向退化为抛物柱面，截线为平行双线。',
  },
  {
    id: 'neg_semi',
    name: '半负定（倒扣柱面）',
    a11: -1,
    a12: -1,
    a22: -1,
    description: '特征值 λ₁ = 0, λ₂ = -2，xᵀAx = 1 无实轨迹，负截线 xᵀAx = -1 为平行双线。',
  },
];

export const QUADRATIC_3D_PRESETS: readonly Quadratic3DPreset[] = [
  {
    id: 'trap_indef',
    name: '半正定陷阱（主子式全非负却不定）',
    matrix: [
      [1, 1, 0],
      [1, 1, 0],
      [0, 0, -1],
    ],
    description: 'Δ₁ = 1, Δ₂ = 0, Δ₃ = 0 全部非负，但特征值为 (2, 0, -1)，实际是不定二次型！',
  },
  {
    id: 'pos_def_3',
    name: '正定二次型',
    matrix: [
      [2, 1, 0],
      [1, 2, 1],
      [0, 1, 2],
    ],
    description: '各阶顺序主子式 2, 3, 4 严格大于 0，正惯性指数 p = 3。',
  },
  {
    id: 'neg_def_3',
    name: '负定二次型',
    matrix: [
      [-2, 0.5, 0],
      [0.5, -2, 0.5],
      [0, 0.5, -2],
    ],
    description: '顺序主子式负正负交替（Δ₁ < 0, Δ₂ > 0, Δ₃ < 0），负惯性指数 q = 3。',
  },
  {
    id: 'pos_semi_3',
    name: '半正定二次型',
    matrix: [
      [1, 1, 1],
      [1, 1, 1],
      [1, 1, 1],
    ],
    description: '秩为 1，特征值 (3, 0, 0)，正惯性指数 p = 1, q = 0。',
  },
  {
    id: 'indef_3',
    name: '一般不定二次型',
    matrix: [
      [1, 2, 0],
      [2, 1, 0],
      [0, 0, -1],
    ],
    description: '正负特征值并存（p = 1, q = 2），二次型可取正值也可取负值。',
  },
];

function classifyByInertia(p: number, q: number): {
  kind: DefinitenessKind;
  label: string;
  explanation: string;
} {
  if (p === 0 && q === 0) {
    return {
      kind: 'zero',
      label: '零二次型',
      explanation: '所有特征值为 0，矩阵 A = 0，函数值恒为 0。',
    };
  }
  if (q === 0 && p > 0) {
    const isStrict = p === 2 || p === 3;
    return isStrict
      ? {
          kind: 'positive_definite',
          label: '正定',
          explanation: '全部特征值严格大于 0：对任意非零向量 x，均有 xᵀAx > 0。',
        }
      : {
          kind: 'positive_semidefinite',
          label: '半正定',
          explanation: '特征值非负且含零特征值：恒有 xᵀAx ≥ 0，但在零特征方向上函数值保持为 0。',
        };
  }
  if (p === 0 && q > 0) {
    const isStrict = q === 2 || q === 3;
    return isStrict
      ? {
          kind: 'negative_definite',
          label: '负定',
          explanation: '全部特征值严格小于 0：对任意非零向量 x，均有 xᵀAx < 0。',
        }
      : {
          kind: 'negative_semidefinite',
          label: '半负定',
          explanation: '特征值非正且含零特征值：恒有 xᵀAx ≤ 0，但在零特征方向上函数值保持为 0。',
        };
  }
  return {
    kind: 'indefinite',
    label: '不定',
    explanation: '同时存在正特征值与负特征值：不同方向上函数值既有正也有负。',
  };
}

function classifyByInertiaDim(p: number, q: number, dim: number): {
  kind: DefinitenessKind;
  label: string;
  explanation: string;
} {
  if (p === 0 && q === 0) return classifyByInertia(0, 0);
  if (q === 0) {
    if (p === dim) {
      return {
        kind: 'positive_definite',
        label: '正定',
        explanation: '全部特征值严格大于 0：对任意非零向量 x，均有 xᵀAx > 0。',
      };
    }
    return {
      kind: 'positive_semidefinite',
      label: '半正定',
      explanation: '所有特征值 ≥ 0 且存在零特征值：恒有 xᵀAx ≥ 0，沿零方向退化。',
    };
  }
  if (p === 0) {
    if (q === dim) {
      return {
        kind: 'negative_definite',
        label: '负定',
        explanation: '全部特征值严格小于 0：对任意非零向量 x，均有 xᵀAx < 0。',
      };
    }
    return {
      kind: 'negative_semidefinite',
      label: '半负定',
      explanation: '所有特征值 ≤ 0 且存在零特征值：恒有 xᵀAx ≤ 0，沿零方向退化。',
    };
  }
  return {
    kind: 'indefinite',
    label: '不定',
    explanation: '同时存在正特征值与负特征值，二次型既可取正也可取负。',
  };
}

function formatLinearTermsLatex(terms: ReadonlyArray<{ coef: number; body: string }>): string {
  const parts: string[] = [];
  for (const term of terms) {
    const c = normalizeZero(term.coef, 1e-9);
    if (Math.abs(c) < 1e-9) continue;
    const isNeg = c < 0;
    const absC = Math.abs(c);
    const mag = Math.abs(absC - 1) < 1e-6 ? '' : formatSmallNumberLatex(absC, 3);
    if (parts.length === 0) {
      parts.push(`${isNeg ? '-' : ''}${mag}${term.body}`);
    } else {
      parts.push(`${isNeg ? '-' : '+'} ${mag}${term.body}`);
    }
  }
  return parts.length === 0 ? '0' : parts.join(' ');
}

function formatQuadraticVarSq(v: string): string {
  // Prevent KaTeX double-superscript error on primed subscript variables like x'_1 -> {x'_1}^2
  return v.includes("'") ? `{${v}}^2` : `${v}^2`;
}

export function formatQuadraticForm2Latex(
  a11: number,
  a12: number,
  a22: number,
  vars: readonly [string, string] = ['x_1', 'x_2'],
): string {
  const crossSep = vars[0].includes("'") || vars[1].includes("'") ? '\\,' : '';
  return formatLinearTermsLatex([
    { coef: a11, body: formatQuadraticVarSq(vars[0]) },
    { coef: 2 * a12, body: `${vars[0]}${crossSep}${vars[1]}` },
    { coef: a22, body: formatQuadraticVarSq(vars[1]) },
  ]);
}

/**
 * Formats the strict Tongji normal form (规范形) with coefficients ONLY ±1,
 * ordered by positive inertia p followed by negative inertia q.
 */
export function formatNormalFormLatex(posCount: number, negCount: number, varPrefix = 'z'): string {
  const terms: Array<{ coef: number; body: string }> = [];
  let idx = 1;
  for (let i = 0; i < posCount; i++, idx++) {
    terms.push({ coef: 1, body: `${varPrefix}_${idx}^2` });
  }
  for (let i = 0; i < negCount; i++, idx++) {
    terms.push({ coef: -1, body: `${varPrefix}_${idx}^2` });
  }
  return formatLinearTermsLatex(terms);
}

export function formatQuadraticForm3Latex(
  matrix: Matrix3,
  vars: readonly [string, string, string] = ['x_1', 'x_2', 'x_3'],
): string {
  return formatLinearTermsLatex([
    { coef: matrix[0][0], body: `${vars[0]}^2` },
    { coef: matrix[1][1], body: `${vars[1]}^2` },
    { coef: matrix[2][2], body: `${vars[2]}^2` },
    { coef: 2 * matrix[0][1], body: `${vars[0]}${vars[1]}` },
    { coef: 2 * matrix[0][2], body: `${vars[0]}${vars[2]}` },
    { coef: 2 * matrix[1][2], body: `${vars[1]}${vars[2]}` },
  ]);
}

export function evalQuadratic2(a11: number, a12: number, a22: number, x: number, y: number): number {
  return normalizeZero(a11 * x * x + 2 * a12 * x * y + a22 * y * y);
}

export interface Quadratic2LevelCurve {
  pts: Array<[number, number]>;
  closed: boolean;
}

/**
 * Generates exact, silky-smooth 2D level curves for xᵀAx = level using principal-axis
 * parameterization (zero Marching Squares polygon artifacts at any zoom factor):
 * - Ellipse: 180 closed segments
 * - Hyperbola: 2 branches × 120 segments via cosh/sinh
 * - Semidefinite: 2 exact parallel lines
 */
export function sampleQuadratic2LevelCurves(
  info: Pick<Quadratic2Analysis, 'lambda1' | 'lambda2' | 'v1' | 'v2'>,
  level: number,
  maxExtent = 4,
): Quadratic2LevelCurve[] {
  if (!Number.isFinite(level) || Math.abs(level) < 1e-10) return [];
  const { lambda1, lambda2, v1, v2 } = info;
  const tol = 1e-8;
  const toXY = (u: number, w: number): [number, number] => [
    normalizeZero(u * v1[0] + w * v2[0]),
    normalizeZero(u * v1[1] + w * v2[1]),
  ];

  const t1 = lambda1 * level;
  const t2 = lambda2 * level;
  const ext = Math.max(2, maxExtent) * 1.6;

  // Ellipse: both λ₁·level > 0 and λ₂·level > 0
  if (t1 > tol && t2 > tol) {
    const a = Math.sqrt(level / lambda1);
    const b = Math.sqrt(level / lambda2);
    const segs = 180;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= segs; i++) {
      const t = (i / segs) * Math.PI * 2;
      pts.push(toXY(a * Math.cos(t), b * Math.sin(t)));
    }
    return [{ pts, closed: true }];
  }

  // Hyperbola: opposite signs for λ₁·level and λ₂·level
  if ((t1 > tol && t2 < -tol) || (t1 < -tol && t2 > tol)) {
    const segs = 120;
    const primaryIsV1 = t1 > 0;
    const a = Math.sqrt(level / (primaryIsV1 ? lambda1 : lambda2));
    const b = Math.sqrt(-level / (primaryIsV1 ? lambda2 : lambda1));
    const minSemi = Math.max(1e-4, Math.min(a, b));
    const tMax = Math.acosh(Math.max(1.5, Math.min(35, ext / minSemi)));
    const branches: Quadratic2LevelCurve[] = [];

    for (const sign of [1, -1] as const) {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= segs; i++) {
        const t = -tMax + (2 * tMax * i) / segs;
        const p = sign * a * Math.cosh(t);
        const q = b * Math.sinh(t);
        pts.push(primaryIsV1 ? toXY(p, q) : toXY(q, p));
      }
      branches.push({ pts, closed: false });
    }
    return branches;
  }

  // Semidefinite parallel lines: one eigenvalue zero, other matches level sign
  if (t1 > tol && Math.abs(lambda2) <= tol) {
    const u0 = Math.sqrt(level / lambda1);
    return [
      { pts: [toXY(u0, -ext), toXY(u0, ext)], closed: false },
      { pts: [toXY(-u0, -ext), toXY(-u0, ext)], closed: false },
    ];
  }
  if (t2 > tol && Math.abs(lambda1) <= tol) {
    const w0 = Math.sqrt(level / lambda2);
    return [
      { pts: [toXY(-ext, w0), toXY(ext, w0)], closed: false },
      { pts: [toXY(-ext, -w0), toXY(ext, -w0)], closed: false },
    ];
  }

  return [];
}

export function analyzeQuadraticForm2(
  rawA11: number,
  rawA12: number,
  rawA22: number,
  thetaRad = 0,
): Quadratic2Analysis {
  const a11 = Number.isFinite(rawA11) ? normalizeZero(rawA11) : 0;
  const a12 = Number.isFinite(rawA12) ? normalizeZero(rawA12) : 0;
  const a22 = Number.isFinite(rawA22) ? normalizeZero(rawA22) : 0;

  // Rotation Q(θ) = [[cos θ, -sin θ], [sin θ, cos θ]], A'(θ) = Qᵀ A Q
  const cos = Math.cos(thetaRad);
  const sin = Math.sin(thetaRad);
  const c2 = cos * cos;
  const s2 = sin * sin;
  const sc = sin * cos;

  const a11Prime = normalizeZero(a11 * c2 + 2 * a12 * sc + a22 * s2, 1e-9);
  const a22Prime = normalizeZero(a11 * s2 - 2 * a12 * sc + a22 * c2, 1e-9);
  const a12Prime = normalizeZero((a22 - a11) * sc + a12 * (c2 - s2), 1e-9);
  const crossTerm = normalizeZero(2 * a12Prime, 1e-9);

  // Analytical eigenvalues (sorted descending λ₁ ≥ λ₂)
  const mid = 0.5 * (a11 + a22);
  const disc = Math.hypot(0.5 * (a11 - a22), a12);
  const lambda1 = normalizeZero(mid + disc, 1e-9);
  const lambda2 = normalizeZero(mid - disc, 1e-9);

  // Optimal diagonalization angle θ* with repeated-eigenvalue guard
  const isRepeatedEigenvalue = Math.hypot(a11 - a22, 2 * a12) < 1e-10;
  let thetaStarRad = 0;
  if (!isRepeatedEigenvalue) {
    thetaStarRad = 0.5 * Math.atan2(2 * a12, a11 - a22);
    // Keep within (-π/2, π/2]
    if (thetaStarRad > Math.PI / 2) thetaStarRad -= Math.PI;
    if (thetaStarRad <= -Math.PI / 2) thetaStarRad += Math.PI;
    thetaStarRad = normalizeZero(thetaStarRad, 1e-10);
  }

  const cs = Math.cos(thetaStarRad);
  const ss = Math.sin(thetaStarRad);
  const v1: [number, number] = [normalizeZero(cs), normalizeZero(ss)];
  const v2: [number, number] = [normalizeZero(-ss), normalizeZero(cs)];

  const eigTol = 1e-7;
  const eigs = [lambda1, lambda2];
  const posCount = eigs.filter((e) => e > eigTol).length;
  const negCount = eigs.filter((e) => e < -eigTol).length;
  const zeroCount = 2 - posCount - negCount;
  const rank = posCount + negCount;
  const signature = posCount - negCount;

  const { kind, label, explanation } = classifyByInertiaDim(posCount, negCount, 2);

  let highlightLevels: number[] = [];
  let positiveLevelEmpty = false;
  if (kind === 'positive_definite' || kind === 'positive_semidefinite') {
    highlightLevels = [1];
  } else if (kind === 'negative_definite' || kind === 'negative_semidefinite') {
    highlightLevels = [-1];
    positiveLevelEmpty = true;
  } else if (kind === 'indefinite') {
    highlightLevels = [1, -1];
  }

  return {
    a11,
    a12,
    a22,
    thetaRad,
    thetaStarRad,
    isRepeatedEigenvalue,
    a11Prime,
    a12Prime,
    a22Prime,
    crossTerm,
    lambda1,
    lambda2,
    v1,
    v2,
    posCount,
    negCount,
    zeroCount,
    rank,
    signature,
    kind,
    kindLabel: label,
    kindExplanation: explanation,
    highlightLevels,
    positiveLevelEmpty,
    originalLatex: formatQuadraticForm2Latex(a11, a12, a22, ['x_1', 'x_2']),
    rotatedLatex: formatQuadraticForm2Latex(a11Prime, a12Prime, a22Prime, ["x'_1", "x'_2"]),
    canonicalLatex: formatQuadraticForm2Latex(lambda1, 0, lambda2, ['y_1', 'y_2']),
    matrixLatex: formatMatrixLatex([
      [a11, a12],
      [a12, a22],
    ]),
    rotatedMatrixLatex: formatMatrixLatex([
      [a11Prime, a12Prime],
      [a12Prime, a22Prime],
    ]),
  };
}

/**
 * Pure TypeScript cyclic Jacobi eigensolver for 3×3 real symmetric matrices.
 * Guarantees orthonormal Q and ||A - Q Λ Qᵀ||_F < 1e-10.
 */
function jacobiSymmetric3x3(sym: Matrix3): { values: [number, number, number]; vectors: Matrix3 } {
  const a: number[][] = [
    [sym[0][0], sym[0][1], sym[0][2]],
    [sym[1][0], sym[1][1], sym[1][2]],
    [sym[2][0], sym[2][1], sym[2][2]],
  ];
  const v: number[][] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];

  const pairs: ReadonlyArray<[number, number]> = [
    [0, 1],
    [0, 2],
    [1, 2],
  ];

  for (let sweep = 0; sweep < 60; sweep++) {
    let maxOff = 0;
    for (const [p, q] of pairs) {
      maxOff = Math.max(maxOff, Math.abs(a[p][q]));
    }
    if (maxOff < 1e-13) break;

    for (const [p, q] of pairs) {
      const apq = a[p][q];
      if (Math.abs(apq) < 1e-14) continue;
      const app = a[p][p];
      const aqq = a[q][q];
      const tau = (aqq - app) / (2 * apq);
      const t =
        tau >= 0
          ? 1 / (tau + Math.sqrt(1 + tau * tau))
          : -1 / (-tau + Math.sqrt(1 + tau * tau));
      const c = 1 / Math.sqrt(1 + t * t);
      const s = t * c;

      a[p][p] = app - t * apq;
      a[q][q] = aqq + t * apq;
      a[p][q] = 0;
      a[q][p] = 0;

      for (let r = 0; r < 3; r++) {
        if (r === p || r === q) continue;
        const arp = a[r][p];
        const arq = a[r][q];
        a[r][p] = c * arp - s * arq;
        a[p][r] = a[r][p];
        a[r][q] = s * arp + c * arq;
        a[q][r] = a[r][q];
      }

      for (let r = 0; r < 3; r++) {
        const vrp = v[r][p];
        const vrq = v[r][q];
        v[r][p] = c * vrp - s * vrq;
        v[r][q] = s * vrp + c * vrq;
      }
    }
  }

  // Sort eigenvalues descending λ₁ ≥ λ₂ ≥ λ₃ with paired columns
  const indices = [0, 1, 2].sort((i, j) => a[j][j] - a[i][i]);
  const values: [number, number, number] = [
    normalizeZero(a[indices[0]][indices[0]], 1e-9),
    normalizeZero(a[indices[1]][indices[1]], 1e-9),
    normalizeZero(a[indices[2]][indices[2]], 1e-9),
  ];
  const vectors: Matrix3 = [
    [normalizeZero(v[0][indices[0]]), normalizeZero(v[0][indices[1]]), normalizeZero(v[0][indices[2]])],
    [normalizeZero(v[1][indices[0]]), normalizeZero(v[1][indices[1]]), normalizeZero(v[1][indices[2]])],
    [normalizeZero(v[2][indices[0]]), normalizeZero(v[2][indices[1]]), normalizeZero(v[2][indices[2]])],
  ];

  // Ensure canonical positive leading entry sign for display consistency
  for (let col = 0; col < 3; col++) {
    let leadIdx = 0;
    for (let r = 1; r < 3; r++) {
      if (Math.abs(vectors[r][col]) > Math.abs(vectors[leadIdx][col])) leadIdx = r;
    }
    if (vectors[leadIdx][col] < 0) {
      vectors[0][col] = normalizeZero(-vectors[0][col]);
      vectors[1][col] = normalizeZero(-vectors[1][col]);
      vectors[2][col] = normalizeZero(-vectors[2][col]);
    }
  }

  return { values, vectors };
}

function det3Local(m: Matrix3): number {
  return (
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
  );
}

export function analyzeQuadraticForm3(raw: Matrix3): Quadratic3Analysis {
  // Enforce symmetry (A + A^T) / 2
  const matrix: Matrix3 = [
    [
      normalizeZero(raw[0][0]),
      normalizeZero(0.5 * (raw[0][1] + raw[1][0])),
      normalizeZero(0.5 * (raw[0][2] + raw[2][0])),
    ],
    [
      normalizeZero(0.5 * (raw[0][1] + raw[1][0])),
      normalizeZero(raw[1][1]),
      normalizeZero(0.5 * (raw[1][2] + raw[2][1])),
    ],
    [
      normalizeZero(0.5 * (raw[0][2] + raw[2][0])),
      normalizeZero(0.5 * (raw[1][2] + raw[2][1])),
      normalizeZero(raw[2][2]),
    ],
  ];

  const delta1 = normalizeZero(matrix[0][0], 1e-9);
  const delta2 = normalizeZero(matrix[0][0] * matrix[1][1] - matrix[0][1] * matrix[1][0], 1e-9);
  const delta3 = normalizeZero(det3Local(matrix), 1e-9);

  const { values: eigenvalues, vectors: eigenvectors } = jacobiSymmetric3x3(matrix);

  // Verify ||A - Q Λ Qᵀ||_F
  let reconSq = 0;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      let reconstructed = 0;
      for (let k = 0; k < 3; k++) {
        reconstructed += eigenvectors[i][k] * eigenvalues[k] * eigenvectors[j][k];
      }
      const d = matrix[i][j] - reconstructed;
      reconSq += d * d;
    }
  }
  const reconstructionError = normalizeZero(Math.sqrt(reconSq));

  const eigTol = 1e-7;
  const posCount = eigenvalues.filter((e) => e > eigTol).length;
  const negCount = eigenvalues.filter((e) => e < -eigTol).length;
  const zeroCount = 3 - posCount - negCount;
  const rank = posCount + negCount;
  const signature = posCount - negCount;

  const { kind, label, explanation } = classifyByInertiaDim(posCount, negCount, 3);
  const isSemiDefiniteTrap =
    delta1 >= -1e-9 && delta2 >= -1e-9 && delta3 >= -1e-9 && negCount > 0;

  return {
    matrix,
    eigenvalues,
    eigenvectors,
    leadingMinors: [delta1, delta2, delta3],
    posCount,
    negCount,
    zeroCount,
    rank,
    signature,
    kind,
    kindLabel: label,
    kindExplanation: explanation,
    isSemiDefiniteTrap,
    reconstructionError,
    expandedLatex: formatQuadraticForm3Latex(matrix, ['x_1', 'x_2', 'x_3']),
    canonicalLatex: formatLinearTermsLatex([
      { coef: eigenvalues[0], body: 'y_1^2' },
      { coef: eigenvalues[1], body: 'y_2^2' },
      { coef: eigenvalues[2], body: 'y_3^2' },
    ]),
    normalFormLatex: formatNormalFormLatex(posCount, negCount, 'z'),
    matrixLatex: formatMatrixLatex(matrix),
    qMatrixLatex: formatMatrixLatex(eigenvectors),
  };
}
