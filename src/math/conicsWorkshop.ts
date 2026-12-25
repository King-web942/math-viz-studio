/**
 * Pure TypeScript Analytic Geometry Workshop Kernel for Conic Sections.
 * Standard Cartesian forms:
 *   - Ellipse:   x²/a² + y²/b² = 1   (a > b > 0)
 *   - Hyperbola: x²/a² - y²/b² = 1   (a > 0, b > 0)
 *   - Parabola:  y² = 2px            (p > 0)
 * Keeps existing src/math/conics.ts completely untouched.
 */
import type { Pt } from './planeGeometry';
import { dist, interiorAngle, midpoint, normalizeVec, vecDot, vecSub } from './planeGeometry';

export type WorkshopConicKind = 'ellipse' | 'hyperbola' | 'parabola';

const EPS = 1e-9;

export function sampleStandardConic(
  kind: WorkshopConicKind,
  a: number,
  b: number,
  p: number,
  maxCoord = 14,
): Pt[][] {
  if (kind === 'ellipse') {
    const pts: Pt[] = [];
    const n = 200;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * Math.PI * 2;
      pts.push({ x: a * Math.cos(t), y: b * Math.sin(t) });
    }
    return [pts];
  }
  if (kind === 'hyperbola') {
    const right: Pt[] = [];
    const left: Pt[] = [];
    const n = 120;
    const tMax = Math.acosh(Math.max(1.01, maxCoord / Math.max(0.2, a)));
    for (let i = -n; i <= n; i++) {
      const t = (i / n) * tMax;
      const x = a * Math.cosh(t);
      const y = b * Math.sinh(t);
      if (Math.abs(y) <= maxCoord) {
        right.push({ x, y });
        left.push({ x: -x, y });
      }
    }
    return [right, left].filter((br) => br.length >= 2);
  }
  // Parabola y² = 2px => x = y²/(2p)
  const pts: Pt[] = [];
  const yMax = Math.min(maxCoord, Math.sqrt(Math.max(1, 2 * p * maxCoord)));
  const n = 180;
  for (let i = -n; i <= n; i++) {
    const y = (i / n) * yMax;
    const x = (y * y) / (2 * p);
    pts.push({ x, y });
  }
  return [pts];
}

// ============================================================================
// 1. Focal Triangle & Definition Verification
// ============================================================================

export interface FocalTriangleResult {
  kind: 'ellipse' | 'hyperbola';
  P: Pt;
  F1: Pt;
  F2: Pt;
  pf1: number;
  pf2: number;
  combined: number; // |PF1| + |PF2| for ellipse, ||PF1| - |PF2|| for hyperbola
  target2a: number;
  thetaRad: number; // ∠F1PF2
  areaByCross: number;
  areaByFormula: number; // b² tan(θ/2) for ellipse, b² cot(θ/2) for hyperbola
  formulaResidual: number;
}

export function computeFocalTriangle(
  kind: 'ellipse' | 'hyperbola',
  a: number,
  b: number,
  paramRad: number,
): FocalTriangleResult {
  const c = kind === 'ellipse'
    ? Math.sqrt(Math.max(0, a * a - b * b))
    : Math.sqrt(a * a + b * b);
  const F1: Pt = { x: -c, y: 0 };
  const F2: Pt = { x: c, y: 0 };

  let P: Pt;
  if (kind === 'ellipse') {
    P = { x: a * Math.cos(paramRad), y: b * Math.sin(paramRad) };
  } else {
    // Keep t safely bounded so hyperbola point stays visible
    const safeU = Math.max(-1.6, Math.min(1.6, Math.sin(paramRad) * 1.45));
    const branchSign = Math.cos(paramRad) >= 0 ? 1 : -1;
    P = { x: branchSign * a * Math.cosh(safeU), y: b * Math.sinh(safeU) };
  }

  const pf1 = dist(P, F1);
  const pf2 = dist(P, F2);
  const combined = kind === 'ellipse' ? pf1 + pf2 : Math.abs(pf1 - pf2);
  const thetaRad = interiorAngle(P, F1, F2);
  const v1 = vecSub(F1, P);
  const v2 = vecSub(F2, P);
  const areaByCross = 0.5 * Math.abs(v1.x * v2.y - v1.y * v2.x);

  let areaByFormula = 0;
  if (kind === 'ellipse') {
    areaByFormula = Math.abs(Math.cos(thetaRad * 0.5)) < EPS
      ? 0
      : b * b * Math.tan(thetaRad * 0.5);
  } else {
    const sHalf = Math.sin(thetaRad * 0.5);
    areaByFormula = Math.abs(sHalf) < EPS
      ? 0
      : (b * b * Math.cos(thetaRad * 0.5)) / sHalf;
  }

  return {
    kind,
    P,
    F1,
    F2,
    pf1,
    pf2,
    combined,
    target2a: 2 * a,
    thetaRad,
    areaByCross,
    areaByFormula,
    formulaResidual: Math.abs(areaByCross - areaByFormula),
  };
}

