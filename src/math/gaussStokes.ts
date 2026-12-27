/**
 * Pure TypeScript kernel for 3D Surface Integrals, Gauss Divergence Theorem,
 * and Stokes' Curl Theorem.
 * ALL normals are computed analytically in math right-handed (x, y, z) coordinates
 * BEFORE mapping to Three.js (never relying on triangle winding order!).
 */
import { normalizeZero, type Vec3Math } from '../engines/scene3d/mathZUp';

export type GaussShape = 'sphere' | 'cube';

export interface VectorField3D {
  id: string;
  label: string;
  latex: string;
  eval: (x: number, y: number, z: number, p: { a: number; b: number; c: number }) => Vec3Math;
  divergence: (x: number, y: number, z: number, p: { a: number; b: number; c: number }) => number;
  curl: (x: number, y: number, z: number, p: { a: number; b: number; c: number }) => Vec3Math;
  isLinearCustom?: boolean;
}

export const GAUSS_FIELDS: readonly VectorField3D[] = [
  {
    id: 'source',
    label: '正散度源场',
    latex: '\\mathbf{F} = (x,\\ y,\\ z)',
    eval: (x, y, z) => ({ x, y, z }),
    divergence: () => 3,
    curl: () => ({ x: 0, y: 0, z: 0 }),
  },
  {
    id: 'sink',
    label: '负散度汇场',
    latex: '\\mathbf{F} = (-x,\\ -y,\\ -z)',
    eval: (x, y, z) => ({ x: -x, y: -y, z: -z }),
    divergence: () => -3,
    curl: () => ({ x: 0, y: 0, z: 0 }),
  },
  {
    id: 'incomp_rot',
    label: '无散旋转场',
    latex: '\\mathbf{F} = (-y,\\ x,\\ 0)',
    eval: (x, y) => ({ x: -y, y: x, z: 0 }),
    divergence: () => 0,
    curl: () => ({ x: 0, y: 0, z: 2 }),
  },
  {
    id: 'linear_custom',
    label: '可调线性场',
    latex: '\\mathbf{F} = (ax,\\ by,\\ cz)',
    eval: (x, y, z, p) => ({ x: p.a * x, y: p.b * y, z: p.c * z }),
    divergence: (_x, _y, _z, p) => p.a + p.b + p.c,
    curl: () => ({ x: 0, y: 0, z: 0 }),
    isLinearCustom: true,
  },
];

export const STOKES_FIELDS: readonly VectorField3D[] = [
  {
    id: 'swirl_z',
    label: '绕 Z 轴涡旋',
    latex: '\\mathbf{F} = (-y,\\ x,\\ 0)',
    eval: (x, y) => ({ x: -y, y: x, z: 0 }),
    divergence: () => 0,
    curl: () => ({ x: 0, y: 0, z: 2 }),
  },
  {
    id: 'tilted_curl',
    label: '斜旋度场',
    latex: '\\mathbf{F} = (-y,\\ x + z,\\ -y)',
    eval: (x, y, z) => ({ x: -y, y: x + z, z: -y }),
    divergence: () => 0,
    curl: () => ({ x: -2, y: 0, z: 2 }),
  },
  {
    id: 'nonuniform',
    label: '非均匀旋度场',
    latex: '\\mathbf{F} = (-y z - y,\\ x + x z,\\ x y)',
    eval: (x, y, z) => ({ x: -y * z - y, y: x + x * z, z: x * y }),
    divergence: () => 0,
    curl: (_x, y, z) => ({ x: 0, y: -2 * y, z: 2 + 2 * z }),
  },
];

const GL4_NODES = [-0.8611363115940526, -0.3399810435848563, 0.3399810435848563, 0.8611363115940526];
const GL4_WEIGHTS = [0.3478548451374538, 0.6521451548625461, 0.6521451548625461, 0.3478548451374538];

function gl2D(fn: (u: number, v: number) => number, u0: number, u1: number, v0: number, v1: number, panels = 4): number {
  const hu = (u1 - u0) / panels;
  const hv = (v1 - v0) / panels;
  let sum = 0;
  for (let pi = 0; pi < panels; pi++) {
    const cu = u0 + (pi + 0.5) * hu;
    for (let pj = 0; pj < panels; pj++) {
      const cv = v0 + (pj + 0.5) * hv;
      for (let gi = 0; gi < 4; gi++) {
        const u = cu + 0.5 * hu * GL4_NODES[gi];
        for (let gj = 0; gj < 4; gj++) {
          const v = cv + 0.5 * hv * GL4_NODES[gj];
          sum += GL4_WEIGHTS[gi] * GL4_WEIGHTS[gj] * fn(u, v);
        }
      }
    }
  }
  return sum * 0.25 * hu * hv;
}

