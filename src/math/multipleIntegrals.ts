/**
 * Pure TypeScript numerical kernel for Double & Triple Integrals:
 * 1) Double integrals: X-type, Y-type, Polar coordinate reformulations with exact KaTeX bounds.
 * 2) Triple integrals: Ice-cream cone (sphere ∩ cone), cylinder-hole sphere, tetrahedron
 *    with analytical volumes + 3D Gauss-Legendre verification.
 */
import { normalizeZero } from '../engines/scene3d/mathZUp';

const GL6_NODES = [
  -0.9324695142031521,
  -0.6612093864662645,
  -0.2386191860831969,
  0.2386191860831969,
  0.6612093864662645,
  0.9324695142031521,
];
const GL6_WEIGHTS = [
  0.1713244923791704,
  0.3607615730481386,
  0.467913934572691,
  0.467913934572691,
  0.3607615730481386,
  0.1713244923791704,
];

function gl1D(fn: (t: number) => number, a: number, b: number, panels = 4): number {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a + 1e-10) return 0;
  const h = (b - a) / panels;
  let sum = 0;
  for (let p = 0; p < panels; p++) {
    const mid = a + (p + 0.5) * h;
    const half = 0.5 * h;
    for (let i = 0; i < 6; i++) {
      const val = fn(mid + half * GL6_NODES[i]);
      if (Number.isFinite(val)) sum += GL6_WEIGHTS[i] * val;
    }
    // Scale inside loop? Better sum then multiply
  }
  return sum * 0.5 * h;
}

// =========================================================================
// Double Integrals (2D Region + 3D Solid)
// =========================================================================

export type DoubleRegionId = 'triangle' | 'parabola_line' | 'annulus_q1' | 'offset_circle';

export interface DoubleRegionDef {
  id: DoubleRegionId;
  label: string;
  defaultExpr: string;
  xRange: readonly [number, number];
  yRange: readonly [number, number];
  supportsPolar: boolean;
  /** Returns active y intervals [yLo, yHi] at given x (supports 2 segments for annulus!). */
  ySlicesAtX: (x: number) => Array<[number, number]>;
  /** Returns active x intervals [xLo, xHi] at given y. */
  xSlicesAtY: (y: number) => Array<[number, number]>;
  /** Polar sector r bounds [rLo, rHi] at angle θ (rad). */
  thetaRange: readonly [number, number];
  rBoundsAtTheta: (theta: number) => [number, number] | null;
  cornerPoints: ReadonlyArray<{ x: number; y: number }>;
  boundaryPolylines: () => Array<Array<{ x: number; y: number }>>;
  xOrderLatex: string;
  yOrderLatex: string;
  polarLatex: string;
}

function sampleLineSegment(
  a: { x: number; y: number },
  b: { x: number; y: number },
  steps: number,
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return pts;
}

function makeCirclePts(cx: number, cy: number, r: number, t0 = 0, t1 = Math.PI * 2, n = 96): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    pts.push({ x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) });
  }
  return pts;
}

