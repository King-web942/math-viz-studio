export type SolidKind = 'cube' | 'cylinder' | 'cone';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PlaneBasis {
  normal: Vec3;
  u: Vec3;
  v: Vec3;
  origin: Vec3;
  offset: number;
}

export interface CrossSectionResult {
  solid: SolidKind;
  plane: PlaneBasis;
  points3D: Vec3[];
  points2D: Array<{ x: number; y: number }>;
  area: number;
  perimeter: number;
  shapeName: string;
  vertexCount: number;
  touchesCapOrBase: boolean;
}

export const CUBE_SIDE = 2.0;
export const CYLINDER_RADIUS = 1.0;
export const CYLINDER_HEIGHT = 2.4;
export const CONE_RADIUS = 1.2;
export const CONE_HEIGHT = 2.6;

const EPS = 1e-6;

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < EPS) return { x: 0, y: 1, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function buildPlaneBasis(azimuthDeg: number, tiltDeg: number, offset: number): PlaneBasis {
  const alpha = (azimuthDeg * Math.PI) / 180;
  const beta = (tiltDeg * Math.PI) / 180;
  const normal = normalize({
    x: Math.sin(beta) * Math.cos(alpha),
    y: Math.cos(beta),
    z: Math.sin(beta) * Math.sin(alpha),
  });
  const ref: Vec3 = Math.abs(normal.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const u = normalize(cross(ref, normal));
  const v = normalize(cross(normal, u));
  const origin = scale(normal, offset);
  return { normal, u, v, origin, offset };
}

function deduplicatePoints(points: Vec3[], tol = 1e-4): Vec3[] {
  const out: Vec3[] = [];
  for (const pt of points) {
    let exists = false;
    for (const prev of out) {
      if (Math.hypot(pt.x - prev.x, pt.y - prev.y, pt.z - prev.z) < tol) {
        exists = true;
        break;
      }
    }
    if (!exists) out.push(pt);
  }
  return out;
}

function orderAndMeasure(
  rawPoints: Vec3[],
  plane: PlaneBasis,
  tol = 1e-4,
): {
  points3D: Vec3[];
  points2D: Array<{ x: number; y: number }>;
  area: number;
  perimeter: number;
} {
  const unique = deduplicatePoints(rawPoints, tol);
  if (unique.length < 3) {
    return {
      points3D: unique,
      points2D: unique.map((p) => {
        const d = sub(p, plane.origin);
        return { x: dot(d, plane.u), y: dot(d, plane.v) };
      }),
      area: 0,
      perimeter: 0,
    };
  }

  const projected = unique.map((p) => {
    const d = sub(p, plane.origin);
    return {
      p3: p,
      x: dot(d, plane.u),
      y: dot(d, plane.v),
    };
  });

  let cx = 0;
  let cy = 0;
  for (const pt of projected) {
    cx += pt.x;
    cy += pt.y;
  }
  cx /= projected.length;
  cy /= projected.length;

  projected.sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));

  let doubleArea = 0;
  let perimeter = 0;
  for (let i = 0; i < projected.length; i++) {
    const a = projected[i];
    const b = projected[(i + 1) % projected.length];
    doubleArea += a.x * b.y - b.x * a.y;
    perimeter += Math.hypot(b.x - a.x, b.y - a.y);
  }

  return {
    points3D: projected.map((item) => item.p3),
    points2D: projected.map((item) => ({ x: item.x, y: item.y })),
    area: Math.abs(doubleArea) * 0.5,
    perimeter,
  };
}

function solveCircleLineAngles(nx: number, nz: number, rhs: number, radius: number): number[] {
  const mag = Math.hypot(nx, nz);
  if (mag < EPS) return [];
  const ratio = rhs / (radius * mag);
  if (Math.abs(ratio) > 1 + 1e-7) return [];
  const clamped = Math.max(-1, Math.min(1, ratio));
  const baseAngle = Math.atan2(nz, nx);
  const delta = Math.acos(clamped);
  if (delta < 1e-6) return [baseAngle];
  return [baseAngle + delta, baseAngle - delta];
}

