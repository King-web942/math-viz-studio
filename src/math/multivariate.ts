export interface SurfaceFunctionDef {
  id: string;
  name: string;
  latex: string;
  fxLatex: string;
  fyLatex: string;
  domainHalf: number;
  zRange: [number, number];
  defaultX0: number;
  defaultY0: number;
  f: (x: number, y: number) => number;
  fx: (x: number, y: number) => number;
  fy: (x: number, y: number) => number;
  contourLevels: number[];
  intuition: string;
}

export interface SurfaceState {
  x0: number;
  y0: number;
  z0: number;
  fx: number;
  fy: number;
  gradMagnitude: number;
  /** Unit normal in mathematical (x, y, z) coordinates with positive z component. */
  normal: { x: number; y: number; z: number };
  tangentPlaneLatex: string;
}

export interface ContourSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export const SURFACE_FUNCTIONS: readonly SurfaceFunctionDef[] = [
  {
    id: 'saddle',
    name: '马鞍面',
    latex: 'z = 0.35(x^2 - y^2)',
    fxLatex: 'f_x = 0.7x',
    fyLatex: 'f_y = -0.7y',
    domainHalf: 2.2,
    zRange: [-1.8, 1.8],
    defaultX0: 0.9,
    defaultY0: 0.7,
    f: (x, y) => 0.35 * (x * x - y * y),
    fx: (x) => 0.7 * x,
    fy: (_x, y) => -0.7 * y,
    contourLevels: [-1.2, -0.75, -0.35, 0, 0.35, 0.75, 1.2],
    intuition: '双曲抛物面在原点 (0,0) 处梯度为零：沿 x 方向向上弯曲（极小），沿 y 方向向下弯曲（极大），是典型的鞍点。',
  },
  {
    id: 'gaussian',
    name: '高斯钟形面',
    latex: 'z = 1.6 e^{-0.55(x^2+y^2)}',
    fxLatex: 'f_x = -1.1x\\,z',
    fyLatex: 'f_y = -1.1y\\,z',
    domainHalf: 2.2,
    zRange: [0, 1.65],
    defaultX0: 0.75,
    defaultY0: 0.65,
    f: (x, y) => 1.6 * Math.exp(-0.55 * (x * x + y * y)),
    fx: (x, y) => -1.1 * x * 1.6 * Math.exp(-0.55 * (x * x + y * y)),
    fy: (x, y) => -1.1 * y * 1.6 * Math.exp(-0.55 * (x * x + y * y)),
    contourLevels: [0.15, 0.35, 0.6, 0.85, 1.1, 1.35],
    intuition: '等高线为同心圆；底面梯度向量处处垂直于圆周并直指峰顶 (0,0)，越靠山腰坡度越大、箭头越长。',
  },
  {
    id: 'damped_ripple',
    name: '阻尼波纹面',
    latex: 'z = 1.15\\cos(1.8r)e^{-0.28r^2}',
    fxLatex: 'f_x = \\left(-1.8\\tfrac{\\sin 1.8r}{r} - 0.56\\cos 1.8r\\right)x\\cdot 1.15e^{-0.28r^2}',
    fyLatex: 'f_y = \\left(-1.8\\tfrac{\\sin 1.8r}{r} - 0.56\\cos 1.8r\\right)y\\cdot 1.15e^{-0.28r^2}',
    domainHalf: 2.2,
    zRange: [-0.95, 1.2],
    defaultX0: 0.9,
    defaultY0: 0.5,
    f: (x, y) => {
      const r2 = x * x + y * y;
      return 1.15 * Math.cos(1.8 * Math.sqrt(r2)) * Math.exp(-0.28 * r2);
    },
    fx: (x, y) => {
      const r2 = x * x + y * y;
      const r = Math.sqrt(r2);
      const sincTerm = r < 1e-7 ? 1.8 : Math.sin(1.8 * r) / r;
      const factor = 1.15 * Math.exp(-0.28 * r2) * (-1.8 * sincTerm - 0.56 * Math.cos(1.8 * r));
      return factor * x;
    },
    fy: (x, y) => {
      const r2 = x * x + y * y;
      const r = Math.sqrt(r2);
      const sincTerm = r < 1e-7 ? 1.8 : Math.sin(1.8 * r) / r;
      const factor = 1.15 * Math.exp(-0.28 * r2) * (-1.8 * sincTerm - 0.56 * Math.cos(1.8 * r));
      return factor * y;
    },
    contourLevels: [-0.55, -0.3, -0.1, 0.15, 0.45, 0.75, 1.0],
    intuition: '径向波峰与波谷交替出现，梯度箭头在每个波谷外侧与波峰内侧自动反向指向局部上升最快的方向。',
  },
  {
    id: 'paraboloid',
    name: '椭圆抛物面',
    latex: 'z = 0.25x^2 + 0.45y^2 - 0.8',
    fxLatex: 'f_x = 0.5x',
    fyLatex: 'f_y = 0.9y',
    domainHalf: 2.2,
    zRange: [-0.85, 2.6],
    defaultX0: 1.0,
    defaultY0: 0.75,
    f: (x, y) => 0.25 * x * x + 0.45 * y * y - 0.8,
    fx: (x) => 0.5 * x,
    fy: (_x, y) => 0.9 * y,
    contourLevels: [-0.5, -0.15, 0.25, 0.75, 1.3, 1.9],
    intuition: '因 y 方向系数更大，等高线为压扁的椭圆，梯度的 y 分量比 x 分量更强，清晰展示非各向同性上升方向。',
  },
];