export const DOUBLE_REGIONS: readonly DoubleRegionDef[] = [
  {
    id: 'triangle',
    label: '三角形',
    defaultExpr: '0.4*(x + y) + 0.8',
    xRange: [0, 2],
    yRange: [0, 1],
    supportsPolar: false,
    ySlicesAtX: (x) => {
      if (x <= 0 || x >= 2) return [];
      return x <= 1 ? [[0, x]] : [[0, 2 - x]];
    },
    xSlicesAtY: (y) => (y <= 0 || y >= 1 ? [] : [[y, 2 - y]]),
    thetaRange: [0, Math.PI / 4],
    rBoundsAtTheta: (t) => {
      if (t < 0 || t > Math.PI / 4) return null;
      return [0, 2 / (Math.cos(t) + Math.sin(t))];
    },
    cornerPoints: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 }],
    boundaryPolylines: () => [
      [
        ...sampleLineSegment({ x: 0, y: 0 }, { x: 2, y: 0 }, 24),
        ...sampleLineSegment({ x: 2, y: 0 }, { x: 1, y: 1 }, 20).slice(1),
        ...sampleLineSegment({ x: 1, y: 1 }, { x: 0, y: 0 }, 20).slice(1),
      ],
    ],
    xOrderLatex: '\\int_{0}^{1}\\!dx\\int_{0}^{x} f\\,dy + \\int_{1}^{2}\\!dx\\int_{0}^{2-x} f\\,dy',
    yOrderLatex: '\\int_{0}^{1}\\!dy\\int_{y}^{2-y} f\\,dx',
    polarLatex: '\\int\\limits_{0}^{\\frac{\\pi}{4}}\\int\\limits_{0}^{\\frac{2}{\\cos\\theta+\\sin\\theta}} f(r\\cos\\theta,r\\sin\\theta)\\,r\\,dr\\,d\\theta',
  },
  {
    id: 'parabola_line',
    label: '抛物线与直线',
    defaultExpr: '0.35*x^2 + 0.5*y + 0.7',
    xRange: [0, 1],
    yRange: [0, 1],
    supportsPolar: false,
    ySlicesAtX: (x) => (x <= 0 || x >= 1 ? [] : [[x * x, x]]),
    xSlicesAtY: (y) => (y <= 0 || y >= 1 ? [] : [[y, Math.sqrt(y)]]),
    thetaRange: [0, Math.PI / 4],
    rBoundsAtTheta: (t) => {
      if (t <= 1e-4 || t > Math.PI / 4) return null;
      const rMax = Math.sin(t) / (Math.cos(t) * Math.cos(t));
      return [0, Math.min(Math.SQRT2, rMax)];
    },
    cornerPoints: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    boundaryPolylines: () => {
      const top = sampleLineSegment({ x: 0, y: 0 }, { x: 1, y: 1 }, 24);
      for (let i = 39; i >= 0; i--) {
        const x = i / 40;
        top.push({ x, y: x * x });
      }
      return [top];
    },
    xOrderLatex: '\\int_{0}^{1}\\!dx\\int_{x^2}^{x} f(x,y)\\,dy',
    yOrderLatex: '\\int_{0}^{1}\\!dy\\int_{y}^{\\sqrt{y}} f(x,y)\\,dx',
    polarLatex: '\\int\\limits_{0}^{\\frac{\\pi}{4}}\\int\\limits_{0}^{\\tan\\theta\\sec\\theta} f\\,r\\,dr\\,d\\theta',
  },
  {
    id: 'annulus_q1',
    label: '第一象限圆环',
    defaultExpr: '0.45*(x^2 + y^2) + 0.6',
    xRange: [0, 2],
    yRange: [0, 2],
    supportsPolar: true,
    ySlicesAtX: (x) => {
      if (x <= 0 || x >= 2) return [];
      const outer = Math.sqrt(Math.max(0, 4 - x * x));
      if (x < 1) {
        const inner = Math.sqrt(Math.max(0, 1 - x * x));
        return [[inner, outer]];
      }
      return [[0, outer]];
    },
    xSlicesAtY: (y) => {
      if (y <= 0 || y >= 2) return [];
      const outer = Math.sqrt(Math.max(0, 4 - y * y));
      if (y < 1) {
        const inner = Math.sqrt(Math.max(0, 1 - y * y));
        return [[inner, outer]];
      }
      return [[0, outer]];
    },
    thetaRange: [0, Math.PI / 2],
    rBoundsAtTheta: (t) => (t < 0 || t > Math.PI / 2 ? null : [1, 2]),
    cornerPoints: [{ x: 2, y: 0 }, { x: 0, y: 2 }, { x: 0, y: 1 }, { x: 1, y: 0 }],
    boundaryPolylines: () => [
      [
        ...makeCirclePts(0, 0, 2, 0, Math.PI / 2, 48),
        ...sampleLineSegment({ x: 0, y: 2 }, { x: 0, y: 1 }, 16).slice(1),
        ...makeCirclePts(0, 0, 1, Math.PI / 2, 0, 32).slice(1),
        ...sampleLineSegment({ x: 1, y: 0 }, { x: 2, y: 0 }, 16).slice(1),
      ],
    ],
    xOrderLatex: '\\int_{0}^{1}\\!dx\\int_{\\sqrt{1-x^2}}^{\\sqrt{4-x^2}} f\\,dy + \\int_{1}^{2}\\!dx\\int_{0}^{\\sqrt{4-x^2}} f\\,dy',
    yOrderLatex: '\\int_{0}^{1}\\!dy\\int_{\\sqrt{1-y^2}}^{\\sqrt{4-y^2}} f\\,dx + \\int_{1}^{2}\\!dy\\int_{0}^{\\sqrt{4-y^2}} f\\,dx',
    polarLatex: '\\int\\limits_{0}^{\\frac{\\pi}{2}}\\int\\limits_{1}^{2} f(r\\cos\\theta,r\\sin\\theta)\\,r\\,dr\\,d\\theta',
  },
  {
    id: 'offset_circle',
    label: '偏心圆',
    defaultExpr: '0.35*x + 0.25*y + 1.0',
    xRange: [0, 2],
    yRange: [-1, 1],
    supportsPolar: true,
    ySlicesAtX: (x) => {
      if (x <= 0 || x >= 2) return [];
      const s = Math.sqrt(Math.max(0, 1 - (x - 1) * (x - 1)));
      return [[-s, s]];
    },
    xSlicesAtY: (y) => {
      if (y <= -1 || y >= 1) return [];
      const s = Math.sqrt(Math.max(0, 1 - y * y));
      return [[1 - s, 1 + s]];
    },
    thetaRange: [-Math.PI / 2, Math.PI / 2],
    rBoundsAtTheta: (t) => (Math.abs(t) > Math.PI / 2 ? null : [0, 2 * Math.cos(t)]),
    cornerPoints: [],
    boundaryPolylines: () => [makeCirclePts(1, 0, 1, 0, Math.PI * 2, 72)],
    xOrderLatex: '\\int_{0}^{2}\\!dx\\int_{-\\sqrt{2x-x^2}}^{\\sqrt{2x-x^2}} f\\,dy',
    yOrderLatex: '\\int_{-1}^{1}\\!dy\\int_{1-\\sqrt{1-y^2}}^{1+\\sqrt{1-y^2}} f\\,dx',
    polarLatex: '\\int\\limits_{-\\frac{\\pi}{2}}^{\\frac{\\pi}{2}}\\int\\limits_{0}^{2\\cos\\theta} f(r\\cos\\theta,r\\sin\\theta)\\,r\\,dr\\,d\\theta',
  },
];