export interface GaussResult {
  surfaceFlux: number;
  volumeDivergence: number;
  absDiff: number;
  volume: number;
}

/**
 * Verifies Gauss Divergence Theorem: ∬_Σ F·n dS = ∭_Ω (∇·F) dV
 * using exact analytical outward normals in math Z-up coordinates.
 */
export function computeGaussTheorem(
  field: VectorField3D,
  shape: GaussShape,
  radius: number,
  params: { a: number; b: number; c: number },
): GaussResult {
  const R = Math.max(0.4, radius);
  if (shape === 'sphere') {
    const surfaceFlux = gl2D(
      (phi, theta) => {
        const sP = Math.sin(phi);
        const cP = Math.cos(phi);
        const cT = Math.cos(theta);
        const sT = Math.sin(theta);
        const nx = sP * cT;
        const ny = sP * sT;
        const nz = cP;
        const F = field.eval(R * nx, R * ny, R * nz, params);
        return (F.x * nx + F.y * ny + F.z * nz) * R * R * sP;
      },
      0,
      Math.PI,
      0,
      Math.PI * 2,
      4,
    );

    // 3D Gauss-Legendre in spherical coords
    const hu = R / 4;
    let volDiv = 0;
    for (let pr = 0; pr < 4; pr++) {
      const cr = (pr + 0.5) * hu;
      for (let gr = 0; gr < 4; gr++) {
        const r = cr + 0.5 * hu * GL4_NODES[gr];
        const wR = GL4_WEIGHTS[gr] * 0.5 * hu;
        volDiv +=
          wR *
          gl2D(
            (phi, theta) => {
              const sP = Math.sin(phi);
              const cP = Math.cos(phi);
              const d = field.divergence(
                r * sP * Math.cos(theta),
                r * sP * Math.sin(theta),
                r * cP,
                params,
              );
              return d * r * r * sP;
            },
            0,
            Math.PI,
            0,
            Math.PI * 2,
            4,
          );
      }
    }

    const sf = normalizeZero(surfaceFlux);
    const vd = normalizeZero(volDiv);
    return {
      surfaceFlux: sf,
      volumeDivergence: vd,
      absDiff: normalizeZero(Math.abs(sf - vd)),
      volume: (4 / 3) * Math.PI * R * R * R,
    };
  }

  // Cube [-h, h]^3 where h = R * 0.85
  const h = R * 0.85;
  const fPx = gl2D((y, z) => field.eval(h, y, z, params).x, -h, h, -h, h, 3);
  const fNx = gl2D((y, z) => -field.eval(-h, y, z, params).x, -h, h, -h, h, 3);
  const fPy = gl2D((x, z) => field.eval(x, h, z, params).y, -h, h, -h, h, 3);
  const fNy = gl2D((x, z) => -field.eval(x, -h, z, params).y, -h, h, -h, h, 3);
  const fPz = gl2D((x, y) => field.eval(x, y, h, params).z, -h, h, -h, h, 3);
  const fNz = gl2D((x, y) => -field.eval(x, y, -h, params).z, -h, h, -h, h, 3);
  const sf = normalizeZero(fPx + fNx + fPy + fNy + fPz + fNz);

  const hz = (2 * h) / 3;
  let vd = 0;
  for (let pz = 0; pz < 3; pz++) {
    const cz = -h + (pz + 0.5) * hz;
    for (let gz = 0; gz < 4; gz++) {
      const z = cz + 0.5 * hz * GL4_NODES[gz];
      vd += 0.5 * hz * GL4_WEIGHTS[gz] * gl2D((x, y) => field.divergence(x, y, z, params), -h, h, -h, h, 3);
    }
  }
  vd = normalizeZero(vd);
  return {
    surfaceFlux: sf,
    volumeDivergence: vd,
    absDiff: normalizeZero(Math.abs(sf - vd)),
    volume: 8 * h * h * h,
  };
}

