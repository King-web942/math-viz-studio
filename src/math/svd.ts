import { det2, IDENTITY_2, type Matrix2 } from './linearTransform';

export interface SvdPreset {
  id: string;
  name: string;
  matrix: Matrix2;
  description: string;
}

export interface SvdResult {
  U: Matrix2;
  sigma: [number, number];
  V: Matrix2;
  VT: Matrix2;
  thetaU: number;
  thetaVT: number;
  detU: number;
  detV: number;
  rank: number;
  conditionNumber: number | null;
  rank1Matrix: Matrix2;
  rank1Error: number;
  energyRatio: number;
}

export const SVD_PRESETS: readonly SvdPreset[] = [
  {
    id: 'general',
    name: '一般可逆矩阵',
    matrix: [
      [1.8, 0.8],
      [0.4, 1.3],
    ],
    description: '标准非对称可逆矩阵：依次经过 Vᵀ 旋转、Σ 轴向缩放、U 旋转，将单位圆映射为倾斜椭圆。',
  },
  {
    id: 'spd',
    name: '对称正定矩阵',
    matrix: [
      [2.0, 0.6],
      [0.6, 1.1],
    ],
    description: '对称正定矩阵满足 U = V，旋转与反旋转相互抵消，奇异值等于特征值。',
  },
  {
    id: 'shear',
    name: '水平错切矩阵',
    matrix: [
      [1, 1.3],
      [0, 1],
    ],
    description: '错切看似只倾斜横轴，SVD 揭示其本质仍可拆解为“旋转 → 正交拉伸 → 再旋转”。',
  },
  {
    id: 'rank1',
    name: '秩-1 奇异矩阵',
    matrix: [
      [1.6, 0.8],
      [0.8, 0.4],
    ],
    description: '较小奇异值 σ₂ = 0，第二步缩放时纵轴压扁为零，单位圆坍缩为一条线段。',
  },
  {
    id: 'reflection',
    name: '负行列式反射变换',
    matrix: [
      [1.6, 0.5],
      [0.4, -1.2],
    ],
    description: 'det(A) < 0：Vᵀ 保持纯旋转（det = +1），第三步 U 含一次定向翻转（det(U) = -1）。',
  },
];

function cleanZero(val: number, tol = 0): number {
  if (Math.abs(val) <= tol || Object.is(val, -0) || val === 0) {
    return 0;
  }
  return val;
}

function rot2(theta: number): Matrix2 {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [
    [cleanZero(c), cleanZero(-s)],
    [cleanZero(s), cleanZero(c)],
  ];
}

export function matMul2(a: Matrix2, b: Matrix2): Matrix2 {
  return [
    [
      cleanZero(a[0][0] * b[0][0] + a[0][1] * b[1][0]),
      cleanZero(a[0][0] * b[0][1] + a[0][1] * b[1][1]),
    ],
    [
      cleanZero(a[1][0] * b[0][0] + a[1][1] * b[1][0]),
      cleanZero(a[1][0] * b[0][1] + a[1][1] * b[1][1]),
    ],
  ];
}

export function transpose2(m: Matrix2): Matrix2 {
  return [
    [cleanZero(m[0][0]), cleanZero(m[1][0])],
    [cleanZero(m[0][1]), cleanZero(m[1][1])],
  ];
}

