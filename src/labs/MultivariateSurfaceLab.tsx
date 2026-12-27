import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RotateCcw } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { AutoParamSliders, FormulaInput, useAutoParams } from '../components/FormulaInput';
import { useInteractiveQuality } from '../hooks/useQualityThrottle';
import { Scene3D, type Scene3DContext } from '../engines/scene3d/Scene3D';
import { disposeObject3D } from '../engines/scene3d/dispose';
import { create3DAxisLabelSprite } from '../engines/scene3d/labelSprite';
import { createMathZClipPlanes } from '../engines/scene3d/mathZUp';
import {
  numericalPartialX,
  numericalPartialY,
  parseExpression,
} from '../math/expression';
import {
  SURFACE_FUNCTIONS,
  computeSurfaceState,
  generateContourSegments,
  getSurfaceFunction,
  sampleHeightColor,
  type SurfaceFunctionDef,
  type SurfaceState,
} from '../math/multivariate';

const BOTTOM_PLANE_Y = -1.3;

function toThree(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, z, -y);
}

function addSafeArrow(
  group: THREE.Group,
  dirThree: THREE.Vector3,
  originThree: THREE.Vector3,
  length: number,
  color: number,
  dotRadius = 0.045,
): void {
  const dirLen = dirThree.length();
  if (!Number.isFinite(dirLen) || dirLen <= 1e-4 || !Number.isFinite(length) || length <= 1e-4) {
    const dotGeo = new THREE.SphereGeometry(dotRadius, 12, 12);
    const dotMat = new THREE.MeshBasicMaterial({ color });
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.position.copy(originThree);
    group.add(dot);
    return;
  }
  const unitDir = dirThree.clone().divideScalar(dirLen);
  const headLength = Math.min(0.18, length * 0.35);
  const headWidth = headLength * 0.55;
  group.add(new THREE.ArrowHelper(unitDir, originThree, length, color, headLength, headWidth));
}

function buildCustomAxes(isDark: boolean): THREE.Group {
  const group = new THREE.Group();
  const len = 2.45;
  const origin = new THREE.Vector3(0, 0, 0);

  // Math (x, y, z) -> Three (x, z, -y)
  addSafeArrow(group, new THREE.Vector3(1, 0, 0), origin, len, 0xef4444);
  addSafeArrow(group, new THREE.Vector3(0, 0, -1), origin, len, 0x10b981);
  addSafeArrow(group, new THREE.Vector3(0, 1, 0), origin, len, 0x3b82f6);

  const halo = isDark ? 'rgba(11,18,32,0.92)' : 'rgba(244,247,251,0.92)';
  const lx = create3DAxisLabelSprite('X', { color: isDark ? '#fca5a5' : '#dc2626', haloColor: halo });
  lx.position.set(len + 0.24, 0, 0);
  const ly = create3DAxisLabelSprite('Y', { color: isDark ? '#6ee7b7' : '#059669', haloColor: halo });
  ly.position.set(0, 0, -(len + 0.24));
  const lz = create3DAxisLabelSprite('Z', { color: isDark ? '#93c5fd' : '#2563eb', haloColor: halo });
  lz.position.set(0, len + 0.24, 0);

  group.add(lx, ly, lz);
  return group;
}