// ============================================================================
// 2. Line-Conic Chord Length & Midpoint-Chord (点差法)
// ============================================================================

export type LineConicRelation = 'secant' | 'tangent' | 'disjoint' | 'asymptote_parallel';

export interface LineConicResult {
  relation: LineConicRelation;
  quadA: number;
  quadB: number;
  quadC: number;
  discriminant: number;
  intersections: Pt[];
  chordLength: number | null;
  midpoint: Pt | null;
  /** Observed product k_AB * k_OM (ellipse/hyperbola) or k_AB * y_M (parabola). */
  midpointLawObserved: number | null;
  midpointLawTheory: number;
  midpointLawResidual: number | null;
}

/**
 * Intersects line y = kx + m with standard ellipse / hyperbola / parabola.
 * Explicitly handles quadratic leading coefficient A_q ≈ 0 (line parallel to hyperbola asymptote
 * or parabola axis) with a single exact intersection and ZERO NaN.
 */
export function intersectLineWithConic(
  kind: WorkshopConicKind,
  a: number,
  b: number,
  p: number,
  slopeK: number,
  interceptM: number,
): LineConicResult {
  let quadA = 0;
  let quadB = 0;
  let quadC = 0;
  let midpointLawTheory = 0;

  if (kind === 'ellipse') {
    const a2 = a * a;
    const b2 = b * b;
    quadA = b2 + a2 * slopeK * slopeK;
    quadB = 2 * a2 * slopeK * interceptM;
    quadC = a2 * (interceptM * interceptM - b2);
    midpointLawTheory = -b2 / a2;
  } else if (kind === 'hyperbola') {
    const a2 = a * a;
    const b2 = b * b;
    quadA = b2 - a2 * slopeK * slopeK;
    quadB = -2 * a2 * slopeK * interceptM;
    quadC = -a2 * (interceptM * interceptM + b2);
    midpointLawTheory = b2 / a2;
  } else {
    // (kx + m)² = 2px  =>  k²x² + (2km - 2p)x + m² = 0
    quadA = slopeK * slopeK;
    quadB = 2 * slopeK * interceptM - 2 * p;
    quadC = interceptM * interceptM;
    midpointLawTheory = p; // k_AB * y_M = p
  }

  // Degenerate linear branch: parallel to hyperbola asymptote (k = ±b/a) or parabola axis (k = 0)
  if (Math.abs(quadA) < 1e-6) {
    if (Math.abs(quadB) < 1e-8) {
      return {
        relation: 'disjoint',
        quadA,
        quadB,
        quadC,
        discriminant: 0,
        intersections: [],
        chordLength: null,
        midpoint: null,
        midpointLawObserved: null,
        midpointLawTheory,
        midpointLawResidual: null,
      };
    }
    const x0 = -quadC / quadB;
    const y0 = slopeK * x0 + interceptM;
    return {
      relation: 'asymptote_parallel',
      quadA,
      quadB,
      quadC,
      discriminant: 0,
      intersections: [{ x: x0, y: y0 }],
      chordLength: null,
      midpoint: null,
      midpointLawObserved: null,
      midpointLawTheory,
      midpointLawResidual: null,
    };
  }

  const discriminant = quadB * quadB - 4 * quadA * quadC;
  const tol = 1e-6 * Math.max(1, quadA * quadA + quadB * quadB);

  if (discriminant < -tol) {
    return {
      relation: 'disjoint',
      quadA,
      quadB,
      quadC,
      discriminant,
      intersections: [],
      chordLength: null,
      midpoint: null,
      midpointLawObserved: null,
      midpointLawTheory,
      midpointLawResidual: null,
    };
  }

  if (Math.abs(discriminant) <= tol) {
    const x0 = -quadB / (2 * quadA);
    const y0 = slopeK * x0 + interceptM;
    return {
      relation: 'tangent',
      quadA,
      quadB,
      quadC,
      discriminant: 0,
      intersections: [{ x: x0, y: y0 }],
      chordLength: 0,
      midpoint: { x: x0, y: y0 },
      midpointLawObserved: null,
      midpointLawTheory,
      midpointLawResidual: null,
    };
  }

  const sqrtD = Math.sqrt(Math.max(0, discriminant));
  const x1 = (-quadB - sqrtD) / (2 * quadA);
  const x2 = (-quadB + sqrtD) / (2 * quadA);
  const p1: Pt = { x: x1, y: slopeK * x1 + interceptM };
  const p2: Pt = { x: x2, y: slopeK * x2 + interceptM };
  const mid = midpoint(p1, p2);
  const chordLength = dist(p1, p2);

  let midpointLawObserved: number | null = null;
  if (kind === 'parabola') {
    midpointLawObserved = slopeK * mid.y;
  } else if (Math.abs(mid.x) > 1e-6) {
    midpointLawObserved = slopeK * (mid.y / mid.x);
  }

  return {
    relation: 'secant',
    quadA,
    quadB,
    quadC,
    discriminant,
    intersections: [p1, p2],
    chordLength,
    midpoint: mid,
    midpointLawObserved,
    midpointLawTheory,
    midpointLawResidual:
      midpointLawObserved !== null ? Math.abs(midpointLawObserved - midpointLawTheory) : null,
  };
}

