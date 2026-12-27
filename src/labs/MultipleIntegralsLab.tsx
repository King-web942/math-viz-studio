import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { AutoParamSliders, FormulaInput, useAutoParams } from '../components/FormulaInput';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { useInteractiveQuality } from '../hooks/useQualityThrottle';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import type { Viewport2D } from '../engines/canvas2d/coordinate';
import { MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import { drawWorldAngleArc } from '../engines/canvas2d/geometryDraw';
import { Scene3D, type Scene3DContext } from '../engines/scene3d/Scene3D';
import { disposeObject3D } from '../engines/scene3d/dispose';
import { create3DPillLabelSprite } from '../engines/scene3d/labelSprite';
import {
  addAngleArc3D,
  addDashedLine3D,
  addTubePolyline3D,
  buildMathZUpAxes,
  formatCleanFixed,
  mathToThree,
  vec3ToThree,
} from '../engines/scene3d/mathZUp';
import { degToRad, formatDegAndRadLatex, formatDegBadgeLabel } from '../math/angleFormat';
import { parseExpression } from '../math/expression';
import {
  DOUBLE_REGIONS,
  TRIPLE_SOLIDS,
  integrateDoublePolar,
  integrateDoubleX,
  integrateDoubleY,
  verifyTripleBySliceZ,
  type DoubleRegionId,
  type TripleMethod,
  type TripleSolidId,
} from '../math/multipleIntegrals';

type MainTab = 'double' | 'triple';
type DoubleOrder = 'xy' | 'yx';
type DoubleMode = 'xy' | 'yx' | 'polar';

const DOUBLE_2D_VP: Viewport2D = { centerX: 1.0, centerY: 0.7, scaleX: 105, scaleY: 105 };
const DEFAULT_CAM: [number, number, number] = [6.0, 5.9, 6.4];

function clampZ(evalF: (x: number, y: number) => number, x: number, y: number): number {
  const raw = evalF(x, y);
  return Number.isFinite(raw) ? Math.max(-2.2, Math.min(2.6, raw)) : 0;
}

/**
 * Builds a single merged BufferGeometry of straight 6-sided cylindrical segments
 * between consecutive math-space points (ZERO Catmull-Rom spline overshoot,
 * 100% flush with straight polygon edges and vertical walls).
 */
function addPiecewiseLinearTube3D(
  group: THREE.Group,
  ptsMath: ReadonlyArray<{ x: number; y: number; z: number }>,
  color: number,
  radius: number,
  renderOrder: number,
  opacity = 1,
): void {
  if (ptsMath.length < 2) return;
  const radialSegs = 6;
  const positions: number[] = [];
  const indices: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const altUp = new THREE.Vector3(1, 0, 0);
  const dir = new THREE.Vector3();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  let vOffset = 0;

  for (let i = 0; i < ptsMath.length - 1; i++) {
    p0.copy(mathToThree(ptsMath[i].x, ptsMath[i].y, ptsMath[i].z));
    p1.copy(mathToThree(ptsMath[i + 1].x, ptsMath[i + 1].y, ptsMath[i + 1].z));
    dir.subVectors(p1, p0);
    if (dir.lengthSq() < 1e-10) continue;
    dir.normalize();
    u.crossVectors(dir, Math.abs(dir.y) < 0.9 ? up : altUp).normalize();
    v.crossVectors(dir, u).normalize();

    for (let s = 0; s < radialSegs; s++) {
      const ang = (Math.PI * 2 * s) / radialSegs;
      const ca = Math.cos(ang) * radius;
      const sa = Math.sin(ang) * radius;
      const ox = u.x * ca + v.x * sa;
      const oy = u.y * ca + v.y * sa;
      const oz = u.z * ca + v.z * sa;
      positions.push(p0.x + ox, p0.y + oy, p0.z + oz, p1.x + ox, p1.y + oy, p1.z + oz);
    }
    for (let s = 0; s < radialSegs; s++) {
      const ns = (s + 1) % radialSegs;
      const a = vOffset + s * 2;
      const b = a + 1;
      const c = vOffset + ns * 2;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
    vOffset += radialSegs * 2;
  }

  if (indices.length === 0) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.35,
    metalness: 0.08,
    transparent: opacity < 1,
    opacity,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = renderOrder;
  group.add(mesh);
}

function buildTopSurfaceMesh(
  region: (typeof DOUBLE_REGIONS)[number],
  evalF: (x: number, y: number) => number,
  segs: number,
  isDark: boolean,
): THREE.Mesh | null {
  const pos: number[] = [];
  const idx: number[] = [];

  const appendGrid = (
    nu: number,
    nv: number,
    sampleXY: (u: number, v: number) => { x: number; y: number },
  ) => {
    const base = pos.length / 3;
    const stride = nv + 1;
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      for (let j = 0; j <= nv; j++) {
        const v = j / nv;
        const { x, y } = sampleXY(u, v);
        const t = mathToThree(x, y, clampZ(evalF, x, y));
        pos.push(t.x, t.y, t.z);
      }
    }
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const a = base + i * stride + j;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        idx.push(a, b, d, a, d, c);
      }
    }
  };

  if (region.id === 'triangle') {
    const half = Math.max(10, Math.round(segs * 0.65));
    appendGrid(half, half, (u, v) => {
      const x = u;
      return { x, y: v * x };
    });
    appendGrid(half, half, (u, v) => {
      const x = 1 + u;
      return { x, y: v * (2 - x) };
    });
  } else if (region.id === 'parabola_line') {
    const n = Math.max(16, segs);
    appendGrid(n, n, (u, v) => {
      const x = u;
      const yLo = x * x;
      return { x, y: yLo + v * (x - yLo) };
    });
  } else if (region.id === 'annulus_q1') {
    const nt = Math.max(24, segs * 2);
    const nr = Math.max(8, Math.round(segs * 0.5));
    appendGrid(nt, nr, (u, v) => {
      const th = (Math.PI / 2) * u;
      const r = 1 + v;
      return { x: r * Math.cos(th), y: r * Math.sin(th) };
    });
  } else {
    // offset_circle: (x-1)^2 + y^2 <= 1
    const nt = Math.max(36, segs * 2);
    const nr = Math.max(10, Math.round(segs * 0.5));
    appendGrid(nt, nr, (u, v) => {
      const th = Math.PI * 2 * u;
      const r = v;
      return { x: 1 + r * Math.cos(th), y: r * Math.sin(th) };
    });
  }

  if (idx.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color: isDark ? 0x38bdf8 : 0x2563eb,
    roughness: 0.45,
    transparent: true,
    opacity: isDark ? 0.42 : 0.34,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 3;
  return mesh;
}

