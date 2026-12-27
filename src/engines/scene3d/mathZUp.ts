/**
 * Unified Tongji Advanced Mathematics right-handed Z-up 3D helpers.
 * Coordinate mapping: mathToThree(x, y, z) = (y, z, x) (even permutation, det = +1).
 * Viewed from first-octant camera [4.8, 3.6, 4.8]: +Z points straight UP, +X points front-left, +Y points front-right.
 */
import * as THREE from 'three';
import { create3DAxisLabelSprite, create3DPillLabelSprite } from './labelSprite';

export interface Vec3Math {
  x: number;
  y: number;
  z: number;
}

/** Right-handed Z-up mapping: math (x, y, z) -> Three.js (y, z, x). */
export function mathToThree(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(y, z, x);
}

export function vec3ToThree(v: Vec3Math): THREE.Vector3 {
  return new THREE.Vector3(v.y, v.z, v.x);
}

/**
 * Generates horizontal GPU local-clipping planes matching math Z ∈ [zMin, zMax].
 * Works identically for both mathToThree(x,y,z)=(y,z,x) and toThree(x,y,z)=(x,z,-y),
 * since both map math +z directly onto Three.js +y.
 * Requires `renderer.localClippingEnabled = true` (enabled in Scene3D.tsx).
 */
export function createMathZClipPlanes(zMin: number, zMax: number): THREE.Plane[] {
  return [
    new THREE.Plane(new THREE.Vector3(0, -1, 0), zMax),
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -zMin),
  ];
}

/** Inverse mapping: Three.js (X, Y, Z) -> math (Z, X, Y). */
export function threeToMath(v: THREE.Vector3): Vec3Math {
  return { x: v.z, y: v.x, z: v.y };
}

/** Normalizes floating-point noise near zero to exact +0 so "-0.0000" never appears. */
export function normalizeZero(v: number, eps = 1e-9): number {
  if (!Number.isFinite(v)) return v;
  return Math.abs(v) < eps ? 0 : v;
}

/** Formats finite numbers with fixed decimals while eliminating "-0.000" / "-0.0000". */
export function formatCleanFixed(v: number, decimals = 3, eps = 1e-9): string {
  if (!Number.isFinite(v)) return '—';
  const threshold = Math.max(eps, 0.5 * 10 ** -decimals);
  return (Math.abs(v) < threshold ? 0 : v).toFixed(decimals);
}

export interface MathAxesOptions {
  length?: number;
  labelOffset?: number;
  showNegative?: boolean;
  labels?: readonly [string, string, string];
  worldHeight?: number;
}

/**
 * Builds crisp right-handed Z-up axes (red X, green Y, blue Z) with haloed axis sprites.
 * Always use with Scene3D `showAxes={false}` to prevent dual axis overlap.
 */
