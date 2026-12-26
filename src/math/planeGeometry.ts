/**
 * Pure TypeScript 2D Euclidean & Analytic Plane Geometry Kernel.
 * Covers primitives, intersections, triangle centers, nine-point circle, Euler line,
 * circle power, Ptolemy's theorem, Apollonius circle, Guadou rotation-homothety,
 * polarization identity, and classic auxiliary-line geometry models.
 */

export interface Pt {
  x: number;
  y: number;
}

/** Implicit line ax + by + c = 0. */
export interface Line2D {
  a: number;
  b: number;
  c: number;
}

export interface Circle2D {
  center: Pt;
  radius: number;
}

const EPS = 1e-9;

export function pt(x: number, y: number): Pt {
  return { x, y };
}

export function vecAdd(a: Pt, b: Pt): Pt {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function vecSub(a: Pt, b: Pt): Pt {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function vecScale(v: Pt, s: number): Pt {
  return { x: v.x * s, y: v.y * s };
}

export function vecDot(a: Pt, b: Pt): number {
  return a.x * b.x + a.y * b.y;
}

export function vecCross(a: Pt, b: Pt): number {
  return a.x * b.y - a.y * b.x;
}

export function distSq(a: Pt, b: Pt): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a: Pt, b: Pt): Pt {
  return { x: 0.5 * (a.x + b.x), y: 0.5 * (a.y + b.y) };
}

export function lerpPt(a: Pt, b: Pt, t: number): Pt {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function normalizeVec(v: Pt): Pt {
  const l = Math.hypot(v.x, v.y);
  if (l < EPS) return { x: 0, y: 0 };
  return { x: v.x / l, y: v.y / l };
}

/** Section point P dividing segment AB in ratio AP : PB = lambda (P = (A + lambda*B)/(1 + lambda)). */
export function sectionPoint(a: Pt, b: Pt, lambda: number): Pt | null {
  if (Math.abs(1 + lambda) < EPS) return null;
  return {
    x: (a.x + lambda * b.x) / (1 + lambda),
    y: (a.y + lambda * b.y) / (1 + lambda),
  };
}

export function lineThroughPoints(p1: Pt, p2: Pt): Line2D | null {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < EPS) return null;
  // Normal (-dy, dx) / len
  const a = -dy / len;
  const b = dx / len;
  const c = -(a * p1.x + b * p1.y);
  return { a, b, c };
}

export function perpendicularBisector(p1: Pt, p2: Pt): Line2D | null {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < EPS) return null;
  const m = midpoint(p1, p2);
  const a = dx / len;
  const b = dy / len;
  const c = -(a * m.x + b * m.y);
  return { a, b, c };
}

export function angleBisectorLine(vertex: Pt, p1: Pt, p2: Pt): Line2D | null {
  const u1 = normalizeVec(vecSub(p1, vertex));
  const u2 = normalizeVec(vecSub(p2, vertex));
  if (Math.hypot(u1.x, u1.y) < EPS || Math.hypot(u2.x, u2.y) < EPS) return null;
  const dir = vecAdd(u1, u2);
  if (Math.hypot(dir.x, dir.y) < EPS) {
    // Opposite rays: perpendicular to u1 through vertex
    return lineThroughPoints(vertex, { x: vertex.x - u1.y, y: vertex.y + u1.x });
  }
  return lineThroughPoints(vertex, vecAdd(vertex, dir));
}

export function lineIntersection(l1: Line2D, l2: Line2D): Pt | null {
  const det = l1.a * l2.b - l2.a * l1.b;
  if (Math.abs(det) < EPS) return null;
  return {
    x: (l1.b * l2.c - l2.b * l1.c) / det,
    y: (l2.a * l1.c - l1.a * l2.c) / det,
  };
}

export function signedPointToLineDist(p: Pt, line: Line2D): number {
  const norm = Math.hypot(line.a, line.b);
  if (norm < EPS) return 0;
  return (line.a * p.x + line.b * p.y + line.c) / norm;
}

export function pointToLineDist(p: Pt, line: Line2D): number {
  return Math.abs(signedPointToLineDist(p, line));
}

export function projectPointOntoLine(p: Pt, line: Line2D): Pt {
  const normSq = line.a * line.a + line.b * line.b;
  if (normSq < EPS) return { ...p };
  const s = (line.a * p.x + line.b * p.y + line.c) / normSq;
  return { x: p.x - line.a * s, y: p.y - line.b * s };
}

export function reflectPointAcrossLine(p: Pt, line: Line2D): Pt {
  const foot = projectPointOntoLine(p, line);
  return { x: 2 * foot.x - p.x, y: 2 * foot.y - p.y };
}

