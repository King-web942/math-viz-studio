/**
 * Pure TypeScript kernel for non-homogeneous linear systems Ax = b (3×2 and 3×3),
 * the Four Fundamental Subspaces, singularity-safe Least Squares (including
 * minimum-norm solution when A^T A is singular), and 2D scatter linear regression.
 */
import { normalizeZero } from '../engines/scene3d/mathZUp';
import { computeRref } from './linearSystem';

export type LsMatrixShape = '3x2' | '3x3';
export type SolutionStatus = 'unique' | 'infinite' | 'none';

export interface LeastSquaresPreset {
  id: string;
  name: string;
  shape: LsMatrixShape;
  matrix: number[][];
  b: [number, number, number];
  description: string;
}

export interface FourSubspacesResult {
  rank: number;
  rows: number;
  cols: number;
  colBasis: number[][];
  rowBasis: number[][];
  nullBasis: number[][];
  leftNullBasis: number[][];
  colDim: number;
  rowDim: number;
  nullDim: number;
  leftNullDim: number;
  colLeftNullMaxDot: number;
  rowNullMaxDot: number;
}

export interface LeastSquaresAnalysis {
  shape: LsMatrixShape;
  rows: number;
  cols: number;
  matrix: number[][];
  b: [number, number, number];
  rrefA: number[][];
  rrefAugmented: number[][];
  pivotCols: number[];
  freeCols: number[];
  rank: number;
  nullity: number;
  hasSolution: boolean;
  solutionStatus: SolutionStatus;
  xParticular: number[] | null;
  subspaces: FourSubspacesResult;
  isColumnFullRank: boolean;
  warning: string | null;
  ata: number[][];
  atb: number[];
  xHat: number[];
  bHat: [number, number, number];
  residual: [number, number, number];
  residualNorm: number;
  sse: number;
  normalEqResidual: number;
  atResidualNorm: number;
  matrixLatex: string;
  bLatex: string;
  augmentedRrefLatex: string;
  generalSolutionLatex: string;
  ataLatex: string;
  atbLatex: string;
  xHatLatex: string;
  bHatLatex: string;
  residualLatex: string;
  colBasisLatex: string[];
  rowBasisLatex: string[];
  nullBasisLatex: string[];
  leftNullBasisLatex: string[];
}

export interface ScatterPoint2D {
  id: number;
  x: number;
  y: number;
}

export interface LinearRegressionResult {
  valid: boolean;
  reason: string | null;
  pointCount: number;
  c0: number;
  c1: number;
  yHat: number[];
  residuals: number[];
  sse: number;
  rSquared: number;
  sumE: number;
  sumXE: number;
  lineLatex: string;
  normalEqLatex: string;
  designMatrixLatex: string;
  obsVectorLatex: string;
}