// ============================================================================
// 3. Parabola Focal Radius & Directrix Diameter Circle
// ============================================================================

export interface ParabolaFocalChordResult {
  p: number;
  focus: Pt;
  directrixX: number;
  A: Pt;
  B: Pt;
  footA: Pt;
  footB: Pt;
  af: number;
  bf: number;
  distDirectrixA: number;
  distDirectrixB: number;
  chordLength: number;
  theoryLength: number;
  circleCenter: Pt;
  circleRadius: number;
  tangencyResidual: number; // |(center.x - directrixX) - radius|
  angleRad: number;
}

/**
 * Focal chord of y² = 2px through F(p/2, 0) at angle θ (safely handles θ = π/2 vertical latus rectum).
 */
export function computeParabolaFocalChord(p: number, rawAngleRad: number): ParabolaFocalChordResult {
  const safeP = Math.max(0.4, p);
  const focus: Pt = { x: safeP * 0.5, y: 0 };
  const directrixX = -safeP * 0.5;
  // Clamp away from 0 and π where focal chord is parallel to axis
  const minTilt = (15 * Math.PI) / 180;
  let angle = rawAngleRad % Math.PI;
  if (angle < 0) angle += Math.PI;
  angle = Math.max(minTilt, Math.min(Math.PI - minTilt, angle));

  // Parametric ray: x = p/2 + t cosθ, y = t sinθ
  // t² sin²θ - 2p cosθ t - p² = 0  =>  t = p(cosθ ± 1) / sin²θ
  const sinA = Math.sin(angle);
  const cosA = Math.cos(angle);
  const sin2 = sinA * sinA;
  const t1 = (safeP * (cosA + 1)) / sin2;
  const t2 = (safeP * (cosA - 1)) / sin2;

  const A: Pt = { x: focus.x + t1 * cosA, y: t1 * sinA };
  const B: Pt = { x: focus.x + t2 * cosA, y: t2 * sinA };
  const footA: Pt = { x: directrixX, y: A.y };
  const footB: Pt = { x: directrixX, y: B.y };
  const af = dist(A, focus);
  const bf = dist(B, focus);
  const chordLength = dist(A, B);
  const theoryLength = (2 * safeP) / sin2;
  const circleCenter = midpoint(A, B);
  const circleRadius = 0.5 * chordLength;
  const tangencyResidual = Math.abs(Math.abs(circleCenter.x - directrixX) - circleRadius);

  return {
    p: safeP,
    focus,
    directrixX,
    A,
    B,
    footA,
    footB,
    af,
    bf,
    distDirectrixA: Math.abs(A.x - directrixX),
    distDirectrixB: Math.abs(B.x - directrixX),
    chordLength,
    theoryLength,
    circleCenter,
    circleRadius,
    tangencyResidual,
    angleRad: angle,
  };
}

// ============================================================================
// 4. Optical Reflection Property & Pole-Polar Duality
// ============================================================================