/** Intersection between ray origin + t*dir (t >= 0) and closed segment [s1, s2]. */
export function raySegmentIntersection(origin: Pt, dir: Pt, s1: Pt, s2: Pt): Pt | null {
  const seg = vecSub(s2, s1);
  const denom = vecCross(dir, seg);
  if (Math.abs(denom) < EPS) return null;
  const qp = vecSub(s1, origin);
  const t = vecCross(qp, seg) / denom;
  const u = vecCross(qp, dir) / denom;
  if (t >= -EPS && u >= -EPS && u <= 1 + EPS) {
    return vecAdd(origin, vecScale(dir, t));
  }
  return null;
}

export function lineCircleIntersections(line: Line2D, circle: Circle2D): Pt[] {
  const foot = projectPointOntoLine(circle.center, line);
  const d = dist(circle.center, foot);
  if (d > circle.radius + 1e-7) return [];
  if (Math.abs(d - circle.radius) <= 1e-7) return [foot];
  const h = Math.sqrt(Math.max(0, circle.radius * circle.radius - d * d));
  const norm = Math.hypot(line.a, line.b);
  if (norm < EPS) return [];
  const dir = { x: -line.b / norm, y: line.a / norm };
  return [
    vecAdd(foot, vecScale(dir, h)),
    vecAdd(foot, vecScale(dir, -h)),
  ];
}

export function circleCircleIntersections(c1: Circle2D, c2: Circle2D): Pt[] {
  const d = dist(c1.center, c2.center);
  if (d < EPS) return [];
  if (d > c1.radius + c2.radius + 1e-7) return [];
  if (d < Math.abs(c1.radius - c2.radius) - 1e-7) return [];
  const a = (c1.radius * c1.radius - c2.radius * c2.radius + d * d) / (2 * d);
  const hSq = c1.radius * c1.radius - a * a;
  const ex = (c2.center.x - c1.center.x) / d;
  const ey = (c2.center.y - c1.center.y) / d;
  const mid = { x: c1.center.x + a * ex, y: c1.center.y + a * ey };
  if (hSq <= 1e-12) return [mid];
  const h = Math.sqrt(hSq);
  return [
    { x: mid.x - h * ey, y: mid.y + h * ex },
    { x: mid.x + h * ey, y: mid.y - h * ex },
  ];
}

export function tangentsFromPointToCircle(p: Pt, circle: Circle2D): Pt[] {
  const dx = p.x - circle.center.x;
  const dy = p.y - circle.center.y;
  const d = Math.hypot(dx, dy);
  const r = circle.radius;
  if (d < r - 1e-6) return [];
  if (Math.abs(d - r) <= 1e-6) return [{ ...p }];
  const baseAngle = Math.atan2(dy, dx);
  const delta = Math.acos(Math.max(-1, Math.min(1, r / d)));
  return [
    {
      x: circle.center.x + r * Math.cos(baseAngle + delta),
      y: circle.center.y + r * Math.sin(baseAngle + delta),
    },
    {
      x: circle.center.x + r * Math.cos(baseAngle - delta),
      y: circle.center.y + r * Math.sin(baseAngle - delta),
    },
  ];
}

/** Signed angle from ray vertex->p1 to vertex->p2 in (-π, π]. */
export function signedAngleAtVertex(vertex: Pt, p1: Pt, p2: Pt): number {
  const v1 = vecSub(p1, vertex);
  const v2 = vecSub(p2, vertex);
  return Math.atan2(vecCross(v1, v2), vecDot(v1, v2));
}

/** Unsigned interior angle in [0, π]. */
export function interiorAngle(vertex: Pt, p1: Pt, p2: Pt): number {
  return Math.abs(signedAngleAtVertex(vertex, p1, p2));
}

// ============================================================================
// Triangle Four Centers, Nine-Point Circle, Euler Line, Sine & Cosine Laws
// ============================================================================

export type TriangleKind = 'acute' | 'right' | 'obtuse' | 'equilateral' | 'degenerate';

export interface TriangleGeometry {
  A: Pt;
  B: Pt;
  C: Pt;
  a: number;
  b: number;
  c: number;
  angleA: number;
  angleB: number;
  angleC: number;
  area: number;
  semiperimeter: number;
  kind: TriangleKind;
  isEquilateral: boolean;
  degenerate: boolean;
  circumcenter: Pt;
  circumradius: number;
  centroid: Pt;
  orthocenter: Pt;
  incenter: Pt;
  inradius: number;
  ninePointCenter: Pt;
  ninePointRadius: number;
  midpoints: [Pt, Pt, Pt]; // M_A (BC), M_B (CA), M_C (AB)
  altitudeFeet: [Pt, Pt, Pt]; // H_A, H_B, H_C
  eulerMidpoints: [Pt, Pt, Pt]; // midpoints of HA, HB, HC
  inTouchPoints: [Pt, Pt, Pt]; // T_A, T_B, T_C
  distGH: number;
  distGO: number;
  eulerResidual: number;
  eulerLine: Line2D | null;
  sineLaw: {
    aOverSinA: number;
    bOverSinB: number;
    cOverSinC: number;
    twoR: number;
    maxDiff: number;
  };
  cosineLawResidual: number;
}

