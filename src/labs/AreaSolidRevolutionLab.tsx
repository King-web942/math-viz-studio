import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Pause, Play, Plus, Trash2 } from 'lucide-react';
import { AutoParamSliders, FormulaInput, useAutoParams } from '../components/FormulaInput';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { useInteractiveQuality } from '../hooks/useQualityThrottle';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import { getWorldBounds, type Viewport2D } from '../engines/canvas2d/coordinate';
import { MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import { Scene3D, type Scene3DContext } from '../engines/scene3d/Scene3D';
import { disposeObject3D } from '../engines/scene3d/dispose';
import { create3DPillLabelSprite } from '../engines/scene3d/labelSprite';
import {
  classifyExplicitInequality,
  computeParametricEnclosedArea,
  computePolarEnclosedArea,
  computeRevolutionMetrics,
  integrateInequalityRegion,
  sampleExplicitBoundaryPolylines,
  type RevolutionAxis,
} from '../math/areaAndRevolution';
import {
  degToRad,
  formatDegAndRadLatex,
  formatDegBadgeLabel,
  formatRadianBoundLatex,
  radToDeg,
} from '../math/angleFormat';
import { adaptiveSimpson, parseExpression, parseInequality, type CompiledInequality } from '../math/expression';
import { findIntersectionsInRange } from '../math/multiPlot';

type AreaTab = 'xy' | 'ineq' | 'polar' | 'param' | 'rev3d';

const POLAR_PRESETS = [
  { name: '心形线与圆', r1: '1', r2: '1 + cos(theta)', t0: 0, t1: Math.PI * 2 },
  { name: '四叶玫瑰', r1: '0', r2: '2*cos(2*theta)', t0: 0, t1: Math.PI * 2 },
  { name: '双纽线近似', r1: '0', r2: 'sqrt(abs(4*cos(2*theta)))', t0: 0, t1: Math.PI * 2 },
];

const PARAM_PRESETS = [
  { name: '椭圆', x: '2.2*cos(t)', y: '1.3*sin(t)', t0: 0, t1: Math.PI * 2 },
  { name: '星形线', x: '2*cos(t)^3', y: '2*sin(t)^3', t0: 0, t1: Math.PI * 2 },
  { name: '摆线一拱', x: '0.5*(t - sin(t)) - 1.5', y: '0.5*(1 - cos(t))', t0: 0, t1: Math.PI * 2 },
];

const INEQ_COLORS = ['#2563eb', '#e11d48', '#d97706', '#7c3aed'] as const;

const DEFAULT_REV_ANGLE = (255 * Math.PI) / 180; // 3/4 cutaway showing initial & dynamic cross-sections

/**
 * Safely creates TubeGeometry meshes for piecewise-continuous finite 3D point sequences.
 * Skips NaN/Infinity, deduplicates coincident points, and rejects degenerate zero-length spans
 * so extreme user expressions never throw inside Three.js.
 */
function addSafeTube(
  group: THREE.Group,
  rawPoints: ReadonlyArray<THREE.Vector3>,
  radius: number,
  colorHex: number,
  radialSegments = 8,
  opacity = 1,
): void {
  const chunks: THREE.Vector3[][] = [];
  let current: THREE.Vector3[] = [];

  for (const p of rawPoints) {
    if (
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      !Number.isFinite(p.z)
    ) {
      if (current.length >= 2) chunks.push(current);
      current = [];
      continue;
    }
    const prev = current[current.length - 1];
    if (prev && prev.distanceTo(p) < 1e-4) continue;
    current.push(p.clone());
  }
  if (current.length >= 2) chunks.push(current);

  for (const pts of chunks) {
    let totalLen = 0;
    for (let i = 1; i < pts.length; i++) {
      totalLen += pts[i].distanceTo(pts[i - 1]);
    }
    if (totalLen < 2e-3) continue;

    try {
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.2);
      const segs = Math.max(8, Math.min(96, pts.length * 2));
      const geo = new THREE.TubeGeometry(curve, segs, radius, radialSegments, false);
      const posAttr = geo.getAttribute('position');
      let hasNaN = false;
      for (let i = 0; i < posAttr.count; i++) {
        if (!Number.isFinite(posAttr.getX(i)) || !Number.isFinite(posAttr.getY(i)) || !Number.isFinite(posAttr.getZ(i))) {
          hasNaN = true;
          break;
        }
      }
      if (hasNaN) {
        geo.dispose();
        continue;
      }
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.35,
        metalness: 0.08,
        transparent: opacity < 1,
        opacity,
      });
      group.add(new THREE.Mesh(geo, mat));
    } catch {
      // Fallback to a plain line if CatmullRom/Tube encounters an extreme cusp
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color: colorHex });
      group.add(new THREE.Line(geo, mat));
    }
  }
}

function rotatePoint(
  x: number,
  y: number,
  axis: RevolutionAxis,
  c: number,
  phi: number,
): THREE.Vector3 {
  if (axis === 'x' || axis === 'y=c') {
    const r = y - c;
    return new THREE.Vector3(x, c + r * Math.cos(phi), r * Math.sin(phi));
  }
  const r = x - c;
  return new THREE.Vector3(c + r * Math.cos(phi), y, r * Math.sin(phi));
}

function buildCrossSectionMesh(
  f: (x: number) => number,
  g: ((x: number) => number) | null,
  lo: number,
  hi: number,
  axis: RevolutionAxis,
  c: number,
  phi: number,
  fillHex: number,
  fillOpacity: number,
  outerCurveHex: number,
  innerCurveHex: number,
  samples: number,
): THREE.Group {
  const group = new THREE.Group();
  const positions: number[] = [];
  const indices: number[] = [];
  const outerPts: THREE.Vector3[] = [];
  const innerPts: THREE.Vector3[] = [];
  const baseLineVal = axis === 'x' || axis === 'y=c' ? c : 0;

  let prevOk = false;
  let prevTopIdx = -1;
  let prevBotIdx = -1;

  for (let i = 0; i <= samples; i++) {
    const t = lo + (i / samples) * (hi - lo);
    const vf = f(t);
    const vg = g ? g(t) : baseLineVal;
    const ok =
      Number.isFinite(vf) &&
      Number.isFinite(vg) &&
      Math.abs(vf) <= 6 &&
      Math.abs(vg) <= 6;

    if (!ok) {
      prevOk = false;
      outerPts.push(new THREE.Vector3(Number.NaN, Number.NaN, Number.NaN));
      innerPts.push(new THREE.Vector3(Number.NaN, Number.NaN, Number.NaN));
      continue;
    }

    const sf = Math.max(-3, Math.min(3, vf));
    const sg = Math.max(-3, Math.min(3, vg));
    const pTop = rotatePoint(t, sf, axis, c, phi);
    const pBot = rotatePoint(t, sg, axis, c, phi);

    const topIdx = positions.length / 3;
    positions.push(pTop.x, pTop.y, pTop.z);
    const botIdx = positions.length / 3;
    positions.push(pBot.x, pBot.y, pBot.z);

    if (prevOk) {
      indices.push(prevTopIdx, prevBotIdx, botIdx, prevTopIdx, botIdx, topIdx);
    }

    outerPts.push(pTop);
    innerPts.push(pBot);
    prevOk = true;
    prevTopIdx = topIdx;
    prevBotIdx = botIdx;
  }

  if (indices.length > 0) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: fillHex,
      roughness: 0.45,
      metalness: 0.05,
      transparent: true,
      opacity: fillOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(geo, mat));
  }

  // Highlighted curve edges via safe TubeGeometry
  addSafeTube(group, outerPts, 0.032, outerCurveHex, 8);
  if (g) {
    addSafeTube(group, innerPts, 0.024, innerCurveHex, 8);
  }

  // Closing vertical end caps on the cross-section plane
  const addEndCap = (t: number) => {
    const vf = f(t);
    const vg = g ? g(t) : baseLineVal;
    if (!Number.isFinite(vf) || !Number.isFinite(vg) || Math.abs(vf) > 6 || Math.abs(vg) > 6) return;
    const sf = Math.max(-3, Math.min(3, vf));
    const sg = Math.max(-3, Math.min(3, vg));
    if (Math.abs(sf - sg) < 1e-3) return;
    const pts = [rotatePoint(t, sg, axis, c, phi), rotatePoint(t, sf, axis, c, phi)];
    addSafeTube(group, pts, 0.018, outerCurveHex, 6, 0.9);
  };
  addEndCap(lo);
  addEndCap(hi);

  return group;
}