function buildCurvedSolidMesh(
  region: (typeof DOUBLE_REGIONS)[number],
  evalF: (x: number, y: number) => number,
  segs: number,
  isDark: boolean,
): THREE.Group {
  const g = new THREE.Group();

  // 1. Exact boundary-aligned curved top surface z = f(x, y)
  const topMesh = buildTopSurfaceMesh(region, evalF, segs, isDark);
  if (topMesh) g.add(topMesh);

  // 2. Unified strictly-closed boundaryLoop shared across base outline, vertical walls & top rim
  const wallMat = new THREE.MeshStandardMaterial({
    color: isDark ? 0x38bdf8 : 0x2563eb,
    roughness: 0.48,
    transparent: true,
    opacity: isDark ? 0.28 : 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  for (const rawPoly of region.boundaryPolylines()) {
    if (rawPoly.length < 2) continue;
    const boundaryLoop = rawPoly.slice();
    const first = boundaryLoop[0];
    const last = boundaryLoop[boundaryLoop.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) > 1e-9) {
      boundaryLoop.push({ x: first.x, y: first.y });
    }

    const basePts = boundaryLoop.map((p) => ({ x: p.x, y: p.y, z: 0 }));
    const topPts = boundaryLoop.map((p) => ({ x: p.x, y: p.y, z: clampZ(evalF, p.x, p.y) }));

    // Razor-straight piecewise linear tubes (ZERO Catmull-Rom spline overshoot)
    addPiecewiseLinearTube3D(g, basePts, 0x10b981, 0.022, 12);
    addPiecewiseLinearTube3D(g, topPts, isDark ? 0x7dd3fc : 0x1d4ed8, 0.022, 11);

    // Complete closed vertical side walls traversing EVERY segment (p_i, p_{i+1})
    const wallVerts: number[] = [];
    for (let i = 0; i < boundaryLoop.length - 1; i++) {
      const p0 = boundaryLoop[i];
      const p1 = boundaryLoop[i + 1];
      const b0 = mathToThree(p0.x, p0.y, 0);
      const b1 = mathToThree(p1.x, p1.y, 0);
      const u0 = mathToThree(p0.x, p0.y, topPts[i].z);
      const u1 = mathToThree(p1.x, p1.y, topPts[i + 1].z);
      wallVerts.push(
        b0.x, b0.y, b0.z, b1.x, b1.y, b1.z, u1.x, u1.y, u1.z,
        b0.x, b0.y, b0.z, u1.x, u1.y, u1.z, u0.x, u0.y, u0.z,
      );
    }
    if (wallVerts.length >= 9) {
      const wGeo = new THREE.BufferGeometry();
      wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallVerts, 3));
      wGeo.computeVertexNormals();
      const wMesh = new THREE.Mesh(wGeo, wallMat.clone());
      wMesh.renderOrder = 2;
      g.add(wMesh);
    }
  }
  wallMat.dispose();

  // 3. Subtle vertical corner ribs linking z = 0 corners directly to the curved top
  const ribColor = isDark ? 0x93c5fd : 0x3b82f6;
  for (const c of region.cornerPoints) {
    addPiecewiseLinearTube3D(
      g,
      [
        { x: c.x, y: c.y, z: 0 },
        { x: c.x, y: c.y, z: clampZ(evalF, c.x, c.y) },
      ],
      ribColor,
      0.013,
      11,
      0.72,
    );
  }
  return g;
}

