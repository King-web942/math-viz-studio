export type Matrix2 = [[number, number], [number, number]];
export type Matrix3 = [
  [number, number, number],
  [number, number, number],
  [number, number, number],
];

export type TransformDimension = '2d' | '3d';

export interface TransformPreset2D {
  id: string;
  name: string;
  matrix: Matrix2;
  description: string;
}

export interface TransformPreset3D {
  id: string;
  name: string;
  matrix: Matrix3;
  description: string;
}

export interface DeterminantClassification {
  det: number;
  absDet: number;
  rank: number;
  orientation: 'positive' | 'reversed' | 'collapsed';
  collapsedDim: number;
  label: string;
}

export const IDENTITY_2: Matrix2 = [
  [1, 0],
  [0, 1],
];

export const IDENTITY_3: Matrix3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

const COS_45 = Math.SQRT1_2;
const SIN_45 = Math.SQRT1_2;

export const TRANSFORM_PRESETS_2D: readonly TransformPreset2D[] = [
  {
    id: 'rotation',
    name: '旋转变换 (45°)',
    matrix: [
      [Number(COS_45.toFixed(4)), Number((-SIN_45).toFixed(4))],
      [Number(SIN_45.toFixed(4)), Number(COS_45.toFixed(4))],
    ],
    description: '正交旋转矩阵：保持长度、角度与面积不变，det(A) = +1。',
  },
  {
    id: 'shear',
    name: '水平错切',
    matrix: [
      [1, 1.2],
      [0, 1],
    ],
    description: '沿 x 方向水平错切：单位正方形变为平行四边形，面积仍为 1。',
  },
  {
    id: 'scale',
    name: '非均匀缩放',
    matrix: [
      [1.8, 0],
      [0, 0.6],
    ],
    description: '沿坐标轴不同比例拉伸与压缩，面积按 |det(A)| = 1.08 倍缩放。',
  },
  {
    id: 'reflection',
    name: '镜像反射',
    matrix: [
      [0, 1],
      [1, 0],
    ],
    description: '关于直线 y = x 对称翻转：det(A) = -1，平面定向发生反转。',
  },
  {
    id: 'singular',
    name: '奇异降维投影',
    matrix: [
      [1, 0.5],
      [2, 1],
    ],
    description: '列向量线性相关（rank = 1, det = 0）：整个平面被压扁到一条直线上。',
  },
];