function buildRevolutionSurfaceGroup(
  f: (x: number) => number,
  g: ((x: number) => number) | null,
  a: number,
  b: number,
  axis: RevolutionAxis,
  axisOffset: number,
  revAngle: number,
  sliceMethod: 'washer' | 'shell',
  sliceRatio: number,
  isDark: boolean,
  uSegs: number,
  phiSegs: number,
): THREE.Group {
  const group = new THREE.Group();
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  if (hi - lo < 1e-4) return group;

  const c = axis === 'x' || axis === 'y' ? 0 : axisOffset;
  const maxPhi = Math.max(0, Math.min(Math.PI * 2, revAngle));

  // 1. Highlighted dashed rotation axis (must call computeLineDistances!)
  const axisPts =
    axis === 'x' || axis === 'y=c'
      ? [new THREE.Vector3(Math.min(-2.5, lo - 0.5), c, 0), new THREE.Vector3(Math.max(2.7, hi + 0.5), c, 0)]
      : [new THREE.Vector3(c, -2.3, 0), new THREE.Vector3(c, 2.5, 0)];
  const axisLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(axisPts),
    new THREE.LineDashedMaterial({
      color: isDark ? 0xfb7185 : 0xe11d48,
      dashSize: 0.16,
      gapSize: 0.1,
    }),
  );
  axisLine.computeLineDistances();
  group.add(axisLine);

  // 2. Helper to build semi-transparent shell + faint lat/long wireframe grid
  const buildRevolvedWall = (
    curveFn: (x: number) => number,
    colorHex: number,
    wireHex: number,
    opacity: number,
  ): void => {
    if (maxPhi < 0.03) return;
    const positions: number[] = [];
    const indices: number[] = [];
    const valid = new Uint8Array((uSegs + 1) * (phiSegs + 1));

    const stride = phiSegs + 1;
    for (let i = 0; i <= uSegs; i++) {
      const t = lo + (i / uSegs) * (hi - lo);
      const val = curveFn(t);
      const ok = Number.isFinite(val) && Math.abs(val) <= 6;
      const safeVal = ok ? Math.max(-3.0, Math.min(3.0, val)) : 0;

      for (let j = 0; j <= phiSegs; j++) {
        const phi = (j / phiSegs) * maxPhi;
        const idx = i * stride + j;
        valid[idx] = ok ? 1 : 0;
        const pt = rotatePoint(t, safeVal, axis, c, phi);
        positions.push(pt.x, pt.y, pt.z);
      }
    }

    for (let i = 0; i < uSegs; i++) {
      for (let j = 0; j < phiSegs; j++) {
        const aIdx = i * stride + j;
        const bIdx = aIdx + 1;
        const cIdx = aIdx + stride;
        const dIdx = cIdx + 1;
        if (valid[aIdx] && valid[bIdx] && valid[cIdx] && valid[dIdx]) {
          indices.push(aIdx, cIdx, dIdx, aIdx, dIdx, bIdx);
        }
      }
    }

    if (indices.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.32,
        metalness: 0.08,
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      group.add(new THREE.Mesh(geo, mat));
    }

    // Subtle latitude & longitude grid lines for crisp 3D depth perception
    const gridPos: number[] = [];
    const latSteps = 7;
    const lonSteps = Math.max(2, Math.round((maxPhi / (Math.PI * 2)) * 12));

    for (let li = 0; li <= latSteps; li++) {
      const t = lo + (li / latSteps) * (hi - lo);
      const val = curveFn(t);
      if (!Number.isFinite(val) || Math.abs(val) > 6) continue;
      const safeVal = Math.max(-3.0, Math.min(3.0, val));
      const arcSteps = 40;
      for (let j = 0; j < arcSteps; j++) {
        const p0 = rotatePoint(t, safeVal, axis, c, (j / arcSteps) * maxPhi);
        const p1 = rotatePoint(t, safeVal, axis, c, ((j + 1) / arcSteps) * maxPhi);
        gridPos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      }
    }
    for (let lj = 1; lj < lonSteps; lj++) {
      const phi = (lj / lonSteps) * maxPhi;
      const uLine = 40;
      for (let i = 0; i < uLine; i++) {
        const t0 = lo + (i / uLine) * (hi - lo);
        const t1 = lo + ((i + 1) / uLine) * (hi - lo);
        const v0 = curveFn(t0);
        const v1 = curveFn(t1);
        if (!Number.isFinite(v0) || !Number.isFinite(v1) || Math.abs(v0) > 6 || Math.abs(v1) > 6) continue;
        const p0 = rotatePoint(t0, Math.max(-3, Math.min(3, v0)), axis, c, phi);
        const p1 = rotatePoint(t1, Math.max(-3, Math.min(3, v1)), axis, c, phi);
        gridPos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      }
    }
    if (gridPos.length > 0) {
      const wireGeo = new THREE.BufferGeometry();
      wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPos, 3));
      const wireMat = new THREE.LineBasicMaterial({
        color: wireHex,
        transparent: true,
        opacity: isDark ? 0.28 : 0.22,
      });
      group.add(new THREE.LineSegments(wireGeo, wireMat));
    }
  };

  buildRevolvedWall(f, isDark ? 0x3b82f6 : 0x2563eb, isDark ? 0x93c5fd : 0x1d4ed8, 0.36);
  if (g) {
    buildRevolvedWall(g, isDark ? 0x06b6d4 : 0x0891b2, isDark ? 0x67e8f9 : 0x0e7490, 0.30);
  }

  // 3. Initial plane at phi = 0°: translucent母面 trapezoid + bold curve f(x) (& g(x))
  group.add(
    buildCrossSectionMesh(
      f,
      g,
      lo,
      hi,
      axis,
      c,
      0,
      isDark ? 0xfbbf24 : 0xf59e0b,
      0.32,
      isDark ? 0xfbbf24 : 0xd97706,
      isDark ? 0x22d3ee : 0x0891b2,
      56,
    ),
  );

  // 4. Dynamic rotating sweep cross-section plane at phi = maxPhi (visible when 0.04 < phi < 358°)
  if (maxPhi > 0.04 && maxPhi < Math.PI * 2 - 0.03) {
    group.add(
      buildCrossSectionMesh(
        f,
        g,
        lo,
        hi,
        axis,
        c,
        maxPhi,
        isDark ? 0x38bdf8 : 0x0284c7,
        0.48,
        isDark ? 0x7dd3fc : 0x0369a1,
        isDark ? 0x67e8f9 : 0x0e7490,
        56,
      ),
    );
  }

  // 5. Extracted 3D micro-element slice AND matching narrow emerald strip on initial plane φ = 0°
  const tSlice = lo + Math.max(0.02, Math.min(0.98, sliceRatio)) * (hi - lo);
  const fSlice = f(tSlice);
  const gSlice = g ? g(tSlice) : axis === 'x' || axis === 'y=c' ? c : 0;
  if (Number.isFinite(fSlice) && Number.isFinite(gSlice) && Math.abs(fSlice) <= 6 && Math.abs(gSlice) <= 6) {
    const sf = Math.max(-3, Math.min(3, fSlice));
    const sg = Math.max(-3, Math.min(3, gSlice));
    const stripW = Math.max(0.04, (hi - lo) * 0.035);
    const sLo = Math.max(lo, tSlice - stripW * 0.5);
    const sHi = Math.min(hi, tSlice + stripW * 0.5);
    const stripHeight = Math.abs(sf - sg);

    if (stripHeight > 0.02) {
      const stripPositions = new Float32Array([
        sLo, sg, 0.008,
        sHi, sg, 0.008,
        sHi, sf, 0.008,
        sLo, sf, 0.008,
      ]);
      const stripGeo = new THREE.BufferGeometry();
      stripGeo.setAttribute('position', new THREE.BufferAttribute(stripPositions, 3));
      stripGeo.setIndex([0, 1, 2, 0, 2, 3]);
      stripGeo.computeVertexNormals();
      const stripMat = new THREE.MeshBasicMaterial({
        color: isDark ? 0x34d399 : 0x059669,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      });
      group.add(new THREE.Mesh(stripGeo, stripMat));
    }

    if (maxPhi > 0.05) {
      const sliceMat = new THREE.MeshStandardMaterial({
        color: isDark ? 0x34d399 : 0x059669,
        emissive: isDark ? 0x065f46 : 0x047857,
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });

      if (sliceMethod === 'washer' && (axis === 'x' || axis === 'y=c')) {
        const r1 = Math.abs(sf - c);
        const r2 = g ? Math.abs(sg - c) : 0;
        const rOuter = Math.max(r1, r2);
        const rInner = Math.min(r1, r2);
        if (rOuter > 0.02) {
          const ringGeo = new THREE.RingGeometry(Math.max(0, rInner), rOuter, 48, 1, 0, maxPhi);
          ringGeo.rotateY(Math.PI / 2);
          ringGeo.rotateX(Math.PI / 2);
          const mesh = new THREE.Mesh(ringGeo, sliceMat);
          mesh.position.set(tSlice, c, 0);
          group.add(mesh);
        } else {
          sliceMat.dispose();
        }
      } else if (axis === 'y' || axis === 'x=c') {
        const radius = Math.abs(tSlice - c);
        if (radius > 0.02 && stripHeight > 0.02) {
          // Align Three.js cylinder sweep with rotatePoint: x=r*cos(phi), z=r*sin(phi) => theta = pi/2 - phi
          const cylGeo = new THREE.CylinderGeometry(radius, radius, stripHeight, 48, 1, true, Math.PI / 2 - maxPhi, maxPhi);
          const mesh = new THREE.Mesh(cylGeo, sliceMat);
          mesh.position.set(c, 0.5 * (sf + sg), 0);
          group.add(mesh);
        } else {
          sliceMat.dispose();
        }
      } else {
        const r = Math.abs(sf - c);
        if (r > 0.02) {
          const ringGeo = new THREE.TorusGeometry(r, 0.032, 12, 48, maxPhi);
          ringGeo.rotateY(Math.PI / 2);
          ringGeo.rotateX(Math.PI / 2);
          const mesh = new THREE.Mesh(ringGeo, sliceMat);
          mesh.position.set(tSlice, c, 0);
          group.add(mesh);
        } else {
          sliceMat.dispose();
        }
      }
    }
  }

  // 6. 3D closed revolution angle sector φ & high-contrast pill label (all disposed via disposeObject3D)
  if (maxPhi > 0.05) {
    const rArc = 1.05;
    const arcPts: THREE.Vector3[] = [];
    const fanPos: number[] = [];
    const arcSegs = 40;
    const isXAxis = axis === 'x' || axis === 'y=c';
    const centerPt = isXAxis ? new THREE.Vector3(lo - 0.12, c, 0) : new THREE.Vector3(c, -0.05, 0);
    const pointAt = (a: number) =>
      isXAxis
        ? new THREE.Vector3(lo - 0.12, c + rArc * Math.cos(a), rArc * Math.sin(a))
        : new THREE.Vector3(c + rArc * Math.cos(a), -0.05, rArc * Math.sin(a));

    for (let i = 0; i <= arcSegs; i++) {
      arcPts.push(pointAt((i / arcSegs) * maxPhi));
    }
    for (let i = 0; i < arcSegs; i++) {
      const p0 = pointAt((i / arcSegs) * maxPhi);
      const p1 = pointAt(((i + 1) / arcSegs) * maxPhi);
      fanPos.push(centerPt.x, centerPt.y, centerPt.z, p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
    }
    const fanGeo = new THREE.BufferGeometry();
    fanGeo.setAttribute('position', new THREE.Float32BufferAttribute(fanPos, 3));
    fanGeo.computeVertexNormals();
    group.add(
      new THREE.Mesh(
        fanGeo,
        new THREE.MeshBasicMaterial({
          color: isDark ? 0xfbbf24 : 0xf59e0b,
          transparent: true,
          opacity: isDark ? 0.20 : 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    // Closing radial guide segments from rotation axis to arc endpoints
    const guideMat = new THREE.LineBasicMaterial({ color: isDark ? 0xfbbf24 : 0xd97706 });
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([centerPt, arcPts[0]]), guideMat));
    group.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([centerPt, arcPts[arcPts.length - 1]]),
        guideMat.clone(),
      ),
    );
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(arcPts), guideMat.clone()));

    const sp = create3DPillLabelSprite(`φ = ${formatDegBadgeLabel(maxPhi)}`, {
      worldHeight: 0.30,
      textColor: isDark ? '#fde68a' : '#92400e',
      bgColor: isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)',
      borderColor: isDark ? '#fbbf24' : '#d97706',
    });
    const midPhi = maxPhi * 0.5;
    if (isXAxis) sp.position.set(lo - 0.12, c + (rArc + 0.38) * Math.cos(midPhi), (rArc + 0.38) * Math.sin(midPhi));
    else sp.position.set(c + (rArc + 0.38) * Math.cos(midPhi), -0.05, (rArc + 0.38) * Math.sin(midPhi));
    group.add(sp);
  }

  return group;
}