export function integrateDoubleX(region: DoubleRegionDef, f: (x: number, y: number) => number, panels = 5): number {
  const [x0, x1] = region.xRange;
  // Split at x=1 for triangle / annulus so integrand slice is smooth on each piece
  const splits = region.id === 'triangle' || region.id === 'annulus_q1' ? [x0, 1, x1] : [x0, x1];
  let total = 0;
  for (let s = 0; s < splits.length - 1; s++) {
    total += gl1D(
      (x) => {
        const segs = region.ySlicesAtX(x);
        let inner = 0;
        for (const [ya, yb] of segs) inner += gl1D((y) => f(x, y), ya, yb, panels);
        return inner;
      },
      splits[s],
      splits[s + 1],
      panels,
    );
  }
  return normalizeZero(total);
}

export function integrateDoubleY(region: DoubleRegionDef, f: (x: number, y: number) => number, panels = 5): number {
  const [y0, y1] = region.yRange;
  const splits = region.id === 'annulus_q1' ? [y0, 1, y1] : [y0, y1];
  let total = 0;
  for (let s = 0; s < splits.length - 1; s++) {
    total += gl1D(
      (y) => {
        const segs = region.xSlicesAtY(y);
        let inner = 0;
        for (const [xa, xb] of segs) inner += gl1D((x) => f(x, y), xa, xb, panels);
        return inner;
      },
      splits[s],
      splits[s + 1],
      panels,
    );
  }
  return normalizeZero(total);
}

export function integrateDoublePolar(region: DoubleRegionDef, f: (x: number, y: number) => number, panels = 6): number {
  const [t0, t1] = region.thetaRange;
  return normalizeZero(
    gl1D(
      (th) => {
        const b = region.rBoundsAtTheta(th);
        if (!b) return 0;
        const ct = Math.cos(th);
        const st = Math.sin(th);
        return gl1D((r) => f(r * ct, r * st) * r, b[0], b[1], panels);
      },
      t0,
      t1,
      panels,
    ),
  );
}

// =========================================================================
// Triple Integrals (3 Classic 3D Solids)
// =========================================================================

export type TripleSolidId = 'ice_cream' | 'cylinder_hole' | 'tetrahedron';
export type TripleMethod = 'proj_xy' | 'slice_z' | 'cylindrical' | 'spherical';