function classifyCubePolygon(vertexCount: number, area: number, points3D: Vec3[]): string {
  if (area < 1e-4) {
    if (vertexCount === 0) return '无截面';
    if (vertexCount === 1) return '切点';
    return '切边';
  }
  if (vertexCount === 3) return '三角形';
  if (vertexCount === 4) {
    // Check approximate side lengths and right angles
    const lens = points3D.map((p, i) => {
      const n = points3D[(i + 1) % 4];
      return Math.hypot(n.x - p.x, n.y - p.y, n.z - p.z);
    });
    const minL = Math.min(...lens);
    const maxL = Math.max(...lens);
    const v0 = sub(points3D[1], points3D[0]);
    const v1 = sub(points3D[2], points3D[1]);
    const cosAngle = Math.abs(dot(normalize(v0), normalize(v1)));
    const isRight = cosAngle < 0.02;
    const isEqual = maxL - minL < 0.03;
    if (isRight && isEqual) return '正方形';
    if (isRight) return '矩形';
    if (isEqual) return '菱形';
    return '四边形';
  }
  if (vertexCount === 5) return '五边形';
  if (vertexCount === 6) return '六边形';
  return `${vertexCount} 边形`;
}

export function computeCubeCrossSection(plane: PlaneBasis, side = CUBE_SIDE): CrossSectionResult {
  const h = side / 2;
  const verts: Vec3[] = [
    { x: -h, y: -h, z: -h },
    { x: h, y: -h, z: -h },
    { x: h, y: h, z: -h },
    { x: -h, y: h, z: -h },
    { x: -h, y: -h, z: h },
    { x: h, y: -h, z: h },
    { x: h, y: h, z: h },
    { x: -h, y: h, z: h },
  ];

  const edges: Array<[number, number]> = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];

  const hits: Vec3[] = [];
  for (const [ia, ib] of edges) {
    const a = verts[ia];
    const b = verts[ib];
    const da = dot(plane.normal, a) - plane.offset;
    const db = dot(plane.normal, b) - plane.offset;

    if (Math.abs(da) <= EPS && Math.abs(db) <= EPS) {
      hits.push(a, b);
    } else if (Math.abs(da) <= EPS) {
      hits.push(a);
    } else if (Math.abs(db) <= EPS) {
      hits.push(b);
    } else if (da * db < 0) {
      const t = da / (da - db);
      hits.push(add(a, scale(sub(b, a), t)));
    }
  }

  const measured = orderAndMeasure(hits, plane, 1e-4);
  const shapeName = classifyCubePolygon(measured.points3D.length, measured.area, measured.points3D);

  return {
    solid: 'cube',
    plane,
    points3D: measured.points3D,
    points2D: measured.points2D,
    area: measured.area,
    perimeter: measured.perimeter,
    shapeName,
    vertexCount: measured.points3D.length,
    touchesCapOrBase: measured.points3D.some((p) => Math.abs(Math.abs(p.y) - h) < 1e-3),
  };
}

export function computeCylinderCrossSection(
  plane: PlaneBasis,
  radius = CYLINDER_RADIUS,
  height = CYLINDER_HEIGHT,
  samples = 240,
): CrossSectionResult {
  const halfH = height / 2;
  const { normal, offset } = plane;
  const raw: Vec3[] = [];
  let touchesCap = false;

  if (Math.abs(normal.y) < 1e-6) {
    // Vertical plane: intersects cylinder as a rectangle (or line segment if tangent)
    const angles = solveCircleLineAngles(normal.x, normal.z, offset, radius);
    if (angles.length === 2) {
      touchesCap = true;
      for (const a of angles) {
        const x = radius * Math.cos(a);
        const z = radius * Math.sin(a);
        raw.push({ x, y: -halfH, z }, { x, y: halfH, z });
      }
    }
  } else {
    // Add dense samples along the cylindrical shell
    for (let i = 0; i < samples; i++) {
      const phi = (i / samples) * Math.PI * 2;
      const x = radius * Math.cos(phi);
      const z = radius * Math.sin(phi);
      const y = (offset - normal.x * x - normal.z * z) / normal.y;
      if (y >= -halfH - EPS && y <= halfH + EPS) {
        raw.push({ x, y: Math.max(-halfH, Math.min(halfH, y)), z });
      }
    }

    // Add exact cap chord endpoints for sharp transitions on top/bottom disks
    for (const capY of [halfH, -halfH]) {
      const rhs = offset - normal.y * capY;
      const angles = solveCircleLineAngles(normal.x, normal.z, rhs, radius);
      if (angles.length === 2) {
        touchesCap = true;
        for (const a of angles) {
          raw.push({ x: radius * Math.cos(a), y: capY, z: radius * Math.sin(a) });
        }
      }
    }
  }

  const measured = orderAndMeasure(raw, plane, 1e-4);
  let shapeName = '无截面';
  if (measured.area >= 1e-4) {
    if (Math.abs(normal.y) > 0.999) {
      shapeName = '圆';
    } else if (Math.abs(normal.y) < 0.01) {
      shapeName = '矩形';
    } else if (touchesCap) {
      shapeName = '截断椭圆（含底边弦）';
    } else {
      shapeName = '椭圆';
    }
  }

  return {
    solid: 'cylinder',
    plane,
    points3D: measured.points3D,
    points2D: measured.points2D,
    area: measured.area,
    perimeter: measured.perimeter,
    shapeName,
    vertexCount: measured.points3D.length,
    touchesCapOrBase: touchesCap,
  };
}

