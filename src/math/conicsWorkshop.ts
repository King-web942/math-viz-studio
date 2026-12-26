/**
 * Pure TypeScript Analytic Geometry Workshop Kernel for Conic Sections.
 * Standard Cartesian forms:
 *   - Ellipse:   x²/a² + y²/b² = 1   (a > b > 0)
 *   - Hyperbola: x²/a² - y²/b² = 1   (a > 0, b > 0)
 *   - Parabola:  y² = 2px            (p > 0)
 * Keeps existing src/math/conics.ts completely untouched.
 */
import { formatExactCoordLatex, formatLinearEquationLatex } from './exactSymbolic';
import type { Pt } from './planeGeometry';
import {
  dist,
  interiorAngle,
  lineIntersection,
  lineThroughPoints,
  midpoint,
  normalizeVec,
  pointToLineDist,
  vecDot,
  vecSub,
} from './planeGeometry';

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
  perimeter: number; // |PF1| + |PF2| + 2c
  combined: number; // |PF1| + |PF2| for ellipse, ||PF1| - |PF2|| for hyperbola
  target2a: number;
  thetaRad: number; // ∠F1PF2
  maxAngleRad: number | null; // ellipse only (at minor-axis vertex)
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
  const perimeter = pf1 + pf2 + 2 * c;
  const combined = kind === 'ellipse' ? pf1 + pf2 : Math.abs(pf1 - pf2);
  const maxAngleRad = kind === 'ellipse' ? 2 * Math.atan2(c, Math.max(EPS, b)) : null;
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
    perimeter,
    combined,
    target2a: 2 * a,
    thetaRad,
    maxAngleRad,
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
  x1PlusX2PlusP: number;
  reciprocalSum: number; // 1/|AF| + 1/|BF|
  twoOverP: number; // 2/p
  reciprocalResidual: number;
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
  const x1PlusX2PlusP = A.x + B.x + safeP;
  const reciprocalSum = 1 / Math.max(EPS, af) + 1 / Math.max(EPS, bf);
  const twoOverP = 2 / safeP;
  const reciprocalResidual = Math.abs(reciprocalSum - twoOverP);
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
    x1PlusX2PlusP,
    reciprocalSum,
    twoOverP,
    reciprocalResidual,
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
      equationLatex: formatLinearEquationLatex(x0 / a2, y0 / b2, 1),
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
      equationLatex: formatLinearEquationLatex(x0 / a2, -y0 / b2, 1),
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
    equationLatex: formatLinearEquationLatex(-p, y0, p * x0),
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

// ============================================================================
// Phase 5B: Third Definition (k_PA · k_PB = e² - 1) & Polar Fixed Point
// ============================================================================

export interface ThirdDefinitionResult {
  A: Pt;
  B: Pt;
  P: Pt;
  kPA: number | null;
  kPB: number | null;
  product: number | null;
  eSquaredMinusOne: number;
  residual: number | null;
}

export function computeThirdDefinition(
  kind: 'ellipse' | 'hyperbola',
  a: number,
  b: number,
  paramA: number,
  paramP: number,
): ThirdDefinitionResult {
  let A: Pt;
  let P: Pt;
  let eSquaredMinusOne: number;

  if (kind === 'ellipse') {
    A = { x: a * Math.cos(paramA), y: b * Math.sin(paramA) };
    P = { x: a * Math.cos(paramP), y: b * Math.sin(paramP) };
    eSquaredMinusOne = -(b * b) / (a * a);
  } else {
    const uA = Math.max(-1.2, Math.min(1.2, Math.sin(paramA) * 1.1));
    const uP = Math.max(-1.4, Math.min(1.4, Math.sin(paramP) * 1.25));
    A = { x: a * Math.cosh(uA), y: b * Math.sinh(uA) };
    P = { x: Math.cos(paramP) >= 0 ? a * Math.cosh(uP) : -a * Math.cosh(uP), y: b * Math.sinh(uP) };
    eSquaredMinusOne = (b * b) / (a * a);
  }
  const B: Pt = { x: -A.x, y: -A.y };

  const dx1 = P.x - A.x;
  const dx2 = P.x - B.x;
  const kPA = Math.abs(dx1) < 1e-6 ? null : (P.y - A.y) / dx1;
  const kPB = Math.abs(dx2) < 1e-6 ? null : (P.y - B.y) / dx2;
  const product = kPA !== null && kPB !== null ? kPA * kPB : null;

  return {
    A,
    B,
    P,
    kPA,
    kPB,
    product,
    eSquaredMinusOne,
    residual: product !== null ? Math.abs(product - eSquaredMinusOne) : null,
  };
}

/**
 * Computes the fixed point passed by EVERY polar line (chord of contact)
 * as the pole slides along the vertical line x = x0.
 * - Ellipse:   x = x0  => fixed point (a² / x0, 0)  (directrix -a²/c => F1(-c, 0)!)
 * - Hyperbola: x = x0  => fixed point (a² / x0, 0)  (directrix a²/c  => F2(c, 0)!)
 * - Parabola:  x = x0  => fixed point (-x0, 0)      (directrix -p/2  => F(p/2, 0)!)
 */