function buildPolarSectorPrismMesh(
  region: (typeof DOUBLE_REGIONS)[number],
  sliceFrac: number,
  polarMorph: number,
  evalF: (x: number, y: number) => number,
  isDark: boolean,
): THREE.Group {
  const g = new THREE.Group();
  const [t0, t1] = region.thetaRange;
  const thMid = t0 + (t1 - t0) * sliceFrac;
  const dTh = Math.max(0.08, (t1 - t0) * 0.14) * polarMorph;
  const b = region.rBoundsAtTheta(thMid);
  if (!b) return g;

  const [rLo, rHi] = b;
  const rA = rLo + (rHi - rLo) * 0.35;
  const rB = rLo + (rHi - rLo) * 0.72;
  const thA = thMid - dTh;
  const thB = thMid + dTh;
  const nt = 12;
  const nr = 6;

  const verts: number[] = [];
  const pushQuad = (a: THREE.Vector3, bPt: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
    verts.push(
      a.x, a.y, a.z, bPt.x, bPt.y, bPt.z, c.x, c.y, c.z,
      a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z,
    );
  };
  const pt3 = (r: number, th: number, top: boolean) => {
    const x = r * Math.cos(th);
    const y = r * Math.sin(th);
    return mathToThree(x, y, top ? clampZ(evalF, x, y) : 0);
  };

  // Top & floor curved patches
  for (let i = 0; i < nr; i++) {
    const ra = rA + ((rB - rA) * i) / nr;
    const rb = rA + ((rB - rA) * (i + 1)) / nr;
    for (let j = 0; j < nt; j++) {
      const ta = thA + ((thB - thA) * j) / nt;
      const tb = thA + ((thB - thA) * (j + 1)) / nt;
      pushQuad(pt3(ra, ta, true), pt3(rb, ta, true), pt3(rb, tb, true), pt3(ra, tb, true));
      pushQuad(pt3(ra, ta, false), pt3(ra, tb, false), pt3(rb, tb, false), pt3(rb, ta, false));
    }
  }
  // Inner & outer curved arcs (r = rA, rB)
  for (let j = 0; j < nt; j++) {
    const ta = thA + ((thB - thA) * j) / nt;
    const tb = thA + ((thB - thA) * (j + 1)) / nt;
    pushQuad(pt3(rA, ta, false), pt3(rA, tb, false), pt3(rA, tb, true), pt3(rA, ta, true));
    pushQuad(pt3(rB, ta, false), pt3(rB, tb, false), pt3(rB, tb, true), pt3(rB, ta, true));
  }
  // Two radial vertical sides (θ = thA, thB)
  for (let i = 0; i < nr; i++) {
    const ra = rA + ((rB - rA) * i) / nr;
    const rb = rA + ((rB - rA) * (i + 1)) / nr;
    pushQuad(pt3(ra, thA, false), pt3(rb, thA, false), pt3(rb, thA, true), pt3(ra, thA, true));
    pushQuad(pt3(ra, thB, false), pt3(rb, thB, false), pt3(rb, thB, true), pt3(ra, thB, true));
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  mesh.renderOrder = 10;
  g.add(mesh);

  // Crisp top & base border loops (bold deep orange on z = 0 base footprint)
  for (const isTop of [false, true]) {
    const loop: Array<{ x: number; y: number; z: number }> = [];
    for (let j = 0; j <= nt; j++) {
      const th = thA + ((thB - thA) * j) / nt;
      const x = rB * Math.cos(th);
      const y = rB * Math.sin(th);
      loop.push({ x, y, z: isTop ? clampZ(evalF, x, y) : 0 });
    }
    for (let j = nt; j >= 0; j--) {
      const th = thA + ((thB - thA) * j) / nt;
      const x = rA * Math.cos(th);
      const y = rA * Math.sin(th);
      loop.push({ x, y, z: isTop ? clampZ(evalF, x, y) : 0 });
    }
    loop.push(loop[0]);
    if (isTop) {
      addTubePolyline3D(g, loop, 0xd97706, 0.022, 14);
    } else {
      addTubePolyline3D(g, loop, 0xc2410c, 0.028, 19, 1, false);
    }
  }
  // 4 vertical projection corner ribs (crisp dashed edges showing column projection to z = 0)
  for (const [r, th] of [[rA, thA], [rB, thA], [rA, thB], [rB, thB]] as const) {
    const x = r * Math.cos(th);
    const y = r * Math.sin(th);
    addDashedLine3D(g, { x, y, z: 0 }, { x, y, z: clampZ(evalF, x, y) }, 0xb45309, 0.06, 0.04, 0.9, 18, false);
  }

  // Bold solid orange radial ray on z = 0 from origin to inner arc + dashed extension
  addTubePolyline3D(g, [{ x: 0, y: 0, z: 0 }, { x: rA * Math.cos(thMid), y: rA * Math.sin(thMid), z: 0 }], 0xea580c, 0.024, 19, 1, false);
  addDashedLine3D(g, { x: rA * Math.cos(thMid), y: rA * Math.sin(thMid), z: 0 }, { x: rHi * Math.cos(thMid), y: rHi * Math.sin(thMid), z: 0 }, 0xea580c, 0.07, 0.045, 0.92, 18, false);
  if (Math.abs(thMid) > 0.04) {
    const labelPosMath = {
      x: Math.max(1.35, rHi * 0.72),
      y: thMid >= 0 ? -0.45 : 0.45,
      z: 0.02,
    };
    addAngleArc3D(
      g,
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: Math.cos(thMid), y: Math.sin(thMid), z: 0 },
      Math.max(0.45, Math.min(0.75, rA * 0.85)),
      0xea580c,
      {
        label: `θ = ${formatDegBadgeLabel(thMid)}`,
        compactLabel: true,
        labelWorldHeight: 0.21,
        labelPosMath,
        showLeader: true,
        depthTest: false,
        sectorRenderOrder: 18,
        arcRenderOrder: 20,
        arcLineRadius: 0.018,
        isDark,
        fillOpacity: 0.42,
      },
    );
  }
  return g;
}