export interface OpticalReflectionResult {
  P: Pt;
  F1: Pt;
  F2: Pt | null;
  tangentDir: Pt;
  normalDir: Pt;
  incomingDir: Pt; // F1 -> P
  reflectedDir: Pt; // P -> reflected
  angleInRad: number;
  angleOutRad: number;
  angleResidual: number;
}

export function computeOpticalReflection(
  kind: WorkshopConicKind,
  a: number,
  b: number,
  p: number,
  paramRad: number,
): OpticalReflectionResult {
  let P: Pt;
  let grad: Pt;
  let F1: Pt;
  let F2: Pt | null;

  if (kind === 'ellipse') {
    const c = Math.sqrt(Math.max(0, a * a - b * b));
    F1 = { x: -c, y: 0 };
    F2 = { x: c, y: 0 };
    P = { x: a * Math.cos(paramRad), y: b * Math.sin(paramRad) };
    grad = { x: P.x / (a * a), y: P.y / (b * b) };
  } else if (kind === 'hyperbola') {
    const c = Math.sqrt(a * a + b * b);
    F1 = { x: -c, y: 0 };
    F2 = { x: c, y: 0 };
    const u = Math.max(-1.4, Math.min(1.4, Math.sin(paramRad) * 1.25));
    P = { x: a * Math.cosh(u), y: b * Math.sinh(u) };
    grad = { x: P.x / (a * a), y: -P.y / (b * b) };
  } else {
    F1 = { x: p * 0.5, y: 0 };
    F2 = null;
    const y = 3.2 * Math.sin(paramRad);
    P = { x: (y * y) / (2 * p), y };
    grad = { x: -p, y };
  }

  let normalDir = normalizeVec(grad);
  // Orient normal into the side facing F1 so incoming ray meets front face cleanly
  const fromF1 = normalizeVec(vecSub(P, F1));
  if (vecDot(fromF1, normalDir) > 0) {
    normalDir = { x: -normalDir.x, y: -normalDir.y };
  }
  const tangentDir = { x: -normalDir.y, y: normalDir.x };
  // Law of reflection: r = d - 2(d·n)n
  const dDotN = vecDot(fromF1, normalDir);
  const reflectedDir = normalizeVec({
    x: fromF1.x - 2 * dDotN * normalDir.x,
    y: fromF1.y - 2 * dDotN * normalDir.y,
  });

  const toLight = { x: -fromF1.x, y: -fromF1.y };
  const angleInRad = Math.acos(Math.max(-1, Math.min(1, Math.abs(vecDot(toLight, normalDir)))));
  const angleOutRad = Math.acos(Math.max(-1, Math.min(1, Math.abs(vecDot(reflectedDir, normalDir)))));

  return {
    P,
    F1,
    F2,
    tangentDir,
    normalDir,
    incomingDir: fromF1,
    reflectedDir,
    angleInRad,
    angleOutRad,
    angleResidual: Math.abs(angleInRad - angleOutRad),
  };
}

export type PolePosition = 'outside' | 'on' | 'inside' | 'center_degenerate';

export interface PolarLineResult {
  pole: Pt;
  position: PolePosition;
  line: { a: number; b: number; c: number } | null; // ax + by + c = 0
  tangentPoints: Pt[]; // 2 when outside, 1 when on, 0 when inside
  equationLatex: string;
}