export function computePolarFixedPointForVerticalLine(
  kind: WorkshopConicKind,
  a: number,
  b: number,
  p: number,
  x0: number,
): { fixedPoint: Pt | null; isDirectrix: boolean; label: string; labelLatex: string } {
  const c = kind === 'ellipse'
    ? Math.sqrt(Math.max(0, a * a - b * b))
    : Math.sqrt(a * a + b * b);

  if (kind === 'parabola') {
    const isDirectrix = Math.abs(x0 + p * 0.5) < 0.05;
    const coordTex = formatExactCoordLatex(-x0, 0);
    return {
      fixedPoint: { x: -x0, y: 0 },
      isDirectrix,
      label: isDirectrix ? `焦点 F(${(-x0).toFixed(2)}, 0)` : `定点 (${(-x0).toFixed(2)}, 0)`,
      labelLatex: isDirectrix ? `\\text{焦点 } F${coordTex}` : `\\text{定点 } ${coordTex}`,
    };
  }
  if (Math.abs(x0) < 0.05) {
    return {
      fixedPoint: null,
      isDirectrix: false,
      label: '直线过中心，无有限定点',
      labelLatex: '\\text{直线过中心，无有限定点}',
    };
  }
  const fx = (a * a) / x0;
  const isDirectrix = Math.abs(Math.abs(fx) - c) < 0.08;
  const coordTex = formatExactCoordLatex(fx, 0);
  const sub = fx < 0 ? '1' : '2';
  return {
    fixedPoint: { x: fx, y: 0 },
    isDirectrix,
    label: isDirectrix
      ? `焦点 ${fx < 0 ? 'F₁' : 'F₂'}(${fx.toFixed(2)}, 0)`
      : `定点 (${fx.toFixed(2)}, 0)`,
    labelLatex: isDirectrix ? `\\text{焦点 } F_${sub}${coordTex}` : `\\text{定点 } ${coordTex}`,
  };
}

// ============================================================================
// Phase 5C: Pole-Polar Cross-Chord Geometric Construction (交错弦法找极线)
// ============================================================================

export type PolarCrossChordResult = {
  mode: 'inside' | 'outside' | 'on_curve' | 'degenerate';
  valid: boolean;
  reason?: string;
  parallelNote?: string;
  polarLine: { a: number; b: number; c: number } | null;
  A?: Pt;
  B?: Pt;
  C?: Pt;
  D?: Pt;
  /** Inside: P = AB ∩ CD, R = AC ∩ BD. Outside: Q = AD ∩ BC, R = AC ∩ BD. */
  P?: Pt | null;
  Q?: Pt | null;
  R?: Pt | null;
  residual1?: number | null;
  residual2?: number | null;
};

function intersectLineDirWithConic(
  kind: WorkshopConicKind,
  a: number,
  b: number,
  p: number,
  origin: Pt,
  angleRad: number,
): Pt[] {
  const s = Math.sin(angleRad);
  const c = Math.cos(angleRad);
  const line = { a: s, b: -c, c: -(s * origin.x - c * origin.y) };
  return intersectImplicitLineWithStandardConic(kind, a, b, p, line);
}

/**
 * Geometric construction of the polar line via intersecting chords / complete quadrangle:
 * - Inside pole Q: pass 2 chords AD, BC through Q -> opposite sides AB ∩ CD = P and AC ∩ BD = R lie on polar.
 * - Outside pole P0: pass 2 secants P0-A-B, P0-C-D -> cross-chords AD ∩ BC = Q and AC ∩ BD = R lie on polar (T1T2).
 * Safely guards parallel lines, asymptote-parallel rays, and on-curve degeneracy.
 */