export function buildMathZUpAxes(isDark: boolean, opts: MathAxesOptions = {}): THREE.Group {
  const group = new THREE.Group();
  group.name = '__math_zup_axes__';
  const len = opts.length ?? 2.45;
  const labelOffset = opts.labelOffset ?? 0.28;
  const labels = opts.labels ?? ['X', 'Y', 'Z'];
  const worldHeight = opts.worldHeight ?? 0.34;
  const origin = mathToThree(0, 0, 0);

  const dirX = mathToThree(1, 0, 0);
  const dirY = mathToThree(0, 1, 0);
  const dirZ = mathToThree(0, 0, 1);

  if (opts.showNegative) {
    addDashedLine3D(group, { x: -len * 0.72, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, isDark ? 0x7f1d1d : 0xfca5a5, 0.1, 0.08);
    addDashedLine3D(group, { x: 0, y: -len * 0.72, z: 0 }, { x: 0, y: 0, z: 0 }, isDark ? 0x064e3b : 0x6ee7b7, 0.1, 0.08);
    addDashedLine3D(group, { x: 0, y: 0, z: -len * 0.72 }, { x: 0, y: 0, z: 0 }, isDark ? 0x1e3a8a : 0x93c5fd, 0.1, 0.08);
  }

  const headLen = Math.min(0.2, len * 0.085);
  const headW = headLen * 0.55;
  const xArrow = new THREE.ArrowHelper(dirX, origin, len, 0xef4444, headLen, headW);
  const yArrow = new THREE.ArrowHelper(dirY, origin, len, 0x10b981, headLen, headW);
  const zArrow = new THREE.ArrowHelper(dirZ, origin, len, 0x3b82f6, headLen, headW);
  xArrow.renderOrder = 6;
  yArrow.renderOrder = 6;
  zArrow.renderOrder = 6;
  group.add(xArrow, yArrow, zArrow);

  const halo = isDark ? 'rgba(11,18,32,0.92)' : 'rgba(244,247,251,0.92)';
  const lx = create3DAxisLabelSprite(labels[0], {
    color: isDark ? '#fca5a5' : '#dc2626',
    haloColor: halo,
    worldHeight,
  });
  lx.position.copy(mathToThree(len + labelOffset, 0, 0));

  const ly = create3DAxisLabelSprite(labels[1], {
    color: isDark ? '#6ee7b7' : '#059669',
    haloColor: halo,
    worldHeight,
  });
  ly.position.copy(mathToThree(0, len + labelOffset, 0));

  const lz = create3DAxisLabelSprite(labels[2], {
    color: isDark ? '#93c5fd' : '#2563eb',
    haloColor: halo,
    worldHeight,
  });
  lz.position.copy(mathToThree(0, 0, len + labelOffset));

  group.add(lx, ly, lz);
  return group;
}

export function addSafeArrow3D(
  group: THREE.Group,
  originMath: Vec3Math,
  dirMath: Vec3Math,
  length: number,
  color: number,
  opts: { dotRadius?: number; headRatio?: number; renderOrder?: number } = {},
): THREE.Object3D {
  const oT = vec3ToThree(originMath);
  const dT = vec3ToThree(dirMath);
  const dLen = dT.length();
  const renderOrder = opts.renderOrder ?? 15;

  if (!Number.isFinite(dLen) || dLen <= 1e-5 || !Number.isFinite(length) || length <= 1e-4) {
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(opts.dotRadius ?? 0.045, 12, 12),
      new THREE.MeshBasicMaterial({ color, depthTest: true }),
    );
    dot.position.copy(oT);
    dot.renderOrder = renderOrder;
    group.add(dot);
    return dot;
  }

  dT.divideScalar(dLen);
  const headLen = Math.min(0.22, length * (opts.headRatio ?? 0.28));
  const headW = headLen * 0.56;
  const arrow = new THREE.ArrowHelper(dT, oT, length, color, headLen, headW);
  arrow.renderOrder = renderOrder;
  group.add(arrow);
  return arrow;
}

export function addDashedLine3D(
  group: THREE.Group,
  fromMath: Vec3Math,
  toMath: Vec3Math,
  color: number,
  dashSize = 0.09,
  gapSize = 0.06,
  opacity = 0.85,
  renderOrder = 12,
  depthTest = true,
): THREE.Line {
  const pts = [vec3ToThree(fromMath), vec3ToThree(toMath)];
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineDashedMaterial({
    color,
    dashSize,
    gapSize,
    transparent: opacity < 1,
    opacity,
    depthWrite: false,
    depthTest,
  });
  const line = new THREE.Line(geo, mat);
  line.computeLineDistances();
  line.renderOrder = renderOrder;
  group.add(line);
  return line;
}