/**
 * Marching Squares zero-contour extractor with strict NaN/Infinity and discontinuity jump guards
 * so constraints containing sqrt(x), 1/x, tan(x), etc. never emit cross-screen fly-lines.
 */
function drawConstraintContour(
  ctx: CanvasRenderingContext2D,
  helpers: DrawHelpers,
  marginFn: (x: number, y: number) => number,
  bounds: { xMin: number; xMax: number; yMin: number; yMax: number },
  color: string,
  isStrict: boolean,
): void {
  const cols = 112;
  const rows = 84;
  const dx = (bounds.xMax - bounds.xMin) / cols;
  const dy = (bounds.yMax - bounds.yMin) / rows;
  const cellSpan = Math.max(dx, dy);
  const maxJump = Math.max(10, cellSpan * 110);

  const values = new Float64Array((cols + 1) * (rows + 1));
  const stride = cols + 1;

  for (let r = 0; r <= rows; r++) {
    const y = bounds.yMax - r * dy;
    for (let c = 0; c <= cols; c++) {
      const x = bounds.xMin + c * dx;
      const v = marginFn(x, y);
      values[r * stride + c] = Number.isFinite(v) && Math.abs(v) <= 1e3 ? v : Number.NaN;
    }
  }

  const interp = (
    x1: number,
    y1: number,
    v1: number,
    x2: number,
    y2: number,
    v2: number,
  ): { x: number; y: number } => {
    const denom = v1 - v2;
    const t = Math.abs(denom) < 1e-12 ? 0.5 : Math.max(0, Math.min(1, v1 / denom));
    return { x: x1 + t * (x2 - x1), y: y1 + t * (y2 - y1) };
  };

  // Collect segments first, then chain adjacent endpoints into continuous polylines
  // so Canvas2D setLineDash runs seamlessly across strict (>/ <) boundaries instead of
  // resetting the dash phase at every short cell edge.
  type Pt = { x: number; y: number };
  const rawSegs: Array<{ a: Pt; b: Pt }> = [];

  const emitSeg = (pA: Pt, pB: Pt, cellDiff: number) => {
    const valA = marginFn(pA.x, pA.y);
    const valB = marginFn(pB.x, pB.y);
    const midVal = marginFn(0.5 * (pA.x + pB.x), 0.5 * (pA.y + pB.y));
    if (!Number.isFinite(valA) || !Number.isFinite(valB) || !Number.isFinite(midVal)) return;
    // Strict zero-value verification at interpolated endpoints and midpoint filters fake pole crossings
    const tol = Math.max(0.25, cellDiff * 0.18);
    if (Math.abs(valA) > tol || Math.abs(valB) > tol || Math.abs(midVal) > tol) return;
    rawSegs.push({ a: pA, b: pB });
  };

  for (let r = 0; r < rows; r++) {
    const yTop = bounds.yMax - r * dy;
    const yBot = yTop - dy;
    for (let c = 0; c < cols; c++) {
      const vTL = values[r * stride + c];
      const vTR = values[r * stride + c + 1];
      const vBR = values[(r + 1) * stride + c + 1];
      const vBL = values[(r + 1) * stride + c];

      if (!Number.isFinite(vTL) || !Number.isFinite(vTR) || !Number.isFinite(vBR) || !Number.isFinite(vBL)) {
        continue;
      }

      const vMax = Math.max(vTL, vTR, vBR, vBL);
      const vMin = Math.min(vTL, vTR, vBR, vBL);
      if (vMax < 0 || vMin > 0) continue;

      const cellDiff = vMax - vMin;
      if (cellDiff > maxJump) continue;

      const xL = bounds.xMin + c * dx;
      const xR = xL + dx;

      const idx =
        (vTL >= 0 ? 8 : 0) |
        (vTR >= 0 ? 4 : 0) |
        (vBR >= 0 ? 2 : 0) |
        (vBL >= 0 ? 1 : 0);

      if (idx === 0 || idx === 15) continue;

      const top = interp(xL, yTop, vTL, xR, yTop, vTR);
      const right = interp(xR, yTop, vTR, xR, yBot, vBR);
      const bot = interp(xL, yBot, vBL, xR, yBot, vBR);
      const left = interp(xL, yTop, vTL, xL, yBot, vBL);

      switch (idx) {
        case 1:
        case 14:
          emitSeg(left, bot, cellDiff);
          break;
        case 2:
        case 13:
          emitSeg(bot, right, cellDiff);
          break;
        case 3:
        case 12:
          emitSeg(left, right, cellDiff);
          break;
        case 4:
        case 11:
          emitSeg(top, right, cellDiff);
          break;
        case 5: {
          const mid = 0.25 * (vTL + vTR + vBR + vBL);
          if (mid >= 0) {
            emitSeg(left, top, cellDiff);
            emitSeg(bot, right, cellDiff);
          } else {
            emitSeg(left, bot, cellDiff);
            emitSeg(top, right, cellDiff);
          }
          break;
        }
        case 6:
        case 9:
          emitSeg(top, bot, cellDiff);
          break;
        case 7:
        case 8:
          emitSeg(left, top, cellDiff);
          break;
        case 10: {
          const mid = 0.25 * (vTL + vTR + vBR + vBL);
          if (mid >= 0) {
            emitSeg(left, bot, cellDiff);
            emitSeg(top, right, cellDiff);
          } else {
            emitSeg(left, top, cellDiff);
            emitSeg(bot, right, cellDiff);
          }
          break;
        }
      }
    }
  }

  // Stitch connected segments into polylines using quantized world coordinates
  const snapKey = (p: Pt) => `${Math.round(p.x * 1e4)},${Math.round(p.y * 1e4)}`;
  const adj = new Map<string, number[]>();
  const addAdj = (k: string, segIdx: number) => {
    const list = adj.get(k);
    if (list) list.push(segIdx);
    else adj.set(k, [segIdx]);
  };
  for (let i = 0; i < rawSegs.length; i++) {
    addAdj(snapKey(rawSegs[i].a), i);
    addAdj(snapKey(rawSegs[i].b), i);
  }

  const used = new Uint8Array(rawSegs.length);
  const extendChain = (chain: Pt[], fromEnd: boolean) => {
    while (true) {
      const tip = fromEnd ? chain[chain.length - 1] : chain[0];
      const candidates = adj.get(snapKey(tip));
      if (!candidates) break;
      let nextIdx = -1;
      for (const ci of candidates) {
        if (!used[ci]) {
          nextIdx = ci;
          break;
        }
      }
      if (nextIdx === -1) break;
      used[nextIdx] = 1;
      const seg = rawSegs[nextIdx];
      const nextPt = snapKey(seg.a) === snapKey(tip) ? seg.b : seg.a;
      if (fromEnd) chain.push(nextPt);
      else chain.unshift(nextPt);
    }
  };

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = isStrict ? 2.3 : 2.1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (isStrict) ctx.setLineDash([8, 6]);
  ctx.beginPath();

  for (let i = 0; i < rawSegs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const chain: Pt[] = [rawSegs[i].a, rawSegs[i].b];
    extendChain(chain, true);
    extendChain(chain, false);
    const s0 = helpers.toScreen(chain[0].x, chain[0].y);
    ctx.moveTo(s0.x, s0.y);
    for (let k = 1; k < chain.length; k++) {
      const sk = helpers.toScreen(chain[k].x, chain[k].y);
      ctx.lineTo(sk.x, sk.y);
    }
  }

  ctx.stroke();
  ctx.restore();
}