export function computePolarCrossChordConstruction(
  kind: WorkshopConicKind,
  a: number,
  b: number,
  p: number,
  pole: Pt,
  angle1Rad: number,
  angle2Rad: number,
): PolarCrossChordResult {
  const polar = computePolarLine(kind, a, b, p, pole);
  if (polar.position === 'center_degenerate' || !polar.line) {
    return {
      mode: 'degenerate',
      valid: false,
      reason: '极点位于中心，极线在无穷远处，无法作有限交错弦。',
      polarLine: null,
    };
  }
  if (polar.position === 'on') {
    return {
      mode: 'on_curve',
      valid: false,
      reason: '极点在曲线上，极线退化为该点切线。',
      polarLine: polar.line,
    };
  }

  if (polar.position === 'inside') {
    if (Math.abs(Math.sin(angle2Rad - angle1Rad)) < 0.15) {
      return {
        mode: 'inside',
        valid: false,
        reason: '两条弦夹角过小，请调大两弦角差值。',
        polarLine: polar.line,
      };
    }
    const pts1 = intersectLineDirWithConic(kind, a, b, p, pole, angle1Rad);
    const pts2 = intersectLineDirWithConic(kind, a, b, p, pole, angle2Rad);
    if (pts1.length !== 2 || dist(pts1[0], pts1[1]) < 1e-4 || pts2.length !== 2 || dist(pts2[0], pts2[1]) < 1e-4) {
      return {
        mode: 'inside',
        valid: false,
        reason: '当前弦方向未与曲线产生两个有效交点（请微调弦角避开渐近方向）。',
        polarLine: polar.line,
      };
    }
    const [A, D] = pts1;
    const [B, C] = pts2;
    const lAB = lineThroughPoints(A, B);
    const lCD = lineThroughPoints(C, D);
    const lAC = lineThroughPoints(A, C);
    const lBD = lineThroughPoints(B, D);
    const P = lAB && lCD ? lineIntersection(lAB, lCD) : null;
    const R = lAC && lBD ? lineIntersection(lAC, lBD) : null;
    if (!P && !R) {
      return {
        mode: 'inside',
        valid: false,
        reason: '两组对边均接近平行，请微调弦角。',
        polarLine: polar.line,
      };
    }
    const residual1 = P ? pointToLineDist(P, polar.line) : null;
    const residual2 = R ? pointToLineDist(R, polar.line) : null;
    const parallelNote = !P
      ? '提示：AB 与 CD 近似平行（交点 P 在无穷远），可观察交点 R 仍在极线上。'
      : !R
        ? '提示：AC 与 BD 近似平行（交点 R 在无穷远），可观察交点 P 仍在极线上。'
        : undefined;
    return {
      mode: 'inside',
      valid: true,
      parallelNote,
      polarLine: polar.line,
      A,
      B,
      C,
      D,
      P,
      R,
      residual1,
      residual2,
    };
  }

  // Outside pole P0: map angle1/angle2 into valid secant cone when two tangents exist (ellipse/parabola/hyperbola)
  let theta1 = angle1Rad;
  let theta2 = angle2Rad;
  if (polar.tangentPoints.length === 2) {
    const [T1, T2] = polar.tangentPoints;
    const a1 = Math.atan2(T1.y - pole.y, T1.x - pole.x);
    const a2 = Math.atan2(T2.y - pole.y, T2.x - pole.x);
    let diff = a2 - a1;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    let coneStart = a1;
    let coneSpan = diff;
    const midHits = intersectLineDirWithConic(kind, a, b, p, pole, coneStart + coneSpan * 0.5);
    if (midHits.length !== 2) {
      coneSpan = diff > 0 ? diff - Math.PI * 2 : diff + Math.PI * 2;
    }
    const normFrac = (rad: number) => {
      const m = ((rad % Math.PI) + Math.PI) % Math.PI;
      return 0.14 + 0.72 * (m / Math.PI);
    };
    const f1 = normFrac(angle1Rad);
    let f2 = normFrac(angle2Rad);
    if (Math.abs(f1 - f2) < 0.08) {
      f2 = f1 > 0.5 ? f1 - 0.18 : f1 + 0.18;
    }
    theta1 = coneStart + coneSpan * f1;
    theta2 = coneStart + coneSpan * f2;
  }

  const sec1 = intersectLineDirWithConic(kind, a, b, p, pole, theta1);
  const sec2 = intersectLineDirWithConic(kind, a, b, p, pole, theta2);
  if (sec1.length !== 2 || dist(sec1[0], sec1[1]) < 1e-4 || sec2.length !== 2 || dist(sec2[0], sec2[1]) < 1e-4) {
    return {
      mode: 'outside',
      valid: false,
      reason: '当前割线方向未与曲线产生两个有效交点（请微调弦角避开渐近或切线方向）。',
      polarLine: polar.line,
    };
  }
  const [A, B] = [...sec1].sort((p1, p2) => dist(pole, p1) - dist(pole, p2));
  const [C, D] = [...sec2].sort((p1, p2) => dist(pole, p1) - dist(pole, p2));
  const lAD = lineThroughPoints(A, D);
  const lBC = lineThroughPoints(B, C);
  const lAC = lineThroughPoints(A, C);
  const lBD = lineThroughPoints(B, D);
  const Q = lAD && lBC ? lineIntersection(lAD, lBC) : null;
  const R = lAC && lBD ? lineIntersection(lAC, lBD) : null;
  if (!Q && !R) {
    return {
      mode: 'outside',
      valid: false,
      reason: '交错弦均接近平行，请微调割线角度。',
      polarLine: polar.line,
    };
  }
  const residual1 = Q ? pointToLineDist(Q, polar.line) : null;
  const residual2 = R ? pointToLineDist(R, polar.line) : null;
  const parallelNote = !Q
    ? '提示：AD 与 BC 近似平行，交点 R 仍在极线（切点弦）上。'
    : !R
      ? '提示：AC 与 BD 近似平行，交点 Q 仍在极线（切点弦）上。'
      : undefined;

  return {
    mode: 'outside',
    valid: true,
    parallelNote,
    polarLine: polar.line,
    A,
    B,
    C,
    D,
    Q,
    R,
    residual1,
    residual2,
  };
}
