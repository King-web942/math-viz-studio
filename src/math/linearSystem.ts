import type { Matrix3 } from './linearTransform';

export interface HomogeneousPreset {
  id: string;
  name: string;
  expectedRank: 0 | 1 | 2 | 3;
  matrix: Matrix3;
  description: string;
}

export interface RrefResult {
  rref: number[][];
  pivotCols: number[];
  freeCols: number[];
  rank: number;
  nullity: number;
}

export interface EquationPlane {
  rowIndex: number;
  normal: [number, number, number];
  isZeroRow: boolean;
}

export interface HomogeneousSolution {
  rref: number[][];
  pivotCols: number[];
  freeCols: number[];
  rank: number;
  nullity: number;
  basis: Array<[number, number, number]>;
  equationPlanes: EquationPlane[];
  rrefLatex: string;
  basisLatexList: string[];
  generalSolutionLatex: string;
}

export const HOMOGENEOUS_PRESETS: readonly HomogeneousPreset[] = [
  {
    id: 'full_rank',
    name: '满秩唯一零解 (r=3)',
    expectedRank: 3,
    matrix: [
      [1, 1, 0],
      [0, 1, 1],
      [1, 0, 1],
    ],
    description: '三个线性无关平面仅在原点 (0, 0, 0) 相交，零空间维数为 0。',
  },
  {
    id: 'rank_2',
    name: '秩-2 交线解空间 (r=2)',
    expectedRank: 2,
    matrix: [
      [1, -1, 1],
      [2, 1, -1],
      [3, 0, 0],
    ],
    description: '第三行等于前两行之和，三个平面共交于一条过原点的直线（nullity = 1）。',
  },
  {
    id: 'rank_1',
    name: '秩-1 平面解空间 (r=1)',
    expectedRank: 1,
    matrix: [
      [1, 2, -1],
      [2, 4, -2],
      [-1, -2, 1],
    ],
    description: '三个方程彼此成比例，约束退化为单一平面，解空间为二维平面（nullity = 2）。',
  },
  {
    id: 'zero_matrix',
    name: '零矩阵全空间 (r=0)',
    expectedRank: 0,
    matrix: [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    description: '无任何线性约束，整个三维空间 ℝ³ 中的任意向量都是 Ax = 0 的解（nullity = 3）。',
  },
];

function cleanZero(val: number, tol = 0): number {
  if (Math.abs(val) <= tol || Object.is(val, -0) || val === 0) {
    return 0;
  }
  return val;
}

function formatEntryLatex(val: number): string {
  const cleaned = cleanZero(val, 1e-8);
  const roundedInt = Math.round(cleaned);
  if (Math.abs(cleaned - roundedInt) < 1e-6) {
    return String(roundedInt === 0 ? 0 : roundedInt);
  }
  const fixed = Number(cleaned.toFixed(3));
  return fixed === 0 ? '0' : String(fixed);
}

function formatVector3Latex(vec: readonly [number, number, number]): string {
  return `\\begin{bmatrix} ${formatEntryLatex(vec[0])} \\\\ ${formatEntryLatex(vec[1])} \\\\ ${formatEntryLatex(vec[2])} \\end{bmatrix}`;
}

export function computeRref(
  matrix: ReadonlyArray<ReadonlyArray<number>>,
  eps = 1e-8,
): RrefResult {
  const rows = matrix.length;
  const cols = rows > 0 ? matrix[0].length : 0;
  if (rows === 0 || cols === 0) {
    return {
      rref: matrix.map((row) => [...row]),
      pivotCols: [],
      freeCols: Array.from({ length: cols }, (_, i) => i),
      rank: 0,
      nullity: cols,
    };
  }

  const a: number[][] = matrix.map((row) => row.map((v) => cleanZero(v)));
  const peak: number[][] = a.map((row) => row.map((v) => Math.abs(v)));
  const rowScale: number[] = a.map((row) => {
    let m = 0;
    for (const v of row) {
      const absV = Math.abs(v);
      if (absV > m) m = absV;
    }
    return m;
  });

  const pivotCols: number[] = [];
  const freeCols: number[] = [];
  let pivotRow = 0;

  for (let col = 0; col < cols; col++) {
    if (pivotRow >= rows) {
      freeCols.push(col);
      continue;
    }

    let bestRow = -1;
    let bestScore = -1;
    for (let r = pivotRow; r < rows; r++) {
      const val = Math.abs(a[r][col]);
      const tol = Math.max(1e-15, eps * peak[r][col]);
      if (val <= tol) continue;
      const scale = rowScale[r] > 0 ? rowScale[r] : val;
      const score = val / scale;
      if (score > bestScore) {
        bestScore = score;
        bestRow = r;
      }
    }

    if (bestRow === -1) {
      for (let r = pivotRow; r < rows; r++) {
        if (Math.abs(a[r][col]) <= Math.max(1e-15, eps * peak[r][col])) {
          a[r][col] = 0;
        }
      }
      freeCols.push(col);
      continue;
    }

    if (bestRow !== pivotRow) {
      [a[pivotRow], a[bestRow]] = [a[bestRow], a[pivotRow]];
      [peak[pivotRow], peak[bestRow]] = [peak[bestRow], peak[pivotRow]];
      [rowScale[pivotRow], rowScale[bestRow]] = [rowScale[bestRow], rowScale[pivotRow]];
    }

    const pivot = a[pivotRow][col];
    const absPivot = Math.abs(pivot);
    a[pivotRow][col] = 1;
    peak[pivotRow][col] = 1;
    let pivotRowMax = 1;
    for (let c = col + 1; c < cols; c++) {
      a[pivotRow][c] = cleanZero(a[pivotRow][c] / pivot);
      peak[pivotRow][c] = peak[pivotRow][c] / absPivot;
      const absEntry = Math.abs(a[pivotRow][c]);
      if (absEntry > pivotRowMax) pivotRowMax = absEntry;
    }
    rowScale[pivotRow] = pivotRowMax;

    for (let r = 0; r < rows; r++) {
      if (r === pivotRow) continue;
      const factor = a[r][col];
      if (Math.abs(factor) <= Math.max(1e-15, eps * peak[r][col])) {
        a[r][col] = 0;
        continue;
      }
      a[r][col] = 0;
      let newRowMax = 0;
      for (let c = 0; c < cols; c++) {
        if (c > col) {
          const sub = Math.abs(factor * a[pivotRow][c]);
          peak[r][c] = Math.max(peak[r][c], Math.abs(a[r][c]), sub);
          a[r][c] -= factor * a[pivotRow][c];
          if (Math.abs(a[r][c]) <= Math.max(1e-15, eps * peak[r][c])) {
            a[r][c] = 0;
          } else {
            a[r][c] = cleanZero(a[r][c]);
          }
        }
        const absEntry = Math.abs(a[r][c]);
        if (absEntry > newRowMax) newRowMax = absEntry;
      }
      rowScale[r] = newRowMax;
    }

    pivotCols.push(col);
    pivotRow++;
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      a[r][c] = cleanZero(a[r][c]);
    }
  }

  const rank = pivotCols.length;
  const nullity = cols - rank;

  return {
    rref: a,
    pivotCols,
    freeCols,
    rank,
    nullity,
  };
}