export function computeConeCrossSection(
  plane: PlaneBasis,
  radius = CONE_RADIUS,
  height = CONE_HEIGHT,
  samples = 320,
): CrossSectionResult {
  const halfH = height / 2;
  const apex: Vec3 = { x: 0, y: halfH, z: 0 };
  const baseY = -halfH;
  const { normal, offset } = plane;
  const raw: Vec3[] = [];
  let touchesBase = false;

  const apexDist = dot(normal, apex) - offset;
  const passesApex = Math.abs(apexDist) < 1e-3;
  if (Math.abs(apexDist) < EPS) {
    raw.push(apex);
  }

  // Intersect each generator segment Apex -> Base(phi) with the plane
  for (let i = 0; i < samples; i++) {
    const phi = (i / samples) * Math.PI * 2;
    const basePt: Vec3 = { x: radius * Math.cos(phi), y: baseY, z: radius * Math.sin(phi) };
    const dir = sub(basePt, apex);
    const denom = dot(normal, dir);
    if (Math.abs(denom) < EPS) continue;
    const t = (offset - dot(normal, apex)) / denom;
    if (t >= -EPS && t <= 1 + EPS) {
      const clampedT = Math.max(0, Math.min(1, t));
      raw.push(add(apex, scale(dir, clampedT)));
    }
  }

  // Exact base disk chord endpoints
  const baseRhs = offset - normal.y * baseY;
  const baseAngles = solveCircleLineAngles(normal.x, normal.z, baseRhs, radius);
  if (baseAngles.length === 2) {
    touchesBase = true;
    for (const a of baseAngles) {
      raw.push({ x: radius * Math.cos(a), y: baseY, z: radius * Math.sin(a) });
    }
    // Also add exact vertex if plane contains apex directly
    if (passesApex) {
      raw.push(apex);
    }
  }

  const measured = orderAndMeasure(raw, plane, 1e-4);
  const sinGamma = radius / Math.hypot(radius, height);
  const absNy = Math.abs(normal.y);

  let shapeName = '无截面';
  if (measured.area >= 1e-4) {
    if (absNy > 0.999) {
      shapeName = '圆';
    } else if (passesApex && touchesBase) {
      shapeName = '三角形（过顶点）';
    } else if (absNy > sinGamma + 0.015) {
      shapeName = touchesBase ? '截断椭圆（含底边弦）' : '椭圆';
    } else if (Math.abs(absNy - sinGamma) <= 0.015) {
      shapeName = '抛物线弧（含底边弦）';
    } else {
      shapeName = '双曲线弧（含底边弦）';
    }
  }

  return {
    solid: 'cone',
    plane,
    points3D: measured.points3D,
    points2D: measured.points2D,
    area: measured.area,
    perimeter: measured.perimeter,
    shapeName,
    vertexCount: measured.points3D.length,
    touchesCapOrBase: touchesBase,
  };
}

export function computeCrossSection(
  solid: SolidKind,
  azimuthDeg: number,
  tiltDeg: number,
  offset: number,
): CrossSectionResult {
  const plane = buildPlaneBasis(azimuthDeg, tiltDeg, offset);
  switch (solid) {
    case 'cube':
      return computeCubeCrossSection(plane);
    case 'cylinder':
      return computeCylinderCrossSection(plane);
    case 'cone':
      return computeConeCrossSection(plane);
  }
}

export function getOffsetRange(solid: SolidKind): [number, number] {
  switch (solid) {
    case 'cube':
      return [-1.8, 1.8];
    case 'cylinder':
      return [-1.7, 1.7];
    case 'cone':
      return [-1.5, 1.5];
  }
}