export const LEAST_SQUARES_PRESETS: readonly LeastSquaresPreset[] = [
  {
    id: 'unique_3x3',
    name: '唯一解 (3×3)',
    shape: '3x3',
    matrix: [
      [2, 1, 0],
      [0, 2, 1],
      [1, 0, 2],
    ],
    b: [3, 3, 3],
    description: '满秩 3×3 方程组：列空间张满 ℝ³，零空间仅含原点，存在唯一精确解 x = (1, 1, 1)ᵀ。',
  },
  {
    id: 'infinite_3x3',
    name: '无穷多解（平移零空间）',
    shape: '3x3',
    matrix: [
      [1, -1, 1],
      [2, 1, -1],
      [3, 0, 0],
    ],
    b: [1, 2, 3],
    description: '秩为 2 且 b ∈ Col(A)：解集是齐次零空间直线沿特解 xₚ 平移后的仿射直线 x = xₚ + k₁η₁。',
  },
  {
    id: 'ls_3x2',
    name: '无解最小二乘 (3×2 投影)',
    shape: '3x2',
    matrix: [
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    b: [1, 2, 3],
    description: '超定列满秩 3×2 系统：b 不在列空间平面内，通过正交投影 b̂ = Ax̂ 使残差 e ∈ Null(Aᵀ) 最短。',
  },
  {
    id: 'rank_def_3x2',
    name: '列秩亏退化 (3×2)',
    shape: '3x2',
    matrix: [
      [1, 2],
      [1, 2],
      [0, 0],
    ],
    b: [1, 2, 1.5],
    description: '两列线性相关导致 AᵀA 奇异：投影 b̂ 唯一但最小二乘解 x̂ 不唯一，系统给出最小范数解。',
  },
];

export const DEFAULT_REGRESSION_POINTS: readonly ScatterPoint2D[] = [
  { id: 1, x: -2, y: -1.1 },
  { id: 2, x: -1, y: 0.2 },
  { id: 3, x: 0, y: 0.9 },
  { id: 4, x: 1, y: 2.3 },
  { id: 5, x: 2, y: 2.9 },
];

export const REGRESSION_PRESETS: ReadonlyArray<{
  id: string;
  name: string;
  points: ScatterPoint2D[];
}> = [
  {
    id: 'linear_trend',
    name: '线性趋势',
    points: [
      { id: 1, x: -2, y: -1.1 },
      { id: 2, x: -1, y: 0.2 },
      { id: 3, x: 0, y: 0.9 },
      { id: 4, x: 1, y: 2.3 },
      { id: 5, x: 2, y: 2.9 },
    ],
  },
  {
    id: 'noisy_scatter',
    name: '噪声散点',
    points: [
      { id: 1, x: -2.4, y: -0.2 },
      { id: 2, x: -1.3, y: -1.3 },
      { id: 3, x: -0.2, y: 1.4 },
      { id: 4, x: 0.7, y: 0.3 },
      { id: 5, x: 1.6, y: 2.4 },
      { id: 6, x: 2.5, y: 1.6 },
    ],
  },
  {
    id: 'vertical_degenerate',
    name: '竖直退化反例',
    points: [
      { id: 1, x: 1, y: -1.5 },
      { id: 2, x: 1, y: 0.2 },
      { id: 3, x: 1, y: 1.8 },
    ],
  },
];

function dotVec(a: readonly number[], b: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

function normVec(a: readonly number[]): number {
  return Math.hypot(...a);
}

function transpose(m: ReadonlyArray<ReadonlyArray<number>>): number[][] {
  const rows = m.length;
  const cols = rows > 0 ? m[0].length : 0;
  const out: number[][] = Array.from({ length: cols }, () => new Array<number>(rows).fill(0));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      out[c][r] = normalizeZero(m[r][c]);
    }
  }
  return out;
}

function matMul(a: ReadonlyArray<ReadonlyArray<number>>, b: ReadonlyArray<ReadonlyArray<number>>): number[][] {
  const m = a.length;
  const kLen = m > 0 ? a[0].length : 0;
  const n = b.length > 0 ? b[0].length : 0;
  const out: number[][] = Array.from({ length: m }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      let s = 0;
      for (let k = 0; k < kLen; k++) s += a[i][k] * b[k][j];
      out[i][j] = normalizeZero(s);
    }
  }
  return out;
}

function matVec(a: ReadonlyArray<ReadonlyArray<number>>, v: readonly number[]): number[] {
  return a.map((row) => normalizeZero(dotVec(row, v)));
}

/** Modified Gram-Schmidt orthonormalization returning only independent unit vectors. */
function orthonormalize(vectors: ReadonlyArray<readonly number[]>, eps = 1e-9): number[][] {
  const basis: number[][] = [];
  for (const raw of vectors) {
    const v = raw.map((val) => val);
    for (const q of basis) {
      const proj = dotVec(v, q);
      for (let i = 0; i < v.length; i++) v[i] -= proj * q[i];
    }
    const len = normVec(v);
    if (Number.isFinite(len) && len > eps) {
      basis.push(v.map((val) => normalizeZero(val / len)));
    }
  }
  return basis;
}