export function getSurfaceFunction(id: string): SurfaceFunctionDef {
  return SURFACE_FUNCTIONS.find((item) => item.id === id) ?? SURFACE_FUNCTIONS[0];
}

export function computeSurfaceState(
  fn: SurfaceFunctionDef,
  x0: number,
  y0: number,
): SurfaceState {
  const z0 = fn.f(x0, y0);
  const fx = fn.fx(x0, y0);
  const fy = fn.fy(x0, y0);
  const gradMagnitude = Math.hypot(fx, fy);
  const nLen = Math.hypot(-fx, -fy, 1);
  const normal = {
    x: -fx / nLen,
    y: -fy / nLen,
    z: 1 / nLen,
  };

  const xPart = x0 >= 0 ? `(x - ${x0.toFixed(2)})` : `(x + ${(-x0).toFixed(2)})`;
  const yPart = y0 >= 0 ? `(y - ${y0.toFixed(2)})` : `(y + ${(-y0).toFixed(2)})`;
  const fySign = fy >= 0 ? '+' : '-';
  const tangentPlaneLatex = `z = ${z0.toFixed(2)} ${fx >= 0 ? '+' : '-'} ${Math.abs(fx).toFixed(2)}${xPart} ${fySign} ${Math.abs(fy).toFixed(2)}${yPart}`;

  return {
    x0,
    y0,
    z0,
    fx,
    fy,
    gradMagnitude,
    normal,
    tangentPlaneLatex,
  };
}

/** Smooth perceptual height ramp returning RGB in [0, 1]. */
export function sampleHeightColor(tRaw: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, tRaw));
  const stops: Array<[number, number, number, number]> = [
    [0.0, 0.16, 0.24, 0.68],
    [0.28, 0.09, 0.52, 0.78],
    [0.54, 0.11, 0.72, 0.56],
    [0.78, 0.92, 0.74, 0.18],
    [1.0, 0.88, 0.3, 0.32],
  ];

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (t >= a[0] && t <= b[0]) {
      const k = (t - a[0]) / (b[0] - a[0]);
      return [
        a[1] + (b[1] - a[1]) * k,
        a[2] + (b[2] - a[2]) * k,
        a[3] + (b[3] - a[3]) * k,
      ];
    }
  }
  return [0.88, 0.3, 0.32];
}

/**
 * Marching Squares contour line segment extractor in pure TypeScript.
 */
export function generateContourSegments(
  fn: SurfaceFunctionDef,
  level: number,
  gridRes = 36,
): ContourSegment[] {
  const half = fn.domainHalf;
  const step = (2 * half) / gridRes;
  const values: number[][] = [];

  for (let j = 0; j <= gridRes; j++) {
    const y = -half + j * step;
    const row: number[] = [];
    for (let i = 0; i <= gridRes; i++) {
      const x = -half + i * step;
      row.push(fn.f(x, y) - level);
    }
    values.push(row);
  }

  const interp = (v1: number, v2: number, p1: number, p2: number): number => {
    const denom = v2 - v1;
    if (Math.abs(denom) < 1e-10) return 0.5 * (p1 + p2);
    const t = Math.max(0, Math.min(1, -v1 / denom));
    return p1 + t * (p2 - p1);
  };

  const segments: ContourSegment[] = [];

  for (let j = 0; j < gridRes; j++) {
    const y0 = -half + j * step;
    const y1 = y0 + step;
    for (let i = 0; i < gridRes; i++) {
      const x0 = -half + i * step;
      const x1 = x0 + step;

      const vBL = values[j][i];
      const vBR = values[j][i + 1];
      const vTR = values[j + 1][i + 1];
      const vTL = values[j + 1][i];

      const mask =
        (vBL >= 0 ? 1 : 0) |
        (vBR >= 0 ? 2 : 0) |
        (vTR >= 0 ? 4 : 0) |
        (vTL >= 0 ? 8 : 0);

      if (mask === 0 || mask === 15) continue;

      const bottom = { x: interp(vBL, vBR, x0, x1), y: y0 };
      const right = { x: x1, y: interp(vBR, vTR, y0, y1) };
      const top = { x: interp(vTL, vTR, x0, x1), y: y1 };
      const left = { x: x0, y: interp(vBL, vTL, y0, y1) };

      const push = (a: { x: number; y: number }, b: { x: number; y: number }) => {
        segments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      };

      switch (mask) {
        case 1:
        case 14:
          push(left, bottom);
          break;
        case 2:
        case 13:
          push(bottom, right);
          break;
        case 3:
        case 12:
          push(left, right);
          break;
        case 4:
        case 11:
          push(right, top);
          break;
        case 5: {
          const centerVal = 0.25 * (vBL + vBR + vTR + vTL);
          if (centerVal >= 0) {
            push(left, top);
            push(bottom, right);
          } else {
            push(left, bottom);
            push(right, top);
          }
          break;
        }
        case 6:
        case 9:
          push(bottom, top);
          break;
        case 7:
        case 8:
          push(left, top);
          break;
        case 10: {
          const centerVal = 0.25 * (vBL + vBR + vTR + vTL);
          if (centerVal >= 0) {
            push(left, bottom);
            push(right, top);
          } else {
            push(left, top);
            push(bottom, right);
          }
          break;
        }
      }
    }
  }

  return segments;
}
