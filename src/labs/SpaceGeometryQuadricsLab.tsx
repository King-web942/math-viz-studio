import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { useInteractiveQuality } from '../hooks/useQualityThrottle';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import type { Viewport2D } from '../engines/canvas2d/coordinate';
import { MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import { Scene3D, type Scene3DContext } from '../engines/scene3d/Scene3D';
import { disposeObject3D } from '../engines/scene3d/dispose';
import { create3DPillLabelSprite } from '../engines/scene3d/labelSprite';
import {
  addAngleArc3D,
  addDashedLine3D,
  addMathPoint3D,
  addRightAngleMarker3D,
  addSafeArrow3D,
  addTubePolyline3D,
  buildMathZUpAxes,
  createMathZClipPlanes,
  formatCleanFixed,
  mathToThree,
  vec3ToThree,
  type Vec3Math,
} from '../engines/scene3d/mathZUp';
import { degToRad, formatDegAndRadLatex, formatDegBadgeLabel } from '../math/angleFormat';
import {
  QUADRIC_LIST,
  computeDihedralAngle,
  computeLinePlaneAngle,
  computeQuadricTrace,
  computeSkewLinesPerpendicular,
  computeVectorOps3D,
  vAdd,
  vNorm,
  vScale,
  type QuadricType,
  type TraceAxis,
} from '../math/spaceGeometry3d';

type LabTab = 'quadrics' | 'relations' | 'vectors';
type RelMode = 'line_plane' | 'dihedral' | 'skew';

const TRACE_VP: Viewport2D = { centerX: 0, centerY: 0, scaleX: 38, scaleY: 38 };
const DEFAULT_CAM: [number, number, number] = [6.0, 4.3, 6.0];
const DEFAULT_TARGET: [number, number, number] = [0, 0.25, 0];
const VECTORS_CAM: [number, number, number] = [6.4, 6.2, 7.6];
const VECTORS_TARGET: [number, number, number] = [0.45, 0.52, 0.45];

function buildQuadricSurfaceMesh(
  type: QuadricType,
  a: number,
  b: number,
  c: number,
  segs: number,
  isDark: boolean,
): THREE.Group {
  const g = new THREE.Group();
  const zClip = 2.1;
  const clipPlanes = createMathZClipPlanes(-zClip, zClip);
  const mat = new THREE.MeshStandardMaterial({
    color: isDark ? 0x38bdf8 : 0x2563eb,
    roughness: 0.4,
    metalness: 0.08,
    transparent: true,
    opacity: isDark ? 0.44 : 0.36,
    side: THREE.DoubleSide,
    depthWrite: false,
    clippingPlanes: clipPlanes,
  });
  const wireMat = new THREE.LineBasicMaterial({
    color: isDark ? 0x93c5fd : 0x1e3a8a,
    transparent: true,
    opacity: isDark ? 0.16 : 0.12,
    depthWrite: false,
    clippingPlanes: clipPlanes,
  });

  const makeParamMesh = (
    uSegs: number,
    vSegs: number,
    evalPt: (u: number, v: number) => Vec3Math | null,
    evalNormal: (p: Vec3Math) => Vec3Math,
    uRange: [number, number],
    vRange: [number, number],
  ) => {
    const pos = new Float32Array((uSegs + 1) * (vSegs + 1) * 3);
    const norm = new Float32Array((uSegs + 1) * (vSegs + 1) * 3);
    const valid = new Uint8Array((uSegs + 1) * (vSegs + 1));
    const indices: number[] = [];
    let ptr = 0;
    for (let j = 0; j <= vSegs; j++) {
      const v = vRange[0] + ((vRange[1] - vRange[0]) * j) / vSegs;
      for (let i = 0; i <= uSegs; i++) {
        const u = uRange[0] + ((uRange[1] - uRange[0]) * i) / uSegs;
        const p = evalPt(u, v);
        // Only guard against extreme divergence so triangles cross z = ±zClip cleanly for GPU pixel clipping
        if (p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) && Math.abs(p.x) < 5.5 && Math.abs(p.y) < 5.5 && Math.abs(p.z) < zClip * 4) {
          const t = vec3ToThree(p);
          pos[ptr * 3] = t.x;
          pos[ptr * 3 + 1] = t.y;
          pos[ptr * 3 + 2] = t.z;

          const nRaw = evalNormal(p);
          const nLen = Math.hypot(nRaw.x, nRaw.y, nRaw.z);
          const nt = nLen > 1e-8 ? vec3ToThree({ x: nRaw.x / nLen, y: nRaw.y / nLen, z: nRaw.z / nLen }) : new THREE.Vector3(0, 1, 0);
          norm[ptr * 3] = nt.x;
          norm[ptr * 3 + 1] = nt.y;
          norm[ptr * 3 + 2] = nt.z;
          valid[ptr] = 1;
        }
        ptr++;
      }
    }
    for (let j = 0; j < vSegs; j++) {
      for (let i = 0; i < uSegs; i++) {
        const p0 = j * (uSegs + 1) + i;
        const p1 = p0 + 1;
        const p2 = p0 + uSegs + 1;
        const p3 = p2 + 1;
        if (valid[p0] && valid[p1] && valid[p2] && valid[p3]) {
          indices.push(p0, p1, p3, p0, p3, p2);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, mat.clone());
    mesh.renderOrder = 3;
    g.add(mesh);
    const wire = new THREE.LineSegments(new THREE.WireframeGeometry(geo), wireMat.clone());
    wire.renderOrder = 4;
    g.add(wire);
  };

  const n = Math.max(24, segs);
  const a2 = Math.max(1e-6, a * a);
  const b2 = Math.max(1e-6, b * b);
  const c2 = Math.max(1e-6, c * c);

  if (type === 'ellipsoid') {
    makeParamMesh(
      n,
      Math.round(n * 0.7),
      (u, v) => ({ x: a * Math.sin(v) * Math.cos(u), y: b * Math.sin(v) * Math.sin(u), z: c * Math.cos(v) }),
      (p) => ({ x: p.x / a2, y: p.y / b2, z: p.z / c2 }),
      [0, Math.PI * 2],
      [0, Math.PI],
    );
  } else if (type === 'hyperboloid1') {
    makeParamMesh(
      n,
      Math.round(n * 0.65),
      (u, v) => ({ x: a * Math.cosh(v) * Math.cos(u), y: b * Math.cosh(v) * Math.sin(u), z: c * Math.sinh(v) }),
      (p) => ({ x: p.x / a2, y: p.y / b2, z: -p.z / c2 }),
      [0, Math.PI * 2],
      [-1.45, 1.45],
    );
  } else if (type === 'hyperboloid2') {
    for (const sign of [1, -1] as const) {
      makeParamMesh(
        n,
        Math.round(n * 0.55),
        (u, v) => ({ x: a * Math.sinh(v) * Math.cos(u), y: b * Math.sinh(v) * Math.sin(u), z: sign * c * Math.cosh(v) }),
        (p) => ({ x: p.x / a2, y: p.y / b2, z: -p.z / c2 }),
        [0, Math.PI * 2],
        [0, 1.55],
      );
    }
  } else if (type === 'elliptic_paraboloid') {
    makeParamMesh(
      n,
      Math.round(n * 0.55),
      (u, r) => ({ x: a * r * Math.cos(u), y: b * r * Math.sin(u), z: r * r }),
      (p) => ({ x: (2 * p.x) / a2, y: (2 * p.y) / b2, z: -1 }),
      [0, Math.PI * 2],
      [0, 1.85],
    );
  } else if (type === 'hyperbolic_paraboloid') {
    makeParamMesh(
      n,
      n,
      (x, y) => ({ x, y, z: (x * x) / a2 - (y * y) / b2 }),
      (p) => ({ x: (-2 * p.x) / a2, y: (2 * p.y) / b2, z: 1 }),
      [-2.0, 2.0],
      [-2.0, 2.0],
    );
  } else {
    makeParamMesh(
      n,
      Math.round(n * 0.65),
      (u, z) => {
        const s = z / c;
        return { x: a * s * Math.cos(u), y: b * s * Math.sin(u), z };
      },
      (p) => {
        const nx = p.x / a2;
        const ny = p.y / b2;
        const nz = -p.z / c2;
        return Math.hypot(nx, ny, nz) > 1e-6 ? { x: nx, y: ny, z: nz } : { x: 0, y: 0, z: 1 };
      },
      [0, Math.PI * 2],
      [-2.35, 2.35],
    );
  }

  mat.dispose();
  wireMat.dispose();
  return g;
}

function addCutPlaneMesh(group: THREE.Group, axis: TraceAxis, v0: number, color: number): void {
  const size = 4.2;
  const geo = new THREE.PlaneGeometry(size, size);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  if (axis === 'x') {
    // math x=const -> three Z=const
    mesh.position.copy(mathToThree(v0, 0, 0));
  } else if (axis === 'y') {
    // math y=const -> three X=const
    mesh.rotation.y = Math.PI / 2;
    mesh.position.copy(mathToThree(0, v0, 0));
  } else {
    // math z=const -> three Y=const
    mesh.rotation.x = Math.PI / 2;
    mesh.position.copy(mathToThree(0, 0, v0));
  }
  mesh.renderOrder = 2;
  group.add(mesh);

  const edgeGeo = new THREE.EdgesGeometry(geo);
  const edgeMat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.6, depthWrite: false });
  const edges = new THREE.LineSegments(edgeGeo, edgeMat);
  edges.position.copy(mesh.position);
  edges.rotation.copy(mesh.rotation);
  edges.renderOrder = 5;
  group.add(edges);
}