/** Solves a small square full-rank linear system M x = rhs with partial pivoting. */
function solveSquareSystem(M: ReadonlyArray<ReadonlyArray<number>>, rhs: readonly number[]): number[] {
  const n = M.length;
  const a: number[][] = M.map((row, i) => [...row, rhs[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(a[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(a[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-12) {
      return new Array<number>(n).fill(0);
    }
    if (pivotRow !== col) {
      [a[col], a[pivotRow]] = [a[pivotRow], a[col]];
    }
    const piv = a[col][col];
    for (let c = col; c <= n; c++) a[col][c] /= piv;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r][col];
      for (let c = col; c <= n; c++) a[r][c] -= factor * a[col][c];
    }
  }
  return a.map((row) => normalizeZero(row[n]));
}

export function formatSmallNumberLatex(v: number, decimals = 3): string {
  const c = normalizeZero(v, 1e-9);
  if (Math.abs(c) < 1e-9) return '0';
  const roundedInt = Math.round(c);
  if (Math.abs(c - roundedInt) < 1e-6) return String(roundedInt === 0 ? 0 : roundedInt);
  const fixed = Number(c.toFixed(decimals));
  return fixed === 0 ? '0' : String(fixed);
}

export function formatErrorScalar(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a < 1e-6) return '0';
  if (a < 1e-4) return '< 10^{-4}';
  return a.toFixed(4);
}

export function formatVectorLatex(v: readonly number[], decimals = 3): string {
  return `\\begin{bmatrix} ${v.map((x) => formatSmallNumberLatex(x, decimals)).join(' \\\\ ')} \\end{bmatrix}`;
}

export function formatMatrixLatex(m: ReadonlyArray<ReadonlyArray<number>>, decimals = 3): string {
  const rows = m.map((row) => row.map((x) => formatSmallNumberLatex(x, decimals)).join(' & '));
  return `\\begin{bmatrix} ${rows.join(' \\\\ ')} \\end{bmatrix}`;
}

function formatAugmentedMatrixLatex(m: ReadonlyArray<ReadonlyArray<number>>, colsA: number): string {
  const colSpec = `${'c'.repeat(colsA)}|c`;
  const rows = m.map((row) => row.map((x) => formatSmallNumberLatex(x, 3)).join(' & '));
  return `\\left[\\begin{array}{${colSpec}} ${rows.join(' \\\\ ')} \\end{array}\\right]`;
}

function computeNullBasisFromRref(
  rref: ReadonlyArray<ReadonlyArray<number>>,
  pivotCols: readonly number[],
  freeCols: readonly number[],
  numCols: number,
): number[][] {
  return freeCols.map((freeCol) => {
    const vec = new Array<number>(numCols).fill(0);
    vec[freeCol] = 1;
    for (let i = 0; i < pivotCols.length; i++) {
      vec[pivotCols[i]] = normalizeZero(-rref[i][freeCol]);
    }
    return vec;
  });
}

function maxCrossDot(basisA: ReadonlyArray<readonly number[]>, basisB: ReadonlyArray<readonly number[]>): number {
  let maxVal = 0;
  for (const u of basisA) {
    for (const v of basisB) {
      const d = Math.abs(dotVec(u, v));
      if (d > maxVal) maxVal = d;
    }
  }
  return normalizeZero(maxVal);
}

export function solveLinearSystemAndLeastSquares(
  rawMatrix: ReadonlyArray<ReadonlyArray<number>>,
  rawB: readonly [number, number, number],
  eps = 1e-8,
): LeastSquaresAnalysis {
  const rows = 3;
  const cols = rawMatrix[0]?.length === 2 ? 2 : 3;
  const shape: LsMatrixShape = cols === 2 ? '3x2' : '3x3';

  const matrix: number[][] = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => {
      const val = rawMatrix[r]?.[c] ?? 0;
      return Number.isFinite(val) ? normalizeZero(val) : 0;
    }),
  );
  const b: [number, number, number] = [
    Number.isFinite(rawB[0]) ? normalizeZero(rawB[0]) : 0,
    Number.isFinite(rawB[1]) ? normalizeZero(rawB[1]) : 0,
    Number.isFinite(rawB[2]) ? normalizeZero(rawB[2]) : 0,
  ];

  const rrefARes = computeRref(matrix, eps);
  const augmented = matrix.map((row, r) => [...row, b[r]]);
  const rrefAugRes = computeRref(augmented, eps);

  const hasSolution = !rrefAugRes.pivotCols.includes(cols);
  const solutionStatus: SolutionStatus = !hasSolution
    ? 'none'
    : rrefARes.nullity === 0
      ? 'unique'
      : 'infinite';

  const rank = rrefARes.rank;
  const nullity = rrefARes.nullity;

  let xParticular: number[] | null = null;
  if (hasSolution) {
    const xp = new Array<number>(cols).fill(0);
    for (let i = 0; i < rrefARes.pivotCols.length; i++) {
      xp[rrefARes.pivotCols[i]] = normalizeZero(rrefAugRes.rref[i][cols]);
    }
    xParticular = xp;
  }

  // Four Fundamental Subspaces
  const colBasis = rrefARes.pivotCols.map((pCol) => matrix.map((row) => normalizeZero(row[pCol])));
  const rowBasis = rrefARes.rref.slice(0, rank).map((row) => row.map((val) => normalizeZero(val)));
  const nullBasis = computeNullBasisFromRref(rrefARes.rref, rrefARes.pivotCols, rrefARes.freeCols, cols);

  const aT = transpose(matrix);
  const rrefATRes = computeRref(aT, eps);
  const leftNullBasis = computeNullBasisFromRref(rrefATRes.rref, rrefATRes.pivotCols, rrefATRes.freeCols, rows);

  const subspaces: FourSubspacesResult = {
    rank,
    rows,
    cols,
    colBasis,
    rowBasis,
    nullBasis,
    leftNullBasis,
    colDim: colBasis.length,
    rowDim: rowBasis.length,
    nullDim: nullBasis.length,
    leftNullDim: leftNullBasis.length,
    colLeftNullMaxDot: maxCrossDot(colBasis, leftNullBasis),
    rowNullMaxDot: maxCrossDot(rowBasis, nullBasis),
  };

  // Normal equations A^T A x = A^T b
  const ata = matMul(aT, matrix);
  const atb = matVec(aT, b);

  // Singularity-safe projection onto Col(A) using orthonormal basis Q_c
  const qc = orthonormalize(colBasis, 1e-9);
  const bHatArr = [0, 0, 0];
  for (const u of qc) {
    const coef = dotVec(u, b);
    for (let i = 0; i < 3; i++) bHatArr[i] += coef * u[i];
  }
  const bHat: [number, number, number] = [
    normalizeZero(bHatArr[0]),
    normalizeZero(bHatArr[1]),
    normalizeZero(bHatArr[2]),
  ];
  const residual: [number, number, number] = [
    normalizeZero(b[0] - bHat[0]),
    normalizeZero(b[1] - bHat[1]),
    normalizeZero(b[2] - bHat[2]),
  ];
  const residualNorm = normalizeZero(normVec(residual));
  const sse = normalizeZero(residualNorm * residualNorm);

  // Singularity-safe minimum-norm least-squares xHat = A^+ b
  let xHat = new Array<number>(cols).fill(0);
  if (rank > 0) {
    const vBasis = orthonormalize(rowBasis, 1e-9); // r orthonormal vectors in R^n
    const rCount = vBasis.length;
    if (rCount > 0) {
      // B = A V (3 × r), strictly full column rank
      const avCols = vBasis.map((v) => matVec(matrix, v));
      const btB: number[][] = Array.from({ length: rCount }, (_, i) =>
        Array.from({ length: rCount }, (_, j) => dotVec(avCols[i], avCols[j])),
      );
      const btBhat = avCols.map((colVec) => dotVec(colVec, bHat));
      const cVec = solveSquareSystem(btB, btBhat);
      const accum = new Array<number>(cols).fill(0);
      for (let i = 0; i < rCount; i++) {
        for (let j = 0; j < cols; j++) accum[j] += cVec[i] * vBasis[i][j];
      }
      xHat = accum.map((val) => normalizeZero(val));
    }
  }

  const ataXhat = matVec(ata, xHat);
  const normalEqResidual = normalizeZero(normVec(ataXhat.map((val, i) => val - atb[i])));
  const atResidualNorm = normalizeZero(normVec(matVec(aT, residual)));

  const isColumnFullRank = rank === cols;
  const warning = !isColumnFullRank
    ? '列向量线性相关，投影 b̂ 唯一但最小二乘解 x̂ 不唯一（下方已给出最小范数解）'
    : null;

  let generalSolutionLatex = '';
  if (!hasSolution) {
    generalSolutionLatex = '\\text{无精确解（}\\mathbf{b} \\notin \\operatorname{Col}(A)\\text{）}';
  } else if (solutionStatus === 'unique' && xParticular) {
    generalSolutionLatex = `\\mathbf{x} = ${formatVectorLatex(xParticular)}`;
  } else if (xParticular) {
    const hTerms = nullBasis.map((vec, idx) => `k_${idx + 1}${formatVectorLatex(vec)}`);
    generalSolutionLatex = `\\mathbf{x} = ${formatVectorLatex(xParticular)} + ${hTerms.join(' + ')}`;
  }

  return {
    shape,
    rows,
    cols,
    matrix,
    b,
    rrefA: rrefARes.rref,
    rrefAugmented: rrefAugRes.rref,
    pivotCols: rrefARes.pivotCols,
    freeCols: rrefARes.freeCols,
    rank,
    nullity,
    hasSolution,
    solutionStatus,
    xParticular,
    subspaces,
    isColumnFullRank,
    warning,
    ata,
    atb,
    xHat,
    bHat,
    residual,
    residualNorm,
    sse,
    normalEqResidual,
    atResidualNorm,
    matrixLatex: formatMatrixLatex(matrix),
    bLatex: formatVectorLatex(b),
    augmentedRrefLatex: formatAugmentedMatrixLatex(rrefAugRes.rref, cols),
    generalSolutionLatex,
    ataLatex: formatMatrixLatex(ata),
    atbLatex: formatVectorLatex(atb),
    xHatLatex: formatVectorLatex(xHat),
    bHatLatex: formatVectorLatex(bHat),
    residualLatex: formatVectorLatex(residual),
    colBasisLatex: colBasis.map((v) => formatVectorLatex(v)),
    rowBasisLatex: rowBasis.map((v) => formatVectorLatex(v)),
    nullBasisLatex: nullBasis.map((v) => formatVectorLatex(v)),
    leftNullBasisLatex: leftNullBasis.map((v) => formatVectorLatex(v)),
  };
}