export function computePolarLine(
  kind: WorkshopConicKind,
  a: number,
  b: number,
  p: number,
  pole: Pt,
): PolarLineResult {
  const { x: x0, y: y0 } = pole;

  if (kind === 'ellipse') {
    const a2 = a * a;
    const b2 = b * b;
    const val = (x0 * x0) / a2 + (y0 * y0) / b2 - 1;
    if (Math.hypot(x0, y0) < 1e-4) {
      return {
        pole,
        position: 'center_degenerate',
        line: null,
        tangentPoints: [],
        equationLatex: '\\text{极点位于中心，极线在无穷远处}',
      };
    }
    const line = { a: x0 / a2, b: y0 / b2, c: -1 };
    const position: PolePosition = Math.abs(val) < 0.025 ? 'on' : val > 0 ? 'outside' : 'inside';
    const tangentPoints = position === 'on'
      ? [pole]
      : position === 'outside'
        ? intersectImplicitLineWithStandardConic(kind, a, b, p, line)
        : [];
    return {
      pole,
      position,
      line,
      tangentPoints,
      equationLatex: `\\frac{${x0.toFixed(2)}x}{${a2.toFixed(2)}} + \\frac{${y0.toFixed(2)}y}{${b2.toFixed(2)}} = 1`,
    };
  }

  if (kind === 'hyperbola') {
    const a2 = a * a;
    const b2 = b * b;
    // Standard region classification: f(x,y) = x²/a² - y²/b² - 1
    // Points between the two branches satisfy f < 0 (exterior with real tangents when x²/a² - y²/b² < 1 & not asymptotes)
    // Points inside a branch satisfy f > 0 (no real tangents).
    const val = (x0 * x0) / a2 - (y0 * y0) / b2 - 1;
    if (Math.hypot(x0, y0) < 1e-4) {
      return {
        pole,
        position: 'center_degenerate',
        line: null,
        tangentPoints: [],
        equationLatex: '\\text{极点位于中心，极线在无穷远处}',
      };
    }
    const line = { a: x0 / a2, b: -y0 / b2, c: -1 };
    const tangentPts = intersectImplicitLineWithStandardConic(kind, a, b, p, line);
    const position: PolePosition =
      Math.abs(val) < 0.025
        ? 'on'
        : tangentPts.length >= 2
          ? 'outside'
          : 'inside';
    return {
      pole,
      position,
      line,
      tangentPoints: position === 'on' ? [pole] : position === 'outside' ? tangentPts : [],
      equationLatex: `\\frac{${x0.toFixed(2)}x}{${a2.toFixed(2)}} - \\frac{${y0.toFixed(2)}y}{${b2.toFixed(2)}} = 1`,
    };
  }

  // Parabola: y² - 2px = 0 -> polar line: y0 y - p x - p x0 = 0
  const val = y0 * y0 - 2 * p * x0;
  const line = { a: -p, b: y0, c: -p * x0 };
  const position: PolePosition = Math.abs(val) < 0.04 ? 'on' : val > 0 ? 'outside' : 'inside';
  const tangentPoints =
    position === 'on'
      ? [pole]
      : position === 'outside'
        ? intersectImplicitLineWithStandardConic(kind, a, b, p, line)
        : [];
  return {
    pole,
    position,
    line,
    tangentPoints,
    equationLatex: `${y0.toFixed(2)}y = ${p.toFixed(2)}(x + ${x0.toFixed(2)})`,
  };
}

function intersectImplicitLineWithStandardConic(
  kind: WorkshopConicKind,
  a: number,
  b: number,
  p: number,
  line: { a: number; b: number; c: number },
): Pt[] {
  const { a: la, b: lb, c: lc } = line;
  if (Math.abs(lb) >= Math.abs(la)) {
    const slope = -la / lb;
    const intercept = -lc / lb;
    return intersectLineWithConic(kind, a, b, p, slope, intercept).intersections;
  }
  // Vertical-ish line: x = my + n
  const m = -lb / la;
  const n = -lc / la;
  let qA = 0;
  let qB = 0;
  let qC = 0;
  if (kind === 'ellipse') {
    const a2 = a * a;
    const b2 = b * b;
    qA = b2 * m * m + a2;
    qB = 2 * b2 * m * n;
    qC = b2 * (n * n - a2);
  } else if (kind === 'hyperbola') {
    const a2 = a * a;
    const b2 = b * b;
    qA = b2 * m * m - a2;
    qB = 2 * b2 * m * n;
    qC = b2 * (n * n - a2);
  } else {
    // y² - 2p(my + n) = 0
    qA = 1;
    qB = -2 * p * m;
    qC = -2 * p * n;
  }
  if (Math.abs(qA) < 1e-8) {
    if (Math.abs(qB) < 1e-8) return [];
    const y = -qC / qB;
    return [{ x: m * y + n, y }];
  }
  const disc = qB * qB - 4 * qA * qC;
  if (disc < -1e-6) return [];
  if (Math.abs(disc) <= 1e-6) {
    const y = -qB / (2 * qA);
    return [{ x: m * y + n, y }];
  }
  const s = Math.sqrt(Math.max(0, disc));
  const y1 = (-qB - s) / (2 * qA);
  const y2 = (-qB + s) / (2 * qA);
  return [
    { x: m * y1 + n, y: y1 },
    { x: m * y2 + n, y: y2 },
  ];
}

// ============================================================================
// 5. Monge Circle (Orthogonal Tangents Intersection Locus)
// ============================================================================