function buildSphericalWedgeMesh(
  rho: number,
  phi: number,
  theta: number,
  dRho: number,
  dPhi: number,
  dTheta: number,
): THREE.Group {
  const g = new THREE.Group();
  const r0 = Math.max(0.15, rho - dRho);
  const r1 = rho + dRho;
  const p0 = Math.max(0.06, phi - dPhi);
  const p1 = Math.min(Math.PI - 0.06, phi + dPhi);
  const t0 = theta - dTheta;
  const t1 = theta + dTheta;
  const seg = 8;

  const sph = (r: number, p: number, t: number) => ({
    x: r * Math.sin(p) * Math.cos(t),
    y: r * Math.sin(p) * Math.sin(t),
    z: r * Math.cos(p),
  });
  const verts: number[] = [];
  const pushQuad = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, c: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }) => {
    const ta = vec3ToThree(a);
    const tb = vec3ToThree(b);
    const tc = vec3ToThree(c);
    const td = vec3ToThree(d);
    verts.push(ta.x, ta.y, ta.z, tb.x, tb.y, tb.z, tc.x, tc.y, tc.z, ta.x, ta.y, ta.z, tc.x, tc.y, tc.z, td.x, td.y, td.z);
  };

  for (let i = 0; i < seg; i++) {
    const u0 = i / seg;
    const u1 = (i + 1) / seg;
    for (let j = 0; j < seg; j++) {
      const v0 = j / seg;
      const v1 = (j + 1) / seg;
      const pa = p0 + (p1 - p0) * u0;
      const pb = p0 + (p1 - p0) * u1;
      const ta = t0 + (t1 - t0) * v0;
      const tb = t0 + (t1 - t0) * v1;
      const ra = r0 + (r1 - r0) * u0;
      const rb = r0 + (r1 - r0) * u1;
      // Inner & outer spherical faces (r = r0, r1)
      pushQuad(sph(r0, pa, ta), sph(r0, pa, tb), sph(r0, pb, tb), sph(r0, pb, ta));
      pushQuad(sph(r1, pa, ta), sph(r1, pb, ta), sph(r1, pb, tb), sph(r1, pa, tb));
      // Upper & lower conical faces (phi = p0, p1)
      pushQuad(sph(ra, p0, ta), sph(rb, p0, ta), sph(rb, p0, tb), sph(ra, p0, tb));
      pushQuad(sph(ra, p1, ta), sph(ra, p1, tb), sph(rb, p1, tb), sph(rb, p1, ta));
      // Two meridional planar faces (theta = t0, t1)
      const q0 = p0 + (p1 - p0) * v0;
      const q1 = p0 + (p1 - p0) * v1;
      pushQuad(sph(ra, q0, t0), sph(ra, q1, t0), sph(rb, q1, t0), sph(rb, q0, t0));
      pushQuad(sph(ra, q0, t1), sph(rb, q0, t1), sph(rb, q1, t1), sph(ra, q1, t1));
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: 0xe11d48,
      emissive: 0x881337,
      emissiveIntensity: 0.25,
      roughness: 0.35,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  mesh.renderOrder = 11;
  g.add(mesh);

  // 12 crisp curved edges outlining the spherical differential wedge
  const sampleEdge = (fn: (s: number) => { x: number; y: number; z: number }) =>
    Array.from({ length: seg + 1 }, (_, i) => fn(i / seg));
  for (const r of [r0, r1]) {
    for (const p of [p0, p1]) addTubePolyline3D(g, sampleEdge((s) => sph(r, p, t0 + (t1 - t0) * s)), 0xbe123c, 0.016, 15);
    for (const t of [t0, t1]) addTubePolyline3D(g, sampleEdge((s) => sph(r, p0 + (p1 - p0) * s, t)), 0xbe123c, 0.016, 15);
  }
  for (const p of [p0, p1]) {
    for (const t of [t0, t1]) addTubePolyline3D(g, [sph(r0, p, t), sph(r1, p, t)], 0xbe123c, 0.016, 15);
  }
  return g;
}

function buildSliceWallMesh(
  region: (typeof DOUBLE_REGIONS)[number],
  order: DoubleOrder,
  slicePos: number,
  evalF: (x: number, y: number) => number,
): THREE.Group {
  const g = new THREE.Group();
  const segs = 28;
  const intervals = order === 'xy' ? region.ySlicesAtX(slicePos) : region.xSlicesAtY(slicePos);
  for (const [lo, hi] of intervals) {
    const verts: number[] = [];
    const topPts: Array<{ x: number; y: number; z: number }> = [];
    for (let i = 0; i < segs; i++) {
      const t0 = lo + ((hi - lo) * i) / segs;
      const t1 = lo + ((hi - lo) * (i + 1)) / segs;
      const p0 = order === 'xy' ? { x: slicePos, y: t0 } : { x: t0, y: slicePos };
      const p1 = order === 'xy' ? { x: slicePos, y: t1 } : { x: t1, y: slicePos };
      const z0 = Math.max(-2.2, Math.min(2.6, Number.isFinite(evalF(p0.x, p0.y)) ? evalF(p0.x, p0.y) : 0));
      const z1 = Math.max(-2.2, Math.min(2.6, Number.isFinite(evalF(p1.x, p1.y)) ? evalF(p1.x, p1.y) : 0));
      if (i === 0) topPts.push({ ...p0, z: z0 });
      topPts.push({ ...p1, z: z1 });
      const b0 = mathToThree(p0.x, p0.y, 0);
      const b1 = mathToThree(p1.x, p1.y, 0);
      const u0 = mathToThree(p0.x, p0.y, z0);
      const u1 = mathToThree(p1.x, p1.y, z1);
      verts.push(b0.x, b0.y, b0.z, b1.x, b1.y, b1.z, u1.x, u1.y, u1.z, b0.x, b0.y, b0.z, u1.x, u1.y, u1.z, u0.x, u0.y, u0.z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xe11d48,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 10;
    g.add(m);
    addTubePolyline3D(g, topPts, 0xe11d48, 0.028, 16);
  }
  return g;
}

function buildTripleSolidShell(solidId: TripleSolidId, cutaway: boolean, isDark: boolean): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: isDark ? 0x38bdf8 : 0x2563eb,
    roughness: 0.4,
    transparent: true,
    opacity: cutaway ? 0.28 : 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const phiEnd = cutaway ? Math.PI * 1.45 : Math.PI * 2;

  if (solidId === 'ice_cream') {
    // Cone part: r = z for z in [0, √2]
    const conePts: Array<{ x: number; y: number; z: number }> = [];
    const conePos: number[] = [];
    const coneIdx: number[] = [];
    const nu = 28;
    const nv = 14;
    for (let j = 0; j <= nv; j++) {
      const z = (Math.SQRT2 * j) / nv;
      for (let i = 0; i <= nu; i++) {
        const th = (phiEnd * i) / nu;
        const p = mathToThree(z * Math.cos(th), z * Math.sin(th), z);
        conePos.push(p.x, p.y, p.z);
        if (j === nv) conePts.push({ x: z * Math.cos(th), y: z * Math.sin(th), z });
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i;
        coneIdx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1);
      }
    }
    const cGeo = new THREE.BufferGeometry();
    cGeo.setAttribute('position', new THREE.Float32BufferAttribute(conePos, 3));
    cGeo.setIndex(coneIdx);
    cGeo.computeVertexNormals();
    const cMesh = new THREE.Mesh(cGeo, mat.clone());
    cMesh.renderOrder = 3;
    g.add(cMesh);

    // Spherical cap ρ = 2, φ in [0, π/4]
    const sPos: number[] = [];
    const sIdx: number[] = [];
    for (let j = 0; j <= nv; j++) {
      const phi = (Math.PI / 4) * (j / nv);
      for (let i = 0; i <= nu; i++) {
        const th = (phiEnd * i) / nu;
        const r = 2 * Math.sin(phi);
        const p = mathToThree(r * Math.cos(th), r * Math.sin(th), 2 * Math.cos(phi));
        sPos.push(p.x, p.y, p.z);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i;
        sIdx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1);
      }
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
    sGeo.setIndex(sIdx);
    sGeo.computeVertexNormals();
    const sMesh = new THREE.Mesh(sGeo, mat.clone());
    sMesh.renderOrder = 3;
    g.add(sMesh);
    addTubePolyline3D(g, conePts, 0xf59e0b, 0.022, 12);
  } else if (solidId === 'cylinder_hole') {
    const nu = 32;
    const nv = 16;
    const pos: number[] = [];
    const idx: number[] = [];
    const maxPhi = Math.asin(0.75 / 1.5);
    for (let j = 0; j <= nv; j++) {
      const phi = maxPhi + ((Math.PI - 2 * maxPhi) * j) / nv;
      for (let i = 0; i <= nu; i++) {
        const th = (phiEnd * i) / nu;
        const p = mathToThree(1.5 * Math.sin(phi) * Math.cos(th), 1.5 * Math.sin(phi) * Math.sin(th), 1.5 * Math.cos(phi));
        pos.push(p.x, p.y, p.z);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i;
        idx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat.clone());
    m.renderOrder = 3;
    g.add(m);

    // Inner cylinder wall r = 0.75
    const hMax = Math.sqrt(2.25 - 0.5625);
    const iPos: number[] = [];
    const iIdx: number[] = [];
    for (let j = 0; j <= 8; j++) {
      const z = -hMax + (2 * hMax * j) / 8;
      for (let i = 0; i <= nu; i++) {
        const th = (phiEnd * i) / nu;
        const p = mathToThree(0.75 * Math.cos(th), 0.75 * Math.sin(th), z);
        iPos.push(p.x, p.y, p.z);
      }
    }
    for (let j = 0; j < 8; j++) {
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i;
        iIdx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1);
      }
    }
    const iGeo = new THREE.BufferGeometry();
    iGeo.setAttribute('position', new THREE.Float32BufferAttribute(iPos, 3));
    iGeo.setIndex(iIdx);
    iGeo.computeVertexNormals();
    const iMesh = new THREE.Mesh(iGeo, new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
    iMesh.renderOrder = 4;
    g.add(iMesh);
  } else {
    // First-octant tetrahedron: (0,0,0), (2,0,0), (0,2,0), (0,0,2)
    const pts = [
      mathToThree(0, 0, 0),
      mathToThree(2, 0, 0),
      mathToThree(0, 2, 0),
      mathToThree(0, 0, 2),
    ];
    const verts = [
      pts[1], pts[2], pts[3],
      pts[0], pts[1], pts[3],
      pts[0], pts[2], pts[3],
      pts[0], pts[1], pts[2],
    ].flatMap((v) => [v.x, v.y, v.z]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat.clone());
    m.renderOrder = 3;
    g.add(m);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({ color: isDark ? 0x93c5fd : 0x1e3a8a, transparent: true, opacity: 0.65, depthWrite: false }),
    );
    edges.renderOrder = 5;
    g.add(edges);
  }

  mat.dispose();
  return g;
}