function addQuadPlane(group: THREE.Group, center: Vec3Math, normal: Vec3Math, size: number, color: number): void {
  const nT = vec3ToThree(normal).normalize();
  const geo = new THREE.PlaneGeometry(size, size);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(vec3ToThree(center));
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), nT);
  mesh.renderOrder = 3;
  group.add(mesh);

  const edge = new THREE.LineSegments(
    new THREE.EdgesGeometry(geo),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.6, depthWrite: false }),
  );
  edge.position.copy(mesh.position);
  edge.quaternion.copy(mesh.quaternion);
  edge.renderOrder = 4;
  group.add(edge);
}

export default function SpaceGeometryQuadricsLab() {
  const { isDark } = useTheme();
  const { isLowRes, triggerInteraction } = useInteractiveQuality(false, 160);
  const sceneCtxRef = useRef<Scene3DContext | null>(null);
  const dynamicRootRef = useRef<THREE.Group | null>(null);

  const [tab, setTab] = useState<LabTab>('quadrics');

  // Tab 1: Quadrics & traces
  const [quadric, setQuadric] = useState<QuadricType>('hyperboloid1');
  const [qa, setQa] = useState(1.1);
  const [qb, setQb] = useState(0.9);
  const [qc, setQc] = useState(1.2);
  const [showX, setShowX] = useState(false);
  const [showY, setShowY] = useState(true);
  const [showZ, setShowZ] = useState(true);
  const [cutX, setCutX] = useState(0.0);
  const [cutY, setCutY] = useState(0.0);
  const [cutZ, setCutZ] = useState(0.6);
  const [activeAxis, setActiveAxis] = useState<TraceAxis>('z');

  // Tab 2: Space relations
  const [relMode, setRelMode] = useState<RelMode>('line_plane');
  const [lineElevDeg, setLineElevDeg] = useState(40);
  const [lineAzDeg, setLineAzDeg] = useState(42);
  const [dihedralDeg, setDihedralDeg] = useState(55);
  const [skewOffset, setSkewOffset] = useState(1.1);
  const [skewTwistDeg, setSkewTwistDeg] = useState(60);

  // Tab 3: Vector operations
  const [vecA, setVecA] = useState<Vec3Math>({ x: 1.8, y: 0.4, z: 0.9 });
  const [vecB, setVecB] = useState<Vec3Math>({ x: 0.3, y: 1.7, z: 0.2 });
  const [vecC, setVecC] = useState<Vec3Math>({ x: 0.6, y: 0.5, z: 1.4 });

  const qMeta = useMemo(() => QUADRIC_LIST.find((q) => q.id === quadric) ?? QUADRIC_LIST[0], [quadric]);
  const traceX = useMemo(() => computeQuadricTrace(quadric, qa, qb, qc, 'x', cutX), [quadric, qa, qb, qc, cutX]);
  const traceY = useMemo(() => computeQuadricTrace(quadric, qa, qb, qc, 'y', cutY), [quadric, qa, qb, qc, cutY]);
  const traceZ = useMemo(() => computeQuadricTrace(quadric, qa, qb, qc, 'z', cutZ), [quadric, qa, qb, qc, cutZ]);
  const activeTrace = activeAxis === 'x' ? traceX : activeAxis === 'y' ? traceY : traceZ;

  const linePlaneRes = useMemo(() => {
    const el = (lineElevDeg * Math.PI) / 180;
    const az = (lineAzDeg * Math.PI) / 180;
    return computeLinePlaneAngle(
      { x: Math.cos(el) * Math.cos(az), y: Math.cos(el) * Math.sin(az), z: Math.sin(el) },
      { x: 0, y: 0, z: 1 },
    );
  }, [lineElevDeg, lineAzDeg]);

  const dihedralRes = useMemo(() => {
    const rad = (dihedralDeg * Math.PI) / 180;
    return computeDihedralAngle(
      { x: 0, y: 0, z: 1 },
      { x: 0, y: -Math.sin(rad), z: Math.cos(rad) },
    );
  }, [dihedralDeg]);

  const skewRes = useMemo(() => {
    const twist = (skewTwistDeg * Math.PI) / 180;
    return computeSkewLinesPerpendicular(
      { x: 0, y: -0.6, z: skewOffset * 0.5 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 0.4, z: -skewOffset * 0.5 },
      { x: Math.cos(twist), y: Math.sin(twist), z: 0 },
    );
  }, [skewOffset, skewTwistDeg]);

  const vecOps = useMemo(() => computeVectorOps3D(vecA, vecB, vecC), [vecA, vecB, vecC]);

  useSceneBridge('space-geometry-quadrics-3d', {
    captureState: () => ({
      tab, quadric, qa, qb, qc, showX, showY, showZ, cutX, cutY, cutZ, activeAxis,
      relMode, lineElevDeg, lineAzDeg, dihedralDeg, skewOffset, skewTwistDeg,
      vecA, vecB, vecC,
    }),
    restoreState: (s) => {
      if (s.tab === 'quadrics' || s.tab === 'relations' || s.tab === 'vectors') setTab(s.tab);
      if (typeof s.quadric === 'string') setQuadric(s.quadric as QuadricType);
      if (typeof s.qa === 'number') setQa(s.qa);
      if (typeof s.qb === 'number') setQb(s.qb);
      if (typeof s.qc === 'number') setQc(s.qc);
      if (typeof s.showX === 'boolean') setShowX(s.showX);
      if (typeof s.showY === 'boolean') setShowY(s.showY);
      if (typeof s.showZ === 'boolean') setShowZ(s.showZ);
      if (typeof s.cutX === 'number') setCutX(s.cutX);
      if (typeof s.cutY === 'number') setCutY(s.cutY);
      if (typeof s.cutZ === 'number') setCutZ(s.cutZ);
      if (s.activeAxis === 'x' || s.activeAxis === 'y' || s.activeAxis === 'z') setActiveAxis(s.activeAxis);
      if (s.relMode === 'line_plane' || s.relMode === 'dihedral' || s.relMode === 'skew') setRelMode(s.relMode);
      if (typeof s.lineElevDeg === 'number') setLineElevDeg(s.lineElevDeg);
      if (typeof s.lineAzDeg === 'number') setLineAzDeg(s.lineAzDeg);
      if (typeof s.dihedralDeg === 'number') setDihedralDeg(s.dihedralDeg);
      if (typeof s.skewOffset === 'number') setSkewOffset(s.skewOffset);
      if (typeof s.skewTwistDeg === 'number') setSkewTwistDeg(s.skewTwistDeg);
      if (s.vecA && typeof s.vecA === 'object') setVecA(s.vecA as Vec3Math);
      if (s.vecB && typeof s.vecB === 'object') setVecB(s.vecB as Vec3Math);
      if (s.vecC && typeof s.vecC === 'object') setVecC(s.vecC as Vec3Math);
    },
  });

  const rebuildScene = useCallback(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (dynamicRootRef.current) {
      ctx.userRoot.remove(dynamicRootRef.current);
      disposeObject3D(dynamicRootRef.current);
    }

    const root = new THREE.Group();
    root.add(buildMathZUpAxes(isDark, { length: 2.35, showNegative: true }));

    if (tab === 'quadrics') {
      const segs = isLowRes ? 22 : 42;
      root.add(buildQuadricSurfaceMesh(quadric, qa, qb, qc, segs, isDark));
      if (showX) {
        addCutPlaneMesh(root, 'x', cutX, 0xef4444);
        for (const poly of traceX.polylines3D) {
          if (poly.length === 1) addMathPoint3D(root, poly[0], 0xef4444, 0.08);
          else addTubePolyline3D(root, poly, 0xef4444, 0.032, 16);
        }
      }
      if (showY) {
        addCutPlaneMesh(root, 'y', cutY, 0x10b981);
        for (const poly of traceY.polylines3D) {
          if (poly.length === 1) addMathPoint3D(root, poly[0], 0x10b981, 0.08);
          else addTubePolyline3D(root, poly, 0x10b981, 0.032, 16);
        }
      }
      if (showZ) {
        addCutPlaneMesh(root, 'z', cutZ, 0xf59e0b);
        for (const poly of traceZ.polylines3D) {
          if (poly.length === 1) addMathPoint3D(root, poly[0], 0xf59e0b, 0.08);
          else addTubePolyline3D(root, poly, 0xf59e0b, 0.034, 16);
        }
      }
    } else if (tab === 'relations') {
      if (relMode === 'line_plane') {
        addQuadPlane(root, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 4.0, isDark ? 0x38bdf8 : 0x2563eb);
        const len = 1.9;
        const tip = vScale(linePlaneRes.lineUnit, len);
        const foot = vScale(linePlaneRes.foot, len);
        addSafeArrow3D(root, { x: 0, y: 0, z: 0 }, linePlaneRes.lineUnit, len, 0xe11d48);
        addSafeArrow3D(root, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 1.5, 0x059669);
        addDashedLine3D(root, { x: 0, y: 0, z: 0 }, foot, 0xd97706, 0.08, 0.05, 0.95);
        addDashedLine3D(root, tip, foot, 0x64748b, 0.07, 0.05, 0.9);
        if (Math.hypot(foot.x, foot.y, foot.z) > 0.12 && Math.abs(tip.z) > 0.12) {
          addRightAngleMarker3D(root, foot, vScale(foot, -1), { x: 0, y: 0, z: 1 }, 0.2, 0x64748b);
        }
        addAngleArc3D(
          root,
          { x: 0, y: 0, z: 0 },
          linePlaneRes.projUnit,
          linePlaneRes.lineUnit,
          0.95,
          0xd97706,
          { label: `θ = ${formatDegBadgeLabel(linePlaneRes.angleRad)}`, isDark, fillOpacity: 0.28, labelOffsetScale: 1.38 },
        );
        const nLbl = create3DPillLabelSprite('法向量 n', { worldHeight: 0.28, textColor: isDark ? '#6ee7b7' : '#047857', bgColor: isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.94)', borderColor: '#10b981' });
        nLbl.position.copy(mathToThree(0, 0, 1.72));
        root.add(nLbl);
      } else if (relMode === 'dihedral') {
        addQuadPlane(root, { x: 0, y: 0, z: 0 }, dihedralRes.n1Unit, 3.6, isDark ? 0x38bdf8 : 0x2563eb);
        addQuadPlane(root, { x: 0, y: 0, z: 0 }, dihedralRes.n2Unit, 3.6, 0xf59e0b);
        addTubePolyline3D(
          root,
          [vScale(dihedralRes.edgeDir, -2.0), vScale(dihedralRes.edgeDir, 2.0)],
          isDark ? 0xf8fafc : 0x0f172a,
          0.025,
          15,
        );
        addSafeArrow3D(root, { x: 0, y: 0, z: 0 }, dihedralRes.ray1, 1.45, 0x2563eb);
        addSafeArrow3D(root, { x: 0, y: 0, z: 0 }, dihedralRes.ray2, 1.45, 0xd97706);
        addRightAngleMarker3D(root, { x: 0, y: 0, z: 0 }, dihedralRes.edgeDir, dihedralRes.ray1, 0.2, 0x2563eb);
        addRightAngleMarker3D(root, { x: 0, y: 0, z: 0 }, dihedralRes.edgeDir, dihedralRes.ray2, 0.2, 0xd97706);
        addAngleArc3D(
          root,
          { x: 0, y: 0, z: 0 },
          dihedralRes.ray1,
          dihedralRes.ray2,
          0.92,
          0xe11d48,
          { label: `θ = ${formatDegBadgeLabel(degToRad(dihedralDeg))}`, isDark, fillOpacity: 0.3 },
        );
      } else {
        const twist = (skewTwistDeg * Math.PI) / 180;
        const d1 = { x: 1, y: 0, z: 0 };
        const d2 = { x: Math.cos(twist), y: Math.sin(twist), z: 0 };
        const p1 = { x: 0, y: -0.6, z: skewOffset * 0.5 };
        const p2 = { x: 0, y: 0.4, z: -skewOffset * 0.5 };
        addTubePolyline3D(root, [vAdd(p1, vScale(d1, -2.0)), vAdd(p1, vScale(d1, 2.0))], 0x2563eb, 0.03, 14);
        addTubePolyline3D(root, [vAdd(p2, vScale(d2, -2.0)), vAdd(p2, vScale(d2, 2.0))], 0xd97706, 0.03, 14);
        addTubePolyline3D(root, [skewRes.q1, skewRes.q2], 0xe11d48, 0.038, 17);
        addMathPoint3D(root, skewRes.q1, 0xe11d48, 0.075, 19);
        addMathPoint3D(root, skewRes.q2, 0xe11d48, 0.075, 19);
        if (skewRes.distance > 0.15) {
          addRightAngleMarker3D(root, skewRes.q1, d1, skewRes.perpUnit, 0.2, 0x2563eb);
          addRightAngleMarker3D(root, skewRes.q2, d2, vScale(skewRes.perpUnit, -1), 0.2, 0xd97706);
        }
        const dLbl = create3DPillLabelSprite(`d = ${formatCleanFixed(skewRes.distance, 2)}`, {
          worldHeight: 0.3,
          textColor: isDark ? '#fecdd3' : '#be123c',
          bgColor: isDark ? 'rgba(136,19,55,0.9)' : 'rgba(255,241,242,0.95)',
          borderColor: '#e11d48',
        });
        dLbl.position.copy(vec3ToThree(vScale(vAdd(skewRes.q1, skewRes.q2), 0.5)).add(new THREE.Vector3(0.28, 0, 0.15)));
        root.add(dLbl);
      }
    } else {
      // Vector dot, cross & scalar triple product
      const O = { x: 0, y: 0, z: 0 };
      const la = Math.hypot(vecA.x, vecA.y, vecA.z);
      const lb = Math.hypot(vecB.x, vecB.y, vecB.z);
      const lc = Math.hypot(vecC.x, vecC.y, vecC.z);
      addSafeArrow3D(root, O, vecA, la, 0xe11d48);
      addSafeArrow3D(root, O, vecB, lb, 0x2563eb);
      addSafeArrow3D(root, O, vecC, lc, 0xd97706);

      // Cross product vector (scaled softly if huge so it stays in frame)
      const cxLen = Math.hypot(vecOps.crossAB.x, vecOps.crossAB.y, vecOps.crossAB.z);
      const drawCrossLen = Math.min(2.6, cxLen * 0.65);
      addSafeArrow3D(root, O, vecOps.crossAB, drawCrossLen, 0x10b981);

      // Dot product projection + parallel ruler + bold drop line + right angle (guarded against zero projection / orthogonal basis)
      const projLen = Math.hypot(vecOps.projAB.x, vecOps.projAB.y, vecOps.projAB.z);
      const dropVec: Vec3Math = {
        x: vecA.x - vecOps.projAB.x,
        y: vecA.y - vecOps.projAB.y,
        z: vecA.z - vecOps.projAB.z,
      };
      const dropLen = Math.hypot(dropVec.x, dropVec.y, dropVec.z);
      if (lb > 1e-3 && projLen > 1e-3) {
        // Thick high-contrast magenta/violet projection segment clearly wider than blue b arrow
        addTubePolyline3D(root, [O, vecOps.projAB], 0xc026d3, 0.052, 22, 1, false);
        addMathPoint3D(root, O, 0xc026d3, 0.055, 23);
        addMathPoint3D(root, vecOps.projAB, 0xc026d3, 0.085, 24);

        // Compute outward unit direction in the a–b plane pointing away from a for ruler & pill
        const outDir: Vec3Math = dropLen > 1e-3 ? vScale(vNorm(dropVec), -1) : { x: 0, y: 0, z: -1 };
        const rulerOffset = vScale(outDir, 0.24);
        const rStart = vAdd(O, rulerOffset);
        const rEnd = vAdd(vecOps.projAB, rulerOffset);
        const rMid = vScale(vAdd(rStart, rEnd), 0.5);
        addTubePolyline3D(root, [rStart, rEnd], 0xa21caf, 0.014, 21, 0.95, false);
        addTubePolyline3D(root, [O, vAdd(O, vScale(outDir, 0.3))], 0xa21caf, 0.012, 21, 0.85, false);
        addTubePolyline3D(root, [vecOps.projAB, vAdd(vecOps.projAB, vScale(outDir, 0.3))], 0xa21caf, 0.012, 21, 0.85, false);

        const projLblPos = vAdd(rMid, vScale(outDir, 0.44));
        addDashedLine3D(root, rMid, projLblPos, 0xa21caf, 0.05, 0.035, 0.85, 21, false);
        const projLbl = create3DPillLabelSprite('投影', {
          compact: true,
          worldHeight: 0.20,
          textColor: isDark ? '#f5d0fe' : '#86198f',
          bgColor: isDark ? 'rgba(74,4,78,0.92)' : 'rgba(253,244,255,0.96)',
          borderColor: '#a21caf',
          renderOrder: 999,
        });
        projLbl.position.copy(vec3ToThree(projLblPos));
        root.add(projLbl);

        if (projLen > 0.1 && dropLen > 0.12 && lb > 0.1) {
          addDashedLine3D(root, vecA, vecOps.projAB, 0x7e22ce, 0.09, 0.05, 0.96, 22, false);
          addRightAngleMarker3D(root, vecOps.projAB, dropVec, vNorm(vecB), 0.28, 0x9333ea, false, 0.28);
        }
      }

      addAngleArc3D(root, O, vecA, vecB, 0.88, 0x7c3aed, {
        label: `θ = ${formatDegBadgeLabel(vecOps.angleRad)}`,
        compactLabel: true,
        labelWorldHeight: 0.21,
        labelOffsetScale: 1.78,
        showLeader: true,
        depthTest: false,
        sectorRenderOrder: 15,
        arcRenderOrder: 17,
        arcLineRadius: 0.018,
        isDark,
        fillOpacity: 0.34,
      });

      // Base parallelogram spanned by a, b
      const ab = vAdd(vecA, vecB);
      const pGeo = new THREE.BufferGeometry();
      const pv = [O, vecA, ab, O, ab, vecB].flatMap((p) => {
        const t = vec3ToThree(p);
        return [t.x, t.y, t.z];
      });
      pGeo.setAttribute('position', new THREE.Float32BufferAttribute(pv, 3));
      pGeo.computeVertexNormals();
      const pMesh = new THREE.Mesh(
        pGeo,
        new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false }),
      );
      pMesh.renderOrder = 3;
      root.add(pMesh);

      // Parallelepiped volume wireframe + translucent faces
      const ac = vAdd(vecA, vecC);
      const bc = vAdd(vecB, vecC);
      const abc = vAdd(ab, vecC);
      const edges: Array<[Vec3Math, Vec3Math]> = [
        [O, vecC], [vecA, ac], [vecB, bc], [ab, abc],
        [vecC, ac], [ac, abc], [abc, bc], [bc, vecC],
      ];
      for (const [u, v] of edges) {
        addDashedLine3D(root, u, v, 0xd97706, 0.08, 0.05, 0.72, 10);
      }

      // Vector pill labels
      const addVL = (txt: string, p: Vec3Math, col: string) => {
        const sp = create3DPillLabelSprite(txt, { worldHeight: 0.27, textColor: isDark ? '#f8fafc' : col, bgColor: isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.94)', borderColor: col });
        sp.position.copy(vec3ToThree(p));
        root.add(sp);
      };
      addVL('a', vScale(vecA, 1.12), '#e11d48');
      addVL('b', vScale(vecB, 1.12), '#2563eb');
      addVL('c', vScale(vecC, 1.12), '#d97706');
      if (cxLen > 0.1) addVL('a×b', vScale(vNorm(vecOps.crossAB), drawCrossLen + 0.22), '#10b981');
    }

    dynamicRootRef.current = root;
    ctx.userRoot.add(root);
  }, [isDark, isLowRes, tab, quadric, qa, qb, qc, showX, showY, showZ, cutX, cutY, cutZ, traceX, traceY, traceZ, relMode, linePlaneRes, dihedralRes, dihedralDeg, skewOffset, skewTwistDeg, skewRes, vecA, vecB, vecC, vecOps]);

  const rebuildSceneRef = useRef(rebuildScene);
  rebuildSceneRef.current = rebuildScene;

  useEffect(() => {
    rebuildScene();
  }, [rebuildScene]);

  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    const camPos = tab === 'vectors' ? VECTORS_CAM : DEFAULT_CAM;
    const tgt = tab === 'vectors' ? VECTORS_TARGET : DEFAULT_TARGET;
    ctx.camera.position.set(camPos[0], camPos[1], camPos[2]);
    ctx.controls.target.set(tgt[0], tgt[1], tgt[2]);
    ctx.controls.update();
  }, [tab]);

  const handleMountScene = useCallback((ctx: Scene3DContext) => {
    sceneCtxRef.current = ctx;
    rebuildSceneRef.current();
    return () => {
      if (dynamicRootRef.current) {
        ctx.userRoot.remove(dynamicRootRef.current);
        disposeObject3D(dynamicRootRef.current);
        dynamicRootRef.current = null;
      }
      sceneCtxRef.current = null;
    };
  }, []);

  const drawTrace2D = useCallback(
    (_ctx: CanvasRenderingContext2D, _vp: Viewport2D, helpers: DrawHelpers, _w: number, _h: number, showGrid: boolean) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: activeTrace.axisLabels2D[0], yLabel: '' });
      const yAxisScreen = helpers.toScreen(0, 0).x;
      const yLabelX = Math.max(18, yAxisScreen - 20);
      helpers.drawScreenLabel(activeTrace.axisLabels2D[1], yLabelX, 58, theme.axis, {
        font: MATH_CANVAS_FONT(12, 'bold'),
        bg: true,
      });
      const col = activeAxis === 'x' ? '#ef4444' : activeAxis === 'y' ? '#10b981' : '#f59e0b';
      for (const poly of activeTrace.polylines2D) {
        if (poly.length === 1) helpers.drawPoint(poly[0].x, poly[0].y, col, 6, theme.background, 2);
        else helpers.drawPolyline(poly, col, 2.7);
      }
    },
    [activeTrace, activeAxis],
  );

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            {(
              [
                { id: 'quadrics', label: '二次曲面截痕法' },
                { id: 'relations', label: '空间线面关系' },
                { id: 'vectors', label: '向量点乘·叉乘·混合积' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  tab === t.id ? 'bg-[var(--accent)] text-white shadow-sm' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="relative flex min-h-[380px] flex-1">
            <div className="relative min-w-0 flex-1">
              <Scene3D
                isDark={isDark}
                showAxes={false}
                showGrid={false}
                initialCameraPosition={DEFAULT_CAM}
                initialTarget={[0, 0.25, 0]}
                onMountScene={handleMountScene}
              />
            </div>
            {tab === 'quadrics' && (
              <div className="hidden w-[244px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] sm:flex">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  <span className="truncate">2D 截痕（{activeAxis} = {formatCleanFixed(activeTrace.v0, 1)}）</span>
                  <span
                    className="shrink-0 whitespace-nowrap rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-semibold"
                    style={{ color: activeAxis === 'x' ? '#ef4444' : activeAxis === 'y' ? '#10b981' : '#f59e0b' }}
                  >
                    {activeTrace.kindLabel}
                  </span>
                </div>
                <div className="relative min-h-[200px] flex-1">
                  <Canvas2D initialViewport={TRACE_VP} isDark={isDark} onDraw={drawTrace2D} showCoords={false} testId="quadric-trace-2d" />
                </div>
              </div>
            )}
          </div>
        </div>
      }
      controls={
        tab === 'quadrics' ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              {QUADRIC_LIST.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => { setQuadric(q.id); setQa(q.defaultA); setQb(q.defaultB); setQc(q.defaultC); }}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                    quadric === q.id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>
            <SliderControl id="q-a" label="参数 a" symbol="a" value={qa} min={0.4} max={2.2} step={0.1} valueLabel={qa.toFixed(1)} onChange={(v) => { triggerInteraction(); setQa(v); }} />
            <SliderControl id="q-b" label="参数 b" symbol="b" value={qb} min={0.4} max={2.2} step={0.1} valueLabel={qb.toFixed(1)} onChange={(v) => { triggerInteraction(); setQb(v); }} />
            {qMeta.usesC && <SliderControl id="q-c" label="参数 c" symbol="c" value={qc} min={0.4} max={2.2} step={0.1} valueLabel={qc.toFixed(1)} onChange={(v) => { triggerInteraction(); setQc(v); }} />}
            <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
              {([
                { axis: 'x' as const, label: '切面 x = x₀', on: showX, setOn: setShowX, val: cutX, setVal: setCutX, col: '#ef4444' },
                { axis: 'y' as const, label: '切面 y = y₀', on: showY, setOn: setShowY, val: cutY, setVal: setCutY, col: '#10b981' },
                { axis: 'z' as const, label: '切面 z = z₀', on: showZ, setOn: setShowZ, val: cutZ, setVal: setCutZ, col: '#f59e0b' },
              ]).map((row) => (
                <div key={row.axis} className="space-y-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <label className="flex cursor-pointer items-center gap-1.5 font-medium">
                      <input type="checkbox" checked={row.on} onChange={(e) => { row.setOn(e.target.checked); if (e.target.checked) setActiveAxis(row.axis); }} className="accent-[var(--accent)]" />
                      <span style={{ color: row.col }}>{row.label}</span>
                    </label>
                    <button type="button" onClick={() => setActiveAxis(row.axis)} className={`rounded px-1.5 py-0.5 text-[10px] ${activeAxis === row.axis ? 'bg-[var(--accent)] text-white' : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'}`}>
                      2D 小窗
                    </button>
                  </div>
                  {row.on && <SliderControl id={`cut-${row.axis}`} label={`${row.axis}₀`} value={row.val} min={-2.0} max={2.0} step={0.1} valueLabel={formatCleanFixed(row.val, 1)} accentColor={row.col} onChange={(v) => { setActiveAxis(row.axis); row.setVal(v); }} />}
                </div>
              ))}
            </div>
          </>
        ) : tab === 'relations' ? (
          <>
            <div className="grid grid-cols-3 gap-1">
              {([
                { id: 'line_plane' as const, label: '线面角' },
                { id: 'dihedral' as const, label: '二面角' },
                { id: 'skew' as const, label: '异面公垂线' },
              ]).map((m) => (
                <button key={m.id} type="button" onClick={() => setRelMode(m.id)} className={`rounded-lg border px-1.5 py-1 text-[11px] font-medium ${relMode === m.id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'}`}>
                  {m.label}
                </button>
              ))}
            </div>
            {relMode === 'line_plane' && (
              <>
                <SliderControl id="lp-el" label="线面仰角" symbol="θ" value={lineElevDeg} min={5} max={85} step={5} valueLabel={formatDegBadgeLabel(degToRad(lineElevDeg))} valueExtra={<MathFormula latex={formatDegAndRadLatex(degToRad(lineElevDeg))} className="text-[11px]" />} onChange={setLineElevDeg} />
                <SliderControl id="lp-az" label="方位角" symbol="α" value={lineAzDeg} min={0} max={360} step={5} valueLabel={formatDegBadgeLabel(degToRad(lineAzDeg))} valueExtra={<MathFormula latex={formatDegAndRadLatex(degToRad(lineAzDeg))} className="text-[11px]" />} onChange={setLineAzDeg} />
              </>
            )}
            {relMode === 'dihedral' && (
              <SliderControl id="dh-ang" label="二面角" symbol="θ" value={dihedralDeg} min={5} max={90} step={5} valueLabel={formatDegBadgeLabel(degToRad(dihedralDeg))} valueExtra={<MathFormula latex={formatDegAndRadLatex(degToRad(dihedralDeg))} className="text-[11px]" />} onChange={setDihedralDeg} />
            )}
            {relMode === 'skew' && (
              <>
                <SliderControl id="sk-off" label="垂直间距" symbol="d" value={skewOffset} min={0} max={2.0} step={0.1} valueLabel={formatCleanFixed(skewOffset, 1)} onChange={setSkewOffset} />
                <SliderControl id="sk-tw" label="夹角" symbol="α" value={skewTwistDeg} min={0} max={90} step={5} valueLabel={formatDegBadgeLabel(degToRad(skewTwistDeg))} valueExtra={<MathFormula latex={formatDegAndRadLatex(degToRad(skewTwistDeg))} className="text-[11px]" />} onChange={setSkewTwistDeg} />
              </>
            )}
          </>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1">
              <button type="button" onClick={() => { setVecA({ x: 1.8, y: 0.4, z: 0.9 }); setVecB({ x: 0.3, y: 1.7, z: 0.2 }); setVecC({ x: 0.6, y: 0.5, z: 1.4 }); }} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[10px]">一般立体</button>
              <button type="button" onClick={() => { setVecA({ x: 1.8, y: 0, z: 0 }); setVecB({ x: 0, y: 1.6, z: 0 }); setVecC({ x: 0, y: 0, z: 1.5 }); }} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[10px]">正交基</button>
              <button type="button" onClick={() => { setVecA({ x: 1.6, y: 0.4, z: 0 }); setVecB({ x: 0.3, y: 1.5, z: 0 }); setVecC({ x: 1.1, y: 1.1, z: 0 }); }} className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-700 dark:text-amber-300">共面退化</button>
            </div>
            <SliderControl id="va-z" label="向量 a 分量" symbol={<>a<sub>z</sub></>} value={vecA.z} min={-1.8} max={1.8} step={0.1} valueLabel={formatCleanFixed(vecA.z, 1)} accentColor="#e11d48" onChange={(z) => setVecA((p) => ({ ...p, z }))} />
            <SliderControl id="vb-y" label="向量 b 分量" symbol={<>b<sub>y</sub></>} value={vecB.y} min={-2.0} max={2.0} step={0.1} valueLabel={formatCleanFixed(vecB.y, 1)} accentColor="#2563eb" onChange={(y) => setVecB((p) => ({ ...p, y }))} />
            <SliderControl id="vc-z" label="向量 c 分量" symbol={<>c<sub>z</sub></>} value={vecC.z} min={-1.8} max={1.8} step={0.1} valueLabel={formatCleanFixed(vecC.z, 1)} accentColor="#d97706" onChange={(z) => setVecC((p) => ({ ...p, z }))} />
          </div>
        )
      }
      formulas={
        tab === 'quadrics' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={qMeta.eqLatex} displayMode />
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 space-y-1">
              <div className="text-[10px] font-medium text-[var(--text-muted)]">当前截痕（{activeAxis} = {formatCleanFixed(activeTrace.v0, 2)}）· {activeTrace.kindLabel}</div>
              <MathFormula latex={activeTrace.eqLatex} displayMode />
            </div>
          </div>
        ) : tab === 'relations' ? (
          <div className="space-y-2 text-xs">
            {relMode === 'line_plane' && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                <MathFormula latex={`\\sin\\theta = \\frac{|\\mathbf{d}\\cdot\\mathbf{n}|}{\\|\\mathbf{d}\\|\\|\\mathbf{n}\\|} = ${formatCleanFixed(Math.sin(linePlaneRes.angleRad), 3)}`} displayMode />
                <MathFormula latex={`\\theta = ${formatDegAndRadLatex(linePlaneRes.angleRad)}`} displayMode />
              </div>
            )}
            {relMode === 'dihedral' && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                <MathFormula latex={`\\cos\\theta = \\frac{|\\mathbf{n}_1\\cdot\\mathbf{n}_2|}{\\|\\mathbf{n}_1\\|\\|\\mathbf{n}_2\\|} = ${formatCleanFixed(Math.cos(dihedralRes.angleRad), 3)}`} displayMode />
                <MathFormula latex={`\\theta = ${formatDegAndRadLatex(degToRad(dihedralDeg))}`} displayMode />
              </div>
            )}
            {relMode === 'skew' && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 space-y-1">
                <MathFormula latex={`d = \\frac{|(\\mathbf{p}_2-\\mathbf{p}_1)\\cdot(\\mathbf{d}_1\\times\\mathbf{d}_2)|}{\\|\\mathbf{d}_1\\times\\mathbf{d}_2\\|} = ${formatCleanFixed(skewRes.distance, 3)}`} displayMode />
                <div className="text-center text-[10px] text-[var(--text-secondary)]">
                  {skewRes.kind === 'parallel' ? '两直线平行' : skewRes.kind === 'intersecting' ? '两直线相交（距离为 0）' : '异面直线公垂线两垂足均满足 90° 正交'}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 space-y-1">
              <MathFormula latex={`\\mathbf{a}\\cdot\\mathbf{b} = ${formatCleanFixed(vecOps.dot, 3)}`} displayMode />
              <MathFormula latex={`S = \\|\\mathbf{a}\\times\\mathbf{b}\\| = ${formatCleanFixed(vecOps.parallelogramArea, 3)}`} displayMode />
              <MathFormula latex={`(\\mathbf{a}\\times\\mathbf{b})\\cdot\\mathbf{c} = ${formatCleanFixed(vecOps.tripleProduct, 3)}`} displayMode />
              <MathFormula latex={`V = ${formatCleanFixed(vecOps.parallelepipedVolume, 3)}`} displayMode />
            </div>
            {vecOps.isCoplanar && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
                混合积为 0：三向量共面，平行六面体退化扁平！
              </div>
            )}
          </div>
        )
      }
      intuition={<p>统一采用同济版右手 <strong>Z 轴朝上</strong>坐标系。截痕法用正交平面切开曲面还原三维结构；叉乘遵循右手定则垂直于基平面，混合积衡量三向量张成六面体的有向体积。</p>}
    />
  );
}