export function solveLinearRegression2D(points: readonly ScatterPoint2D[]): LinearRegressionResult {
  const n = points.length;
  if (n < 2) {
    return {
      valid: false,
      reason: '散点数量不足（至少需要 2 个散点才能确定拟合直线）',
      pointCount: n,
      c0: 0,
      c1: 0,
      yHat: [],
      residuals: [],
      sse: 0,
      rSquared: 0,
      sumE: 0,
      sumXE: 0,
      lineLatex: '\\text{待添加散点}',
      normalEqLatex: '',
      designMatrixLatex: '',
      obsVectorLatex: '',
    };
  }

  let s1 = 0;
  let sx = 0;
  let sxx = 0;
  let sy = 0;
  let sxy = 0;
  for (const p of points) {
    s1 += 1;
    sx += p.x;
    sxx += p.x * p.x;
    sy += p.y;
    sxy += p.x * p.y;
  }

  const xMean = sx / n;
  let varX = 0;
  for (const p of points) {
    const dx = p.x - xMean;
    varX += dx * dx;
  }

  const shownRows = points.slice(0, 5);
  const ellipsisRow = points.length > 5 ? '\\\\ \\vdots & \\vdots' : '';
  const designMatrixLatex = `\\begin{bmatrix} ${shownRows.map((p) => `1 & ${formatSmallNumberLatex(p.x, 2)}`).join(' \\\\ ')}${ellipsisRow} \\end{bmatrix}`;
  const obsEllipsis = points.length > 5 ? '\\\\ \\vdots' : '';
  const obsVectorLatex = `\\begin{bmatrix} ${shownRows.map((p) => formatSmallNumberLatex(p.y, 2)).join(' \\\\ ')}${obsEllipsis} \\end{bmatrix}`;

  if (varX < 1e-10) {
    return {
      valid: false,
      reason: '所有散点横坐标相同，设计矩阵 A = [1, x] 列秩亏（AᵀA 奇异），无法确定唯一拟合直线。',
      pointCount: n,
      c0: 0,
      c1: 0,
      yHat: [],
      residuals: [],
      sse: 0,
      rSquared: 0,
      sumE: 0,
      sumXE: 0,
      lineLatex: '\\text{A}^\\top\\text{A 奇异（竖直点列）}',
      normalEqLatex: `\\begin{bmatrix} ${s1} & ${formatSmallNumberLatex(sx, 2)} \\\\ ${formatSmallNumberLatex(sx, 2)} & ${formatSmallNumberLatex(sxx, 2)} \\end{bmatrix}\\hat{\\mathbf{c}} = \\begin{bmatrix} ${formatSmallNumberLatex(sy, 2)} \\\\ ${formatSmallNumberLatex(sxy, 2)} \\end{bmatrix}`,
      designMatrixLatex,
      obsVectorLatex,
    };
  }

  const det = s1 * sxx - sx * sx;
  const c0 = normalizeZero((sxx * sy - sx * sxy) / det);
  const c1 = normalizeZero((s1 * sxy - sx * sy) / det);

  const yMean = sy / n;
  let sse = 0;
  let sst = 0;
  let sumE = 0;
  let sumXE = 0;
  const yHat: number[] = [];
  const residuals: number[] = [];

  for (const p of points) {
    const pred = normalizeZero(c0 + c1 * p.x);
    const err = normalizeZero(p.y - pred);
    yHat.push(pred);
    residuals.push(err);
    sse += err * err;
    const dy = p.y - yMean;
    sst += dy * dy;
    sumE += err;
    sumXE += p.x * err;
  }

  sse = normalizeZero(sse);
  sumE = normalizeZero(sumE);
  sumXE = normalizeZero(sumXE);
  const rSquared = sst < 1e-12 ? (sse < 1e-12 ? 1 : 0) : normalizeZero(Math.max(0, Math.min(1, 1 - sse / sst)));

  const c1Str = formatSmallNumberLatex(c1, 3);
  const c0Abs = Math.abs(c0);
  const c0Str = formatSmallNumberLatex(c0Abs, 3);
  const lineParts: string[] = [];
  if (Math.abs(c1) >= 1e-9) {
    lineParts.push(Math.abs(c1 - 1) < 1e-6 ? 'x' : Math.abs(c1 + 1) < 1e-6 ? '-x' : `${c1Str}x`);
  }
  if (c0Abs >= 1e-9 || lineParts.length === 0) {
    if (lineParts.length === 0) {
      lineParts.push(formatSmallNumberLatex(c0, 3));
    } else {
      lineParts.push(`${c0 >= 0 ? '+' : '-'} ${c0Str}`);
    }
  }

  const normalEqLatex = `\\begin{bmatrix} ${s1} & ${formatSmallNumberLatex(sx, 2)} \\\\ ${formatSmallNumberLatex(sx, 2)} & ${formatSmallNumberLatex(sxx, 2)} \\end{bmatrix}\\begin{bmatrix} ${formatSmallNumberLatex(c0, 3)} \\\\ ${formatSmallNumberLatex(c1, 3)} \\end{bmatrix} = \\begin{bmatrix} ${formatSmallNumberLatex(sy, 2)} \\\\ ${formatSmallNumberLatex(sxy, 2)} \\end{bmatrix}`;

  return {
    valid: true,
    reason: null,
    pointCount: n,
    c0,
    c1,
    yHat,
    residuals,
    sse,
    rSquared,
    sumE,
    sumXE,
    lineLatex: `\\hat{y} = ${lineParts.join(' ')}`,
    normalEqLatex,
    designMatrixLatex,
    obsVectorLatex,
  };
}