export function computeTriangleGeometry(A: Pt, B: Pt, C: Pt): TriangleGeometry {
  const a = dist(B, C);
  const b = dist(C, A);
  const c = dist(A, B);
  const s = 0.5 * (a + b + c);
  const signedArea2 = vecCross(vecSub(B, A), vecSub(C, A));
  const area = 0.5 * Math.abs(signedArea2);
  const centroid = { x: (A.x + B.x + C.x) / 3, y: (A.y + B.y + C.y) / 3 };
  const midA = midpoint(B, C);
  const midB = midpoint(C, A);
  const midC = midpoint(A, B);

  if (area < 1e-5 || a < 1e-5 || b < 1e-5 || c < 1e-5) {
    return {
      A,
      B,
      C,
      a,
      b,
      c,
      angleA: 0,
      angleB: 0,
      angleC: 0,
      area: 0,
      semiperimeter: s,
      kind: 'degenerate',
      isEquilateral: false,
      degenerate: true,
      circumcenter: centroid,
      circumradius: 0,
      centroid,
      orthocenter: centroid,
      incenter: centroid,
      inradius: 0,
      ninePointCenter: centroid,
      ninePointRadius: 0,
      midpoints: [midA, midB, midC],
      altitudeFeet: [midA, midB, midC],
      eulerMidpoints: [midA, midB, midC],
      inTouchPoints: [midA, midB, midC],
      distGH: 0,
      distGO: 0,
      eulerResidual: 0,
      eulerLine: null,
      sineLaw: { aOverSinA: 0, bOverSinB: 0, cOverSinC: 0, twoR: 0, maxDiff: 0 },
      cosineLawResidual: 0,
    };
  }

  const angleA = interiorAngle(A, B, C);
  const angleB = interiorAngle(B, C, A);
  const angleC = interiorAngle(C, A, B);

  const pbAB = perpendicularBisector(A, B);
  const pbAC = perpendicularBisector(A, C);
  const circumcenter = (pbAB && pbAC ? lineIntersection(pbAB, pbAC) : null) ?? centroid;
  const circumradius = (a * b * c) / (4 * area);

  // Vector identity: H = A + B + C - 2O (exact & immune to near-right altitude parallel issues)
  const orthocenter: Pt = {
    x: A.x + B.x + C.x - 2 * circumcenter.x,
    y: A.y + B.y + C.y - 2 * circumcenter.y,
  };

  const perim = a + b + c;
  const incenter: Pt = {
    x: (a * A.x + b * B.x + c * C.x) / perim,
    y: (a * A.y + b * B.y + c * C.y) / perim,
  };
  const inradius = area / s;

  const ninePointCenter = midpoint(circumcenter, orthocenter);
  const ninePointRadius = circumradius * 0.5;

  const lineBC = lineThroughPoints(B, C)!;
  const lineCA = lineThroughPoints(C, A)!;
  const lineAB = lineThroughPoints(A, B)!;

  const altitudeFeet: [Pt, Pt, Pt] = [
    projectPointOntoLine(A, lineBC),
    projectPointOntoLine(B, lineCA),
    projectPointOntoLine(C, lineAB),
  ];

  const eulerMidpoints: [Pt, Pt, Pt] = [
    midpoint(orthocenter, A),
    midpoint(orthocenter, B),
    midpoint(orthocenter, C),
  ];

  const inTouchPoints: [Pt, Pt, Pt] = [
    projectPointOntoLine(incenter, lineBC),
    projectPointOntoLine(incenter, lineCA),
    projectPointOntoLine(incenter, lineAB),
  ];

  const maxSide = Math.max(a, b, c);
  const minSide = Math.min(a, b, c);
  const isEquilateral = (maxSide - minSide) / Math.max(1, maxSide) < 2e-3;
  const maxAngle = Math.max(angleA, angleB, angleC);
  const rightTol = (0.35 * Math.PI) / 180;
  let kind: TriangleKind = 'acute';
  if (isEquilateral) kind = 'equilateral';
  else if (Math.abs(maxAngle - Math.PI / 2) <= rightTol) kind = 'right';
  else if (maxAngle > Math.PI / 2) kind = 'obtuse';

  const distGH = dist(centroid, orthocenter);
  const distGO = dist(centroid, circumcenter);
  const eulerResidual = Math.abs(distGH - 2 * distGO);
  const eulerLine = dist(circumcenter, orthocenter) > 1e-4
    ? lineThroughPoints(circumcenter, orthocenter)
    : null;

  const aOverSinA = a / Math.max(EPS, Math.sin(angleA));
  const bOverSinB = b / Math.max(EPS, Math.sin(angleB));
  const cOverSinC = c / Math.max(EPS, Math.sin(angleC));
  const twoR = 2 * circumradius;
  const maxDiff = Math.max(
    Math.abs(aOverSinA - twoR),
    Math.abs(bOverSinB - twoR),
    Math.abs(cOverSinC - twoR),
  );
  const cosineLawResidual = Math.abs(a * a - (b * b + c * c - 2 * b * c * Math.cos(angleA)));

  return {
    A,
    B,
    C,
    a,
    b,
    c,
    angleA,
    angleB,
    angleC,
    area,
    semiperimeter: s,
    kind,
    isEquilateral,
    degenerate: false,
    circumcenter,
    circumradius,
    centroid,
    orthocenter,
    incenter,
    inradius,
    ninePointCenter,
    ninePointRadius,
    midpoints: [midA, midB, midC],
    altitudeFeet,
    eulerMidpoints,
    inTouchPoints,
    distGH,
    distGO,
    eulerResidual,
    eulerLine,
    sineLaw: { aOverSinA, bOverSinB, cOverSinC, twoR, maxDiff },
    cosineLawResidual,
  };
}