export function addTubePolyline3D(
  group: THREE.Group,
  ptsMath: readonly Vec3Math[],
  color: number,
  radius = 0.025,
  renderOrder = 14,
  opacity = 1,
  depthTest = true,
): THREE.Object3D | null {
  const clean: THREE.Vector3[] = [];
  for (const p of ptsMath) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) continue;
    const t = vec3ToThree(p);
    if (clean.length === 0 || clean[clean.length - 1].distanceToSquared(t) > 1e-8) {
      clean.push(t);
    }
  }
  if (clean.length < 2) return null;

  if (radius <= 0.008) {
    const geo = new THREE.BufferGeometry().setFromPoints(clean);
    const mat = new THREE.LineBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      depthTest,
    });
    const line = new THREE.Line(geo, mat);
    line.renderOrder = renderOrder;
    group.add(line);
    return line;
  }

  try {
    const curve = new THREE.CatmullRomCurve3(clean, false, 'centripetal');
    const segs = Math.min(240, Math.max(12, clean.length * 2));
    const geo = new THREE.TubeGeometry(curve, segs, radius, 8, false);
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.35,
      metalness: 0.08,
      transparent: opacity < 1,
      opacity,
      depthTest,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = renderOrder;
    group.add(mesh);
    return mesh;
  } catch {
    const geo = new THREE.BufferGeometry().setFromPoints(clean);
    const mat = new THREE.LineBasicMaterial({ color, depthTest });
    const line = new THREE.Line(geo, mat);
    line.renderOrder = renderOrder;
    group.add(line);
    return line;
  }
}

export interface AngleArc3DOptions {
  label?: string;
  compactLabel?: boolean;
  isDark?: boolean;
  fillOpacity?: number;
  labelOffsetScale?: number;
  labelWorldHeight?: number;
  labelPosMath?: Vec3Math;
  showLeader?: boolean;
  depthTest?: boolean;
  sectorRenderOrder?: number;
  arcRenderOrder?: number;
  arcLineRadius?: number;
  textColor?: string;
  bgColor?: string;
  borderColor?: string;
  segments?: number;
}

/**
 * Draws a closed translucent 3D angle sector + crisp outer arc + optional pill label sprite.
 * Safely skips degenerate / parallel vectors without producing NaN.
 */
export function addAngleArc3D(
  group: THREE.Group,
  centerMath: Vec3Math,
  uMath: Vec3Math,
  vMath: Vec3Math,
  radius: number,
  color: number,
  opts: AngleArc3DOptions = {},
): boolean {
  const cT = vec3ToThree(centerMath);
  const uT = vec3ToThree(uMath);
  const vT = vec3ToThree(vMath);
  if (uT.lengthSq() < 1e-8 || vT.lengthSq() < 1e-8 || radius <= 1e-4) return false;
  uT.normalize();
  vT.normalize();

  const dot = Math.max(-1, Math.min(1, uT.dot(vT)));
  const angle = Math.acos(dot);
  if (!Number.isFinite(angle) || angle < 0.015) return false;

  // Orthonormal in-plane basis (e1 = u, e2 perp u toward v)
  let e2 = vT.clone().addScaledVector(uT, -dot);
  if (e2.lengthSq() < 1e-8) {
    // Nearly anti-parallel (π): pick arbitrary orthogonal axis
    const fallback = Math.abs(uT.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    e2 = new THREE.Vector3().crossVectors(uT, fallback);
  }
  e2.normalize();

  const segs = opts.segments ?? 24;
  const arcPts: THREE.Vector3[] = [];
  const fanVerts: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = (angle * i) / segs;
    const p = cT
      .clone()
      .addScaledVector(uT, Math.cos(t) * radius)
      .addScaledVector(e2, Math.sin(t) * radius);
    arcPts.push(p);
    if (i > 0) {
      const prev = arcPts[i - 1];
      fanVerts.push(cT.x, cT.y, cT.z, prev.x, prev.y, prev.z, p.x, p.y, p.z);
    }
  }

  const depthTest = opts.depthTest ?? true;
  const fanGeo = new THREE.BufferGeometry();
  fanGeo.setAttribute('position', new THREE.Float32BufferAttribute(fanVerts, 3));
  fanGeo.computeVertexNormals();
  const fanMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: opts.fillOpacity ?? 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
    depthTest,
  });
  const fanMesh = new THREE.Mesh(fanGeo, fanMat);
  fanMesh.renderOrder = opts.sectorRenderOrder ?? 12;
  group.add(fanMesh);

  if (opts.arcLineRadius && opts.arcLineRadius > 0.008) {
    const curve = new THREE.CatmullRomCurve3(arcPts, false, 'centripetal');
    const tubeGeo = new THREE.TubeGeometry(curve, Math.max(16, segs), opts.arcLineRadius, 8, false);
    const tubeMat = new THREE.MeshBasicMaterial({
      color,
      depthTest,
      depthWrite: false,
    });
    const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
    tubeMesh.renderOrder = opts.arcRenderOrder ?? 14;
    group.add(tubeMesh);
  } else {
    const arcGeo = new THREE.BufferGeometry().setFromPoints(arcPts);
    const arcMat = new THREE.LineBasicMaterial({
      color,
      depthTest,
    });
    const arcLine = new THREE.Line(arcGeo, arcMat);
    arcLine.renderOrder = opts.arcRenderOrder ?? 14;
    group.add(arcLine);
  }

  if (opts.label) {
    const midT = angle * 0.5;
    const arcMidT = cT
      .clone()
      .addScaledVector(uT, Math.cos(midT) * radius)
      .addScaledVector(e2, Math.sin(midT) * radius);
    const dist = radius * (opts.labelOffsetScale ?? 1.48);
    const lPos = opts.labelPosMath
      ? vec3ToThree(opts.labelPosMath)
      : cT
          .clone()
          .addScaledVector(uT, Math.cos(midT) * dist)
          .addScaledVector(e2, Math.sin(midT) * dist);
    if (opts.showLeader) {
      addDashedLine3D(
        group,
        threeToMath(arcMidT),
        threeToMath(lPos),
        color,
        0.055,
        0.04,
        0.85,
        Math.max(16, opts.arcRenderOrder ?? 14),
        false,
      );
    }
    const hexStr = `#${color.toString(16).padStart(6, '0')}`;
    const sprite = create3DPillLabelSprite(opts.label, {
      compact: opts.compactLabel,
      worldHeight: opts.labelWorldHeight ?? (opts.compactLabel ? 0.22 : 0.3),
      textColor: opts.textColor ?? (opts.isDark ? '#f8fafc' : hexStr),
      bgColor: opts.bgColor ?? (opts.isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.94)'),
      borderColor: opts.borderColor ?? hexStr,
      renderOrder: 999,
    });
    sprite.position.copy(lPos);
    group.add(sprite);
  }
  return true;
}