// =========================================================================
// Stokes' Curl Theorem on Deforming Cap Σ_h Bounded by C: x²+y²=R², z=0
// =========================================================================

/**
 * Parameterizes cap Σ_h: z(r) = h * sqrt(1 - (r/R)²) blended smoothly with paraboloid
 * when 0 <= h <= R (for h=0 -> flat disk; h=R -> hemisphere cap).
 * Analytical right-hand-rule outward/upward normal vector dS = (∂r/∂r × ∂r/∂θ) dr dθ.
 */
export function evalStokesCap(
  u: number, // r/R in [0, 1]
  theta: number,
  R: number,
  heightH: number,
): { p: Vec3Math; normalUnit: Vec3Math; areaFactor: number; dS: Vec3Math } {
  const r = u * R;
  const cT = Math.cos(theta);
  const sT = Math.sin(theta);
  const x = r * cT;
  const y = r * sT;

  // Parabolic cap z = h * (1 - u²) is C∞ smooth even at u = 1 (zero division) and matches flat disk -> dome!
  const z = heightH * (1 - u * u);
  // ∂p/∂u = (R cosθ, R sinθ, -2h u)
  // ∂p/∂θ = (-uR sinθ, uR cosθ, 0)
  // dS = ∂p/∂u × ∂p/∂θ = (2h u² R cosθ, 2h u² R sinθ, u R²)  -> ALWAYS +Z upward matching CCW boundary C!
  const dSx = 2 * heightH * u * u * R * cT;
  const dSy = 2 * heightH * u * u * R * sT;
  const dSz = u * R * R;
  const mag = Math.hypot(dSx, dSy, dSz);
  const normalUnit =
    mag > 1e-8 ? { x: dSx / mag, y: dSy / mag, z: dSz / mag } : { x: 0, y: 0, z: 1 };

  return {
    p: { x, y, z },
    normalUnit,
    areaFactor: mag,
    dS: { x: dSx, y: dSy, z: dSz },
  };
}

export interface StokesResult {
  boundaryCirculation: number;
  surfaceCurlFlux: number;
  absDiff: number;
}

export function computeStokesTheorem(
  field: VectorField3D,
  radius: number,
  heightH: number,
  params: { a: number; b: number; c: number } = { a: 1, b: 1, c: 1 },
): StokesResult {
  const R = Math.max(0.4, radius);
  // Boundary circulation along CCW circle C: r(θ) = (R cosθ, R sinθ, 0), r'(θ) = (-R sinθ, R cosθ, 0)
  const panels = 8;
  const ht = (Math.PI * 2) / panels;
  let circ = 0;
  for (let p = 0; p < panels; p++) {
    const ct = (p + 0.5) * ht;
    for (let g = 0; g < 4; g++) {
      const th = ct + 0.5 * ht * GL4_NODES[g];
      const x = R * Math.cos(th);
      const y = R * Math.sin(th);
      const F = field.eval(x, y, 0, params);
      const dot = F.x * (-R * Math.sin(th)) + F.y * (R * Math.cos(th));
      circ += GL4_WEIGHTS[g] * dot;
    }
  }
  const boundaryCirculation = normalizeZero(circ * 0.5 * ht);

  // Surface integral of (∇×F)·dS over cap Σ_h
  const surfaceCurlFlux = normalizeZero(
    gl2D(
      (u, theta) => {
        const cap = evalStokesCap(u, theta, R, heightH);
        const curlV = field.curl(cap.p.x, cap.p.y, cap.p.z, params);
        return curlV.x * cap.dS.x + curlV.y * cap.dS.y + curlV.z * cap.dS.z;
      },
      0,
      1,
      0,
      Math.PI * 2,
      5,
    ),
  );

  return {
    boundaryCirculation,
    surfaceCurlFlux,
    absDiff: normalizeZero(Math.abs(boundaryCirculation - surfaceCurlFlux)),
  };
}

/**
 * Formats theorem numerical discrepancy cleanly without exposing
 * programming scientific notation such as "0.00e+0".
 */
export function formatTheoremError(err: number): string {
  if (!Number.isFinite(err)) return '—';
  const a = Math.abs(err);
  if (a < 1e-6) return '0';
  if (a < 1e-4) return '< 0.0001';
  return a.toFixed(4);
}