export interface MongeCircleResult {
  exists: boolean;
  reason?: string;
  isParabolaDirectrix: boolean;
  radius: number | null;
  intersection: Pt | null;
  tangent1: { a: number; b: number; c: number; touch: Pt } | null;
  tangent2: { a: number; b: number; c: number; touch: Pt } | null;
}

export function computeMongeCircle(
  kind: WorkshopConicKind,
  a: number,
  b: number,
  p: number,
  angleRad: number,
): MongeCircleResult {
  const c1 = Math.cos(angleRad);
  const s1 = Math.sin(angleRad);
  const c2 = -s1;
  const s2 = c1;

  if (kind === 'ellipse') {
    const a2 = a * a;
    const b2 = b * b;
    const d1 = Math.sqrt(a2 * c1 * c1 + b2 * s1 * s1);
    const d2 = Math.sqrt(a2 * c2 * c2 + b2 * s2 * s2);
    const intersection: Pt = { x: d1 * c1 + d2 * c2, y: d1 * s1 + d2 * s2 };
    const touch1: Pt = { x: (a2 * c1) / d1, y: (b2 * s1) / d1 };
    const touch2: Pt = { x: (a2 * c2) / d2, y: (b2 * s2) / d2 };
    return {
      exists: true,
      isParabolaDirectrix: false,
      radius: Math.sqrt(a2 + b2),
      intersection,
      tangent1: { a: c1, b: s1, c: -d1, touch: touch1 },
      tangent2: { a: c2, b: s2, c: -d2, touch: touch2 },
    };
  }

  if (kind === 'hyperbola') {
    const a2 = a * a;
    const b2 = b * b;
    if (a <= b + 1e-4) {
      return {
        exists: false,
        reason: '双曲线满足 a ≤ b 时不存在互相垂直的实切线交点（蒙日圆半径虚化）。请调大 a 使 a > b。',
        isParabolaDirectrix: false,
        radius: null,
        intersection: null,
        tangent1: null,
        tangent2: null,
      };
    }
    const v1 = a2 * c1 * c1 - b2 * s1 * s1;
    const v2 = a2 * c2 * c2 - b2 * s2 * s2;
    const radius = Math.sqrt(a2 - b2);
    if (v1 <= 1e-5 || v2 <= 1e-5) {
      return {
        exists: true,
        reason: '当前角度接近渐近线方向，两条正交直线无法同时与双曲线相切，请继续旋转 θ。',
        isParabolaDirectrix: false,
        radius,
        intersection: null,
        tangent1: null,
        tangent2: null,
      };
    }
    const d1 = Math.sqrt(v1);
    const d2 = Math.sqrt(v2);
    const intersection: Pt = { x: d1 * c1 + d2 * c2, y: d1 * s1 + d2 * s2 };
    const touch1: Pt = { x: (a2 * c1) / d1, y: (-b2 * s1) / d1 };
    const touch2: Pt = { x: (a2 * c2) / d2, y: (-b2 * s2) / d2 };
    return {
      exists: true,
      isParabolaDirectrix: false,
      radius,
      intersection,
      tangent1: { a: c1, b: s1, c: -d1, touch: touch1 },
      tangent2: { a: c2, b: s2, c: -d2, touch: touch2 },
    };
  }

  // Parabola: orthogonal tangents ALWAYS intersect on directrix x = -p/2
  // Pick tangent slopes m1 = tan(angle), m2 = -1/m1 (avoiding 0, π/2)
  const safeSin = Math.abs(Math.sin(angleRad)) < 0.16 ? 0.16 : Math.sin(angleRad);
  const safeCos = Math.abs(Math.cos(angleRad)) < 0.16 ? 0.16 : Math.cos(angleRad);
  const m1 = safeSin / safeCos;
  const m2 = -1 / m1;
  // Tangent to y² = 2px with slope m is y = mx + p/(2m) at (p/(2m²), p/m)
  const touch1: Pt = { x: p / (2 * m1 * m1), y: p / m1 };
  const touch2: Pt = { x: p / (2 * m2 * m2), y: p / m2 };
  const intersection: Pt = { x: -p * 0.5, y: (p * (m1 + m2)) / (2 * m1 * m2) };
  return {
    exists: true,
    isParabolaDirectrix: true,
    radius: null,
    intersection,
    tangent1: { a: m1, b: -1, c: p / (2 * m1), touch: touch1 },
    tangent2: { a: m2, b: -1, c: p / (2 * m2), touch: touch2 },
  };
}