export default function MultipleIntegralsLab() {
  const { isDark } = useTheme();
  const { isLowRes, triggerInteraction } = useInteractiveQuality(false, 160);
  const sceneCtxRef = useRef<Scene3DContext | null>(null);
  const dynRef = useRef<THREE.Group | null>(null);

  const [tab, setTab] = useState<MainTab>('double');

  // Double integral state
  const [regionId, setRegionId] = useState<DoubleRegionId>('triangle');
  const [expr, setExpr] = useState('0.4*(x + y) + 0.8');
  const [doubleMode, setDoubleMode] = useState<DoubleMode>('xy');
  const [sliceFrac, setSliceFrac] = useState(0.45);
  const isPolar = doubleMode === 'polar';
  const order: DoubleOrder = doubleMode === 'yx' ? 'yx' : 'xy';

  // Triple integral state
  const [solidId, setSolidId] = useState<TripleSolidId>('ice_cream');
  const [tripleMethod, setTripleMethod] = useState<TripleMethod>('spherical');
  const [cutaway, setCutaway] = useState(true);
  const [sliceZFrac, setSliceZFrac] = useState(0.6);
  const [thetaDeg, setThetaDeg] = useState(40);
  const [phiDeg, setPhiDeg] = useState(30);

  const region = useMemo(() => DOUBLE_REGIONS.find((r) => r.id === regionId) ?? DOUBLE_REGIONS[0], [regionId]);
  const solid = useMemo(() => TRIPLE_SOLIDS.find((s) => s.id === solidId) ?? TRIPLE_SOLIDS[0], [solidId]);
  const parsed = useMemo(() => parseExpression(expr, { variables: ['x', 'y'] }), [expr]);
  const autoParams = useAutoParams(parsed.ok ? parsed.expr.params : [], parsed.ok);
  const paramVals = autoParams.values;
  const evalF = useCallback(
    (x: number, y: number) => (parsed.ok ? parsed.expr.evaluate({ ...paramVals, x, y }) : Number.NaN),
    [parsed, paramVals],
  );

  const valX = useMemo(() => integrateDoubleX(region, evalF, 5), [region, evalF]);
  const valY = useMemo(() => integrateDoubleY(region, evalF, 5), [region, evalF]);
  const valPolar = useMemo(() => integrateDoublePolar(region, evalF, 6), [region, evalF]);
  const tripleVolNum = useMemo(() => solid.integrateTriple(), [solid]);
  const tripleSliceCheck = useMemo(() => verifyTripleBySliceZ(solid, 6), [solid]);

  const slicePos =
    order === 'xy'
      ? region.xRange[0] + sliceFrac * (region.xRange[1] - region.xRange[0])
      : region.yRange[0] + sliceFrac * (region.yRange[1] - region.yRange[0]);

  useSceneBridge('multiple-integrals-3d', {
    captureState: () => ({
      tab, regionId, expr, doubleMode, order, sliceFrac, polarMorph: isPolar ? 1 : 0,
      solidId, tripleMethod, cutaway, sliceZFrac, thetaDeg, phiDeg,
      autoParams: autoParams.configs,
    }),
    restoreState: (s) => {
      if (s.tab === 'double' || s.tab === 'triple') setTab(s.tab);
      if (typeof s.regionId === 'string') setRegionId(s.regionId as DoubleRegionId);
      if (typeof s.expr === 'string') setExpr(s.expr);
      if (s.doubleMode === 'xy' || s.doubleMode === 'yx' || s.doubleMode === 'polar') {
        setDoubleMode(s.doubleMode);
      } else if (typeof s.polarMorph === 'number' && s.polarMorph > 0.5) {
        setDoubleMode('polar');
      } else if (s.order === 'xy' || s.order === 'yx') {
        setDoubleMode(s.order);
      }
      if (typeof s.sliceFrac === 'number') setSliceFrac(s.sliceFrac);
      if (typeof s.solidId === 'string') setSolidId(s.solidId as TripleSolidId);
      if (typeof s.tripleMethod === 'string') setTripleMethod(s.tripleMethod as TripleMethod);
      if (typeof s.cutaway === 'boolean') setCutaway(s.cutaway);
      if (typeof s.sliceZFrac === 'number') setSliceZFrac(s.sliceZFrac);
      if (typeof s.thetaDeg === 'number') setThetaDeg(s.thetaDeg);
      if (typeof s.phiDeg === 'number') setPhiDeg(s.phiDeg);
      if (s.autoParams) autoParams.importConfigs(s.autoParams);
    },
  });

  const rebuild3D = useCallback(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (dynRef.current) {
      ctx.userRoot.remove(dynRef.current);
      disposeObject3D(dynRef.current);
    }

    const root = new THREE.Group();
    root.add(buildMathZUpAxes(isDark, { length: tab === 'double' ? 2.2 : 2.35 }));

    if (tab === 'double') {
      const segs = isLowRes ? 16 : 26;
      root.add(buildCurvedSolidMesh(region, evalF, segs, isDark));
      if (isPolar) {
        root.add(buildPolarSectorPrismMesh(region, sliceFrac, 1, evalF, isDark));
      } else {
        root.add(buildSliceWallMesh(region, order, slicePos, evalF));
      }
    } else {
      root.add(buildTripleSolidShell(solidId, cutaway, isDark));
      const [zLo, zHi] = solid.zRange;
      const zCur = zLo + sliceZFrac * (zHi - zLo);
      const thRad = (thetaDeg * Math.PI) / 180;
      const phiRad = (phiDeg * Math.PI) / 180;

      if (tripleMethod === 'proj_xy') {
        // Vertical piercing pillar (先一后二)
        const px = 0.55;
        const py = 0.4;
        const z0 = solidId === 'ice_cream' ? Math.hypot(px, py) : solidId === 'tetrahedron' ? 0 : -1.2;
        const z1 = solidId === 'ice_cream' ? Math.sqrt(Math.max(0, 4 - px * px - py * py)) : solidId === 'tetrahedron' ? Math.max(0, 2 - px - py) : 1.2;
        const h = Math.max(0.1, z1 - z0);
        const colMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, h, 0.16),
          new THREE.MeshBasicMaterial({ color: 0xe11d48, transparent: true, opacity: 0.72 }),
        );
        colMesh.position.copy(mathToThree(px, py, (z0 + z1) / 2));
        colMesh.renderOrder = 14;
        root.add(colMesh);
        addDashedLine3D(root, { x: px, y: py, z: 0 }, { x: px, y: py, z: z0 }, 0x64748b, 0.06, 0.05);
      } else if (tripleMethod === 'slice_z') {
        // Horizontal disk/triangle slice at z = zCur (先二后一)
        if (solidId === 'tetrahedron') {
          const s = Math.max(0.05, 2 - zCur);
          const pts = [mathToThree(0, 0, zCur), mathToThree(s, 0, zCur), mathToThree(0, s, zCur)];
          const geo = new THREE.BufferGeometry().setFromPoints(pts);
          geo.setIndex([0, 1, 2]);
          const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
          m.renderOrder = 12;
          root.add(m);
        } else {
          const rOut = solidId === 'ice_cream' ? (zCur <= Math.SQRT2 ? zCur : Math.sqrt(Math.max(0.01, 4 - zCur * zCur))) : Math.sqrt(Math.max(0.76 * 0.76, 2.25 - zCur * zCur));
          const rIn = solidId === 'cylinder_hole' ? 0.75 : 0;
          const ringGeo = rIn > 0 ? new THREE.RingGeometry(rIn, rOut, 48) : new THREE.CircleGeometry(rOut, 48);
          ringGeo.rotateX(-Math.PI / 2);
          const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
          m.position.copy(mathToThree(0, 0, zCur));
          m.renderOrder = 12;
          root.add(m);
        }
      } else if (tripleMethod === 'cylindrical') {
        const rMid = 0.95;
        const zMid = solidId === 'cylinder_hole' ? 0.4 : 1.05;
        const pTop = { x: rMid * Math.cos(thRad), y: rMid * Math.sin(thRad), z: zMid };
        const pProj = { x: pTop.x, y: pTop.y, z: 0 };
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(0.22, 0.24, 0.22),
          new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.85 }),
        );
        box.position.copy(vec3ToThree(pTop));
        box.renderOrder = 14;
        root.add(box);
        addDashedLine3D(root, { x: 0, y: 0, z: 0 }, pProj, 0x059669, 0.08, 0.05);
        addDashedLine3D(root, pProj, pTop, 0x3b82f6, 0.08, 0.05);
        addAngleArc3D(root, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, pProj, 0.72, 0x059669, {
          label: `θ = ${formatDegBadgeLabel(degToRad(thetaDeg))}`,
          isDark,
          fillOpacity: 0.28,
        });
        const lbl = create3DPillLabelSprite('r dr dθ dz', { worldHeight: 0.26, textColor: isDark ? '#fde68a' : '#b45309', bgColor: isDark ? 'rgba(15,23,42,0.9)' : 'rgba(255,255,255,0.94)', borderColor: '#f59e0b' });
        lbl.position.copy(vec3ToThree(pTop).add(new THREE.Vector3(0.32, 0.28, 0)));
        root.add(lbl);
      } else {
        // Spherical differential wedge ρ² sinφ dρ dφ dθ with BOTH θ and φ sectors!
        const rho = 1.62;
        const pTip = {
          x: rho * Math.sin(phiRad) * Math.cos(thRad),
          y: rho * Math.sin(phiRad) * Math.sin(thRad),
          z: rho * Math.cos(phiRad),
        };
        const pProj = { x: pTip.x, y: pTip.y, z: 0 };
        root.add(buildSphericalWedgeMesh(rho, phiRad, thRad, 0.16, 0.13, 0.17));
        addDashedLine3D(root, { x: 0, y: 0, z: 0 }, pTip, 0xe11d48, 0.08, 0.05);
        addDashedLine3D(root, { x: 0, y: 0, z: 0 }, pProj, 0x059669, 0.08, 0.05);
        addDashedLine3D(root, pTip, pProj, 0x64748b, 0.06, 0.05);
        addAngleArc3D(root, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, pProj, 0.72, 0x059669, {
          label: `θ = ${formatDegBadgeLabel(degToRad(thetaDeg))}`,
          isDark,
          fillOpacity: 0.28,
        });
        addAngleArc3D(root, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, pTip, 0.56, 0x7c3aed, {
          label: `φ = ${formatDegBadgeLabel(degToRad(phiDeg))}`,
          isDark,
          fillOpacity: 0.28,
          labelOffsetScale: 1.28,
        });
      }
    }

    dynRef.current = root;
    ctx.userRoot.add(root);
  }, [isDark, isLowRes, tab, region, evalF, order, slicePos, isPolar, sliceFrac, solidId, solid, cutaway, tripleMethod, sliceZFrac, thetaDeg, phiDeg]);

  const rebuild3DRef = useRef(rebuild3D);
  rebuild3DRef.current = rebuild3D;

  useEffect(() => {
    rebuild3D();
  }, [rebuild3D]);

  const handleMount = useCallback((ctx: Scene3DContext) => {
    sceneCtxRef.current = ctx;
    rebuild3DRef.current();
    return () => {
      if (dynRef.current) {
        ctx.userRoot.remove(dynRef.current);
        disposeObject3D(dynRef.current);
        dynRef.current = null;
      }
      sceneCtxRef.current = null;
    };
  }, []);

  const drawDouble2D = useCallback(
    (ctx: CanvasRenderingContext2D, _vp: Viewport2D, helpers: DrawHelpers, _w: number, _h: number, showGrid: boolean) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      // Shaded region D
      for (const poly of region.boundaryPolylines()) {
        ctx.save();
        ctx.fillStyle = theme.isDark ? 'rgba(56,189,248,0.16)' : 'rgba(37,99,235,0.11)';
        ctx.beginPath();
        poly.forEach((p, i) => {
          const s = helpers.toScreen(p.x, p.y);
          if (i === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x, s.y);
        });
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        helpers.drawPolyline(poly, theme.primary, 2.3);
      }

      // Switch cleanly between Cartesian grid strip and polar sector element r dr dθ
      if (isPolar) {
        const [t0, t1] = region.thetaRange;
        const thMid = t0 + (t1 - t0) * sliceFrac;
        const dTh = Math.max(0.08, (t1 - t0) * 0.14);
        const b = region.rBoundsAtTheta(thMid);
        if (b) {
          const [rLo, rHi] = b;
          const rA = rLo + (rHi - rLo) * 0.35;
          const rB = rLo + (rHi - rLo) * 0.72;
          const sector: Array<{ x: number; y: number }> = [];
          for (let i = 0; i <= 14; i++) {
            const t = thMid - dTh + (2 * dTh * i) / 14;
            sector.push({ x: rB * Math.cos(t), y: rB * Math.sin(t) });
          }
          for (let i = 14; i >= 0; i--) {
            const t = thMid - dTh + (2 * dTh * i) / 14;
            sector.push({ x: rA * Math.cos(t), y: rA * Math.sin(t) });
          }
          ctx.save();
          ctx.fillStyle = 'rgba(245,158,11,0.45)';
          ctx.strokeStyle = '#d97706';
          ctx.lineWidth = 2;
          ctx.beginPath();
          sector.forEach((p, i) => {
            const s = helpers.toScreen(p.x, p.y);
            if (i === 0) ctx.moveTo(s.x, s.y);
            else ctx.lineTo(s.x, s.y);
          });
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          helpers.drawSegment(0, 0, rHi * Math.cos(thMid), rHi * Math.sin(thMid), '#d97706', 1.4, [4, 3]);
          if (Math.abs(thMid) > 0.03) {
            const radiusPx = 46;
            drawWorldAngleArc(
              ctx,
              helpers,
              { x: 0, y: 0 },
              { x: 1, y: 0 },
              { x: Math.cos(thMid), y: Math.sin(thMid) },
              '#d97706',
              {
                radiusPx,
                fill: 'rgba(245,158,11,0.22)',
                lineWidth: 2.0,
                signedDirection: thMid >= 0 ? 'ccw' : 'cw',
              },
            );
            // Draw crisp rounded pill badge for θ, placed below +X axis on small angles (< 25°)
            const v = helpers.toScreen(0, 0);
            const arcMidX = v.x + Math.cos(-thMid * 0.5) * radiusPx;
            const arcMidY = v.y + Math.sin(-thMid * 0.5) * radiusPx;
            const isSmall = Math.abs(thMid) < (25 * Math.PI) / 180;
            const lblText = `θ = ${formatDegBadgeLabel(thMid)}`;
            const pillX = isSmall ? v.x + 58 : v.x + Math.cos(-thMid * 0.5) * (radiusPx + 28);
            const pillY = isSmall ? (thMid >= 0 ? v.y + 28 : v.y - 28) : v.y + Math.sin(-thMid * 0.5) * (radiusPx + 28);

            ctx.save();
            if (isSmall) {
              ctx.strokeStyle = '#d97706';
              ctx.lineWidth = 1.2;
              ctx.setLineDash([3, 3]);
              ctx.beginPath();
              ctx.moveTo(arcMidX, arcMidY);
              ctx.lineTo(pillX, pillY + (thMid >= 0 ? -10 : 10));
              ctx.stroke();
              ctx.setLineDash([]);
            }
            ctx.font = MATH_CANVAS_FONT(11, 'bold');
            const tw = ctx.measureText(lblText).width;
            const pw = tw + 12;
            const ph = 20;
            const px = pillX - pw / 2;
            const py = pillY - ph / 2;
            ctx.fillStyle = theme.isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.94)';
            ctx.strokeStyle = '#d97706';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.roundRect(px, py, pw, ph, 10);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = theme.isDark ? '#fde68a' : '#b45309';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(lblText, pillX, pillY + 0.5);
            ctx.restore();
          }
          helpers.drawLabel('r dr dθ', rB * Math.cos(thMid), rB * Math.sin(thMid), '#b45309', { offsetX: 12, offsetY: -10, font: MATH_CANVAS_FONT(11, 'bold'), bg: true });
        }
      } else {
        const intervals = order === 'xy' ? region.ySlicesAtX(slicePos) : region.xSlicesAtY(slicePos);
        for (const [lo, hi] of intervals) {
          const a = order === 'xy' ? { x: slicePos, y: lo } : { x: lo, y: slicePos };
          const b = order === 'xy' ? { x: slicePos, y: hi } : { x: hi, y: slicePos };
          helpers.drawSegment(a.x, a.y, b.x, b.y, '#e11d48', 4.5);
          helpers.drawPoint(a.x, a.y, '#e11d48', 4.5, theme.background, 1.5);
          helpers.drawPoint(b.x, b.y, '#e11d48', 4.5, theme.background, 1.5);
        }
        helpers.drawScreenLabel(
          order === 'xy' ? `X-型切片 x = ${formatCleanFixed(slicePos, 2)}` : `Y-型切片 y = ${formatCleanFixed(slicePos, 2)}`,
          10,
          18,
          '#e11d48',
          { font: MATH_CANVAS_FONT(11, 'bold'), bg: true },
        );
      }
    },
    [region, order, slicePos, isPolar, sliceFrac],
  );

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            {([
              { id: 'double' as const, label: '二重积分（换序与极坐标）' },
              { id: 'triple' as const, label: '三重积分（3D 剖切与柱球坐标）' },
            ]).map((t) => (
              <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${tab === t.id ? 'bg-[var(--accent)] text-white shadow-sm' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}`}>
                {t.label}
              </button>
            ))}
          </div>
          {tab === 'double' ? (
            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--border-subtle)] md:grid-cols-2 md:divide-x md:divide-y-0">
              <div className="relative min-h-[260px]">
                <Canvas2D initialViewport={DOUBLE_2D_VP} isDark={isDark} onDraw={drawDouble2D} testId="double-integral-2d" />
              </div>
              <div className="relative min-h-[260px]">
                <Scene3D key="scene-double" isDark={isDark} showAxes={false} showGrid={false} initialCameraPosition={DEFAULT_CAM} initialTarget={[0.62, 0.35, 0.55]} onMountScene={handleMount} />
              </div>
            </div>
          ) : (
            <div className="relative min-h-[380px] flex-1">
              <Scene3D key="scene-triple" isDark={isDark} showAxes={false} showGrid={false} initialCameraPosition={[5.4, 4.0, 5.4]} initialTarget={[0, 0.5, 0]} onMountScene={handleMount} />
            </div>
          )}
        </div>
      }
      controls={
        tab === 'double' ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              {DOUBLE_REGIONS.map((r) => (
                <button key={r.id} type="button" onClick={() => { setRegionId(r.id); setExpr(r.defaultExpr); setDoubleMode(r.supportsPolar ? 'polar' : 'xy'); }} className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${regionId === r.id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'}`}>
                  {r.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'xy' as const, label: 'X-型 (先y后x)' },
                  { id: 'yx' as const, label: 'Y-型 (先x后y)' },
                  { id: 'polar' as const, label: '极坐标 (r dr dθ)' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setDoubleMode(m.id)}
                  className={`rounded-lg border px-1 py-1.5 text-[10px] font-medium leading-tight transition ${
                    doubleMode === m.id
                      ? m.id === 'polar'
                        ? 'border-amber-600 bg-amber-600 text-white shadow-sm'
                        : 'border-[var(--accent)] bg-[var(--accent)] text-white shadow-sm'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <SliderControl id="di-sl" label="微元扫描位置" value={sliceFrac} min={0.05} max={0.95} step={0.02} valueLabel={`${Math.round(sliceFrac * 100)}%`} accentColor="#e11d48" onChange={setSliceFrac} />
            <FormulaInput id="di-fxy" label="被积函数 z = f(x, y)" value={expr} onChange={(v) => { triggerInteraction(); setExpr(v); }} activeVariables={['x', 'y']} latexPreview={parsed.ok ? `z = ${parsed.expr.latex}` : null} error={parsed.ok ? null : parsed.error} />
            <AutoParamSliders controller={autoParams} />
          </>
        ) : (
          <>
            <div className="space-y-1">
              {TRIPLE_SOLIDS.map((s) => (
                <button key={s.id} type="button" onClick={() => setSolidId(s.id)} className={`w-full rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-medium ${solidId === s.id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'}`}>
                  <div>{s.label}</div>
                  <div className="text-[10px] opacity-75">{s.desc}</div>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1">
              {([
                { id: 'proj_xy' as const, label: '先一后二（穿线）' },
                { id: 'slice_z' as const, label: '先二后一（切片）' },
                { id: 'cylindrical' as const, label: '柱面微元' },
                { id: 'spherical' as const, label: '球面微元' },
              ]).map((m) => (
                <button key={m.id} type="button" onClick={() => setTripleMethod(m.id)} className={`rounded-lg border px-1.5 py-1 text-[11px] font-medium ${tripleMethod === m.id ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'}`}>
                  {m.label}
                </button>
              ))}
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
              <input type="checkbox" checked={cutaway} onChange={(e) => setCutaway(e.target.checked)} className="accent-[var(--accent)]" />
              <span>半透明剖切外壳（观察内部微元）</span>
            </label>
            {tripleMethod === 'slice_z' && <SliderControl id="ti-z" label="切片高度 z" value={sliceZFrac} min={0.08} max={0.92} step={0.02} valueLabel={`${Math.round(sliceZFrac * 100)}%`} accentColor="#10b981" onChange={setSliceZFrac} />}
            {(tripleMethod === 'cylindrical' || tripleMethod === 'spherical') && (
              <SliderControl id="ti-th" label="方位角" symbol="θ" value={thetaDeg} min={0} max={360} step={5} valueLabel={formatDegBadgeLabel(degToRad(thetaDeg))} valueExtra={<MathFormula latex={formatDegAndRadLatex(degToRad(thetaDeg))} className="text-[11px]" />} accentColor="#059669" onChange={setThetaDeg} />
            )}
            {tripleMethod === 'spherical' && (
              <SliderControl id="ti-ph" label="天顶角" symbol="φ" value={phiDeg} min={5} max={175} step={5} valueLabel={formatDegBadgeLabel(degToRad(phiDeg))} valueExtra={<MathFormula latex={formatDegAndRadLatex(degToRad(phiDeg))} className="text-[11px]" />} accentColor="#7c3aed" onChange={setPhiDeg} />
            )}
          </>
        )
      }
      formulas={
        tab === 'double' ? (
          <div className="space-y-2 text-xs">
            <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula latex={isPolar ? region.polarLatex : order === 'xy' ? region.xOrderLatex : region.yOrderLatex} displayMode />
            </div>
            <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[11px]">
              <div>X-型数值：{formatCleanFixed(valX, 4)}</div>
              <div>Y-型数值：{formatCleanFixed(valY, 4)}</div>
              <div>极坐标数值：{formatCleanFixed(valPolar, 4)}</div>
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={`V = ${solid.exactVolumeLatex} \\approx ${formatCleanFixed(solid.exactVolume, 4)}`} displayMode />
            </div>
            <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[11px]">
              <div>3D 重积分核对：{formatCleanFixed(tripleVolNum, 4)}</div>
              <div>切片面积积分核对：{formatCleanFixed(tripleSliceCheck, 4)}</div>
            </div>
          </div>
        )
      }
      intuition={<p><strong>二重积分</strong>换序不改变体积，但恰当的顺序能避免拆分区域；圆域换用极坐标后微元面积自带雅可比因子 <MathFormula latex="r\,dr\,d\theta" />。<strong>三重积分</strong>同理，球面微元带 <MathFormula latex="\rho^2\sin\varphi" />。</p>}
    />
  );
}