export const TRANSFORM_PRESETS_3D: readonly TransformPreset3D[] = [
  {
    id: 'rotation_z',
    name: '绕 Z 轴旋转 (45°)',
    matrix: [
      [Number(COS_45.toFixed(4)), Number((-SIN_45).toFixed(4)), 0],
      [Number(SIN_45.toFixed(4)), Number(COS_45.toFixed(4)), 0],
      [0, 0, 1],
    ],
    description: '绕 z 轴旋转 45° 的三维刚体旋转，保持体积与右手定则不变。',
  },
  {
    id: 'shear_3d',
    name: '三维错切',
    matrix: [
      [1, 0.7, 0.3],
      [0, 1, 0.5],
      [0, 0, 1],
    ],
    description: '上三角剪切矩阵：主对角线全为 1，方体倾斜变形但体积 det(A) = 1 不变。',
  },
  {
    id: 'scale_3d',
    name: '非均匀缩放',
    matrix: [
      [1.5, 0, 0],
      [0, 0.7, 0],
      [0, 0, 1.2],
    ],
    description: '沿 x/y/z 三轴独立缩放，单位立方体变为体积 1.26 的长方体。',
  },
  {
    id: 'reflection_3d',
    name: '镜像反射',
    matrix: [
      [-1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    description: '关于 yOz 平面的镜面反射：det(A) = -1，右手系翻转为左手系。',
  },
  {
    id: 'singular_3d',
    name: '奇异降维投影',
    matrix: [
      [1, 0, 0.5],
      [0, 1, 0.5],
      [0, 0, 0],
    ],
    description: '秩为 2 的奇异矩阵（det = 0）：三维空间被压缩进二维平面 z = 0。',
  },
];

function clampUnit(t: number): number {
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.min(1, t));
}

function cleanZero(val: number): number {
  return Object.is(val, -0) || val === 0 ? 0 : val;
}

function formatMatrixCell(val: number, digits: number): string {
  const safeDigits = Math.max(0, Math.min(10, Math.floor(digits)));
  const threshold = 0.5 * Math.pow(10, -safeDigits);
  const cleaned = Math.abs(val) < threshold ? 0 : val;
  const fixed = cleaned.toFixed(safeDigits);
  if (fixed.startsWith('-0') && Number(fixed) === 0) {
    return (0).toFixed(safeDigits);
  }
  return fixed;
}

export function det2(m: Matrix2): number {
  return cleanZero(m[0][0] * m[1][1] - m[0][1] * m[1][0]);
}

export function det3(m: Matrix3): number {
  const [r0, r1, r2] = m;
  const d =
    r0[0] * (r1[1] * r2[2] - r1[2] * r2[1]) -
    r0[1] * (r1[0] * r2[2] - r1[2] * r2[0]) +
    r0[2] * (r1[0] * r2[1] - r1[1] * r2[0]);
  return cleanZero(d);
}

export function lerpMatrix2(a: Matrix2, b: Matrix2, t: number): Matrix2 {
  const s = clampUnit(t);
  const inv = 1 - s;
  return [
    [
      cleanZero(inv * a[0][0] + s * b[0][0]),
      cleanZero(inv * a[0][1] + s * b[0][1]),
    ],
    [
      cleanZero(inv * a[1][0] + s * b[1][0]),
      cleanZero(inv * a[1][1] + s * b[1][1]),
    ],
  ];
}

export function lerpMatrix3(a: Matrix3, b: Matrix3, t: number): Matrix3 {
  const s = clampUnit(t);
  const inv = 1 - s;
  return [
    [
      cleanZero(inv * a[0][0] + s * b[0][0]),
      cleanZero(inv * a[0][1] + s * b[0][1]),
      cleanZero(inv * a[0][2] + s * b[0][2]),
    ],
    [
      cleanZero(inv * a[1][0] + s * b[1][0]),
      cleanZero(inv * a[1][1] + s * b[1][1]),
      cleanZero(inv * a[1][2] + s * b[1][2]),
    ],
    [
      cleanZero(inv * a[2][0] + s * b[2][0]),
      cleanZero(inv * a[2][1] + s * b[2][1]),
      cleanZero(inv * a[2][2] + s * b[2][2]),
    ],
  ];
}

export function interpolateFromIdentity2(target: Matrix2, t: number): Matrix2 {
  return lerpMatrix2(IDENTITY_2, target, t);
}

export function interpolateFromIdentity3(target: Matrix3, t: number): Matrix3 {
  return lerpMatrix3(IDENTITY_3, target, t);
}

export function applyMatrix2(
  m: Matrix2,
  v: { x: number; y: number },
): { x: number; y: number } {
  return {
    x: cleanZero(m[0][0] * v.x + m[0][1] * v.y),
    y: cleanZero(m[1][0] * v.x + m[1][1] * v.y),
  };
}

export function applyMatrix3(
  m: Matrix3,
  v: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  return {
    x: cleanZero(m[0][0] * v.x + m[0][1] * v.y + m[0][2] * v.z),
    y: cleanZero(m[1][0] * v.x + m[1][1] * v.y + m[1][2] * v.z),
    z: cleanZero(m[2][0] * v.x + m[2][1] * v.y + m[2][2] * v.z),
  };
}

function computeRankFromRows(rowsInput: number[][], eps: number): number {
  const rows = rowsInput.length;
  const cols = rows > 0 ? rowsInput[0].length : 0;
  if (rows === 0 || cols === 0) return 0;

  const mat = rowsInput.map((row) => row.map((v) => cleanZero(v)));
  const peak = mat.map((row) => row.map((v) => Math.abs(v)));
  const rowScale = mat.map((row) => {
    let m = 0;
    for (const v of row) {
      const a = Math.abs(v);
      if (a > m) m = a;
    }
    return m;
  });

  let pivotRow = 0;
  for (let col = 0; col < cols && pivotRow < rows; col++) {
    let bestRow = -1;
    let bestScore = -1;
    for (let r = pivotRow; r < rows; r++) {
      const val = Math.abs(mat[r][col]);
      const tol = Math.max(1e-15, eps * peak[r][col]);
      if (val <= tol) continue;
      const scale = rowScale[r] > 0 ? rowScale[r] : val;
      const score = val / scale;
      if (score > bestScore) {
        bestScore = score;
        bestRow = r;
      }
    }

    if (bestRow === -1) continue;

    if (bestRow !== pivotRow) {
      [mat[pivotRow], mat[bestRow]] = [mat[bestRow], mat[pivotRow]];
      [peak[pivotRow], peak[bestRow]] = [peak[bestRow], peak[pivotRow]];
      [rowScale[pivotRow], rowScale[bestRow]] = [rowScale[bestRow], rowScale[pivotRow]];
    }

    const pivot = mat[pivotRow][col];
    for (let r = pivotRow + 1; r < rows; r++) {
      const factor = mat[r][col] / pivot;
      const factorTol = Math.max(1e-15, eps * peak[r][col]) / Math.abs(pivot);
      if (Math.abs(factor) <= factorTol) {
        mat[r][col] = 0;
        continue;
      }
      mat[r][col] = 0;
      let newRowMax = 0;
      for (let c = col + 1; c < cols; c++) {
        const sub = Math.abs(factor * mat[pivotRow][c]);
        peak[r][c] = Math.max(peak[r][c], Math.abs(mat[r][c]), sub);
        mat[r][c] -= factor * mat[pivotRow][c];
        if (Math.abs(mat[r][c]) <= Math.max(1e-15, eps * peak[r][c])) {
          mat[r][c] = 0;
        }
        const absEntry = Math.abs(mat[r][c]);
        if (absEntry > newRowMax) newRowMax = absEntry;
      }
      rowScale[r] = newRowMax;
    }

    pivotRow++;
  }

  return pivotRow;
}

export function rank2(m: Matrix2, eps = 1e-6): number {
  return computeRankFromRows(
    [
      [m[0][0], m[0][1]],
      [m[1][0], m[1][1]],
    ],
    eps,
  );
}

export function rank3(m: Matrix3, eps = 1e-6): number {
  return computeRankFromRows(
    [
      [m[0][0], m[0][1], m[0][2]],
      [m[1][0], m[1][1], m[1][2]],
      [m[2][0], m[2][1], m[2][2]],
    ],
    eps,
  );
}

export function classifyDeterminant(
  det: number,
  rank: number,
  dim: 2 | 3,
  eps = 1e-6,
): DeterminantClassification {
  const detTol = rank < dim ? eps : Math.pow(eps, dim);
  const safeDet = Math.abs(det) <= detTol ? 0 : cleanZero(det);
  const absDet = Math.abs(safeDet);
  const measureName = dim === 2 ? '面积' : '体积';
  const scaleText = absDet >= 0.01 ? absDet.toFixed(2) : absDet.toExponential(2);

  if (rank < dim || safeDet === 0) {
    const collapsedDim = rank < dim ? dim - rank : 1;
    const label =
      rank === 0
        ? `空间完全坍缩至原点（零矩阵，维数退化 ${collapsedDim} 维）`
        : `空间降维坍缩至 ${rank} 维（${measureName}缩放为 0，不可逆）`;
    return {
      det: safeDet,
      absDet,
      rank,
      orientation: 'collapsed',
      collapsedDim,
      label,
    };
  }

  if (safeDet < 0) {
    return {
      det: safeDet,
      absDet,
      rank,
      orientation: 'reversed',
      collapsedDim: 0,
      label: `定向反转（镜像翻转，${measureName}缩放 ${scaleText}×）`,
    };
  }

  return {
    det: safeDet,
    absDet,
    rank,
    orientation: 'positive',
    collapsedDim: 0,
    label: `正向保定向（${measureName}缩放 ${scaleText}×）`,
  };
}

export function formatMatrix2Latex(m: Matrix2, digits = 2): string {
  const r0 = `${formatMatrixCell(m[0][0], digits)} & ${formatMatrixCell(m[0][1], digits)}`;
  const r1 = `${formatMatrixCell(m[1][0], digits)} & ${formatMatrixCell(m[1][1], digits)}`;
  return `\\begin{bmatrix} ${r0} \\\\ ${r1} \\end{bmatrix}`;
}

export function formatMatrix3Latex(m: Matrix3, digits = 2): string {
  const rows = m.map(
    (row) =>
      `${formatMatrixCell(row[0], digits)} & ${formatMatrixCell(row[1], digits)} & ${formatMatrixCell(row[2], digits)}`,
  );
  return `\\begin{bmatrix} ${rows.join(' \\\\ ')} \\end{bmatrix}`;
}