export function solveHomogeneous3x3(
  matrix: Matrix3,
  eps = 1e-8,
): HomogeneousSolution {
  const { rref, pivotCols, freeCols, rank, nullity } = computeRref(matrix, eps);

  const basis: Array<[number, number, number]> = freeCols.map((freeCol) => {
    const vec: [number, number, number] = [0, 0, 0];
    vec[freeCol] = 1;
    for (let i = 0; i < pivotCols.length; i++) {
      const pCol = pivotCols[i];
      vec[pCol] = cleanZero(-rref[i][freeCol]);
    }
    return vec;
  });

  const equationPlanes: EquationPlane[] = matrix.map((row, rowIndex) => {
    const n0 = cleanZero(row[0], eps);
    const n1 = cleanZero(row[1], eps);
    const n2 = cleanZero(row[2], eps);
    const norm = Math.hypot(n0, n1, n2);
    return {
      rowIndex,
      normal: [n0, n1, n2],
      isZeroRow: norm <= eps,
    };
  });

  const rrefRowsLatex = rref.map(
    (row) =>
      `${formatEntryLatex(row[0])} & ${formatEntryLatex(row[1])} & ${formatEntryLatex(row[2])}`,
  );
  const rrefLatex = `\\begin{bmatrix} ${rrefRowsLatex.join(' \\\\ ')} \\end{bmatrix}`;

  const basisLatexList = basis.map(
    (vec, idx) => `\\eta_${idx + 1} = ${formatVector3Latex(vec)}`,
  );

  const generalSolutionLatex =
    basis.length === 0
      ? 'x = \\mathbf{0}'
      : `x = ${basis
          .map((vec, idx) => `k_${idx + 1}${formatVector3Latex(vec)}`)
          .join(' + ')}`;

  return {
    rref,
    pivotCols,
    freeCols,
    rank,
    nullity,
    basis,
    equationPlanes,
    rrefLatex,
    basisLatexList,
    generalSolutionLatex,
  };
}

export function combineBasisVectors(
  basis: ReadonlyArray<[number, number, number]>,
  coeffs: ReadonlyArray<number>,
): [number, number, number] {
  let x = 0;
  let y = 0;
  let z = 0;
  const count = Math.min(basis.length, coeffs.length);
  for (let i = 0; i < count; i++) {
    const k = coeffs[i];
    const vec = basis[i];
    x += k * vec[0];
    y += k * vec[1];
    z += k * vec[2];
  }
  return [cleanZero(x), cleanZero(y), cleanZero(z)];
}