export interface TripleSolidDef {
  id: TripleSolidId;
  label: string;
  desc: string;
  exactVolume: number;
  exactVolumeLatex: string;
  zRange: readonly [number, number];
  /** Numerical cross-section area A(z) for slice-by-z verification. */
  sliceAreaAtZ: (z: number) => number;
  /** Integration over Ω of constant 1 (or density g(x,y,z)). */
  integrateTriple: (density?: (x: number, y: number, z: number) => number) => number;
}

export const TRIPLE_SOLIDS: readonly TripleSolidDef[] = [
  {
    id: 'ice_cream',
    label: '冰激凌蛋筒（球∩圆锥）',
    desc: '球面 ρ ≤ 2 与半顶角 45° 圆锥围成',
    exactVolume: ((16 * Math.PI) / 3) * (1 - Math.SQRT1_2),
    exactVolumeLatex: '\\frac{16\\pi}{3}\\left(1 - \\frac{\\sqrt{2}}{2}\\right)',
    zRange: [0, 2],
    sliceAreaAtZ: (z) => {
      if (z <= 0 || z >= 2) return 0;
      const r = z <= Math.SQRT2 ? z : Math.sqrt(Math.max(0, 4 - z * z));
      return Math.PI * r * r;
    },
    integrateTriple: (g = () => 1) =>
      normalizeZero(
        gl1D(
          (phi) =>
            gl1D(
              (rho) =>
                gl1D(
                  (th) => {
                    const sP = Math.sin(phi);
                    const cP = Math.cos(phi);
                    return g(rho * sP * Math.cos(th), rho * sP * Math.sin(th), rho * cP) * rho * rho * sP;
                  },
                  0,
                  Math.PI * 2,
                  4,
                ),
              0,
              2,
              4,
            ),
          0,
          Math.PI / 4,
          4,
        ),
      ),
  },
  {
    id: 'cylinder_hole',
    label: '球体圆柱挖孔（环状体）',
    desc: '球面 r²+z² ≤ 2.25 挖去中心圆柱 r < 0.75',
    exactVolume: (4 / 3) * Math.PI * Math.pow(Math.sqrt(2.25 - 0.5625), 3),
    exactVolumeLatex: '\\frac{4\\pi}{3}\\left(R^2-r_0^2\\right)^{3/2}',
    zRange: [-Math.sqrt(2.25 - 0.5625), Math.sqrt(2.25 - 0.5625)],
    sliceAreaAtZ: (z) => {
      const rOutSq = 2.25 - z * z;
      if (rOutSq <= 0.5625) return 0;
      return Math.PI * (rOutSq - 0.5625);
    },
    integrateTriple: (g = () => 1) =>
      normalizeZero(
        gl1D(
          (r) => {
            const zTop = Math.sqrt(Math.max(0, 2.25 - r * r));
            return gl1D(
              (z) =>
                gl1D(
                  (th) => g(r * Math.cos(th), r * Math.sin(th), z) * r,
                  0,
                  Math.PI * 2,
                  4,
                ),
              -zTop,
              zTop,
              4,
            );
          },
          0.75,
          1.5,
          4,
        ),
      ),
  },
  {
    id: 'tetrahedron',
    label: '第一卦限四面体',
    desc: 'x, y, z ≥ 0 且 x + y + z ≤ 2',
    exactVolume: 8 / 6,
    exactVolumeLatex: '\\frac{4}{3}',
    zRange: [0, 2],
    sliceAreaAtZ: (z) => (z <= 0 || z >= 2 ? 0 : 0.5 * (2 - z) * (2 - z)),
    integrateTriple: (g = () => 1) =>
      normalizeZero(
        gl1D(
          (x) =>
            gl1D(
              (y) => gl1D((z) => g(x, y, z), 0, Math.max(0, 2 - x - y), 3),
              0,
              Math.max(0, 2 - x),
              3,
            ),
          0,
          2,
          3,
        ),
      ),
  },
];

export function verifyTripleBySliceZ(solid: TripleSolidDef, panels = 6): number {
  const [z0, z1] = solid.zRange;
  // Split ice_cream at z = √2 where cone meets sphere
  if (solid.id === 'ice_cream') {
    return normalizeZero(
      gl1D((z) => solid.sliceAreaAtZ(z), z0, Math.SQRT2, panels) +
        gl1D((z) => solid.sliceAreaAtZ(z), Math.SQRT2, z1, panels),
    );
  }
  return normalizeZero(gl1D((z) => solid.sliceAreaAtZ(z), z0, z1, panels));
}