/**
 * Draws a crisp 3D right-angle square marker at `vertexMath` along unit directions uMath and vMath.
 */
export function addRightAngleMarker3D(
  group: THREE.Group,
  vertexMath: Vec3Math,
  uMath: Vec3Math,
  vMath: Vec3Math,
  size = 0.2,
  color = 0x64748b,
  depthTest = true,
  fillOpacity = 0,
): void {
  const oT = vec3ToThree(vertexMath);
  const uT = vec3ToThree(uMath);
  const vT = vec3ToThree(vMath);
  if (uT.lengthSq() < 1e-8 || vT.lengthSq() < 1e-8) return;
  uT.normalize();
  vT.normalize();
  const p1 = oT.clone().addScaledVector(uT, size);
  const p2 = p1.clone().addScaledVector(vT, size);
  const p3 = oT.clone().addScaledVector(vT, size);
  if (fillOpacity > 0) {
    const fGeo = new THREE.BufferGeometry().setFromPoints([oT, p1, p2, oT, p2, p3]);
    fGeo.computeVertexNormals();
    const fMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: fillOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest,
    });
    const fMesh = new THREE.Mesh(fGeo, fMat);
    fMesh.renderOrder = depthTest ? 15 : 22;
    group.add(fMesh);
  }
  const geo = new THREE.BufferGeometry().setFromPoints([p1, p2, p3]);
  const mat = new THREE.LineBasicMaterial({ color, depthWrite: false, depthTest });
  const line = new THREE.Line(geo, mat);
  line.renderOrder = depthTest ? 16 : 23;
  group.add(line);
}

/** Adds a crisp sphere marker in math Z-up coordinates. */
export function addMathPoint3D(
  group: THREE.Group,
  pMath: Vec3Math,
  color: number,
  radius = 0.07,
  renderOrder = 18,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 18, 18),
    new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.1 }),
  );
  mesh.position.copy(vec3ToThree(pMath));
  mesh.renderOrder = renderOrder;
  group.add(mesh);
  return mesh;
}