export function computeSvd2x2(m: Matrix2, eps = 1e-10): SvdResult {
  const a = m[0][0];
  const b = m[0][1];
  const c = m[1][0];
  const d = m[1][1];

  const maxAbs = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d));
  if (maxAbs <= eps) {
    return {
      U: [
        [IDENTITY_2[0][0], IDENTITY_2[0][1]],
        [IDENTITY_2[1][0], IDENTITY_2[1][1]],
      ],
      sigma: [0, 0],
      V: [
        [IDENTITY_2[0][0], IDENTITY_2[0][1]],
        [IDENTITY_2[1][0], IDENTITY_2[1][1]],
      ],
      VT: [
        [IDENTITY_2[0][0], IDENTITY_2[0][1]],
        [IDENTITY_2[1][0], IDENTITY_2[1][1]],
      ],
      thetaU: 0,
      thetaVT: 0,
      detU: 1,
      detV: 1,
      rank: 0,
      conditionNumber: null,
      rank1Matrix: [
        [0, 0],
        [0, 0],
      ],
      rank1Error: 0,
      energyRatio: 1,
    };
  }

  // Jacobi diagonalization of G = A^T A
  const g00 = a * a + c * c;
  const g11 = b * b + d * d;
  const g01 = a * b + c * d;

  const offDiagScale = Math.hypot(g00 - g11, 2 * g01);
  const phi =
    offDiagScale <= 1e-14 * (g00 + g11)
      ? 0
      : 0.5 * Math.atan2(2 * g01, g00 - g11);

  let V = rot2(phi);
  let w1 = {
    x: a * V[0][0] + b * V[1][0],
    y: c * V[0][0] + d * V[1][0],
  };
  let w2 = {
    x: a * V[0][1] + b * V[1][1],
    y: c * V[0][1] + d * V[1][1],
  };
  let s1 = Math.hypot(w1.x, w1.y);
  let s2 = Math.hypot(w2.x, w2.y);

  // Guard against floating-point ordering flip when s1 ≈ s2; preserve det(V) = +1
  if (s2 > s1) {
    V = [
      [V[0][1], -V[0][0]],
      [V[1][1], -V[1][0]],
    ];
    const tmpW = w1;
    w1 = w2;
    w2 = { x: -tmpW.x, y: -tmpW.y };
    const tmpS = s1;
    s1 = s2;
    s2 = tmpS;
  }

  const singularTol = eps * Math.max(1, s1);
  if (s2 <= 1e-14 * Math.max(1, s1)) {
    s2 = 0;
  }

  let U: Matrix2;
  let rank: number;
  let conditionNumber: number | null;

  if (s1 <= eps) {
    U = [
      [1, 0],
      [0, 1],
    ];
    s1 = 0;
    s2 = 0;
    rank = 0;
    conditionNumber = null;
  } else if (s2 <= singularTol) {
    const u1x = w1.x / s1;
    const u1y = w1.y / s1;
    let u2x = -u1y;
    let u2y = u1x;
    if (s2 > 1e-14 * Math.max(1, s1)) {
      const av2 = {
        x: a * V[0][1] + b * V[1][1],
        y: c * V[0][1] + d * V[1][1],
      };
      if (av2.x * (-u1y) + av2.y * u1x < 0) {
        u2x = u1y;
        u2y = -u1x;
      }
    }
    U = [
      [cleanZero(u1x), cleanZero(u2x)],
      [cleanZero(u1y), cleanZero(u2y)],
    ];
    rank = 1;
    conditionNumber = null;
  } else {
    const u1x = w1.x / s1;
    const u1y = w1.y / s1;
    let u2x = w2.x / s2;
    let u2y = w2.y / s2;
    // Re-orthogonalize u2 against u1 to guarantee U^T U = I to machine precision
    const dot = u1x * u2x + u1y * u2y;
    u2x -= dot * u1x;
    u2y -= dot * u1y;
    const u2Norm = Math.hypot(u2x, u2y);
    if (u2Norm > 1e-12) {
      u2x /= u2Norm;
      u2y /= u2Norm;
    } else {
      u2x = -u1y;
      u2y = u1x;
    }
    U = [
      [cleanZero(u1x), cleanZero(u2x)],
      [cleanZero(u1y), cleanZero(u2y)],
    ];
    rank = 2;
    conditionNumber = s1 / s2;
  }

  const VT = transpose2(V);
  const detV = det2(V);
  const detU = det2(U);
  const thetaVT = cleanZero(Math.atan2(VT[1][0], VT[0][0]));
  const thetaU = cleanZero(Math.atan2(U[1][0], U[0][0]));

  const rank1Matrix: Matrix2 = [
    [cleanZero(s1 * U[0][0] * VT[0][0]), cleanZero(s1 * U[0][0] * VT[0][1])],
    [cleanZero(s1 * U[1][0] * VT[0][0]), cleanZero(s1 * U[1][0] * VT[0][1])],
  ];

  const totalEnergy = s1 * s1 + s2 * s2;
  const energyRatio = totalEnergy > 0 ? (s1 * s1) / totalEnergy : 1;

  return {
    U,
    sigma: [cleanZero(s1), cleanZero(s2)],
    V,
    VT,
    thetaU,
    thetaVT,
    detU,
    detV,
    rank,
    conditionNumber,
    rank1Matrix,
    rank1Error: cleanZero(s2),
    energyRatio,
  };
}

export function evaluateSvdStageMatrix(
  svd: SvdResult,
  progress: number,
  rank1Only = false,
): Matrix2 {
  const p = Number.isFinite(progress) ? Math.max(0, Math.min(3, progress)) : 0;
  const s2Eff = rank1Only ? 0 : svd.sigma[1];

  if (p <= 1) {
    return rot2(p * svd.thetaVT);
  }

  if (p <= 2) {
    const s = p - 1;
    const d1 = 1 + s * (svd.sigma[0] - 1);
    const d2 = 1 + s * (s2Eff - 1);
    const sigmaInterp: Matrix2 = [
      [cleanZero(d1), 0],
      [0, cleanZero(d2)],
    ];
    return matMul2(sigmaInterp, svd.VT);
  }

  const s = p - 2;
  const uRot = rot2(s * svd.thetaU);
  const uInterp =
    svd.detU >= 0
      ? uRot
      : matMul2(uRot, [
          [1, 0],
          [0, 1 - 2 * s],
        ]);
  const sigmaEff: Matrix2 = [
    [svd.sigma[0], 0],
    [0, s2Eff],
  ];
  return matMul2(uInterp, matMul2(sigmaEff, svd.VT));
}