// ============================================================================
// Circle Theorems: Power of a Point, Ptolemy, Cyclic Sorting
// ============================================================================

export function pointOnCircle(center: Pt, radius: number, angleRad: number): Pt {
  return {
    x: center.x + radius * Math.cos(angleRad),
    y: center.y + radius * Math.sin(angleRad),
  };
}

/**
 * Sorts points on a circle by counter-clockwise polar angle around `center`
 * so cyclic quadrilaterals never self-intersect into bow-ties during dragging.
 */
export function sortPointsCyclicCCW(center: Pt, anglesRad: ReadonlyArray<number>): number[] {
  return [...anglesRad].sort((a, b) => {
    const na = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const nb = ((b % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    return na - nb;
  }).map((ang) => {
    void center;
    return ang;
  });
}

export function circlePower(point: Pt, circle: Circle2D): number {
  return distSq(point, circle.center) - circle.radius * circle.radius;
}

export interface PtolemyResult {
  A: Pt;
  B: Pt;
  C: Pt;
  D: Pt;
  ab: number;
  bc: number;
  cd: number;
  da: number;
  ac: number;
  bd: number;
  lhs: number;
  rhs: number;
  residual: number;
  angleA: number;
  angleB: number;
  angleC: number;
  angleD: number;
}

export function computePtolemy(center: Pt, radius: number, rawAngles: [number, number, number, number]): PtolemyResult {
  const sorted = sortPointsCyclicCCW(center, rawAngles);
  const A = pointOnCircle(center, radius, sorted[0]);
  const B = pointOnCircle(center, radius, sorted[1]);
  const C = pointOnCircle(center, radius, sorted[2]);
  const D = pointOnCircle(center, radius, sorted[3]);

  const ab = dist(A, B);
  const bc = dist(B, C);
  const cd = dist(C, D);
  const da = dist(D, A);
  const ac = dist(A, C);
  const bd = dist(B, D);
  const lhs = ac * bd;
  const rhs = ab * cd + da * bc;

  return {
    A,
    B,
    C,
    D,
    ab,
    bc,
    cd,
    da,
    ac,
    bd,
    lhs,
    rhs,
    residual: Math.abs(lhs - rhs),
    angleA: interiorAngle(A, B, D),
    angleB: interiorAngle(B, A, C),
    angleC: interiorAngle(C, B, D),
    angleD: interiorAngle(D, A, C),
  };
}

// ============================================================================
// Moving-Point, Extrema, Locus & Polarization Identity
// ============================================================================

export interface GeneralDrinkHorseResult {
  A: Pt;
  B: Pt;
  BPrime: Pt;
  optimalP: Pt;
  minSum: number;
}

/** Reflects B across line `y = lineY` (horizontal mirror) and intersects AB' with the mirror. */
export function computeGeneralDrinkHorse(A: Pt, B: Pt, line: Line2D): GeneralDrinkHorseResult {
  const BPrime = reflectPointAcrossLine(B, line);
  const lineABPrime = lineThroughPoints(A, BPrime);
  const optimalP = (lineABPrime ? lineIntersection(lineABPrime, line) : null) ?? projectPointOntoLine(A, line);
  return {
    A,
    B,
    BPrime,
    optimalP,
    minSum: dist(A, optimalP) + dist(optimalP, B),
  };
}

export type ApolloniusResult =
  | { kind: 'line'; line: Line2D; midpoint: Pt }
  | { kind: 'circle'; center: Pt; radius: number };

/**
 * Locus of P with |PA| / |PB| = k (k > 0).
 * Strictly guards k = 1 degeneracy → perpendicular bisector of AB.
 */
export function computeApolloniusCircle(A: Pt, B: Pt, k: number): ApolloniusResult {
  const safeK = Math.max(0.05, k);
  if (Math.abs(safeK - 1) < 1e-4) {
    const bis = perpendicularBisector(A, B) ?? { a: 1, b: 0, c: -0.5 * (A.x + B.x) };
    return { kind: 'line', line: bis, midpoint: midpoint(A, B) };
  }
  const k2 = safeK * safeK;
  const denom = 1 - k2;
  const center: Pt = {
    x: (A.x - k2 * B.x) / denom,
    y: (A.y - k2 * B.y) / denom,
  };
  const radius = (safeK * dist(A, B)) / Math.abs(denom);
  return { kind: 'circle', center, radius };
}

/** Rotation-homothety (瓜豆原理): maps active point P around center O by angle alphaRad and scale k. */
export function rotateScalePoint(center: Pt, p: Pt, alphaRad: number, scaleK: number): Pt {
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  const cosA = Math.cos(alphaRad);
  const sinA = Math.sin(alphaRad);
  return {
    x: center.x + scaleK * (dx * cosA - dy * sinA),
    y: center.y + scaleK * (dx * sinA + dy * cosA),
  };
}

export interface PolarizationResult {
  P: Pt;
  A: Pt;
  B: Pt;
  M: Pt;
  dot: number;
  pmLength: number;
  abLength: number;
  rhs: number;
  residual: number;
}

/** Polarization identity: PA · PB = |PM|² - (1/4)|AB|², where M is midpoint of AB. */
export function computePolarization(P: Pt, A: Pt, B: Pt): PolarizationResult {
  const M = midpoint(A, B);
  const pa = vecSub(A, P);
  const pb = vecSub(B, P);
  const dot = vecDot(pa, pb);
  const pmLength = dist(P, M);
  const abLength = dist(A, B);
  const rhs = pmLength * pmLength - 0.25 * abLength * abLength;
  return {
    P,
    A,
    B,
    M,
    dot,
    pmLength,
    abLength,
    rhs,
    residual: Math.abs(dot - rhs),
  };
}

// ============================================================================
// Rigid / Homothety Transforms & Classic Auxiliary-Line Models
// ============================================================================

export type GeoTransformKind = 'translate' | 'rotate' | 'reflect' | 'homothety';

export function transformPoint(
  p: Pt,
  kind: GeoTransformKind,
  progress: number,
  params: {
    dx: number;
    dy: number;
    center: Pt;
    angleRad: number;
    axisAngleRad: number;
    scaleK: number;
  },
): Pt {
  const t = Math.max(0, Math.min(1, progress));
  if (kind === 'translate') {
    return { x: p.x + params.dx * t, y: p.y + params.dy * t };
  }
  if (kind === 'rotate') {
    return rotateScalePoint(params.center, p, params.angleRad * t, 1);
  }
  if (kind === 'homothety') {
    const k = 1 + (params.scaleK - 1) * t;
    return rotateScalePoint(params.center, p, 0, k);
  }
  // Reflection interpolated linearly across line through center at axisAngleRad
  const dir = { x: Math.cos(params.axisAngleRad), y: Math.sin(params.axisAngleRad) };
  const line = lineThroughPoints(params.center, vecAdd(params.center, dir))!;
  const reflected = reflectPointAcrossLine(p, line);
  return lerpPt(p, reflected, t);
}

/**
 * Hand-in-Hand (手拉手) model: two similar/congruent triangles sharing vertex O with common apex angle apexRad.
 * ΔOAB ~ ΔOCD (with scale ratio ratio), guaranteeing ΔOAC ~ ΔOBD and ∠(AC, BD) = apexRad.
 */
export function buildHandInHandModel(
  O: Pt,
  baseAngleRad: number,
  spreadRad: number,
  apexRad: number,
  side1: number,
  side2: number,
  similarityK = 1,
) {
  const A = pointOnCircle(O, side1, baseAngleRad);
  const B = pointOnCircle(O, side1 * similarityK, baseAngleRad + apexRad);
  const C = pointOnCircle(O, side2, baseAngleRad + spreadRad);
  const D = pointOnCircle(O, side2 * similarityK, baseAngleRad + spreadRad + apexRad);
  return {
    O,
    A,
    B,
    C,
    D,
    acLen: dist(A, C),
    bdLen: dist(B, D),
    lenRatio: dist(B, D) / Math.max(EPS, dist(A, C)),
  };
}

/**
 * Half-Angle (半角旋转拼接) model on unit-scaled square ABCD (side = s):
 * E on BC, F on CD such that ∠EAF = 45°. Rotating ΔADF by -90° around A sends D→B and F→G on CB extended,
 * proving ΔAEF ≅ ΔAEG and EF = BE + DF.
 */
export function buildHalfAngleModel(side: number, thetaRad: number) {
  const A = pt(0, side);
  const B = pt(0, 0);
  const C = pt(side, 0);
  const D = pt(side, side);
  // Measure ∠BAE = thetaRad in [5°, 40°]; then ∠DAF = 45° - thetaRad
  const clampedTheta = Math.max((5 * Math.PI) / 180, Math.min((40 * Math.PI) / 180, thetaRad));
  const phi = Math.PI / 4 - clampedTheta;
  const be = side * Math.tan(clampedTheta);
  const df = side * Math.tan(phi);
  const E = pt(be, 0);
  const F = pt(side, side - df);
  // Rotate ΔADF around A by -90° (clockwise sends D(s,s) -> B(0,0))
  const G = rotateScalePoint(A, F, -Math.PI / 2, 1);
  return {
    A,
    B,
    C,
    D,
    E,
    F,
    G,
    be,
    df,
    ef: dist(E, F),
    eg: dist(E, G),
    bePlusDf: be + df,
  };
}

/**
 * Three-Perpendiculars / K-shape (一线三垂直) model along horizontal baseline y = 0.
 * Point P lies on baseline; right triangle leg AP rotated ±90° and scaled by k gives PB,
 * with vertical drops A1, B1 onto y = 0 proving ΔAA1P ~ ΔPB1B.
 */
export function buildKShapeModel(pX: number, aHeight: number, aOffset: number, scaleK = 1) {
  const P = pt(pX, 0);
  const A = pt(pX - aOffset, aHeight);
  const A1 = pt(A.x, 0);
  // Rotate PA by -90° (clockwise) and scale by scaleK to get PB
  const B = rotateScalePoint(P, A, -Math.PI / 2, scaleK);
  const B1 = pt(B.x, 0);
  return {
    P,
    A,
    A1,
    B,
    B1,
    aa1: dist(A, A1),
    a1p: dist(A1, P),
    pb1: dist(P, B1),
    b1b: dist(B1, B),
    ratio1: dist(P, B1) / Math.max(EPS, dist(A, A1)),
    ratio2: dist(B1, B) / Math.max(EPS, dist(A1, P)),
  };
}

// ============================================================================
// Phase 5B Expansions: Excenters, Chord-Perp, HuBuGui, Apollonius Weighted Min,
// Inscribed Arc (定弦定角), Polygon Area Function S(t), Polarization Circle Extrema,
// and Hand-in-Hand Line Intersection Angle
// ============================================================================

export interface ExcircleInfo {
  label: 'I_A' | 'I_B' | 'I_C';
  center: Pt;
  radius: number;
  touchBC: Pt;
  touchCA: Pt;
  touchAB: Pt;
}

export function computeExcenters(A: Pt, B: Pt, C: Pt): ExcircleInfo[] {
  const tri = computeTriangleGeometry(A, B, C);
  if (tri.degenerate) return [];
  const { a, b, c, area, semiperimeter: s } = tri;
  const lBC = lineThroughPoints(B, C)!;
  const lCA = lineThroughPoints(C, A)!;
  const lAB = lineThroughPoints(A, B)!;

  const mk = (label: ExcircleInfo['label'], wa: number, wb: number, wc: number, rDenom: number): ExcircleInfo => {
    const denom = wa + wb + wc;
    const center: Pt = {
      x: (wa * A.x + wb * B.x + wc * C.x) / denom,
      y: (wa * A.y + wb * B.y + wc * C.y) / denom,
    };
    const radius = area / Math.max(EPS, rDenom);
    return {
      label,
      center,
      radius,
      touchBC: projectPointOntoLine(center, lBC),
      touchCA: projectPointOntoLine(center, lCA),
      touchAB: projectPointOntoLine(center, lAB),
    };
  };

  return [
    mk('I_A', -a, b, c, s - a),
    mk('I_B', a, -b, c, s - b),
    mk('I_C', a, b, -c, s - c),
  ];
}

export interface CentroidMedianRatios {
  ag: number;
  gma: number;
  ratioA: number;
  bg: number;
  gmb: number;
  ratioB: number;
  cg: number;
  gmc: number;
  ratioC: number;
}

export function computeCentroidMedianRatios(tri: TriangleGeometry): CentroidMedianRatios {
  const ag = dist(tri.A, tri.centroid);
  const gma = dist(tri.centroid, tri.midpoints[0]);
  const bg = dist(tri.B, tri.centroid);
  const gmb = dist(tri.centroid, tri.midpoints[1]);
  const cg = dist(tri.C, tri.centroid);
  const gmc = dist(tri.centroid, tri.midpoints[2]);
  return {
    ag,
    gma,
    ratioA: ag / Math.max(EPS, gma),
    bg,
    gmb,
    ratioB: bg / Math.max(EPS, gmb),
    cg,
    gmc,
    ratioC: cg / Math.max(EPS, gmc),
  };
}

export interface ChordPerpendicularResult {
  A: Pt;
  B: Pt;
  M: Pt;
  d: number; // |OM|
  am: number; // |AM|
  bm: number; // |BM|
  chordLen: number;
  radius: number;
  pythagoreanResidual: number; // |r² - (d² + am²)|
}

export function computeChordPerpendicular(
  center: Pt,
  radius: number,
  angA: number,
  angB: number,
): ChordPerpendicularResult {
  const A = pointOnCircle(center, radius, angA);
  const B = pointOnCircle(center, radius, angB);
  const M = midpoint(A, B);
  const d = dist(center, M);
  const am = dist(A, M);
  const bm = dist(B, M);
  return {
    A,
    B,
    M,
    d,
    am,
    bm,
    chordLen: dist(A, B),
    radius,
    pythagoreanResidual: Math.abs(radius * radius - (d * d + am * am)),
  };
}

/**
 * HuBuGui (胡不归) weighted shortest path PA + sin(alpha)*PB on horizontal road y = roadY.
 * Constructs auxiliary ray from B descending at angle alpha below road; dropping P -> Q perpendicular
 * to the ray yields |PQ| = |PB| * sin(alpha), so minimum occurs at perpendicular foot of A onto the ray.
 */
export function computeHuBuGui(
  A: Pt,
  B: Pt,
  roadY: number,
  alphaRad: number,
  pX: number,
) {
  const alpha = Math.max((10 * Math.PI) / 180, Math.min((80 * Math.PI) / 180, alphaRad));
  const k = Math.sin(alpha);
  const P = pt(pX, roadY);
  const BOnRoad = pt(B.x, roadY);
  // Auxiliary ray downward-left from B on road at angle alpha below horizontal (direction (-cos α, -sin α))
  const rayDir = pt(-Math.cos(alpha), -Math.sin(alpha));
  const auxLine = lineThroughPoints(BOnRoad, vecAdd(BOnRoad, rayDir))!;
  const Q = projectPointOntoLine(P, auxLine);
  const optQ = projectPointOntoLine(A, auxLine);
  const lineAOpt = lineThroughPoints(A, optQ);
  const roadLine: Line2D = { a: 0, b: 1, c: -roadY };
  const optP = (lineAOpt ? lineIntersection(lineAOpt, roadLine) : null) ?? pt(A.x, roadY);
  const weightedCurrent = dist(P, A) + k * dist(P, BOnRoad);
  const weightedMin = dist(optP, A) + k * dist(optP, BOnRoad);
  return {
    A,
    B: BOnRoad,
    P,
    Q,
    auxLine,
    rayDir,
    optP,
    optQ,
    k,
    alpha,
    pb: dist(P, BOnRoad),
    pq: dist(P, Q),
    weightedCurrent,
    weightedMin,
    identityResidual: Math.abs(dist(P, Q) - k * dist(P, BOnRoad)),
  };
}

/**
 * Rigorous Apollonius Weighted Minimum (阿氏圆加权最值 PA + k·PB):
 * P moves on known circle (O, r), B lies OUTSIDE circle (|OB| > r).
 * Pick inversion point C on ray OB with |OC|·|OB| = r² and k = r / |OB|.
 * Guarantees ΔOPC ~ ΔOBP and k·|PB| = |PC| identically for every P on the circle.
 */
export function computeApolloniusWeightedMin(O: Pt, r: number, A: Pt, B: Pt, thetaP: number) {
  const obVec = vecSub(B, O);
  const obLen = Math.max(r + 0.15, Math.hypot(obVec.x, obVec.y));
  const dir = normalizeVec(obVec);
  const safeB = vecAdd(O, vecScale(dir, obLen));
  const k = r / obLen;
  const ocLen = (r * r) / obLen;
  const C = vecAdd(O, vecScale(dir, ocLen));
  const P = pointOnCircle(O, r, thetaP);
  const pb = dist(P, safeB);
  const pc = dist(P, C);
  const pa = dist(P, A);
  const weightedCurrent = pa + k * pb;
  const weightedMin = dist(A, C);

  // Optimal point P* is segment AC ∩ circle (O, r)
  const lAC = lineThroughPoints(A, C);
  const cands = lAC ? lineCircleIntersections(lAC, { center: O, radius: r }) : [];
  let optP: Pt | null = null;
  let bestVal = Number.POSITIVE_INFINITY;
  for (const cand of cands) {
    const val = dist(cand, A) + dist(cand, C);
    if (val < bestVal) {
      bestVal = val;
      optP = cand;
    }
  }

  return {
    O,
    r,
    A,
    B: safeB,
    C,
    P,
    optP,
    k,
    ocLen,
    obLen,
    pb,
    pc,
    pa,
    weightedCurrent,
    weightedMin,
    similarityResidual: Math.abs(k * pb - pc),
    inversionResidual: Math.abs(ocLen * obLen - r * r),
  };
}

/** Fixed-chord fixed-angle hidden circle (定弦定角 / 隐圆). */
export function computeInscribedArcCircle(A: Pt, B: Pt, thetaRad: number): Circle2D | null {
  const safeTheta = Math.max((15 * Math.PI) / 180, Math.min((165 * Math.PI) / 180, thetaRad));
  const ab = dist(A, B);
  if (ab < EPS) return null;
  const sinT = Math.sin(safeTheta);
  const radius = ab / (2 * sinT);
  const mid = midpoint(A, B);
  const dir = normalizeVec(vecSub(B, A));
  const perpUp = pt(-dir.y, dir.x); // left normal (upper arc side)
  const offset = (ab * 0.5) / Math.tan(safeTheta); // signed: + for acute, 0 for 90°, - for obtuse
  return {
    center: vecAdd(mid, vecScale(perpUp, offset)),
    radius,
  };
}

export type MovingPolygonShape = 'rectangle' | 'trapezoid' | 'triangle';

export interface PolygonMovingAreaSample {
  t: number; // normalized [0, 1] along perimeter walk
  vertices: Pt[];
  P: Pt;
  area: number;
  perimeter: number;
}

/**
 * Evaluates a point P(t) moving uniformly along polygon boundary (excluding base AB)
 * and computes exact area of △ABP as a piecewise function S(t).
 */
export function evaluatePolygonMovingPoint(shape: MovingPolygonShape, rawT: number): PolygonMovingAreaSample {
  const t = Math.max(0, Math.min(1, rawT));
  const vertices: Pt[] =
    shape === 'rectangle'
      ? [pt(-2.0, -1.2), pt(2.0, -1.2), pt(2.0, 1.4), pt(-2.0, 1.4)]
      : shape === 'trapezoid'
        ? [pt(-2.4, -1.2), pt(2.4, -1.2), pt(1.2, 1.5), pt(-1.6, 1.5)]
        : [pt(-2.3, -1.2), pt(2.3, -1.2), pt(0.2, 1.8)];

  const A = vertices[0];
  const B = vertices[1];
  // Build path segments starting at B, traversing remaining vertices back to A
  const pathPts = [...vertices.slice(1), A];
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < pathPts.length - 1; i++) {
    const l = dist(pathPts[i], pathPts[i + 1]);
    segLens.push(l);
    total += l;
  }

  let rem = t * total;
  let P = pathPts[0];
  for (let i = 0; i < segLens.length; i++) {
    if (rem <= segLens[i] || i === segLens.length - 1) {
      const u = segLens[i] > EPS ? Math.max(0, Math.min(1, rem / segLens[i])) : 0;
      P = lerpPt(pathPts[i], pathPts[i + 1], u);
      break;
    }
    rem -= segLens[i];
  }

  const area = 0.5 * Math.abs(vecCross(vecSub(B, A), vecSub(P, A)));
  return { t, vertices, P, area, perimeter: total };
}

export function computePolarizationCircleExtrema(A: Pt, B: Pt, circleCenter: Pt, circleRadius: number) {
  const M = midpoint(A, B);
  const abLen = dist(A, B);
  const quarterAbSq = 0.25 * abLen * abLen;
  const mcLen = dist(M, circleCenter);
  const dir = mcLen > EPS ? normalizeVec(vecSub(circleCenter, M)) : pt(1, 0);
  const pMax = vecAdd(circleCenter, vecScale(dir, circleRadius));
  const pMin = vecAdd(circleCenter, vecScale(dir, -circleRadius));
  const pmMin = Math.max(0, mcLen - circleRadius);
  const pmMax = mcLen + circleRadius;
  return {
    M,
    pMin,
    pMax,
    pmMin,
    pmMax,
    dotMin: pmMin * pmMin - quarterAbSq,
    dotMax: pmMax * pmMax - quarterAbSq,
  };
}

/** Computes exact intersection X of hand-in-hand segments AC & BD and angle matching apexRad. */
export function computeHandInHandLineAngle(model: { A: Pt; B: Pt; C: Pt; D: Pt }, apexRad: number) {
  const lAC = lineThroughPoints(model.A, model.C);
  const lBD = lineThroughPoints(model.B, model.D);
  const X = lAC && lBD ? lineIntersection(lAC, lBD) : null;
  if (!X) return { intersection: null, matchedAngleRad: apexRad, ray1: model.C, ray2: model.D };
  // Check raw angle between directed rays X->C and X->D (or flipped to avoid supplementary mismatch!)
  const angSame = interiorAngle(X, model.C, model.D);
  const angSup = Math.PI - angSame;
  const pickFlip = Math.abs(angSup - apexRad) < Math.abs(angSame - apexRad);
  const ray1 = model.C;
  const ray2 = pickFlip ? vecAdd(X, vecSub(X, model.D)) : model.D;
  return {
    intersection: X,
    matchedAngleRad: pickFlip ? angSup : angSame,
    ray1,
    ray2,
  };
}