function createHeatmapTexture(fn: SurfaceFunctionDef): THREE.CanvasTexture {
  const res = 128;
  const canvas = document.createElement('canvas');
  canvas.width = res;
  canvas.height = res;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(res, res);
    const [zMin, zMax] = fn.zRange;
    const span = Math.max(1e-6, zMax - zMin);
    const half = fn.domainHalf;

    for (let py = 0; py < res; py++) {
      // PlaneGeometry rotated -PI/2 around X: top row (py=0) -> v=1 -> math +y
      const mathY = half - (py / (res - 1)) * (2 * half);
      for (let px = 0; px < res; px++) {
        const mathX = -half + (px / (res - 1)) * (2 * half);
        const z = fn.f(mathX, mathY);
        const [r, g, b] = sampleHeightColor((z - zMin) / span);
        const idx = (py * res + px) * 4;
        img.data[idx] = Math.round(r * 255);
        img.data[idx + 1] = Math.round(g * 255);
        img.data[idx + 2] = Math.round(b * 255);
        img.data[idx + 3] = 215;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function buildSurfaceAndFieldGroup(
  fn: SurfaceFunctionDef,
  isDark: boolean,
  showGradField: boolean,
  gridSegs: number,
  contourRes: number,
): THREE.Group {
  const group = new THREE.Group();
  group.add(buildCustomAxes(isDark));

  const half = fn.domainHalf;
  const size = half * 2;
  const [zMin, zMax] = fn.zRange;
  const zSpan = Math.max(1e-6, zMax - zMin);

  // 1. Vertex-colored surface mesh with GPU local clipping planes & exact smooth analytical normals
  const zClip = 2.35;
  const clipPlanes = createMathZClipPlanes(-zClip, zClip);
  const vertexCount = (gridSegs + 1) * (gridSegs + 1);
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const validVert = new Uint8Array(vertexCount);
  const indices: number[] = [];

  let ptr = 0;
  for (let j = 0; j <= gridSegs; j++) {
    const mathY = -half + (j / gridSegs) * size;
    for (let i = 0; i <= gridSegs; i++) {
      const mathX = -half + (i / gridSegs) * size;
      const rawZ = fn.f(mathX, mathY);
      const isOk = Number.isFinite(rawZ) && Math.abs(rawZ) <= zClip * 4;
      validVert[ptr] = isOk ? 1 : 0;
      const mathZ = isOk ? rawZ : 0;
      const p = toThree(mathX, mathY, mathZ);
      positions[ptr * 3] = p.x;
      positions[ptr * 3 + 1] = p.y;
      positions[ptr * 3 + 2] = p.z;

      const fx = isOk ? fn.fx(mathX, mathY) : 0;
      const fy = isOk ? fn.fy(mathX, mathY) : 0;
      if (Number.isFinite(fx) && Number.isFinite(fy)) {
        const invN = 1 / Math.hypot(fx, fy, 1);
        const nt = toThree(-fx * invN, -fy * invN, invN);
        normals[ptr * 3] = nt.x;
        normals[ptr * 3 + 1] = nt.y;
        normals[ptr * 3 + 2] = nt.z;
      } else {
        normals[ptr * 3] = 0;
        normals[ptr * 3 + 1] = 1;
        normals[ptr * 3 + 2] = 0;
      }

      const [r, g, b] = sampleHeightColor((mathZ - zMin) / zSpan);
      colors[ptr * 3] = r;
      colors[ptr * 3 + 1] = g;
      colors[ptr * 3 + 2] = b;
      ptr++;
    }
  }

  for (let j = 0; j < gridSegs; j++) {
    for (let i = 0; i < gridSegs; i++) {
      const a = j * (gridSegs + 1) + i;
      const b = a + 1;
      const c = a + (gridSegs + 1);
      const d = c + 1;
      if (validVert[a] && validVert[b] && validVert[c] && validVert[d]) {
        indices.push(a, b, d, a, d, c);
      }
    }
  }

  const surfGeo = new THREE.BufferGeometry();
  surfGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  surfGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  surfGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  surfGeo.setIndex(indices);

  const surfMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.06,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9,
    clippingPlanes: clipPlanes,
  });
  group.add(new THREE.Mesh(surfGeo, surfMat));

  // Subtle surface iso-parameter grid lines (GPU-clipped identically to the surface)
  const wireVerts: number[] = [];
  const lineStep = 8;
  for (let j = 0; j <= gridSegs; j += lineStep) {
    const mathY = -half + (j / gridSegs) * size;
    for (let i = 0; i < gridSegs; i++) {
      const x0 = -half + (i / gridSegs) * size;
      const x1 = -half + ((i + 1) / gridSegs) * size;
      const z0 = fn.f(x0, mathY);
      const z1 = fn.f(x1, mathY);
      if (!Number.isFinite(z0) || !Number.isFinite(z1) || Math.abs(z0) > zClip * 4 || Math.abs(z1) > zClip * 4) continue;
      const p0 = toThree(x0, mathY, z0 + 0.004);
      const p1 = toThree(x1, mathY, z1 + 0.004);
      wireVerts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
    }
  }
  for (let i = 0; i <= gridSegs; i += lineStep) {
    const mathX = -half + (i / gridSegs) * size;
    for (let j = 0; j < gridSegs; j++) {
      const y0 = -half + (j / gridSegs) * size;
      const y1 = -half + ((j + 1) / gridSegs) * size;
      const z0 = fn.f(mathX, y0);
      const z1 = fn.f(mathX, y1);
      if (!Number.isFinite(z0) || !Number.isFinite(z1) || Math.abs(z0) > zClip * 4 || Math.abs(z1) > zClip * 4) continue;
      const p0 = toThree(mathX, y0, z0 + 0.004);
      const p1 = toThree(mathX, y1, z1 + 0.004);
      wireVerts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
    }
  }
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wireVerts, 3));
  const wireMat = new THREE.LineBasicMaterial({
    color: isDark ? 0x0f172a : 0x1e293b,
    transparent: true,
    opacity: isDark ? 0.32 : 0.18,
    clippingPlanes: clipPlanes,
  });
  group.add(new THREE.LineSegments(wireGeo, wireMat));

  // 2. Bottom heatmap plane at y_three = BOTTOM_PLANE_Y
  const heatmapTex = createHeatmapTexture(fn);
  const baseGeo = new THREE.PlaneGeometry(size, size);
  baseGeo.rotateX(-Math.PI / 2);
  const baseMat = new THREE.MeshBasicMaterial({
    map: heatmapTex,
    transparent: true,
    opacity: isDark ? 0.42 : 0.32,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.position.y = BOTTOM_PLANE_Y;
  group.add(baseMesh);

  // Marching Squares contour lines on the bottom plane
  const contourVerts: number[] = [];
  for (const level of fn.contourLevels) {
    const segs = generateContourSegments(fn, level, contourRes);
    for (const s of segs) {
      const p1 = toThree(s.x1, s.y1, BOTTOM_PLANE_Y + 0.01);
      const p2 = toThree(s.x2, s.y2, BOTTOM_PLANE_Y + 0.01);
      contourVerts.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    }
  }
  if (contourVerts.length > 0) {
    const contourGeo = new THREE.BufferGeometry();
    contourGeo.setAttribute('position', new THREE.Float32BufferAttribute(contourVerts, 3));
    const contourMat = new THREE.LineBasicMaterial({
      color: isDark ? 0xe2e8f0 : 0x1e293b,
      transparent: true,
      opacity: 0.72,
    });
    group.add(new THREE.LineSegments(contourGeo, contourMat));
  }

  // Sparse 2D gradient vector field on the bottom plane
  if (showGradField) {
    const samples = 7;
    for (let j = 0; j < samples; j++) {
      const gy = -half * 0.8 + (j / (samples - 1)) * (half * 1.6);
      for (let i = 0; i < samples; i++) {
        const gx = -half * 0.8 + (i / (samples - 1)) * (half * 1.6);
        const fx = fn.fx(gx, gy);
        const fy = fn.fy(gx, gy);
        const norm = Math.hypot(fx, fy);
        const origin = toThree(gx, gy, BOTTOM_PLANE_Y + 0.018);
        const dir = toThree(fx, fy, 0);
        const arrowLen = Math.min(0.42, norm * 0.24);
        addSafeArrow(group, dir, origin, arrowLen, isDark ? 0x38bdf8 : 0x0284c7, 0.025);
      }
    }
  }

  return group;
}

function buildPointAndTangentGroup(
  fn: SurfaceFunctionDef,
  state: SurfaceState,
  isDark: boolean,
  options: {
    showTangentPlane: boolean;
    showPartials: boolean;
    showNormal: boolean;
  },
): THREE.Group {
  const group = new THREE.Group();
  const { x0, y0, z0, fx, fy, normal } = state;
  const half = fn.domainHalf;

  const pSurface = toThree(x0, y0, z0);
  const pBottom = toThree(x0, y0, BOTTOM_PLANE_Y + 0.015);

  // Point P on surface & projection on bottom contour plane
  const ptGeo = new THREE.SphereGeometry(0.068, 20, 20);
  const ptMat = new THREE.MeshStandardMaterial({
    color: isDark ? 0xfbbf24 : 0xd97706,
    emissive: isDark ? 0xb45309 : 0x92400e,
    emissiveIntensity: 0.4,
  });
  const ptMesh = new THREE.Mesh(ptGeo, ptMat);
  ptMesh.position.copy(pSurface);
  group.add(ptMesh);

  const projGeo = new THREE.SphereGeometry(0.052, 16, 16);
  const projMat = new THREE.MeshBasicMaterial({ color: isDark ? 0xfb7185 : 0xe11d48 });
  const projMesh = new THREE.Mesh(projGeo, projMat);
  projMesh.position.copy(pBottom);
  group.add(projMesh);

  // Vertical drop dashed line
  const dropGeo = new THREE.BufferGeometry().setFromPoints([pBottom, pSurface]);
  const dropMat = new THREE.LineDashedMaterial({
    color: isDark ? 0x94a3b8 : 0x475569,
    dashSize: 0.1,
    gapSize: 0.07,
  });
  const dropLine = new THREE.Line(dropGeo, dropMat);
  dropLine.computeLineDistances();
  group.add(dropLine);

  // Active gradient vector ∇f(x0, y0) on bottom plane
  const gradNorm = Math.hypot(fx, fy);
  const gradDir = toThree(fx, fy, 0);
  const gradLen = Math.min(1.15, Math.max(gradNorm * 0.45, gradNorm > 1e-4 ? 0.22 : 0));
  addSafeArrow(
    group,
    gradDir,
    pBottom,
    gradLen,
    isDark ? 0xfb7185 : 0xe11d48,
    0.045,
  );

  // Partial derivative slice curves & tangent arrows
  if (options.showPartials) {
    const segs = 48;
    const xSlicePts: THREE.Vector3[] = [];
    const ySlicePts: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = -half + (i / segs) * (2 * half);
      xSlicePts.push(toThree(t, y0, fn.f(t, y0) + 0.012));
      ySlicePts.push(toThree(x0, t, fn.f(x0, t) + 0.012));
    }
    const xCurveGeo = new THREE.BufferGeometry().setFromPoints(xSlicePts);
    const xCurveMat = new THREE.LineBasicMaterial({ color: isDark ? 0xf87171 : 0xdc2626 });
    group.add(new THREE.Line(xCurveGeo, xCurveMat));

    const yCurveGeo = new THREE.BufferGeometry().setFromPoints(ySlicePts);
    const yCurveMat = new THREE.LineBasicMaterial({ color: isDark ? 0x34d399 : 0x059669 });
    group.add(new THREE.Line(yCurveGeo, yCurveMat));

    // Partial tangent vectors (1, 0, fx) and (0, 1, fy)
    const txDir = toThree(1, 0, fx);
    const tyDir = toThree(0, 1, fy);
    addSafeArrow(group, txDir, pSurface, 0.78, isDark ? 0xfca5a5 : 0xdc2626);
    addSafeArrow(group, tyDir, pSurface, 0.78, isDark ? 0x6ee7b7 : 0x059669);
  }

  // Translucent tangent plane quad at P
  if (options.showTangentPlane) {
    const uMath = new THREE.Vector3(1, 0, fx).normalize();
    const vRaw = new THREE.Vector3(0, 1, fy);
    const nMath = new THREE.Vector3(normal.x, normal.y, normal.z).normalize();
    const vMath = new THREE.Vector3().crossVectors(nMath, uMath).normalize();

    const uThree = toThree(uMath.x, uMath.y, uMath.z);
    const vThree = toThree(vMath.x, vMath.y, vMath.z);
    const nThree = toThree(nMath.x, nMath.y, nMath.z);
    const basis = new THREE.Matrix4().makeBasis(uThree, vThree, nThree);
    basis.setPosition(pSurface);

    const tSize = 1.45;
    const tGeo = new THREE.PlaneGeometry(tSize, tSize);
    tGeo.applyMatrix4(basis);
    const tMat = new THREE.MeshBasicMaterial({
      color: isDark ? 0xfbbf24 : 0xf59e0b,
      transparent: true,
      opacity: isDark ? 0.28 : 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(tGeo, tMat));

    const h = tSize / 2;
    const corners = [
      new THREE.Vector3(-h, -h, 0).applyMatrix4(basis),
      new THREE.Vector3(h, -h, 0).applyMatrix4(basis),
      new THREE.Vector3(h, h, 0).applyMatrix4(basis),
      new THREE.Vector3(-h, h, 0).applyMatrix4(basis),
    ];
    const borderGeo = new THREE.BufferGeometry().setFromPoints(corners);
    const borderMat = new THREE.LineBasicMaterial({
      color: isDark ? 0xfcd34d : 0xd97706,
      transparent: true,
      opacity: 0.85,
    });
    group.add(new THREE.LineLoop(borderGeo, borderMat));
    // keep vRaw referenced cleanly for clarity
    void vRaw;
  }

  // Unit normal vector n
  if (options.showNormal) {
    const nThree = toThree(normal.x, normal.y, normal.z);
    addSafeArrow(group, nThree, pSurface, 0.92, isDark ? 0xc084fc : 0x7c3aed);
  }

  return group;
}

export default function MultivariateSurfaceLab() {
  const { isDark } = useTheme();
  const [fnId, setFnId] = useState<string>('saddle');
  const [customExpr, setCustomExpr] = useState<string>('a*sin(x)*cos(y) + 0.15*xy');
  const parsedCustom = useMemo(
    () => parseExpression(customExpr, { variables: ['x', 'y'] }),
    [customExpr],
  );
  const autoParams = useAutoParams(
    parsedCustom.ok ? parsedCustom.expr.params : [],
    parsedCustom.ok && fnId === 'custom',
  );
  const { isLowRes, triggerInteraction } = useInteractiveQuality(
    autoParams.isAnyPlaying,
    160,
  );
  const customParamVals = autoParams.values;

  const fn: SurfaceFunctionDef = useMemo(() => {
    if (fnId !== 'custom') return getSurfaceFunction(fnId);
    const compiled = parsedCustom.ok ? parsedCustom.expr : null;
    const fEval = (x: number, y: number) =>
      compiled ? compiled.evaluate({ ...customParamVals, x, y }) : Number.NaN;
    return {
      id: 'custom',
      name: '自定义 f(x,y)',
      latex: compiled ? `z = ${compiled.latex}` : 'z = \\text{（语法待修正）}',
      fxLatex: 'f_x \\approx \\frac{f(x+h,y)-f(x-h,y)}{2h}',
      fyLatex: 'f_y \\approx \\frac{f(x,y+h)-f(x,y-h)}{2h}',
      domainHalf: 2.2,
      zRange: [-1.8, 1.8],
      defaultX0: 0.7,
      defaultY0: 0.5,
      f: fEval,
      fx: (x: number, y: number) => numericalPartialX(fEval, x, y),
      fy: (x: number, y: number) => numericalPartialY(fEval, x, y),
      contourLevels: [-1.2, -0.7, -0.25, 0.25, 0.7, 1.2],
      intuition: '拖动参数滑块或播放动画期间自动降采样至 28×28 网格保障流畅，松手或暂停后自动补算 64×64 高精度曲面与等高线。',
    };
  }, [fnId, parsedCustom, customParamVals]);

  const [x0, setX0] = useState<number>(0.9);
  const [y0, setY0] = useState<number>(0.7);
  const [showTangentPlane, setShowTangentPlane] = useState<boolean>(true);
  const [showPartials, setShowPartials] = useState<boolean>(true);
  const [showNormal, setShowNormal] = useState<boolean>(true);
  const [showGradField, setShowGradField] = useState<boolean>(true);

  useSceneBridge('multivariate-surface-3d', {
    captureState: () => ({
      fnId,
      customExpr,
      x0,
      y0,
      showTangentPlane,
      showPartials,
      showNormal,
      showGradField,
      autoParams: autoParams.configs,
    }),
    restoreState: (s) => {
      if (typeof s.fnId === 'string') setFnId(s.fnId);
      if (typeof s.customExpr === 'string') setCustomExpr(s.customExpr);
      if (typeof s.x0 === 'number') setX0(s.x0);
      if (typeof s.y0 === 'number') setY0(s.y0);
      if (typeof s.showTangentPlane === 'boolean') setShowTangentPlane(s.showTangentPlane);
      if (typeof s.showPartials === 'boolean') setShowPartials(s.showPartials);
      if (typeof s.showNormal === 'boolean') setShowNormal(s.showNormal);
      if (typeof s.showGradField === 'boolean') setShowGradField(s.showGradField);
      if (s.autoParams) autoParams.importConfigs(s.autoParams);
    },
  });

  const sceneCtxRef = useRef<Scene3DContext | null>(null);
  const surfaceGroupRef = useRef<THREE.Group | null>(null);
  const dynamicGroupRef = useRef<THREE.Group | null>(null);
  const padCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const padDraggingRef = useRef<boolean>(false);

  const surfSegs = isLowRes ? 28 : 64;
  const contourRes = isLowRes ? 20 : 36;

  const state = useMemo(() => computeSurfaceState(fn, x0, y0), [fn, x0, y0]);

  const contoursByLevel = useMemo(
    () => fn.contourLevels.map((lvl) => generateContourSegments(fn, lvl, isLowRes ? 18 : 32)),
    [fn, isLowRes],
  );

  // Sync static surface + bottom contour/field group
  const syncSurfaceGroup = useCallback(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (surfaceGroupRef.current) {
      ctx.userRoot.remove(surfaceGroupRef.current);
      disposeObject3D(surfaceGroupRef.current);
    }
    const nextGroup = buildSurfaceAndFieldGroup(fn, isDark, showGradField, surfSegs, contourRes);
    surfaceGroupRef.current = nextGroup;
    ctx.userRoot.add(nextGroup);
  }, [fn, isDark, showGradField, surfSegs, contourRes]);

  // Sync dynamic point/tangent/gradient group
  const syncDynamicGroup = useCallback(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (dynamicGroupRef.current) {
      ctx.userRoot.remove(dynamicGroupRef.current);
      disposeObject3D(dynamicGroupRef.current);
    }
    if (!Number.isFinite(state.z0) || !Number.isFinite(state.fx) || !Number.isFinite(state.fy)) {
      dynamicGroupRef.current = null;
      return;
    }
    const nextGroup = buildPointAndTangentGroup(fn, state, isDark, {
      showTangentPlane,
      showPartials,
      showNormal,
    });
    dynamicGroupRef.current = nextGroup;
    ctx.userRoot.add(nextGroup);
  }, [fn, state, isDark, showTangentPlane, showPartials, showNormal]);

  const handleMountScene = useCallback(
    (ctx: Scene3DContext) => {
      sceneCtxRef.current = ctx;
      const sg = buildSurfaceAndFieldGroup(fn, isDark, showGradField, surfSegs, contourRes);
      const dg = buildPointAndTangentGroup(fn, state, isDark, {
        showTangentPlane,
        showPartials,
        showNormal,
      });
      surfaceGroupRef.current = sg;
      dynamicGroupRef.current = dg;
      ctx.userRoot.add(sg, dg);

      return () => {
        sceneCtxRef.current = null;
        surfaceGroupRef.current = null;
        dynamicGroupRef.current = null;
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    syncSurfaceGroup();
  }, [syncSurfaceGroup]);

  useEffect(() => {
    syncDynamicGroup();
  }, [syncDynamicGroup]);

  // Render 2D interactive contour pad in controls panel
  useEffect(() => {
    const canvas = padCanvasRef.current;
    if (!canvas) return;
    const size = 192;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
      canvas.width = size * dpr;
      canvas.height = size * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = isDark ? '#0f172a' : '#f8fafc';
    ctx.fillRect(0, 0, size, size);

    const half = fn.domainHalf;
    const toPadX = (wx: number) => ((wx + half) / (2 * half)) * size;
    const toPadY = (wy: number) => ((half - wy) / (2 * half)) * size;

    // Subtle axes
    ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.28)' : 'rgba(100,116,139,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.stroke();

    // Contours
    ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.62)' : 'rgba(51,65,85,0.58)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (const segList of contoursByLevel) {
      for (const s of segList) {
        ctx.moveTo(toPadX(s.x1), toPadY(s.y1));
        ctx.lineTo(toPadX(s.x2), toPadY(s.y2));
      }
    }
    ctx.stroke();

    // Current point & gradient arrow
    const px = toPadX(x0);
    const py = toPadY(y0);
    const gNorm = state.gradMagnitude;
    if (gNorm > 1e-4) {
      const lenPx = Math.min(34, Math.max(12, gNorm * 16));
      const dx = (state.fx / gNorm) * lenPx;
      const dy = -(state.fy / gNorm) * lenPx;
      const ex = px + dx;
      const ey = py + dy;
      const ang = Math.atan2(dy, dx);
      ctx.strokeStyle = isDark ? '#fb7185' : '#e11d48';
      ctx.fillStyle = isDark ? '#fb7185' : '#e11d48';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - 7 * Math.cos(ang - 0.4), ey - 7 * Math.sin(ang - 0.4));
      ctx.lineTo(ex - 7 * Math.cos(ang + 0.4), ey - 7 * Math.sin(ang + 0.4));
      ctx.closePath();
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? '#fbbf24' : '#d97706';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = isDark ? '#0f172a' : '#ffffff';
    ctx.stroke();
  }, [fn, isDark, contoursByLevel, x0, y0, state.fx, state.fy, state.gradMagnitude]);

  const updatePointFromPad = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      const half = fn.domainHalf * 0.92;
      const nextX = -fn.domainHalf + nx * (2 * fn.domainHalf);
      const nextY = fn.domainHalf - ny * (2 * fn.domainHalf);
      setX0(Math.max(-half, Math.min(half, Number(nextX.toFixed(2)))));
      setY0(Math.max(-half, Math.min(half, Number(nextY.toFixed(2)))));
    },
    [fn.domainHalf],
  );

  const handleSelectFunction = (id: string) => {
    setFnId(id);
    if (id === 'custom') {
      setX0(0.7);
      setY0(0.5);
      return;
    }
    const next = getSurfaceFunction(id);
    setX0(next.defaultX0);
    setY0(next.defaultY0);
  };

  const handleReset = () => {
    setX0(fn.defaultX0);
    setY0(fn.defaultY0);
    setShowTangentPlane(true);
    setShowPartials(true);
    setShowNormal(true);
    setShowGradField(true);
  };

  const domainLimit = Number((fn.domainHalf * 0.92).toFixed(2));

  return (
    <LabLayout
      canvas={
        <Scene3D
          isDark={isDark}
          showAxes={false}
          onMountScene={handleMountScene}
          initialCameraPosition={[5.6, 3.8, 6.0]}
          initialTarget={[0, 0.35, 0]}
        />
      }
      controls={
        <>
          <div className="grid grid-cols-2 gap-1.5">
            {SURFACE_FUNCTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectFunction(item.id)}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  item.id === fnId
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {item.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleSelectFunction('custom')}
              className={`col-span-2 rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                fnId === 'custom'
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              自定义曲面 z = f(x, y)（支持数学键盘与降采样）
            </button>
          </div>

          {fnId === 'custom' && (
            <div className="space-y-2.5">
              <FormulaInput
                id="surf-custom-expr"
                label="自定义二元函数 z = f(x, y)"
                value={customExpr}
                onChange={(v) => {
                  triggerInteraction();
                  setCustomExpr(v);
                }}
                latexPreview={parsedCustom.ok ? `z = ${parsedCustom.expr.latex}` : null}
                error={parsedCustom.ok ? null : parsedCustom.error}
                activeVariables={['x', 'y']}
              />
              <AutoParamSliders controller={autoParams} />
              <div className="text-[10px] text-[var(--text-muted)]">
                当前渲染精度：{isLowRes ? '交互降采样 28×28' : '高精度 64×64'}
              </div>
            </div>
          )}

          <div className="flex flex-col items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
            <div className="flex w-full items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
              <span>2D 等高线拖拽面板</span>
              <span className="font-mono">
                ({x0.toFixed(2)}, {y0.toFixed(2)})
              </span>
            </div>
            <canvas
              ref={padCanvasRef}
              onPointerDown={(e) => {
                padDraggingRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                updatePointFromPad(e);
              }}
              onPointerMove={(e) => {
                if (!padDraggingRef.current) return;
                updatePointFromPad(e);
              }}
              onPointerUp={(e) => {
                padDraggingRef.current = false;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
              onPointerCancel={() => {
                padDraggingRef.current = false;
              }}
              className="h-48 w-48 cursor-crosshair touch-none rounded-lg border border-[var(--border-subtle)]"
            />
          </div>

          <SliderControl
            id="surf-x0"
            label={<span>坐标 x<sub>0</sub></span>}
            symbol={<span>x<sub>0</sub></span>}
            value={x0}
            min={-domainLimit}
            max={domainLimit}
            step={0.05}
            valueLabel={x0.toFixed(2)}
            accentColor="#dc2626"
            onChange={(v) => {
              triggerInteraction();
              setX0(v);
            }}
          />

          <SliderControl
            id="surf-y0"
            label={<span>坐标 y<sub>0</sub></span>}
            symbol={<span>y<sub>0</sub></span>}
            value={y0}
            min={-domainLimit}
            max={domainLimit}
            step={0.05}
            valueLabel={y0.toFixed(2)}
            accentColor="#059669"
            onChange={(v) => {
              triggerInteraction();
              setY0(v);
            }}
          />

          <div className="grid grid-cols-2 gap-1.5 text-xs">
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5">
              <input
                type="checkbox"
                checked={showTangentPlane}
                onChange={(e) => setShowTangentPlane(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>切平面</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5">
              <input
                type="checkbox"
                checked={showPartials}
                onChange={(e) => setShowPartials(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>偏导切线</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5">
              <input
                type="checkbox"
                checked={showNormal}
                onChange={(e) => setShowNormal(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>法向量 n</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5">
              <input
                type="checkbox"
                checked={showGradField}
                onChange={(e) => setShowGradField(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>底面梯度场</span>
            </label>
          </div>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重置坐标与图层
          </button>
        </>
      }
      formulas={
        <>
          <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
            <MathFormula latex={fn.latex} displayMode />
            <div className="grid grid-cols-1 gap-1 text-xs">
              <MathFormula latex={fn.fxLatex} />
              <MathFormula latex={fn.fyLatex} />
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            <MathFormula latex={state.tangentPlaneLatex} displayMode />
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            <MathFormula
              latex={`\\nabla f = (${state.fx.toFixed(2)},\\ ${state.fy.toFixed(2)}),\\quad \\|\\nabla f\\| = ${state.gradMagnitude.toFixed(3)}`}
            />
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            <MathFormula
              latex={`\\vec{n} = (${state.normal.x.toFixed(2)},\\ ${state.normal.y.toFixed(2)},\\ ${state.normal.z.toFixed(2)})`}
            />
          </div>
        </>
      }
      intuition={
        <>
          <p>{fn.intuition}</p>
          <p>
            红色与绿色切片曲线分别固定 <MathFormula latex="y=y_0" /> 与 <MathFormula latex="x=x_0" />，
            两切向量张成琥珀色切平面；底面红色箭头 <MathFormula latex="\nabla f" /> 始终垂直于过该点的等高线并指向函数值上升最快的方向。
          </p>
        </>
      }
    />
  );
}