export default function AreaSolidRevolutionLab() {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<AreaTab>('rev3d');

  // --- Mode 1: X/Y Region ---
  const [xyOrient, setXyOrient] = useState<'dx' | 'dy'>('dx');
  const [xyExprF, setXyExprF] = useState<string>('2 - 0.5*x^2');
  const [xyExprG, setXyExprG] = useState<string>('0.5*x');
  const [xyA, setXyA] = useState<number>(-2.0);
  const [xyB, setXyB] = useState<number>(1.5);
  const [xyVp, setXyVp] = useState<Viewport2D>({ centerX: 0, centerY: 0.6, scaleX: 75, scaleY: 75 });

  const pXyF = useMemo(() => parseExpression(xyExprF, { variables: [xyOrient === 'dx' ? 'x' : 'y'] }), [xyExprF, xyOrient]);
  const pXyG = useMemo(() => parseExpression(xyExprG, { variables: [xyOrient === 'dx' ? 'x' : 'y'] }), [xyExprG, xyOrient]);
  const xyParams = useAutoParams(
    pXyF.ok && pXyG.ok ? Array.from(new Set([...pXyF.expr.params, ...pXyG.expr.params])).sort() : [],
    pXyF.ok && pXyG.ok && tab === 'xy',
  );
  const xyParamVals = xyParams.values;

  const xyF = useCallback((v: number) => (pXyF.ok ? pXyF.expr.evaluate({ ...xyParamVals, [xyOrient === 'dx' ? 'x' : 'y']: v }) : Number.NaN), [pXyF, xyParamVals, xyOrient]);
  const xyG = useCallback((v: number) => (pXyG.ok ? pXyG.expr.evaluate({ ...xyParamVals, [xyOrient === 'dx' ? 'x' : 'y']: v }) : Number.NaN), [pXyG, xyParamVals, xyOrient]);

  const xySigned = useMemo(() => adaptiveSimpson((v) => xyF(v) - xyG(v), xyA, xyB, 1e-5, 11), [xyF, xyG, xyA, xyB]);
  const xyGeomArea = useMemo(() => adaptiveSimpson((v) => Math.abs(xyF(v) - xyG(v)), xyA, xyB, 1e-5, 11), [xyF, xyG, xyA, xyB]);

  // --- Mode 2: Multi-constraint Inequality Region (Adaptive 2D Raster + Smooth ImageData + Contours) ---
  const [ineqTexts, setIneqTexts] = useState<string[]>([
    'y >= sin(x)',
    'y <= 2 - 0.5*x^2',
    'x >= -2',
    'x <= 2',
  ]);
  const [ineqVp, setIneqVp] = useState<Viewport2D>({ centerX: 0, centerY: 0.4, scaleX: 80, scaleY: 80 });
  const parsedIneqs = useMemo(() => ineqTexts.map((t) => parseInequality(t)), [ineqTexts]);
  const ineqParamNames = useMemo(() => {
    const s = new Set<string>();
    parsedIneqs.forEach((p) => {
      if (p.ok) p.inequality.params.forEach((k) => s.add(k));
    });
    return Array.from(s).sort();
  }, [parsedIneqs]);
  const ineqParams = useAutoParams(ineqParamNames, parsedIneqs.every((p) => p.ok) && tab === 'ineq');
  const ineqParamVals = ineqParams.values;
  const ineqGrid = useMemo(() => {
    const validTests = parsedIneqs.filter((p) => p.ok).map((p) => p.inequality.test);
    return integrateInequalityRegion(validTests, ineqParamVals, -3.5, 3.5, -3.0, 3.0, 92, 92);
  }, [parsedIneqs, ineqParamVals]);

  const ineqRasterCacheRef = useRef<{
    key: string;
    canvas: HTMLCanvasElement;
  } | null>(null);

  // --- Mode 3: Polar Area ---
  const [r1Expr, setR1Expr] = useState<string>('1');
  const [r2Expr, setR2Expr] = useState<string>('1 + cos(theta)');
  const [polStart, setPolStart] = useState<number>(0);
  const [polEnd, setPolEnd] = useState<number>(Math.PI * 2);
  const [polSweep, setPolSweep] = useState<number>(Math.PI * 2);
  const [polPlaying, setPolPlaying] = useState<boolean>(false);
  const pR1 = useMemo(() => parseExpression(r1Expr, { variables: ['theta'] }), [r1Expr]);
  const pR2 = useMemo(() => parseExpression(r2Expr, { variables: ['theta'] }), [r2Expr]);
  const r1Fn = useCallback((th: number) => (pR1.ok ? pR1.expr.evaluate({ theta: th }) : 0), [pR1]);
  const r2Fn = useCallback((th: number) => (pR2.ok ? pR2.expr.evaluate({ theta: th }) : 0), [pR2]);
  const polarArea = useMemo(() => computePolarEnclosedArea(r1Fn, r2Fn, polStart, polEnd), [r1Fn, r2Fn, polStart, polEnd]);

  // --- Mode 4: Parametric Area ---
  const [pxExpr, setPxExpr] = useState<string>('2.2*cos(t)');
  const [pyExpr, setPyExpr] = useState<string>('1.3*sin(t)');
  const [parStart, setParStart] = useState<number>(0);
  const [parEnd, setParEnd] = useState<number>(Math.PI * 2);
  const pPx = useMemo(() => parseExpression(pxExpr, { variables: ['t'] }), [pxExpr]);
  const pPy = useMemo(() => parseExpression(pyExpr, { variables: ['t'] }), [pyExpr]);
  const pxFn = useCallback((t: number) => (pPx.ok ? pPx.expr.evaluate({ t }) : Number.NaN), [pPx]);
  const pyFn = useCallback((t: number) => (pPy.ok ? pPy.expr.evaluate({ t }) : Number.NaN), [pPy]);
  const paramArea = useMemo(() => computeParametricEnclosedArea(pxFn, pyFn, parStart, parEnd), [pxFn, pyFn, parStart, parEnd]);

  // --- Mode 5: Custom 3D Solid of Revolution ---
  const [revExprF, setRevExprF] = useState<string>('sqrt(a*x) + 0.25');
  const [revUseInner, setRevUseInner] = useState<boolean>(false);
  const [revExprG, setRevExprG] = useState<string>('0.3*x');
  const [revA, setRevA] = useState<number>(0.1);
  const [revB, setRevB] = useState<number>(2.0);
  const [revAxis, setRevAxis] = useState<RevolutionAxis>('x');
  const [revAxisOffset, setRevAxisOffset] = useState<number>(0);
  const [revMethod, setRevMethod] = useState<'washer' | 'shell'>('washer');
  const [revAngle, setRevAngle] = useState<number>(DEFAULT_REV_ANGLE);
  const [sliceRatio, setSliceRatio] = useState<number>(0.55);
  const [revPlaying, setRevPlaying] = useState<boolean>(false);

  const pRevF = useMemo(() => parseExpression(revExprF, { variables: ['x'] }), [revExprF]);
  const pRevG = useMemo(() => parseExpression(revExprG, { variables: ['x'] }), [revExprG]);
  const revAutoParams = useAutoParams(
    pRevF.ok
      ? Array.from(new Set([...pRevF.expr.params, ...(revUseInner && pRevG.ok ? pRevG.expr.params : [])])).sort()
      : [],
    pRevF.ok && (!revUseInner || pRevG.ok) && tab === 'rev3d',
  );
  const revParamVals = revAutoParams.values;
  const { isLowRes, triggerInteraction } = useInteractiveQuality(
    revPlaying || revAutoParams.isAnyPlaying,
    160,
  );

  const revFFn = useCallback((x: number) => (pRevF.ok ? pRevF.expr.evaluate({ ...revParamVals, x }) : Number.NaN), [pRevF, revParamVals]);
  const revGFn = useMemo(
    () =>
      revUseInner && pRevG.ok
        ? (x: number) => pRevG.expr.evaluate({ ...revParamVals, x })
        : null,
    [revUseInner, pRevG, revParamVals],
  );

  const revMetrics = useMemo(
    () => computeRevolutionMetrics(revFFn, revGFn, revA, revB, revAxis, revAxisOffset),
    [revFFn, revGFn, revA, revB, revAxis, revAxisOffset],
  );

  useSceneBridge('area-solid-revolution', {
    captureState: () => ({
      tab,
      xyOrient,
      xyExprF,
      xyExprG,
      xyA,
      xyB,
      ineqTexts,
      r1Expr,
      r2Expr,
      polStart,
      polEnd,
      polSweep,
      pxExpr,
      pyExpr,
      parStart,
      parEnd,
      revExprF,
      revUseInner,
      revExprG,
      revA,
      revB,
      revAxis,
      revAxisOffset,
      revMethod,
      revAngle,
      sliceRatio,
      xyParams: xyParams.configs,
      ineqParams: ineqParams.configs,
      revParams: revAutoParams.configs,
    }),
    restoreState: (s) => {
      setPolPlaying(false);
      setRevPlaying(false);
      if (s.tab === 'xy' || s.tab === 'ineq' || s.tab === 'polar' || s.tab === 'param' || s.tab === 'rev3d') {
        setTab(s.tab);
      }
      if (s.xyOrient === 'dx' || s.xyOrient === 'dy') setXyOrient(s.xyOrient);
      if (typeof s.xyExprF === 'string') setXyExprF(s.xyExprF);
      if (typeof s.xyExprG === 'string') setXyExprG(s.xyExprG);
      if (typeof s.xyA === 'number') setXyA(s.xyA);
      if (typeof s.xyB === 'number') setXyB(s.xyB);
      if (Array.isArray(s.ineqTexts)) setIneqTexts(s.ineqTexts.map(String));
      if (typeof s.r1Expr === 'string') setR1Expr(s.r1Expr);
      if (typeof s.r2Expr === 'string') setR2Expr(s.r2Expr);
      if (typeof s.polStart === 'number') setPolStart(s.polStart);
      if (typeof s.polEnd === 'number') setPolEnd(s.polEnd);
      if (typeof s.polSweep === 'number') setPolSweep(s.polSweep);
      if (typeof s.pxExpr === 'string') setPxExpr(s.pxExpr);
      if (typeof s.pyExpr === 'string') setPyExpr(s.pyExpr);
      if (typeof s.parStart === 'number') setParStart(s.parStart);
      if (typeof s.parEnd === 'number') setParEnd(s.parEnd);
      if (typeof s.revExprF === 'string') setRevExprF(s.revExprF);
      if (typeof s.revUseInner === 'boolean') setRevUseInner(s.revUseInner);
      if (typeof s.revExprG === 'string') setRevExprG(s.revExprG);
      if (typeof s.revA === 'number') setRevA(s.revA);
      if (typeof s.revB === 'number') setRevB(s.revB);
      if (s.revAxis === 'x' || s.revAxis === 'y' || s.revAxis === 'y=c' || s.revAxis === 'x=c') {
        setRevAxis(s.revAxis);
      }
      if (typeof s.revAxisOffset === 'number') setRevAxisOffset(s.revAxisOffset);
      if (s.revMethod === 'washer' || s.revMethod === 'shell') setRevMethod(s.revMethod);
      if (typeof s.revAngle === 'number') setRevAngle(s.revAngle);
      if (typeof s.sliceRatio === 'number') setSliceRatio(s.sliceRatio);
      if (s.xyParams) xyParams.importConfigs(s.xyParams);
      if (s.ineqParams) ineqParams.importConfigs(s.ineqParams);
      if (s.revParams) revAutoParams.importConfigs(s.revParams);
    },
  });

  const sceneCtxRef = useRef<Scene3DContext | null>(null);
  const revGroupRef = useRef<THREE.Group | null>(null);

  // Animations
  useEffect(() => {
    if (!polPlaying || tab !== 'polar') return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setPolSweep((prev) => {
        const next = prev + dt * 1.4;
        if (next >= polEnd) {
          setPolPlaying(false);
          return polEnd;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [polPlaying, tab, polStart, polEnd]);

  useEffect(() => {
    if (!revPlaying || tab !== 'rev3d') return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setRevAngle((prev) => {
        const next = prev + dt * 1.25;
        if (next >= Math.PI * 2) {
          setRevPlaying(false);
          return Math.PI * 2;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [revPlaying, tab]);

  const uSegs = isLowRes ? 24 : 68;
  const phiSegs = isLowRes ? 24 : 60;

  const syncRevMesh = useCallback(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (revGroupRef.current) {
      ctx.userRoot.remove(revGroupRef.current);
      disposeObject3D(revGroupRef.current);
    }
    const nextGroup = buildRevolutionSurfaceGroup(
      revFFn,
      revGFn,
      revA,
      revB,
      revAxis,
      revAxisOffset,
      revAngle,
      revMethod,
      sliceRatio,
      isDark,
      uSegs,
      phiSegs,
    );
    revGroupRef.current = nextGroup;
    ctx.userRoot.add(nextGroup);
  }, [revFFn, revGFn, revA, revB, revAxis, revAxisOffset, revAngle, revMethod, sliceRatio, isDark, uSegs, phiSegs]);

  const handleMountRev = useCallback(
    (ctx: Scene3DContext) => {
      sceneCtxRef.current = ctx;
      const g = buildRevolutionSurfaceGroup(
        revFFn,
        revGFn,
        revA,
        revB,
        revAxis,
        revAxisOffset,
        revAngle,
        revMethod,
        sliceRatio,
        isDark,
        uSegs,
        phiSegs,
      );
      revGroupRef.current = g;
      ctx.userRoot.add(g);
      return () => {
        sceneCtxRef.current = null;
        revGroupRef.current = null;
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    if (tab === 'rev3d') syncRevMesh();
  }, [tab, syncRevMesh]);

  // Drawers for the 4 2D tabs
  const drawXY = useCallback(
    (ctx: CanvasRenderingContext2D, _vp: Viewport2D, helpers: DrawHelpers, _width: number, _height: number, showGrid: boolean) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      const lo = Math.min(xyA, xyB);
      const hi = Math.max(xyA, xyB);
      const strips = 36;
      const step = (hi - lo) / strips;
      for (let i = 0; i < strips; i++) {
        const t = lo + (i + 0.5) * step;
        const v1 = xyF(t);
        const v2 = xyG(t);
        if (!Number.isFinite(v1) || !Number.isFinite(v2)) continue;
        ctx.fillStyle =
          v1 >= v2
            ? theme.isDark
              ? 'rgba(56, 189, 248, 0.25)'
              : 'rgba(37, 99, 235, 0.18)'
            : theme.isDark
              ? 'rgba(251, 113, 133, 0.25)'
              : 'rgba(225, 29, 72, 0.18)';
        if (xyOrient === 'dx') {
          const p0 = helpers.toScreen(lo + i * step, v1);
          const p1 = helpers.toScreen(lo + (i + 1) * step, v2);
          ctx.fillRect(Math.min(p0.x, p1.x), Math.min(p0.y, p1.y), Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y));
        } else {
          const p0 = helpers.toScreen(v1, lo + i * step);
          const p1 = helpers.toScreen(v2, lo + (i + 1) * step);
          ctx.fillRect(Math.min(p0.x, p1.x), Math.min(p0.y, p1.y), Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y));
        }
      }

      if (xyOrient === 'dx') {
        helpers.drawFunction(xyF, theme.primary, 2.5);
        helpers.drawFunction(xyG, theme.accentRose, 2.5);
      } else {
        const pts1: Array<{ x: number; y: number }> = [];
        const pts2: Array<{ x: number; y: number }> = [];
        for (let i = 0; i <= 220; i++) {
          const y = -4 + (i / 220) * 8;
          const x1 = xyF(y);
          const x2 = xyG(y);
          if (Number.isFinite(x1)) pts1.push({ x: x1, y });
          if (Number.isFinite(x2)) pts2.push({ x: x2, y });
        }
        helpers.drawPolyline(pts1, theme.primary, 2.5);
        helpers.drawPolyline(pts2, theme.accentRose, 2.5);
      }
    },
    [xyA, xyB, xyF, xyG, xyOrient],
  );

  const drawIneq = useCallback(
    (ctx: CanvasRenderingContext2D, vp: Viewport2D, helpers: DrawHelpers, width: number, height: number, showGrid: boolean) => {
      const bounds = getWorldBounds(vp, width, height);

      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      const validIneqs: Array<{ ineq: CompiledInequality; color: string }> = [];
      parsedIneqs.forEach((p, idx) => {
        if (p.ok) validIneqs.push({ ineq: p.inequality, color: INEQ_COLORS[idx % INEQ_COLORS.length] });
      });

      // High-density smooth ImageData feasible-region shading (cached per view/params/constraints)
      if (validIneqs.length > 0 && width > 10 && height > 10) {
        const bufW = Math.min(340, Math.max(160, Math.round(width * 0.55)));
        const bufH = Math.min(260, Math.max(120, Math.round(height * 0.55)));
        const key = `${bufW}x${bufH}|${bounds.xMin.toFixed(4)}|${bounds.xMax.toFixed(4)}|${bounds.yMin.toFixed(4)}|${bounds.yMax.toFixed(4)}|${isDark ? 1 : 0}|${ineqTexts.join(';')}|${JSON.stringify(ineqParamVals)}`;

        let offscreen: HTMLCanvasElement;
        if (ineqRasterCacheRef.current && ineqRasterCacheRef.current.key === key) {
          offscreen = ineqRasterCacheRef.current.canvas;
        } else {
          offscreen = document.createElement('canvas');
          offscreen.width = bufW;
          offscreen.height = bufH;
          const octx = offscreen.getContext('2d');
          if (octx) {
            const img = octx.createImageData(bufW, bufH);
            const data = img.data;
            const fillR = isDark ? 52 : 5;
            const fillG = isDark ? 211 : 150;
            const fillB = isDark ? 153 : 105;
            const fillA = isDark ? 92 : 72;

            for (let py = 0; py < bufH; py++) {
              const wy = bounds.yMax - ((py + 0.5) / bufH) * (bounds.yMax - bounds.yMin);
              for (let px = 0; px < bufW; px++) {
                const wx = bounds.xMin + ((px + 0.5) / bufW) * (bounds.xMax - bounds.xMin);
                const scope = { ...ineqParamVals, x: wx, y: wy };
                let ok = true;
                for (let k = 0; k < validIneqs.length; k++) {
                  if (!validIneqs[k].ineq.test(scope)) {
                    ok = false;
                    break;
                  }
                }
                if (ok) {
                  const off = (py * bufW + px) * 4;
                  data[off] = fillR;
                  data[off + 1] = fillG;
                  data[off + 2] = fillB;
                  data[off + 3] = fillA;
                }
              }
            }
            octx.putImageData(img, 0, 0);
          }
          ineqRasterCacheRef.current = { key, canvas: offscreen };
        }

        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(offscreen, 0, 0, width, height);
        ctx.restore();
      }

      // Draw smooth colored boundary curves:
      // 1) Explicit fast path for y ⋚ f(x) or x ⋚ g(y) via high-density 1D sampling (zero asymptote spikes/hooks)
      // 2) Implicit Marching Squares fallback with strict zero-value midpoint verification
      for (const item of validIneqs) {
        const isStrict = item.ineq.op === '>' || item.ineq.op === '<';
        const classified = classifyExplicitInequality(item.ineq);
        if (classified.kind === 'y_of_x' || classified.kind === 'x_of_y') {
          const sampleCount = Math.max(
            480,
            Math.min(960, Math.round((classified.kind === 'y_of_x' ? width : height) * 1.4)),
          );
          const polylines =
            classified.kind === 'y_of_x'
              ? sampleExplicitBoundaryPolylines(
                  (x) => classified.evalAt(x, ineqParamVals),
                  'y_of_x',
                  bounds.xMin,
                  bounds.xMax,
                  bounds.yMin,
                  bounds.yMax,
                  sampleCount,
                )
              : sampleExplicitBoundaryPolylines(
                  (y) => classified.evalAt(y, ineqParamVals),
                  'x_of_y',
                  bounds.yMin,
                  bounds.yMax,
                  bounds.xMin,
                  bounds.xMax,
                  sampleCount,
                );
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, width, height);
          ctx.clip();
          ctx.strokeStyle = item.color;
          ctx.lineWidth = isStrict ? 2.3 : 2.1;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (isStrict) ctx.setLineDash([8, 6]);
          for (const poly of polylines) {
            if (poly.length < 2) continue;
            ctx.beginPath();
            const s0 = helpers.toScreen(poly[0].x, poly[0].y);
            ctx.moveTo(s0.x, s0.y);
            for (let k = 1; k < poly.length; k++) {
              const sk = helpers.toScreen(poly[k].x, poly[k].y);
              ctx.lineTo(sk.x, sk.y);
            }
            ctx.stroke();
          }
          ctx.restore();
        } else {
          drawConstraintContour(
            ctx,
            helpers,
            (x, y) => item.ineq.margin({ ...ineqParamVals, x, y }),
            bounds,
            item.color,
            isStrict,
          );
        }
      }
    },
    [parsedIneqs, ineqTexts, ineqParamVals, isDark],
  );

  const drawPolar = useCallback(
    (ctx: CanvasRenderingContext2D, _vp: Viewport2D, helpers: DrawHelpers, _w: number, _h: number, showGrid: boolean) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      const steps = 180;
      const curEnd = Math.max(polStart, Math.min(polEnd, polSweep));
      ctx.save();
      ctx.fillStyle = theme.isDark ? 'rgba(56, 189, 248, 0.26)' : 'rgba(37, 99, 235, 0.18)';
      for (let i = 0; i < steps; i++) {
        const t0 = polStart + (i / steps) * (curEnd - polStart);
        const t1 = polStart + ((i + 1) / steps) * (curEnd - polStart);
        const rA0 = r1Fn(t0);
        const rB0 = r2Fn(t0);
        const rA1 = r1Fn(t1);
        const rB1 = r2Fn(t1);
        if (!Number.isFinite(rB0) || !Number.isFinite(rB1)) continue;
        const p0 = helpers.toScreen(rA0 * Math.cos(t0), rA0 * Math.sin(t0));
        const p1 = helpers.toScreen(rB0 * Math.cos(t0), rB0 * Math.sin(t0));
        const p2 = helpers.toScreen(rB1 * Math.cos(t1), rB1 * Math.sin(t1));
        const p3 = helpers.toScreen(rA1 * Math.cos(t1), rA1 * Math.sin(t1));
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      const curve1: Array<{ x: number; y: number }> = [];
      const curve2: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= 320; i++) {
        const th = polStart + (i / 320) * (polEnd - polStart);
        const v1 = r1Fn(th);
        const v2 = r2Fn(th);
        if (Number.isFinite(v1)) curve1.push({ x: v1 * Math.cos(th), y: v1 * Math.sin(th) });
        if (Number.isFinite(v2)) curve2.push({ x: v2 * Math.cos(th), y: v2 * Math.sin(th) });
      }
      helpers.drawPolyline(curve1, theme.accentCyan, 2);
      helpers.drawPolyline(curve2, theme.primary, 2.5);

      // Draw sweep angle arc θ at origin in polar area mode
      if (curEnd - polStart > 0.05) {
        const endR = Math.max(0.9, Math.abs(r2Fn(curEnd)) * 0.9);
        helpers.drawSegment(0, 0, endR * Math.cos(curEnd), endR * Math.sin(curEnd), theme.accentAmber, 1.5, [4, 3]);
        const rPx = 28;
        const orig = helpers.toScreen(0, 0);
        ctx.save();
        ctx.strokeStyle = theme.accentAmber;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(orig.x, orig.y, rPx, -polStart, -curEnd, true);
        ctx.stroke();
        const mid = 0.5 * (polStart + curEnd);
        ctx.font = MATH_CANVAS_FONT(11, 'normal');
        ctx.fillStyle = theme.accentAmber;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`θ = ${formatDegBadgeLabel(curEnd - polStart)}`, orig.x + (rPx + 20) * Math.cos(mid), orig.y - (rPx + 14) * Math.sin(mid));
        ctx.restore();
      }
    },
    [polStart, polEnd, polSweep, r1Fn, r2Fn],
  );

  const drawParam = useCallback(
    (ctx: CanvasRenderingContext2D, _vp: Viewport2D, helpers: DrawHelpers, _w: number, _h: number, showGrid: boolean) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      const pts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= 260; i++) {
        const t = parStart + (i / 260) * (parEnd - parStart);
        const px = pxFn(t);
        const py = pyFn(t);
        if (Number.isFinite(px) && Number.isFinite(py)) pts.push({ x: px, y: py });
      }
      if (pts.length >= 3) {
        ctx.save();
        ctx.beginPath();
        const first = helpers.toScreen(pts[0].x, pts[0].y);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < pts.length; i++) {
          const s = helpers.toScreen(pts[i].x, pts[i].y);
          ctx.lineTo(s.x, s.y);
        }
        ctx.closePath();
        ctx.fillStyle = theme.isDark ? 'rgba(192, 132, 252, 0.25)' : 'rgba(124, 58, 237, 0.16)';
        ctx.fill();
        ctx.restore();
        helpers.drawPolyline(pts, theme.accentViolet, 2.6, [], true);
      }
    },
    [parStart, parEnd, pxFn, pyFn],
  );

  const autoFitXyIntersections = () => {
    const hits = findIntersectionsInRange(xyF, xyG, -4.5, 4.5, 320);
    if (hits.length >= 2) {
      setXyA(Number(hits[0].x.toFixed(2)));
      setXyB(Number(hits[hits.length - 1].x.toFixed(2)));
    }
  };

  // Standard KaTeX volume formula for active revolution axis & method
  const revFormulaLatex = useMemo(() => {
    const lo = Math.min(revA, revB).toFixed(2);
    const hi = Math.max(revA, revB).toFixed(2);
    const c = revAxis === 'x' || revAxis === 'y' ? 0 : revAxisOffset;
    const shiftExpr = (sym: string) =>
      Math.abs(c) < 1e-3
        ? sym
        : c > 0
          ? `\\left(${sym} - ${c.toFixed(1)}\\right)`
          : `\\left(${sym} + ${(-c).toFixed(1)}\\right)`;

    if (revAxis === 'x' || revAxis === 'y=c') {
      if (revUseInner) {
        return `V = \\pi \\int_{${lo}}^{${hi}} \\left|${shiftExpr('f(x)')}^2 - ${shiftExpr('g(x)')}^2\\right|\\,dx`;
      }
      return `V = \\pi \\int_{${lo}}^{${hi}} ${shiftExpr('f(x)')}^2\\,dx`;
    }
    const rTerm = Math.abs(c) < 1e-3 ? '|x|' : c > 0 ? `|x - ${c.toFixed(1)}|` : `|x + ${(-c).toFixed(1)}|`;
    const hTerm = revUseInner ? '|f(x) - g(x)|' : '|f(x)|';
    return `V = 2\\pi \\int_{${lo}}^{${hi}} ${rTerm}\\,${hTerm}\\,dx`;
  }, [revA, revB, revAxis, revAxisOffset, revUseInner]);

  const methodMismatchHint =
    (revAxis === 'x' || revAxis === 'y=c') && revMethod === 'shell'
      ? '当前绕水平轴旋转，体积计算采用圆盘/垫圈法积分公式（柱壳切片仅作周向环带示意）。'
      : (revAxis === 'y' || revAxis === 'x=c') && revMethod === 'washer'
        ? '当前绕竖直轴旋转，体积计算采用柱壳法积分公式，可直接抽出圆柱壳微元。'
        : null;

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            {(
              [
                { id: 'xy', label: 'X/Y 型区域' },
                { id: 'ineq', label: '多约束不等式' },
                { id: 'polar', label: '极坐标面积' },
                { id: 'param', label: '参数方程面积' },
                { id: 'rev3d', label: '3D 旋转体' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setPolPlaying(false);
                  setRevPlaying(false);
                  setTab(t.id);
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  tab === t.id
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="relative min-h-0 flex-1">
            {tab === 'xy' ? (
              <Canvas2D initialViewport={xyVp} viewport={xyVp} onViewportChange={setXyVp} isDark={isDark} onDraw={drawXY} />
            ) : tab === 'ineq' ? (
              <div className="relative h-full w-full">
                <Canvas2D initialViewport={ineqVp} viewport={ineqVp} onViewportChange={setIneqVp} isDark={isDark} onDraw={drawIneq} testId="ineq-region-canvas" />
                <div className="pointer-events-none absolute left-3 top-2.5 max-w-[65%] rounded-md border border-[var(--border-subtle)]/75 bg-[var(--bg-surface)]/88 px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] backdrop-blur">
                  面积 ≈ {ineqGrid.estimatedArea.toFixed(4)} · 实线含边界 / 虚线不含边界
                </div>
              </div>
            ) : tab === 'polar' ? (
              <Canvas2D
                initialViewport={{ centerX: 0, centerY: 0, scaleX: 85, scaleY: 85 }}
                isDark={isDark}
                onDraw={drawPolar}
                toolbarExtra={
                  <button
                    type="button"
                    onClick={() => {
                      if (!polPlaying && Math.abs(polSweep - polEnd) < 1e-4) {
                        setPolSweep(polStart);
                      }
                      setPolPlaying((p) => !p);
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                      polPlaying ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {polPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {polPlaying ? '暂停' : '扫描'}
                  </button>
                }
              />
            ) : tab === 'param' ? (
              <Canvas2D initialViewport={{ centerX: 0, centerY: 0, scaleX: 80, scaleY: 80 }} isDark={isDark} onDraw={drawParam} />
            ) : (
              <div className="relative h-full w-full">
                <Scene3D
                  isDark={isDark}
                  onMountScene={handleMountRev}
                  initialCameraPosition={[4.3, 2.9, 4.7]}
                  initialTarget={[0.7, 0.35, 0]}
                  toolbarExtra={
                    <button
                      type="button"
                      onClick={() => {
                        if (!revPlaying && revAngle >= Math.PI * 2 - 1e-4) {
                          setRevAngle(0);
                        }
                        setRevPlaying((p) => !p);
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                        revPlaying ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {revPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {revPlaying ? '暂停' : '旋转'}
                    </button>
                  }
                />
                <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/88 px-2.5 py-1.5 text-[10px] text-[var(--text-secondary)] shadow-sm backdrop-blur">
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" />初始母面 (φ=0°)</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-500" />扫掠动截面</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" />微元切片</span>
                  <span className="inline-flex items-center gap-1"><span className="h-0.5 w-3 border-t-2 border-dashed border-rose-500" />旋转轴</span>
                </div>
              </div>
            )}
          </div>
        </div>
      }
      controls={
        tab === 'xy' ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => setXyOrient('dx')} className={`rounded-lg border px-2 py-1.5 text-xs ${xyOrient === 'dx' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>X-型 (dx 竖条)</button>
              <button type="button" onClick={() => setXyOrient('dy')} className={`rounded-lg border px-2 py-1.5 text-xs ${xyOrient === 'dy' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>Y-型 (dy 横条)</button>
            </div>
            <FormulaInput id="xy-f" label="曲线 f" value={xyExprF} onChange={setXyExprF} latexPreview={pXyF.ok ? pXyF.expr.latex : null} error={pXyF.ok ? null : pXyF.error} activeVariables={[xyOrient === 'dx' ? 'x' : 'y']} />
            <FormulaInput id="xy-g" label="曲线 g" value={xyExprG} onChange={setXyExprG} latexPreview={pXyG.ok ? pXyG.expr.latex : null} error={pXyG.ok ? null : pXyG.error} activeVariables={[xyOrient === 'dx' ? 'x' : 'y']} />
            <AutoParamSliders controller={xyParams} />
            <button type="button" onClick={autoFitXyIntersections} className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]">自动寻找交点作为上下限</button>
            <SliderControl id="xy-a" label="下限 a" value={xyA} min={-4} max={4} step={0.1} valueLabel={xyA.toFixed(2)} onChange={setXyA} />
            <SliderControl id="xy-b" label="上限 b" value={xyB} min={-4} max={4} step={0.1} valueLabel={xyB.toFixed(2)} onChange={setXyB} />
          </>
        ) : tab === 'ineq' ? (
          <>
            <div className="space-y-2">
              {ineqTexts.map((txt, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[var(--text-muted)]">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: INEQ_COLORS[idx % INEQ_COLORS.length] }}
                      />
                      约束 #{idx + 1}
                    </span>
                    {ineqTexts.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setIneqTexts((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-[var(--text-muted)] hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <FormulaInput
                    id={`ineq-${idx}`}
                    label=""
                    value={txt}
                    onChange={(v) => setIneqTexts((prev) => prev.map((it, i) => (i === idx ? v : it)))}
                    latexPreview={parsedIneqs[idx]?.ok ? parsedIneqs[idx].inequality.latex : null}
                    error={parsedIneqs[idx] && !parsedIneqs[idx].ok ? parsedIneqs[idx].error : null}
                    activeVariables={['x', 'y']}
                    inequalityMode
                  />
                </div>
              ))}
              {ineqTexts.length < 4 && (
                <button
                  type="button"
                  onClick={() => setIneqTexts((prev) => [...prev, 'x^2 + y^2 <= 4'])}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--border-strong)] py-1.5 text-xs text-[var(--text-secondary)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新增约束（最多 4 条）
                </button>
              )}
            </div>
            <AutoParamSliders controller={ineqParams} />
          </>
        ) : tab === 'polar' ? (
          <>
            <div className="flex flex-wrap gap-1">
              {POLAR_PRESETS.map((p) => (
                <button key={p.name} type="button" onClick={() => { setR1Expr(p.r1); setR2Expr(p.r2); setPolStart(p.t0); setPolEnd(p.t1); setPolSweep(p.t1); }} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)]">{p.name}</button>
              ))}
            </div>
            <FormulaInput id="pol-r2" label={<span>外边界 r<sub>2</sub>(θ)</span>} value={r2Expr} onChange={setR2Expr} latexPreview={pR2.ok ? pR2.expr.latex : null} error={pR2.ok ? null : pR2.error} activeVariables={['theta']} />
            <FormulaInput id="pol-r1" label={<span>内边界 r<sub>1</sub>(θ)</span>} value={r1Expr} onChange={setR1Expr} latexPreview={pR1.ok ? pR1.expr.latex : null} error={pR1.ok ? null : pR1.error} activeVariables={['theta']} />
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-1 text-[var(--text-muted)]">
                <div className="flex items-center justify-between gap-1">
                  <span>θ 起点</span>
                  <MathFormula latex={formatRadianBoundLatex(polStart)} className="text-[11px]" />
                </div>
                <input
                  type="number"
                  step="0.1"
                  value={Number(polStart.toFixed(3))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) {
                      setPolStart(v);
                      setPolSweep((prev) => Math.max(v, Math.min(polEnd, prev)));
                    }
                  }}
                  className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-xs text-[var(--text-primary)]"
                />
              </label>
              <label className="space-y-1 text-[var(--text-muted)]">
                <div className="flex items-center justify-between gap-1">
                  <span>θ 终点</span>
                  <MathFormula latex={formatRadianBoundLatex(polEnd)} className="text-[11px]" />
                </div>
                <input
                  type="number"
                  step="0.1"
                  value={Number(polEnd.toFixed(3))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v > polStart) {
                      setPolEnd(v);
                      setPolSweep((prev) => Math.max(polStart, Math.min(v, prev)));
                    }
                  }}
                  className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-xs text-[var(--text-primary)]"
                />
              </label>
            </div>
            <SliderControl
              id="pol-sweep"
              label="扇形扫描角"
              symbol="θ"
              value={polSweep}
              min={polStart}
              max={polEnd}
              step={Math.PI / 36}
              snapStep={Math.PI / 36}
              valueLabel={formatDegBadgeLabel(polSweep)}
              editValue={radToDeg(polSweep)}
              editMin={radToDeg(polStart)}
              editMax={radToDeg(polEnd)}
              editDecimals={0}
              onCommitEdit={(deg) => {
                setPolPlaying(false);
                setPolSweep(degToRad(deg));
              }}
              onCommitPiRad={(rad) => {
                setPolPlaying(false);
                setPolSweep(Math.max(polStart, Math.min(polEnd, rad)));
              }}
              valueExtra={
                <MathFormula
                  latex={formatDegAndRadLatex(polSweep, { degDecimals: 0 })}
                  className="text-[11px]"
                />
              }
              onChange={(v) => {
                setPolPlaying(false);
                setPolSweep(v);
              }}
            />
          </>
        ) : tab === 'param' ? (
          <>
            <div className="flex flex-wrap gap-1">
              {PARAM_PRESETS.map((p) => (
                <button key={p.name} type="button" onClick={() => { setPxExpr(p.x); setPyExpr(p.y); setParStart(p.t0); setParEnd(p.t1); }} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)]">{p.name}</button>
              ))}
            </div>
            <FormulaInput id="par-x" label="x(t)" value={pxExpr} onChange={setPxExpr} latexPreview={pPx.ok ? pPx.expr.latex : null} error={pPx.ok ? null : pPx.error} activeVariables={['t']} />
            <FormulaInput id="par-y" label="y(t)" value={pyExpr} onChange={setPyExpr} latexPreview={pPy.ok ? pPy.expr.latex : null} error={pPy.ok ? null : pPy.error} activeVariables={['t']} />
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-0.5 text-[var(--text-muted)]"><span>t 起点</span><input type="number" step="0.2" value={parStart} onChange={(e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) setParStart(v); }} className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono" /></label>
              <label className="space-y-0.5 text-[var(--text-muted)]"><span>t 终点</span><input type="number" step="0.2" value={parEnd} onChange={(e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) setParEnd(v); }} className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono" /></label>
            </div>
          </>
        ) : (
          <>
            <FormulaInput
              id="rev-f"
              label="外轮廓曲线 f(x)"
              value={revExprF}
              onChange={(v) => {
                triggerInteraction();
                setRevExprF(v);
              }}
              latexPreview={pRevF.ok ? `f(x) = ${pRevF.expr.latex}` : null}
              error={pRevF.ok ? null : pRevF.error}
              activeVariables={['x']}
            />
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input type="checkbox" checked={revUseInner} onChange={(e) => setRevUseInner(e.target.checked)} className="accent-[var(--accent)]" />
              <span>双函数空心旋转体（启用内边界 g(x)）</span>
            </label>
            {revUseInner && (
              <FormulaInput
                id="rev-g"
                label="内边界 g(x)"
                value={revExprG}
                onChange={(v) => {
                  triggerInteraction();
                  setRevExprG(v);
                }}
                latexPreview={pRevG.ok ? `g(x) = ${pRevG.expr.latex}` : null}
                error={pRevG.ok ? null : pRevG.error}
                activeVariables={['x']}
              />
            )}
            <AutoParamSliders controller={revAutoParams} />

            <div className="grid grid-cols-2 gap-1.5 text-xs">
              {(
                [
                  { id: 'x', label: '绕 x 轴' },
                  { id: 'y', label: '绕 y 轴' },
                  { id: 'y=c', label: '绕 y = c' },
                  { id: 'x=c', label: '绕 x = c' },
                ] as const
              ).map((ax) => (
                <button key={ax.id} type="button" onClick={() => setRevAxis(ax.id)} className={`rounded-lg border px-2 py-1 text-[11px] ${revAxis === ax.id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>{ax.label}</button>
              ))}
            </div>

            {(revAxis === 'y=c' || revAxis === 'x=c') && (
              <SliderControl id="rev-offset" label="轴偏移" symbol="c" value={revAxisOffset} min={-2} max={2} step={0.1} valueLabel={revAxisOffset.toFixed(1)} onChange={(v) => { triggerInteraction(); setRevAxisOffset(v); }} />
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => setRevMethod('washer')} className={`rounded-lg border px-2 py-1 text-[11px] ${revMethod === 'washer' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>圆盘 / 垫圈法</button>
              <button type="button" onClick={() => setRevMethod('shell')} className={`rounded-lg border px-2 py-1 text-[11px] ${revMethod === 'shell' ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>柱壳法</button>
            </div>

            <SliderControl id="rev-a" label="区间起点" symbol="a" value={revA} min={-2.2} max={2.0} step={0.05} valueLabel={revA.toFixed(2)} onChange={(v) => { triggerInteraction(); setRevA(v); }} />
            <SliderControl id="rev-b" label="区间终点" symbol="b" value={revB} min={-1.8} max={2.5} step={0.05} valueLabel={revB.toFixed(2)} onChange={(v) => { triggerInteraction(); setRevB(v); }} />
            <SliderControl
              id="rev-angle"
              label="旋转角度"
              symbol="φ"
              value={revAngle}
              min={0}
              max={Math.PI * 2}
              step={Math.PI / 36}
              snapStep={Math.PI / 36}
              valueLabel={formatDegBadgeLabel(revAngle)}
              editValue={radToDeg(revAngle)}
              editMin={0}
              editMax={360}
              editDecimals={0}
              onCommitEdit={(deg) => {
                setRevPlaying(false);
                triggerInteraction();
                setRevAngle(degToRad(deg));
              }}
              onCommitPiRad={(rad) => {
                setRevPlaying(false);
                triggerInteraction();
                setRevAngle(Math.max(0, Math.min(Math.PI * 2, rad)));
              }}
              valueExtra={
                <MathFormula
                  latex={formatDegAndRadLatex(revAngle, { degDecimals: 0 })}
                  className="text-[11px]"
                />
              }
              onChange={(v) => {
                setRevPlaying(false);
                triggerInteraction();
                setRevAngle(v);
              }}
            />
            <SliderControl id="rev-slice" label="抽出切片位置" value={sliceRatio} min={0.05} max={0.95} step={0.02} valueLabel={`${(sliceRatio * 100).toFixed(0)}%`} accentColor="#059669" onChange={(v) => { triggerInteraction(); setSliceRatio(v); }} />

            <div className="text-[10px] text-[var(--text-muted)]">
              当前网格精度：{isLowRes ? '交互降采样 24×24' : '高精度 68×60'}
            </div>

            {revMetrics.warning && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                {revMetrics.warning}
              </div>
            )}
          </>
        )
      }
      formulas={
        tab === 'xy' ? (
          <div className="space-y-1.5 text-xs">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula latex={`\\int_{${xyA.toFixed(2)}}^{${xyB.toFixed(2)}} (f - g)\\,d${xyOrient === 'dx' ? 'x' : 'y'} = ${xySigned.toFixed(4)}`} />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 font-semibold">
              <MathFormula latex={`S = \\int_{${xyA.toFixed(2)}}^{${xyB.toFixed(2)}} |f - g|\\,d${xyOrient === 'dx' ? 'x' : 'y'} = ${xyGeomArea.toFixed(4)}`} />
            </div>
          </div>
        ) : tab === 'ineq' ? (
          <div className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <div>自适应二维栅格面积估计：</div>
            <div className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
              <MathFormula latex={`S \\approx ${ineqGrid.estimatedArea.toFixed(4)}`} />
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">
              实线表示含边界（≥/≤），虚线表示不含边界（&gt;/&lt;）
            </div>
          </div>
        ) : tab === 'polar' ? (
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <MathFormula
              latex={`S = \\frac{1}{2}\\int_{${formatRadianBoundLatex(polStart)}}^{${formatRadianBoundLatex(polEnd)}} |r_2^2 - r_1^2|\\,d\\theta = ${polarArea.toFixed(4)}`}
              displayMode
            />
          </div>
        ) : tab === 'param' ? (
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <MathFormula latex={`S = \\frac{1}{2}\\left|\\oint (x\\,dy - y\\,dx)\\right| = ${paramArea.toFixed(4)}`} displayMode />
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <div className="mb-1 text-[10px] font-medium text-[var(--text-muted)]">
                {revAxis === 'x' || revAxis === 'y=c' ? '圆盘 / 垫圈法体积积分' : '柱壳法体积积分'}
              </div>
              <MathFormula latex={revFormulaLatex} displayMode />
            </div>
            {methodMismatchHint && (
              <div className="rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1.5 text-[10px] text-sky-700 dark:text-sky-300">
                {methodMismatchHint}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                <div className="text-[10px] text-[var(--text-muted)]">旋转体体积 V</div>
                <div className="font-mono text-base font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                  {revMetrics.volume.toFixed(4)}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                <div className="text-[10px] text-[var(--text-muted)]">旋转曲面侧面积 A</div>
                <div className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {revMetrics.surfaceArea.toFixed(4)}
                </div>
              </div>
            </div>
          </div>
        )
      }
      intuition={
        <p>
          定积分不仅用于计算有向代数面积，也可通过微元分割推广至任意不等式可行域（二维栅格数值积分 + 平滑像素与等值线边界）、极坐标扇形、参数曲线格林公式，以及三维空间绕任意直线旋转得到的旋转体体积与表面积。
        </p>
      }
    />
  );
}
